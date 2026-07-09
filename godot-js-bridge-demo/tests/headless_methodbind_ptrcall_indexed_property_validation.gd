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

	var progress := TextureProgressBar.new()
	root.add_child(progress)
	await process_frame

	var ref: Dictionary = runtime.register_external_object("indexed_property_progress", progress, "TextureProgressBar")
	var handle := _typed_handle_from_ref(ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_indexed_property_missing_handle", ref)
		return

	var set_result: Dictionary = runtime.dispatch_api_call("typed.object.set", {
		"typedClassId": 100032,
		"typedObjectHandle": handle,
		"propertyId": 300179,
		"value": 12,
	})
	if set_result.get("ok", false) != true:
		_fail("TextureProgressBar.stretch_margin_left_set_failed", set_result)
		return
	if progress.stretch_margin_left != 12:
		_fail("TextureProgressBar.stretch_margin_left_set_semantic_mismatch", {
			"actual": progress.stretch_margin_left,
		})
		return

	var get_result: Dictionary = runtime.dispatch_api_call("typed.object.get", {
		"typedClassId": 100032,
		"typedObjectHandle": handle,
		"propertyId": 300179,
	})
	if get_result.get("ok", false) != true or int(get_result.get("value", -1)) != 12:
		_fail("TextureProgressBar.stretch_margin_left_get_failed", get_result)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	var hotspot := _find_hotspot(report, "TextureProgressBar.stretch_margin_left")
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 2:
		_fail("methodbind_ptrcall_indexed_property_hotspot_not_hit", {
			"hotspot": hotspot,
			"report": report,
		})
		return
	if hotspot.get("hasPropertyIndex", false) != true or int(hotspot.get("propertyIndex", -1)) != 0:
		_fail("methodbind_ptrcall_indexed_property_index_metadata_invalid", hotspot)
		return

	print("methodbind_ptrcall_indexed_property_validation_passed indexedPropertyPtrcallEvidence=true dispatchCount=%d" % int(hotspot.get("dispatchCount", 0)))
	quit(0)
