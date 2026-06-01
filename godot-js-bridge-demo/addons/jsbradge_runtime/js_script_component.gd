extends Node
class_name JsScriptComponent

@export var runtime_path: NodePath = NodePath("/root/Main/JsBradgeRuntime")
@export var target_node_path: NodePath = NodePath("..")
@export_file("*.json") var bundle_manifest_path := "" # @export var bundle_manifest_path
@export var js_class_name := ""
@export var object_handle := ""
@export var auto_process_updates := true

var _runtime: Object
var _target: Node
var _started := false
var _last_dispatch_result = null
var _dispatch_results_by_type: Dictionary = {}
var _debug_events: Array[Dictionary] = []


func _ready() -> void:
	call_deferred("_start_js_component")


func _process(delta: float) -> void:
	if not _started or not auto_process_updates:
		return
	_dispatch("godot.behaviour.update", {
		"className": js_class_name,
		"handle": object_handle,
		"delta": delta
	})


func _start_js_component() -> void:
	_runtime = get_node_or_null(runtime_path)
	_target = get_node_or_null(target_node_path)
	if _runtime == null:
		push_error("js_runtime_missing")
		return
	if _target == null:
		push_error("js_component_target_missing")
		return
	if js_class_name == "":
		push_error("js_class_name_missing")
		return
	if object_handle == "":
		object_handle = "js_component_%s_%d" % [String(_target.name).replace(" ", "_"), _target.get_instance_id()]
	var manifest := _load_manifest(bundle_manifest_path) if bundle_manifest_path != "" else {}
	if _runtime.has_method("initialize_runtime"):
		_runtime.initialize_runtime({ "bundleName": String(manifest.get("name", js_class_name)) })
	if not manifest.is_empty() and _runtime.has_method("load_bundle_manifest"):
		_runtime.load_bundle_manifest(manifest)
	_started = true
	_dispatch("godot.behaviour.start", {
		"className": js_class_name,
		"handle": object_handle,
		"nodePath": String(_target.get_path())
	})


func _dispatch(event_type: String, payload: Dictionary) -> void:
	var event := {
		"type": event_type,
		"payload": payload,
		"timestamp": Time.get_ticks_msec()
	}
	_debug_events.append(event)
	if _debug_events.size() > 200:
		_debug_events.pop_front()
	if _runtime != null and _runtime.has_method("dispatch_behaviour_event"):
		_last_dispatch_result = _runtime.dispatch_behaviour_event(event)
		_dispatch_results_by_type[event_type] = _last_dispatch_result


func get_debug_snapshot() -> Dictionary:
	return {
		"started": _started,
		"runtimePath": String(runtime_path),
		"targetNodePath": String(target_node_path),
		"eventCount": _debug_events.size(),
		"lastDispatchResult": _last_dispatch_result if typeof(_last_dispatch_result) == TYPE_DICTIONARY else {},
		"dispatchResultsByType": _dispatch_results_by_type.duplicate(true),
	}


func _load_manifest(path: String) -> Dictionary:
	var file := FileAccess.open(path, FileAccess.READ)
	if file == null:
		return {}
	var parsed = JSON.parse_string(file.get_as_text())
	if typeof(parsed) == TYPE_DICTIONARY:
		return parsed
	return {}
