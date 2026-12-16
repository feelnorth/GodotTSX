extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/native_ts_script_slot_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		printerr("native_script_slot_runtime_missing")
		quit(1)
		return

	var scripted_node: Node = scene.get_node_or_null("ScriptedNode")
	if scripted_node == null:
		printerr("native_script_slot_node_missing")
		quit(1)
		return

	if scripted_node.get_node_or_null("JsScriptComponent") != null:
		printerr("native_script_slot_must_not_use_js_script_component")
		quit(1)
		return

	var script = scripted_node.get_script()
	if script == null:
		printerr("native_script_slot_script_missing")
		quit(1)
		return

	var source_path := ""
	if script.has_method("get_source_path"):
		source_path = String(script.get_source_path())
	if not source_path.ends_with("JSNativeScriptDemo.ts"):
		printerr("native_script_slot_source_path_invalid:%s" % source_path)
		quit(1)
		return

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("native_script_slot_backend_invalid")
		quit(1)
		return
	if String(backend.get("engine", "")) != "v8":
		printerr("native_script_slot_engine_invalid:%s" % String(backend.get("engine", "")))
		quit(1)
		return

	var console_entries: Array = runtime.call("get_recent_console_entries") if runtime.has_method("get_recent_console_entries") else snapshot.get("recentConsoleEntries", [])
	var events: Array = snapshot.get("recentEvents", [])
	var saw_ready := false
	var saw_process := false
	for event in events:
		if String(event.get("type", "")) == "godot.behaviour.start":
			saw_ready = true
		if String(event.get("type", "")) == "godot.behaviour.update":
			saw_process = true
	for entry in console_entries:
		var msg := String(entry.get("message", "")) if entry is Dictionary else String(entry)
		if msg.contains("JSNativeScriptDemo._ready"):
			saw_ready = true
		if msg.contains("JSNativeScriptDemo._process"):
			saw_process = true
	if not saw_ready:
		printerr("native_script_slot_ready_missing")
		quit(1)
		return
	if not saw_process:
		printerr("native_script_slot_process_missing")
		quit(1)
		return

	print("native_ts_script_slot_validation_passed")
	quit(0)
