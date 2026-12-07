extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("GodotTSXRuntime")
	var node: Node = scene.get_node_or_null("CommercialScriptedNode")
	if runtime == null or node == null:
		printerr("editor_tooling_scene_invalid")
		quit(1)
		return
	if abs(float(node.get("speed")) - 4.5) > 0.001:
		printerr("editor_tooling_export_default_invalid")
		quit(1)
		return
	node.set("speed", 8.5)
	if abs(float(node.get("speed")) - 8.5) > 0.001:
		printerr("editor_tooling_export_set_invalid")
		quit(1)
		return
	var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
	if int(snapshot.get("instanceCount", 0)) <= 0:
		printerr("editor_tooling_instance_count_invalid")
		quit(1)
		return
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("engine", "")) != "quickjs-ng":
		printerr("editor_tooling_backend_invalid")
		quit(1)
		return
	print("editor_tooling_validation_passed")
	quit(0)
