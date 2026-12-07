extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	if runtime == null:
		printerr("runtime_hardening_runtime_missing")
		quit(1)
		return
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	var script_records: Dictionary = snapshot.get("scriptRecords", {})
	var handle := ""
	for key in script_records.keys():
		var record: Dictionary = script_records.get(key, {})
		if String(record.get("className", "")) == "EditorCommercialRuntimeDemo":
			handle = String(key)
			break
	if handle.is_empty():
		printerr("runtime_hardening_handle_missing")
		quit(1)
		return

	for index in range(120):
		var event := {
			"type": "godot.behaviour.update",
			"payload": {
				"handle": handle,
				"className": "EditorCommercialRuntimeDemo",
				"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
				"delta": 0.016
			}
		}
		var result: Dictionary = runtime.call("dispatch_behaviour_event", event)
		if result.get("ok", false) != true:
			printerr("runtime_hardening_dispatch_failed:%s" % JSON.stringify(result))
			quit(1)
			return

	runtime.call("run_runtime_gc")
	var health: Dictionary = runtime.call("get_runtime_health")
	if int(health.get("dispatchCount", 0)) < 120:
		printerr("runtime_hardening_dispatch_count_invalid")
		quit(1)
		return
	if int(health.get("failedDispatchCount", 0)) != 0:
		printerr("runtime_hardening_failed_dispatch_invalid")
		quit(1)
		return
	var quickjs: Dictionary = health.get("quickjs", {})
	if quickjs.get("initialized", false) != true:
		printerr("runtime_hardening_quickjs_invalid")
		quit(1)
		return

	print("native_runtime_hardening_validation_passed")
	quit(0)
