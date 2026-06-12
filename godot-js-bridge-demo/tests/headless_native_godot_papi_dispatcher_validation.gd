extends SceneTree


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	runtime.name = "JsBradgeRuntime"
	root.add_child(runtime)
	runtime.initialize_runtime({
		"runtimePlatform": "editor",
		"requestedEngine": "quickjs-ng",
		"dispatcherBackend": "native-cpp"
	})

	var create_result: Dictionary = runtime.dispatch_api_call("papi.class.create", {
		"className": "Label",
		"handle": "native_label"
	})
	_assert_ok(create_result, "create Label")

	var set_result: Dictionary = runtime.dispatch_api_call("papi.object.set", {
		"target": "native_label",
		"property": "text",
		"value": "native dispatcher"
	})
	_assert_ok(set_result, "set Label.text")

	var get_result: Dictionary = runtime.dispatch_api_call("papi.object.get", {
		"target": "native_label",
		"property": "text"
	})
	_assert_ok(get_result, "get Label.text")
	if String(get_result.get("value", "")) != "native dispatcher":
		_fail("expected native dispatcher text")

	var valid_result: Dictionary = runtime.dispatch_api_call("papi.object.is_valid", {
		"target": "native_label"
	})
	_assert_ok(valid_result, "is_valid Label")
	if valid_result.get("value", false) != true:
		_fail("native_label should be valid")

	var release_result: Dictionary = runtime.dispatch_api_call("papi.object.release", {
		"target": "native_label"
	})
	_assert_ok(release_result, "release Label")

	var released_result: Dictionary = runtime.dispatch_api_call("papi.object.is_valid", {
		"target": "native_label"
	})
	_assert_ok(released_result, "is_valid released Label")
	if released_result.get("value", true) != false:
		_fail("native_label should be invalid after release")

	var create_button_result: Dictionary = runtime.dispatch_api_call("papi.class.create", {
		"className": "Button",
		"handle": "native_button"
	})
	_assert_ok(create_button_result, "create Button")

	var connect_result: Dictionary = runtime.dispatch_api_call("papi.signal.connect", {
		"target": "native_button",
		"signalName": "pressed",
		"callbackId": "callback_native_pressed"
	})
	_assert_ok(connect_result, "connect Button.pressed")

	var emit_result: Dictionary = runtime.dispatch_api_call("papi.object.call", {
		"target": "native_button",
		"method": "emit_signal",
		"args": ["pressed"]
	})
	_assert_ok(emit_result, "emit Button.pressed")
	var signal_snapshot: Dictionary = runtime.get_runtime_snapshot()
	var signal_events: Array = signal_snapshot.get("recentEvents", [])
	if signal_events.is_empty():
		_fail("native signal connect must record a godot.signal event")
	var signal_event: Dictionary = signal_events[signal_events.size() - 1]
	if String(signal_event.get("type", "")) != "godot.signal":
		_fail("native signal event type must be godot.signal")
	var signal_payload: Dictionary = signal_event.get("payload", {})
	if String(signal_payload.get("callbackId", "")) != "callback_native_pressed":
		_fail("native signal callbackId mismatch")
	if String(signal_payload.get("signalName", "")) != "pressed":
		_fail("native signalName mismatch")
	var signal_args: Array = signal_payload.get("args", [])
	if signal_args.size() != 0:
		_fail("Button.pressed should not pass signal args")

	var disconnect_result: Dictionary = runtime.dispatch_api_call("papi.signal.disconnect", {
		"target": "native_button",
		"signalName": "pressed",
		"callbackId": "callback_native_pressed"
	})
	_assert_ok(disconnect_result, "disconnect Button.pressed")
	var event_count_after_disconnect := signal_events.size()
	var emit_after_disconnect_result: Dictionary = runtime.dispatch_api_call("papi.object.call", {
		"target": "native_button",
		"method": "emit_signal",
		"args": ["pressed"]
	})
	_assert_ok(emit_after_disconnect_result, "emit Button.pressed after disconnect")
	var disconnected_snapshot: Dictionary = runtime.get_runtime_snapshot()
	var disconnected_events: Array = disconnected_snapshot.get("recentEvents", [])
	if disconnected_events.size() != event_count_after_disconnect:
		_fail("native signal disconnect must stop recording callback events")

	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	if String(snapshot.get("dispatcherBackend", "")) != "native-cpp":
		_fail("dispatcherBackend must be native-cpp")
	var stats: Dictionary = snapshot.get("dispatcherStats", {})
	if String(stats.get("dispatcherBackend", "")) != "native-cpp":
		_fail("dispatcherStats.dispatcherBackend must be native-cpp")
	if int(stats.get("dispatchCount", 0)) < 11:
		_fail("dispatcherStats.dispatchCount must include validation calls")
	if int(stats.get("failedDispatchCount", -1)) != 0:
		_fail("dispatcherStats.failedDispatchCount must stay zero")

	print("native_godot_papi_dispatcher_validation_passed dispatcherBackend=native-cpp dispatchCount=%d" % int(stats.get("dispatchCount", 0)))
	quit(0)


func _assert_ok(result: Dictionary, label: String) -> void:
	if result.get("ok", false) != true:
		_fail("%s failed: %s" % [label, JSON.stringify(result)])


func _fail(message: String) -> void:
	push_error(message)
	print("native_godot_papi_dispatcher_validation_failed " + message)
	quit(1)
