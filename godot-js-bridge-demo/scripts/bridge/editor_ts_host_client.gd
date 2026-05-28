extends Node
class_name EditorTsHostClient

signal connected()
signal disconnected()
signal connected_to_host()
signal disconnected_from_host()
signal runtime_log(level: String, event: String, detail: Variant)
signal fatal_error(message: String, detail: Variant)

@export var host := "127.0.0.1"
@export var port := 19080
@export var auto_connect := false
@export var bridge_runtime_path: NodePath = NodePath("../BridgeRuntime")

var _tcp := StreamPeerTCP.new()
var _bridge: Object = null
var _buffer := ""
var _connected := false
var _pending_messages: Array[Dictionary] = []
var _recent_runtime_logs: Array[Dictionary] = []


func _ready() -> void:
	_bridge = get_node_or_null(bridge_runtime_path)
	var env_port := OS.get_environment("JSBRADGE_EDITOR_TS_HOST_PORT")
	if env_port != "":
		port = int(env_port)
	if auto_connect or OS.get_environment("JSBRADGE_EDITOR_TS_HOST_ENABLED") == "1":
		connect_to_host()


func _process(_delta: float) -> void:
	_tcp.poll()
	var status := _tcp.get_status()
	if status == StreamPeerTCP.STATUS_CONNECTED:
		if not _connected:
			_connected = true
			_emit_connected()
			_flush_pending_messages()
		_read_available_lines()
		return
	if _connected and status != StreamPeerTCP.STATUS_CONNECTED:
		_connected = false
		_emit_disconnected()


func connect_to_host() -> void:
	var status := _tcp.get_status()
	if status == StreamPeerTCP.STATUS_CONNECTED or status == StreamPeerTCP.STATUS_CONNECTING:
		return
	var err := _tcp.connect_to_host(host, port)
	if err != OK:
		fatal_error.emit("editor_ts_host_connect_failed", { "error": err, "host": host, "port": port })


func is_connected_to_host() -> bool:
	var status := _tcp.get_status()
	return _connected or status == StreamPeerTCP.STATUS_CONNECTING or status == StreamPeerTCP.STATUS_CONNECTED


func send_behaviour_event(event_type: String, payload: Dictionary) -> void:
	_send({
		"id": "godot-event-%d" % Time.get_ticks_msec(),
		"type": "behaviour_event",
		"timestamp": Time.get_ticks_msec(),
		"payload": {
			"event": {
				"type": event_type,
				"payload": payload
			}
		}
	})


func get_snapshot() -> Dictionary:
	return {
		"connected": _connected,
		"host": host,
		"port": port,
		"pendingMessageCount": _pending_messages.size(),
		"recentRuntimeLogs": _recent_runtime_logs.duplicate(true)
	}


func _read_available_lines() -> void:
	var available := _tcp.get_available_bytes()
	if available <= 0:
		return
	_buffer += _tcp.get_utf8_string(available)
	_drain_lines()


func _drain_lines() -> void:
	while _buffer.find("\n") >= 0:
		var line_end := _buffer.find("\n")
		var line := _buffer.substr(0, line_end).strip_edges()
		_buffer = _buffer.substr(line_end + 1)
		if line != "":
			_handle_line(line)


func _handle_line(line: String) -> void:
	var parsed = JSON.parse_string(line)
	if typeof(parsed) != TYPE_DICTIONARY:
		fatal_error.emit("editor_ts_host_invalid_json", { "line": line })
		return
	_handle_message(parsed)


func _handle_message(message: Dictionary) -> void:
	match String(message.get("type", "")):
		"api_call":
			_handle_api_call(message)
		"runtime_log":
			_handle_runtime_log(message)
		"fatal":
			_handle_fatal(message)
		_:
			runtime_log.emit("debug", "editor_ts_host_ignored_message", { "type": String(message.get("type", "")) })


func _handle_api_call(message: Dictionary) -> void:
	var request_id := String(message.get("id", ""))
	var payload = message.get("payload", {})
	var result := {
		"ok": false,
		"error": "bridge_runtime_missing",
		"errorCode": "bridge_runtime_missing",
		"details": {}
	}
	if _bridge != null and _bridge.has_method("dispatch") and typeof(payload) == TYPE_DICTIONARY:
		result = _bridge.dispatch({
			"type": "api_call",
			"payload": payload
		})
	elif typeof(payload) != TYPE_DICTIONARY:
		result["error"] = "api_call_payload_must_be_dictionary"
		result["errorCode"] = "api_call_payload_must_be_dictionary"
	var response_payload := result.duplicate(true)
	response_payload["requestId"] = request_id
	_send({
		"id": "%s:result" % request_id,
		"type": "api_result",
		"timestamp": Time.get_ticks_msec(),
		"payload": response_payload
	})


func _handle_runtime_log(message: Dictionary) -> void:
	var payload = message.get("payload", {})
	if typeof(payload) != TYPE_DICTIONARY:
		runtime_log.emit("warn", "runtime_log_payload_invalid", {})
		return
	var detail: Variant = payload["detail"] if payload.has("detail") else {}
	_record_runtime_log(String(payload.get("level", "info")), String(payload.get("event", "runtime_log")), detail)
	runtime_log.emit(
		String(payload.get("level", "info")),
		String(payload.get("event", "runtime_log")),
		detail
	)


func _record_runtime_log(level: String, event: String, detail: Variant) -> void:
	_recent_runtime_logs.append({
		"level": level,
		"event": event,
		"detail": detail,
		"timestamp": Time.get_ticks_msec()
	})
	while _recent_runtime_logs.size() > 100:
		_recent_runtime_logs.pop_front()


func _handle_fatal(message: Dictionary) -> void:
	var payload = message.get("payload", {})
	if typeof(payload) != TYPE_DICTIONARY:
		fatal_error.emit("editor_ts_host_fatal", {})
		return
	fatal_error.emit(String(payload.get("message", "editor_ts_host_fatal")), payload.duplicate(true))


func _send(message: Dictionary) -> void:
	if not _connected:
		_pending_messages.append(message)
		return
	var bytes := ("%s\n" % JSON.stringify(message)).to_utf8_buffer()
	var err := _tcp.put_data(bytes)
	if err != OK:
		_pending_messages.append(message)
		fatal_error.emit("editor_ts_host_send_failed", { "error": err })


func _flush_pending_messages() -> void:
	var messages := _pending_messages.duplicate(true)
	_pending_messages.clear()
	for message in messages:
		_send(message)


func _emit_connected() -> void:
	connected.emit()
	connected_to_host.emit()


func _emit_disconnected() -> void:
	disconnected.emit()
	disconnected_from_host.emit()
