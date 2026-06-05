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
	if int(debug_hit.get("generatedLine", 0)) <= 0:
		printerr("quickjs_vm_debugger_generated_line_missing:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	if String(debug_hit.get("sourceMapIdentity", "")).is_empty():
		printerr("quickjs_vm_debugger_source_map_identity_missing:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	if String(debug_hit.get("mappedSourcePath", "")).is_empty():
		printerr("quickjs_vm_debugger_mapped_source_missing:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	var vm_call_stack: Array = debug_hit.get("callStack", [])
	if vm_call_stack.size() < 2:
		printerr("quickjs_vm_debugger_call_stack_too_shallow:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	var top_frame: Dictionary = vm_call_stack[0]
	if String(top_frame.get("sourceMapIdentity", "")).is_empty() or int(top_frame.get("generatedLine", top_frame.get("line", 0))) <= 0:
		printerr("quickjs_vm_debugger_call_stack_frame_mapping_invalid:%s" % JSON.stringify(top_frame))
		quit(1)
		return
	if String(debug_hit.get("callStackCompleteness", "")) != "quickjs-exception-stack":
		printerr("quickjs_vm_debugger_call_stack_completeness_missing:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	var vm_variables: Dictionary = dispatch.get("variables", {})
	if String(vm_variables.get("vmLocalVariables", "")) != "available":
		printerr("quickjs_vm_debugger_vm_locals_availability_missing:%s" % JSON.stringify(vm_variables))
		quit(1)
		return
	if String(vm_variables.get("variableCompleteness", "")) != "ts-instance-and-native-locals-snapshot":
		printerr("quickjs_vm_debugger_variable_completeness_missing:%s" % JSON.stringify(vm_variables))
		quit(1)
		return
	var native_locals: Array = debug_hit.get("nativeLocalVariables", [])
	if native_locals.is_empty():
		printerr("quickjs_vm_debugger_native_locals_missing:%s" % JSON.stringify(debug_hit))
		quit(1)
		return
	var has_context_argument := false
	for local in native_locals:
		var local_entry: Dictionary = local
		if String(local_entry.get("name", "")) == "context" and String(local_entry.get("scope", "")) == "argument":
			has_context_argument = true
			break
	if !has_context_argument:
		printerr("quickjs_vm_debugger_context_argument_missing:%s" % JSON.stringify(native_locals))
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
	var local_variables_capability: Dictionary = hook_stats.get("localVariables", {})
	if local_variables_capability.is_empty():
		printerr("quickjs_vm_debugger_local_variables_capability_missing:%s" % JSON.stringify(hook_stats))
		quit(1)
		return
	if bool(local_variables_capability.get("nativeLocalsAvailable", false)) != true:
		printerr("quickjs_vm_debugger_native_locals_availability_invalid:%s" % JSON.stringify(local_variables_capability))
		quit(1)
		return
	if String(local_variables_capability.get("nativeLocalsCompleteness", "")) != "args-and-locals-readonly-snapshot":
		printerr("quickjs_vm_debugger_native_locals_completeness_invalid:%s" % JSON.stringify(local_variables_capability))
		quit(1)
		return
	if String(local_variables_capability.get("commercialBlocker", "")) != "":
		printerr("quickjs_vm_debugger_native_locals_blocker_invalid:%s" % JSON.stringify(local_variables_capability))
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
	var first_mapped_line := int(debug_hit.get("mappedLine", debug_hit.get("line", 0)))
	var source_line_step_result: Dictionary = runtime.call("step_quickjs_vm_source_line")
	if source_line_step_result.get("vmHookSourceLineStep", false) != true:
		printerr("quickjs_vm_debugger_source_line_step_enable_failed:%s" % JSON.stringify(source_line_step_result))
		quit(1)
		return
	var source_line_step_dispatch_result := _dispatch_update(runtime, record)
	var source_line_step_dispatch: Dictionary = source_line_step_dispatch_result.get("dispatchResult", {})
	if source_line_step_dispatch.get("paused", false) != true:
		printerr("quickjs_vm_debugger_source_line_step_should_pause:%s" % JSON.stringify(source_line_step_dispatch_result))
		quit(1)
		return
	var source_line_step_hit: Dictionary = source_line_step_dispatch.get("debugHit", {})
	if String(source_line_step_hit.get("code", "")) != "debugger_quickjs_vm_source_line_step_pause":
		printerr("quickjs_vm_debugger_source_line_step_code_invalid:%s" % JSON.stringify(source_line_step_hit))
		quit(1)
		return
	if source_line_step_hit.get("vmHookSourceLineStep", false) != true:
		printerr("quickjs_vm_debugger_source_line_step_marker_missing:%s" % JSON.stringify(source_line_step_hit))
		quit(1)
		return
	if int(source_line_step_hit.get("mappedLine", 0)) <= 0:
		printerr("quickjs_vm_debugger_source_line_step_mapped_line_missing:%s" % JSON.stringify(source_line_step_hit))
		quit(1)
		return
	if int(source_line_step_hit.get("mappedLine", 0)) == first_mapped_line:
		printerr("quickjs_vm_debugger_source_line_step_same_line:%s" % JSON.stringify(source_line_step_hit))
		quit(1)
		return

	runtime.call("resume_debugger")
	runtime.call("clear_debug_breakpoints")
	var source_mapped_breakpoint := {
		"sourcePath": String(source_line_step_hit.get("sourceMapIdentity", source_line_step_hit.get("mappedSourcePath", ""))),
		"line": int(source_line_step_hit.get("mappedLine", 0)),
		"column": int(source_line_step_hit.get("mappedColumn", 0)),
		"enabled": true,
		"pauseOnHit": true,
		"vmHookRequired": true
	}
	var set_source_mapped_breakpoint: Dictionary = runtime.call("set_debug_breakpoint", source_mapped_breakpoint)
	if set_source_mapped_breakpoint.get("ok", false) != true:
		printerr("quickjs_vm_debugger_source_mapped_breakpoint_set_failed:%s" % JSON.stringify(set_source_mapped_breakpoint))
		quit(1)
		return
	var source_mapped_dispatch_result := _dispatch_update(runtime, record)
	var source_mapped_dispatch: Dictionary = source_mapped_dispatch_result.get("dispatchResult", {})
	if source_mapped_dispatch.get("paused", false) != true:
		printerr("quickjs_vm_debugger_source_mapped_breakpoint_should_pause:%s" % JSON.stringify({
			"breakpoint": source_mapped_breakpoint,
			"setResult": set_source_mapped_breakpoint,
			"dispatchResult": source_mapped_dispatch_result,
			"runtimeSnapshot": runtime.call("get_runtime_snapshot")
		}))
		quit(1)
		return
	var source_mapped_hit: Dictionary = source_mapped_dispatch.get("debugHit", {})
	if String(source_mapped_hit.get("code", "")) != "debugger_quickjs_vm_breakpoint_pause":
		printerr("quickjs_vm_debugger_source_mapped_breakpoint_code_invalid:%s" % JSON.stringify(source_mapped_hit))
		quit(1)
		return
	if String(source_mapped_hit.get("sourceMapIdentity", "")) != String(source_mapped_breakpoint.get("sourcePath", "")):
		printerr("quickjs_vm_debugger_source_mapped_breakpoint_identity_invalid:%s" % JSON.stringify(source_mapped_hit))
		quit(1)
		return

	runtime.call("resume_debugger")
	runtime.call("clear_debug_breakpoints")
	var hit_condition_breakpoint := source_mapped_breakpoint.duplicate(true)
	hit_condition_breakpoint["hitCondition"] = 2
	var set_hit_condition_breakpoint: Dictionary = runtime.call("set_debug_breakpoint", hit_condition_breakpoint)
	if int(set_hit_condition_breakpoint.get("breakpoint", {}).get("normalizedHitCondition", 0)) != 2:
		printerr("quickjs_vm_debugger_hit_condition_normalization_invalid:%s" % JSON.stringify(set_hit_condition_breakpoint))
		quit(1)
		return
	var hit_condition_first_result := _dispatch_update(runtime, record)
	if hit_condition_first_result.get("dispatchResult", {}).get("paused", false) == true:
		printerr("quickjs_vm_debugger_hit_condition_first_should_not_pause:%s" % JSON.stringify(hit_condition_first_result))
		quit(1)
		return
	var hit_condition_second_result := _dispatch_update(runtime, record)
	var hit_condition_second_dispatch: Dictionary = hit_condition_second_result.get("dispatchResult", {})
	if hit_condition_second_dispatch.get("paused", false) != true:
		printerr("quickjs_vm_debugger_hit_condition_second_should_pause:%s" % JSON.stringify(hit_condition_second_result))
		quit(1)
		return
	var hit_condition_hit: Dictionary = hit_condition_second_dispatch.get("debugHit", {})
	if hit_condition_hit.get("vmHookBreakpoint", false) != true or int(hit_condition_hit.get("hitCount", 0)) != 2:
		printerr("quickjs_vm_debugger_hit_condition_hit_invalid:%s" % JSON.stringify(hit_condition_hit))
		quit(1)
		return

	runtime.call("resume_debugger")
	runtime.call("clear_debug_breakpoints")
	var vm_breakpoint := {
		"sourcePath": String(record.get("sourcePath", "")),
		"generatedSourcePath": generated_source_path,
		"generatedLine": int(debug_hit.get("line", 0)),
		"generatedColumn": int(debug_hit.get("column", 0)),
		"enabled": true,
		"pauseOnHit": true,
		"vmHookRequired": true
	}
	var set_vm_breakpoint: Dictionary = runtime.call("set_debug_breakpoint", vm_breakpoint)
	if set_vm_breakpoint.get("ok", false) != true:
		printerr("quickjs_vm_debugger_breakpoint_set_failed:%s" % JSON.stringify(set_vm_breakpoint))
		quit(1)
		return

	var cleared_vm_breakpoint: Dictionary = runtime.call("clear_debug_breakpoint", vm_breakpoint)
	if cleared_vm_breakpoint.get("existed", false) != true:
		printerr("quickjs_vm_debugger_breakpoint_clear_failed:%s" % JSON.stringify(cleared_vm_breakpoint))
		quit(1)
		return

	var cleared_dispatch_result := _dispatch_update(runtime, record)
	if cleared_dispatch_result.get("dispatchResult", {}).get("paused", false) == true:
		printerr("quickjs_vm_debugger_cleared_breakpoint_should_not_pause:%s" % JSON.stringify(cleared_dispatch_result))
		quit(1)
		return

	runtime.call("set_debug_breakpoint", vm_breakpoint)
	var breakpoint_dispatch_result := _dispatch_update(runtime, record)
	var breakpoint_dispatch: Dictionary = breakpoint_dispatch_result.get("dispatchResult", {})
	if breakpoint_dispatch.get("paused", false) != true:
		printerr("quickjs_vm_debugger_breakpoint_should_pause:%s" % JSON.stringify(breakpoint_dispatch_result))
		quit(1)
		return
	var breakpoint_hit: Dictionary = breakpoint_dispatch.get("debugHit", {})
	if String(breakpoint_hit.get("code", "")) != "debugger_quickjs_vm_breakpoint_pause":
		printerr("quickjs_vm_debugger_breakpoint_code_invalid:%s" % JSON.stringify(breakpoint_hit))
		quit(1)
		return
	if breakpoint_hit.get("vmHookBreakpoint", false) != true:
		printerr("quickjs_vm_debugger_breakpoint_marker_missing:%s" % JSON.stringify(breakpoint_hit))
		quit(1)
		return

	runtime.call("resume_debugger")
	runtime.call("clear_debug_breakpoints")
	var pending_step_result: Dictionary = runtime.call("step_quickjs_vm_debug_hook")
	if pending_step_result.get("vmHookStep", false) != true:
		printerr("quickjs_vm_debugger_pending_step_enable_failed:%s" % JSON.stringify(pending_step_result))
		quit(1)
		return
	var resume_after_pending_step: Dictionary = runtime.call("resume_debugger")
	if resume_after_pending_step.get("debuggerPaused", true) != false:
		printerr("quickjs_vm_debugger_resume_after_pending_step_failed:%s" % JSON.stringify(resume_after_pending_step))
		quit(1)
		return
	var resumed_step_dispatch := _dispatch_update(runtime, record)
	if resumed_step_dispatch.get("dispatchResult", {}).get("paused", false) == true:
		printerr("quickjs_vm_debugger_resumed_step_should_not_pause:%s" % JSON.stringify(resumed_step_dispatch))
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
