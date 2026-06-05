extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/basketball/basketball_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	if runtime == null:
		printerr("embedded_runtime_missing")
		quit(1)
		return
	if not runtime.has_method("get_runtime_snapshot"):
		printerr("embedded_runtime_snapshot_missing")
		quit(1)
		return
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("embedded_runtime_kind_invalid")
		quit(1)
		return
	if String(backend.get("engine", "")) != "quickjs-ng":
		printerr("embedded_runtime_engine_invalid")
		quit(1)
		return
	if String(backend.get("selectionPolicy", "")) != "no-fallback":
		printerr("embedded_runtime_selection_policy_invalid")
		quit(1)
		return
	if bool(backend.get("commercialSelectable", false)) != true:
		printerr("embedded_runtime_commercial_selectable_invalid")
		quit(1)
		return
	if String(backend.get("artifactKind", "")) != "gdextension-dynamic-library":
		printerr("embedded_runtime_artifact_kind_invalid")
		quit(1)
		return
	if String(backend.get("buildGate", "")) != "test:godot-editor-commercial-runtime":
		printerr("embedded_runtime_build_gate_invalid")
		quit(1)
		return
	if bool(backend.get("fallbackAllowed", true)) != false:
		printerr("embedded_runtime_fallback_allowed_invalid")
		quit(1)
		return
	if bool(backend.get("fallbackApplied", true)) != false:
		printerr("embedded_runtime_fallback_applied_invalid")
		quit(1)
		return
	if not bool(snapshot.get("initialized", false)):
		printerr("embedded_runtime_not_initialized")
		quit(1)
		return

	var component: Node = scene.find_child("JsScriptComponent", true, false)
	if component == null:
		printerr("js_script_component_missing")
		quit(1)
		return
	if String(component.get("runtime_path")) != "../JsBradgeRuntime":
		printerr("js_script_component_runtime_path_invalid")
		quit(1)
		return
	if not component.has_method("get_debug_snapshot"):
		printerr("js_script_component_debug_snapshot_missing")
		quit(1)
		return
	var component_snapshot: Dictionary = component.get_debug_snapshot()
	if not bool(component_snapshot.get("started", false)):
		printerr("js_script_component_not_started")
		quit(1)
		return
	var dispatch_results_by_type: Dictionary = component_snapshot.get("dispatchResultsByType", {})
	var start_dispatch: Dictionary = dispatch_results_by_type.get("godot.behaviour.start", {})
	if not bool(start_dispatch.get("ok", false)):
		printerr("js_script_component_native_dispatch_failed")
		quit(1)
		return
	if String(start_dispatch.get("eventType", "")) != "godot.behaviour.start":
		printerr("js_script_component_native_dispatch_event_invalid")
		quit(1)
		return
	if String(start_dispatch.get("handle", "")) != "basketball_manager":
		printerr("js_script_component_native_dispatch_handle_invalid")
		quit(1)
		return
	var runtime_snapshot_after_dispatch: Dictionary = runtime.get_runtime_snapshot()
	var recent_dispatch_results: Array = runtime_snapshot_after_dispatch.get("recentDispatchResults", [])
	if recent_dispatch_results.is_empty():
		printerr("embedded_runtime_recent_dispatch_missing")
		quit(1)
		return

	print("embedded_js_runtime_validation_passed")
	quit(0)
