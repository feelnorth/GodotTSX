extends SceneTree

const EXPORTED_ROOT := "res://.godot/exported"
const DEFAULT_EXPORTED_SCENE_BASENAME := "basketball_demo"
const COURT_TEXTURE_SUFFIX := "12_unity_runtime.png"
const UNITY_COURT_ALBEDO := Color(1.045, 1.205, 1.43, 1.0)

var _failures: Array[String] = []


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var exported_scene := _resolve_exported_scene_path()
	_check(exported_scene != "", "exported_basketball_scene_path_resolved")
	if exported_scene == "":
		_finish()
		return
	print("[INFO] exported_basketball_scene=", exported_scene)

	var packed := load(exported_scene) as PackedScene
	_check(packed != null, "exported_basketball_scene_loads")
	if packed == null:
		_finish()
		return

	var scene := packed.instantiate()
	root.add_child(scene)
	for frame_index in 4:
		await process_frame

	var court := _find_mesh_instance(scene, "Court")
	_check(court != null, "exported_basketball_court_mesh_exists")
	if court == null:
		_finish()
		return

	var material := court.get_active_material(0)
	_check(material is StandardMaterial3D, "exported_basketball_court_material_is_standard")
	if not (material is StandardMaterial3D):
		_finish()
		return

	var standard := material as StandardMaterial3D
	var texture := standard.albedo_texture
	_check(_color_close(standard.albedo_color, UNITY_COURT_ALBEDO, 0.002), "exported_basketball_court_albedo_matches_unity")
	_check(texture != null, "exported_basketball_court_texture_exists")
	_check(texture != null and texture.resource_path.ends_with(COURT_TEXTURE_SUFFIX), "exported_basketball_court_texture_uses_unity_runtime_png")
	_check(texture != null and texture.get_width() == 256 and texture.get_height() == 256, "exported_basketball_court_texture_size")
	_finish()


func _resolve_exported_scene_path() -> String:
	var explicit_path := OS.get_environment("JSBRADGE_EXPORTED_BASKETBALL_SCENE_PATH").strip_edges()
	if explicit_path != "":
		return explicit_path

	var basename := OS.get_environment("JSBRADGE_EXPORTED_BASKETBALL_SCENE_BASENAME").strip_edges()
	if basename == "":
		basename = DEFAULT_EXPORTED_SCENE_BASENAME
	return _find_exported_scene(EXPORTED_ROOT, "-%s.scn" % basename)


func _find_exported_scene(dir_path: String, suffix: String) -> String:
	var dir := DirAccess.open(dir_path)
	if dir == null:
		return ""
	for file_name in dir.get_files():
		if file_name.ends_with(suffix):
			return dir_path.path_join(file_name)
	for child_dir in dir.get_directories():
		var found := _find_exported_scene(dir_path.path_join(child_dir), suffix)
		if found != "":
			return found
	return ""


func _find_mesh_instance(node: Node, mesh_name: String) -> MeshInstance3D:
	if node == null:
		return null
	if node is MeshInstance3D and node.name == mesh_name:
		return node as MeshInstance3D
	for child in node.get_children():
		var found := _find_mesh_instance(child, mesh_name)
		if found != null:
			return found
	return null


func _color_close(actual: Color, expected: Color, tolerance: float) -> bool:
	return (
		absf(actual.r - expected.r) <= tolerance
		and absf(actual.g - expected.g) <= tolerance
		and absf(actual.b - expected.b) <= tolerance
		and absf(actual.a - expected.a) <= tolerance
	)


func _check(condition: bool, name: String) -> void:
	if condition:
		print("[PASS] ", name)
	else:
		print("[FAIL] ", name)
		_failures.append(name)


func _finish() -> void:
	if _failures.is_empty():
		print("Godot exported basketball material validation passed.")
		quit(0)
	else:
		push_error("Godot exported basketball material validation failed: %s" % ", ".join(_failures))
		quit(1)
