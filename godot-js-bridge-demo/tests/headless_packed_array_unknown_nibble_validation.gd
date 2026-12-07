extends SceneTree


var retained_objects: Array[Object] = []


func _init() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() < 4:
		_fail("packed_unknown_nibble_arguments_missing", args)
		return
	var engine := String(args[0])
	var plan_path := String(args[1])
	var manifest_path := String(args[2])
	var mode := String(args[3])
	var plan: Dictionary = _read_json(plan_path)
	if plan.is_empty():
		_fail("packed_unknown_nibble_plan_invalid", plan_path)
		return

	var runtime := GodotTSXRuntime.new()
	runtime.name = "PackedArrayUnknownNibbleRuntime"
	root.add_child(runtime)
	if runtime.has_method("debug_inject_packed_array_signatures"):
		_fail("packed_unknown_nibble_public_injection_leaked", engine)
		return
	var host := Node.new()
	host.name = "PackedArrayUnknownNibbleHost"
	root.add_child(host)
	_seed_live_values(host)
	var host_handle := _register_handle(runtime, "packed_unknown_nibble_host", host, "Object")
	if host_handle <= 0:
		return

	var target_handles := {}
	for item_variant in plan.get("targets", []):
		var item: Dictionary = item_variant
		var target_class_name := String(item.get("className", ""))
		var handle_key := String(item.get("handleKey", ""))
		if not ClassDB.class_exists(target_class_name) or not ClassDB.can_instantiate(target_class_name):
			_fail("packed_unknown_nibble_target_not_instantiable", item)
			return
		var target: Object = ClassDB.instantiate(target_class_name)
		if target == null:
			_fail("packed_unknown_nibble_target_instantiate_failed", item)
			return
		retained_objects.push_back(target)
		if target is Node:
			root.add_child(target)
		var handle := _register_handle(runtime, "packed_unknown_nibble_%s" % handle_key, target, target_class_name)
		if handle <= 0:
			return
		target_handles[handle_key] = handle

	var manifest: Dictionary = _read_json(manifest_path)
	manifest["hostHandle"] = host_handle
	manifest["targetHandles"] = target_handles
	var manifest_file := FileAccess.open(manifest_path, FileAccess.WRITE)
	if manifest_file == null:
		_fail("packed_unknown_nibble_manifest_open_failed", manifest_path)
		return
	manifest_file.store_string(JSON.stringify(manifest))
	manifest_file.close()

	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": "windows" if engine == "v8" else "editor",
		"requestedEngine": engine,
		"dispatcherBackend": "native-typed-binding",
	})
	if load_result.get("ok", false) != true:
		_fail("packed_unknown_nibble_bundle_load_failed", {
			"engine": engine,
			"result": load_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	if mode == "unauthorized" and int(host.get_meta("packed_unknown_nibble_unauthorized_pass_count", 0)) != 1:
		_fail("packed_unknown_nibble_unauthorized_fixture_did_not_complete", {
			"engine": engine,
			"failure": host.get_meta("packed_unknown_nibble_failure", ""),
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	if mode == "unauthorized":
		print("packed_array_test_seam_unauthorized_passed:%s" % engine)
		runtime.dispose_runtime()
		quit(0)
		return
	if mode != "authorized" or int(host.get_meta("packed_unknown_nibble_pass_count", 0)) != 1:
		_fail("packed_unknown_nibble_fixture_did_not_complete", {
			"engine": engine,
			"stage": host.get_meta("packed_unknown_nibble_stage", ""),
			"actualIds": host.get_meta("packed_unknown_nibble_actual_ids", ""),
			"failure": host.get_meta("packed_unknown_nibble_failure", ""),
			"console": runtime.call("get_recent_console_entries"),
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	print("packed_array_unknown_nibble_validation_passed:%s" % engine)
	runtime.dispose_runtime()
	quit(0)


func _register_handle(runtime: GodotTSXRuntime, key: String, value: Object, target_class_name: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(key, value, target_class_name)
	var typed_value: Dictionary = object_ref.get("value", {})
	var handle := int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))
	if handle <= 0:
		_fail("packed_unknown_nibble_handle_missing", {"key": key, "className": target_class_name, "result": object_ref})
	return handle


func _seed_live_values(host: Node) -> void:
	host.set_meta("live_PackedByteArray", PackedByteArray([21, 22]))
	host.set_meta("live_PackedInt32Array", PackedInt32Array([-21, 22]))
	host.set_meta("live_PackedInt64Array", PackedInt64Array([21, -22]))
	host.set_meta("live_PackedFloat32Array", PackedFloat32Array([2.25, -3.5]))
	host.set_meta("live_PackedFloat64Array", PackedFloat64Array([2.5, -3.75]))
	host.set_meta("live_PackedStringArray", PackedStringArray(["live-alpha", "live-beta"]))
	host.set_meta("live_PackedVector2Array", PackedVector2Array([Vector2(2, 3)]))
	host.set_meta("live_PackedVector3Array", PackedVector3Array([Vector3(2, 3, 4)]))
	host.set_meta("live_PackedVector4Array", PackedVector4Array([Vector4(2, 3, 4, 5)]))
	host.set_meta("live_PackedColorArray", PackedColorArray([Color(0.2, 0.3, 0.4, 0.5)]))


func _read_json(file_path: String) -> Dictionary:
	if not FileAccess.file_exists(file_path):
		return {}
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(file_path))
	return parsed if parsed is Dictionary else {}


func _fail(code: String, detail: Variant) -> void:
	printerr("%s:%s" % [code, JSON.stringify(detail)])
	quit(1)
