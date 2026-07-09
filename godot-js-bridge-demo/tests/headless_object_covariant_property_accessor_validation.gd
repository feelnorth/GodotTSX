extends SceneTree


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _typed_handle_from_ref(object_ref: Dictionary) -> int:
	var typed_value: Dictionary = object_ref.get("value", {})
	return int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))


func _typed_ref_from_handle(handle: int, class_id: int) -> Dictionary:
	return {
		"__godotType": "TypedObjectRef",
		"handle": handle,
		"typedObjectHandle": handle,
		"objectHandle": handle,
		"typedClassId": class_id,
		"classId": class_id,
	}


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

	var control := Control.new()
	root.add_child(control)
	var shortcut_context := Node.new()
	root.add_child(shortcut_context)
	await process_frame

	var control_ref: Dictionary = runtime.register_external_object("object_covariant_control", control, "Control")
	var control_handle := _typed_handle_from_ref(control_ref)
	if control_handle <= 0:
		_fail("Control.shortcut_context_missing_control_handle", control_ref)
		return

	var context_ref: Dictionary = runtime.register_external_object("object_covariant_context", shortcut_context, "Node")
	var context_handle := _typed_handle_from_ref(context_ref)
	if context_handle <= 0:
		_fail("Control.shortcut_context_missing_context_handle", context_ref)
		return

	var set_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 1014,
		"typedObjectHandle": control_handle,
		"propertyId": 303759,
		"value": _typed_ref_from_handle(context_handle, 1001),
	})
	if set_result.get("ok", false) != true:
		_fail("Control.shortcut_context_set_failed", set_result)
		return
	if control.shortcut_context != shortcut_context:
		_fail("Control.shortcut_context_set_semantic_mismatch", {
			"actual": control.shortcut_context,
			"expected": shortcut_context,
		})
		return

	var get_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 1014,
		"typedObjectHandle": control_handle,
		"propertyId": 303759,
	})
	if get_result.get("ok", false) != true:
		_fail("Control.shortcut_context_get_failed", get_result)
		return
	var get_value: Variant = get_result.get("value")
	if not (get_value is Dictionary):
		_fail("Control.shortcut_context_get_not_object_ref", get_result)
		return
	if int(get_value.get("typedObjectHandle", get_value.get("objectHandle", 0))) <= 0:
		_fail("Control.shortcut_context_get_missing_handle", get_result)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	var hotspot := _find_hotspot(report, "Control.shortcut_context")
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 2:
		_fail("object_covariant_property_accessor_hotspot_not_hit", {
			"hotspot": hotspot,
			"report": report,
		})
		return
	if String(hotspot.get("returnKind", "")) != "Node" or String(hotspot.get("signatureKey", "")) != "property:Node":
		_fail("object_covariant_property_accessor_signature_invalid", hotspot)
		return

	print("object_covariant_property_accessor_validation_passed objectCovariantPropertyAccessorEvidence=true dispatchCount=%d" % int(hotspot.get("dispatchCount", 0)))
	quit(0)
