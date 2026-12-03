extends SceneTree

func _init() -> void:
	call_deferred("_run")

func _run() -> void:
	var packed := load("res://scenes/basketball/basketball_demo.tscn") as PackedScene
	change_scene_to_packed(packed)
	await scene_changed
	for index in range(4):
		await process_frame
	var manager := current_scene.get_node("BasketballRuntimeService")
	var script: Script = manager.get_script()
	var children := []
	for child in manager.get_children():
		children.append({"name": str(child.name), "type": child.get_class(), "freeze": child.get("freeze"),
			"pose": str(child.get("position")), "script": str(child.get_script())})
	print("CourtMount ", JSON.stringify({"script": script.resource_path, "canInstantiate": script.can_instantiate(),
		"attachedScriptHasObservation": manager.has_method("court_observation"),
		"children": children, "state": manager.call("court_observation") if manager.has_method("court_observation") else null}))
	unload_current_scene()
	await process_frame
	quit()
