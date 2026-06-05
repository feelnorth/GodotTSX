extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if runtime == null or node == null:
		printerr("editor_debugger_scene_invalid")
		quit(1)
		return

	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var script_records: Dictionary = snapshot.get("scriptRecords", {})
	var handle := ""
	for key in script_records.keys():
		var record: Dictionary = script_records.get(key, {})
		if String(record.get("className", "")) == "EditorCommercialRuntimeDemo":
			handle = String(key)
			break
	if handle.is_empty():
		printerr("editor_debugger_handle_missing")
		quit(1)
		return

	var source_path := "res://scripts/ts/EditorCommercialRuntimeDemo.ts"
	var debug_breakpoint := {
		"sourcePath": source_path,
		"line": 12,
		"column": 1,
		"enabled": true
	}
	var breakpoint_result: Dictionary = runtime.call("set_debug_breakpoint", debug_breakpoint)
	if breakpoint_result.get("ok", false) != true:
		printerr("editor_debugger_breakpoint_set_failed")
		quit(1)
		return

	var payload := {
		"handle": handle,
		"className": "EditorCommercialRuntimeDemo",
		"sourcePath": source_path,
		"nodePath": String(node.get_path())
	}
	var start_event := {"type": "godot.behaviour.start", "payload": payload}
	var start_result: Dictionary = runtime.call("dispatch_behaviour_event", start_event)
	if start_result.get("ok", false) != true:
		printerr("editor_debugger_start_failed:%s" % JSON.stringify(start_result))
		quit(1)
		return

	var console_entries: Array = runtime.call("get_recent_console_entries")
	var console_found := false
	for entry in console_entries:
		if String(entry.get("message", "")).contains("editor_commercial_start"):
			console_found = true
	if not console_found:
		printerr("editor_debugger_console_missing:%s" % JSON.stringify(console_entries))
		quit(1)
		return

	var debug_event := {"type": "godot.behaviour.debug_probe", "payload": payload}
	var debug_result: Dictionary = runtime.call("dispatch_behaviour_event", debug_event)
	if debug_result.get("ok", true) != false:
		printerr("editor_debugger_probe_should_fail:%s" % JSON.stringify(debug_result))
		quit(1)
		return

	var protocol: Dictionary = runtime.call("get_debug_protocol_snapshot")
	if String(protocol.get("protocolVersion", "")) != "jsbradge-debug-v1":
		printerr("editor_debugger_protocol_version_invalid")
		quit(1)
		return
	var breakpoints: Dictionary = protocol.get("breakpoints", {})
	if breakpoints.is_empty():
		printerr("editor_debugger_breakpoints_missing")
		quit(1)
		return
	if Array(protocol.get("recentConsoleEntries", [])).is_empty():
		printerr("editor_debugger_protocol_console_missing")
		quit(1)
		return
	if Array(protocol.get("recentDiagnostics", [])).is_empty():
		printerr("editor_debugger_protocol_diagnostics_missing")
		quit(1)
		return
	var backend: Dictionary = protocol.get("backend", {})
	if String(backend.get("engine", "")) != "quickjs-ng":
		printerr("editor_debugger_backend_invalid")
		quit(1)
		return

	print("editor_debugger_commercial_validation_passed")
	quit(0)
