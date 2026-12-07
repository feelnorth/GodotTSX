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
		printerr("debug_boundary_scene_invalid")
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
		printerr("debug_boundary_handle_missing")
		quit(1)
		return

	var source_path := "res://scripts/ts/EditorCommercialRuntimeDemo.ts"
	var payload := {
		"handle": handle,
		"className": "EditorCommercialRuntimeDemo",
		"sourcePath": source_path,
		"nodePath": String(node.get_path())
	}

	var variables_initial: Dictionary = runtime.call("inspect_debug_variables", payload)
	var variables_map_initial: Dictionary = variables_initial.get("variables", {})
	var initial_start_count := int(variables_map_initial.get("startCount", -1))
	if initial_start_count < 0:
		printerr("debug_boundary_initial_variables_invalid:%s" % JSON.stringify(variables_initial))
		quit(1)
		return

	var expression_result: Dictionary = runtime.call("evaluate_debug_expression", {
		"handle": handle,
		"className": "EditorCommercialRuntimeDemo",
		"sourcePath": source_path,
		"nodePath": String(node.get_path()),
		"expression": "startCount + 1"
	})
	if expression_result.get("ok", false) != true or int(expression_result.get("value", -1)) != initial_start_count + 1:
		printerr("debug_boundary_expression_invalid:%s" % JSON.stringify(expression_result))
		quit(1)
		return
	if expression_result.get("sideEffectsAllowed", true) != false or expression_result.get("readOnly", false) != true:
		printerr("debug_boundary_expression_contract_invalid:%s" % JSON.stringify(expression_result))
		quit(1)
		return

	var rejected_expression: Dictionary = runtime.call("evaluate_debug_expression", {
		"handle": handle,
		"className": "EditorCommercialRuntimeDemo",
		"sourcePath": source_path,
		"nodePath": String(node.get_path()),
		"expression": "startCount = 100"
	})
	if rejected_expression.get("ok", true) != false or String(rejected_expression.get("errorCode", "")) != "debug_expression_side_effect_rejected":
		printerr("debug_boundary_expression_side_effect_should_reject:%s" % JSON.stringify(rejected_expression))
		quit(1)
		return
	var variables_after_rejected_expression: Dictionary = runtime.call("inspect_debug_variables", payload)
	var variables_map_after_rejected_expression: Dictionary = variables_after_rejected_expression.get("variables", {})
	if int(variables_map_after_rejected_expression.get("startCount", -1)) != initial_start_count:
		printerr("debug_boundary_expression_mutated_state:%s" % JSON.stringify(variables_after_rejected_expression))
		quit(1)
		return

	var breakpoint_result: Dictionary = runtime.call("set_debug_breakpoint", {
		"sourcePath": source_path,
		"line": 12,
		"column": 1,
		"eventType": "godot.behaviour.start",
		"enabled": true,
		"pauseOnHit": true
	})
	if breakpoint_result.get("ok", false) != true:
		printerr("debug_boundary_breakpoint_set_failed")
		quit(1)
		return

	var start_result: Dictionary = runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.start",
		"payload": payload
	})
	var start_dispatch: Dictionary = start_result.get("dispatchResult", {})
	if start_dispatch.get("paused", false) != true:
		printerr("debug_boundary_start_should_pause:%s" % JSON.stringify(start_result))
		quit(1)
		return

	var protocol: Dictionary = runtime.call("get_debug_protocol_snapshot")
	if protocol.get("debuggerPaused", false) != true:
		printerr("debug_boundary_protocol_pause_missing")
		quit(1)
		return
	if Array(protocol.get("recentDebugHits", [])).is_empty():
		printerr("debug_boundary_hits_missing")
		quit(1)
		return

	var variables_before: Dictionary = runtime.call("inspect_debug_variables", payload)
	var variables_map_before: Dictionary = variables_before.get("variables", {})
	if int(variables_map_before.get("startCount", -1)) != initial_start_count:
		printerr("debug_boundary_variables_before_invalid:%s" % JSON.stringify(variables_before))
		quit(1)
		return

	var resume_result: Dictionary = runtime.call("resume_debugger")
	if resume_result.get("ok", false) != true:
		printerr("debug_boundary_resume_failed")
		quit(1)
		return

	runtime.call("clear_debug_breakpoints")
	var start_run_result: Dictionary = runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.start",
		"payload": payload
	})
	if start_run_result.get("ok", false) != true:
		printerr("debug_boundary_start_run_failed:%s" % JSON.stringify(start_run_result))
		quit(1)
		return
	var variables_after: Dictionary = runtime.call("inspect_debug_variables", payload)
	var variables_map_after: Dictionary = variables_after.get("variables", {})
	if int(variables_map_after.get("startCount", -1)) != initial_start_count + 1:
		printerr("debug_boundary_variables_after_invalid:%s" % JSON.stringify(variables_after))
		quit(1)
		return

	var step_result: Dictionary = runtime.call("step_debugger")
	if step_result.get("stepMode", false) != true:
		printerr("debug_boundary_step_failed")
		quit(1)
		return

	var update_result: Dictionary = runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.update",
		"payload": payload
	})
	var update_dispatch: Dictionary = update_result.get("dispatchResult", {})
	if update_dispatch.get("paused", false) != true:
		printerr("debug_boundary_update_should_pause:%s" % JSON.stringify(update_result))
		quit(1)
		return

	var step_protocol: Dictionary = runtime.call("get_debug_protocol_snapshot")
	if step_protocol.get("debuggerPaused", false) != true:
		printerr("debug_boundary_step_protocol_pause_missing")
		quit(1)
		return
	var pause_reason: Dictionary = step_protocol.get("pauseReason", {})
	if String(pause_reason.get("code", "")) != "debugger_step_boundary":
		printerr("debug_boundary_step_reason_invalid:%s" % JSON.stringify(pause_reason))
		quit(1)
		return

	print("editor_debug_boundary_controls_validation_passed")
	quit(0)
