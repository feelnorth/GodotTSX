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
		_fail("methodbind_ptrcall_object_handle_hotspot_not_hit", {
			"member": member,
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_object_handle_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_object_handle_missing_handle", {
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

	var parent := Node.new()
	root.add_child(parent)
	await process_frame
	var parent_handle := _register(runtime, parent, "Node", "ptrcall_object_handle_parent")

	var child := Node3D.new()
	child.name = "PtrcallObjectChild"
	var child_handle := _register(runtime, child, "Node3D", "ptrcall_object_handle_child")

	_expect_ok("Node.add_child", _call(runtime, 1001, parent_handle, 3003, [child, false, 0]))
	if parent.get_node_or_null("PtrcallObjectChild") != child:
		_fail("Node.add_child_semantic_mismatch", {
			"childCount": parent.get_child_count(),
			"childHandle": child_handle,
			"childName": child.name,
		})

	var get_node_result := _call(runtime, 1001, parent_handle, 3002, ["PtrcallObjectChild"])
	_expect_ok("Node.get_node", get_node_result)
	var returned_ref: Dictionary = get_node_result.get("value", {})
	var returned_handle := int(returned_ref.get("typedObjectHandle", 0))
	if returned_handle <= 0:
		_fail("Node.get_node_missing_returned_handle", get_node_result)

	var returned_instance_id_result := _call(runtime, 1000, returned_handle, 3000)
	_expect_ok("Node.get_node_returned_handle_unusable", returned_instance_id_result)
	if int(returned_instance_id_result.get("value", 0)) != int(child.get_instance_id()):
		_fail("Node.get_node_returned_wrong_child", {
			"expected": int(child.get_instance_id()),
			"actual": returned_instance_id_result,
		})

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_object_handle_dispatch_not_installed", {
			"dispatchInstalled": report.get("dispatchInstalled", false),
			"hotspotCount": int(report.get("hotspotCount", 0)),
		})
	if int(report.get("methodPtrcallDispatchCount", 0)) < 3:
		_fail("methodbind_ptrcall_object_handle_method_count_invalid", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"addChildHotspot": _find_hotspot(report, "Node.add_child"),
			"getNodeHotspot": _find_hotspot(report, "Node.get_node"),
		})

	_assert_hotspot_hit(report, "Node.add_child", "method:void(Node,bool,enum::Node.InternalMode)")
	_assert_hotspot_hit(report, "Node.get_node", "method:Node(NodePath)")

	print("methodbind_ptrcall_object_handle_signature_family_validation_passed methodBindObjectHandleSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
