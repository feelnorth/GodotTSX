extends Node
class_name BridgeRuntime

signal bridge_ready(snapshot: Dictionary)
signal command_applied(command_name: String, snapshot: Dictionary)
signal command_failed(command_name: String, message: String)

@export var status_label_path: NodePath
@export var log_label_path: NodePath
@export var player_path: NodePath
@export var editor_ts_host_client_path: NodePath = NodePath("../EditorTsHostClient")

var _screen := "boot"
var _status := "waiting"
var _status_text := ""
var _command_log: Array[String] = []
var _player := {
	"entityId": "",
	"x": 0.0,
	"y": 0.0,
	"spawned": false
}
var _api_handles: Dictionary = {}
var _api_signal_callbacks: Dictionary = {}
var _api_variant_handles: Dictionary = {}
var _next_object_handle_id := 1
var _next_variant_handle_id := 1
var _api_events: Array[Dictionary] = []
var _web_dispatch_callback = null
var _input_mouse_down_buttons: Dictionary = {}
var _input_mouse_up_buttons: Dictionary = {}
var _input_key_down_events: Dictionary = {}
var _input_key_up_events: Dictionary = {}
var _input_mouse_position := Vector2.ZERO
var _input_touches: Dictionary = {}
var _input_touch_positions: Dictionary = {}
var _input_touch_start_edges := 0


func initialize() -> void:
	print("[JsBradge] BridgeRuntime.initialize")
	set_process(true)
	set_process_input(true)
	_register_builtin_singletons()
	_status = "ready"
	_apply_scene_state()
	_register_web_dispatcher()
	bridge_ready.emit(get_state_snapshot())


func _input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		var mouse_event := event as InputEventMouseButton
		_input_mouse_position = mouse_event.position
		_record_mouse_button_state(int(mouse_event.button_index), mouse_event.pressed)
	if event is InputEventMouseMotion:
		var motion_event := event as InputEventMouseMotion
		_input_mouse_position = motion_event.position
	if event is InputEventKey:
		var key_event := event as InputEventKey
		if not key_event.echo:
			_record_key_state(int(key_event.keycode), int(key_event.physical_keycode), key_event.pressed)
	if event is InputEventScreenTouch:
		var touch_event := event as InputEventScreenTouch
		_record_touch_state(int(touch_event.index), touch_event.pressed, touch_event.position)


func dispatch(command: Dictionary) -> Dictionary:
	if not command.has("type"):
		return _fail("unknown", "missing_type")
	if not command.has("payload"):
		return _fail(String(command.get("type", "unknown")), "missing_payload")

	var command_name := String(command["type"])
	var payload = command["payload"]
	if typeof(payload) != TYPE_DICTIONARY:
		return _fail(command_name, "payload_must_be_dictionary")

	match command_name:
		"api_call":
			return _handle_api_call(payload)
		"api_batch":
			return _handle_api_batch(payload)
		_:
			return _fail(command_name, "unknown_command")


func dispatch_json(json_text: String) -> Dictionary:
	var parsed = JSON.parse_string(json_text)
	if typeof(parsed) != TYPE_DICTIONARY:
		return _fail("json", "invalid_json")
	return dispatch(parsed)


func _register_web_dispatcher() -> void:
	print("[JsBradge] BridgeRuntime.register_web_dispatcher")
	var window = JavaScriptBridge.get_interface("window")
	if window == null:
		window = JavaScriptBridge.get_interface("globalThis")
	if window == null:
		print("[JsBradge] BridgeRuntime.web_dispatcher_skipped_non_web")
		return

	_web_dispatch_callback = JavaScriptBridge.create_callback(Callable(self, "_on_web_dispatch_json"))
	window["__jsbradgeDispatchJson"] = _web_dispatch_callback
	window["__jsbradgeGodotPapiDispatchReady"] = true
	print("[JsBradge] BridgeRuntime.web_dispatcher_registered")


func _on_web_dispatch_json(args: Array) -> String:
	if args.is_empty():
		return JSON.stringify(_fail("json", "missing_web_dispatch_json"))
	return JSON.stringify(dispatch_json(String(args[0])))


func get_state_snapshot() -> Dictionary:
	return {
		"screen": _screen,
		"status": _status,
		"statusText": _status_text,
		"player": _player.duplicate(),
		"commandLog": _command_log.duplicate(),
		"apiHandles": _api_handles.keys(),
		"apiVariantHandles": _api_variant_handles.keys(),
		"apiEvents": _api_events.duplicate()
	}


func get_editor_ts_host_snapshot() -> Dictionary:
	var client := get_node_or_null(editor_ts_host_client_path)
	if client != null and client.has_method("get_snapshot"):
		return client.get_snapshot()
	return {
		"connected": false,
		"missing": true
	}


func register_external_object(handle: String, object: Object) -> Dictionary:
	if handle == "":
		return _fail("api_call", "missing_external_object_handle")
	if object == null:
		return _fail("api_call", "missing_external_object")
	_api_handles[handle] = object
	return _api_ok("papi.object.register_external", _encode_object_ref(handle, object))


func _register_builtin_singletons() -> void:
	_api_handles["Input"] = Input
	_api_handles["Engine"] = Engine


func ensure_object_ref(object: Object, preferred_handle: String = ""):
	if object == null:
		return null
	if preferred_handle != "":
		_api_handles[preferred_handle] = object
		return _encode_object_ref(preferred_handle, object)
	return _encode_object_ref_for_variant(object)


func emit_web_event(event_type: String, payload: Dictionary) -> void:
	_emit_web_event(event_type, payload)


func _handle_api_call(payload: Dictionary) -> Dictionary:
	var op := String(payload.get("op", ""))
	var params = payload.get("params", {})
	if op == "":
		return _fail("api_call", "missing_api_operation")
	if typeof(params) != TYPE_DICTIONARY:
		return _fail("api_call", "api_params_must_be_dictionary")

	match op:
		"papi.node.get":
			return _api_node_get(params)
		"papi.node.get_child":
			return _api_node_get_child(params)
		"papi.node.get_parent":
			return _api_node_get_parent(params)
		"papi.node.get_tree":
			return _api_node_get_tree(params)
		"papi.class.create":
			return _api_papi_class_create(params)
		"papi.object.set":
			return _api_object_set(params)
		"papi.object.get":
			return _api_object_get(params)
		"papi.object.call":
			return _api_object_call(params)
		"papi.object.release":
			return _api_object_release(params)
		"papi.object.is_valid":
			return _api_object_is_valid(params)
		"papi.resource.load":
			return _api_resource_load(params)
		"papi.scene.instantiate":
			return _api_scene_instantiate(params)
		"papi.scene.change_to_file":
			return _api_scene_change_to_file(params)
		"papi.scene.reload_current":
			return _api_scene_reload_current(params)
		"papi.singleton.get":
			return _api_singleton_get(params)
		"papi.signal.connect":
			return _api_signal_connect(params)
		"papi.signal.disconnect":
			return _api_signal_disconnect(params)
		_:
			return _fail("api_call", "unknown_api_operation", { "op": op, "params": params.duplicate(true) })


func _handle_api_batch(payload: Dictionary) -> Dictionary:
	var commands = payload.get("commands", [])
	if typeof(commands) != TYPE_ARRAY:
		return _fail("api_batch", "commands_must_be_array")
	var results := []
	for command in commands:
		if typeof(command) != TYPE_DICTIONARY:
			results.append({
				"ok": false,
				"error": "command_must_be_dictionary",
				"errorCode": "command_must_be_dictionary",
				"details": {
					"command": "api_batch",
					"message": "command_must_be_dictionary",
					"stack": get_stack()
				}
			})
		else:
			results.append(dispatch(command))
	return {
		"ok": true,
		"command": "api_batch",
		"value": results,
		"snapshot": get_state_snapshot()
	}


func _record_mouse_button_state(button: int, pressed: bool) -> void:
	if pressed:
		_input_mouse_down_buttons[button] = int(_input_mouse_down_buttons.get(button, 0)) + 1
	else:
		_input_mouse_up_buttons[button] = int(_input_mouse_up_buttons.get(button, 0)) + 1


func _record_key_state(keycode: int, physical_keycode: int, pressed: bool) -> void:
	if pressed:
		_input_key_down_events[keycode] = int(_input_key_down_events.get(keycode, 0)) + 1
		if physical_keycode != keycode:
			_input_key_down_events[physical_keycode] = int(_input_key_down_events.get(physical_keycode, 0)) + 1
	else:
		_input_key_up_events[keycode] = int(_input_key_up_events.get(keycode, 0)) + 1
		if physical_keycode != keycode:
			_input_key_up_events[physical_keycode] = int(_input_key_up_events.get(physical_keycode, 0)) + 1


func _record_touch_state(touch_index: int, pressed: bool, position: Vector2) -> void:
	if pressed:
		_input_touch_start_edges += 1
		_input_touches[touch_index] = true
		_input_touch_positions[touch_index] = position
	else:
		_input_touches.erase(touch_index)
		_input_touch_positions.erase(touch_index)


func _apply(command_name: String) -> Dictionary:
	_command_log.append(command_name)
	_apply_scene_state()
	command_applied.emit(command_name, get_state_snapshot())
	return {
		"ok": true,
		"command": command_name,
		"snapshot": get_state_snapshot()
	}


func _api_ok(op: String, value = null) -> Dictionary:
	_command_log.append("api:" + op)
	_apply_scene_state()
	command_applied.emit("api_call", get_state_snapshot())
	return {
		"ok": true,
		"command": "api_call",
		"value": value,
		"snapshot": get_state_snapshot()
	}


func _fail(command_name: String, message: String, context: Dictionary = {}) -> Dictionary:
	command_failed.emit(command_name, message)
	var details := context.duplicate(true)
	details["command"] = command_name
	details["message"] = message
	details["stack"] = get_stack()
	return {
		"ok": false,
		"error": message,
		"errorCode": message,
		"details": details,
		"command": command_name,
		"snapshot": get_state_snapshot()
	}


func _api_error_context(op: String, params: Dictionary, target: Object = null) -> Dictionary:
	return {
		"op": op,
		"target": String(params.get("target", "")),
		"property": String(params.get("property", "")),
		"method": String(params.get("method", "")),
		"className": target.get_class() if target != null else "",
		"params": params.duplicate(true)
	}


func _api_node_get(params: Dictionary) -> Dictionary:
	var node_path := String(params.get("path", ""))
	var handle := String(params.get("handle", node_path))
	var node := get_node_or_null(node_path)
	if node == null:
		return _fail("api_call", "node_not_found")
	_api_handles[handle] = node
	return _api_ok("papi.node.get", _encode_object_ref(handle, node))


func _api_node_create(params: Dictionary) -> Dictionary:
	var api_class_name := String(params.get("className", "Node"))
	var handle := String(params.get("handle", api_class_name))
	if not ClassDB.class_exists(api_class_name):
		return _fail("api_call", "class_not_found")
	var node = ClassDB.instantiate(api_class_name)
	if node == null:
		return _fail("api_call", "class_instantiate_failed")
	_api_handles[handle] = node
	return _api_ok("papi.class.create", _encode_object_ref(handle, node))


func _api_papi_class_create(params: Dictionary) -> Dictionary:
	var args = params.get("args", [])
	if typeof(args) == TYPE_ARRAY and args.size() > 0:
		return _fail("api_call", "constructor_args_unsupported")
	var result := _api_node_create(params)
	if result.get("ok", false):
		result["papi"] = true
	return result


func _api_node_add_child(params: Dictionary) -> Dictionary:
	var parent := _resolve_node(String(params.get("parent", "")))
	var child := _resolve_node(String(params.get("child", "")))
	if parent == null or child == null:
		return _fail("api_call", "node_handle_not_found")
	parent.add_child(child)
	return _api_ok("papi.node.add_child")


func _api_node_remove_child(params: Dictionary) -> Dictionary:
	var parent := _resolve_node(String(params.get("parent", "")))
	var child := _resolve_node(String(params.get("child", "")))
	if parent == null or child == null:
		return _fail("api_call", "node_handle_not_found")
	parent.remove_child(child)
	return _api_ok("papi.node.remove_child")


func _api_node_get_child(params: Dictionary) -> Dictionary:
	var parent := _resolve_node(String(params.get("parent", "")))
	if parent == null:
		return _fail("api_call", "node_handle_not_found")
	var index := int(params.get("index", 0))
	if index < 0 or index >= parent.get_child_count():
		return _fail("api_call", "child_index_out_of_range")
	var handle := String(params.get("handle", "child_%s_%d" % [params.get("parent", ""), index]))
	var child := parent.get_child(index)
	_api_handles[handle] = child
	return _api_ok("papi.node.get_child", _encode_object_ref(handle, child))


func _api_node_get_parent(params: Dictionary) -> Dictionary:
	var child := _resolve_node(String(params.get("child", "")))
	if child == null:
		return _fail("api_call", "node_handle_not_found")
	var parent := child.get_parent()
	if parent == null:
		return _fail("api_call", "parent_not_found")
	var handle := String(params.get("handle", "parent_%s" % [params.get("child", "")]))
	_api_handles[handle] = parent
	return _api_ok("papi.node.get_parent", _encode_object_ref(handle, parent))


func _api_node_get_tree(params: Dictionary) -> Dictionary:
	var tree := get_tree()
	var handle := String(params.get("handle", "scene_tree"))
	_api_handles[handle] = tree
	return _api_ok("papi.node.get_tree", _encode_object_ref(handle, tree))


func _api_node_queue_free(params: Dictionary) -> Dictionary:
	var target_handle := String(params.get("target", ""))
	var target := _resolve_node(target_handle)
	if target == null:
		return _fail("api_call", "node_handle_not_found")
	target.queue_free()
	_api_handles.erase(target_handle)
	return _api_ok("papi.node.queue_free")


func _api_object_set(params: Dictionary) -> Dictionary:
	var target := _resolve_object(String(params.get("target", "")))
	if target == null:
		return _fail("api_call", "object_handle_not_found", _api_error_context("papi.object.set", params))
	var property_name := String(params.get("property", ""))
	if property_name == "":
		return _fail("api_call", "missing_property", _api_error_context("papi.object.set", params, target))
	if not _object_has_property(target, property_name):
		return _fail("api_call", "property_not_found", _api_error_context("papi.object.set", params, target))
	target.set(property_name, _decode_variant(params.get("value")))
	return _api_ok("papi.object.set")


func _api_object_get(params: Dictionary) -> Dictionary:
	var target := _resolve_object(String(params.get("target", "")))
	if target == null:
		return _fail("api_call", "object_handle_not_found", _api_error_context("papi.object.get", params))
	var property_name := String(params.get("property", ""))
	if property_name == "":
		return _fail("api_call", "missing_property", _api_error_context("papi.object.get", params, target))
	if not _object_has_property(target, property_name):
		return _fail("api_call", "property_not_found", _api_error_context("papi.object.get", params, target))
	var value = target.get(property_name)
	return _api_ok("papi.object.get", _encode_variant(value))


func _api_object_call(params: Dictionary) -> Dictionary:
	var target := _resolve_object(String(params.get("target", "")))
	if target == null:
		return _fail("api_call", "object_handle_not_found", _api_error_context("papi.object.call", params))
	var method_name := String(params.get("method", ""))
	if method_name == "":
		return _fail("api_call", "missing_method", _api_error_context("papi.object.call", params, target))
	var args := []
	var raw_args = params.get("args", [])
	if typeof(raw_args) == TYPE_ARRAY:
		for arg in raw_args:
			args.append(_decode_variant(arg))
	if target == Input:
		var input_result := _api_input_call(method_name, args)
		if bool(input_result.get("handled", false)):
			if bool(input_result.get("ok", false)):
				return _api_ok("papi.object.call", _encode_variant(input_result.get("value")))
			return _fail("api_call", String(input_result.get("error", "input_call_failed")), _api_error_context("papi.object.call", params, target))
	if not target.has_method(method_name):
		return _fail("api_call", "method_not_found", _api_error_context("papi.object.call", params, target))
	var value = target.callv(method_name, args)
	return _api_ok("papi.object.call", _encode_variant(value))


func _api_object_release(params: Dictionary) -> Dictionary:
	var target_handle := String(params.get("target", ""))
	_api_handles.erase(target_handle)
	_api_signal_callbacks.erase(target_handle)
	return _api_ok("papi.object.release")


func _api_object_is_valid(params: Dictionary) -> Dictionary:
	var target := _resolve_object(String(params.get("target", "")))
	return _api_ok("papi.object.is_valid", is_instance_valid(target))


func _api_resource_load(params: Dictionary) -> Dictionary:
	var resource_path := String(params.get("path", ""))
	var handle := String(params.get("handle", resource_path))
	var resource = ResourceLoader.load(resource_path)
	if resource == null:
		return _fail("api_call", "resource_not_found")
	_api_handles[handle] = resource
	return _api_ok("papi.resource.load", _encode_object_ref(handle, resource))


func _api_scene_instantiate(params: Dictionary) -> Dictionary:
	var scene_path := String(params.get("path", ""))
	var handle := String(params.get("handle", scene_path))
	var packed_scene := ResourceLoader.load(scene_path) as PackedScene
	if packed_scene == null:
		return _fail("api_call", "packed_scene_not_found")
	var node := packed_scene.instantiate()
	if node == null:
		return _fail("api_call", "scene_instantiate_failed")
	_api_handles[handle] = node
	return _api_ok("papi.scene.instantiate", _encode_object_ref(handle, node))


func _api_scene_change_to_file(params: Dictionary) -> Dictionary:
	var scene_path := String(params.get("path", ""))
	var err := get_tree().change_scene_to_file(scene_path)
	if err != OK:
		return _fail("api_call", "change_scene_failed")
	return _api_ok("papi.scene.change_to_file")


func _api_scene_reload_current(_params: Dictionary) -> Dictionary:
	var err := get_tree().reload_current_scene()
	if err != OK:
		return _fail("api_call", "reload_scene_failed")
	return _api_ok("papi.scene.reload_current")


func _api_singleton_get(params: Dictionary) -> Dictionary:
	var singleton_name := String(params.get("name", ""))
	var handle := String(params.get("handle", singleton_name))
	var singleton = Engine if singleton_name == "Engine" else Input if singleton_name == "Input" else null
	if singleton == null and Engine.has_singleton(singleton_name):
		singleton = Engine.get_singleton(singleton_name)
	if singleton == null:
		return _fail("api_call", "singleton_not_found")
	_api_handles[handle] = singleton
	return _api_ok("papi.singleton.get", _encode_object_ref(handle, singleton))


func _api_input_call(method_name: String, args: Array) -> Dictionary:
	match method_name:
		"get_mouse_button_down":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_button" }
			return { "handled": true, "ok": true, "value": _consume_input_edge(_input_mouse_down_buttons, int(args[0])) }
		"get_mouse_button_up":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_button" }
			return { "handled": true, "ok": true, "value": _consume_input_edge(_input_mouse_up_buttons, int(args[0])) }
		"get_mouse_button":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_button" }
			return { "handled": true, "ok": true, "value": Input.is_mouse_button_pressed(int(args[0])) }
		"get_touch_count":
			var touch_count := _consume_touch_count()
			return { "handled": true, "ok": true, "value": touch_count }
		"get_touch_position":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_touch_index" }
			return { "handled": true, "ok": true, "value": _get_touch_position(int(args[0])) }
		"get_touch_positions":
			return { "handled": true, "ok": true, "value": _get_touch_positions() }
		"get_mouse_position":
			return { "handled": true, "ok": true, "value": _input_mouse_position }
		"get_key_down":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_keycode" }
			return { "handled": true, "ok": true, "value": _consume_input_edge(_input_key_down_events, int(args[0])) }
		"get_key_up":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_keycode" }
			return { "handled": true, "ok": true, "value": _consume_input_edge(_input_key_up_events, int(args[0])) }
		"is_key_pressed":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_keycode" }
			return { "handled": true, "ok": true, "value": Input.is_key_pressed(int(args[0])) }
		"is_physical_key_pressed":
			if args.size() < 1:
				return { "handled": true, "ok": false, "error": "missing_input_keycode" }
			return { "handled": true, "ok": true, "value": Input.is_physical_key_pressed(int(args[0])) }
	return { "handled": false }


func _consume_input_edge(edges: Dictionary, button: int) -> bool:
	var count := int(edges.get(button, 0))
	if count <= 0:
		return false
	if count == 1:
		edges.erase(button)
	else:
		edges[button] = count - 1
	return true


func _consume_touch_count() -> int:
	if _input_touches.size() > 0:
		_input_touch_start_edges = 0
		return _input_touches.size()
	if _input_touch_start_edges > 0:
		_input_touch_start_edges -= 1
		return 1
	return 0


func _get_touch_position(touch_index: int) -> Vector2:
	return _input_touch_positions.get(touch_index, Vector2.ZERO)


func _get_touch_positions() -> Array:
	var positions := []
	var touch_indices := _input_touches.keys()
	touch_indices.sort()
	for touch_index in touch_indices:
		positions.append(_input_touch_positions.get(touch_index, Vector2.ZERO))
	return positions


func _api_signal_connect(params: Dictionary) -> Dictionary:
	var target_handle := String(params.get("target", ""))
	var target := _resolve_object(target_handle)
	if target == null:
		return _fail("api_call", "object_handle_not_found")
	var signal_name := String(params.get("signalName", ""))
	var callback_id := String(params.get("callbackId", ""))
	var signal_arg_count := _get_signal_argument_count(target, signal_name)
	var callable := _make_signal_callable(signal_arg_count, callback_id, signal_name)
	_api_signal_callbacks[callback_id] = {
		"target": target_handle,
		"signalName": signal_name,
		"callable": callable,
		"argCount": signal_arg_count
	}
	if target.has_signal(signal_name):
		if not target.is_connected(signal_name, callable):
			target.connect(signal_name, callable)
	return _api_ok("papi.signal.connect", {
		"callbackId": callback_id,
		"signalName": signal_name
	})


func _api_signal_disconnect(params: Dictionary) -> Dictionary:
	var target_handle := String(params.get("target", ""))
	var target := _resolve_object(target_handle)
	if target == null:
		return _fail("api_call", "object_handle_not_found")
	var signal_name := String(params.get("signalName", ""))
	var callback_id := String(params.get("callbackId", ""))
	var registration: Dictionary = _api_signal_callbacks.get(callback_id, {})
	var callable: Callable = registration.get("callable", _make_signal_callable(
		int(registration.get("argCount", _get_signal_argument_count(target, signal_name))),
		callback_id,
		signal_name
	))
	if target.has_signal(signal_name):
		if target.is_connected(signal_name, callable):
			target.disconnect(signal_name, callable)
	_api_signal_callbacks.erase(callback_id)
	return _api_ok("papi.signal.disconnect")


func _make_signal_callable(arg_count: int, callback_id: String, signal_name: String) -> Callable:
	match mini(arg_count, 4):
		0:
			return Callable(self, "_on_api_signal_0").bind(callback_id, signal_name)
		1:
			return Callable(self, "_on_api_signal_1").bind(callback_id, signal_name)
		2:
			return Callable(self, "_on_api_signal_2").bind(callback_id, signal_name)
		3:
			return Callable(self, "_on_api_signal_3").bind(callback_id, signal_name)
		_:
			return Callable(self, "_on_api_signal_4").bind(callback_id, signal_name)


func _get_signal_argument_count(target: Object, signal_name: String) -> int:
	for signal_info in target.get_signal_list():
		if String(signal_info.get("name", "")) == signal_name:
			var args = signal_info.get("args", [])
			if typeof(args) == TYPE_ARRAY:
				return args.size()
			return 0
	return 0


func _on_api_signal_0(callback_id: String, signal_name: String) -> void:
	_record_api_signal(callback_id, signal_name, [])


func _on_api_signal_1(arg0, callback_id: String, signal_name: String) -> void:
	_record_api_signal(callback_id, signal_name, [arg0])


func _on_api_signal_2(arg0, arg1, callback_id: String, signal_name: String) -> void:
	_record_api_signal(callback_id, signal_name, [arg0, arg1])


func _on_api_signal_3(arg0, arg1, arg2, callback_id: String, signal_name: String) -> void:
	_record_api_signal(callback_id, signal_name, [arg0, arg1, arg2])


func _on_api_signal_4(arg0, arg1, arg2, arg3, callback_id: String, signal_name: String) -> void:
	_record_api_signal(callback_id, signal_name, [arg0, arg1, arg2, arg3])


func _record_api_signal(callback_id: String, signal_name: String, args: Array) -> void:
	var encoded_args := []
	for arg in args:
		encoded_args.append(_encode_variant(arg))
	var event := {
		"callbackId": callback_id,
		"signalName": signal_name,
		"args": encoded_args
	}
	_api_events.append(event)
	_emit_web_event("godot.signal", event)


func _emit_web_event(event_type: String, payload: Dictionary) -> void:
	var event := {
		"type": event_type,
		"payload": payload,
		"timestamp": Time.get_ticks_msec()
	}
	var event_json := JSON.stringify(event)
	var receiver_root = _get_web_event_receiver()
	if receiver_root == null:
		return
	receiver_root.__jsbradgeReceiveGodotEvent(event_json)


func _get_web_event_receiver():
	var window = JavaScriptBridge.get_interface("window")
	var global_this = JavaScriptBridge.get_interface("globalThis")
	var game_global = JavaScriptBridge.get_interface("GameGlobal")
	for root in [window, global_this, game_global]:
		if root == null:
			continue
		var receiver = root["__jsbradgeReceiveGodotEvent"]
		if receiver != null:
			return root
	return null


func _resolve_object(handle: String) -> Object:
	if handle == "Input":
		return Input
	if handle == "Engine":
		return Engine
	return _api_handles.get(handle) as Object


func _resolve_node(handle: String) -> Node:
	return _api_handles.get(handle) as Node


func _object_has_property(target: Object, property_name: String) -> bool:
	for property in target.get_property_list():
		if String(property.get("name", "")) == property_name:
			return true
	return false


func _encode_object_ref(handle: String, object: Object) -> Dictionary:
	return {
		"__godotType": "ObjectRef",
		"handle": handle,
		"className": object.get_class()
	}


func _encode_object_ref_for_variant(object: Object):
	if object == null:
		return null
	for handle in _api_handles.keys():
		if _api_handles[handle] == object:
			return _encode_object_ref(String(handle), object)
	var handle := "papi_ret_%d_%s" % [_next_object_handle_id, object.get_class()]
	_next_object_handle_id += 1
	_api_handles[handle] = object
	return {
		"__godotType": "ObjectRef",
		"handle": handle,
		"className": object.get_class(),
		"objectId": object.get_instance_id()
	}


func _remember_variant_handle(value) -> String:
	var handle := "variant_%d" % _next_variant_handle_id
	_next_variant_handle_id += 1
	_api_variant_handles[handle] = value
	return handle


func _decode_variant(value):
	if typeof(value) == TYPE_DICTIONARY:
		var dict := value as Dictionary
		match String(dict.get("__godotType", "")):
			"Vector2":
				return Vector2(float(dict.get("x", 0.0)), float(dict.get("y", 0.0)))
			"Vector2i":
				return Vector2i(int(dict.get("x", 0)), int(dict.get("y", 0)))
			"Color":
				return Color(
					float(dict.get("r", 0.0)),
					float(dict.get("g", 0.0)),
					float(dict.get("b", 0.0)),
					float(dict.get("a", 1.0))
				)
			"Vector3":
				return Vector3(
					float(dict.get("x", 0.0)),
					float(dict.get("y", 0.0)),
					float(dict.get("z", 0.0))
				)
			"Vector3i":
				return Vector3i(
					int(dict.get("x", 0)),
					int(dict.get("y", 0)),
					int(dict.get("z", 0))
				)
			"Vector4":
				return Vector4(
					float(dict.get("x", 0.0)),
					float(dict.get("y", 0.0)),
					float(dict.get("z", 0.0)),
					float(dict.get("w", 0.0))
				)
			"Vector4i":
				return Vector4i(
					int(dict.get("x", 0)),
					int(dict.get("y", 0)),
					int(dict.get("z", 0)),
					int(dict.get("w", 0))
				)
			"Rect2":
				var raw_position = dict.get("position", {})
				var raw_size = dict.get("size", {})
				return Rect2(_decode_variant(raw_position), _decode_variant(raw_size))
			"Rect2i":
				var raw_position_i = dict.get("position", {})
				var raw_size_i = dict.get("size", {})
				return Rect2i(_decode_variant(raw_position_i), _decode_variant(raw_size_i))
			"Quaternion":
				return Quaternion(
					float(dict.get("x", 0.0)),
					float(dict.get("y", 0.0)),
					float(dict.get("z", 0.0)),
					float(dict.get("w", 1.0))
				)
			"Plane":
				return Plane(
					_decode_variant(dict.get("normal", {
						"__godotType": "Vector3",
						"x": 0.0,
						"y": 1.0,
						"z": 0.0
					})),
					float(dict.get("d", 0.0))
				)
			"Basis":
				return Basis(
					_decode_variant(dict.get("x", {
						"__godotType": "Vector3",
						"x": 1.0,
						"y": 0.0,
						"z": 0.0
					})),
					_decode_variant(dict.get("y", {
						"__godotType": "Vector3",
						"x": 0.0,
						"y": 1.0,
						"z": 0.0
					})),
					_decode_variant(dict.get("z", {
						"__godotType": "Vector3",
						"x": 0.0,
						"y": 0.0,
						"z": 1.0
					}))
				)
			"Transform2D":
				return Transform2D(
					_decode_variant(dict.get("x", {
						"__godotType": "Vector2",
						"x": 1.0,
						"y": 0.0
					})),
					_decode_variant(dict.get("y", {
						"__godotType": "Vector2",
						"x": 0.0,
						"y": 1.0
					})),
					_decode_variant(dict.get("origin", {
						"__godotType": "Vector2",
						"x": 0.0,
						"y": 0.0
					}))
				)
			"Transform3D":
				return Transform3D(
					_decode_variant(dict.get("basis", {
						"__godotType": "Basis"
					})),
					_decode_variant(dict.get("origin", {
						"__godotType": "Vector3",
						"x": 0.0,
						"y": 0.0,
						"z": 0.0
					}))
				)
			"Projection":
				return Projection(
					_decode_variant(dict.get("x", {
						"__godotType": "Vector4",
						"x": 1.0,
						"y": 0.0,
						"z": 0.0,
						"w": 0.0
					})),
					_decode_variant(dict.get("y", {
						"__godotType": "Vector4",
						"x": 0.0,
						"y": 1.0,
						"z": 0.0,
						"w": 0.0
					})),
					_decode_variant(dict.get("z", {
						"__godotType": "Vector4",
						"x": 0.0,
						"y": 0.0,
						"z": 1.0,
						"w": 0.0
					})),
					_decode_variant(dict.get("w", {
						"__godotType": "Vector4",
						"x": 0.0,
						"y": 0.0,
						"z": 0.0,
						"w": 1.0
					}))
				)
			"RID":
				var rid_handle := String(dict.get("handle", ""))
				if rid_handle != "" and _api_variant_handles.has(rid_handle):
					return _api_variant_handles[rid_handle]
				return RID()
			"Callable":
				var callable_handle := String(dict.get("handle", ""))
				if callable_handle != "" and _api_variant_handles.has(callable_handle):
					return _api_variant_handles[callable_handle]
				var callable_target = _decode_variant(dict.get("target", null))
				var callable_method := String(dict.get("method", ""))
				if callable_target != null and callable_method != "":
					return Callable(callable_target, callable_method)
				return Callable()
			"Signal":
				var signal_handle := String(dict.get("handle", ""))
				if signal_handle != "" and _api_variant_handles.has(signal_handle):
					return _api_variant_handles[signal_handle]
				var signal_target = _decode_variant(dict.get("target", null))
				var signal_name := String(dict.get("signalName", ""))
				if signal_target != null and signal_name != "":
					return Signal(signal_target, signal_name)
				return Signal()
			"ObjectRef":
				return _resolve_object(String(dict.get("handle", "")))
		var decoded := {}
		for key in dict.keys():
			decoded[key] = _decode_variant(dict[key])
		return decoded
	if typeof(value) == TYPE_ARRAY:
		var result := []
		for item in value:
			result.append(_decode_variant(item))
		return result
	return value


func _encode_variant(value):
	if value is Vector2:
		return {
			"__godotType": "Vector2",
			"x": value.x,
			"y": value.y
		}
	if value is Vector2i:
		return {
			"__godotType": "Vector2i",
			"x": value.x,
			"y": value.y
		}
	if value is Color:
		return {
			"__godotType": "Color",
			"r": value.r,
			"g": value.g,
			"b": value.b,
			"a": value.a
		}
	if value is Vector3:
		return {
			"__godotType": "Vector3",
			"x": value.x,
			"y": value.y,
			"z": value.z
		}
	if value is Vector3i:
		return {
			"__godotType": "Vector3i",
			"x": value.x,
			"y": value.y,
			"z": value.z
		}
	if value is Vector4:
		return {
			"__godotType": "Vector4",
			"x": value.x,
			"y": value.y,
			"z": value.z,
			"w": value.w
		}
	if value is Vector4i:
		return {
			"__godotType": "Vector4i",
			"x": value.x,
			"y": value.y,
			"z": value.z,
			"w": value.w
		}
	if value is Rect2:
		return {
			"__godotType": "Rect2",
			"position": _encode_variant(value.position),
			"size": _encode_variant(value.size)
		}
	if value is Rect2i:
		return {
			"__godotType": "Rect2i",
			"position": _encode_variant(value.position),
			"size": _encode_variant(value.size)
		}
	if value is Quaternion:
		return {
			"__godotType": "Quaternion",
			"x": value.x,
			"y": value.y,
			"z": value.z,
			"w": value.w
		}
	if value is Plane:
		return {
			"__godotType": "Plane",
			"normal": _encode_variant(value.normal),
			"d": value.d
		}
	if value is Basis:
		return {
			"__godotType": "Basis",
			"x": _encode_variant(value.x),
			"y": _encode_variant(value.y),
			"z": _encode_variant(value.z)
		}
	if value is Transform2D:
		return {
			"__godotType": "Transform2D",
			"x": _encode_variant(value.x),
			"y": _encode_variant(value.y),
			"origin": _encode_variant(value.origin)
		}
	if value is Transform3D:
		return {
			"__godotType": "Transform3D",
			"basis": _encode_variant(value.basis),
			"origin": _encode_variant(value.origin)
		}
	if value is Projection:
		return {
			"__godotType": "Projection",
			"x": _encode_variant(value.x),
			"y": _encode_variant(value.y),
			"z": _encode_variant(value.z),
			"w": _encode_variant(value.w)
		}
	if value is RID:
		return {
			"__godotType": "RID",
			"id": value.get_id(),
			"valid": value.is_valid(),
			"handle": _remember_variant_handle(value)
		}
	if value is Callable:
		var callable_object: Object = value.get_object()
		var callable_result := {
			"__godotType": "Callable",
			"method": String(value.get_method()),
			"objectId": value.get_object_id(),
			"custom": value.is_custom(),
			"handle": _remember_variant_handle(value)
		}
		if callable_object != null:
			callable_result["target"] = _encode_object_ref_for_variant(callable_object)
		return callable_result
	if value is Signal:
		var signal_object: Object = value.get_object()
		var signal_result := {
			"__godotType": "Signal",
			"signalName": String(value.get_name()),
			"objectId": value.get_object_id(),
			"handle": _remember_variant_handle(value)
		}
		if signal_object != null:
			signal_result["target"] = _encode_object_ref_for_variant(signal_object)
		return signal_result
	if value is Object:
		for handle in _api_handles.keys():
			if _api_handles[handle] == value:
				return _encode_object_ref(String(handle), value)
		return _encode_object_ref_for_variant(value)
	if typeof(value) == TYPE_ARRAY:
		var encoded_array := []
		for item in value:
			encoded_array.append(_encode_variant(item))
		return encoded_array
	if typeof(value) == TYPE_DICTIONARY:
		var encoded_dict := {}
		for key in value.keys():
			encoded_dict[key] = _encode_variant(value[key])
		return encoded_dict
	return value


func _apply_scene_state() -> void:
	var status_label := get_node_or_null(status_label_path) as Label
	if status_label:
		status_label.text = _status_text if _status_text != "" else "Bridge %s: %s" % [_status, _screen]

	var log_label := get_node_or_null(log_label_path) as Label
	if log_label:
		log_label.text = "\n".join(_command_log)

	var player := get_node_or_null(player_path) as Control
	if player:
		player.visible = bool(_player.get("spawned", false))
		player.position = Vector2(float(_player.get("x", 0.0)), float(_player.get("y", 0.0)))
