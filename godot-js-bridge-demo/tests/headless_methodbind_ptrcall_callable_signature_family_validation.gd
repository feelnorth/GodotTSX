extends SceneTree


var _failed := false


func _fail(code: String, payload: Variant = {}) -> void:
	_failed = true
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _typed_handle_from_ref(object_ref: Dictionary) -> int:
	var typed_value: Dictionary = object_ref.get("value", {})
	return int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))


func _find_hotspot(report: Dictionary, member: String) -> Dictionary:
	var hotspots: Array = report.get("hotspots", [])
	for entry in hotspots:
		if entry is Dictionary and String(entry.get("member", "")) == member:
			return entry
	return {}


func _assert_hotspot_hit(report: Dictionary, member: String, signature_key: String) -> void:
	var hotspot := _find_hotspot(report, member)
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_callable_hotspot_not_hit", {
			"member": member,
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
		return
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_callable_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})
		return


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_callable_missing_handle", {
			"type": type_name,
			"ref": object_ref,
		})
		return 0
	return handle


func _call(runtime: JsBradgeRuntime, class_id: int, object_handle: int, method_id: int, args: Array = []) -> Dictionary:
	return runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": class_id,
		"typedObjectHandle": object_handle,
		"methodId": method_id,
		"args": args,
	})


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)
		return


func _assert_callable_return(label: String, result: Dictionary, expected_method: String) -> void:
	_expect_ok(label, result)
	var value: Dictionary = result.get("value", {})
	if String(value.get("__godotType", "")) != "Callable":
		_fail(label + "_return_not_callable", result)
		return
	if String(value.get("method", "")) != expected_method:
		_fail(label + "_method_mismatch", result)
		return


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var callback_owner := Node.new()
	callback_owner.name = "callable_owner"
	root.add_child(callback_owner)
	await process_frame
	var get_path_callable := Callable(callback_owner, "get_path")
	var get_class_callable := Callable(callback_owner, "get_class")

	var spawner := MultiplayerSpawner.new()
	root.add_child(spawner)
	await process_frame
	var spawner_handle := _register(runtime, spawner, "MultiplayerSpawner", "ptrcall_callable_spawner")

	_expect_ok("MultiplayerSpawner.set_spawn_function", _call(runtime, 100585, spawner_handle, 206924, [get_path_callable]))
	_assert_callable_return("MultiplayerSpawner.get_spawn_function", _call(runtime, 100585, spawner_handle, 206923), "get_path")

	var scene_multiplayer := SceneMultiplayer.new()
	var scene_multiplayer_handle := _register(runtime, scene_multiplayer, "SceneMultiplayer", "ptrcall_callable_scene_multiplayer")

	_expect_ok("SceneMultiplayer.set_auth_callback", _call(runtime, 100756, scene_multiplayer_handle, 210550, [get_class_callable]))
	_assert_callable_return("SceneMultiplayer.get_auth_callback", _call(runtime, 100756, scene_multiplayer_handle, 210551), "get_class")

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if int(report.get("methodPtrcallDispatchCount", 0)) < 4:
		_fail("methodbind_ptrcall_callable_method_count_invalid", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"setSpawnFunctionHotspot": _find_hotspot(report, "MultiplayerSpawner.set_spawn_function"),
			"getSpawnFunctionHotspot": _find_hotspot(report, "MultiplayerSpawner.get_spawn_function"),
			"setAuthCallbackHotspot": _find_hotspot(report, "SceneMultiplayer.set_auth_callback"),
			"getAuthCallbackHotspot": _find_hotspot(report, "SceneMultiplayer.get_auth_callback"),
		})
		return

	_assert_hotspot_hit(report, "MultiplayerSpawner.set_spawn_function", "method:void(Callable)")
	_assert_hotspot_hit(report, "MultiplayerSpawner.get_spawn_function", "method:Callable()")
	_assert_hotspot_hit(report, "SceneMultiplayer.set_auth_callback", "method:void(Callable)")
	_assert_hotspot_hit(report, "SceneMultiplayer.get_auth_callback", "method:Callable()")

	if _failed:
		quit(1)
		return

	print("methodbind_ptrcall_callable_signature_family_validation_passed methodBindCallableSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
