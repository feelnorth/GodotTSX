extends SceneTree


const UTILITY_MAX := 720067
const UTILITY_MIN := 720070
const UTILITY_STR := 720089


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)


func _call_utility(runtime: JsBradgeRuntime, function_id: int, args: Array) -> Dictionary:
	return runtime.dispatch_api_call("typed.utility.call", {
		"functionId": function_id,
		"args": args,
	})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var max_result := _call_utility(runtime, UTILITY_MAX, [1, 7, 3, 5])
	_expect_ok("max_failed", max_result)
	if int(max_result.get("value", -1)) != max(1, 7, 3, 5):
		_fail("max_value_mismatch", max_result)

	var min_result := _call_utility(runtime, UTILITY_MIN, [4.0, -2.5, 9.0])
	_expect_ok("min_failed", min_result)
	if abs(float(min_result.get("value", 0.0)) - min(4.0, -2.5, 9.0)) > 0.0001:
		_fail("min_value_mismatch", min_result)

	var str_result := _call_utility(runtime, UTILITY_STR, ["score", ": ", 42, Vector2(1.0, 2.0)])
	_expect_ok("str_failed", str_result)
	var expected := str("score", ": ", 42, Vector2(1.0, 2.0))
	if String(str_result.get("value", "")) != expected:
		_fail("str_value_mismatch", {
			"actual": str_result.get("value"),
			"expected": expected,
		})

	print("utility_vararg_validation_passed max=%s min=%s str=%s" % [
		str(max_result.get("value")),
		str(min_result.get("value")),
		String(str_result.get("value", "")),
	])
	quit(0)
