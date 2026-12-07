extends SceneTree


func _init() -> void:
	var engine := "quickjs-ng"
	var user_args := OS.get_cmdline_user_args()
	if user_args.size() > 0:
		engine = String(user_args[0])

	var runtime_a := _create_runtime(engine, "a")
	if runtime_a == null:
		return
	var runtime_b := _create_runtime(engine, "b")
	if runtime_b == null:
		return
	if engine == "v8":
		var concurrent_lifecycle: Dictionary = runtime_b.get_runtime_health().get("quickjs", {}).get("platformLifecycle", {})
		if int(concurrent_lifecycle.get("activeIsolateCount", -1)) != 2:
			_fail("v8_concurrent_isolate_count", concurrent_lifecycle)
			return

	var fixture_host_a := root.get_node_or_null("WrapperFixtureHost_a")
	var retained_callable: Callable = fixture_host_a.get_meta("retained_callable")
	if not retained_callable.is_valid():
		_fail("retained_callable_invalid_before_runtime_teardown")
		return
	var runtime_a_cell_id := int(runtime_a.get_variant_cell_store_report().get("runtimeId", 0))
	var runtime_b_cell_id := int(runtime_b.get_variant_cell_store_report().get("runtimeId", 0))
	if runtime_a_cell_id <= 0 or runtime_b_cell_id <= 0 or runtime_a_cell_id == runtime_b_cell_id:
		_fail("variant_cell_runtime_identity_invalid")
		return
	runtime_a.dispose_runtime()
	if engine == "v8":
		var single_lifecycle: Dictionary = runtime_b.get_runtime_health().get("quickjs", {}).get("platformLifecycle", {})
		if int(single_lifecycle.get("activeIsolateCount", -1)) != 1:
			_fail("v8_single_isolate_count", single_lifecycle)
			return
	var disposed_cell_report: Dictionary = runtime_a.get_variant_cell_store_report()
	if disposed_cell_report.get("disposed", false) != true \
			or int(disposed_cell_report.get("activeCount", -1)) != 0 \
			or int(disposed_cell_report.get("pendingReleaseCount", -1)) != 0:
		_fail("variant_cell_teardown_incomplete", disposed_cell_report)
		return
	if retained_callable.is_valid():
		_fail("retained_callable_valid_after_runtime_teardown")
		return
	if int(fixture_host_a.get_meta("retained_callable_invocation_count", 0)) != 0:
		_fail("retained_callable_executed_after_runtime_teardown")
		return
	fixture_host_a.set_meta("retained_callable", null)
	retained_callable = Callable()
	runtime_b.run_runtime_gc()
	runtime_b.run_runtime_gc()
	var register_result: Dictionary = runtime_b.register_ts_instance({
		"className": "NativeContainerWrapperProbe",
		"handle": "wrapper_probe_b",
		"object": {}
	})
	if register_result.get("ok", false) != true:
		_fail("runtime_b_probe_register_after_runtime_a_teardown", register_result)
		return
	var dispatch_result: Dictionary = runtime_b.dispatch_behaviour_event({
		"type": "godot.behaviour.start",
		"payload": {
			"className": "NativeContainerWrapperProbe",
			"handle": "wrapper_probe_b",
			"object": {}
		},
		"timestamp": Time.get_ticks_msec()
	})
	if dispatch_result.get("ok", false) != true:
		_fail("runtime_b_probe_dispatch_after_runtime_a_teardown", dispatch_result)
		return

	var fixture_host := root.get_node_or_null("WrapperFixtureHost_b")
	if fixture_host == null or int(fixture_host.get_meta("fixture_pass_count", 0)) != 1 or int(fixture_host.get_meta("post_teardown_probe_count", 0)) != 1:
		_fail("runtime_b_missing_post_teardown_fixture_pass", {
			"passCount": 0 if fixture_host == null else fixture_host.get_meta("fixture_pass_count", 0),
			"probeCount": 0 if fixture_host == null else fixture_host.get_meta("post_teardown_probe_count", 0),
			"snapshot": runtime_b.get_runtime_snapshot()
		})
		return
	if not _validate_scale_probe(runtime_b, fixture_host):
		return
	print("native_container_wrapper_validation_passed:%s" % engine)
	runtime_b.dispose_runtime()
	if engine == "v8":
		var disposed_lifecycle: Dictionary = runtime_b.get_runtime_health().get("quickjs", {}).get("platformLifecycle", {})
		if int(disposed_lifecycle.get("activeIsolateCount", -1)) != 0:
			_fail("v8_disposed_isolate_count", disposed_lifecycle)
			return
	for label in ["a", "b"]:
		var host := root.get_node_or_null("WrapperFixtureHost_%s" % label)
		if host != null:
			host.free()
	quit(0)


func _create_runtime(engine: String, run_label: String) -> GodotTSXRuntime:
	var runtime := GodotTSXRuntime.new()
	runtime.name = "WrapperRuntime_%s" % run_label
	root.add_child(runtime)

	var fixture_host := Node.new()
	fixture_host.name = "WrapperFixtureHost_%s" % run_label
	root.add_child(fixture_host)
	var lease_probe := Node3D.new()
	lease_probe.name = "LeaseProbe"
	fixture_host.add_child(lease_probe)
	var dispose_probe := Node3D.new()
	dispose_probe.name = "DisposeProbe"
	fixture_host.add_child(dispose_probe)
	var dynamic_body_probe := RigidBody3D.new()
	dynamic_body_probe.name = "DynamicRigidBodyProbe"
	fixture_host.add_child(dynamic_body_probe)
	fixture_host.set_meta("array", [1, 2])
	fixture_host.set_meta("progress", [0.0])
	fixture_host.set_meta("output", [])
	fixture_host.set_meta("execute_arguments", PackedStringArray(["/C", "echo", "godottsx_mutation"]))
	fixture_host.set_meta("exit_arguments", PackedStringArray(["/C", "exit", "0"]))
	fixture_host.set_meta("scale_source_container", [11, 12])
	var dictionary := {}
	dictionary[1] = "integer"
	dictionary["1"] = "string"
	dictionary[9007199254740993] = "large"
	dictionary["name"] = "fixture"
	fixture_host.set_meta("dictionary", dictionary)
	var self_array := []
	self_array.push_back(self_array)
	fixture_host.set_meta("self_array", self_array)
	var self_dictionary := {}
	self_dictionary["self"] = self_dictionary
	fixture_host.set_meta("self_dictionary", self_dictionary)

	var object_ref: Dictionary = runtime.register_external_object("wrapper_fixture_%s" % run_label, fixture_host, "Object")
	var typed_value: Dictionary = object_ref.get("value", {})
	var handle := int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))
	if handle <= 0:
		_fail("fixture_handle_missing", object_ref)
		return null
	var tween := fixture_host.create_tween()
	tween.stop()
	var tween_ref: Dictionary = runtime.register_external_object("wrapper_fixture_tween_%s" % run_label, tween, "Tween")
	var tween_typed_value: Dictionary = tween_ref.get("value", {})
	var tween_handle := int(tween_typed_value.get("typedObjectHandle", tween_ref.get("typedObjectHandle", 0)))
	if tween_handle <= 0:
		_fail("fixture_tween_handle_missing", tween_ref)
		return null

	var fixture_dir := "user://native-container-wrapper-%s-%s" % [engine, run_label]
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(fixture_dir))
	var source := FileAccess.get_file_as_string("res://tests/native-container-wrapper-fixture/entry.js")
	var entry_file := FileAccess.open(fixture_dir.path_join("entry.js"), FileAccess.WRITE)
	entry_file.store_string("globalThis.__godottsxNativeBundleManifest = %s;\n%s" % [JSON.stringify({
		"fixtureHandle": handle,
		"fixtureTweenHandle": tween_handle,
		"fixtureRun": run_label
	}), source])
	entry_file.close()
	var manifest_path := fixture_dir.path_join("godottsx.bundle.json")
	var manifest_file := FileAccess.open(manifest_path, FileAccess.WRITE)
	manifest_file.store_string(JSON.stringify({
		"name": "native-container-wrapper-%s" % run_label,
		"entry": "entry.js",
		"fixtureHandle": handle,
		"fixtureTweenHandle": tween_handle,
		"fixtureRun": run_label,
		"runtimeContract": "godottsx-jsenv-v1"
	}))
	manifest_file.close()

	var runtime_platform := "windows" if engine == "v8" else "editor"
	var result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": runtime_platform,
		"requestedEngine": engine,
		"dispatcherBackend": "native-typed-binding"
	})
	if result.get("ok", false) != true:
		_fail("fixture_load_failed", result)
		return null
	var backend: Dictionary = runtime.get_runtime_snapshot().get("backend", {})
	if engine == "v8" and String(backend.get("dependencyStatus", "")) == "missing":
		print("native_container_wrapper_v8_dependency_missing")
		runtime.dispose_runtime()
		quit(0)
		return null
	if int(fixture_host.get_meta("fixture_pass_count", 0)) != 1:
		_fail("fixture_js_did_not_complete", {
			"engine": engine,
			"run": run_label,
			"mutationStage": fixture_host.get_meta("mutation_fixture_stage", "not-started"),
			"snapshot": runtime.get_runtime_snapshot(),
			"health": runtime.get_runtime_health(),
			"stability": runtime.get_runtime_stability_report()
		})
		return null
	var native_self_test: Dictionary = runtime.run_native_binding_self_test()
	if native_self_test.get("ok", false) != true \
			or native_self_test.get("aliasConflictError", "") != "JSB_MUTATION_ALIAS_CONFLICT" \
			or native_self_test.get("aliasConflictZeroCommit", false) != true \
			or native_self_test.get("equalAliasCommit", false) != true \
			or native_self_test.get("missingMutationRejected", false) != true \
			or native_self_test.get("duplicateArgumentMutationRejected", false) != true:
		_fail("native_binding_self_test_failed", native_self_test)
		return null
	var diagnostics: Array = runtime.get_recent_diagnostics()
	if not diagnostics.is_empty():
		_fail("fixture_diagnostics", {"diagnostics": diagnostics})
		return null
	return runtime


func _validate_scale_probe(runtime: GodotTSXRuntime, fixture_host: Node) -> bool:
	runtime.run_runtime_gc()
	runtime.run_runtime_gc()
	var baseline: Dictionary = runtime.get_variant_cell_store_report()
	var register_result: Dictionary = runtime.register_ts_instance({
		"className": "NativeContainerScaleProbe",
		"handle": "native_container_scale_probe",
		"object": {}
	})
	if register_result.get("ok", false) != true:
		_fail("native_container_scale_probe_register_failed", register_result)
		return false

	for scale in [1, 100, 1000, 10000]:
		var work_before: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("variantCellMaterialization", {})
		fixture_host.set_meta("scale_target", scale)
		if not _dispatch_scale_probe(runtime):
			return false
		var live_report: Dictionary = runtime.get_variant_cell_store_report()
		var work_after: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("variantCellMaterialization", {})
		var create_work := int(work_after.get("nativeCellCreateCount", -1)) - int(work_before.get("nativeCellCreateCount", -1))
		var allocation_work := int(work_after.get("wrapperAllocationCount", -1)) - int(work_before.get("wrapperAllocationCount", -1))
		var lookup_work := int(work_after.get("identityLookupCount", -1)) - int(work_before.get("identityLookupCount", -1))
		var comparison_work := int(work_after.get("identityComparisonCount", -1)) - int(work_before.get("identityComparisonCount", -1))
		var total_work := create_work + allocation_work + lookup_work + comparison_work
		if int(work_after.get("resetEpoch", 0)) <= 0 \
				or int(work_before.get("resetEpoch", -1)) != int(work_after.get("resetEpoch", -2)) \
				or create_work != scale \
				or allocation_work != scale \
				or lookup_work < 0 or lookup_work > scale \
				or comparison_work < 0 or comparison_work > scale \
				or total_work > scale * 4 + 8:
			_fail("native_container_materialization_work_not_linear", {
				"scale": scale,
				"before": work_before,
				"after": work_after,
				"totalWork": total_work
			})
			return false
		var expected_active := int(baseline.get("activeCount", 0)) + int(scale)
		var maximum_allocated := int(baseline.get("allocatedSlots", 0)) + int(scale) + 8
		if int(fixture_host.get_meta("scale_handle_count", -1)) != scale \
				or int(live_report.get("activeCount", -1)) != expected_active \
				or int(live_report.get("allocatedSlots", -1)) > maximum_allocated:
			_fail("native_container_scale_not_linear", {
				"scale": scale,
				"handleCount": fixture_host.get_meta("scale_handle_count", -1),
				"baseline": baseline,
				"report": live_report
			})
			return false

		var drained_before := int(live_report.get("releaseQueueDrainedHandleCount", 0))
		fixture_host.set_meta("scale_target", 0)
		if not _dispatch_scale_probe(runtime):
			return false
		runtime.run_runtime_gc()
		runtime.run_runtime_gc()
		var released_report: Dictionary = runtime.get_variant_cell_store_report()
		if int(released_report.get("activeCount", -1)) != int(baseline.get("activeCount", 0)) \
				or int(released_report.get("releaseQueueDrainedHandleCount", 0)) < drained_before + scale \
				or int(released_report.get("safepointFlushCount", 0)) <= int(live_report.get("safepointFlushCount", 0)):
			_fail("native_container_finalizer_queue_invalid", {
				"scale": scale,
				"live": live_report,
				"released": released_report
			})
			return false
	return true


func _dispatch_scale_probe(runtime: GodotTSXRuntime) -> bool:
	var result: Dictionary = runtime.dispatch_behaviour_event({
		"type": "godot.behaviour.start",
		"payload": {
			"className": "NativeContainerScaleProbe",
			"handle": "native_container_scale_probe",
			"object": {}
		},
		"timestamp": Time.get_ticks_msec()
	})
	if result.get("ok", false) != true:
		_fail("native_container_scale_probe_dispatch_failed", result)
		return false
	return true


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)
