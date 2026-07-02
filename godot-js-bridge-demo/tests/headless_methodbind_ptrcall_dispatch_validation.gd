extends SceneTree


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var node := Node3D.new()
	root.add_child(node)
	await process_frame

	var object_ref: Dictionary = runtime.register_external_object("ptrcall_node3d", node, "Node3D")
	var typed_value: Dictionary = object_ref.get("value", {})
	var typed_handle := int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))
	if typed_handle <= 0:
		_fail("methodbind_ptrcall_dispatch_missing_typed_handle", object_ref)
		return

	var set_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 1002,
		"typedObjectHandle": typed_handle,
		"propertyId": 4001,
		"value": Vector3(1.0, 2.0, 3.0),
	})
	if set_result.get("ok", false) != true:
		_fail("methodbind_ptrcall_dispatch_set_failed", set_result)
		return

	var get_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 1002,
		"typedObjectHandle": typed_handle,
		"propertyId": 4001,
	})
	if get_result.get("ok", false) != true:
		_fail("methodbind_ptrcall_dispatch_get_failed", get_result)
		return

	if node.position != Vector3(1.0, 2.0, 3.0):
		_fail("methodbind_ptrcall_dispatch_position_mismatch", {"position": node.position})
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_dispatch_not_installed", report)
		return

	if int(report.get("ptrcallDispatchCount", 0)) < 2:
		_fail("methodbind_ptrcall_dispatch_count_invalid", report)
		return

	if int(report.get("propertyPtrcallDispatchCount", 0)) < 2:
		_fail("methodbind_ptrcall_property_dispatch_count_invalid", report)
		return

	print("methodbind_ptrcall_dispatch_validation_passed ptrcallDispatchCount=%d propertyPtrcallDispatchCount=%d" % [
		int(report.get("ptrcallDispatchCount", 0)),
		int(report.get("propertyPtrcallDispatchCount", 0)),
	])
	quit(0)
