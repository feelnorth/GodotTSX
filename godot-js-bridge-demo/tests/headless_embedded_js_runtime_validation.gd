extends SceneTree


func _init() -> void:
	var scene: Node = load("res://scenes/basketball/basketball_demo.tscn").instantiate()
	root.add_child(scene)
	await process_frame
	await process_frame

	var runtime: Node = scene.get_node_or_null("JsBradgeRuntime")
	if runtime == null:
		printerr("embedded_runtime_missing")
		quit(1)
		return
	if not runtime.has_method("get_runtime_snapshot"):
		printerr("embedded_runtime_snapshot_missing")
		quit(1)
		return
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var backend: Dictionary = snapshot.get("backend", {})
	if String(backend.get("kind", "")) != "native-embedded":
		printerr("embedded_runtime_kind_invalid")
		quit(1)
		return
	if String(backend.get("engine", "")) != "quickjs-ng":
		printerr("embedded_runtime_engine_invalid")
		quit(1)
		return

	var component: Node = scene.find_child("JsScriptComponent", true, false)
	if component == null:
		printerr("js_script_component_missing")
		quit(1)
		return

	print("embedded_js_runtime_validation_passed")
	quit(0)
