extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	if runtime == null:
		printerr("quickjs_vm_debugger_runtime_missing")
		quit(1)
		return

	var record := _find_editor_demo_record(runtime)
	if record.is_empty():
		printerr("quickjs_vm_debugger_record_missing")
		quit(1)
		return

	var step_result: Dictionary = runtime.call("step_quickjs_vm_debug_hook")
	if step_result.get("vmHookStep", false) != true:
		printerr("quickjs_vm_debugger_step_enable_failed:%s" % JSON.stringify(step_result))
		quit(1)
		return

	var dispatch_result: Dictionary = runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.update",
		"payload": {
			"handle": String(record.get("handle", "")),
			"className": String(record.get("className", "")),
			"sourcePath": String(record.get("sourcePath", "")),
			"sourceMemberLines": record.get("sourceMemberLines", {}),
			"delta": 0.016
		}
	})
	var dispatch: Dictionary = dispatch_result.get("dispatchResult", {})
	if dispatch.get("paused", false) != true:
		printerr("quickjs_vm_debugger_step_should_pause:%s" % JSON.stringify(dispatch_result))
		quit(1)
		return

	var debug_hit: Dictionary = dispatch.get("debugHit", {})
	if String(debug_hit.get("code", "")) != "debugger_quickjs_vm_step_pause":
		printerr("quickjs_vm_debugger_step_code_invalid:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	if debug_hit.get("quickjsVmDebugHook", false) != true:
		printerr("quickjs_vm_debugger_hit_marker_missing:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	var generated_source_path := String(debug_hit.get("generatedSourcePath", ""))
	if generated_source_path.is_empty() or generated_source_path.begins_with("jsbradge-"):
		printerr("quickjs_vm_debugger_generated_source_invalid:%s" % JSON.stringify(debug_hit))
		quit(1)
		return

	var protocol: Dictionary = runtime.call("get_debug_protocol_snapshot")
	if protocol.get("debuggerPaused", false) != true:
		printerr("quickjs_vm_debugger_protocol_pause_missing:%s" % JSON.stringify(protocol))
		quit(1)
		return
	var hook_stats: Dictionary = protocol.get("quickjsVmDebugHook", {})
	if int(hook_stats.get("eventCount", 0)) <= 0:
		printerr("quickjs_vm_debugger_event_count_missing:%s" % JSON.stringify(protocol))
		quit(1)
		return

	var language_snapshot: Dictionary = runtime.call("get_script_language_debug_snapshot")
	if Array(language_snapshot.get("callStack", [])).is_empty():
		printerr("quickjs_vm_debugger_call_stack_missing:%s" % JSON.stringify(language_snapshot))
		quit(1)
		return
	if Array(language_snapshot.get("scopeTree", [])).is_empty():
		printerr("quickjs_vm_debugger_scope_tree_missing:%s" % JSON.stringify(language_snapshot))
		quit(1)
		return

	print("quickjs_vm_debugger_validation_passed")
	quit(0)


func _find_editor_demo_record(runtime: Node) -> Dictionary:
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var script_records: Dictionary = snapshot.get("scriptRecords", {})
	for key in script_records.keys():
		var record: Dictionary = script_records.get(key, {})
		if String(record.get("className", "")) == "EditorCommercialRuntimeDemo":
			var normalized := record.duplicate(true)
			normalized["handle"] = String(key)
			return normalized
	return {}
