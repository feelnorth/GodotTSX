extends SceneTree

const DEFAULT_OUTPUT_PATH := "res://.generated-checks/godot-reference/basketball-godot-editor-frame.png"
const OUTPUT_ENV := "JSBRADGE_GODOT_FRAME_OUTPUT"
const SCENE_PATH := "res://scenes/basketball/basketball_demo.tscn"
const CAPTURE_SIZE := Vector2i(960, 600)
const WAIT_FRAMES := 8


func _init() -> void:
	call_deferred("_capture")


func _capture() -> void:
	DisplayServer.window_set_size(Vector2i(960, 600))
	var packed_scene := load("res://scenes/basketball/basketball_demo.tscn") as PackedScene
	if packed_scene == null:
		push_error("Basketball capture scene not found: %s" % SCENE_PATH)
		quit(1)
		return

	var scene := packed_scene.instantiate()
	root.add_child(scene)
	for frame_index in WAIT_FRAMES:
		await process_frame

	var output_path := _resolve_output_path()
	DirAccess.make_dir_recursive_absolute(output_path.get_base_dir())
	var image := root.get_texture().get_image()
	if image == null or image.is_empty():
		push_error("Basketball capture produced an empty image.")
		quit(1)
		return
	var save_error := image.save_png(output_path)
	if save_error != OK:
		push_error("Failed to save Godot basketball frame to %s: %s" % [output_path, save_error])
		quit(1)
		return

	print("[JsBradge] Godot basketball editor frame saved: %s" % output_path)
	quit(0)


func _resolve_output_path() -> String:
	var env_path := OS.get_environment(OUTPUT_ENV).strip_edges()
	if env_path != "":
		return ProjectSettings.globalize_path(env_path) if env_path.begins_with("res://") else env_path
	return ProjectSettings.globalize_path(DEFAULT_OUTPUT_PATH)
