extends SceneTree

const SOAK_DISPATCH_COUNT := 2000
const SOAK_SAMPLE_INTERVAL := 100


func _init() -> void:
	var soak_dispatch_count := _env_int("GODOTTSX_SOAK_DISPATCH_COUNT", SOAK_DISPATCH_COUNT)
	var soak_sample_interval := _env_int("GODOTTSX_SOAK_SAMPLE_INTERVAL", SOAK_SAMPLE_INTERVAL)
	var max_avg_dispatch_ms := _env_float("GODOTTSX_SOAK_MAX_AVG_DISPATCH_MS", 0.0)
	var max_peak_memory_bytes := _env_int("GODOTTSX_SOAK_MAX_PEAK_MEMORY_BYTES", 0)
	var max_memory_delta_bytes := _env_int("GODOTTSX_SOAK_MAX_MEMORY_DELTA_BYTES", 0)
	var min_samples := _env_int("GODOTTSX_SOAK_MIN_SAMPLES", max(1, soak_dispatch_count / soak_sample_interval))
	if soak_dispatch_count <= 0 or soak_sample_interval <= 0 or min_samples <= 0:
		printerr("runtime_soak_sample_budget_invalid")
		quit(1)
		return

	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		printerr("runtime_soak_runtime_missing")
		quit(1)
		return

	var record := _find_editor_demo_record(runtime)
	var handle := String(record.get("handle", ""))
	if handle.is_empty():
		printerr("runtime_soak_handle_missing")
		quit(1)
		return

	var samples: Array[Dictionary] = []
	var previous_peak_memory := 0
	var previous_peak_malloc := 0
	var total_dispatch_usec := 0

	for index in range(soak_dispatch_count):
		var dispatch_started_usec := Time.get_ticks_usec()
		var result := _dispatch_stress_update(runtime, handle, index)
		var dispatch_duration_usec := Time.get_ticks_usec() - dispatch_started_usec
		total_dispatch_usec += dispatch_duration_usec
		if result.get("ok", false) != true:
			var failure_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
			printerr("runtime_soak_dispatch_failed:%s:diagnostics=%s" % [JSON.stringify(result), JSON.stringify(failure_snapshot.get("recentDiagnostics", []))])
			quit(1)
			return
		var value := _extract_dispatch_value(result)
		if int(value.get("stressChecksum", 0)) <= 0:
			printerr("runtime_soak_stress_checksum_missing:%s" % JSON.stringify(result))
			quit(1)
			return
		if (index + 1) % soak_sample_interval == 0:
			runtime.call("run_runtime_gc")
			var report: Dictionary = runtime.call("get_runtime_stability_report")
			var memory_sample: Dictionary = report.get("lastMemorySample", {})
			if int(report.get("memorySampleCount", 0)) < samples.size() + 1:
				printerr("runtime_soak_memory_trend_missing")
				quit(1)
				return
			if memory_sample.get("available", false) != true:
				printerr("runtime_soak_memory_sample_unavailable")
				quit(1)
				return
			if int(memory_sample.get("memoryUsedSize", 0)) <= 0 or int(memory_sample.get("mallocSize", 0)) <= 0:
				printerr("runtime_soak_memory_sample_invalid")
				quit(1)
				return
			var peak_memory := int(report.get("peakMemoryUsedSize", 0))
			var peak_malloc := int(report.get("peakMallocSize", 0))
			if peak_memory < previous_peak_memory or peak_malloc < previous_peak_malloc:
				printerr("runtime_soak_memory_peak_regressed")
				quit(1)
				return
			previous_peak_memory = peak_memory
			previous_peak_malloc = peak_malloc
			samples.append({
				"dispatchIndex": index + 1,
				"memoryUsedSize": int(memory_sample.get("memoryUsedSize", 0)),
				"mallocSize": int(memory_sample.get("mallocSize", 0)),
				"peakMemoryUsedSize": peak_memory,
				"peakMallocSize": peak_malloc,
				"dispatchDurationMs": float(dispatch_duration_usec) / 1000.0
			})

	var final_report: Dictionary = runtime.call("get_runtime_stability_report")
	if int(final_report.get("dispatchCount", 0)) < soak_dispatch_count:
		printerr("runtime_soak_dispatch_count_invalid")
		quit(1)
		return
	if int(final_report.get("failedDispatchCount", 0)) != 0:
		printerr("runtime_soak_failed_dispatch_count_invalid")
		quit(1)
		return
	if samples.size() < min_samples:
		printerr("runtime_soak_memory_trend_missing")
		quit(1)
		return
	var first_memory := int(samples[0].get("memoryUsedSize", 0))
	var last_memory := int(samples[samples.size() - 1].get("memoryUsedSize", 0))
	var memory_delta := last_memory - first_memory
	if max_memory_delta_bytes > 0 and memory_delta > max_memory_delta_bytes:
		printerr("runtime_soak_memory_delta_budget_exceeded:%d>%d" % [memory_delta, max_memory_delta_bytes])
		quit(1)
		return
	if int(final_report.get("recentEventCount", 0)) > int(final_report.get("eventCapacity", 0)):
		printerr("runtime_soak_event_capacity_exceeded")
		quit(1)
		return
	if int(final_report.get("recentDispatchResultCount", 0)) > int(final_report.get("dispatchResultCapacity", 0)):
		printerr("runtime_soak_dispatch_capacity_exceeded")
		quit(1)
		return
	var avg_dispatch_ms := (float(total_dispatch_usec) / 1000.0) / float(soak_dispatch_count)
	if max_avg_dispatch_ms > 0.0 and avg_dispatch_ms > max_avg_dispatch_ms:
		printerr("runtime_soak_avg_dispatch_budget_exceeded:%.3f>%0.3f" % [avg_dispatch_ms, max_avg_dispatch_ms])
		quit(1)
		return
	if max_peak_memory_bytes > 0 and int(final_report.get("peakMemoryUsedSize", 0)) > max_peak_memory_bytes:
		printerr("runtime_soak_peak_memory_budget_exceeded:%d>%d" % [int(final_report.get("peakMemoryUsedSize", 0)), max_peak_memory_bytes])
		quit(1)
		return

	var reload_result: Dictionary = runtime.call("reload_bundle")
	if reload_result.get("ok", false) != true:
		printerr("runtime_soak_reload_failed:%s" % JSON.stringify(reload_result))
		quit(1)
		return
	if int(reload_result.get("restoredInstanceCount", 0)) < 1:
		printerr("runtime_soak_reload_instance_restore_missing:%s" % JSON.stringify(reload_result))
		quit(1)
		return
	var refreshed_record := _find_editor_demo_record(runtime)
	var reloaded_dispatch := _dispatch_stress_update(runtime, String(refreshed_record.get("handle", "")), soak_dispatch_count + 1)
	if reloaded_dispatch.get("ok", false) != true:
		printerr("runtime_soak_reload_dispatch_failed:%s" % JSON.stringify(reloaded_dispatch))
		quit(1)
		return

	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var dispatcher_backend := String(snapshot.get("dispatcherBackend", ""))
	if dispatcher_backend != "native-typed-binding":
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

	print("runtime_soak_validation_passed samples=%d dispatch=%d avgDispatchMs=%.3f peakMemory=%d firstMemory=%d lastMemory=%d memoryDelta=%d dispatcherBackend=%s engine=%s" % [samples.size(), soak_dispatch_count, avg_dispatch_ms, int(final_report.get("peakMemoryUsedSize", 0)), first_memory, last_memory, memory_delta, dispatcher_backend, runtime_engine])
	quit(0)


func _env_int(name: String, default_value: int) -> int:
	var value := OS.get_environment(name)
	if value.is_empty() or not value.is_valid_int():
		return default_value
	return int(value)


func _env_float(name: String, default_value: float) -> float:
	var value := OS.get_environment(name)
	if value.is_empty() or not value.is_valid_float():
		return default_value
	return float(value)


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


func _dispatch_stress_update(runtime: Node, handle: String, index: int) -> Dictionary:
	return runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.update",
		"payload": {
			"handle": handle,
			"className": "EditorCommercialRuntimeDemo",
			"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
			"delta": 0.016,
			"stressItems": _make_stress_items(index)
		}
	})


func _extract_dispatch_value(result: Dictionary) -> Dictionary:
	var first_value: Variant = result.get("value", {})
	if result.has("jsResult"):
		first_value = result.get("jsResult", {})
	elif result.has("dispatchResult"):
		first_value = result.get("dispatchResult", {})
	if first_value is Dictionary and first_value.has("value"):
		var nested_value: Variant = first_value.get("value", {})
		if nested_value is Dictionary:
			if nested_value.has("value") and nested_value.get("value", {}) is Dictionary:
				return nested_value.get("value", {})
			return nested_value
	if first_value is Dictionary:
		return first_value
	return {}


func _make_stress_items(index: int) -> Array:
	var items := []
	for item_index in range(32):
		items.append({
			"id": index * 32 + item_index,
			"value": float((index + 1) * (item_index + 3)) / 17.0,
			"tag": "native-soak-%d-%d" % [index, item_index]
		})
	return items
