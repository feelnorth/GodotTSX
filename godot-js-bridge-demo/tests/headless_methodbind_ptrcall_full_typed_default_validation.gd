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
		_fail("methodbind_ptrcall_full_typed_default_hotspot_not_hit", {
			"member": member,
			"report": report,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_full_typed_default_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var parent := Node.new()
	root.add_child(parent)
	await process_frame

	var parent_ref: Dictionary = runtime.register_external_object("full_typed_default_node", parent, "Node")
	var parent_handle := _typed_handle_from_ref(parent_ref)
	if parent_handle <= 0:
		_fail("methodbind_ptrcall_full_typed_default_missing_node_handle", parent_ref)
		return

	var child_count_result: Dictionary = runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": 1001,
		"typedObjectHandle": parent_handle,
		"methodId": 212380,
		"args": [false],
	})
	if child_count_result.get("ok", false) != true or int(child_count_result.get("value", -1)) != parent.get_child_count(false):
		_fail("Node.get_child_count_non_profile_ptrcall_failed", child_count_result)
		return

	var label := Label.new()
	root.add_child(label)
	await process_frame

	var label_ref: Dictionary = runtime.register_external_object("full_typed_default_label", label, "Label")
	var label_handle := _typed_handle_from_ref(label_ref)
	if label_handle <= 0:
		_fail("methodbind_ptrcall_full_typed_default_missing_label_handle", label_ref)
		return

	var set_text_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 1015,
		"typedObjectHandle": label_handle,
		"propertyId": 4017,
		"value": "commercial ptrcall",
	})
	if set_text_result.get("ok", false) != true:
		_fail("Label.text_non_vector3_set_ptrcall_failed", set_text_result)
		return
	if label.text != "commercial ptrcall":
		_fail("Label.text_set_semantic_mismatch", {"actual": label.text})
		return

	var get_text_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 1015,
		"typedObjectHandle": label_handle,
		"propertyId": 4017,
	})
	if get_text_result.get("ok", false) != true or String(get_text_result.get("value", "")) != "commercial ptrcall":
		_fail("Label.text_non_vector3_get_ptrcall_failed", get_text_result)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if report.get("dispatchInstalled", false) != true:
		_fail("methodbind_ptrcall_full_typed_default_dispatch_not_installed", report)
		return

	if int(report.get("methodPtrcallDispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_full_typed_default_method_count_invalid", report)
		return
	if int(report.get("propertyPtrcallDispatchCount", 0)) < 2:
		_fail("methodbind_ptrcall_full_typed_default_property_count_invalid", report)
		return

	_assert_hotspot_hit(report, "Node.get_child_count", "method:int(bool)")
	_assert_hotspot_hit(report, "Label.text", "property:String")

	print("methodbind_ptrcall_full_typed_default_validation_passed fullTypedMethodBindPtrcallDefault=true methodPtrcallDispatchCount=%d propertyPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
		int(report.get("propertyPtrcallDispatchCount", 0)),
	])
	quit(0)
