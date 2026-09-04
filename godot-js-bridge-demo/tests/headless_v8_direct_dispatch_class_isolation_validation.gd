extends SceneTree


var retained_objects: Array[Object] = []


class TrackingMultiplayerAPIExtension:
	extends MultiplayerAPIExtension

	func _set_multiplayer_peer(_multiplayer_peer: MultiplayerPeer) -> void:
		set_meta("child_set_call_count", int(get_meta("child_set_call_count", 0)) + 1)


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() < 3:
		_fail("v8_direct_dispatch_arguments_missing", args)
		return
	var engine := String(args[0])
	var plan_path := String(args[1])
	var manifest_path := String(args[2])
	var plan: Dictionary = _read_json(plan_path)
	if plan.is_empty():
		_fail("v8_direct_dispatch_plan_invalid", plan_path)
		return

	var runtime := JsBradgeRuntime.new()
	runtime.name = "V8DirectDispatchClassIsolationRuntime"
	root.add_child(runtime)
	var host := Node.new()
	host.name = "V8DirectDispatchClassIsolationHost"
	root.add_child(host)
	_seed_live_values(host)

	var inheritance_case: Dictionary = plan.get("inheritanceCase", {})
	var custom_metadata_key := String(inheritance_case.get("customMetadataKey", ""))
	if custom_metadata_key.is_empty():
		_fail("v8_direct_dispatch_custom_metadata_key_missing", inheritance_case)
		return
	var inheritance_target := TrackingMultiplayerAPIExtension.new()
	retained_objects.push_back(inheritance_target)
	host.set_meta("target_%s" % custom_metadata_key, inheritance_target)

	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": "windows" if engine == "v8" else "editor",
		"requestedEngine": engine,
		"dispatcherBackend": "native-typed-binding",
	})
	if load_result.get("ok", false) != true:
		_fail("v8_direct_dispatch_bundle_load_failed", {
			"engine": engine,
			"result": load_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	if int(host.get_meta("v8_direct_dispatch_pass_count", 0)) != 1:
		_fail("v8_direct_dispatch_fixture_did_not_complete", {
			"engine": engine,
			"stage": host.get_meta("v8_direct_dispatch_stage", ""),
			"failure": host.get_meta("v8_direct_dispatch_failure", ""),
			"console": runtime.call("get_recent_console_entries"),
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	print("v8_direct_dispatch_class_isolation_passed:%s" % engine)
	runtime.dispose_runtime()
	quit(0)

func _seed_live_values(host: Node) -> void:
	host.set_meta("live_PackedByteArray", PackedByteArray())
	host.set_meta("live_PackedInt32Array", PackedInt32Array())
	host.set_meta("live_PackedInt64Array", PackedInt64Array())
	host.set_meta("live_PackedFloat32Array", PackedFloat32Array())
	host.set_meta("live_PackedFloat64Array", PackedFloat64Array())
	host.set_meta("live_PackedStringArray", PackedStringArray())
	host.set_meta("live_PackedVector2Array", PackedVector2Array())
	host.set_meta("live_PackedVector3Array", PackedVector3Array())
	host.set_meta("live_PackedVector4Array", PackedVector4Array())
	host.set_meta("live_PackedColorArray", PackedColorArray())


func _read_json(file_path: String) -> Dictionary:
	if not FileAccess.file_exists(file_path):
		return {}
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(file_path))
	return parsed if parsed is Dictionary else {}


func _fail(code: String, detail: Variant) -> void:
	printerr("%s:%s" % [code, JSON.stringify(detail)])
	quit(1)
