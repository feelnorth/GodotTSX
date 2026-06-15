extends Node
class_name JsScriptComponent

const NATIVE_RUNTIME_SELECTION_PATH := "res://addons/jsbradge_runtime/native-runtime-selection.json"
const NATIVE_RUNTIME_SELECTION_FORWARD_KEYS := [
	"commercialSelectable",
	"dependencyStatus",
	"targetEvidenceRequired",
	"targetEvidenceClosed",
	"targetEvidenceGate",
	"targetEvidenceStatus",
	"runtimeBackend",
]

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
	if not manifest.is_empty():
		manifest["manifestPath"] = bundle_manifest_path
	var runtime_options := _load_native_runtime_selection_options()
	runtime_options["bundleName"] = String(manifest.get("name", js_class_name))
	if runtime_options.has("requestedEngine"):
		manifest["requestedEngine"] = runtime_options["requestedEngine"]
	if runtime_options.has("runtimePlatform"):
		manifest["runtimePlatform"] = runtime_options["runtimePlatform"]
	if not manifest.is_empty():
		for key in NATIVE_RUNTIME_SELECTION_FORWARD_KEYS:
			_copy_native_runtime_selection_field(runtime_options, manifest, key)
	if _runtime.has_method("initialize_runtime"):
		_runtime.initialize_runtime(runtime_options)
	if not manifest.is_empty() and _runtime.has_method("load_bundle_manifest"):
		_runtime.load_bundle_manifest(manifest)
	var object_ref = _register_target_object()
	if object_ref == null:
		return
	_started = true
	_dispatch("godot.behaviour.start", {
		"className": js_class_name,
		"handle": object_handle,
		"object": object_ref,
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


func _load_native_runtime_selection_options() -> Dictionary:
	var selection := _load_manifest(NATIVE_RUNTIME_SELECTION_PATH)
	var options := {}
	if selection.has("engine"):
		options["requestedEngine"] = String(selection.get("engine", ""))
	if selection.has("platform"):
		options["runtimePlatform"] = String(selection.get("platform", ""))
	for key in NATIVE_RUNTIME_SELECTION_FORWARD_KEYS:
		_copy_native_runtime_selection_field(selection, options, key)
	return options


func _copy_native_runtime_selection_field(source: Dictionary, target: Dictionary, key: String) -> void:
	if source.has(key):
		target[key] = source[key]


func _register_target_object() -> Variant:
	if not _runtime.has_method("register_external_object"):
		push_error("js_runtime_register_external_object_missing")
		return null
	var registration = _runtime.register_external_object(object_handle, _target, _target.get_class())
	if typeof(registration) != TYPE_DICTIONARY:
		push_error("js_runtime_register_external_object_invalid_response")
		return null
	if not bool(registration.get("ok", false)):
		var error_code := String(registration.get("errorCode", registration.get("error", "unknown")))
		push_error("js_runtime_register_external_object_failed: %s" % error_code)
		return null
	var object_ref = registration.get("value", null)
	if typeof(object_ref) != TYPE_DICTIONARY:
		push_error("js_runtime_register_external_object_value_missing")
		return null
	return object_ref
