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


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var node := Node3D.new()
	root.add_child(node)
	await process_frame

	var node_ref: Dictionary = runtime.register_external_object("ptrcall_method_node3d", node, "Node3D")
	var node_handle := _typed_handle_from_ref(node_ref)
	if node_handle <= 0:
		_fail("methodbind_ptrcall_method_missing_node_handle", node_ref)
		return

	var instance_id_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1000,
		"typedObjectHandle": node_handle,
		"methodId": 3000,
		"args": [],
	})
	if instance_id_result.get("ok", false) != true:
		_fail("methodbind_ptrcall_method_get_instance_id_failed", instance_id_result)
		return
	if int(instance_id_result.get("value", 0)) != int(node.get_instance_id()):
		_fail("methodbind_ptrcall_method_get_instance_id_mismatch", {
			"result": instance_id_result,
			"expected": int(node.get_instance_id()),
		})
		return

	var wrong_impulse_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1003,
		"typedObjectHandle": node_handle,
		"methodId": 3001,
		"args": [Vector3(1.0, 2.0, 3.0)],
	})
	if wrong_impulse_result.get("ok", false) == true:
		_fail("methodbind_ptrcall_method_wrong_object_accepted", wrong_impulse_result)
		return

	var wrong_object_report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if int(wrong_object_report.get("methodPtrcallDispatchCount", 0)) != 1:
		_fail("methodbind_ptrcall_method_wrong_object_counted_as_dispatch", wrong_object_report)
		return

	var body := RigidBody3D.new()
	root.add_child(body)
	await process_frame

	var body_ref: Dictionary = runtime.register_external_object("ptrcall_method_rigidbody3d", body, "RigidBody3D")
	var body_handle := _typed_handle_from_ref(body_ref)
	if body_handle <= 0:
		_fail("methodbind_ptrcall_method_missing_body_handle", body_ref)
		return

	var impulse_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1003,
		"typedObjectHandle": body_handle,
		"methodId": 3001,
		"args": [Vector3(1.0, 2.0, 3.0)],
	})
	if impulse_result.get("ok", false) != true:
		_fail("methodbind_ptrcall_method_apply_central_impulse_failed", impulse_result)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_method_dispatch_not_installed", report)
		return

	if int(report.get("methodPtrcallDispatchCount", 0)) != 2:
		_fail("methodbind_ptrcall_method_dispatch_count_invalid", report)
		return

	var instance_hotspot := _find_hotspot(report, "Object.get_instance_id")
	if instance_hotspot.is_empty() or int(instance_hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_method_get_instance_id_hotspot_not_hit", report)
		return

	var impulse_hotspot := _find_hotspot(report, "RigidBody3D.apply_central_impulse")
	if impulse_hotspot.is_empty() or int(impulse_hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_method_apply_central_impulse_hotspot_not_hit", report)
		return

	print("methodbind_ptrcall_method_dispatch_validation_passed ptrcallDispatchCount=%d methodPtrcallDispatchCount=%d" % [
		int(report.get("ptrcallDispatchCount", 0)),
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
