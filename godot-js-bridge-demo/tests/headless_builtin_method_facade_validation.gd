extends SceneTree


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _vector3_payload(x: float, y: float, z: float) -> Dictionary:
	return {
		"__godotType": "Vector3",
		"x": x,
		"y": y,
		"z": z,
	}


func _vector2_payload(x: float, y: float) -> Dictionary:
	return {
		"__godotType": "Vector2",
		"x": x,
		"y": y,
	}


func _rect2_payload(position: Dictionary, size: Dictionary) -> Dictionary:
	return {
		"__godotType": "Rect2",
		"position": position,
		"size": size,
	}


func _color_payload(r: float, g: float, b: float, a: float = 1.0) -> Dictionary:
	return {
		"__godotType": "Color",
		"r": r,
		"g": g,
		"b": b,
		"a": a,
	}


func _quaternion_payload(x: float, y: float, z: float, w: float) -> Dictionary:
	return {
		"__godotType": "Quaternion",
		"x": x,
		"y": y,
		"z": z,
		"w": w,
	}


func _basis_payload() -> Dictionary:
	return {
		"__godotType": "Basis",
		"x": _vector3_payload(1.0, 0.0, 0.0),
		"y": _vector3_payload(0.0, 1.0, 0.0),
		"z": _vector3_payload(0.0, 0.0, 1.0),
	}


func _transform3d_payload(origin: Dictionary) -> Dictionary:
	return {
		"__godotType": "Transform3D",
		"basis": _basis_payload(),
		"origin": origin,
	}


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


func _expect_vector3(label: String, value: Variant, expected: Vector3) -> void:
	if !(value is Dictionary):
		_fail(label, {"value": value})
	var vector := value as Dictionary
	if String(vector.get("__godotType", "")) != "Vector3":
		_fail(label, {"value": value})
	_expect_near(label + "_x", float(vector.get("x", 0.0)), expected.x)
	_expect_near(label + "_y", float(vector.get("y", 0.0)), expected.y)
	_expect_near(label + "_z", float(vector.get("z", 0.0)), expected.z)


func _expect_vector2(label: String, value: Variant, expected: Vector2) -> void:
	if !(value is Dictionary):
		_fail(label, {"value": value})
	var vector := value as Dictionary
	if String(vector.get("__godotType", "")) != "Vector2":
		_fail(label, {"value": value})
	_expect_near(label + "_x", float(vector.get("x", 0.0)), expected.x)
	_expect_near(label + "_y", float(vector.get("y", 0.0)), expected.y)


func _expect_color(label: String, value: Variant, expected: Color) -> void:
	if !(value is Dictionary):
		_fail(label, {"value": value})
	var color := value as Dictionary
	if String(color.get("__godotType", "")) != "Color":
		_fail(label, {"value": value})
	_expect_near(label + "_r", float(color.get("r", 0.0)), expected.r)
	_expect_near(label + "_g", float(color.get("g", 0.0)), expected.g)
	_expect_near(label + "_b", float(color.get("b", 0.0)), expected.b)
	_expect_near(label + "_a", float(color.get("a", 0.0)), expected.a)


func _expect_quaternion(label: String, value: Variant, expected: Quaternion) -> void:
	if !(value is Dictionary):
		_fail(label, {"value": value})
	var quaternion := value as Dictionary
	if String(quaternion.get("__godotType", "")) != "Quaternion":
		_fail(label, {"value": value})
	_expect_near(label + "_x", float(quaternion.get("x", 0.0)), expected.x)
	_expect_near(label + "_y", float(quaternion.get("y", 0.0)), expected.y)
	_expect_near(label + "_z", float(quaternion.get("z", 0.0)), expected.z)
	_expect_near(label + "_w", float(quaternion.get("w", 0.0)), expected.w)


func _expect_transform3d_origin(label: String, value: Variant, expected: Vector3) -> void:
	if !(value is Dictionary):
		_fail(label, {"value": value})
	var transform := value as Dictionary
	if String(transform.get("__godotType", "")) != "Transform3D":
		_fail(label, {"value": value})
	_expect_vector3(label + "_origin", transform.get("origin"), expected)


func _call_builtin(runtime: JsBradgeRuntime, builtin_class_id: int, method_id: int, base: Variant, args: Array) -> Dictionary:
	return runtime.dispatch_api_call("typed.builtin.call", {
		"builtinClassId": builtin_class_id,
		"methodId": method_id,
		"base": base,
		"args": args,
	})


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var base := _vector3_payload(3.0, 0.0, 4.0)
	var normalized_result := _call_builtin(runtime, 800009, 810220, base, [])
	_expect_ok("Vector3.normalized_failed", normalized_result)
	_expect_vector3("Vector3.normalized_value_mismatch", normalized_result.get("value"), Vector3(0.6, 0.0, 0.8))

	var dot_result := _call_builtin(runtime, 800009, 810238, base, [
		_vector3_payload(1.0, 0.0, 0.0),
	])
	_expect_ok("Vector3.dot_failed", dot_result)
	_expect_near("Vector3.dot_value_mismatch", float(dot_result.get("value", 0.0)), 3.0)

	var string_length_result := _call_builtin(runtime, 800004, 810006, "hello", [])
	_expect_ok("String.length_failed", string_length_result)
	if int(string_length_result.get("value", 0)) != 5:
		_fail("String.length_value_mismatch", string_length_result)

	var vector2_length_result := _call_builtin(runtime, 800005, 810122, _vector2_payload(3.0, 4.0), [])
	_expect_ok("Vector2.length_failed", vector2_length_result)
	_expect_near("Vector2.length_value_mismatch", float(vector2_length_result.get("value", 0.0)), 5.0)

	var rect_has_point_result := _call_builtin(runtime, 800007, 810184, _rect2_payload(
		_vector2_payload(1.0, 2.0),
		_vector2_payload(10.0, 20.0)
	), [
		_vector2_payload(5.0, 6.0),
	])
	_expect_ok("Rect2.has_point_failed", rect_has_point_result)
	if rect_has_point_result.get("value", false) != true:
		_fail("Rect2.has_point_value_mismatch", rect_has_point_result)

	var color_lerp_result := _call_builtin(runtime, 800020, 810466, _color_payload(0.0, 0.0, 0.0, 1.0), [
		_color_payload(1.0, 0.5, 0.0, 1.0),
		0.25,
	])
	_expect_ok("Color.lerp_failed", color_lerp_result)
	_expect_color("Color.lerp_value_mismatch", color_lerp_result.get("value"), Color(0.25, 0.125, 0.0, 1.0))

	var quaternion_normalized_result := _call_builtin(runtime, 800015, 810356, _quaternion_payload(0.0, 0.0, 0.0, 2.0), [])
	_expect_ok("Quaternion.normalized_failed", quaternion_normalized_result)
	_expect_quaternion("Quaternion.normalized_value_mismatch", quaternion_normalized_result.get("value"), Quaternion(0.0, 0.0, 0.0, 1.0))

	var transform_translated_result := _call_builtin(runtime, 800018, 810425, _transform3d_payload(_vector3_payload(0.0, 0.0, 0.0)), [
		_vector3_payload(1.0, 2.0, 3.0),
	])
	_expect_ok("Transform3D.translated_failed", transform_translated_result)
	_expect_transform3d_origin("Transform3D.translated_value_mismatch", transform_translated_result.get("value"), Vector3(1.0, 2.0, 3.0))

	print("godot_builtin_method_facade_validation_passed normalized=%s dot=%s stringLength=%s vector2Length=%s rectHasPoint=%s colorLerp=%s quaternionNormalized=%s transformTranslated=%s" % [
		JSON.stringify(normalized_result.get("value")),
		str(dot_result.get("value")),
		str(string_length_result.get("value")),
		str(vector2_length_result.get("value")),
		str(rect_has_point_result.get("value")),
		JSON.stringify(color_lerp_result.get("value")),
		JSON.stringify(quaternion_normalized_result.get("value")),
		JSON.stringify(transform_translated_result.get("value")),
	])
	quit(0)
