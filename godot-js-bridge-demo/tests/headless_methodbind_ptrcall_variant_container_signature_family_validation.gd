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
		_fail("methodbind_ptrcall_variant_container_hotspot_not_hit", {
			"member": member,
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_variant_container_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_variant_container_missing_handle", {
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

	var node := Node.new()
	root.add_child(node)
	await process_frame
	var node_handle := _register(runtime, node, "Node", "ptrcall_variant_container_node")
	var meta_payload := {
		"nested": {
			"__godotType": "Vector3",
			"x": 1.0,
			"y": 2.0,
			"z": 3.0,
		},
		"label": "container-path",
	}
	_expect_ok("Object.set_meta", _call(runtime, 1000, node_handle, 215609, ["jsbradge_meta", meta_payload]))
	var meta_result := _call(runtime, 1000, node_handle, 215611, ["jsbradge_meta", {}])
	_expect_ok("Object.get_meta", meta_result)
	var meta_value: Dictionary = meta_result.get("value", {})
	if String(meta_value.get("label", "")) != "container-path":
		_fail("Object.get_meta_variant_payload_mismatch", meta_result)
	if String(meta_value.get("nested", {}).get("__godotType", "")) != "Vector3":
		_fail("Object.get_meta_nested_variant_not_encoded", meta_result)

	var line_edit := LineEdit.new()
	root.add_child(line_edit)
	await process_frame
	var line_edit_handle := _register(runtime, line_edit, "LineEdit", "ptrcall_variant_container_line_edit")
	var bidi_options := ["alpha", 7, {
		"__godotType": "Vector2",
		"x": 8.0,
		"y": 9.0,
	}]
	_expect_ok("LineEdit.set_structured_text_bidi_override_options", _call(runtime, 100031, line_edit_handle, 200462, [bidi_options]))
	var bidi_result := _call(runtime, 100031, line_edit_handle, 200463)
	_expect_ok("LineEdit.get_structured_text_bidi_override_options", bidi_result)
	var bidi_value: Array = bidi_result.get("value", [])
	if bidi_value.size() != 3 or String(bidi_value[0]) != "alpha" or int(bidi_value[1]) != 7:
		_fail("LineEdit.get_structured_text_bidi_override_options_payload_mismatch", bidi_result)

	var graph_edit := GraphEdit.new()
	root.add_child(graph_edit)
	await process_frame
	var graph_edit_handle := _register(runtime, graph_edit, "GraphEdit", "ptrcall_variant_container_graph_edit")
	var type_names := {
		"0": "none",
		"1": "state",
		"2": "event",
	}
	_expect_ok("GraphEdit.set_type_names", _call(runtime, 100012, graph_edit_handle, 200185, [type_names]))
	var type_names_result := _call(runtime, 100012, graph_edit_handle, 200186)
	_expect_ok("GraphEdit.get_type_names", type_names_result)
	var type_names_value: Dictionary = type_names_result.get("value", {})
	if String(type_names_value.get("1", "")) != "state":
		_fail("GraphEdit.get_type_names_payload_mismatch", type_names_result)

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if int(report.get("methodPtrcallDispatchCount", 0)) < 6:
		_fail("methodbind_ptrcall_variant_container_method_count_invalid", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"objectSetMetaHotspot": _find_hotspot(report, "Object.set_meta"),
			"lineEditArrayHotspot": _find_hotspot(report, "LineEdit.set_structured_text_bidi_override_options"),
			"graphEditDictionaryHotspot": _find_hotspot(report, "GraphEdit.set_type_names"),
		})

	_assert_hotspot_hit(report, "Object.set_meta", "method:void(StringName,Variant)")
	_assert_hotspot_hit(report, "Object.get_meta", "method:Variant(StringName,Variant)")
	_assert_hotspot_hit(report, "LineEdit.set_structured_text_bidi_override_options", "method:void(Array)")
	_assert_hotspot_hit(report, "LineEdit.get_structured_text_bidi_override_options", "method:Array()")
	_assert_hotspot_hit(report, "GraphEdit.set_type_names", "method:void(Dictionary)")
	_assert_hotspot_hit(report, "GraphEdit.get_type_names", "method:Dictionary()")

	print("methodbind_ptrcall_variant_container_signature_family_validation_passed methodBindVariantContainerSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
