extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/runtime_probe/runtime_probe.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		printerr("embedded_runtime_missing")
		quit(1)
		return
	if not runtime.has_method("get_runtime_snapshot"):
		printerr("embedded_runtime_snapshot_missing")
		quit(1)
		return
	if not runtime.has_method("dispatch_behaviour_event"):
		printerr("embedded_runtime_dispatch_missing")
		quit(1)
		return

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("embedded_runtime_kind_invalid")
		quit(1)
		return
	if String(backend.get("engine", "")) != "v8":
		printerr("embedded_runtime_engine_invalid:%s" % String(backend.get("engine", "")))
		quit(1)
		return
	if String(backend.get("selectionPolicy", "")) != "no-fallback":
		printerr("embedded_runtime_selection_policy_invalid")
		quit(1)
		return
	var expected_commercial_selectable := bool(backend.get("targetEvidenceClosed", false))
	if bool(backend.get("commercialSelectable", not expected_commercial_selectable)) != expected_commercial_selectable:
		printerr("embedded_runtime_commercial_selectable_invalid")
		quit(1)
		return
	if String(backend.get("artifactKind", "")) != "gdextension-dynamic-library":
		printerr("embedded_runtime_artifact_kind_invalid")
		quit(1)
		return
	var expected_build_gate := "test:windows-v8-development-stage" if String(backend.get("runtimePlatform", "")) == "windows" else ""
	if String(backend.get("buildGate", "")) != expected_build_gate:
		printerr("embedded_runtime_build_gate_invalid:%s" % String(backend.get("buildGate", "")))
		quit(1)
		return
	if bool(backend.get("fallbackAllowed", true)) != false:
		printerr("embedded_runtime_fallback_allowed_invalid")
		quit(1)
		return
	if bool(backend.get("fallbackApplied", true)) != false:
		printerr("embedded_runtime_fallback_applied_invalid")
		quit(1)
		return
	if not bool(snapshot.get("initialized", false)):
		printerr("embedded_runtime_not_initialized:%s" % JSON.stringify(runtime.call("get_recent_diagnostics")))
		quit(1)
		return

	var manager := scene.get_node_or_null("ProbeRuntimeService")
	if not (manager is Node3D):
		printerr("embedded_runtime_ts_slot_node_missing")
		quit(1)
		return
	if manager.get_script() == null:
		printerr("embedded_runtime_ts_slot_script_missing")
		quit(1)
		return

	var manager_record := _find_ts_instance_record(runtime, "ProbeController")
	if manager_record.is_empty():
		printerr("embedded_runtime_ts_handle_missing:%s" % JSON.stringify(runtime.get_runtime_snapshot()))
		quit(1)
		return

	if not _runtime_has_console_message(runtime, "probe-ts-body-spawned"):
		var start_result := _dispatch_start(runtime, manager_record)
		if _dispatch_failed(start_result):
			printerr("embedded_runtime_start_dispatch_failed:%s" % JSON.stringify(start_result))
			quit(1)
			return

	for frame in range(120):
		await process_frame
		if _runtime_has_console_message(runtime, "probe-ts-body-spawned"):
			break
	if not _runtime_has_console_message(runtime, "probe-ts-body-spawned"):
		printerr("embedded_runtime_ts_body_spawn_missing")
		quit(1)
		return

	var touch_down := InputEventScreenTouch.new()
	touch_down.index = 0
	touch_down.position = Vector2(240, 360)
	touch_down.pressed = true
	Input.parse_input_event(touch_down)
	await process_frame
	await process_frame

	var touch_up := InputEventScreenTouch.new()
	touch_up.index = 0
	touch_up.position = Vector2(240, 360)
	touch_up.pressed = false
	Input.parse_input_event(touch_up)
	await process_frame
	await process_frame

	for frame in range(60):
		await process_frame
		if _runtime_has_console_message(runtime, "probe-ts-action"):
			break
	if not _runtime_has_console_message(runtime, "probe-ts-action"):
		printerr("embedded_runtime_touch_ts_action_missing:%s" % JSON.stringify(runtime.get_runtime_snapshot()))
		quit(1)
		return

	print("embedded_js_runtime_validation_passed")
	quit(0)


func _dispatch_start(runtime: Object, manager_record: Dictionary) -> Dictionary:
	var result = runtime.dispatch_behaviour_event({
		"type": "godot.behaviour.start",
		"payload": _make_legacy_payload(manager_record),
		"timestamp": Time.get_ticks_msec()
	})
	return result if result is Dictionary else {}


func _dispatch_update(runtime: Object, manager_record: Dictionary) -> Dictionary:
	var payload := _make_legacy_payload(manager_record)
	payload["delta"] = 0.016
	var result = runtime.dispatch_behaviour_event({
		"type": "godot.behaviour.update",
		"payload": payload,
		"timestamp": Time.get_ticks_msec()
	})
	return result if result is Dictionary else {}


func _dispatch_failed(result: Dictionary) -> bool:
	if not bool(result.get("ok", false)):
		return true
	var js_result: Dictionary = result.get("jsResult", {})
	if not bool(js_result.get("ok", false)):
		return true
	var value = js_result.get("value", {})
	return value is Dictionary and not bool(value.get("ok", true))


func _make_legacy_payload(record: Dictionary) -> Dictionary:
	return {
		"className": String(record.get("className", "")),
		"handle": String(record.get("handle", "")),
		"object": record.get("object", {})
	}


func _find_ts_instance_record(runtime: Object, target_class_name: String) -> Dictionary:
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var records: Dictionary = snapshot.get("scriptRecords", {})
	for handle in records.keys():
		var record = records.get(handle, {})
		if record is Dictionary and String(record.get("className", "")) == target_class_name:
			return record
	return {}


func _runtime_has_console_message(runtime: Object, message: String) -> bool:
	if runtime.has_method("get_recent_console_entries"):
		var direct_entries: Array = runtime.call("get_recent_console_entries")
		if _entries_contain_message(direct_entries, message):
			return true
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	return _entries_contain_message(snapshot.get("recentConsoleEntries", []), message)


func _entries_contain_message(entries: Array, message: String) -> bool:
	for entry in entries:
		if entry is Dictionary:
			if String(entry.get("message", "")).contains(message):
				return true
			var args: Array = entry.get("args", [])
			for arg in args:
				if String(arg).contains(message):
					return true
			var values: Array = entry.get("values", [])
			for val in values:
				if String(val).contains(message):
					return true
		elif String(entry).contains(message):
			return true
	return false
