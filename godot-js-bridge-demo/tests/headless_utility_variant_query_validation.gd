extends SceneTree


const UTILITY_TYPEOF := 720087
const UTILITY_TYPE_CONVERT := 720088
const UTILITY_VAR_TO_STR := 720101
const UTILITY_STR_TO_VAR := 720102
const UTILITY_HASH := 720107


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)


func _expect_near(label: String, actual: float, expected: float, epsilon: float = 0.0001) -> void:
	if abs(actual - expected) > epsilon:
		_fail(label, {
			"actual": actual,
			"expected": expected,
			"epsilon": epsilon,
		})


func _expect_vector2_payload(label: String, value: Variant, expected: Vector2) -> void:
	if !(value is Dictionary):
		_fail(label, {"value": value})
	var vector := value as Dictionary
	if String(vector.get("__godotType", "")) != "Vector2":
		_fail(label, {"value": value})
	_expect_near(label + "_x", float(vector.get("x", 0.0)), expected.x)
	_expect_near(label + "_y", float(vector.get("y", 0.0)), expected.y)


func _call_utility(runtime: JsBradgeRuntime, function_id: int, args: Array) -> Dictionary:
	return runtime.dispatch_api_call("typed.utility.call", {
		"functionId": function_id,
		"args": args,
	})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var typeof_result := _call_utility(runtime, UTILITY_TYPEOF, ["hello"])
	_expect_ok("typeof_failed", typeof_result)
	if int(typeof_result.get("value", -1)) != typeof("hello"):
		_fail("typeof_value_mismatch", typeof_result)

	var type_convert_result := _call_utility(runtime, UTILITY_TYPE_CONVERT, ["42", TYPE_INT])
	_expect_ok("type_convert_failed", type_convert_result)
	if int(type_convert_result.get("value", -1)) != type_convert("42", TYPE_INT):
		_fail("type_convert_value_mismatch", type_convert_result)

	var var_to_str_result := _call_utility(runtime, UTILITY_VAR_TO_STR, [Vector3(1.0, 2.0, 3.0)])
	_expect_ok("var_to_str_failed", var_to_str_result)
	if String(var_to_str_result.get("value", "")) != var_to_str(Vector3(1.0, 2.0, 3.0)):
		_fail("var_to_str_value_mismatch", var_to_str_result)

	var str_to_var_result := _call_utility(runtime, UTILITY_STR_TO_VAR, [var_to_str(Vector2(5.0, 6.0))])
	_expect_ok("str_to_var_failed", str_to_var_result)
	var parsed_value: Variant = str_to_var_result.get("value")
	_expect_vector2_payload("str_to_var_value_mismatch", parsed_value, Vector2(5.0, 6.0))

	var hash_result := _call_utility(runtime, UTILITY_HASH, ["hello"])
	_expect_ok("hash_failed", hash_result)
	if int(hash_result.get("value", -1)) != hash("hello"):
		_fail("hash_value_mismatch", hash_result)

	print("utility_variant_query_validation_passed typeof=%s typeConvert=%s varToStr=%s strToVar=%s hash=%s" % [
		str(typeof_result.get("value")),
		str(type_convert_result.get("value")),
		String(var_to_str_result.get("value", "")),
		str(str_to_var_result.get("value")),
		str(hash_result.get("value")),
	])
	quit(0)
