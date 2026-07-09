extends SceneTree


const UTILITY_RAND_FROM_SEED := 720085
const UTILITY_VAR_TO_BYTES := 720103
const UTILITY_BYTES_TO_VAR := 720104
const UTILITY_VAR_TO_BYTES_WITH_OBJECTS := 720105
const UTILITY_BYTES_TO_VAR_WITH_OBJECTS := 720106
const UTILITY_RID_FROM_INT64 := 720112

var _has_failed := false


func _fail(code: String, payload: Variant = {}) -> void:
	_has_failed = true
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)


func _expect_packed_int64_array(label: String, value: Variant, expected: PackedInt64Array) -> void:
	if !(value is PackedInt64Array):
		_fail(label + "_type", {"value": value})
	var packed := value as PackedInt64Array
	if packed.size() != expected.size():
		_fail(label + "_size", {"actual": packed.size(), "expected": expected.size()})
	for index in range(expected.size()):
		if packed[index] != expected[index]:
			_fail(label + "_value", {"index": index, "actual": packed[index], "expected": expected[index]})


func _expect_packed_byte_array(label: String, value: Variant, expected: PackedByteArray) -> void:
	if !(value is PackedByteArray):
		_fail(label + "_type", {"value": value})
	var packed := value as PackedByteArray
	if packed.size() != expected.size():
		_fail(label + "_size", {"actual": packed.size(), "expected": expected.size()})
	for index in range(expected.size()):
		if packed[index] != expected[index]:
			_fail(label + "_value", {"index": index, "actual": packed[index], "expected": expected[index]})


func _expect_rid_payload(label: String, value: Variant, expected: RID) -> void:
	if !(value is Dictionary):
		_fail(label + "_type", {"value": value})
	var payload := value as Dictionary
	if String(payload.get("__godotType", "")) != "RID":
		_fail(label + "_godot_type", payload)
	if int(payload.get("id", -1)) != expected.get_id():
		_fail(label + "_id", {"actual": payload.get("id"), "expected": expected.get_id()})
	if bool(payload.get("valid", true)) != expected.is_valid():
		_fail(label + "_valid", {"actual": payload.get("valid"), "expected": expected.is_valid()})


func _call_utility(runtime: JsBradgeRuntime, function_id: int, args: Array) -> Dictionary:
	return runtime.dispatch_api_call("typed.utility.call", {
		"functionId": function_id,
		"args": args,
	})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var rand_result := _call_utility(runtime, UTILITY_RAND_FROM_SEED, [12345])
	_expect_ok("rand_from_seed_failed", rand_result)
	_expect_packed_int64_array("rand_from_seed_value", rand_result.get("value"), rand_from_seed(12345))

	var bytes_result := _call_utility(runtime, UTILITY_VAR_TO_BYTES, [42])
	_expect_ok("var_to_bytes_failed", bytes_result)
	_expect_packed_byte_array("var_to_bytes_value", bytes_result.get("value"), var_to_bytes(42))

	var unpack_result := _call_utility(runtime, UTILITY_BYTES_TO_VAR, [bytes_result.get("value")])
	_expect_ok("bytes_to_var_failed", unpack_result)
	if int(unpack_result.get("value", -1)) != 42:
		_fail("bytes_to_var_value", unpack_result)

	var object_bytes_result := _call_utility(runtime, UTILITY_VAR_TO_BYTES_WITH_OBJECTS, ["typed-abi"])
	_expect_ok("var_to_bytes_with_objects_failed", object_bytes_result)
	_expect_packed_byte_array("var_to_bytes_with_objects_value", object_bytes_result.get("value"), var_to_bytes_with_objects("typed-abi"))

	var object_unpack_result := _call_utility(runtime, UTILITY_BYTES_TO_VAR_WITH_OBJECTS, [object_bytes_result.get("value")])
	_expect_ok("bytes_to_var_with_objects_failed", object_unpack_result)
	if String(object_unpack_result.get("value", "")) != "typed-abi":
		_fail("bytes_to_var_with_objects_value", object_unpack_result)

	var rid_result := _call_utility(runtime, UTILITY_RID_FROM_INT64, [0])
	_expect_ok("rid_from_int64_failed", rid_result)
	_expect_rid_payload("rid_from_int64_value", rid_result.get("value"), rid_from_int64(0))

	if _has_failed:
		return

	print("utility_packed_rid_validation_passed rand=%s bytes=%s rid=%s" % [
		str(rand_result.get("value")),
		str(bytes_result.get("value")),
		str(rid_result.get("value")),
	])
	quit(0)
