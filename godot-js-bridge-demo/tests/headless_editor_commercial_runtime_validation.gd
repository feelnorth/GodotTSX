extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	if runtime == null:
		printerr("editor_commercial_runtime_missing")
		quit(1)
		return

	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if node == null:
		printerr("editor_commercial_scripted_node_missing")
		quit(1)
		return

	node.set("speed", 7.25)
	if abs(float(node.get("speed")) - 7.25) > 0.001:
		printerr("editor_commercial_export_speed_invalid")
		quit(1)
		return
	if node.get("enabled") != true:
		printerr("editor_commercial_export_enabled_invalid")
		quit(1)
		return

	var input_event := InputEventAction.new()
	input_event.action = "ui_accept"
	input_event.pressed = true
	node.call("_input", input_event)
	await process_frame

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("editor_commercial_backend_invalid")
		quit(1)
		return
	if String(backend.get("engine", "")) != "quickjs-ng":
		printerr("editor_commercial_engine_invalid")
		quit(1)
		return
	if String(backend.get("selectionPolicy", "")) != "no-fallback":
		printerr("editor_commercial_selection_policy_invalid")
		quit(1)
		return
	if bool(backend.get("commercialSelectable", false)) != true:
		printerr("editor_commercial_selectable_invalid")
		quit(1)
		return
	if String(backend.get("artifactKind", "")) != "gdextension-dynamic-library":
		printerr("editor_commercial_artifact_kind_invalid")
		quit(1)
		return
	if String(backend.get("buildGate", "")) != "test:godot-editor-commercial-runtime":
		printerr("editor_commercial_build_gate_invalid")
		quit(1)
		return
	if bool(backend.get("fallbackAllowed", true)) != false:
		printerr("editor_commercial_fallback_allowed_invalid")
		quit(1)
		return
	if bool(backend.get("fallbackApplied", true)) != false:
		printerr("editor_commercial_fallback_applied_invalid")
		quit(1)
		return

	var dispatch_results: Array = snapshot.get("recentDispatchResults", [])
	var saw_start := false
	var saw_update := false
	var saw_input := false
	for result in dispatch_results:
		if result.get("ok", false) != true:
			printerr("editor_commercial_dispatch_failed:%s" % JSON.stringify(result))
			quit(1)
			return
		var event_type := String(result.get("eventType", ""))
		var js_result: Dictionary = result.get("jsResult", {})
		var value: Dictionary = js_result.get("value", {})
		if value.has("value") and value.get("value") is Dictionary:
			value = value.get("value")
		if event_type == "godot.behaviour.start" and String(value.get("event", "")) == "start":
			saw_start = true
		if event_type == "godot.behaviour.update" and String(value.get("event", "")) == "update":
			saw_update = true
		if event_type == "godot.behaviour.input" and String(value.get("event", "")) == "input":
			saw_input = true

	if not saw_start:
		printerr("editor_commercial_ts_start_not_executed")
		quit(1)
		return
	if not saw_update:
		printerr("editor_commercial_ts_update_not_executed")
		quit(1)
		return
	if not saw_input:
		printerr("editor_commercial_ts_input_not_executed")
		quit(1)
		return

	var reload_result: Dictionary = runtime.call("reload_bundle")
	if reload_result.get("ok", false) != true:
		printerr("editor_commercial_reload_failed:%s" % JSON.stringify(reload_result))
		quit(1)
		return

	print("editor_commercial_runtime_validation_passed")
	quit(0)
