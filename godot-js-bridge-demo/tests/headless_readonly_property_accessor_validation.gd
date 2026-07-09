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

	var timer := Timer.new()
	timer.wait_time = 3.0
	timer.one_shot = false
	root.add_child(timer)
	timer.start()
	await process_frame

	var ref: Dictionary = runtime.register_external_object("readonly_timer", timer, "Timer")
	var handle := _typed_handle_from_ref(ref)
	if handle <= 0:
		_fail("Timer.time_left_missing_handle", ref)
		return

	var get_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 1030,
		"typedObjectHandle": handle,
		"propertyId": 300372,
	})
	if get_result.get("ok", false) != true:
		_fail("Timer.time_left_get_failed", get_result)
		return
	var value := float(get_result.get("value", -1.0))
	if value < 0.0 or value > 3.0:
		_fail("Timer.time_left_get_semantic_mismatch", {
			"value": value,
		})
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	var hotspot := _find_hotspot(report, "Timer.time_left")
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 1:
		_fail("readonly_property_accessor_hotspot_not_hit", {
			"hotspot": hotspot,
			"report": report,
		})
		return
	if String(hotspot.get("returnKind", "")) != "float" or String(hotspot.get("signatureKey", "")) != "property:float":
		_fail("readonly_property_accessor_signature_invalid", hotspot)
		return

	print("readonly_property_accessor_validation_passed readonlyPropertyAccessorEvidence=true dispatchCount=%d" % int(hotspot.get("dispatchCount", 0)))
	quit(0)
