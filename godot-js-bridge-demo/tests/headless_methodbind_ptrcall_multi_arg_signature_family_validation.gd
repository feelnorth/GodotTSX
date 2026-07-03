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
		_fail("methodbind_ptrcall_multi_arg_hotspot_not_hit", {
			"member": member,
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_multi_arg_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_multi_arg_missing_handle", {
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


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var node2d := Node2D.new()
	root.add_child(node2d)
	await process_frame
	var node2d_handle := _register(runtime, node2d, "Node2D", "ptrcall_multi_arg_node2d")
	_expect_ok("Node2D.move_local_x", _call(runtime, 1017, node2d_handle, 202001, [5.0, false]))
	if !is_equal_approx(node2d.position.x, 5.0):
		_fail("Node2D.move_local_x_semantic_mismatch", {"position": node2d.position})

	var node3d := Node3D.new()
	root.add_child(node3d)
	await process_frame
	var node3d_handle := _register(runtime, node3d, "Node3D", "ptrcall_multi_arg_node3d")
	_expect_ok("Node3D.look_at", _call(runtime, 1002, node3d_handle, 3012, [
		Vector3(0.0, 0.0, -1.0),
		Vector3(0.0, 1.0, 0.0),
		false,
	]))

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_multi_arg_dispatch_not_installed", {
			"dispatchInstalled": report.get("dispatchInstalled", false),
			"hotspotCount": int(report.get("hotspotCount", 0)),
		})
	if int(report.get("methodPtrcallDispatchCount", 0)) < 2:
		_fail("methodbind_ptrcall_multi_arg_method_count_invalid", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"node2dHotspot": _find_hotspot(report, "Node2D.move_local_x"),
			"node3dHotspot": _find_hotspot(report, "Node3D.look_at"),
		})

	_assert_hotspot_hit(report, "Node2D.move_local_x", "method:void(float,bool)")
	_assert_hotspot_hit(report, "Node3D.look_at", "method:void(Vector3,Vector3,bool)")

	print("methodbind_ptrcall_multi_arg_signature_family_validation_passed methodBindMultiArgSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
