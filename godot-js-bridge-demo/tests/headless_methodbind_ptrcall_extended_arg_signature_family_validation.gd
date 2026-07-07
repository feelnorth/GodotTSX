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


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)


func _call(runtime: JsBradgeRuntime, class_id: int, object_handle: int, method_id: int, args: Array = []) -> Dictionary:
	return runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": class_id,
		"typedObjectHandle": object_handle,
		"methodId": method_id,
		"args": args,
	})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var text_edit := TextEdit.new()
	text_edit.text = "alpha\nbeta\ngamma"
	root.add_child(text_edit)
	await process_frame

	var object_ref: Dictionary = runtime.register_external_object("ptrcall_extended_arg_text_edit", text_edit, "TextEdit")
	var text_edit_handle := _typed_handle_from_ref(object_ref)
	if text_edit_handle <= 0:
		_fail("methodbind_ptrcall_extended_arg_missing_handle", object_ref)

	var result := _call(runtime, 100749, text_edit_handle, 210199, ["beta", 0, 0, 0])
	_expect_ok("TextEdit.search", result)
	var value: Variant = result.get("value")
	if !(value is Dictionary):
		_fail("TextEdit.search_semantic_mismatch", {"value": value, "result": result})
	var vector2i := value as Dictionary
	if String(vector2i.get("__godotType", "")) != "Vector2i" or int(vector2i.get("x", -1)) != 0 or int(vector2i.get("y", -1)) != 1:
		_fail("TextEdit.search_semantic_mismatch", {"value": value, "result": result})

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	var hotspot := _find_hotspot(report, "TextEdit.search")
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_extended_arg_hotspot_not_hit", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
	if String(hotspot.get("signatureKey", "")) != "method:Vector2i(String,int,int,int)":
		_fail("methodbind_ptrcall_extended_arg_signature_mismatch", hotspot)

	print("methodbind_ptrcall_extended_arg_signature_family_validation_passed methodBindExtendedArgSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
