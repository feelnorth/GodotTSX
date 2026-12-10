extends SceneTree


const RESULT_PREFIX := "FULL_PROPERTY_FAMILY_RESULT:"


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var runtime := GodotTSXRuntime.new()
	runtime.name = "FullPropertyFamilyRuntime"
	root.add_child(runtime)
	runtime.initialize_runtime({
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "full-property-family-direct-binding",
		"typedHostMode": "public-gdextension",
	})
	var runtime_health: Dictionary = runtime.get_runtime_health()
	var health: Dictionary = runtime_health.get("quickjs", {})
	if not bool(health.get("initialized", false)) or String(health.get("engine", "")) != "v8":
		_fail("full_property_family_v8_initialize_failed", runtime.get_runtime_health())
		return
	var host_before: Dictionary = runtime_health.get("engineTypedHost", {})
	if (
		String(host_before.get("mode", "")) != "public-gdextension"
		or not bool(runtime_health.get("initialized", false))
		or not String(runtime_health.get("backendSelectionError", "")).is_empty()
		or not bool(host_before.get("required", false))
		or not bool(host_before.get("probeEnabled", false))
		or (int(host_before.get("capabilities", 0)) & 511) != 511
		or not bool(host_before.get("hostAvailable", false))
		or not bool(host_before.get("abiValid", false))
		or not bool(host_before.get("satisfied", false))
	):
		_fail("full_property_family_engine_host_unavailable", runtime.get_runtime_health())
		return

	var before: Dictionary = runtime.get_methodbind_ptrcall_report()
	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": "res://bundle/godottsx.bundle.json",
		"runtimePlatform": "windows",
		"requestedEngine": "v8",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "full-property-family-direct-binding",
	})
	if load_result.get("ok", false) != true:
		_fail("full_property_family_bundle_load_failed", {
			"result": load_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	var host := Node.new()
	host.name = "FullPropertyFamilyHost"
	root.add_child(host)
	var host_registration: Dictionary = runtime.register_external_object(
		"full_property_family_host",
		host,
		"Node"
	)
	var host_ref: Dictionary = host_registration.get("value", {})
	if int(host_ref.get("typedObjectHandle", 0)) <= 0:
		_fail("full_property_family_host_registration_failed", host_registration)
		return
	var instance_payload := {
		"handle": "full_property_family_validation",
		"className": "FullPropertyFamilyValidation",
		"sourcePath": "res://bundle/entry.js",
		"nodePath": String(host.get_path()),
		"object": host_ref,
	}
	var register_result: Dictionary = runtime.register_ts_instance(instance_payload)
	if register_result.get("ok", false) != true:
		_fail("full_property_family_instance_registration_failed", register_result)
		return
	var dispatch_result: Dictionary = runtime.call_ts_instance(
		"godot.behaviour.start",
		instance_payload
	)
	if dispatch_result.get("ok", false) != true:
		_fail("full_property_family_instance_dispatch_failed", {
			"dispatch": dispatch_result,
			"console": runtime.get_recent_console_entries(),
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	await process_frame
	await process_frame

	var result: Dictionary = {}
	for raw_entry in runtime.get_recent_console_entries():
		if raw_entry is not Dictionary:
			continue
		var message := String(raw_entry.get("message", ""))
		if message.begins_with(RESULT_PREFIX):
			var parsed = JSON.parse_string(message.trim_prefix(RESULT_PREFIX))
			if parsed is Dictionary:
				result = parsed
	if result.is_empty() or result.get("ok", false) != true:
		_fail("full_property_family_result_invalid", {
			"result": result,
			"console": runtime.get_recent_console_entries(),
			"diagnostics": runtime.get_recent_diagnostics(),
			"snapshot": runtime.get_runtime_snapshot(),
		})
		return

	var after: Dictionary = runtime.get_methodbind_ptrcall_report()
	var dispatch_delta := int(after.get("generatedPropertyDispatchCount", 0)) - int(before.get("generatedPropertyDispatchCount", 0))
	var ptrcall_delta := int(after.get("propertyPtrcallDispatchCount", 0)) - int(before.get("propertyPtrcallDispatchCount", 0))
	var host_after: Dictionary = runtime.get_runtime_health().get("engineTypedHost", {})
	var host_resolve_delta := int(host_after.get("resolveSuccessCount", 0)) - int(host_before.get("resolveSuccessCount", 0))
	var host_call_delta := int(host_after.get("callSuccessCount", 0)) - int(host_before.get("callSuccessCount", 0))
	var host_resolve_reject_delta := int(host_after.get("resolveRejectCount", 0)) - int(host_before.get("resolveRejectCount", 0))
	var host_call_reject_delta := int(host_after.get("callRejectCount", 0)) - int(host_before.get("callRejectCount", 0))
	if (
		dispatch_delta != 13
		or ptrcall_delta != 0
		or host_resolve_delta < 12
		or host_call_delta < 12
		or host_resolve_reject_delta != 0
		or host_call_reject_delta != 0
	):
		_fail("full_property_family_dispatch_count_mismatch", {
			"dispatchDelta": dispatch_delta,
			"ptrcallDelta": ptrcall_delta,
			"hostResolveDelta": host_resolve_delta,
			"hostCallDelta": host_call_delta,
			"hostResolveRejectDelta": host_resolve_reject_delta,
			"hostCallRejectDelta": host_call_reject_delta,
			"before": before,
			"after": after,
			"hostBefore": host_before,
			"hostAfter": host_after,
		})
		return

	print("full_property_family_direct_binding_validation_passed dispatchCount=%d ptrcallCount=%d hostResolveCount=%d hostCallCount=%d" % [dispatch_delta, ptrcall_delta, host_resolve_delta, host_call_delta])
	runtime.dispose_runtime()
	quit(0)
