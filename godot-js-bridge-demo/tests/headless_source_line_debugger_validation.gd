extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		printerr("debug_source_line_runtime_missing")
		quit(1)
		return

	var record := _find_editor_demo_record(runtime)
	var handle := String(record.get("handle", ""))
	var source_path := String(record.get("sourcePath", ""))
	var source_member_lines: Dictionary = record.get("sourceMemberLines", {})
	if handle.is_empty() or source_path.is_empty() or source_member_lines.is_empty():
		printerr("debug_source_line_record_invalid:%s" % JSON.stringify(record))
		quit(1)
		return

	var start_line := int(source_member_lines.get("start", 0))
	var update_line := int(source_member_lines.get("update", 0))
	if start_line <= 0 or update_line <= 0 or start_line == update_line:
		printerr("debug_source_line_member_lines_invalid:%s" % JSON.stringify(source_member_lines))
		quit(1)
		return

	runtime.call("clear_debug_breakpoints")
	runtime.call("resume_debugger")
	runtime.call("set_debug_breakpoint", {
		"sourcePath": source_path,
		"line": start_line,
		"column": 1,
		"enabled": true,
		"pauseOnHit": true
	})
	var wrong_line_result: Dictionary = _dispatch_update(runtime, record)
	if wrong_line_result.get("dispatchResult", {}).get("paused", false) == true:
		printerr("debug_source_line_wrong_method_should_not_pause:%s" % JSON.stringify(wrong_line_result))
		quit(1)
		return

	runtime.call("clear_debug_breakpoints")
	runtime.call("resume_debugger")
	runtime.call("set_debug_breakpoint", {
		"sourcePath": source_path,
		"line": update_line,
		"column": 1,
		"enabled": true,
		"pauseOnHit": true
	})
	var update_line_result: Dictionary = _dispatch_update(runtime, record)
	var update_dispatch: Dictionary = update_line_result.get("dispatchResult", {})
	if update_dispatch.get("paused", false) != true:
		printerr("debug_source_line_update_should_pause:%s" % JSON.stringify(update_line_result))
		quit(1)
		return

	var protocol: Dictionary = runtime.call("get_debug_protocol_snapshot")
	var pause_reason: Dictionary = protocol.get("pauseReason", {})
	if pause_reason.get("sourceLineBreakpoint", false) != true:
		printerr("debug_source_line_hit_missing:%s" % JSON.stringify(pause_reason))
		quit(1)
		return
	if int(pause_reason.get("line", 0)) != update_line:
		printerr("debug_source_line_hit_line_invalid:%s" % JSON.stringify(pause_reason))
		quit(1)
		return

	var variables: Dictionary = update_dispatch.get("variables", {})
	if variables.get("locals", {}) is not Dictionary or variables.get("members", {}) is not Dictionary:
		printerr("debug_source_line_variables_shape_invalid:%s" % JSON.stringify(variables))
		quit(1)
		return
	if Array(variables.get("variableTree", [])).is_empty():
		printerr("debug_source_line_variable_tree_missing:%s" % JSON.stringify(variables))
		quit(1)
		return
	var members: Dictionary = variables.get("members", {})
	if int(members.get("updateCount", -1)) < 0:
		printerr("debug_source_line_members_invalid:%s" % JSON.stringify(variables))
		quit(1)
		return
	var language_snapshot: Dictionary = runtime.call("get_script_language_debug_snapshot")
	if int(language_snapshot.get("selectedFrameIndex", -1)) != 0:
		printerr("debug_source_line_selected_frame_invalid:%s" % JSON.stringify(language_snapshot))
		quit(1)
		return
	if Array(language_snapshot.get("callStack", [])).is_empty():
		printerr("debug_source_line_call_stack_missing:%s" % JSON.stringify(language_snapshot))
		quit(1)
		return
	if Array(language_snapshot.get("scopeTree", [])).is_empty():
		printerr("debug_source_line_scope_tree_missing:%s" % JSON.stringify(language_snapshot))
		quit(1)
		return

	runtime.call("clear_debug_breakpoints")
	runtime.call("resume_debugger")
	runtime.call("set_debug_breakpoint", {
		"sourcePath": source_path,
		"line": 21,
		"column": 5,
		"enabled": true,
		"pauseOnHit": true,
		"probeRequired": true
	})
	var probe_line_result: Dictionary = _dispatch_update(runtime, record)
	var probe_dispatch: Dictionary = probe_line_result.get("dispatchResult", {})
	if probe_dispatch.get("paused", false) != true:
		printerr("debug_source_line_probe_inside_update_should_pause:%s" % JSON.stringify(probe_line_result))
		quit(1)
		return
	var probe_debug_hit: Dictionary = probe_dispatch.get("debugHit", {})
	if String(probe_debug_hit.get("code", "")) != "debugger_source_line_probe_pause":
		printerr("debug_source_line_probe_code_invalid:%s" % JSON.stringify(probe_debug_hit))
		quit(1)
		return
	if String(probe_debug_hit.get("instrumentation", "")) != "source-line-probe":
		printerr("debug_source_line_probe_instrumentation_invalid:%s" % JSON.stringify(probe_debug_hit))
		quit(1)
		return
	if int(probe_debug_hit.get("line", 0)) != 21:
		printerr("debug_source_line_probe_line_invalid:%s" % JSON.stringify(probe_debug_hit))
		quit(1)
		return

	runtime.call("clear_debug_breakpoints")
	runtime.call("resume_debugger")
	runtime.call("set_debug_breakpoint", {
		"sourcePath": source_path,
		"line": update_line,
		"column": 1,
		"enabled": true,
		"pauseOnHit": true,
		"hitCondition": 2
	})
	var hit_condition_first: Dictionary = _dispatch_update(runtime, record)
	if hit_condition_first.get("dispatchResult", {}).get("paused", false) == true:
		printerr("debug_source_line_hit_condition_should_wait:%s" % JSON.stringify(hit_condition_first))
		quit(1)
		return
	var hit_condition_protocol: Dictionary = runtime.call("get_debug_protocol_snapshot")
	var hit_condition_breakpoints: Dictionary = hit_condition_protocol.get("breakpoints", {})
	var hit_condition_key := "%s:%d:1" % [source_path, update_line]
	var hit_condition_breakpoint: Dictionary = hit_condition_breakpoints.get(hit_condition_key, {})
	if int(hit_condition_breakpoint.get("hitCount", 0)) != 1:
		printerr("debug_source_line_hit_condition_count_invalid:%s" % JSON.stringify(hit_condition_protocol))
		quit(1)
		return
	var hit_condition_second: Dictionary = _dispatch_update(runtime, record)
	var hit_condition_dispatch: Dictionary = hit_condition_second.get("dispatchResult", {})
	if hit_condition_dispatch.get("paused", false) != true:
		printerr("debug_source_line_hit_condition_should_pause:%s" % JSON.stringify(hit_condition_second))
		quit(1)
		return
	var hit_condition_debug_hit: Dictionary = hit_condition_dispatch.get("debugHit", {})
	if int(hit_condition_debug_hit.get("hitCount", 0)) != 2 or int(hit_condition_debug_hit.get("normalizedHitCondition", 0)) != 2:
		printerr("debug_source_line_hit_condition_hit_invalid:%s" % JSON.stringify(hit_condition_dispatch))
		quit(1)
		return

	print("source_line_debugger_validation_passed")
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


func _dispatch_update(runtime: Node, record: Dictionary) -> Dictionary:
	return runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.update",
		"payload": {
			"handle": String(record.get("handle", "")),
			"className": String(record.get("className", "")),
			"sourcePath": String(record.get("sourcePath", "")),
			"sourceMemberLines": record.get("sourceMemberLines", {}),
			"delta": 0.016
		}
	})
