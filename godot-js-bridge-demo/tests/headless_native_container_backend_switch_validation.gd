extends SceneTree


const OBJECT_CLASS_ID := 1000
const GET_META_METHOD_ID := 215611
const SET_META_METHOD_ID := 215609


func _init() -> void:
	var runtime := GodotTSXRuntime.new()
	runtime.name = "NativeContainerBackendSwitchRuntime"
	root.add_child(runtime)
	var host := Node.new()
	host.name = "NativeContainerBackendSwitchHost"
	host.set_meta("packed_source", PackedByteArray([17, 23]))
	root.add_child(host)

	var object_ref: Dictionary = runtime.register_external_object("native_container_backend_switch_host", host, "Object")
	var typed_value: Dictionary = object_ref.get("value", {})
	var host_handle := int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))
	if host_handle <= 0:
		_fail("backend_switch_host_handle_missing", object_ref)
		return

	var fixture_dir := "user://native-container-backend-switch"
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(fixture_dir))
	if not _load_bundle(runtime, fixture_dir, "retain-v8", "v8", "windows", host_handle, _retain_source()):
		return
	if host.get_meta("backend_switch_stage", "") != "retained":
		_fail("backend_switch_retain_fixture_incomplete", runtime.get_runtime_snapshot())
		return
	if not _load_bundle(runtime, fixture_dir, "switch-quickjs", "quickjs-ng", "editor", host_handle, _quickjs_source()):
		return
	if not _load_bundle(runtime, fixture_dir, "probe-v8", "v8", "windows", host_handle, _probe_source()):
		return

	var old_wrapper_message := String(host.get_meta("backend_switch_old_wrapper_message", ""))
	if not old_wrapper_message.contains("JSB_OBJECT_DISPOSED"):
		_fail("backend_switch_old_wrapper_not_fail_closed", {
			"message": old_wrapper_message,
			"health": runtime.get_runtime_health(),
			"snapshot": runtime.get_runtime_snapshot()
		})
		return

	var before_gc: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("variantCellMaterialization", {})
	if int(before_gc.get("tombstoneRecordCount", -1)) < 1:
		_fail("backend_switch_tombstone_not_observed", before_gc)
		return
	runtime.run_runtime_gc()
	runtime.run_runtime_gc()
	var after_gc: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("variantCellMaterialization", {})
	if int(after_gc.get("tombstoneRecordCount", -1)) != 0 \
			or int(after_gc.get("liveRecordCount", -1)) != 0 \
			or int(after_gc.get("reclaimedRecordCount", 0)) < 1:
		_fail("backend_switch_tombstone_not_reclaimed", {
			"before": before_gc,
			"after": after_gc
		})
		return

	print("native_container_backend_switch_validation_passed:v8-quickjs-v8")
	runtime.dispose_runtime()
	host.free()
	quit(0)


func _load_bundle(
		runtime: GodotTSXRuntime,
		fixture_dir: String,
		name: String,
		engine: String,
		platform: String,
		host_handle: int,
		source: String) -> bool:
	var bundle_dir := fixture_dir.path_join(name)
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(bundle_dir))
	var entry_file := FileAccess.open(bundle_dir.path_join("entry.js"), FileAccess.WRITE)
	entry_file.store_string("globalThis.__godottsxNativeBundleManifest = %s;\n%s" % [JSON.stringify({
		"hostHandle": host_handle
	}), source])
	entry_file.close()
	var manifest_path := bundle_dir.path_join("godottsx.bundle.json")
	var manifest_file := FileAccess.open(manifest_path, FileAccess.WRITE)
	manifest_file.store_string(JSON.stringify({
		"name": name,
		"entry": "entry.js",
		"hostHandle": host_handle,
		"runtimeContract": "godottsx-jsenv-v1"
	}))
	manifest_file.close()
	var result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": platform,
		"requestedEngine": engine,
		"dispatcherBackend": "native-typed-binding"
	})
	if result.get("ok", false) != true:
		_fail("backend_switch_bundle_load_failed", {
			"name": name,
			"engine": engine,
			"result": result,
			"diagnostics": runtime.get_recent_diagnostics()
		})
		return false
	return true


func _retain_source() -> String:
	return """
"use strict";
(function retainNativeContainerWrapper() {
  const typed = globalThis.__godottsxTypedGodot;
  const manifest = globalThis.__godottsxNativeBundleManifest || {};
  const host = typed.wrap(1000, manifest.hostHandle);
  globalThis.__godottsxRetainedBackendSwitchWrapper = host.call(215611, "packed_source");
  host.call(215609, "backend_switch_stage", "retained");
})();
"""


func _quickjs_source() -> String:
	return """
"use strict";
(function confirmQuickJsSwitch() {
  const typed = globalThis.__godottsxTypedGodot;
  const manifest = globalThis.__godottsxNativeBundleManifest || {};
  const host = typed.wrap(1000, manifest.hostHandle);
  host.call(215609, "backend_switch_stage", "quickjs");
})();
"""


func _probe_source() -> String:
	return """
"use strict";
(function probeRetainedNativeContainerWrapper() {
  const typed = globalThis.__godottsxTypedGodot;
  const manifest = globalThis.__godottsxNativeBundleManifest || {};
  const host = typed.wrap(1000, manifest.hostHandle);
  const freshWrappers = [];
  for (let index = 0; index < 4096; index += 1) {
    freshWrappers.push(host.call(215611, "packed_source"));
  }
  let message = "";
  try {
    const value = globalThis.__godottsxRetainedBackendSwitchWrapper.get(0);
    message = "unexpected-success:" + String(value);
  } catch (error) {
    message = String(error && error.message ? error.message : error);
  }
  host.call(215609, "backend_switch_old_wrapper_message", message);
  globalThis.__godottsxRetainedBackendSwitchWrapper = null;
})();
"""


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)
