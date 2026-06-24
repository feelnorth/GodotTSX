extends Node
class_name WebPapiDispatcher

@export var runtime_path: NodePath = NodePath("../JsBradgeRuntime")
@export var dispatcher_backend := "web-wasm-typed-abi"
@export var runtime_platform := "web"

var _runtime: Node
var _web_dispatch_callback = null


func _ready() -> void:
	_runtime = get_node_or_null(runtime_path)
	if _runtime == null:
		push_error("WebPapiDispatcher requires a JsBradgeRuntime node.")
		return
	if not _runtime.has_method("prepare_papi_dispatcher"):
		push_error("JsBradgeRuntime.prepare_papi_dispatcher is required for Web/WASM typed ABI dispatch.")
		return
	_runtime.prepare_papi_dispatcher({
		"dispatcherBackend": dispatcher_backend,
		"runtimePlatform": runtime_platform,
		"requestedEngine": "minigame-host-jsvm",
		"bundleName": "mini-game-host"
	})
	_register_web_dispatcher()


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


func register_external_object(handle: String, object: Object, type_hint: String = "") -> Dictionary:
	if _runtime == null:
		return _fail("api_call", "runtime_missing")
	if not _runtime.has_method("register_external_object"):
		return _fail("api_call", "runtime_register_external_object_missing")
	return _runtime.register_external_object(handle, object, type_hint)


func ensure_object_ref(object: Object, preferred_handle: String = ""):
	if object == null:
		return null
	var handle := preferred_handle
	if handle == "":
		handle = "web_object_%d" % object.get_instance_id()
	var result := register_external_object(handle, object, object.get_class())
	if bool(result.get("ok", false)):
		return result.get("value")
	return null


func emit_web_event(event_type: String, payload: Dictionary) -> void:
	var event := {
		"type": event_type,
		"payload": payload.duplicate(true),
		"timestamp": Time.get_ticks_msec()
	}
	var event_json := JSON.stringify(event)
	var receiver_root = _get_web_event_receiver()
	if receiver_root == null:
		return
	receiver_root.__jsbradgeReceiveGodotEvent(event_json)


func get_state_snapshot() -> Dictionary:
	var runtime_snapshot := {}
	if _runtime != null and _runtime.has_method("get_runtime_snapshot"):
		runtime_snapshot = _runtime.get_runtime_snapshot()
	return {
		"dispatcherBackend": dispatcher_backend,
		"runtimePlatform": runtime_platform,
		"runtime": runtime_snapshot
	}


func _register_web_dispatcher() -> void:
	var window = JavaScriptBridge.get_interface("window")
	var global_this = JavaScriptBridge.get_interface("globalThis")
	var game_global = JavaScriptBridge.get_interface("GameGlobal")
	if window == null and global_this == null and game_global == null:
		print("[JsBradge] WebPapiDispatcher.web_dispatcher_skipped_non_web")
		return
	_web_dispatch_callback = JavaScriptBridge.create_callback(Callable(self, "_on_web_dispatch_json"))
	var registered_roots: Array[String] = []
	if window != null:
		window["__jsbradgeDispatchJson"] = _web_dispatch_callback
		window["__jsbradgeGodotPapiDispatchReady"] = true
		window["__jsbradgeGodotPapiDispatcherBackend"] = dispatcher_backend
		registered_roots.append("window")
	if global_this != null:
		global_this["__jsbradgeDispatchJson"] = _web_dispatch_callback
		global_this["__jsbradgeGodotPapiDispatchReady"] = true
		global_this["__jsbradgeGodotPapiDispatcherBackend"] = dispatcher_backend
		registered_roots.append("globalThis")
	if game_global != null:
		game_global["__jsbradgeDispatchJson"] = _web_dispatch_callback
		game_global["__jsbradgeGodotPapiDispatchReady"] = true
		game_global["__jsbradgeGodotPapiDispatcherBackend"] = dispatcher_backend
		registered_roots.append("GameGlobal")
	print("[JsBradge] WebPapiDispatcher.web_wasm_typed_abi_dispatcher_registered roots=%s" % ",".join(registered_roots))


func _on_web_dispatch_json(args: Array) -> String:
	if args.is_empty():
		return JSON.stringify(_fail("json", "missing_web_dispatch_json"))
	return JSON.stringify(dispatch_json(String(args[0])))


func _handle_api_call(payload: Dictionary) -> Dictionary:
	if _runtime == null:
		return _fail("api_call", "runtime_missing")
	var op := String(payload.get("op", ""))
	var params = payload.get("params", {})
	if op == "":
		return _fail("api_call", "missing_api_operation")
	if typeof(params) != TYPE_DICTIONARY:
		return _fail("api_call", "api_params_must_be_dictionary")
	if not _runtime.has_method("dispatch_api_call"):
		return _fail("api_call", "runtime_dispatch_api_call_missing")
	var result: Dictionary = _runtime.dispatch_api_call(op, params)
	if result.has("snapshot") and typeof(result["snapshot"]) == TYPE_DICTIONARY:
		result["snapshot"]["dispatcherBackend"] = dispatcher_backend
	result["dispatcherBackend"] = dispatcher_backend
	return result


func _handle_api_batch(payload: Dictionary) -> Dictionary:
	var commands = payload.get("commands", [])
	if typeof(commands) != TYPE_ARRAY:
		return _fail("api_batch", "commands_must_be_array")
	var results := []
	for command in commands:
		if typeof(command) != TYPE_DICTIONARY:
			results.append(_fail("api_batch", "command_must_be_dictionary"))
		else:
			results.append(dispatch(command))
	return {
		"ok": true,
		"command": "api_batch",
		"value": results,
		"snapshot": get_state_snapshot()
	}


func _fail(command_name: String, message: String, context: Dictionary = {}) -> Dictionary:
	var details := context.duplicate(true)
	details["command"] = command_name
	details["message"] = message
	return {
		"ok": false,
		"error": message,
		"errorCode": message,
		"details": details,
		"command": command_name,
		"snapshot": get_state_snapshot()
	}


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
