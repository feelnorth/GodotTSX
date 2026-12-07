extends SceneTree


const EXPECTED_INSTANCE_COUNT := 3


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	var script_resource: Script = load("res://scripts/ts/EditorCommercialRuntimeDemo.ts")
	var extra_nodes: Array[Node3D] = []
	for index in range(2):
		var node := Node3D.new()
		node.name = "ReloadTransactionNode%d" % index
		node.set_script(script_resource)
		scene.add_child(node)
		extra_nodes.push_back(node)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if not _require(runtime != null, "reload_transaction_runtime_missing"):
		return
	if not _require(
		runtime.has_method("run_reload_transaction_failure_probe"),
		"reload_transaction_probe_missing"
	):
		return

	var handles := _editor_demo_handles(runtime)
	if not _require(
		handles.size() == EXPECTED_INSTANCE_COUNT,
		"reload_transaction_initial_instance_count",
		{"handles": handles}
	):
		return
	if not _dispatch_all(runtime, handles, "initial"):
		return

	var reentry_object_id := int(extra_nodes[0].get_instance_id())
	var reentry_handle := _handle_for_object_id(runtime, reentry_object_id)
	if not _require(not reentry_handle.is_empty(), "reload_transaction_reentry_handle_missing"):
		return
	var before_reentry: Dictionary = runtime.call("get_runtime_snapshot")
	var before_reentry_store_total := _payload_store_total(before_reentry)
	scene.remove_child(extra_nodes[0])
	await process_frame
	var detached_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if not _require(
		int(detached_snapshot.get("instanceCount", -1)) == EXPECTED_INSTANCE_COUNT - 1 and
		_editor_demo_handles(runtime) == handles and
		_payload_store_total(detached_snapshot) == before_reentry_store_total,
		"reload_transaction_exit_tree_released_runtime_record",
		detached_snapshot
	):
		return
	var detached_dispatch := _dispatch_update(runtime, reentry_handle)
	if not _require(
		detached_dispatch.get("ok", false) == true,
		"reload_transaction_exit_tree_js_identity_lost",
		detached_dispatch
	):
		return
	scene.add_child(extra_nodes[0])
	await process_frame
	await process_frame
	var reentered_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if not _require(
		int(reentered_snapshot.get("instanceCount", -1)) == EXPECTED_INSTANCE_COUNT and
		_editor_demo_handles(runtime) == handles and
		_payload_store_total(reentered_snapshot) == before_reentry_store_total,
		"reload_transaction_reentry_state_not_restored",
		reentered_snapshot
	):
		return
	if not _dispatch_all(runtime, handles, "reentered"):
		return

	var normal_result: Dictionary = runtime.call("reload_bundle")
	if not _require(
		normal_result.get("ok", false) == true and
		String(normal_result.get("reloadState", "")) == "ready" and
		int(normal_result.get("restoredInstanceCount", -1)) == EXPECTED_INSTANCE_COUNT,
		"reload_transaction_normal_reload_failed",
		normal_result
	):
		return
	if not _assert_same_handles(runtime, handles, "normal"):
		return
	if not _dispatch_all(runtime, handles, "normal"):
		return

	var manifest_path := "res://../sample-game/editor-commercial-flow/godottsx.bundle.json"
	var manifest_source := FileAccess.get_file_as_string(manifest_path)
	if not _require(not manifest_source.is_empty(), "reload_transaction_manifest_source_missing"):
		return
	_write_text(manifest_path, "{ invalid reload manifest")
	var manifest_failure: Dictionary = runtime.call("reload_bundle")
	_write_text(manifest_path, manifest_source)
	if not _require(
		manifest_failure.get("ok", true) == false and
		String(manifest_failure.get("errorCode", "")) == "bundle_manifest_invalid" and
		manifest_failure.get("preflightRejected", false) == true and
		manifest_failure.get("runtimeReady", false) == true and
		manifest_failure.get("rolledBack", true) == false and
		String(manifest_failure.get("reloadState", "")) == "ready",
		"reload_transaction_manifest_preflight_not_atomic",
		manifest_failure
	):
		return
	if not _dispatch_all(runtime, handles, "manifest-preflight"):
		return

	var entry_path := "res://../sample-game/editor-commercial-flow/entry.js"
	var entry_source := FileAccess.get_file_as_string(entry_path)
	if not _require(not entry_source.is_empty(), "reload_transaction_entry_source_missing"):
		return
	_write_text(entry_path, entry_source + "\n(function () {")
	var syntax_failure: Dictionary = runtime.call("reload_bundle")
	_write_text(entry_path, entry_source)
	if not _require(
		syntax_failure.get("ok", true) == false and
		String(syntax_failure.get("errorCode", "")) == "bundle_entry_execution_failed" and
		syntax_failure.get("rolledBack", false) == true and
		syntax_failure.get("runtimeReady", false) == true and
		String(syntax_failure.get("reloadState", "")) == "ready" and
		int(syntax_failure.get("rollbackRestoredInstanceCount", -1)) == EXPECTED_INSTANCE_COUNT,
		"reload_transaction_cached_source_rollback_failed",
		syntax_failure
	):
		return
	if not _dispatch_all(runtime, handles, "cached-source-rollback"):
		return

	var rollback_cases := [
		{"stage": "candidate-bundle-load", "ordinal": 0},
		{"stage": "candidate-object-rebind", "ordinal": 0},
		{"stage": "candidate-object-rebind", "ordinal": 1},
		{"stage": "candidate-object-rebind", "ordinal": 2},
		{"stage": "candidate-instance-restore", "ordinal": 0},
		{"stage": "candidate-instance-restore", "ordinal": 1},
		{"stage": "candidate-instance-restore", "ordinal": 2}
	]
	var expected_rollback_count := 1
	var committed_reload_count := int(normal_result.get("reloadCount", 0))
	for case in rollback_cases:
		var result: Dictionary = runtime.call(
			"run_reload_transaction_failure_probe",
			String(case.stage),
			int(case.ordinal),
			false
		)
		expected_rollback_count += 1
		if not _require(
			result.get("ok", true) == false and
			result.get("rolledBack", false) == true and
			result.get("runtimeReady", false) == true and
			String(result.get("reloadState", "")) == "ready" and
			int(result.get("rollbackRestoredInstanceCount", -1)) == EXPECTED_INSTANCE_COUNT and
			int(result.get("reloadCount", -1)) == committed_reload_count and
			int(result.get("reloadRollbackCount", -1)) == expected_rollback_count,
			"reload_transaction_rollback_contract_failed",
			{"case": case, "result": result}
		):
			return
		if not _assert_same_handles(runtime, handles, "rollback-%s-%d" % [case.stage, case.ordinal]):
			return
		if not _dispatch_all(runtime, handles, "rollback-%s-%d" % [case.stage, case.ordinal]):
			return

	var double_failure: Dictionary = runtime.call(
		"run_reload_transaction_failure_probe",
		"candidate-instance-restore",
		1,
		true
	)
	if not _require(
		double_failure.get("ok", true) == false and
		double_failure.get("rolledBack", true) == false and
		double_failure.get("runtimeReady", true) == false and
		String(double_failure.get("reloadState", "")) == "recovery-required",
		"reload_transaction_double_failure_not_closed",
		double_failure
	):
		return
	var recovery_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if not _require(
		recovery_snapshot.get("initialized", true) == false and
		String(recovery_snapshot.get("reloadState", "")) == "recovery-required" and
		recovery_snapshot.get("reloadInProgress", true) == false,
		"reload_transaction_recovery_snapshot_invalid",
		recovery_snapshot
	):
		return
	var rejected_dispatch := _dispatch_update(runtime, String(handles[0]))
	if not _require(
		rejected_dispatch.get("ok", true) == false,
		"reload_transaction_recovery_dispatch_not_rejected",
		rejected_dispatch
	):
		return

	var recovery_result: Dictionary = runtime.call("reload_bundle")
	committed_reload_count += 1
	if not _require(
		recovery_result.get("ok", false) == true and
		String(recovery_result.get("reloadState", "")) == "ready" and
		recovery_result.get("runtimeReady", false) == true and
		int(recovery_result.get("reloadCount", -1)) == committed_reload_count and
		int(recovery_result.get("restoredInstanceCount", -1)) == EXPECTED_INSTANCE_COUNT,
		"reload_transaction_recovery_failed",
		recovery_result
	):
		return
	if not _assert_same_handles(runtime, handles, "recovered"):
		return
	if not _dispatch_all(runtime, handles, "recovered"):
		return

	for iteration in range(3):
		var repeated: Dictionary = runtime.call("reload_bundle")
		committed_reload_count += 1
		if not _require(
			repeated.get("ok", false) == true and
			String(repeated.get("reloadState", "")) == "ready" and
			int(repeated.get("reloadCount", -1)) == committed_reload_count and
			int(repeated.get("restoredInstanceCount", -1)) == EXPECTED_INSTANCE_COUNT,
			"reload_transaction_repeated_reload_failed",
			{"iteration": iteration, "result": repeated}
		):
			return
	if not _dispatch_all(runtime, handles, "repeated"):
		return

	var disposed_object_id := int(extra_nodes[1].get_instance_id())
	var disposed_handle := _handle_for_object_id(runtime, disposed_object_id)
	if not _require(not disposed_handle.is_empty(), "reload_transaction_disposed_handle_missing"):
		return
	var before_dispose_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var before_dispose_store_total := _payload_store_total(before_dispose_snapshot)
	extra_nodes[1].queue_free()
	await process_frame
	await process_frame
	var after_dispose_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var records_after_dispose: Dictionary = after_dispose_snapshot.get("scriptRecords", {})
	if not _require(
		not records_after_dispose.has(disposed_handle) and
		records_after_dispose.size() == EXPECTED_INSTANCE_COUNT - 1 and
		int(after_dispose_snapshot.get("instanceCount", -1)) == EXPECTED_INSTANCE_COUNT - 1 and
		_payload_store_total(after_dispose_snapshot) == before_dispose_store_total - 1,
		"reload_transaction_final_dispose_cleanup_incomplete",
		{
			"disposedHandle": disposed_handle,
			"beforeStoreTotal": before_dispose_store_total,
			"snapshot": after_dispose_snapshot
		}
	):
		return
	var disposed_dispatch := _dispatch_update(runtime, disposed_handle)
	if not _require(
		disposed_dispatch.get("ok", true) == false,
		"reload_transaction_final_dispose_js_instance_retained",
		disposed_dispatch
	):
		return
	var remaining_handles: Array[String] = []
	for handle in handles:
		if String(handle) != disposed_handle:
			remaining_handles.push_back(String(handle))
	if not _dispatch_all(runtime, remaining_handles, "final-dispose"):
		return

	var before_preflight: Dictionary = runtime.call("get_runtime_health")
	var disposed_result: Dictionary = runtime.call(
		"run_reload_transaction_failure_probe",
		"preflight-object-disposed",
		0,
		false
	)
	var after_preflight: Dictionary = runtime.call("get_runtime_health")
	var probe_released_handle := String(disposed_result.get("probeReleasedHandle", ""))
	if not _require(
		disposed_result.get("ok", true) == false and
		String(disposed_result.get("errorCode", "")) == "runtime_reload_object_disposed" and
		not probe_released_handle.is_empty() and
		disposed_result.get("preflightRejected", false) == true and
		disposed_result.get("runtimeReady", false) == true and
		String(disposed_result.get("reloadState", "")) == "ready" and
		int(after_preflight.get("reloadCount", -1)) == int(before_preflight.get("reloadCount", -2)),
		"reload_transaction_disposed_preflight_not_atomic",
		disposed_result
	):
		return
	var unaffected_handles: Array[String] = []
	for handle in remaining_handles:
		if String(handle) != probe_released_handle:
			unaffected_handles.push_back(String(handle))
	if not _require(
		unaffected_handles.size() == 1,
		"reload_transaction_preflight_unaffected_handle_missing",
		{
			"remainingHandles": remaining_handles,
			"probeReleasedHandle": probe_released_handle
		}
	):
		return
	if not _dispatch_all(runtime, unaffected_handles, "disposed-preflight"):
		return

	var final_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var final_health: Dictionary = runtime.call("get_runtime_health")
	var last_backend_session_teardown: Dictionary = final_health.get(
		"lastBackendSessionTeardown",
		{}
	)
	var summary := {
		"ok": true,
		"initialInstanceCount": EXPECTED_INSTANCE_COUNT,
		"rollbackCaseCount": rollback_cases.size() + 1,
		"manifestPreflightAtomic": true,
		"cachedSourceRollback": true,
		"reloadCount": int(final_snapshot.get("lastReloadResult", {}).get("reloadCount", committed_reload_count)),
		"reloadFailureCount": int(final_snapshot.get("reloadFailureCount", 0)),
		"reloadRollbackCount": int(final_snapshot.get("reloadRollbackCount", 0)),
		"recoveryClosed": true,
		"disposedPreflightAtomic": true,
		"staleRecordRemoved": true,
		"payloadHandleRemoved": true,
		"exitTreeIdentityPreserved": true,
		"dispatcherBackend": String(final_snapshot.get("dispatcherBackend", "")),
		"engine": String(final_snapshot.get("backend", {}).get("engine", "")),
		"lastBackendSessionTeardown": last_backend_session_teardown
	}
	print("windows_v8_reload_transaction_report:%s" % JSON.stringify(summary))
	print("windows_v8_reload_transaction_validation_passed")
	quit(0)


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


func _handle_for_object_id(runtime: Node, object_id: int) -> String:
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var records: Dictionary = snapshot.get("scriptRecords", {})
	for key in records.keys():
		var record: Dictionary = records.get(key, {})
		var object_ref: Dictionary = record.get("object", {})
		if int(object_ref.get("objectId", 0)) == object_id:
			return String(key)
	return ""


func _payload_store_total(snapshot: Dictionary) -> int:
	var dispatcher_stats: Dictionary = snapshot.get("dispatcherStats", {})
	var payload_store: Dictionary = dispatcher_stats.get("payloadStore", {})
	return int(payload_store.get("total", -1))


func _assert_same_handles(runtime: Node, expected: Array[String], stage: String) -> bool:
	var actual := _editor_demo_handles(runtime)
	return _require(actual == expected, "reload_transaction_handle_set_changed", {
		"stage": stage,
		"expected": expected,
		"actual": actual
	})


func _dispatch_all(runtime: Node, handles: Array[String], stage: String) -> bool:
	for handle in handles:
		var result := _dispatch_update(runtime, handle)
		if result.get("ok", false) != true:
			return _require(false, "reload_transaction_dispatch_failed", {
				"stage": stage,
				"handle": handle,
				"result": result
			})
	return true


func _dispatch_update(runtime: Node, handle: String) -> Dictionary:
	return runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.update",
		"payload": {
			"handle": handle,
			"className": "EditorCommercialRuntimeDemo",
			"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
			"delta": 0.016,
			"stressItems": [
				{"id": 1, "value": 0.25},
				{"id": 2, "value": 0.5}
			]
		}
	})


func _require(condition: bool, code: String, details: Variant = null) -> bool:
	if condition:
		return true
	printerr("%s:%s" % [code, JSON.stringify(details)])
	quit(1)
	return false


func _write_text(file_path: String, contents: String) -> void:
	var file := FileAccess.open(file_path, FileAccess.WRITE)
	if file == null:
		printerr("reload_transaction_fixture_write_failed:%s" % file_path)
		quit(1)
		return
	file.store_string(contents)
	file.close()
