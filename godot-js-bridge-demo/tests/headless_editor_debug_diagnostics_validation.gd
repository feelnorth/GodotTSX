extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if runtime == null or node == null:
		printerr("editor_debug_scene_invalid")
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
		printerr("editor_debug_handle_missing")
		quit(1)
		return

	var payload := {
		"handle": handle,
		"className": "EditorCommercialRuntimeDemo",
		"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
		"nodePath": String(node.get_path())
	}
	var event := {"type": "godot.behaviour.debug_probe", "payload": payload}
	var result: Dictionary = runtime.call("dispatch_behaviour_event", event)
	if result.get("ok", true) != false:
		printerr("editor_debug_probe_should_fail:%s" % JSON.stringify(result))
		quit(1)
		return

	var diagnostics: Array = runtime.call("get_recent_diagnostics")
	var found := false
	for diagnostic in diagnostics:
		if String(diagnostic.get("message", "")).contains("editor_commercial_diagnostics_probe"):
			found = true
			if String(diagnostic.get("diagnosticSchemaVersion", "")) != "godottsx-diagnostic-v1":
				printerr("editor_debug_schema_missing")
				quit(1)
				return
			if String(diagnostic.get("sourceMapIdentity", "")).is_empty():
				printerr("editor_debug_source_map_identity_missing")
				quit(1)
				return
			if not diagnostic.has("stack"):
				printerr("editor_debug_stack_missing")
				quit(1)
				return
			if not diagnostic.has("stackFrames"):
				printerr("editor_debug_stack_frames_missing")
				quit(1)
				return
	if not found:
		printerr("editor_debug_diagnostic_not_found")
		quit(1)
		return

	print("editor_debug_diagnostics_validation_passed")
	quit(0)
