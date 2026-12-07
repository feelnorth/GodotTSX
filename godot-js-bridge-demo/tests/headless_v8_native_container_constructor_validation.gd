extends SceneTree

const CONSTRUCTOR_NAMES := [
	"GodotArray",
	"GodotDictionary",
	"PackedByteArray",
	"PackedInt32Array",
	"PackedInt64Array",
	"PackedFloat32Array",
	"PackedFloat64Array",
	"PackedStringArray",
	"PackedVector2Array",
	"PackedVector3Array",
	"PackedVector4Array",
	"PackedColorArray",
]

var _failed := false


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() != CONSTRUCTOR_NAMES.size() + 4:
		_fail("task5_constructor_manifest_arguments_invalid", args)
		return

	var single_wrapper_probes := {}
	for index in CONSTRUCTOR_NAMES.size():
		var name: String = CONSTRUCTOR_NAMES[index]
		var probe := _run_single_wrapper_probe(String(args[index + 2]), name)
		if probe.is_empty():
			return
		single_wrapper_probes[name] = probe

	var pollution_probe := _run_pollution_probe(String(args[1]))
	if pollution_probe.is_empty():
		return
	var rebind_probe := _run_single_wrapper_probe(String(args[CONSTRUCTOR_NAMES.size() + 2]), "GodotArray")
	if rebind_probe.is_empty():
		return
	var error_stress := _run_error_stress(String(args[CONSTRUCTOR_NAMES.size() + 3]))
	if error_stress.is_empty():
		return

	var scenario := _run_scenario(String(args[0]))
	if scenario.is_empty():
		return

	print("task5_single_constructor_probes:%s" % JSON.stringify(single_wrapper_probes))
	print("task5_constructor_rebind_probe:%s" % JSON.stringify(rebind_probe))
	print("task5_constructor_pollution_probe:%s" % JSON.stringify(pollution_probe))
	print("task5_constructor_error_stress:%s" % JSON.stringify(error_stress))
	print("task5_native_constructor_result:%s" % scenario.result_json)
	print("task5_native_constructor_arena:%s" % JSON.stringify(scenario.arena))
	if _failed:
		quit(1)
		return
	print("task5_native_container_constructor_validation_passed:v8:100000")
	quit(0)


func _run_single_wrapper_probe(manifest_path: String, expected_name: String) -> Dictionary:
	var runtime := _new_runtime("Task5Single%s" % expected_name)
	var arena_before: Dictionary = runtime.get_runtime_health().get("nativeVariantArena", {})
	var cells_before: Dictionary = runtime.get_variant_cell_store_report()
	var load_result := _load_manifest(runtime, manifest_path)
	if load_result.get("ok", false) != true:
		_fail("task5_single_constructor_load_failed", {"name": expected_name, "result": load_result})
		_dispose_runtime(runtime)
		return {}
	var result := _console_json(runtime, "task5_single_constructor_result:")
	if result.is_empty() or String(result.get("name", "")) != expected_name:
		_fail("task5_single_constructor_result_invalid", {"name": expected_name, "result": result})
		_dispose_runtime(runtime)
		return {}
	var arena_after: Dictionary = runtime.get_runtime_health().get("nativeVariantArena", {})
	var cells_after: Dictionary = runtime.get_variant_cell_store_report()
	var allocation_delta := int(arena_after.get("recordAllocationCount", 0)) - int(arena_before.get("recordAllocationCount", 0))
	var reuse_delta := int(arena_after.get("recordReuseCount", 0)) - int(arena_before.get("recordReuseCount", 0))
	result["recordAllocationOrReuseDelta"] = allocation_delta + reuse_delta
	result["wrapperAllocationCountDelta"] = allocation_delta + reuse_delta
	result["variantCellCreateCountDelta"] = int(cells_after.get("createCount", 0)) - int(cells_before.get("createCount", 0))
	result["activeRecordCountDelta"] = int(arena_after.get("activeRecordCount", 0)) - int(arena_before.get("activeRecordCount", 0))
	if int(result.wrapperAllocationCountDelta) != 1 \
			or int(result.recordAllocationOrReuseDelta) != 1 \
			or int(result.variantCellCreateCountDelta) != 0 \
			or int(result.activeRecordCountDelta) != 1:
		_fail("task5_single_constructor_counter_mismatch", result)
		_dispose_runtime(runtime)
		return {}
	_dispose_runtime(runtime)
	return result


func _run_pollution_probe(manifest_path: String) -> Dictionary:
	var runtime := _new_runtime("Task5PollutionProbe")
	var load_result := _load_manifest(runtime, manifest_path)
	if load_result.get("ok", false) != true:
		_fail("task5_pollution_probe_load_failed", load_result)
		_dispose_runtime(runtime)
		return {}
	var result := _console_json(runtime, "task5_constructor_pollution_probe:")
	if result.is_empty():
		_fail("task5_pollution_probe_result_missing", runtime.get_recent_console_entries())
		_dispose_runtime(runtime)
		return {}
	_dispose_runtime(runtime)
	return result


func _run_error_stress(manifest_path: String) -> Dictionary:
	var runtime := _new_runtime("Task5ConstructorErrorStress")
	var before: Dictionary = runtime.get_runtime_health().get("nativeVariantArena", {})
	var load_result := _load_manifest(runtime, manifest_path)
	if load_result.get("ok", false) != true:
		_fail("task5_constructor_error_stress_load_failed", load_result)
		_dispose_runtime(runtime)
		return {}
	var result := _console_json(runtime, "task5_constructor_error_stress_result:")
	if int(result.get("count", 0)) != 100000:
		_fail("task5_constructor_error_stress_result_invalid", result)
		_dispose_runtime(runtime)
		return {}
	var after: Dictionary = {}
	for _attempt in 32:
		runtime.run_runtime_gc()
		after = runtime.get_runtime_health().get("nativeVariantArena", {})
		if ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount"].all(
			func(key): return int(after.get(key, -1)) == 0
		):
			break
	result["before"] = before
	result["after"] = after
	result["allocationOrReuseDelta"] = \
		int(after.get("recordAllocationCount", 0)) + int(after.get("recordReuseCount", 0)) - \
		int(before.get("recordAllocationCount", 0)) - int(before.get("recordReuseCount", 0))
	result["explicitDisposeDelta"] = int(after.get("explicitDisposeCount", 0)) - int(before.get("explicitDisposeCount", 0))
	result["gcReleaseRequestDelta"] = int(after.get("gcReleaseRequestCount", 0)) - int(before.get("gcReleaseRequestCount", 0))
	result["recordReleaseDelta"] = int(after.get("recordReleaseCount", 0)) - int(before.get("recordReleaseCount", 0))
	result["explicitRecycledDelta"] = int(after.get("explicitRecycledRecordCount", 0)) - int(before.get("explicitRecycledRecordCount", 0))
	for key in ["allocationOrReuseDelta", "explicitDisposeDelta", "gcReleaseRequestDelta", "recordReleaseDelta", "explicitRecycledDelta"]:
		if int(result.get(key, -1)) != 100000:
			_fail("task5_constructor_error_stress_counter_mismatch", {"key": key, "result": result})
	for key in ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount"]:
		if int(after.get(key, -1)) != 0:
			_fail("task5_constructor_error_stress_not_drained", {"key": key, "result": result})
	_dispose_runtime(runtime)
	return result


func _run_scenario(manifest_path: String) -> Dictionary:
	var runtime := _new_runtime("Task5NativeContainerConstructorRuntime")
	var arena_before: Dictionary = runtime.get_runtime_health().get("nativeVariantArena", {})
	var load_result := _load_manifest(runtime, manifest_path)
	if load_result.get("ok", false) != true:
		_fail("task5_constructor_bundle_load_failed", load_result)
		_dispose_runtime(runtime)
		return {}
	var result := _console_json(runtime, "task5_constructor_result:")
	if result.is_empty():
		_fail("task5_constructor_result_missing", runtime.get_recent_console_entries())
		_dispose_runtime(runtime)
		return {}
	runtime.run_runtime_gc()
	runtime.run_runtime_gc()
	var arena_after: Dictionary = runtime.get_runtime_health().get("nativeVariantArena", {})
	for key in ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount"]:
		if int(arena_after.get(key, -1)) != 0:
			_fail("task5_constructor_arena_not_drained", {"key": key, "arena": arena_after})
	var allocation_delta := \
		int(arena_after.get("recordAllocationCount", 0)) + int(arena_after.get("recordReuseCount", 0)) - \
		int(arena_before.get("recordAllocationCount", 0)) - int(arena_before.get("recordReuseCount", 0))
	if allocation_delta < 100000:
		_fail("task5_constructor_stress_delta_too_small", allocation_delta)
	var arena := {"before": arena_before, "after": arena_after, "allocationOrReuseDelta": allocation_delta}
	_dispose_runtime(runtime)
	return {"result_json": JSON.stringify(result), "arena": arena}


func _new_runtime(runtime_name: String) -> GodotTSXRuntime:
	var runtime := GodotTSXRuntime.new()
	runtime.name = runtime_name
	root.add_child(runtime)
	return runtime


func _load_manifest(runtime: GodotTSXRuntime, manifest_path: String) -> Dictionary:
	return runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": "windows",
		"requestedEngine": "v8",
		"dispatcherBackend": "native-typed-binding",
	})


func _console_json(runtime: GodotTSXRuntime, prefix: String) -> Dictionary:
	for raw_entry in runtime.get_recent_console_entries():
		if raw_entry is Dictionary:
			var message := String(raw_entry.get("message", ""))
			if message.begins_with(prefix):
				var parsed = JSON.parse_string(message.trim_prefix(prefix))
				return parsed if parsed is Dictionary else {}
	return {}


func _dispose_runtime(runtime: GodotTSXRuntime) -> void:
	runtime.dispose_runtime()
	root.remove_child(runtime)
	runtime.free()


func _fail(code: String, detail: Variant) -> void:
	printerr("%s:%s" % [code, JSON.stringify(detail)])
	_failed = true
