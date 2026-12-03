extends SceneTree


func _init() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() < 3:
		_fail("generated_facade_arguments_missing", args)
		return
	var engine := String(args[0])
	var plan_path := String(args[1])
	var manifest_path := String(args[2])
	var plan: Dictionary = _read_json(plan_path)
	if plan.is_empty():
		_fail("generated_facade_plan_invalid", plan_path)
		return

	var runtime := JsBradgeRuntime.new()
	runtime.name = "GeneratedPackedArrayFacadeRuntime"
	root.add_child(runtime)

	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": "windows" if engine == "v8" else "editor",
		"requestedEngine": engine,
		"dispatcherBackend": "native-typed-binding",
	})
	if load_result.get("ok", false) != true:
		_fail("generated_facade_bundle_load_failed", {
			"engine": engine,
			"result": load_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	var console_entries: Array = runtime.get_recent_console_entries()
	var fixture_passed := false
	var fixture_failure := ""
	for raw_entry in console_entries:
		if raw_entry is not Dictionary:
			continue
		var message := String(raw_entry.get("message", ""))
		if message == "generated_packed_array_facade_fixture_passed":
			fixture_passed = true
		elif message.begins_with("generated_packed_array_facade_fixture_failed:"):
			fixture_failure = message
	if not fixture_passed:
		_fail("generated_facade_fixture_did_not_complete", {
			"engine": engine,
			"failure": fixture_failure,
			"console": console_entries,
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	print("generated_packed_array_facade_validation_passed:%s" % engine)
	runtime.dispose_runtime()
	quit(0)

func _seed_live_values(host: Node) -> void:
	host.set_meta("live_PackedByteArray", PackedByteArray([21, 22]))
	host.set_meta("live_PackedInt32Array", PackedInt32Array([-21, 22]))
	host.set_meta("live_PackedInt64Array", PackedInt64Array([21, -22]))
	host.set_meta("live_PackedFloat32Array", PackedFloat32Array([2.25, -3.5]))
	host.set_meta("live_PackedFloat64Array", PackedFloat64Array([2.5, -3.75]))
	host.set_meta("live_PackedStringArray", PackedStringArray(["live-alpha", "live-beta"]))
	host.set_meta("live_PackedVector2Array", PackedVector2Array([Vector2(2, 3), Vector2(4, 5)]))
	host.set_meta("live_PackedVector3Array", PackedVector3Array([Vector3(2, 3, 4), Vector3(5, 6, 7)]))
	host.set_meta("live_PackedVector4Array", PackedVector4Array([Vector4(2, 3, 4, 5), Vector4(6, 7, 8, 9)]))
	host.set_meta("live_PackedVector4Array_base", PackedVector4Array())
	host.set_meta("live_PackedColorArray", PackedColorArray([Color(0.2, 0.3, 0.4, 0.5), Color(0.6, 0.7, 0.8, 0.9)]))

func _read_json(file_path: String) -> Dictionary:
	if not FileAccess.file_exists(file_path):
		return {}
	var parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string(file_path))
	return parsed if parsed is Dictionary else {}


func _fail(code: String, detail: Variant) -> void:
	printerr("%s:%s" % [code, JSON.stringify(detail)])
	quit(1)
