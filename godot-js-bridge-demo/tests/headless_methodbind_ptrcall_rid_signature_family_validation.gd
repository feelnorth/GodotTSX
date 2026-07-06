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
		_fail("methodbind_ptrcall_rid_hotspot_not_hit", {
			"member": member,
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_rid_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_rid_missing_handle", {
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

	var canvas_layer := CanvasLayer.new()
	root.add_child(canvas_layer)
	await process_frame
	var canvas_layer_handle := _register(runtime, canvas_layer, "CanvasLayer", "ptrcall_rid_canvas_layer")

	var canvas_rid_result := _call(runtime, 100075, canvas_layer_handle, 201082)
	_expect_ok("CanvasLayer.get_canvas", canvas_rid_result)
	var canvas_rid: Dictionary = canvas_rid_result.get("value", {})
	if String(canvas_rid.get("__godotType", "")) != "RID":
		_fail("CanvasLayer.get_canvas_return_not_rid", canvas_rid_result)
	if bool(canvas_rid.get("valid", false)) != true:
		_fail("CanvasLayer.get_canvas_return_invalid_rid", canvas_rid_result)

	var agent := NavigationAgent3D.new()
	root.add_child(agent)
	await process_frame
	var agent_handle := _register(runtime, agent, "NavigationAgent3D", "ptrcall_rid_navigation_agent")

	_expect_ok("NavigationAgent3D.set_navigation_map", _call(runtime, 100249, agent_handle, 202443, [canvas_rid]))
	var get_map_result := _call(runtime, 100249, agent_handle, 202444)
	_expect_ok("NavigationAgent3D.get_navigation_map", get_map_result)
	var returned_rid: Dictionary = get_map_result.get("value", {})
	if String(returned_rid.get("__godotType", "")) != "RID":
		_fail("NavigationAgent3D.get_navigation_map_return_not_rid", get_map_result)

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if int(report.get("methodPtrcallDispatchCount", 0)) < 3:
		_fail("methodbind_ptrcall_rid_method_count_invalid", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"getCanvasHotspot": _find_hotspot(report, "CanvasLayer.get_canvas"),
			"setNavigationMapHotspot": _find_hotspot(report, "NavigationAgent3D.set_navigation_map"),
		})

	_assert_hotspot_hit(report, "CanvasLayer.get_canvas", "method:RID()")
	_assert_hotspot_hit(report, "NavigationAgent3D.set_navigation_map", "method:void(RID)")
	_assert_hotspot_hit(report, "NavigationAgent3D.get_navigation_map", "method:RID()")

	print("methodbind_ptrcall_rid_signature_family_validation_passed methodBindRidSignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
