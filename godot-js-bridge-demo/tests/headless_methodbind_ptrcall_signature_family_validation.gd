extends SceneTree


func _fail(code: String, payload: Variant = {}) -> void:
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
		_fail("methodbind_ptrcall_signature_family_hotspot_not_hit", {
			"member": member,
			"report": report,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_signature_family_key_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var node3d := Node3D.new()
	root.add_child(node3d)
	await process_frame

	var node3d_ref: Dictionary = runtime.register_external_object("ptrcall_signature_node3d", node3d, "Node3D")
	var node3d_handle := _typed_handle_from_ref(node3d_ref)
	if node3d_handle <= 0:
		_fail("methodbind_ptrcall_signature_missing_node3d_handle", node3d_ref)
		return

	var instance_id_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1000,
		"typedObjectHandle": node3d_handle,
		"methodId": 3000,
		"args": [],
	})
	if instance_id_result.get("ok", false) != true or int(instance_id_result.get("value", 0)) != int(node3d.get_instance_id()):
		_fail("methodbind_ptrcall_signature_int_failed", instance_id_result)
		return

	var class_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1000,
		"typedObjectHandle": node3d_handle,
		"methodId": 3010,
		"args": [],
	})
	if class_result.get("ok", false) != true or String(class_result.get("value", "")) != "Node3D":
		_fail("methodbind_ptrcall_signature_string_failed", class_result)
		return

	var has_signal_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1000,
		"typedObjectHandle": node3d_handle,
		"methodId": 3009,
		"args": ["ready"],
	})
	if has_signal_result.get("ok", false) != true or bool(has_signal_result.get("value", false)) != true:
		_fail("methodbind_ptrcall_signature_bool_string_name_failed", has_signal_result)
		return

	var player := AnimationPlayer.new()
	root.add_child(player)
	await process_frame

	var player_ref: Dictionary = runtime.register_external_object("ptrcall_signature_animation_player", player, "AnimationPlayer")
	var player_handle := _typed_handle_from_ref(player_ref)
	if player_handle <= 0:
		_fail("methodbind_ptrcall_signature_missing_player_handle", player_ref)
		return

	var is_playing_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1028,
		"typedObjectHandle": player_handle,
		"methodId": 3040,
		"args": [],
	})
	if is_playing_result.get("ok", false) != true or bool(is_playing_result.get("value", true)) != false:
		_fail("methodbind_ptrcall_signature_bool_failed", is_playing_result)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_signature_dispatch_not_installed", report)
		return

	if int(report.get("methodPtrcallDispatchCount", 0)) < 4:
		_fail("methodbind_ptrcall_signature_method_count_invalid", report)
		return

	_assert_hotspot_hit(report, "Object.get_instance_id", "method:int()")
	_assert_hotspot_hit(report, "Object.get_class", "method:String()")
	_assert_hotspot_hit(report, "Object.has_signal", "method:bool(StringName)")
	_assert_hotspot_hit(report, "AnimationPlayer.is_playing", "method:bool()")

	print("methodbind_ptrcall_signature_family_validation_passed methodBindSignatureFamilyDispatch=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
