extends Node

const EXPECTED_SMOKE_LINE := "[jsbradge-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed"
const EXPECTED_PAPI_SMOKE_LINE := "[jsbradge-papi-dispatch-smoke] ok=true dispatcherBackend=native-cpp op=papi.node.get target=BasketballController result=ok"

@export var runtime_path: NodePath = NodePath("../JsBradgeRuntime")
@export var bridge_path: NodePath = NodePath("../BridgeRuntime")
@export var manager_path: NodePath = NodePath("..")
@export var smoke_timeout_frames := 180


func _ready() -> void:
	if not _smoke_enabled():
		return
	call_deferred("_run_smoke")


func _smoke_enabled() -> bool:
	if OS.get_environment("JSBRADGE_NATIVE_TARGET_SMOKE") == "1":
		return true
	for argument in OS.get_cmdline_args():
		if argument == "--jsbradge-native-target-smoke":
			return true
	return bool(ProjectSettings.get_setting("jsbradge/native_target_smoke", false))


func _run_smoke() -> void:
	var runtime := get_node_or_null(runtime_path)
	var bridge := get_node_or_null(bridge_path)
	var manager := get_node_or_null(manager_path)
	if runtime == null or bridge == null or manager == null:
		_fail("native_target_smoke_nodes_missing")
		return

	for _frame in range(smoke_timeout_frames):
		await get_tree().process_frame
		var snapshot: Dictionary = runtime.get_runtime_snapshot() if runtime.has_method("get_runtime_snapshot") else {}
		if bool(snapshot.get("initialized", false)) and bool(snapshot.get("bundleName", "") != ""):
			break

	var snapshot: Dictionary = runtime.get_runtime_snapshot() if runtime.has_method("get_runtime_snapshot") else {}
	var backend: Dictionary = snapshot.get("backend", {})
	var engine := String(backend.get("engine", "unknown"))
	var dispatcher_backend := String(snapshot.get("dispatcherBackend", ""))
	var summary := "[jsbradge-startup-summary] runtimeBackend=%s runtimeKind=embedded-js dispatcherBackend=%s" % [engine, dispatcher_backend]
	if engine == "v8":
		summary += " v8=enabled"
	print(summary)

	if not bool(snapshot.get("initialized", false)):
		_fail("native_target_smoke_runtime_not_initialized")
		return
	if String(snapshot.get("bundleName", "")) == "":
		_fail("native_target_smoke_bundle_not_loaded")
		return
	if dispatcher_backend != "native-cpp":
		_fail("native_target_smoke_native_cpp_dispatcher_missing")
		return

	bridge.call("_record_mouse_button_state", MOUSE_BUTTON_LEFT, true)
	_dispatch_update(runtime)
	bridge.call("_record_mouse_button_state", MOUSE_BUTTON_LEFT, false)
	_dispatch_update(runtime)
	await get_tree().process_frame

	if _has_ts_shot_log(runtime) or _manager_has_shot_state(manager):
		print(EXPECTED_SMOKE_LINE)
		if _run_papi_smoke(runtime):
			print(EXPECTED_PAPI_SMOKE_LINE)
			get_tree().quit(0)
			return
		_fail("native_target_smoke_papi_dispatch_missing")
		return
	_fail("native_target_smoke_ts_shot_missing")


func _dispatch_update(runtime: Object) -> Dictionary:
	if runtime == null or not runtime.has_method("dispatch_behaviour_event"):
		return {}
	var event := {
		"type": "godot.behaviour.update",
		"payload": {
			"className": "JSGameManager",
			"handle": "basketball_manager",
			"delta": 0.016
		},
		"timestamp": Time.get_ticks_msec()
	}
	var result = runtime.dispatch_behaviour_event(event)
	return result if result is Dictionary else {}


func _run_papi_smoke(runtime: Object) -> bool:
	if runtime == null or not runtime.has_method("dispatch_api_call"):
		return false
	var result = runtime.dispatch_api_call("papi.node.get", {
		"path": "..",
		"handle": "BasketballController"
	})
	return result is Dictionary and bool(result.get("ok", false)) and String(result.get("op", "")) == "papi.node.get"


func _has_ts_shot_log(runtime: Object) -> bool:
	if runtime == null or not runtime.has_method("get_recent_console_entries"):
		return false
	var entries = runtime.get_recent_console_entries()
	if not entries is Array:
		return false
	for entry in entries:
		if entry is Dictionary and String(entry.get("message", "")).contains("basketball-ts-shot"):
			return true
	return false


func _manager_has_shot_state(manager: Object) -> bool:
	if manager == null or not manager.has_method("get_game_state"):
		return false
	var state: Dictionary = manager.get_game_state()
	if not bool(state.get("hasBall", false)):
		return false
	var velocity = state.get("ballVelocity", Vector3.ZERO)
	return velocity is Vector3 and (velocity as Vector3).length() > 0.01


func _fail(code: String) -> void:
	push_error(code)
	print("[jsbradge-ts-dispatch-smoke] ok=false error=%s" % code)
	get_tree().quit(1)
