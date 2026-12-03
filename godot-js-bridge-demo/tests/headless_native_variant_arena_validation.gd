extends SceneTree

var _failed := false


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var user_args := OS.get_cmdline_user_args()
	var engine := "v8" if user_args.is_empty() else String(user_args[0])
	_require(engine == "v8", "windows_v8_only")

	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	runtime.initialize_runtime({
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"bundleName": "native-variant-arena-validation",
	})

	var initial_health: Dictionary = runtime.get_runtime_health()
	_require(bool(initial_health.get("initialized", false)), "v8_runtime_initialized")
	var backend: Dictionary = initial_health.get("quickjs", {})
	_require(String(backend.get("engine", "")) == "v8", "v8_backend_selected")
	var before_frame: Dictionary = initial_health.get("nativeVariantArena", {})
	var frame_drains_before := int(before_frame.get("gcDrainCount", -1))
	await process_frame
	await process_frame
	var after_frame: Dictionary = runtime.get_runtime_health().get("nativeVariantArena", {})
	_require(
		int(after_frame.get("gcDrainCount", -1)) > frame_drains_before,
		"frameSafepointDrained"
	)

	var report: Dictionary = runtime.run_native_variant_arena_self_test()
	print(JSON.stringify(report))
	_require(bool(report.get("ok", false)), "native_variant_arena_self_test")
	for evidence in [
		"stableRecordAddresses",
		"freeListReused",
		"generationAdvanced",
		"foreignRecordRejected",
		"unconstructedSlotRejected",
		"invalidPointerRejected",
		"wrongThreadRejected",
		"disposeReservedUntilGc",
		"noReuseBeforeGc",
		"disposedRecordRecycledAfterGc",
		"duplicateEnqueueIgnored",
		"gcThreadOnlyEnqueued",
		"ownerThreadDestroyedReferences",
		"packedGcDirectRecycle",
		"arrayGcDeferredToOwner",
		"disposedReferenceRecordDeferredToOwner",
		"directRecycleTeardownInterleaving",
		"mpscPublishWindowInterleaving",
		"sameSlotLateReleaseIdRejected",
		"crossSessionLateReleaseIdRejected",
		"backingStorePendingTeardownRejected",
		"backingStorePendingStatePreserved",
		"backingStoreCallbackThenTeardownSucceeded",
		"backingStoreBarrierRestartSucceeded",
		"multiPageActiveBoundaryReached",
		"multiPageFreeRecordCapacityReserved",
		"multiPageRecycleCapacityInvariant",
		"v8MicrotaskCheckpointDrained",
		"concurrentStressPassed",
		"liveArenaInitiallyClean",
		"liveArenaRestoredFresh",
		"staleRecordRejected",
		"teardownIdempotent",
	]:
		_require(bool(report.get(evidence, false)), evidence)
	_require(int(report.get("activeRecordCount", -1)) == 0, "activeRecordCount")
	_require(int(report.get("pendingGcReleaseCount", -1)) == 0, "pendingGcReleaseCount")
	_require(int(report.get("outstandingBackingStoreCount", -1)) == 0, "outstandingBackingStoreCount")
	var multi_page_before: Dictionary = report.get("multiPageBeforeRecycle", {})
	var multi_page_after: Dictionary = report.get("multiPageAfterRecycle", {})
	_require(int(multi_page_before.get("activeRecordCount", -1)) == 4097, "multi_page_active_4097")
	_require(int(multi_page_before.get("pageCount", -1)) == 2, "multi_page_second_page")
	_require(int(multi_page_before.get("freeRecordCapacity", -1)) >= int(multi_page_before.get("allocatedRecordCount", 0)), "multi_page_capacity_before")
	_require(int(multi_page_after.get("freeRecordCapacity", -1)) >= int(multi_page_after.get("allocatedRecordCount", 0)), "multi_page_capacity_after")
	_require(int(multi_page_after.get("freeRecordCount", -1)) == int(multi_page_after.get("allocatedRecordCount", -2)), "multi_page_all_slots_recycled")
	_require(int(multi_page_after.get("activeRecordCount", -1)) == 0, "multi_page_active_zero")
	_require(int(multi_page_after.get("pendingGcReleaseCount", -1)) == 0, "multi_page_pending_zero")
	_require(int(multi_page_after.get("outstandingBackingStoreCount", -1)) == 0, "multi_page_outstanding_zero")
	_require(int(multi_page_after.get("pageCount", -1)) == int(multi_page_before.get("pageCount", -2)), "multi_page_no_growth_on_recycle")
	var restored_live_arena: Dictionary = runtime.get_runtime_health().get("nativeVariantArena", {})
	for fresh_field in [
		"activeRecordCount",
		"pendingGcReleaseCount",
		"awaitingGcReleaseCount",
		"reservedRecordCount",
		"outstandingBackingStoreCount",
		"recordAllocationCount",
		"recordReuseCount",
		"explicitDisposeCount",
		"gcReleaseRequestCount",
		"recordReleaseCount",
		"gcDirectRecycleCount",
		"gcEnqueueCount",
		"gcDrainCount",
		"drainedRecordCount",
		"rejectedGcEnqueueCount",
		"explicitRecycledRecordCount",
	]:
		_require(int(restored_live_arena.get(fresh_field, -1)) == 0, "fresh_" + fresh_field)

	runtime.dispose_runtime()
	var disposed_health: Dictionary = runtime.get_runtime_health()
	var disposed_arena: Dictionary = disposed_health.get("nativeVariantArena", {})
	var disposed_teardown: Dictionary = disposed_health.get("lastBackendSessionTeardown", {})
	print("native_variant_rebind_disposed_health:" + JSON.stringify(disposed_health))
	_require(bool(disposed_teardown.get("ok", false)), "initialDisposeTeardownOk")
	_require(not disposed_teardown.has("errorCode"), "initialDisposeErrorEmpty")
	_require(bool(disposed_arena.get("disposed", false)), "runtime_teardown_disposed_arena")
	_require(int(disposed_arena.get("activeRecordCount", -1)) == 0, "teardown_active_zero")
	_require(int(disposed_arena.get("pendingGcReleaseCount", -1)) == 0, "teardown_pending_zero")
	var registry_unbind_dispose_passed := bool(disposed_arena.get("disposed", false))
	_require(registry_unbind_dispose_passed, "registryUnbindDisposePassed")
	var initialize_result: Variant = runtime.call("initialize_runtime", {
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"bundleName": "native-variant-arena-rebind-validation",
	})
	var rebound_health: Dictionary = runtime.get_runtime_health()
	var rebound_backend: Dictionary = rebound_health.get("quickjs", {})
	var rebound_arena: Dictionary = rebound_health.get("nativeVariantArena", {})
	var rebound_teardown: Dictionary = rebound_health.get("lastBackendSessionTeardown", {})
	print("native_variant_rebind_initialize_result:" + JSON.stringify(initialize_result))
	print("native_variant_rebind_health:" + JSON.stringify(rebound_health))
	print("native_variant_rebind_backend:" + JSON.stringify(rebound_backend))
	_require(initialize_result == null, "rebindInitializeReturnsVoid")
	_require(rebound_health.has("backendSelectionError"), "rebindErrorReported")
	_require(String(rebound_health.get("backendSelectionError", "missing")).is_empty(), "rebindErrorEmpty")
	_require(bool(rebound_teardown.get("ok", false)), "rebindIdempotentTeardownOk")
	_require(not rebound_teardown.has("errorCode"), "rebindIdempotentTeardownErrorEmpty")
	_require(int(rebound_teardown.get("nativeVariantSafepointError", -1)) == 0, "rebindSafepointOk")
	_require(int(rebound_teardown.get("nativeVariantTeardownError", -1)) == 0, "rebindTeardownOk")
	_require(bool(rebound_backend.get("initialized", false)), "rebindV8BackendInitialized")
	_require(not bool(rebound_arena.get("disposed", true)), "rebindArenaStarted")
	_require(int(rebound_arena.get("runtimeId", 0)) != int(disposed_arena.get("runtimeId", 0)), "rebindArenaRuntimeAdvanced")
	var registry_rebind_passed := bool(rebound_health.get("initialized", false)) and String(rebound_backend.get("engine", "")) == "v8"
	_require(registry_rebind_passed, "registryRebindPassed")
	runtime.run_runtime_gc()
	runtime.dispose_runtime()
	root.remove_child(runtime)
	runtime.free()

	if _failed:
		quit(1)
		return
	print("native_variant_arena_validation_passed:v8")
	quit(0)


func _require(condition: bool, label: String) -> void:
	if condition:
		return
	push_error(label)
	_failed = true
