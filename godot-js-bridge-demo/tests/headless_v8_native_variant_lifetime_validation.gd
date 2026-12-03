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
	_initialize_v8(runtime, "v8-native-variant-lifetime-validation")
	_require_v8(runtime, "v8_runtime_initialized")

	var report: Dictionary = runtime.run_v8_native_variant_lifetime_self_test()
	print(JSON.stringify(report))
	_require(bool(report.get("ok", false)), "v8_native_variant_lifetime_self_test")
	for evidence in [
		"correctTypeUnwrap",
		"anyTypeUnwrap",
		"repeatDisposeRejected",
		"explicitDisposeRecyclesImmediately",
		"disposedWrapperTombstoneStable",
		"liveRecordPreservedDuringGc",
		"wrongObjectRejected",
		"wrongTypeRejected",
		"foreignRuntimeRejected",
		"lifetimeStateHidden",
		"lifetimeInstallFailureSingleRelease",
		"pendingExceptionPreserved",
		"factoryDeactivateReinstallIdentityStable",
		"inactiveFactoryRejected",
		"reactivatedFactoryUsable",
		"oldInitializerBrandRemainsUsable",
		"uninstallPreservesState",
		"typedRegistrationFailureReturnsFalse",
		"typedRegistrationFailurePreservesStaleGlobal",
		"typedRegistrationFailureArenaZeroResidual",
		"typedRegistrationFailureDeactivatesFactory",
		"stressZeroLeak",
		"activeGcZeroLeak",
		"activeGcDeleterExactlyOnce",
		"activePackedGcDirectRecycle",
		"teardownWrappersCreated",
	]:
		_require(bool(report.get(evidence, false)), evidence)
	_require(int(report.get("stressWrapperCount", 0)) >= 100000, "stressWrapperCount")
	_require(int(report.get("activeGcWrapperCount", 0)) >= 10000, "activeGcWrapperCount")
	_require(int(report.get("activePackedGcWrapperCount", 0)) >= 10000, "activePackedGcWrapperCount")
	_require_zero_leak(report.get("stressArena", {}), "stress")
	_require_zero_leak(report.get("activeGcArena", {}), "active_gc")
	_require_zero_leak(report.get("activePackedGcArena", {}), "active_packed_gc")

	var initial_before_teardown: Dictionary = report.get("beforeTeardown", {})
	_require(int(initial_before_teardown.get("activeRecordCount", -1)) == 4, "switch_live_wrappers")
	var initial_runtime_id := int(initial_before_teardown.get("runtimeId", 0))

	_initialize_quickjs(runtime, "v8-to-quickjs-validation")
	var quickjs_health: Dictionary = runtime.get_runtime_health()
	var quickjs_backend: Dictionary = quickjs_health.get("quickjs", {})
	var v8_to_quickjs_switch := bool(quickjs_health.get("initialized", false)) and \
		bool(quickjs_backend.get("initialized", false)) and \
		quickjs_backend.has("quickjsVmDebugHook")
	_require(v8_to_quickjs_switch, "v8_to_quickjs_switch")
	_require_teardown_delta(
		quickjs_health.get("lastBackendSessionTeardown", {}),
		initial_before_teardown,
		4,
		"v8_to_quickjs"
	)
	var quickjs_arena: Dictionary = quickjs_health.get("nativeVariantArena", {})
	_require(int(quickjs_arena.get("runtimeId", 0)) != initial_runtime_id, "v8_to_quickjs_runtime_id")
	_require_zero_leak(quickjs_arena, "v8_to_quickjs_new_session")

	_initialize_v8(runtime, "quickjs-to-v8-validation")
	var quickjs_to_v8_health: Dictionary = runtime.get_runtime_health()
	var quickjs_to_v8_switch := _is_v8_health(quickjs_to_v8_health)
	_require(quickjs_to_v8_switch, "quickjs_to_v8_switch")
	_require_zero_leak(quickjs_to_v8_health.get("nativeVariantArena", {}), "quickjs_to_v8_new_session")

	var host_fixture: Dictionary = runtime.prepare_v8_native_variant_teardown_fixture(4)
	_require(bool(host_fixture.get("ok", false)), "host_switch_fixture")
	var host_before: Dictionary = host_fixture.get("beforeTeardown", {})
	runtime.initialize_runtime({
		"requestedEngine": "minigame-host-jsvm",
		"runtimePlatform": "windows",
		"dispatcherBackend": "web-wasm-typed-abi",
		"bundleName": "v8-to-host-validation",
	})
	var host_health: Dictionary = runtime.get_runtime_health()
	var v8_to_host_switch := bool(host_health.get("initialized", false)) and \
		String(host_health.get("dispatcherBackend", "")) == "web-wasm-typed-abi"
	_require(v8_to_host_switch, "v8_to_host_switch")
	_require_teardown_delta(
		host_health.get("lastBackendSessionTeardown", {}),
		host_before,
		4,
		"v8_to_host"
	)

	_initialize_v8(runtime, "host-to-v8-validation")
	var host_to_v8_switch := _is_v8_health(runtime.get_runtime_health())
	_require(host_to_v8_switch, "host_to_v8_switch")

	var failed_fixture: Dictionary = runtime.prepare_v8_native_variant_teardown_fixture(4)
	_require(bool(failed_fixture.get("ok", false)), "failed_backend_fixture")
	var failed_before: Dictionary = failed_fixture.get("beforeTeardown", {})
	runtime.initialize_runtime({
		"requestedEngine": "nodejs",
		"runtimePlatform": "editor",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "failed-backend-validation",
	})
	var failed_health: Dictionary = runtime.get_runtime_health()
	_require(!bool(failed_health.get("initialized", true)), "node_backend_failed")
	_require_teardown_delta(
		failed_health.get("lastBackendSessionTeardown", {}),
		failed_before,
		4,
		"v8_to_failed_backend"
	)
	_initialize_v8(runtime, "failed-backend-to-v8-validation")
	var failed_backend_to_v8_switch := _is_v8_health(runtime.get_runtime_health())
	_require(failed_backend_to_v8_switch, "failed_backend_to_v8_switch")

	var repeat_fixture: Dictionary = runtime.prepare_v8_native_variant_teardown_fixture(4)
	_require(bool(repeat_fixture.get("ok", false)), "repeat_dispose_fixture")
	var repeat_before: Dictionary = repeat_fixture.get("beforeTeardown", {})
	runtime.dispose_runtime()
	var repeat_disposed_health: Dictionary = runtime.get_runtime_health()
	_require_teardown_delta(
		repeat_disposed_health.get("lastBackendSessionTeardown", {}),
		repeat_before,
		4,
		"repeat_dispose"
	)
	runtime.dispose_runtime()
	_initialize_v8(runtime, "repeat-dispose-reinitialize-validation")
	var repeat_dispose_reinitialize := _is_v8_health(runtime.get_runtime_health())
	_require(repeat_dispose_reinitialize, "repeat_dispose_reinitialize")

	var final_fixture: Dictionary = runtime.prepare_v8_native_variant_teardown_fixture(4)
	_require(bool(final_fixture.get("ok", false)), "final_teardown_fixture")
	var before_teardown: Dictionary = final_fixture.get("beforeTeardown", {})
	runtime.dispose_runtime()
	var disposed_health: Dictionary = runtime.get_runtime_health()
	var disposed_arena: Dictionary = disposed_health.get("nativeVariantArena", {})
	_require(bool(disposed_arena.get("disposed", false)), "teardown_arena_disposed")
	_require_zero_leak(disposed_arena, "teardown")
	_require(
		int(disposed_arena.get("gcReleaseRequestCount", -1)) ==
			int(before_teardown.get("gcReleaseRequestCount", -2)) + 4,
		"teardown_request_plus_4"
	)
	_require(
		int(disposed_arena.get("gcEnqueueCount", -1)) ==
			int(before_teardown.get("gcEnqueueCount", -2)) + 4,
		"teardown_enqueue_plus_4"
	)
	_require(
		int(disposed_arena.get("drainedRecordCount", -1)) ==
			int(before_teardown.get("drainedRecordCount", -2)) + 4,
		"teardown_drained_plus_4"
	)
	_require_teardown_delta(
		disposed_health.get("lastBackendSessionTeardown", {}),
		before_teardown,
		4,
		"final_teardown"
	)

	_initialize_v8(runtime, "isolate-teardown-rebind-validation")
	var isolate_teardown_rebind := _is_v8_health(runtime.get_runtime_health())
	_require(isolate_teardown_rebind, "isolate_teardown_rebind")
	_require_fresh_arena(runtime.get_runtime_health().get("nativeVariantArena", {}))
	runtime.dispose_runtime()
	root.remove_child(runtime)
	runtime.free()

	if _failed:
		quit(1)
		return
	print("v8_native_variant_lifetime_validation_passed:v8:100000:active-gc-10000")
	quit(0)


func _initialize_v8(runtime: JsBradgeRuntime, bundle_name: String) -> void:
	runtime.initialize_runtime({
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": bundle_name,
	})


func _initialize_quickjs(runtime: JsBradgeRuntime, bundle_name: String) -> void:
	runtime.initialize_runtime({
		"requestedEngine": "quickjs-ng",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": bundle_name,
	})


func _is_v8_health(health: Dictionary) -> bool:
	var backend: Dictionary = health.get("quickjs", {})
	return bool(health.get("initialized", false)) and String(backend.get("engine", "")) == "v8"


func _require_v8(runtime: JsBradgeRuntime, label: String) -> void:
	_require(_is_v8_health(runtime.get_runtime_health()), label)


func _require_zero_leak(arena: Dictionary, prefix: String) -> void:
	_require(int(arena.get("activeRecordCount", -1)) == 0, prefix + "_active_zero")
	_require(int(arena.get("pendingGcReleaseCount", -1)) == 0, prefix + "_pending_zero")
	_require(int(arena.get("awaitingGcReleaseCount", -1)) == 0, prefix + "_awaiting_zero")
	_require(int(arena.get("reservedRecordCount", -1)) == 0, prefix + "_reserved_zero")
	_require(int(arena.get("outstandingBackingStoreCount", -1)) == 0, prefix + "_outstanding_backing_store_zero")


func _require_teardown_delta(
		teardown: Dictionary,
		expected_before: Dictionary,
		expected_delta: int,
		prefix: String) -> void:
	_require(bool(teardown.get("allBackendsDisposed", false)), prefix + "_all_backends_disposed")
	var recorded_before: Dictionary = teardown.get("nativeVariantBefore", {})
	var after: Dictionary = teardown.get("nativeVariantAfter", {})
	_require(
		int(recorded_before.get("runtimeId", 0)) == int(expected_before.get("runtimeId", -1)),
		prefix + "_before_runtime_id"
	)
	_require(
		int(after.get("gcReleaseRequestCount", -1)) ==
			int(expected_before.get("gcReleaseRequestCount", -2)) + expected_delta,
		prefix + "_request_delta"
	)
	_require(
		int(after.get("gcEnqueueCount", -1)) ==
			int(expected_before.get("gcEnqueueCount", -2)) + expected_delta,
		prefix + "_enqueue_delta"
	)
	_require(
		int(after.get("drainedRecordCount", -1)) ==
			int(expected_before.get("drainedRecordCount", -2)) + expected_delta,
		prefix + "_drained_delta"
	)
	_require_zero_leak(after, prefix + "_teardown")


func _require_fresh_arena(arena: Dictionary) -> void:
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
		_require(int(arena.get(fresh_field, -1)) == 0, "fresh_" + fresh_field)


func _require(condition: bool, label: String) -> void:
	if condition:
		return
	push_error(label)
	_failed = true
