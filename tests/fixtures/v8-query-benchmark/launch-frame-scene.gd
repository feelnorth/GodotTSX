extends SceneTree

# E1 release starts a headless SceneTree script on the comparison template.
func _initialize() -> void:
	call_deferred("_start_frame_scene")

func _start_frame_scene() -> void:
	var err := change_scene_to_file("res://main.tscn")
	if err != OK:
		push_error(error_string(err))
		quit(1)
