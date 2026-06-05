extends SceneTree

var _failures: Array[String] = []


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var packed_scene := load("res://scenes/main.tscn") as PackedScene
	_check(packed_scene != null, "main_scene_loads")
	if packed_scene == null:
		_finish()
		return

	var main := packed_scene.instantiate()
	root.add_child(main)
	await process_frame

	var bridge := main.get_node_or_null("BridgeRuntime")
	_check(bridge != null, "bridge_runtime_exists")
	if bridge == null:
		_finish()
		return

	_check(bridge.get_state_snapshot().get("status") == "ready", "bridge_initializes")

	_check(true, "bridge_commercial_api_matrix_started")
	var get_tree_result = _api(bridge, "papi.node.get_tree", { "handle": "scene_tree" })
	_check(get_tree_result.get("ok") == true, "bridge_commercial_api_matrix_get_tree")
	var singleton_result = _api(bridge, "papi.singleton.get", { "name": "Engine", "handle": "Engine" })
	_check(singleton_result.get("ok") == true, "bridge_commercial_api_matrix_singleton_engine")
	var matrix_missing_method = _api(bridge, "papi.object.call", { "target": "Engine", "method": "method_that_does_not_exist", "args": [] })
	_check(matrix_missing_method.get("ok") == false and matrix_missing_method.get("errorCode") == "method_not_found", "bridge_commercial_api_matrix_error_method_not_found")
	var matrix_batch_result = bridge.dispatch({
		"type": "api_batch",
		"payload": {
			"commands": [
				{ "type": "api_call", "payload": { "op": "papi.singleton.get", "params": { "name": "Engine", "handle": "EngineBatch" } } },
				{ "type": "api_call", "payload": { "op": "papi.object.is_valid", "params": { "target": "EngineBatch" } } }
			]
		}
	})
	var matrix_batch_value = matrix_batch_result.get("value", [])
	_check(matrix_batch_result.get("ok") == true and matrix_batch_value.size() == 2, "bridge_commercial_api_matrix_batch")
	var matrix_batch_singleton = matrix_batch_value[0] if matrix_batch_value.size() > 0 else {}
	var matrix_batch_is_valid = matrix_batch_value[1] if matrix_batch_value.size() > 1 else {}
	_check(matrix_batch_singleton.get("ok") == true, "bridge_commercial_api_matrix_batch_singleton_get")
	_check(matrix_batch_is_valid.get("ok") == true, "bridge_commercial_api_matrix_batch_object_is_valid")
	_check(matrix_batch_is_valid.get("value") == true, "bridge_commercial_api_matrix_batch_object_is_valid_value")

	var get_root = _api(bridge, "papi.node.get", {
		"path": "/root/Main",
		"handle": "root",
		"typeHint": "Node"
	})
	_check(get_root.get("ok") == true, "api_papi_node_get")

	var create_label = _api(bridge, "papi.class.create", {
		"className": "Label",
		"handle": "label",
		"args": []
	})
	_check(create_label.get("ok") == true, "api_papi_class_create")

	_check(_api(bridge, "papi.object.call", {
		"target": "root",
		"method": "add_child",
		"args": [_ref("label", "Label")]
	}).get("ok") == true, "api_papi_object_call_add_child")

	_check(_api(bridge, "papi.object.set", {
		"target": "label",
		"property": "text",
		"value": "Label from Puerts-style bridge"
	}).get("ok") == true, "api_papi_object_set")

	var get_text = _api(bridge, "papi.object.get", {
		"target": "label",
		"property": "text"
	})
	_check(get_text.get("ok") == true, "api_papi_object_get")
	_check(get_text.get("value") == "Label from Puerts-style bridge", "api_papi_object_get_value")

	var call_text = _api(bridge, "papi.object.call", {
		"target": "label",
		"method": "get_class",
		"args": []
	})
	_check(call_text.get("ok") == true, "api_papi_object_call")
	_check(call_text.get("value") == "Label", "api_papi_object_call_value")

	var complex_variant := {
		"grid": [
			{
				"__godotType": "Vector2i",
				"x": 4,
				"y": 8
			},
			{
				"__godotType": "Vector4",
				"x": 1.0,
				"y": 2.0,
				"z": 3.0,
				"w": 4.0
			}
		],
		"bounds": {
			"__godotType": "Rect2i",
			"position": {
				"__godotType": "Vector2i",
				"x": 1,
				"y": 2
			},
			"size": {
				"__godotType": "Vector2i",
				"x": 16,
				"y": 32
			}
		},
		"rotation": {
			"__godotType": "Quaternion",
			"x": 0.0,
			"y": 0.0,
			"z": 0.0,
			"w": 1.0
		},
		"plane": {
			"__godotType": "Plane",
			"normal": {
				"__godotType": "Vector3",
				"x": 0.0,
				"y": 1.0,
				"z": 0.0
			},
			"d": 2.0
		},
		"basis": {
			"__godotType": "Basis",
			"x": {
				"__godotType": "Vector3",
				"x": 1.0,
				"y": 0.0,
				"z": 0.0
			},
			"y": {
				"__godotType": "Vector3",
				"x": 0.0,
				"y": 1.0,
				"z": 0.0
			},
			"z": {
				"__godotType": "Vector3",
				"x": 0.0,
				"y": 0.0,
				"z": 1.0
			}
		},
		"transform2d": {
			"__godotType": "Transform2D",
			"x": {
				"__godotType": "Vector2",
				"x": 1.0,
				"y": 0.0
			},
			"y": {
				"__godotType": "Vector2",
				"x": 0.0,
				"y": 1.0
			},
			"origin": {
				"__godotType": "Vector2",
				"x": 8.0,
				"y": 16.0
			}
		},
		"transform3d": {
			"__godotType": "Transform3D",
			"basis": {
				"__godotType": "Basis",
				"x": {
					"__godotType": "Vector3",
					"x": 1.0,
					"y": 0.0,
					"z": 0.0
				},
				"y": {
					"__godotType": "Vector3",
					"x": 0.0,
					"y": 1.0,
					"z": 0.0
				},
				"z": {
					"__godotType": "Vector3",
					"x": 0.0,
					"y": 0.0,
					"z": 1.0
				}
			},
			"origin": {
				"__godotType": "Vector3",
				"x": 4.0,
				"y": 5.0,
				"z": 6.0
			}
		},
		"projection": {
			"__godotType": "Projection",
			"x": {
				"__godotType": "Vector4",
				"x": 1.0,
				"y": 0.0,
				"z": 0.0,
				"w": 0.0
			},
			"y": {
				"__godotType": "Vector4",
				"x": 0.0,
				"y": 1.0,
				"z": 0.0,
				"w": 0.0
			},
			"z": {
				"__godotType": "Vector4",
				"x": 0.0,
				"y": 0.0,
				"z": 1.0,
				"w": 0.0
			},
			"w": {
				"__godotType": "Vector4",
				"x": 0.0,
				"y": 0.0,
				"z": 0.0,
				"w": 1.0
			}
		},
		"rid": {
			"__godotType": "RID",
			"id": 0,
			"valid": false
		},
		"callable": {
			"__godotType": "Callable",
			"target": _ref("label", "Label"),
			"method": "get_class"
		},
		"signal": {
			"__godotType": "Signal",
			"target": _ref("label", "Label"),
			"signalName": "tree_exited"
		}
	}
	var set_meta = _api(bridge, "papi.object.call", {
		"target": "label",
		"method": "set_meta",
		"args": ["complex_variant", complex_variant]
	})
	_check(set_meta.get("ok") == true, "api_papi_variant_set_meta")
	var get_meta = _api(bridge, "papi.object.call", {
		"target": "label",
		"method": "get_meta",
		"args": ["complex_variant"]
	})
	_check(get_meta.get("ok") == true, "api_papi_variant_get_meta")
	var meta_value = get_meta.get("value", {})
	_check(meta_value.get("grid", [])[0].get("__godotType") == "Vector2i", "api_papi_variant_vector2i_roundtrip")
	_check(meta_value.get("grid", [])[1].get("__godotType") == "Vector4", "api_papi_variant_vector4_roundtrip")
	_check(meta_value.get("bounds", {}).get("__godotType") == "Rect2i", "api_papi_variant_rect2i_roundtrip")
	_check(meta_value.get("rotation", {}).get("__godotType") == "Quaternion", "api_papi_variant_quaternion_roundtrip")
	_check(meta_value.get("plane", {}).get("__godotType") == "Plane", "api_papi_variant_plane_roundtrip")
	_check(meta_value.get("basis", {}).get("__godotType") == "Basis", "api_papi_variant_basis_roundtrip")
	_check(meta_value.get("transform2d", {}).get("__godotType") == "Transform2D", "api_papi_variant_transform2d_roundtrip")
	_check(meta_value.get("transform3d", {}).get("__godotType") == "Transform3D", "api_papi_variant_transform3d_roundtrip")
	_check(meta_value.get("projection", {}).get("__godotType") == "Projection", "api_papi_variant_projection_roundtrip")
	_check(meta_value.get("rid", {}).get("__godotType") == "RID", "api_papi_variant_rid_roundtrip")
	_check(meta_value.get("rid", {}).get("valid") == false, "api_papi_variant_rid_invalid_roundtrip")
	_check(meta_value.get("callable", {}).get("__godotType") == "Callable", "api_papi_variant_callable_roundtrip")
	_check(meta_value.get("callable", {}).get("method") == "get_class", "api_papi_variant_callable_method")
	_check(meta_value.get("signal", {}).get("__godotType") == "Signal", "api_papi_variant_signal_roundtrip")
	_check(meta_value.get("signal", {}).get("signalName") == "tree_exited", "api_papi_variant_signal_name")

	var missing_method = _api(bridge, "papi.object.call", {
		"target": "label",
		"method": "missing_commercial_method",
		"args": []
	})
	_check(missing_method.get("ok") == false, "api_papi_error_method_not_found")
	_check(missing_method.get("errorCode") == "method_not_found", "api_papi_error_method_not_found_code")
	_check(missing_method.get("details", {}).get("method") == "missing_commercial_method", "api_papi_error_method_context")
	_check(missing_method.get("details", {}).get("className") == "Label", "api_papi_error_class_context")
	_check(missing_method.get("details", {}).has("stack"), "api_papi_error_stack_context")

	var load_scene = _api(bridge, "papi.resource.load", {
		"path": "res://scenes/main.tscn",
		"typeHint": "PackedScene",
		"handle": "main_scene_resource"
	})
	_check(load_scene.get("ok") == true, "api_papi_resource_load")

	var instantiate_scene = _api(bridge, "papi.scene.instantiate", {
		"path": "res://scenes/main.tscn",
		"handle": "instanced_scene"
	})
	_check(instantiate_scene.get("ok") == true, "api_papi_scene_instantiate")

	var singleton = _api(bridge, "papi.singleton.get", {
		"name": "Input",
		"typeHint": "Input",
		"handle": "input"
	})
	_check(singleton.get("ok") == true, "api_papi_singleton_get")

	var input_mouse_down := InputEventMouseButton.new()
	input_mouse_down.button_index = MOUSE_BUTTON_LEFT
	input_mouse_down.pressed = true
	input_mouse_down.position = Vector2(90, 123)
	Input.parse_input_event(input_mouse_down)
	await process_frame
	var input_mouse_position = _api(bridge, "papi.object.call", {
		"target": "input",
		"method": "get_mouse_position",
		"args": []
	})
	var input_position_scale := float(input_mouse_position.get("value", {}).get("x", 0.0)) / 90.0
	_check(input_mouse_position.get("ok") == true and _approx(float(input_mouse_position.get("value", {}).get("y", 0.0)), 123.0 * input_position_scale), "api_papi_input_mouse_position")

	var input_key_down := InputEventKey.new()
	input_key_down.keycode = KEY_SPACE
	input_key_down.physical_keycode = KEY_SPACE
	input_key_down.pressed = true
	Input.parse_input_event(input_key_down)
	await process_frame
	var input_key_down_result = _api(bridge, "papi.object.call", {
		"target": "input",
		"method": "get_key_down",
		"args": [KEY_SPACE]
	})
	_check(input_key_down_result.get("ok") == true and bool(input_key_down_result.get("value", false)), "api_papi_input_key_down")
	var input_key_pressed_result = _api(bridge, "papi.object.call", {
		"target": "input",
		"method": "is_key_pressed",
		"args": [KEY_SPACE]
	})
	_check(input_key_pressed_result.get("ok") == true and bool(input_key_pressed_result.get("value", false)), "api_papi_input_key_pressed")
	var input_physical_key_pressed_result = _api(bridge, "papi.object.call", {
		"target": "input",
		"method": "is_physical_key_pressed",
		"args": [KEY_SPACE]
	})
	_check(input_physical_key_pressed_result.get("ok") == true and bool(input_physical_key_pressed_result.get("value", false)), "api_papi_input_physical_key_pressed")
	var input_key_up := InputEventKey.new()
	input_key_up.keycode = KEY_SPACE
	input_key_up.physical_keycode = KEY_SPACE
	input_key_up.pressed = false
	Input.parse_input_event(input_key_up)
	await process_frame
	var input_key_up_result = _api(bridge, "papi.object.call", {
		"target": "input",
		"method": "get_key_up",
		"args": [KEY_SPACE]
	})
	_check(input_key_up_result.get("ok") == true and bool(input_key_up_result.get("value", false)), "api_papi_input_key_up")

	var input_touch := InputEventScreenTouch.new()
	input_touch.index = 0
	input_touch.pressed = true
	input_touch.position = Vector2(12, 34)
	Input.parse_input_event(input_touch)
	await process_frame
	var input_touch_position = _api(bridge, "papi.object.call", {
		"target": "input",
		"method": "get_touch_position",
		"args": [0]
	})
	_check(input_touch_position.get("ok") == true and _approx(float(input_touch_position.get("value", {}).get("x", 0.0)), 12.0 * input_position_scale) and _approx(float(input_touch_position.get("value", {}).get("y", 0.0)), 34.0 * input_position_scale), "api_papi_input_touch_position")
	var input_touch_positions = _api(bridge, "papi.object.call", {
		"target": "input",
		"method": "get_touch_positions",
		"args": []
	})
	var input_touch_positions_value: Array = input_touch_positions.get("value", [])
	_check(input_touch_positions.get("ok") == true and input_touch_positions_value.size() == 1 and _approx(float(input_touch_positions_value[0].get("x", 0.0)), 12.0 * input_position_scale) and _approx(float(input_touch_positions_value[0].get("y", 0.0)), 34.0 * input_position_scale), "api_papi_input_touch_positions")

	var valid_label = _api(bridge, "papi.object.is_valid", {
		"target": "label"
	})
	_check(valid_label.get("ok") == true, "api_papi_object_is_valid")
	_check(valid_label.get("value") == true, "api_papi_object_is_valid_value")

	var connect_result = _api(bridge, "papi.signal.connect", {
		"target": "label",
		"signalName": "tree_exited",
		"callbackId": "callback_tree_exited"
	})
	_check(connect_result.get("ok") == true, "api_papi_signal_connect")

	var disconnect_result = _api(bridge, "papi.signal.disconnect", {
		"target": "label",
		"signalName": "tree_exited",
		"callbackId": "callback_tree_exited"
	})
	_check(disconnect_result.get("ok") == true, "api_papi_signal_disconnect")

	var batch_result = bridge.dispatch({
		"type": "api_batch",
		"payload": {
			"commands": [
				{
					"id": "batch_set",
					"type": "api_call",
					"payload": {
						"op": "papi.object.set",
						"params": {
							"target": "label",
							"property": "visible",
							"value": false
						}
					}
				},
				{
					"id": "batch_get",
					"type": "api_call",
					"payload": {
						"op": "papi.object.get",
						"params": {
							"target": "label",
							"property": "visible"
						}
					}
				}
			]
		}
	})
	_check(batch_result.get("ok") == true, "api_papi_batch")
	_check(batch_result.get("value", []).size() == 2, "api_papi_batch_result_count")

	_check(_api(bridge, "papi.object.call", {
		"target": "root",
		"method": "remove_child",
		"args": [_ref("label", "Label")]
	}).get("ok") == true, "api_papi_object_call_remove_child")

	_check(_api(bridge, "papi.object.call", {
		"target": "label",
		"method": "queue_free",
		"args": []
	}).get("ok") == true, "api_papi_object_call_queue_free")

	_check(_api(bridge, "papi.object.release", {
		"target": "label"
	}).get("ok") == true, "api_papi_object_release_label")

	_check(_api(bridge, "papi.object.release", {
		"target": "main_scene_resource"
	}).get("ok") == true, "api_papi_object_release_resource")

	_api(bridge, "papi.object.call", {
		"target": "instanced_scene",
		"method": "queue_free",
		"args": []
	})
	_api(bridge, "papi.object.release", {
		"target": "instanced_scene"
	})
	_api(bridge, "papi.object.release", {
		"target": "input"
	})
	main.queue_free()
	await process_frame
	await process_frame

	_finish()


func _api(bridge: Object, op: String, params: Dictionary) -> Dictionary:
	return bridge.dispatch({
		"type": "api_call",
		"payload": {
			"op": op,
			"params": params
		}
	})


func _ref(handle: String, godot_class: String) -> Dictionary:
	return {
		"__godotType": "ObjectRef",
		"handle": handle,
		"className": godot_class
	}


func _check(condition: bool, name: String) -> void:
	if condition:
		print("[PASS] ", name)
	else:
		print("[FAIL] ", name)
		_failures.append(name)


func _approx(actual: float, expected: float, tolerance: float = 0.05) -> bool:
	return abs(actual - expected) <= tolerance


func _finish() -> void:
	if _failures.is_empty():
		print("Godot Puerts-style bridge headless validation passed.")
		quit(0)
	else:
		push_error("Godot Puerts-style bridge headless validation failed: %s" % ", ".join(_failures))
		quit(1)
