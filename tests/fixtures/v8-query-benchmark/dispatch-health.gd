extends "res://driver.gd"

var diagnostic_intervals := PackedInt64Array()

# Observe release runtime state after the node callbacks.
func end_frame() -> void:
	var end := Time.get_ticks_usec()
	if frame > 4:
		diagnostic_intervals.append(end - first)
	if frame != 12:
		return
	for i in range(Engine.get_script_language_count()):
		var language = Engine.get_script_language(i)
		if not language.has_method("get_default_runtime"):
			continue
		var runtime = language.call("get_default_runtime")
		var health: Dictionary = runtime.call("get_runtime_health")
		var vm: Dictionary = health.quickjs
		var result := {
			"pid": OS.get_process_id(),
			"debugBuild": OS.is_debug_build(),
			"cmdlineArgs": Array(OS.get_cmdline_args()),
			"autoStartCdp": ProjectSettings.get_setting("godottsx/debugger/auto_start_cdp", null),
			"debugHook": vm.v8InspectorDebugHook.enabled,
			"vmCounters": {},
			"dispatchCount": health.dispatchCount,
			"dispatcherBackend": health.dispatcherBackend,
			"nodeCount": $Nodes.get_child_count(),
			"frames": frame,
			"callbackUsec": diagnostic_intervals,
		}
		for key in ["scriptInstanceDataInputs", "scriptInstanceDataResults", "scriptInstanceDebugStateInstalls",
				"functionCallCount", "evaluationCount", "v8InspectorCdp", "cdpActive"]:
			if vm.has(key):
				result.vmCounters[key] = vm[key]
		var output := FileAccess.open(OS.get_environment("E7_HEALTH_OUTPUT"), FileAccess.WRITE)
		output.store_string(JSON.stringify(result))
		output.close()
		get_tree().quit(0)
		return
	push_error("Missing release runtime health")
	get_tree().quit(2)
