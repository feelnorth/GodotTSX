extends SceneTree

var _failures: Array[String] = []


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() < 1:
		_fail("task6_manifest_argument_missing", args)
		_finish()
		return
	var manifest_path := String(args[0])
	var first_case := _start_runtime(manifest_path, "first")
	var second_case := _start_runtime(manifest_path, "second")
	var first: Dictionary = first_case.get("report", {})
	var second: Dictionary = second_case.get("report", {})
	_require(bool(first.get("ok", false)), "first_runtime")
	_require(bool(second.get("ok", false)), "second_runtime")
	var first_runtime_id := int(first.get("runtimeId", 0))
	var second_runtime_id := int(second.get("runtimeId", 0))
	_require(first_runtime_id > 0, "first_runtime_id")
	_require(second_runtime_id > 0, "second_runtime_id")
	_require(first_runtime_id != second_runtime_id, "runtimeIsolation")
	var wrong_runtime_probe := _run_wrong_runtime_probe(first_case, second_case)
	var wrong_runtime_guard := bool(wrong_runtime_probe.get("ok", false))
	_require(wrong_runtime_guard, "wrongRuntimeGuard")
	_dispose_runtime_case(second_case)
	_dispose_runtime_case(first_case)
	print("task6_v8_native_variant_ptrcall_report:%s" % JSON.stringify({
		"ok": _failures.is_empty(),
		"first": first,
		"second": second,
		"runtimeIsolation": first_runtime_id != second_runtime_id,
		"wrongRuntimeGuard": wrong_runtime_guard,
		"wrongRuntimeProbe": wrong_runtime_probe,
	}))
	_finish()


func _start_runtime(manifest_path: String, label: String) -> Dictionary:
	var runtime := JsBradgeRuntime.new()
	runtime.name = "Task6NativeVariantPtrcall_%s" % label
	root.add_child(runtime)
	runtime.initialize_runtime({
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "task6-v8-native-variant-ptrcall-%s" % label,
	})
	var host := Node.new()
	host.name = "Task6NativeVariantPtrcallHost_%s" % label
	root.add_child(host)
	var ordinary: Array = [1, 2, 3]
	var nested: Dictionary = {
		"array": ordinary,
		"dictionary": {"answer": 42},
	}
	var cyclic: Array = []
	cyclic.push_back(cyclic)
	var points := PackedVector2Array([
		Vector2(0.0, 0.0),
		Vector2(3.0, 0.0),
		Vector2(0.0, 3.0),
	])
	host.set_meta("task6_ordinary", ordinary)
	host.set_meta("task6_nested", nested)
	host.set_meta("task6_cyclic", cyclic)
	host.set_meta("task6_points", points)
	var host_ref := _register_object_ref(runtime, "task6_host_%s" % label, host)
	if host_ref.is_empty():
		_dispose_runtime(runtime, host)
		return {"runtime": null, "host": null, "report": {"ok": false}}

	var cell_before: Dictionary = runtime.get_variant_cell_store_report()
	var ptrcall_before: Dictionary = runtime.get_methodbind_ptrcall_report()
	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": "windows",
		"requestedEngine": "v8",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "task6-v8-native-variant-ptrcall-%s" % label,
	})
	if load_result.get("ok", false) != true:
		_fail("task6_bundle_load_failed_%s" % label, {
			"result": load_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		_dispose_runtime(runtime, host)
		return {"runtime": null, "host": null, "report": {"ok": false}}
	var instance_handle := "task6_native_variant_ptrcall_%s" % label
	var instance_payload := {
		"handle": instance_handle,
		"className": "Task6NativeVariantPtrcall",
		"sourcePath": "res://bundle/entry.js",
		"nodePath": String(host.get_path()),
		"object": host_ref,
	}
	var register_result: Dictionary = runtime.register_ts_instance(instance_payload)
	if register_result.get("ok", false) != true:
		_fail("task6_instance_register_failed_%s" % label, register_result)
		_dispose_runtime(runtime, host)
		return {"runtime": null, "host": null, "report": {"ok": false}}
	var dispatch_result: Dictionary = runtime.call_ts_instance(
		"godot.behaviour.update",
		instance_payload
	)
	if dispatch_result.get("ok", false) != true:
		_fail("task6_instance_dispatch_failed_%s" % label, dispatch_result)

	var result: Dictionary = {}
	var entry_failure := ""
	for raw_entry in runtime.get_recent_console_entries():
		if raw_entry is not Dictionary:
			continue
		var message := String(raw_entry.get("message", ""))
		if message.begins_with("task6_ptrcall_result:"):
			result = JSON.parse_string(message.trim_prefix("task6_ptrcall_result:"))
		elif message.begins_with("task6_ptrcall_entry_failed"):
			entry_failure = message
	if not entry_failure.is_empty():
		_fail("task6_entry_failed_%s" % label, entry_failure)
	if result.is_empty():
		_fail("task6_result_missing_%s" % label, runtime.get_recent_console_entries())

	for key in [
		"ordinaryInput",
		"returnContainer",
		"returnIdentity",
		"packedReturnIdentity",
		"inoutIdentity",
		"sameContainerMultipleArgs",
		"nestedIdentity",
		"cyclicIdentity",
		"callOutcome",
		"realInoutMutation",
		"realInoutIdentity",
		"failedInoutUnchanged",
		"failedInoutIdentity",
	]:
		_require(bool(result.get(key, false)), "%s_%s" % [label, key])

	var cell_after: Dictionary = runtime.get_variant_cell_store_report()
	var cell_unchanged := true
	for key in ["createCount", "readCount", "writeCount"]:
		if int(cell_after.get(key, -1)) != int(cell_before.get(key, -1)):
			cell_unchanged = false
			_fail("%s_variant_cell_store_changed_%s" % [label, key], {
				"before": cell_before,
				"after": cell_after,
			})
	var ptrcall_after: Dictionary = runtime.get_methodbind_ptrcall_report()
	var method_ptrcall_delta := int(ptrcall_after.get("methodPtrcallDispatchCount", 0)) - int(ptrcall_before.get("methodPtrcallDispatchCount", 0))
	var generated_delta := int(ptrcall_after.get("generatedMethodDispatchCount", 0)) - int(ptrcall_before.get("generatedMethodDispatchCount", 0))
	_require(method_ptrcall_delta > 0, "%s_ptrcall_dispatch" % label)
	_require(generated_delta > 0, "%s_generated_dispatch" % label)
	var health: Dictionary = runtime.get_runtime_health()
	var runtime_id := int(health.get("nativeVariantArena", {}).get("runtimeId", 0))
	var report := {
		"ok": entry_failure.is_empty() and not result.is_empty() and cell_unchanged and method_ptrcall_delta > 0 and generated_delta > 0,
		"runtimeId": runtime_id,
		"result": result,
		"variantCellStoreUnchanged": cell_unchanged,
		"methodPtrcallDispatchDelta": method_ptrcall_delta,
		"generatedMethodDispatchDelta": generated_delta,
	}
	return {"runtime": runtime, "host": host, "report": report}


func _run_wrong_runtime_probe(source_case: Dictionary, target_case: Dictionary) -> Dictionary:
	var source_runtime: JsBradgeRuntime = source_case.get("runtime")
	var target_runtime: JsBradgeRuntime = target_case.get("runtime")
	if source_runtime == null or target_runtime == null:
		return {
			"ok": false,
			"attempted": false,
			"errorCode": "JSB_V8_CROSS_RUNTIME_PROBE_UNAVAILABLE",
		}
	var source_arena_before: Dictionary = source_runtime.get_runtime_health().get("nativeVariantArena", {})
	var target_arena_before: Dictionary = target_runtime.get_runtime_health().get("nativeVariantArena", {})
	var source_store_before: Dictionary = source_runtime.get_variant_cell_store_report()
	var target_store_before: Dictionary = target_runtime.get_variant_cell_store_report()
	var source_dispatch_before: Dictionary = source_runtime.get_methodbind_ptrcall_report()
	var target_dispatch_before: Dictionary = target_runtime.get_methodbind_ptrcall_report()

	var probe: Dictionary = target_runtime.run_v8_native_variant_cross_runtime_typed_call_probe(source_runtime)

	var source_arena_after: Dictionary = source_runtime.get_runtime_health().get("nativeVariantArena", {})
	var target_arena_after: Dictionary = target_runtime.get_runtime_health().get("nativeVariantArena", {})
	var source_store_after: Dictionary = source_runtime.get_variant_cell_store_report()
	var target_store_after: Dictionary = target_runtime.get_variant_cell_store_report()
	var source_dispatch_after: Dictionary = source_runtime.get_methodbind_ptrcall_report()
	var target_dispatch_after: Dictionary = target_runtime.get_methodbind_ptrcall_report()
	probe["sourceArenaUnchanged"] = _snapshots_equal(source_arena_before, source_arena_after)
	probe["targetArenaUnchanged"] = _snapshots_equal(target_arena_before, target_arena_after)
	probe["sourceStoreUnchanged"] = _snapshots_equal(source_store_before, source_store_after)
	probe["targetStoreUnchanged"] = _snapshots_equal(target_store_before, target_store_after)
	probe["sourceDispatchUnchanged"] = _snapshots_equal(source_dispatch_before, source_dispatch_after)
	probe["targetDispatchUnchanged"] = _snapshots_equal(target_dispatch_before, target_dispatch_after)
	probe["noLeak"] = (
		bool(probe["sourceArenaUnchanged"]) and
		bool(probe["targetArenaUnchanged"]) and
		bool(probe["sourceStoreUnchanged"]) and
		bool(probe["targetStoreUnchanged"]) and
		bool(probe.get("sourceIdentityPreserved", false)) and
		bool(probe.get("targetIdentityPreserved", false)) and
		bool(probe.get("aliasConflictRejected", false)) and
		bool(probe.get("aliasConflictUnchanged", false))
	)
	probe["ok"] = (
		bool(probe.get("ok", false)) and
		bool(probe["sourceDispatchUnchanged"]) and
		bool(probe["targetDispatchUnchanged"]) and
		bool(probe["noLeak"])
	)
	_require(bool(probe.get("attempted", false)), "wrong_runtime_attempted")
	_require(bool(probe.get("rejected", false)), "wrong_runtime_rejected")
	_require(String(probe.get("errorCode", "")) == "JSB_RUNTIME_MISMATCH", "wrong_runtime_error_code")
	_require(
		String(probe.get("errorMessage", "")) == "Native Variant record is not owned by this runtime.",
		"wrong_runtime_error_message"
	)
	_require(bool(probe["targetDispatchUnchanged"]), "wrong_runtime_target_not_dispatched")
	_require(bool(probe["sourceArenaUnchanged"]), "wrong_runtime_source_arena_unchanged")
	_require(bool(probe["targetArenaUnchanged"]), "wrong_runtime_target_arena_unchanged")
	_require(bool(probe["sourceStoreUnchanged"]), "wrong_runtime_source_store_unchanged")
	_require(bool(probe["targetStoreUnchanged"]), "wrong_runtime_target_store_unchanged")
	_require(bool(probe.get("sourceIdentityPreserved", false)), "wrong_runtime_source_identity")
	_require(bool(probe.get("targetIdentityPreserved", false)), "wrong_runtime_target_identity")
	_require(bool(probe.get("aliasConflictRejected", false)), "aliasConflictRejected")
	_require(bool(probe.get("aliasConflictUnchanged", false)), "aliasConflictUnchanged")
	_require(bool(probe["noLeak"]), "wrong_runtime_no_leak")
	return probe


func _snapshots_equal(left: Dictionary, right: Dictionary) -> bool:
	if left.size() != right.size():
		return false
	for key in left:
		if not right.has(key) or right[key] != left[key]:
			return false
	return true


func _dispose_runtime_case(runtime_case: Dictionary) -> void:
	var runtime: JsBradgeRuntime = runtime_case.get("runtime")
	var host: Node = runtime_case.get("host")
	if runtime != null and host != null:
		_dispose_runtime(runtime, host)


func _register_object_ref(runtime: JsBradgeRuntime, key: String, value: Object) -> Dictionary:
	var registration: Dictionary = runtime.register_external_object(key, value, "Object")
	var object_ref: Dictionary = registration.get("value", {})
	if registration.get("ok", false) != true or object_ref.get("__jsbradgeBackendTypedObjectRef", false) != true:
		_fail("task6_host_private_ref_missing", registration)
		return {}
	return object_ref


func _dispose_runtime(runtime: JsBradgeRuntime, host: Node) -> void:
	runtime.run_runtime_gc()
	runtime.run_runtime_gc()
	runtime.dispose_runtime()
	root.remove_child(runtime)
	runtime.free()
	root.remove_child(host)
	host.free()


func _require(condition: bool, label: String) -> void:
	if not condition:
		_failures.push_back(label)


func _fail(code: String, detail: Variant) -> void:
	printerr("%s:%s" % [code, JSON.stringify(detail)])
	_failures.push_back(code)


func _finish() -> void:
	if _failures.is_empty():
		print("task6_v8_native_variant_ptrcall_validation_passed:v8")
		quit(0)
		return
	printerr("task6_v8_native_variant_ptrcall_validation_failed:%s" % ",".join(_failures))
	quit(1)
