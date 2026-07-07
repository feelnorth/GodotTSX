extends SceneTree


const UTILITY_INSTANCE_FROM_ID := 720108
const UTILITY_IS_INSTANCE_VALID := 720110
const UTILITY_IS_SAME := 720113
const UTILITY_WEAKREF := 720086
const CLASS_WEAKREF := 100911
const METHOD_WEAKREF_GET_REF := 215592


var _failed := false


func _fail(code: String, payload: Variant = {}) -> void:
	_failed = true
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)
		return


func _expect_typed_object_ref(label: String, value: Variant) -> Dictionary:
	if !(value is Dictionary):
		_fail(label + "_type", {"value": value})
		return {}
	var payload := value as Dictionary
	if String(payload.get("__godotType", "")) != "TypedObjectRef":
		_fail(label + "_godot_type", payload)
		return {}
	if int(payload.get("typedObjectHandle", 0)) <= 0:
		_fail(label + "_handle", payload)
		return {}
	if bool(payload.get("valid", false)) != true:
		_fail(label + "_valid", payload)
		return {}
	return payload


func _call_utility(runtime: JsBradgeRuntime, function_id: int, args: Array) -> Dictionary:
	return runtime.dispatch_api_call("typed.utility.call", {
		"functionId": function_id,
		"args": args,
	})


func _call_typed_method(runtime: JsBradgeRuntime, target_ref: Dictionary, class_id: int, method_id: int, args: Array = []) -> Dictionary:
	return runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": class_id,
		"typedObjectHandle": int(target_ref.get("typedObjectHandle", 0)),
		"methodId": method_id,
		"args": args,
	})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	var target := Node.new()
	root.add_child(target)
	target.name = "UtilityObjectTarget"
	await process_frame

	var from_id_result := _call_utility(runtime, UTILITY_INSTANCE_FROM_ID, [target.get_instance_id()])
	_expect_ok("instance_from_id_failed", from_id_result)
	var target_ref := _expect_typed_object_ref("instance_from_id_value", from_id_result.get("value"))

	var valid_result := _call_utility(runtime, UTILITY_IS_INSTANCE_VALID, [target_ref])
	_expect_ok("is_instance_valid_failed", valid_result)
	if bool(valid_result.get("value", false)) != true:
		_fail("is_instance_valid_value", valid_result)

	var same_result := _call_utility(runtime, UTILITY_IS_SAME, [target_ref, target])
	_expect_ok("is_same_failed", same_result)
	if bool(same_result.get("value", false)) != true:
		_fail("is_same_value", same_result)

	var weakref_result := _call_utility(runtime, UTILITY_WEAKREF, [target_ref])
	_expect_ok("weakref_failed", weakref_result)
	var weakref_ref := _expect_typed_object_ref("weakref_value", weakref_result.get("value"))
	if int(weakref_ref.get("typedClassId", 0)) != CLASS_WEAKREF:
		_fail("weakref_class", weakref_ref)

	var weakref_get_result := _call_typed_method(runtime, weakref_ref, CLASS_WEAKREF, METHOD_WEAKREF_GET_REF)
	_expect_ok("weakref_get_ref_failed", weakref_get_result)
	var weak_target_ref := _expect_typed_object_ref("weakref_get_ref_value", weakref_get_result.get("value"))

	var same_from_weak_result := _call_utility(runtime, UTILITY_IS_SAME, [target_ref, weak_target_ref])
	_expect_ok("weakref_same_failed", same_from_weak_result)
	if bool(same_from_weak_result.get("value", false)) != true:
		_fail("weakref_same_value", same_from_weak_result)

	if _failed:
		return

	print("utility_object_validation_passed target=%s weakref=%s" % [
		str(target_ref),
		str(weakref_ref),
	])
	quit(0)
