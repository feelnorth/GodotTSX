extends SceneTree


const SCENE_PATH := "res://scenes/basketball/basketball_demo.tscn"


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var packed_scene: PackedScene = load(SCENE_PATH)
	if not _require(packed_scene != null, "commonjs_lifecycle_scene_missing"):
		return
	var scene: Node = packed_scene.instantiate()
	root.add_child(scene)
	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	var manager: Node = scene.get_node_or_null("BasketballRuntimeService")
	if not _require(runtime != null and manager != null, "commonjs_lifecycle_nodes_missing"):
		return

	var initial_snapshot := await _wait_for_class_records(runtime, ["JSGameManager", "JSBallBehaviour"], 240)
	var initial_records: Dictionary = initial_snapshot.get("scriptRecords", {})
	var manager_handle := _handle_for_class(initial_records, "JSGameManager")
	var ball_handle := _handle_for_class(initial_records, "JSBallBehaviour")
	if not _require(
		manager_handle != "" and ball_handle != "",
		"commonjs_lifecycle_initial_records_missing",
		initial_snapshot
	):
		return
	var initial_record_count := initial_records.size()
	var initial_active_count := int(initial_snapshot.get("instanceCount", -1))
	var initial_store_total := _payload_store_total(initial_snapshot)
	var initial_handles := _sorted_record_handles(initial_records)
	if not _require(
		initial_record_count >= 2 and
		initial_active_count == initial_record_count and
		initial_store_total >= initial_record_count,
		"commonjs_lifecycle_initial_counts_invalid",
		initial_snapshot
	):
		return

	var health: Dictionary = runtime.call("get_runtime_health")
	var host: Dictionary = health.get("engineTypedHost", {})
	if not _require(
		String(initial_snapshot.get("backend", {}).get("engine", "")) == "v8" and
		String(host.get("mode", "")) == "engine-typed-host-required" and
		bool(host.get("required", false)) and
		bool(host.get("hostAvailable", false)) and
		bool(host.get("abiValid", false)) and
		bool(host.get("satisfied", false)),
		"commonjs_lifecycle_engine_typed_host_missing",
		health
	):
		return
	if not _require(
		_dispatch_update(runtime, manager_handle).get("ok", false) == true,
		"commonjs_lifecycle_initial_dispatch_failed"
	):
		return

	scene.remove_child(manager)
	await process_frame
	await process_frame
	var detached_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if not _require(
		int(detached_snapshot.get("instanceCount", -1)) == initial_active_count - 2 and
		_sorted_record_handles(detached_snapshot.get("scriptRecords", {})) == initial_handles and
		_payload_store_total(detached_snapshot) == initial_store_total and
		_dispatch_update(runtime, manager_handle).get("ok", false) == true,
		"commonjs_lifecycle_exit_tree_lost_identity",
		detached_snapshot
	):
		return
	if not _require(
		_console_contains(runtime, "basketball-ts-manager-exit-tree"),
		"commonjs_lifecycle_exit_tree_hook_missing"
	):
		return

	scene.add_child(manager)
	await process_frame
	await process_frame
	var reentered_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if not _require(
		int(reentered_snapshot.get("instanceCount", -1)) == initial_active_count and
		_sorted_record_handles(reentered_snapshot.get("scriptRecords", {})) == initial_handles and
		_payload_store_total(reentered_snapshot) == initial_store_total and
		_dispatch_update(runtime, manager_handle).get("ok", false) == true,
		"commonjs_lifecycle_reentry_not_restored",
		reentered_snapshot
	):
		return

	var reload_result: Dictionary = runtime.call("reload_bundle")
	if not _require(
		reload_result.get("ok", false) == true and
		String(reload_result.get("reloadState", "")) == "ready" and
		int(reload_result.get("restoredInstanceCount", -1)) == initial_record_count and
		_dispatch_update(runtime, manager_handle).get("ok", false) == true,
		"commonjs_lifecycle_reload_not_restored",
		reload_result
	):
		return
	var reloaded_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if not _require(
		_sorted_record_handles(reloaded_snapshot.get("scriptRecords", {})) == initial_handles and
		_payload_store_total(reloaded_snapshot) == initial_store_total,
		"commonjs_lifecycle_reload_identity_changed",
		reloaded_snapshot
	):
		return

	manager.queue_free()
	await process_frame
	await process_frame
	await process_frame
	var final_snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var final_records: Dictionary = final_snapshot.get("scriptRecords", {})
	var post_destroy_dispatch := _dispatch_update(runtime, manager_handle)
	if not _require(
		not final_records.has(manager_handle) and
		not final_records.has(ball_handle) and
		int(final_snapshot.get("instanceCount", -1)) == initial_active_count - 2 and
		_payload_store_total(final_snapshot) == initial_store_total - 2 and
		String(post_destroy_dispatch.get("jsResult", {}).get("status", "")) == "missing_instance",
		"commonjs_lifecycle_final_unregister_incomplete",
		{
			"snapshot": final_snapshot,
			"postDestroyDispatch": post_destroy_dispatch
		}
	):
		return
	if not _require(
		_console_contains(runtime, "basketball-ts-manager-destroyed"),
		"commonjs_lifecycle_destroy_hook_missing"
	):
		return

	var summary := {
		"ok": true,
		"engine": String(final_snapshot.get("backend", {}).get("engine", "")),
		"typedHostMode": String(host.get("mode", "")),
		"initialRecordCount": initial_record_count,
		"initialActiveCount": initial_active_count,
		"initialPayloadStoreTotal": initial_store_total,
		"detachedIdentityPreserved": true,
		"reentryIdentityPreserved": true,
		"reloadRestoredInstanceCount": int(reload_result.get("restoredInstanceCount", -1)),
		"finalRecordCount": final_records.size(),
		"finalActiveCount": int(final_snapshot.get("instanceCount", -1)),
		"finalPayloadStoreTotal": _payload_store_total(final_snapshot),
		"releasedPayloadStoreCount": initial_store_total - _payload_store_total(final_snapshot),
		"managerDestroyHookObserved": true
	}
	print("windows_v8_commonjs_script_instance_lifecycle_report:%s" % JSON.stringify(summary))
	print("windows_v8_commonjs_script_instance_lifecycle_validation_passed")
	scene.queue_free()
	await process_frame
	quit(0)


func _wait_for_class_records(runtime: Node, class_names: Array[String], frame_limit: int) -> Dictionary:
	var snapshot: Dictionary = {}
	for _frame in range(frame_limit):
		await process_frame
		snapshot = runtime.call("get_runtime_snapshot")
		var records: Dictionary = snapshot.get("scriptRecords", {})
		var all_found := true
		for requested_class_name in class_names:
			if _handle_for_class(records, requested_class_name) == "":
				all_found = false
				break
		if all_found:
			return snapshot
	return snapshot


func _handle_for_class(records: Dictionary, requested_class_name: String) -> String:
	for key in records.keys():
		var record: Dictionary = records.get(key, {})
		if String(record.get("className", "")) == requested_class_name:
			return String(record.get("handle", key))
	return ""


func _sorted_record_handles(records: Dictionary) -> Array[String]:
	var handles: Array[String] = []
	for key in records.keys():
		handles.push_back(String(key))
	handles.sort()
	return handles


func _payload_store_total(snapshot: Dictionary) -> int:
	return int(snapshot.get("dispatcherStats", {}).get("payloadStore", {}).get("total", -1))


func _dispatch_update(runtime: Node, handle: String) -> Dictionary:
	var result = runtime.call("dispatch_behaviour_event", {
		"type": "godot.behaviour.update",
		"payload": {
			"handle": handle,
			"delta": 0.016
		}
	})
	return result if result is Dictionary else {}


func _console_contains(runtime: Node, marker: String) -> bool:
	var entries = runtime.call("get_recent_console_entries")
	if not entries is Array:
		return false
	for entry in entries:
		if entry is Dictionary and String(entry.get("message", "")).contains(marker):
			return true
	return false


func _require(condition: bool, code: String, details: Variant = null) -> bool:
	if condition:
		return true
	printerr("%s:%s" % [code, JSON.stringify(details)])
	quit(1)
	return false
