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


func _assert_hotspot_hit(report: Dictionary, member: String) -> void:
	var hotspot := _find_hotspot(report, member)
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_profile_hotspot_not_hit", {
			"member": member,
			"report": report,
		})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var node3d := Node3D.new()
	root.add_child(node3d)
	await process_frame

	var node3d_ref: Dictionary = runtime.register_external_object("ptrcall_profile_node3d", node3d, "Node3D")
	var node3d_handle := _typed_handle_from_ref(node3d_ref)
	if node3d_handle <= 0:
		_fail("methodbind_ptrcall_profile_missing_node3d_handle", node3d_ref)
		return

	var instance_id_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1000,
		"typedObjectHandle": node3d_handle,
		"methodId": 3000,
		"args": [],
	})
	if instance_id_result.get("ok", false) != true:
		_fail("Object.get_instance_id", instance_id_result)
		return

	var set_position_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 1002,
		"typedObjectHandle": node3d_handle,
		"propertyId": 4001,
		"value": Vector3(1.0, 2.0, 3.0),
	})
	if set_position_result.get("ok", false) != true:
		_fail("Node3D.position.set", set_position_result)
		return

	var get_position_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 1002,
		"typedObjectHandle": node3d_handle,
		"propertyId": 4001,
	})
	if get_position_result.get("ok", false) != true:
		_fail("Node3D.position.get", get_position_result)
		return

	var look_at_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1002,
		"typedObjectHandle": node3d_handle,
		"methodId": 3012,
		"args": [Vector3(1.0, 2.0, 0.0), Vector3.UP, false],
	})
	if look_at_result.get("ok", false) != true:
		_fail("Node3D.look_at", look_at_result)
		return

	var body := RigidBody3D.new()
	root.add_child(body)
	await process_frame

	var body_ref: Dictionary = runtime.register_external_object("ptrcall_profile_rigidbody3d", body, "RigidBody3D")
	var body_handle := _typed_handle_from_ref(body_ref)
	if body_handle <= 0:
		_fail("methodbind_ptrcall_profile_missing_body_handle", body_ref)
		return

	var impulse_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1003,
		"typedObjectHandle": body_handle,
		"methodId": 3001,
		"args": [Vector3(1.0, 2.0, 3.0)],
	})
	if impulse_result.get("ok", false) != true:
		_fail("RigidBody3D.apply_central_impulse", impulse_result)
		return

	var set_linear_velocity_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 1003,
		"typedObjectHandle": body_handle,
		"propertyId": 4004,
		"value": Vector3(3.0, 2.0, 1.0),
	})
	if set_linear_velocity_result.get("ok", false) != true:
		_fail("RigidBody3D.linear_velocity.set", set_linear_velocity_result)
		return

	var get_linear_velocity_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 1003,
		"typedObjectHandle": body_handle,
		"propertyId": 4004,
	})
	if get_linear_velocity_result.get("ok", false) != true:
		_fail("RigidBody3D.linear_velocity.get", get_linear_velocity_result)
		return

	var character := CharacterBody3D.new()
	root.add_child(character)
	await process_frame

	var character_ref: Dictionary = runtime.register_external_object("ptrcall_profile_characterbody3d", character, "CharacterBody3D")
	var character_handle := _typed_handle_from_ref(character_ref)
	if character_handle <= 0:
		_fail("methodbind_ptrcall_profile_missing_character_handle", character_ref)
		return

	var set_velocity_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 1010,
		"typedObjectHandle": character_handle,
		"propertyId": 4009,
		"value": Vector3(4.0, 5.0, 6.0),
	})
	if set_velocity_result.get("ok", false) != true:
		_fail("CharacterBody3D.velocity.set", set_velocity_result)
		return

	var get_velocity_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 1010,
		"typedObjectHandle": character_handle,
		"propertyId": 4009,
	})
	if get_velocity_result.get("ok", false) != true:
		_fail("CharacterBody3D.velocity.get", get_velocity_result)
		return

	var parent := Node.new()
	root.add_child(parent)
	await process_frame

	var parent_ref: Dictionary = runtime.register_external_object("ptrcall_profile_parent_node", parent, "Node")
	var parent_handle := _typed_handle_from_ref(parent_ref)
	if parent_handle <= 0:
		_fail("methodbind_ptrcall_profile_missing_parent_handle", parent_ref)
		return

	var child := Node.new()
	child.name = "PtrcallChild"

	var add_child_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1001,
		"typedObjectHandle": parent_handle,
		"methodId": 3003,
		"args": [child, false, 0],
	})
	if add_child_result.get("ok", false) != true:
		_fail("Node.add_child", add_child_result)
		return
	if parent.get_node_or_null("PtrcallChild") != child:
		_fail("Node.add_child_semantic_mismatch", {
			"childCount": parent.get_child_count(),
			"childName": child.name,
		})
		return

	var get_node_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1001,
		"typedObjectHandle": parent_handle,
		"methodId": 3002,
		"args": ["PtrcallChild"],
	})
	if get_node_result.get("ok", false) != true:
		_fail("Node.get_node", get_node_result)
		return

	var returned_ref: Dictionary = get_node_result.get("value", {})
	var returned_handle := int(returned_ref.get("typedObjectHandle", 0))
	if returned_handle <= 0:
		_fail("Node.get_node_missing_returned_handle", get_node_result)
		return

	var returned_instance_id_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1000,
		"typedObjectHandle": returned_handle,
		"methodId": 3000,
		"args": [],
	})
	if returned_instance_id_result.get("ok", false) != true:
		_fail("Node.get_node_returned_handle_unusable", returned_instance_id_result)
		return
	if int(returned_instance_id_result.get("value", 0)) != int(child.get_instance_id()):
		_fail("Node.get_node_returned_wrong_child", {
			"expected": int(child.get_instance_id()),
			"actual": returned_instance_id_result,
		})
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_profile_dispatch_not_installed", report)
		return

	if int(report.get("methodPtrcallDispatchCount", 0)) < 6:
		_fail("methodbind_ptrcall_profile_method_count_invalid", report)
		return

	if int(report.get("propertyPtrcallDispatchCount", 0)) < 6:
		_fail("methodbind_ptrcall_profile_property_count_invalid", report)
		return

	for member in [
		"Object.get_instance_id",
		"RigidBody3D.apply_central_impulse",
		"Node3D.look_at",
		"Node.add_child",
		"Node.get_node",
		"Node3D.position",
		"RigidBody3D.linear_velocity",
		"CharacterBody3D.velocity",
	]:
		_assert_hotspot_hit(report, member)

	print("methodbind_ptrcall_profile_closure_validation_passed profilePtrcallDispatchClosed=true methodPtrcallDispatchCount=%d propertyPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
		int(report.get("propertyPtrcallDispatchCount", 0)),
	])
	quit(0)
