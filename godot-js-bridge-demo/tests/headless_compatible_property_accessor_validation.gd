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

	var button := TouchScreenButton.new()
	root.add_child(button)
	await process_frame

	var ref: Dictionary = runtime.register_external_object("compatible_property_button", button, "TouchScreenButton")
	var handle := _typed_handle_from_ref(ref)
	if handle <= 0:
		_fail("compatible_property_missing_handle", ref)
		return

	var set_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 100094,
		"typedObjectHandle": handle,
		"propertyId": 300452,
		"value": "jump",
	})
	if set_result.get("ok", false) != true:
		_fail("TouchScreenButton.action_set_failed", set_result)
		return
	if String(button.action) != "jump":
		_fail("TouchScreenButton.action_set_semantic_mismatch", {
			"actual": String(button.action),
		})
		return

	var get_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 100094,
		"typedObjectHandle": handle,
		"propertyId": 300452,
	})
	if get_result.get("ok", false) != true or String(get_result.get("value", "")) != "jump":
		_fail("TouchScreenButton.action_get_failed", get_result)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	var hotspot := _find_hotspot(report, "TouchScreenButton.action")
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 2:
		_fail("compatible_property_accessor_hotspot_not_hit", {
			"hotspot": hotspot,
			"report": report,
		})
		return
	if String(hotspot.get("returnKind", "")) != "String" or String(hotspot.get("signatureKey", "")) != "property:String":
		_fail("compatible_property_accessor_signature_invalid", hotspot)
		return

	print("compatible_property_accessor_validation_passed compatiblePropertyAccessorEvidence=true dispatchCount=%d" % int(hotspot.get("dispatchCount", 0)))
	quit(0)
