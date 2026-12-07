extends Node

const EXPECTED_SMOKE_LINE := "[godottsx-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed"
const EXPECTED_TYPED_BINDING_SMOKE_LINE := "[godottsx-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok"

@export var runtime_path: NodePath = NodePath("../GodotTSXRuntime")
@export var manager_path: NodePath = NodePath("..")
@export var smoke_timeout_frames := 180


func _ready() -> void:
	if not _smoke_enabled():
		return
	call_deferred("_run_smoke")


func _smoke_enabled() -> bool:
	if OS.get_environment("GODOTTSX_NATIVE_TARGET_SMOKE") == "1":
		return true
	for argument in OS.get_cmdline_args():
		if argument == "--godottsx-native-target-smoke":
			return true
	return bool(ProjectSettings.get_setting("godottsx/native_target_smoke", false))


func _run_smoke() -> void:
	var runtime := get_node_or_null(runtime_path)
	var manager := get_node_or_null(manager_path)
	if runtime == null or manager == null:
		_fail("native_target_smoke_nodes_missing")
		return

	for _frame in range(smoke_timeout_frames):
		await get_tree().process_frame
		var snapshot: Dictionary = runtime.get_runtime_snapshot() if runtime.has_method("get_runtime_snapshot") else {}
		var health: Dictionary = runtime.get_runtime_health() if runtime.has_method("get_runtime_health") else {}
		if bool(health.get("initialized", false)) and bool(health.get("bundleLoaded", false)):
			break

	var snapshot: Dictionary = runtime.get_runtime_snapshot() if runtime.has_method("get_runtime_snapshot") else {}
	var health: Dictionary = runtime.get_runtime_health() if runtime.has_method("get_runtime_health") else {}
	var backend: Dictionary = snapshot.get("backend", {})
	var engine := String(backend.get("engine", "unknown"))
	var dispatcher_backend := String(snapshot.get("dispatcherBackend", ""))
	var summary := "[godottsx-startup-summary] runtimeBackend=%s runtimeKind=embedded-js dispatcherBackend=%s" % [engine, dispatcher_backend]
	if engine == "v8":
		summary += " v8=enabled"
	print(summary)

	if not bool(health.get("initialized", false)):
		_print_startup_diagnostics(runtime, snapshot, health, "native_target_smoke_runtime_not_initialized")
		_fail("native_target_smoke_runtime_not_initialized")
		return
	if not bool(health.get("bundleLoaded", false)):
		_print_startup_diagnostics(runtime, snapshot, health, "native_target_smoke_bundle_not_loaded")
		_fail("native_target_smoke_bundle_not_loaded")
		return
	if dispatcher_backend != "native-typed-binding":
		_fail("native_target_smoke_native_typed_binding_dispatcher_missing")
		return
	var manager_handle := _resolve_manager_handle(runtime, manager)
	if manager_handle == "":
		for _frame in range(smoke_timeout_frames):
			await get_tree().process_frame
			manager_handle = _resolve_manager_handle(runtime, manager)
			if manager_handle != "":
				break
	if manager_handle == "":
		_print_startup_diagnostics(runtime, snapshot, health, "native_target_smoke_manager_instance_missing")
		_fail("native_target_smoke_manager_instance_missing")
		return

	_emit_native_mouse_button(true)
	await get_tree().process_frame
	var press_result := _dispatch_update(runtime, manager_handle)
	_emit_native_mouse_button(false)
	await get_tree().process_frame
	var release_result := _dispatch_update(runtime, manager_handle)
	await get_tree().process_frame

	if _has_ts_shot_log(runtime):
		print(EXPECTED_SMOKE_LINE)
		if _run_typed_binding_smoke(runtime):
			print(EXPECTED_TYPED_BINDING_SMOKE_LINE)
			get_tree().quit(0)
			return
		_fail("native_target_smoke_typed_binding_missing")
		return
	_print_dispatch_diagnostics(runtime, manager, press_result, release_result)
	_fail("native_target_smoke_ts_shot_missing")


func _print_startup_diagnostics(
	runtime: Object,
	snapshot: Dictionary,
	health: Dictionary,
	code: String,
) -> void:
	var diagnostics = runtime.get_recent_diagnostics() if runtime != null and runtime.has_method("get_recent_diagnostics") else []
	print("[godottsx-native-target-smoke-diagnostic] startup=%s snapshot=%s" % [code, JSON.stringify(snapshot)])
	print("[godottsx-native-target-smoke-diagnostic] startup=%s health=%s" % [code, JSON.stringify(health)])
	print("[godottsx-native-target-smoke-diagnostic] startup=%s recentDiagnostics=%s" % [code, JSON.stringify(diagnostics)])


func _resolve_manager_handle(runtime: Object, manager: Object) -> String:
	if runtime == null or manager == null or not manager is Node or not runtime.has_method("get_runtime_snapshot"):
		return ""
	var manager_node := manager as Node
	if not manager_node.is_inside_tree():
		return ""
	var manager_path_string := String(manager_node.get_path())
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var script_records = snapshot.get("scriptRecords", {})
	if not script_records is Dictionary:
		return ""
	for key in script_records:
		var record = script_records[key]
		if not record is Dictionary:
			continue
		if String(record.get("nodePath", "")) != manager_path_string:
			continue
		return String(record.get("handle", key))
	return ""


func _dispatch_update(runtime: Object, manager_handle: String) -> Dictionary:
	if runtime == null or not runtime.has_method("dispatch_behaviour_event"):
		return {}
	var event := {
		"type": "godot.behaviour.update",
		"payload": {
			"handle": manager_handle,
			"delta": 0.016
		},
		"timestamp": Time.get_ticks_msec()
	}
	var result = runtime.dispatch_behaviour_event(event)
	return result if result is Dictionary else {}


func _emit_native_mouse_button(pressed: bool) -> void:
	var event := InputEventMouseButton.new()
	event.button_index = MOUSE_BUTTON_LEFT
	event.pressed = pressed
	event.position = Vector2(320.0, 240.0)
	Input.parse_input_event(event)


func _run_typed_binding_smoke(runtime: Object) -> bool:
	if runtime == null or not runtime.has_method("get_runtime_snapshot"):
		return false
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var dispatcher_stats: Dictionary = snapshot.get("dispatcherStats", {})
	var object_store: Dictionary = dispatcher_stats.get("objectStore", {})
	return String(dispatcher_stats.get("dispatcherContract", "")) == "native-typed-binding" and int(object_store.get("validObjectCount", 0)) > 0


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


func _print_dispatch_diagnostics(runtime: Object, manager: Object, press_result: Dictionary, release_result: Dictionary) -> void:
	var snapshot: Dictionary = runtime.get_runtime_snapshot() if runtime != null and runtime.has_method("get_runtime_snapshot") else {}
	var recent_dispatch = snapshot.get("recentDispatchResults", [])
	var recent_console = runtime.get_recent_console_entries() if runtime != null and runtime.has_method("get_recent_console_entries") else []
	print("[godottsx-native-target-smoke-diagnostic] phase=press result=%s" % JSON.stringify(press_result))
	print("[godottsx-native-target-smoke-diagnostic] phase=release result=%s" % JSON.stringify(release_result))
	print("[godottsx-native-target-smoke-diagnostic] recentDispatchResults=%s" % JSON.stringify(recent_dispatch))
	print("[godottsx-native-target-smoke-diagnostic] recentConsoleEntries=%s" % JSON.stringify(recent_console))


func _fail(code: String) -> void:
	push_error(code)
	print("[godottsx-ts-dispatch-smoke] ok=false error=%s" % code)
	get_tree().quit(1)
