extends SceneTree


const DEFAULT_CYCLE_COUNT := 12
const DEFAULT_DISPATCH_PER_CYCLE := 250
const DEFAULT_NODE_CHURN_PER_CYCLE := 1
const DEFAULT_MINIMUM_OBSERVATION_MS := 5500
const EXPECTED_PERSISTENT_INSTANCE_COUNT := 3


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var started_at_ms := Time.get_ticks_msec()
	var cycle_count := _env_int("GODOTTSX_LONG_SESSION_CYCLES", DEFAULT_CYCLE_COUNT)
	var dispatch_per_cycle := _env_int("GODOTTSX_LONG_SESSION_DISPATCH_PER_CYCLE", DEFAULT_DISPATCH_PER_CYCLE)
	var node_churn_per_cycle := _env_int("GODOTTSX_LONG_SESSION_NODE_CHURN_PER_CYCLE", DEFAULT_NODE_CHURN_PER_CYCLE)
	var minimum_observation_ms := _env_int(
		"GODOTTSX_LONG_SESSION_MINIMUM_OBSERVATION_MS",
		DEFAULT_MINIMUM_OBSERVATION_MS
	)
	var progress_path := OS.get_environment("GODOTTSX_LONG_SESSION_PROGRESS_PATH").strip_edges()
	if (
		cycle_count < 8 or
		dispatch_per_cycle <= 0 or
		node_churn_per_cycle <= 0 or
		minimum_observation_ms < 5000 or
		progress_path.is_empty()
	):
		_fail("windows_v8_long_session_configuration_invalid", {
			"cycleCount": cycle_count,
			"dispatchPerCycle": dispatch_per_cycle,
			"nodeChurnPerCycle": node_churn_per_cycle,
			"minimumObservationMs": minimum_observation_ms,
			"progressPath": progress_path
		})
		return

	var progress_file := FileAccess.open(progress_path, FileAccess.WRITE)
	if progress_file == null:
		_fail("windows_v8_long_session_progress_open_failed", progress_path)
		return

	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	var script_resource: Script = load("res://scripts/ts/EditorCommercialRuntimeDemo.ts")
	var persistent_nodes: Array[Node3D] = []
	for index in range(2):
		var node := Node3D.new()
		node.name = "LongSessionPersistentNode%d" % index
		node.set_script(script_resource)
		scene.add_child(node)
		persistent_nodes.push_back(node)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		_fail("windows_v8_long_session_runtime_missing")
		return
	var persistent_handles := _editor_demo_handles(runtime)
	if persistent_handles.size() != EXPECTED_PERSISTENT_INSTANCE_COUNT:
		_fail("windows_v8_long_session_initial_instance_count", persistent_handles)
		return
	var initial_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var baseline_payload_store_total := _payload_store_total(initial_snapshot)
	if baseline_payload_store_total < EXPECTED_PERSISTENT_INSTANCE_COUNT:
		_fail("windows_v8_long_session_payload_store_baseline_invalid", initial_snapshot)
		return

	_write_progress(progress_file, {
		"phase": "ready",
		"cycle": 0,
		"scriptRecordCount": persistent_handles.size(),
		"instanceCount": int(initial_snapshot.get("instanceCount", -1)),
		"payloadStoreTotal": baseline_payload_store_total
	})

	var total_dispatch_count := 0
	for cycle_index in range(cycle_count):
		for dispatch_index in range(dispatch_per_cycle):
			var handle := String(persistent_handles[dispatch_index % persistent_handles.size()])
			var result := _dispatch_stress_update(
				runtime,
				handle,
				cycle_index * dispatch_per_cycle + dispatch_index
			)
			if result.get("ok", false) != true:
				_fail("windows_v8_long_session_dispatch_failed", {
					"cycle": cycle_index + 1,
					"dispatch": dispatch_index,
					"result": result
				})
				return
			var value := _extract_dispatch_value(result)
			if int(value.get("stressChecksum", 0)) <= 0:
				_fail("windows_v8_long_session_checksum_missing", result)
				return
			total_dispatch_count += 1

		for churn_index in range(node_churn_per_cycle):
			var temporary := Node3D.new()
			temporary.name = "LongSessionTemporaryNode%d_%d" % [cycle_index, churn_index]
			temporary.set_script(script_resource)
			scene.add_child(temporary)
			await process_frame
			await process_frame
			var churn_handles := _editor_demo_handles(runtime)
			if churn_handles.size() != EXPECTED_PERSISTENT_INSTANCE_COUNT + 1:
				_fail("windows_v8_long_session_churn_registration_failed", {
					"cycle": cycle_index + 1,
					"handles": churn_handles
				})
				return
			temporary.queue_free()
			await process_frame
			await process_frame
			if _editor_demo_handles(runtime) != persistent_handles:
				_fail("windows_v8_long_session_churn_cleanup_failed", {
					"cycle": cycle_index + 1,
					"expected": persistent_handles,
					"actual": _editor_demo_handles(runtime)
				})
				return

		var pre_reload_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
		if (
			int(pre_reload_snapshot.get("instanceCount", -1)) != EXPECTED_PERSISTENT_INSTANCE_COUNT or
			_payload_store_total(pre_reload_snapshot) != baseline_payload_store_total
		):
			_fail("windows_v8_long_session_cycle_baseline_not_restored", {
				"cycle": cycle_index + 1,
				"snapshot": pre_reload_snapshot,
				"baselinePayloadStoreTotal": baseline_payload_store_total
			})
			return

		runtime.call("run_runtime_gc")
		runtime.call("run_runtime_gc")
		var reload_result: Dictionary = runtime.call("reload_bundle")
		if (
			reload_result.get("ok", false) != true or
			int(reload_result.get("restoredInstanceCount", -1)) != EXPECTED_PERSISTENT_INSTANCE_COUNT
		):
			_fail("windows_v8_long_session_reload_failed", {
				"cycle": cycle_index + 1,
				"result": reload_result
			})
			return
		persistent_handles = _editor_demo_handles(runtime)
		if persistent_handles.size() != EXPECTED_PERSISTENT_INSTANCE_COUNT:
			_fail("windows_v8_long_session_reload_handle_count", persistent_handles)
			return
		for handle in persistent_handles:
			var resumed := _dispatch_stress_update(runtime, String(handle), total_dispatch_count + 1)
			if resumed.get("ok", false) != true:
				_fail("windows_v8_long_session_reload_dispatch_failed", resumed)
				return

		var report: Dictionary = runtime.call("get_runtime_stability_report")
		var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
		var health: Dictionary = report.get("health", {})
		var backend_report: Dictionary = health.get("quickjs", {})
		var arena: Dictionary = backend_report.get("typedObjectArena", {})
		var memory: Dictionary = report.get("lastMemorySample", {})
		if int(report.get("failedDispatchCount", -1)) != 0:
			_fail("windows_v8_long_session_failed_dispatch_count", report)
			return
		if (
			_editor_demo_handles(runtime).size() != EXPECTED_PERSISTENT_INSTANCE_COUNT or
			_payload_store_total(snapshot) != baseline_payload_store_total
		):
			_fail("windows_v8_long_session_post_reload_baseline_invalid", snapshot)
			return

		_write_progress(progress_file, {
			"phase": "cycle",
			"cycle": cycle_index + 1,
			"dispatchCount": int(report.get("dispatchCount", 0)),
			"failedDispatchCount": int(report.get("failedDispatchCount", 0)),
			"reloadCount": int(report.get("reloadCount", 0)),
			"scriptRecordCount": _editor_demo_handles(runtime).size(),
			"instanceCount": int(snapshot.get("instanceCount", -1)),
			"payloadStoreTotal": _payload_store_total(snapshot),
			"memoryUsedSize": int(memory.get("memoryUsedSize", 0)),
			"mallocSize": int(memory.get("mallocSize", 0)),
			"peakMemoryUsedSize": int(report.get("peakMemoryUsedSize", 0)),
			"peakMallocSize": int(report.get("peakMallocSize", 0)),
			"arenaActiveRecordCount": int(arena.get("activeRecordCount", 0)),
			"arenaEngineObjectHostLiveBindingCount": int(arena.get("engineObjectHostLiveBindingCount", 0)),
			"arenaPendingGcReleaseCount": int(arena.get("pendingGcReleaseCount", 0)),
			"arenaPendingNativeDestroyCount": int(arena.get("pendingNativeDestroyCount", 0)),
			"arenaSignalCacheCount": int(arena.get("signalConnectionCacheEntryCount", 0))
		})

	var before_dispose_report: Dictionary = runtime.call("get_runtime_stability_report")
	if int(before_dispose_report.get("reloadCount", 0)) != cycle_count:
		_fail("windows_v8_long_session_reload_count_invalid", before_dispose_report)
		return
	runtime.call("dispose_runtime")
	var disposed_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var disposed_health: Dictionary = runtime.call("get_runtime_health")
	var teardown: Dictionary = disposed_health.get("lastBackendSessionTeardown", {})
	if (
		disposed_snapshot.get("initialized", true) != false or
		Dictionary(disposed_snapshot.get("scriptRecords", {})).size() != 0 or
		_payload_store_total(disposed_snapshot) != 0 or
		teardown.get("ok", false) != true
	):
		_fail("windows_v8_long_session_final_teardown_incomplete", {
			"snapshot": disposed_snapshot,
			"health": disposed_health
		})
		return

	_write_progress(progress_file, {
		"phase": "disposed",
		"cycle": cycle_count,
		"scriptRecordCount": 0,
		"instanceCount": int(disposed_snapshot.get("instanceCount", -1)),
		"payloadStoreTotal": _payload_store_total(disposed_snapshot),
		"teardownOk": true
	})
	progress_file.close()

	var observation_elapsed_ms := Time.get_ticks_msec() - started_at_ms
	while observation_elapsed_ms < minimum_observation_ms:
		var remaining_seconds := float(minimum_observation_ms - observation_elapsed_ms) / 1000.0
		await create_timer(minf(remaining_seconds, 0.25)).timeout
		observation_elapsed_ms = Time.get_ticks_msec() - started_at_ms
	await create_timer(0.75).timeout
	print("windows_v8_long_session_report:%s" % JSON.stringify({
		"ok": true,
		"cycleCount": cycle_count,
		"dispatchPerCycle": dispatch_per_cycle,
		"totalDispatchCount": total_dispatch_count,
		"nodeChurnPerCycle": node_churn_per_cycle,
		"baselineScriptRecordCount": EXPECTED_PERSISTENT_INSTANCE_COUNT,
		"baselinePayloadStoreTotal": baseline_payload_store_total,
		"reloadCount": cycle_count,
		"failedDispatchCount": 0,
		"finalScriptRecordCount": 0,
		"finalPayloadStoreTotal": 0,
		"minimumObservationMs": minimum_observation_ms,
		"observationElapsedMs": observation_elapsed_ms,
		"teardownClosed": true,
		"engine": "v8",
		"dispatcherBackend": "native-typed-binding"
	}))
	quit(0)


func _write_progress(file: FileAccess, payload: Dictionary) -> void:
	var record := payload.duplicate(true)
	record["timestampUnixMs"] = int(Time.get_unix_time_from_system() * 1000.0)
	file.store_line(JSON.stringify(record))
	file.flush()


func _editor_demo_handles(runtime: Node) -> Array[String]:
	var result: Array[String] = []
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var records: Dictionary = snapshot.get("scriptRecords", {})
	for key in records.keys():
		var record: Dictionary = records.get(key, {})
		if String(record.get("className", "")) == "EditorCommercialRuntimeDemo":
			result.push_back(String(key))
	result.sort()
	return result


func _payload_store_total(snapshot: Dictionary) -> int:
	var dispatcher_stats: Dictionary = snapshot.get("dispatcherStats", {})
	var payload_store: Dictionary = dispatcher_stats.get("payloadStore", {})
	return int(payload_store.get("total", -1))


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
	var value: Variant = result.get("jsResult", result.get("dispatchResult", result.get("value", {})))
	for _depth in range(3):
		if value is Dictionary and value.has("value") and value.get("value", {}) is Dictionary:
			value = value.get("value", {})
		else:
			break
	return value if value is Dictionary else {}


func _make_stress_items(index: int) -> Array:
	var items := []
	for item_index in range(32):
		items.append({
			"id": index * 32 + item_index,
			"value": float((index + 1) * (item_index + 3)) / 17.0,
			"tag": "long-session-%d-%d" % [index, item_index]
		})
	return items


func _env_int(name: String, default_value: int) -> int:
	var value := OS.get_environment(name)
	if value.is_empty() or not value.is_valid_int():
		return default_value
	return int(value)


func _fail(code: String, details: Variant = null) -> void:
	printerr("%s:%s" % [code, JSON.stringify(details)])
	quit(1)
