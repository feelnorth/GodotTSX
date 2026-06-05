extends SceneTree

const SOAK_DISPATCH_COUNT := 2000
const SOAK_SAMPLE_INTERVAL := 100


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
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

	for index in range(SOAK_DISPATCH_COUNT):
		var result := _dispatch_stress_update(runtime, handle, index)
		if result.get("ok", false) != true:
			printerr("runtime_soak_dispatch_failed:%s" % JSON.stringify(result))
			quit(1)
			return
		var value := _extract_dispatch_value(result)
		if int(value.get("stressChecksum", 0)) <= 0:
			printerr("runtime_soak_stress_checksum_missing:%s" % JSON.stringify(result))
			quit(1)
			return
		if (index + 1) % SOAK_SAMPLE_INTERVAL == 0:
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
				"peakMallocSize": peak_malloc
			})

	var final_report: Dictionary = runtime.call("get_runtime_stability_report")
	if int(final_report.get("dispatchCount", 0)) < SOAK_DISPATCH_COUNT:
		printerr("runtime_soak_dispatch_count_invalid")
		quit(1)
		return
	if int(final_report.get("failedDispatchCount", 0)) != 0:
		printerr("runtime_soak_failed_dispatch_count_invalid")
		quit(1)
		return
	if samples.size() < SOAK_DISPATCH_COUNT / SOAK_SAMPLE_INTERVAL:
		printerr("runtime_soak_memory_trend_missing")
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

	var reload_result: Dictionary = runtime.call("reload_bundle")
	if reload_result.get("ok", false) != true:
		printerr("runtime_soak_reload_failed:%s" % JSON.stringify(reload_result))
		quit(1)
		return
	var register_result: Dictionary = runtime.call("register_ts_instance", record)
	if register_result.get("ok", false) != true:
		printerr("runtime_soak_register_after_reload_failed:%s" % JSON.stringify(register_result))
		quit(1)
		return
	var reloaded_dispatch := _dispatch_stress_update(runtime, String(record.get("handle", "")), SOAK_DISPATCH_COUNT + 1)
	if reloaded_dispatch.get("ok", false) != true:
		printerr("runtime_soak_reload_dispatch_failed:%s" % JSON.stringify(reloaded_dispatch))
		quit(1)
		return

	print("runtime_soak_validation_passed samples=%d dispatch=%d" % [samples.size(), SOAK_DISPATCH_COUNT])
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
