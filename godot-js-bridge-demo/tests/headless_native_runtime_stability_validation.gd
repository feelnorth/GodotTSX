extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		printerr("runtime_stability_runtime_missing")
		quit(1)
		return

	var handle := _find_editor_demo_handle(runtime)
	if handle.is_empty():
		printerr("runtime_stability_handle_missing")
		quit(1)
		return

	for index in range(260):
		var result := _dispatch_update(runtime, handle)
		if result.get("ok", false) != true:
			var failure_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
			printerr("runtime_stability_dispatch_failed:%s:diagnostics=%s" % [JSON.stringify(result), JSON.stringify(failure_snapshot.get("recentDiagnostics", []))])
			quit(1)
			return

	var exception_result := _dispatch_debug_probe(runtime, handle)
	if exception_result.get("ok", true) != false:
		printerr("runtime_stability_exception_missing:%s" % JSON.stringify(exception_result))
		quit(1)
		return

	var recovery_result := _dispatch_update(runtime, handle)
	if recovery_result.get("ok", false) != true:
		printerr("runtime_stability_exception_isolated:%s" % JSON.stringify(recovery_result))
		quit(1)
		return

	runtime.call("run_runtime_gc")
	runtime.call("run_runtime_gc")

	var report: Dictionary = runtime.call("get_runtime_stability_report")
	if String(report.get("stabilitySchemaVersion", "")) != "godottsx-runtime-stability-v1":
		printerr("runtime_stability_schema_invalid")
		quit(1)
		return
	if int(report.get("dispatchCount", 0)) < 262:
		printerr("runtime_stability_dispatch_count_invalid")
		quit(1)
		return
	if int(report.get("failedDispatchCount", 0)) != 1:
		printerr("runtime_stability_failed_dispatch_count_invalid")
		quit(1)
		return
	if int(report.get("gcRunCount", 0)) < 2:
		printerr("runtime_stability_gc_count_invalid")
		quit(1)
		return
	var memory_sample: Dictionary = report.get("lastMemorySample", {})
	if int(report.get("memorySampleCount", 0)) < 1:
		printerr("runtime_stability_memory_sample_missing")
		quit(1)
		return
	if memory_sample.get("available", false) != true:
		printerr("runtime_stability_memory_sample_unavailable")
		quit(1)
		return
	if int(memory_sample.get("memoryUsedSize", 0)) <= 0:
		printerr("runtime_stability_memory_used_size_invalid")
		quit(1)
		return
	if int(memory_sample.get("mallocSize", 0)) <= 0:
		printerr("runtime_stability_malloc_size_invalid")
		quit(1)
		return
	if int(report.get("peakMemoryUsedSize", 0)) < int(memory_sample.get("memoryUsedSize", 0)):
		printerr("runtime_stability_peak_memory_used_size_invalid")
		quit(1)
		return
	if int(report.get("peakMallocSize", 0)) < int(memory_sample.get("mallocSize", 0)):
		printerr("runtime_stability_peak_malloc_size_invalid")
		quit(1)
		return
	if int(report.get("recentEventCount", 0)) > int(report.get("eventCapacity", 0)):
		printerr("runtime_stability_event_capacity_exceeded")
		quit(1)
		return
	if int(report.get("recentDispatchResultCount", 0)) > int(report.get("dispatchResultCapacity", 0)):
		printerr("runtime_stability_dispatch_capacity_exceeded")
		quit(1)
		return
	if int(report.get("recentDiagnosticCount", 0)) > int(report.get("diagnosticCapacity", 0)):
		printerr("runtime_stability_diagnostic_capacity_exceeded")
		quit(1)
		return

	var record := _find_editor_demo_record(runtime)
	var reload_result: Dictionary = runtime.call("reload_bundle")
	if reload_result.get("ok", false) != true:
		printerr("runtime_stability_reload_failed:%s" % JSON.stringify(reload_result))
		quit(1)
		return
	if int(reload_result.get("restoredInstanceCount", 0)) < 1:
		printerr("runtime_stability_reload_instance_restore_missing:%s" % JSON.stringify(reload_result))
		quit(1)
		return
	var refreshed_record := _find_editor_demo_record(runtime)
	var reloaded_dispatch := _dispatch_update(runtime, String(refreshed_record.get("handle", "")))
	if reloaded_dispatch.get("ok", false) != true:
		printerr("runtime_stability_reload_preserved_contract:%s" % JSON.stringify(reloaded_dispatch))
		quit(1)
		return

	var reloaded_report: Dictionary = runtime.call("get_runtime_stability_report")
	if int(reloaded_report.get("reloadCount", 0)) < 1:
		printerr("runtime_stability_reload_count_invalid")
		quit(1)
		return
	if int(reloaded_report.get("gcRunCount", 0)) < 2:
		printerr("runtime_stability_reload_lost_gc_count")
		quit(1)
		return

	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if String(snapshot.get("dispatcherBackend", "")) != "native-typed-binding":
		printerr("dispatcherBackend must be native-typed-binding")
		quit(1)
		return
	var backend: Dictionary = snapshot.get("backend", {})
	var runtime_engine := String(backend.get("engine", ""))
	var expected_runtime_engine := OS.get_environment("GODOTTSX_EXPECTED_RUNTIME_ENGINE").strip_edges()
	if not expected_runtime_engine.is_empty() and runtime_engine != expected_runtime_engine:
		printerr("runtime_engine_mismatch:%s!=%s" % [runtime_engine, expected_runtime_engine])
		quit(1)
		return

	print("runtime_stability_validation_passed dispatcherBackend=native-typed-binding engine=%s" % runtime_engine)
	quit(0)


func _find_editor_demo_handle(runtime: Node) -> String:
	var record := _find_editor_demo_record(runtime)
	return String(record.get("handle", ""))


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


func _dispatch_update(runtime: Node, handle: String) -> Dictionary:
	return runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.update",
		"payload": {
			"handle": handle,
			"className": "EditorCommercialRuntimeDemo",
			"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
			"delta": 0.016
		}
	})


func _dispatch_debug_probe(runtime: Node, handle: String) -> Dictionary:
	return runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.debug_probe",
		"payload": {
			"handle": handle,
			"className": "EditorCommercialRuntimeDemo",
			"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
			"nodePath": "/root/editor_commercial_runtime_demo"
		}
	})
