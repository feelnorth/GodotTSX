extends Node
class_name JsBehaviourHost

signal js_behaviour_event(event_type: String, payload: Dictionary)

@export var bridge_runtime_path: NodePath = NodePath("../BridgeRuntime")
@export var editor_ts_host_client_path: NodePath = NodePath("../EditorTsHostClient")
@export var runtime_backend_path: NodePath = NodePath("../JsBradgeRuntime")
@export var editor_ts_host_required := false
@export var target_node_path: NodePath = NodePath("..")
@export var js_class_name := ""
@export var object_handle := ""
@export var auto_process_updates := true
@export var process_update_interval_sec := 0.0
@export var trigger_sources: Array[NodePath] = []

var _bridge: Object
var _editor_ts_host: Object
var _editor_ts_host_failed := false
var _target: Node
var _started := false
var _process_accumulator := 0.0
var _debug_events: Array[Dictionary] = []


func _ready() -> void:
	call_deferred("_start_behaviour_host")


func _process(delta: float) -> void:
	if not _started or not auto_process_updates:
		return
	if process_update_interval_sec > 0.0:
		_process_accumulator += delta
		if _process_accumulator < process_update_interval_sec:
			return
		delta = _process_accumulator
		_process_accumulator = 0.0
	_emit_behaviour_event("godot.behaviour.update", {
		"className": js_class_name,
		"handle": object_handle,
		"delta": delta
	})


func get_debug_events() -> Array[Dictionary]:
	return _debug_events.duplicate(true)


func emit_trigger_enter(other: Object) -> void:
	_on_body_entered(other)


func _start_behaviour_host() -> void:
	_bridge = _resolve_bridge()
	_editor_ts_host = _resolve_editor_ts_host()
	_target = _resolve_target()
	if _bridge == null:
		push_error("JsBehaviourHost requires a BridgeRuntime node.")
		return
	if _target == null:
		push_error("JsBehaviourHost target node was not found.")
		return
	if js_class_name == "":
		push_error("JsBehaviourHost requires js_class_name.")
		return
	if object_handle == "":
		object_handle = _default_object_handle(_target)
	if editor_ts_host_required and not _editor_ts_host_is_available():
		_fail_editor_ts_host_required()
		return

	var object_ref = null
	if _bridge.has_method("register_external_object"):
		var result: Dictionary = _bridge.register_external_object(object_handle, _target)
		if not bool(result.get("ok", false)):
			push_error("JsBehaviourHost failed to register target: %s" % String(result.get("error", "unknown")))
			return
		object_ref = result.get("value")
	elif _bridge.has_method("ensure_object_ref"):
		object_ref = _bridge.ensure_object_ref(_target, object_handle)

	_connect_trigger_sources()
	_started = true
	_emit_behaviour_event("godot.behaviour.start", {
		"className": js_class_name,
		"handle": object_handle,
		"object": object_ref,
		"nodePath": String(_target.get_path()),
		"hostPath": String(get_path())
	})


func _resolve_bridge() -> Object:
	if bridge_runtime_path != NodePath(""):
		var bridge := get_node_or_null(bridge_runtime_path)
		if bridge != null:
			return bridge
	var parent := get_parent()
	if parent != null:
		var sibling := parent.get_node_or_null("BridgeRuntime")
		if sibling != null:
			return sibling
	return null


func _resolve_editor_ts_host() -> Object:
	if editor_ts_host_client_path != NodePath(""):
		var configured := get_node_or_null(editor_ts_host_client_path)
		if configured != null:
			return configured
	var parent := get_parent()
	if parent != null:
		var sibling := parent.get_node_or_null("EditorTsHostClient")
		if sibling != null:
			return sibling
		var grandparent := parent.get_parent()
		if grandparent != null:
			var root_sibling := grandparent.get_node_or_null("EditorTsHostClient")
			if root_sibling != null:
				return root_sibling
	if _bridge is Node:
		var bridge_parent := (_bridge as Node).get_parent()
		if bridge_parent != null:
			var bridge_sibling := bridge_parent.get_node_or_null("EditorTsHostClient")
			if bridge_sibling != null:
				return bridge_sibling
	var current_scene := get_tree().current_scene
	if current_scene != null:
		return current_scene.get_node_or_null("EditorTsHostClient")
	return null


func _resolve_target() -> Node:
	if target_node_path != NodePath(""):
		var target := get_node_or_null(target_node_path)
		if target != null:
			return target
	var parent := get_parent()
	return parent


func _connect_trigger_sources() -> void:
	for source_path in trigger_sources:
		var source := get_node_or_null(source_path)
		if source == null:
			continue
		var callable := Callable(self, "_on_body_entered").bind(source)
		if source.has_signal("body_entered") and not source.is_connected("body_entered", callable):
			source.connect("body_entered", callable)
		elif source.has_signal("area_entered") and not source.is_connected("area_entered", callable):
			source.connect("area_entered", callable)


func _on_body_entered(other: Object, source: Object = null) -> void:
	if not _started:
		return
	var trigger_ref = null
	if _bridge != null and _bridge.has_method("ensure_object_ref") and source != null:
		var preferred := "scored_trigger"
		if source is Node and String((source as Node).name) == "PrescoreTrigger":
			preferred = "prescore_trigger"
		trigger_ref = _bridge.ensure_object_ref(source, preferred)
	_emit_behaviour_event("godot.behaviour.trigger_enter", {
		"className": js_class_name,
		"handle": object_handle,
		"other": trigger_ref
	})


func _emit_behaviour_event(event_type: String, payload: Dictionary) -> void:
	var event := {
		"type": event_type,
		"payload": payload.duplicate(true),
		"timestamp": Time.get_ticks_msec()
	}
	_debug_events.append(event)
	if _debug_events.size() > 200:
		_debug_events.pop_front()
	js_behaviour_event.emit(event_type, payload)
	var runtime_backend := get_node_or_null(runtime_backend_path)
	if runtime_backend != null and runtime_backend.has_method("dispatch_behaviour_event"):
		runtime_backend.dispatch_behaviour_event(event)
		return
	if _editor_ts_host_is_available():
		_editor_ts_host.send_behaviour_event(event_type, payload)
		return
	if editor_ts_host_required:
		_fail_editor_ts_host_required()
		return
	if _bridge != null and _bridge.has_method("emit_web_event"):
		_bridge.emit_web_event(event_type, payload)


func _editor_ts_host_is_available() -> bool:
	if _editor_ts_host == null or not _editor_ts_host.has_method("send_behaviour_event"):
		return false
	if _editor_ts_host.has_method("is_connected_to_host"):
		return bool(_editor_ts_host.is_connected_to_host())
	if _editor_ts_host.has_method("get_snapshot"):
		var snapshot = _editor_ts_host.get_snapshot()
		if typeof(snapshot) == TYPE_DICTIONARY:
			return bool(snapshot.get("connected", false))
	return false


func _fail_editor_ts_host_required() -> void:
	_editor_ts_host_failed = true
	push_error("editor_ts_host_required")


func _default_object_handle(target: Node) -> String:
	return "jsb_%s_%d" % [String(target.name).replace(" ", "_"), target.get_instance_id()]
