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
		_fail("methodbind_ptrcall_signature_family_expansion_hotspot_not_hit", {
			"member": member,
			"report": report,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_signature_family_expansion_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_signature_family_expansion_missing_handle", {
			"type": type_name,
			"ref": object_ref,
		})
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


func _as_vector2(value: Variant) -> Vector2:
	if value is Vector2:
		return value
	if value is Dictionary:
		return Vector2(float(value.get("x", 0.0)), float(value.get("y", 0.0)))
	return Vector2.ZERO


func _as_vector3(value: Variant) -> Vector3:
	if value is Vector3:
		return value
	if value is Dictionary:
		return Vector3(float(value.get("x", 0.0)), float(value.get("y", 0.0)), float(value.get("z", 0.0)))
	return Vector3.ZERO


func _as_color(value: Variant) -> Color:
	if value is Color:
		return value
	if value is Dictionary:
		return Color(float(value.get("r", 0.0)), float(value.get("g", 0.0)), float(value.get("b", 0.0)), float(value.get("a", 1.0)))
	return Color.TRANSPARENT


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var timer := Timer.new()
	root.add_child(timer)
	await process_frame
	var timer_handle := _register(runtime, timer, "Timer", "ptrcall_signature_expansion_timer")

	_expect_ok("Timer.stop", _call(runtime, 1030, timer_handle, 3044))
	_expect_ok("Timer.set_one_shot", _call(runtime, 1030, timer_handle, 201085, [true]))
	if timer.one_shot != true:
		_fail("Timer.set_one_shot_semantic_mismatch", {"one_shot": timer.one_shot})
	_expect_ok("Timer.set_wait_time", _call(runtime, 1030, timer_handle, 201083, [0.25]))
	if !is_equal_approx(timer.wait_time, 0.25):
		_fail("Timer.set_wait_time_semantic_mismatch", {"wait_time": timer.wait_time})
	var wait_time_result := _call(runtime, 1030, timer_handle, 201084)
	_expect_ok("Timer.get_wait_time", wait_time_result)
	if !is_equal_approx(float(wait_time_result.get("value", -1.0)), 0.25):
		_fail("Timer.get_wait_time_semantic_mismatch", wait_time_result)

	var node := Node.new()
	root.add_child(node)
	await process_frame
	var node_handle := _register(runtime, node, "Node", "ptrcall_signature_expansion_node")
	var instance_id_result := _call(runtime, 1000, node_handle, 3000)
	_expect_ok("Object.get_instance_id", instance_id_result)
	if int(instance_id_result.get("value", 0)) != int(node.get_instance_id()):
		_fail("Object.get_instance_id_semantic_mismatch", instance_id_result)
	_expect_ok("Node.set_name", _call(runtime, 1001, node_handle, 212377, ["PtrcallSignatureNode"]))
	if node.name != "PtrcallSignatureNode":
		_fail("Node.set_name_semantic_mismatch", {"name": node.name})
	var node_name_result := _call(runtime, 1001, node_handle, 212378)
	_expect_ok("Node.get_name", node_name_result)
	if String(node_name_result.get("value", "")) != "PtrcallSignatureNode":
		_fail("Node.get_name_semantic_mismatch", node_name_result)

	var animation_player := AnimationPlayer.new()
	root.add_child(animation_player)
	await process_frame
	var animation_player_handle := _register(runtime, animation_player, "AnimationPlayer", "ptrcall_signature_expansion_animation_player")
	var is_playing_result := _call(runtime, 1028, animation_player_handle, 3040)
	_expect_ok("AnimationPlayer.is_playing", is_playing_result)
	if bool(is_playing_result.get("value", true)) != false:
		_fail("AnimationPlayer.is_playing_semantic_mismatch", is_playing_result)

	var node2d := Node2D.new()
	root.add_child(node2d)
	await process_frame
	var node2d_handle := _register(runtime, node2d, "Node2D", "ptrcall_signature_expansion_node2d")
	_expect_ok("Node2D.set_position", _call(runtime, 1017, node2d_handle, 201990, [Vector2(11.0, 12.0)]))
	if node2d.position != Vector2(11.0, 12.0):
		_fail("Node2D.set_position_semantic_mismatch", {"position": node2d.position})
	var node2d_position_result := _call(runtime, 1017, node2d_handle, 201995)
	_expect_ok("Node2D.get_position", node2d_position_result)
	if _as_vector2(node2d_position_result.get("value", Vector2.ZERO)) != Vector2(11.0, 12.0):
		_fail("Node2D.get_position_semantic_mismatch", node2d_position_result)

	var node3d := Node3D.new()
	root.add_child(node3d)
	await process_frame
	var node3d_handle := _register(runtime, node3d, "Node3D", "ptrcall_signature_expansion_node3d")
	_expect_ok("Node3D.set_position", _call(runtime, 1002, node3d_handle, 212294, [Vector3(1.0, 2.0, 3.0)]))
	if node3d.position != Vector3(1.0, 2.0, 3.0):
		_fail("Node3D.set_position_semantic_mismatch", {"position": node3d.position})
	var node3d_position_result := _call(runtime, 1002, node3d_handle, 212295)
	_expect_ok("Node3D.get_position", node3d_position_result)
	if _as_vector3(node3d_position_result.get("value", Vector3.ZERO)) != Vector3(1.0, 2.0, 3.0):
		_fail("Node3D.get_position_semantic_mismatch", node3d_position_result)

	var color_rect := ColorRect.new()
	root.add_child(color_rect)
	await process_frame
	var color_rect_handle := _register(runtime, color_rect, "ColorRect", "ptrcall_signature_expansion_color_rect")
	var expected_color := Color(0.2, 0.3, 0.4, 0.5)
	_expect_ok("ColorRect.set_color", _call(runtime, 1019, color_rect_handle, 200755, [expected_color]))
	if color_rect.color != expected_color:
		_fail("ColorRect.set_color_semantic_mismatch", {"color": color_rect.color})
	var color_result := _call(runtime, 1019, color_rect_handle, 200756)
	_expect_ok("ColorRect.get_color", color_result)
	if _as_color(color_result.get("value", Color.WHITE)) != expected_color:
		_fail("ColorRect.get_color_semantic_mismatch", color_result)

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_signature_family_expansion_dispatch_not_installed", report)
	if int(report.get("methodPtrcallDispatchCount", 0)) < 14:
		_fail("methodbind_ptrcall_signature_family_expansion_method_count_invalid", report)

	_assert_hotspot_hit(report, "Timer.stop", "method:void()")
	_assert_hotspot_hit(report, "Timer.set_one_shot", "method:void(bool)")
	_assert_hotspot_hit(report, "Timer.set_wait_time", "method:void(float)")
	_assert_hotspot_hit(report, "Timer.get_wait_time", "method:float()")
	_assert_hotspot_hit(report, "Object.get_instance_id", "method:int()")
	_assert_hotspot_hit(report, "Node.set_name", "method:void(StringName)")
	_assert_hotspot_hit(report, "Node.get_name", "method:StringName()")
	_assert_hotspot_hit(report, "AnimationPlayer.is_playing", "method:bool()")
	_assert_hotspot_hit(report, "Node2D.set_position", "method:void(Vector2)")
	_assert_hotspot_hit(report, "Node2D.get_position", "method:Vector2()")
	_assert_hotspot_hit(report, "Node3D.set_position", "method:void(Vector3)")
	_assert_hotspot_hit(report, "Node3D.get_position", "method:Vector3()")
	_assert_hotspot_hit(report, "ColorRect.set_color", "method:void(Color)")
	_assert_hotspot_hit(report, "ColorRect.get_color", "method:Color()")

	print("methodbind_ptrcall_signature_family_expansion_validation_passed methodBindSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
