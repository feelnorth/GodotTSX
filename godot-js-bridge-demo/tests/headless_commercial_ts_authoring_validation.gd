extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/commercial_ts_authoring_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var node: Node = scene.get_node_or_null("CommercialTsNode")
	if node == null:
		printerr("commercial_ts_node_missing")
		quit(1)
		return

	if node.get_node_or_null("JsScriptComponent") != null:
		printerr("commercial_ts_must_not_use_js_script_component")
		quit(1)
		return

	var script = node.get_script()
	if script == null:
		printerr("commercial_ts_script_missing")
		quit(1)
		return

	var source_path := ""
	if script.has_method("get_source_path"):
		source_path = String(script.get_source_path())
	if not source_path.ends_with("CommercialAuthoringDemo.ts"):
		printerr("commercial_ts_source_path_invalid:%s" % source_path)
		quit(1)
		return

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		printerr("commercial_ts_runtime_missing")
		quit(1)
		return

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var events: Array = snapshot.get("recentEvents", [])
	var saw_start := false
	var saw_update := false
	for event in events:
		if String(event.get("type", "")) == "godot.behaviour.start":
			saw_start = true
		if String(event.get("type", "")) == "godot.behaviour.update":
			saw_update = true
	if not saw_start:
		printerr("commercial_ts_start_missing")
		quit(1)
		return
	if not saw_update:
		printerr("commercial_ts_update_missing")
		quit(1)
		return

	var input_event := InputEventAction.new()
	input_event.action = "ui_accept"
	input_event.pressed = true
	node.call("_input", input_event)
	await process_frame

	snapshot = runtime.get_runtime_snapshot()
	events = snapshot.get("recentEvents", [])
	var saw_input := false
	for event in events:
		if String(event.get("type", "")) == "godot.behaviour.input":
			var payload: Dictionary = event.get("payload", {})
			var args: Array = payload.get("args", [])
			if not args.is_empty() and str(args[0]).contains("InputEvent"):
				saw_input = true
	if not saw_input:
		printerr("commercial_ts_input_missing")
		quit(1)
		return

	var dispatch_results: Array = snapshot.get("recentDispatchResults", [])
	var saw_ts_start := false
	var saw_ts_update := false
	var saw_ts_input := false
	for result in dispatch_results:
		if result.get("ok", false) != true:
			printerr("commercial_ts_dispatch_failed:%s" % JSON.stringify(result))
			quit(1)
			return
		var event_type := String(result.get("eventType", ""))
		var js_result: Dictionary = result.get("jsResult", {})
		var value: Dictionary = js_result.get("value", {})
		if value.get("ok", true) == false:
			printerr("commercial_ts_js_dispatch_failed:%s" % JSON.stringify(value))
			quit(1)
			return
		if value.has("value") and value.get("value") is Dictionary:
			value = value.get("value")
		if event_type == "godot.behaviour.start" and String(value.get("event", "")) == "start":
			saw_ts_start = true
		if event_type == "godot.behaviour.update" and String(value.get("event", "")) == "update":
			saw_ts_update = true
		if event_type == "godot.behaviour.input" and String(value.get("event", "")) == "input":
			saw_ts_input = true
	if not saw_ts_start:
		printerr("commercial_ts_js_start_not_executed")
		quit(1)
		return
	if not saw_ts_update:
		printerr("commercial_ts_js_update_not_executed")
		quit(1)
		return
	if not saw_ts_input:
		printerr("commercial_ts_js_input_not_executed")
		quit(1)
		return

	if not snapshot.has("commercialScriptDiagnostics"):
		printerr("commercial_ts_diagnostics_missing")
		quit(1)
		return

	var diagnostics: Array = snapshot.get("commercialScriptDiagnostics", [])
	var saw_commercial_diagnostic := false
	for item in diagnostics:
		if String(item.get("className", "")) == "CommercialAuthoringDemo" and String(item.get("owner", "")) == "typescript":
			saw_commercial_diagnostic = true
	if not saw_commercial_diagnostic:
		printerr("commercial_ts_diagnostic_invalid")
		quit(1)
		return

	print("commercial_ts_authoring_validation_passed")
	quit(0)
