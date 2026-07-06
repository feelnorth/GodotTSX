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


func _assert_variant_call_hit(report: Dictionary, member: String) -> void:
	var hotspot := _find_hotspot(report, member)
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_variant_call_hotspot_not_hit", {
			"member": member,
			"methodBindVariantCallDispatchCount": int(report.get("methodBindVariantCallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
		return
	if bool(hotspot.get("variantCall", false)) != true:
		_fail("methodbind_variant_call_hotspot_mode_mismatch", hotspot)
		return


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_variant_call_missing_handle", {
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


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var node := Node.new()
	root.add_child(node)
	await process_frame
	var node_handle := _register(runtime, node, "Node", "methodbind_variant_call_node")

	var set_meta_result := _call(runtime, 1001, node_handle, 215618, ["set_meta", "methodbind_variant_call_key", 730])
	_expect_ok("Object.call_set_meta_vararg", set_meta_result)
	var meta_result := _call(runtime, 1001, node_handle, 215611, ["methodbind_variant_call_key", 0])
	_expect_ok("Object.get_meta_after_vararg_call", meta_result)
	if int(meta_result.get("value", -1)) != 730:
		_fail("Object.call_vararg_meta_value_mismatch", meta_result)
		return

	var get_class_result := _call(runtime, 1001, node_handle, 215618, ["get_class"])
	_expect_ok("Object.call_get_class_vararg", get_class_result)
	if String(get_class_result.get("value", "")) != "Node":
		_fail("Object.call_get_class_value_mismatch", get_class_result)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if int(report.get("methodBindVariantCallDispatchCount", 0)) < 2:
		_fail("methodbind_variant_call_count_invalid", {
			"methodBindVariantCallDispatchCount": int(report.get("methodBindVariantCallDispatchCount", 0)),
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"objectCallHotspot": _find_hotspot(report, "Object.call"),
		})
		return

	_assert_variant_call_hit(report, "Object.call")

	if _failed:
		quit(1)
		return

	print("methodbind_variant_call_vararg_validation_passed methodBindVariantCallDispatchCount=%d" % [
		int(report.get("methodBindVariantCallDispatchCount", 0)),
	])
	quit(0)
