extends SceneTree

var _failed := false


func _init() -> void:
	var runtime := GodotTSXRuntime.new()
	root.add_child(runtime)

	var before: Dictionary = runtime.get_variant_cell_store_report()
	_require(int(before.get("activeCount", -1)) == 0, "variant_cell_store_initial_active_count")
	_require(not bool(before.get("disposed", true)), "variant_cell_store_initial_session")
	_require(int(before.get("directOperationCount", -1)) == 0, "directOperationCount")
	_require(int(before.get("releaseQueueDrainCount", -1)) == 0, "releaseQueueDrainCount")
	_require(int(before.get("releaseQueueDrainedHandleCount", -1)) == 0, "releaseQueueDrainedHandleCount")
	_require(int(before.get("safepointFlushCount", -1)) == 0, "safepointFlushCount")

	var report: Dictionary = runtime.run_native_binding_self_test()
	print(JSON.stringify(report))
	_require(bool(report.get("ok", false)), "variant_cell_store_self_test")
	_require(bool(report.get("aliasConflictZeroCommit", false)), "aliasConflictZeroCommit")
	_require(bool(report.get("equalAliasCommit", false)), "equalAliasCommit")
	_require(bool(report.get("missingMutationRejected", false)), "missingMutationRejected")
	_require(bool(report.get("duplicateArgumentMutationRejected", false)), "duplicateArgumentMutationRejected")
	_require(bool(report.get("directArrayPassed", false)), "directArrayPassed")
	_require(bool(report.get("directDictionaryPassed", false)), "directDictionaryPassed")
	_require(bool(report.get("packedAllPassed", false)), "packedAllPassed")
	for packed_field in [
		"packedBytePassed",
		"packedInt32Passed",
		"packedInt64Passed",
		"packedFloat32Passed",
		"packedFloat64Passed",
		"packedStringPassed",
		"packedVector2Passed",
		"packedVector3Passed",
		"packedVector4Passed",
		"packedColorPassed",
	]:
		_require(bool(report.get(packed_field, false)), packed_field)
	_require(bool(report.get("staleGenerationRejected", false)), "staleGenerationRejected")
	_require(bool(report.get("wrongRuntimeRejected", false)), "wrongRuntimeRejected")
	_require(bool(report.get("outOfBoundsRejected", false)), "outOfBoundsRejected")
	_require(bool(report.get("typeMismatchRejected", false)), "typeMismatchRejected")
	_require(bool(report.get("packedRangeRejected", false)), "packedRangeRejected")
	_require(bool(report.get("ordinaryOperationsNoDrain", false)), "ordinaryOperationsNoDrain")
	_require(bool(report.get("wrongThreadTestAvailable", false)), "wrongThreadTestAvailable")
	_require(bool(report.get("wrongThreadRejected", false)), "wrongThreadRejected")
	_require(bool(report.get("teardownAccessRejected", false)), "teardownAccessRejected")
	_require(bool(report.get("releaseQueueSafepointPassed", false)), "releaseQueueSafepointPassed")

	var after: Dictionary = runtime.get_variant_cell_store_report()
	_require(int(after.get("activeCount", -1)) == 0, "variant_cell_store_final_active_count")
	_require(int(after.get("directOperationCount", 0)) > 0, "direct_operations_executed")
	_require(int(after.get("releaseQueueDrainCount", 0)) > 0, "release_queue_drained")
	_require(int(after.get("releaseQueueDrainedHandleCount", 0)) > 0, "queued_handle_released")
	_require(int(after.get("safepointFlushCount", 0)) > 0, "safepoint_executed")
	runtime.queue_free()
	if _failed:
		quit(1)
		return
	print("variant_cell_store_validation_passed")
	quit(0)


func _require(condition: bool, label: String) -> void:
	if condition:
		return
	push_error(label)
	_failed = true
