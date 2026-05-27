extends SceneTree

const DEFAULT_OUTPUT_PATH := "res://.generated-checks/godot-reference/basketball-variant-frame.png"
const OUTPUT_ENV := "JSBRADGE_GODOT_FRAME_OUTPUT"
const SCENE_PATH := "res://scenes/basketball/basketball_demo.tscn"
const CAPTURE_SIZE := Vector2i(960, 600)
const WAIT_FRAMES := 8


func _init() -> void:
	call_deferred("_capture")


func _capture() -> void:
	DisplayServer.window_set_size(CAPTURE_SIZE)
	root.size = CAPTURE_SIZE
	_apply_viewport_overrides()
	var packed_scene := load(SCENE_PATH) as PackedScene
	if packed_scene == null:
		push_error("Basketball variant capture scene not found: %s" % SCENE_PATH)
		quit(1)
		return

	var scene := packed_scene.instantiate()
	root.add_child(scene)
	await process_frame
	_apply_variant_overrides(scene)
	for frame_index in WAIT_FRAMES:
		await process_frame

	var output_path := _resolve_output_path()
	DirAccess.make_dir_recursive_absolute(output_path.get_base_dir())
	var image := root.get_texture().get_image()
	if image == null or image.is_empty():
		push_error("Basketball variant capture produced an empty image.")
		quit(1)
		return
	var save_error := image.save_png(output_path)
	if save_error != OK:
		push_error("Failed to save Godot basketball variant frame to %s: %s" % [output_path, save_error])
		quit(1)
		return

	print("[JsBradge] Godot basketball variant frame saved: %s" % output_path)
	quit(0)


func _apply_viewport_overrides() -> void:
	var screen_space_aa := OS.get_environment("JSBRADGE_VARIANT_SCREEN_SPACE_AA").strip_edges()
	if screen_space_aa != "":
		if not screen_space_aa.is_valid_int():
			_fail_invalid("JSBRADGE_VARIANT_SCREEN_SPACE_AA", screen_space_aa)
			return
		root.screen_space_aa = screen_space_aa.to_int()
	var msaa := OS.get_environment("JSBRADGE_VARIANT_MSAA_3D").strip_edges()
	if msaa != "":
		if not msaa.is_valid_int():
			_fail_invalid("JSBRADGE_VARIANT_MSAA_3D", msaa)
			return
		root.msaa_3d = msaa.to_int()


func _apply_variant_overrides(scene: Node) -> void:
	_apply_light_overrides(scene.get_node_or_null("DirectionalLight3D") as DirectionalLight3D)
	_apply_environment_overrides(scene.get_node_or_null("UnityParityWorldEnvironment") as WorldEnvironment)
	_apply_court_material_overrides(scene.get_node_or_null("BasketballCourtAsset"))
	_apply_untextured_material_scale(scene)
	_apply_untextured_material_linearization(scene)
	_apply_unity_renderer_report_materials(scene)


func _apply_light_overrides(light: DirectionalLight3D) -> void:
	if light == null:
		return
	_apply_float_env(light, "light_energy", "JSBRADGE_VARIANT_LIGHT_ENERGY")
	_apply_float_env(light, "shadow_bias", "JSBRADGE_VARIANT_SHADOW_BIAS")
	_apply_float_env(light, "shadow_normal_bias", "JSBRADGE_VARIANT_SHADOW_NORMAL_BIAS")
	_apply_float_env(light, "shadow_blur", "JSBRADGE_VARIANT_SHADOW_BLUR")
	_apply_float_env(light, "light_angular_distance", "JSBRADGE_VARIANT_LIGHT_ANGULAR_DISTANCE")
	_apply_float_env(light, "directional_shadow_max_distance", "JSBRADGE_VARIANT_SHADOW_MAX_DISTANCE")
	_apply_float_env(light, "directional_shadow_pancake_size", "JSBRADGE_VARIANT_SHADOW_PANCAKE_SIZE")
	_apply_float_env(light, "directional_shadow_split_1", "JSBRADGE_VARIANT_SHADOW_SPLIT_1")
	_apply_float_env(light, "directional_shadow_split_2", "JSBRADGE_VARIANT_SHADOW_SPLIT_2")
	_apply_float_env(light, "directional_shadow_split_3", "JSBRADGE_VARIANT_SHADOW_SPLIT_3")
	_apply_float_env(light, "shadow_opacity", "JSBRADGE_VARIANT_SHADOW_OPACITY")
	_apply_int_env(light, "directional_shadow_mode", "JSBRADGE_VARIANT_SHADOW_MODE")
	var shadow_enabled := OS.get_environment("JSBRADGE_VARIANT_SHADOW_ENABLED").strip_edges()
	if shadow_enabled != "":
		light.shadow_enabled = shadow_enabled == "1" or shadow_enabled.to_lower() == "true"


func _apply_environment_overrides(world: WorldEnvironment) -> void:
	if world == null or world.environment == null:
		return
	var environment := world.environment
	var ambient_color: Variant = _color_env("JSBRADGE_VARIANT_AMBIENT_COLOR")
	if ambient_color != null:
		environment.ambient_light_color = ambient_color
	var background_color: Variant = _color_env("JSBRADGE_VARIANT_BACKGROUND_COLOR")
	if background_color != null:
		environment.background_color = background_color
	var ambient_energy := OS.get_environment("JSBRADGE_VARIANT_AMBIENT_ENERGY").strip_edges()
	if ambient_energy != "":
		if not ambient_energy.is_valid_float():
			_fail_invalid("JSBRADGE_VARIANT_AMBIENT_ENERGY", ambient_energy)
			return
		environment.ambient_light_energy = ambient_energy.to_float()


func _apply_court_material_overrides(court_asset: Node) -> void:
	var court := _find_mesh_instance(court_asset, "Court")
	if court == null:
		return
	if _bool_env("JSBRADGE_VARIANT_COURT_UNITY_SHADER"):
		_apply_court_unity_shader(court)
		return
	var material := court.get_active_material(0) as StandardMaterial3D
	if material == null:
		return
	var texture_path := OS.get_environment("JSBRADGE_VARIANT_COURT_TEXTURE").strip_edges()
	if texture_path != "":
		var texture := _load_texture_variant(texture_path)
		if texture == null:
			push_error("Court texture variant could not be loaded: %s" % texture_path)
			quit(1)
			return
		material.albedo_texture = texture
	_apply_int_env(material, "texture_filter", "JSBRADGE_VARIANT_COURT_TEXTURE_FILTER")
	_apply_int_env(material, "diffuse_mode", "JSBRADGE_VARIANT_COURT_DIFFUSE_MODE")
	_apply_int_env(material, "specular_mode", "JSBRADGE_VARIANT_COURT_SPECULAR_MODE")
	_apply_float_env(material, "roughness", "JSBRADGE_VARIANT_COURT_ROUGHNESS")
	_apply_float_env(material, "metallic", "JSBRADGE_VARIANT_COURT_METALLIC")
	_apply_float_env(material, "metallic_specular", "JSBRADGE_VARIANT_COURT_SPECULAR")
	var color: Variant = _color_env("JSBRADGE_VARIANT_COURT_ALBEDO")
	if color != null:
		material.albedo_color = color
	if texture_path != "" or color != null:
		court.set_surface_override_material(0, material)


func _apply_court_unity_shader(court: MeshInstance3D) -> void:
	var base_material := court.get_active_material(0) as StandardMaterial3D
	if base_material == null:
		return
	var shader := load("res://shaders/unity_standard_compat.gdshader") as Shader
	if shader == null:
		push_error("Unity Standard compatibility shader is missing.")
		quit(1)
		return
	var material := ShaderMaterial.new()
	material.shader = shader
	var texture := base_material.albedo_texture
	var texture_path := OS.get_environment("JSBRADGE_VARIANT_COURT_TEXTURE").strip_edges()
	if texture_path != "":
		texture = _load_texture_variant(texture_path)
	material.set_shader_parameter("unity_albedo_color", _color_env("JSBRADGE_VARIANT_COURT_ALBEDO", base_material.albedo_color))
	material.set_shader_parameter("unity_albedo_texture", texture)
	material.set_shader_parameter("unity_use_texture", texture != null)
	material.set_shader_parameter("unity_ambient_color", _color_env("JSBRADGE_VARIANT_SHADER_AMBIENT", Color(0.118220739, 0.190076739, 0.340963334, 1.0)))
	_apply_shader_float_env(material, "unity_ambient_scale", "JSBRADGE_VARIANT_SHADER_AMBIENT_SCALE")
	_apply_shader_float_env(material, "unity_direct_output_scale", "JSBRADGE_VARIANT_SHADER_DIRECT_SCALE")
	_apply_shader_float_env(material, "unity_direct_ambient_lift", "JSBRADGE_VARIANT_SHADER_DIRECT_AMBIENT_LIFT")
	court.set_surface_override_material(0, material)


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


func _apply_untextured_material_scale(scene: Node) -> void:
	var scale: Variant = _color_env("JSBRADGE_VARIANT_UNTEXTURED_ALBEDO_SCALE")
	if scale == null:
		return
	_scale_untextured_materials(scene, scale)


func _scale_untextured_materials(node: Node, scale: Color) -> void:
	if node is MeshInstance3D:
		var mesh_instance := node as MeshInstance3D
		var mesh := mesh_instance.mesh
		if mesh != null:
			for surface_index in mesh.get_surface_count():
				var material := mesh_instance.get_active_material(surface_index) as StandardMaterial3D
				if material == null or material.albedo_texture != null:
					continue
				var duplicate_material := material.duplicate() as StandardMaterial3D
				duplicate_material.albedo_color = Color(
					material.albedo_color.r * scale.r,
					material.albedo_color.g * scale.g,
					material.albedo_color.b * scale.b,
					material.albedo_color.a
				)
				mesh_instance.set_surface_override_material(surface_index, duplicate_material)
	for child in node.get_children():
		_scale_untextured_materials(child, scale)


func _apply_untextured_material_linearization(scene: Node) -> void:
	if not _bool_env("JSBRADGE_VARIANT_UNTEXTURED_LINEARIZE"):
		return
	_linearize_untextured_materials(scene)


func _linearize_untextured_materials(node: Node) -> void:
	if node is MeshInstance3D:
		var mesh_instance := node as MeshInstance3D
		var mesh := mesh_instance.mesh
		if mesh != null:
			for surface_index in mesh.get_surface_count():
				var material := mesh_instance.get_active_material(surface_index) as StandardMaterial3D
				if material == null or material.albedo_texture != null:
					continue
				var duplicate_material := material.duplicate() as StandardMaterial3D
				duplicate_material.albedo_color = material.albedo_color.srgb_to_linear()
				mesh_instance.set_surface_override_material(surface_index, duplicate_material)
	for child in node.get_children():
		_linearize_untextured_materials(child)


func _apply_unity_renderer_report_materials(scene: Node) -> void:
	var report_path := OS.get_environment("JSBRADGE_VARIANT_UNITY_RENDERING_REPORT_MATERIALS").strip_edges()
	if report_path == "":
		return
	var absolute_path := ProjectSettings.globalize_path(report_path) if report_path.begins_with("res://") else report_path
	if not FileAccess.file_exists(absolute_path):
		push_error("Unity renderer report does not exist: %s" % absolute_path)
		quit(1)
		return
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(absolute_path))
	if not (parsed is Dictionary):
		push_error("Unity renderer report must parse as a JSON object: %s" % absolute_path)
		quit(1)
		return
	var materials_by_name := _unity_report_materials_by_name(parsed as Dictionary)
	_apply_material_report_by_name(scene, materials_by_name)


func _unity_report_materials_by_name(report: Dictionary) -> Dictionary:
	var result := {}
	for renderer in report.get("renderers", []):
		if not (renderer is Dictionary):
			continue
		for material in (renderer as Dictionary).get("sharedMaterials", []):
			if not (material is Dictionary):
				continue
			var material_dict := material as Dictionary
			if material_dict.get("mainTexture") != null:
				continue
			var material_name := String(material_dict.get("name", ""))
			var color_dict: Dictionary = material_dict.get("color", {})
			var floats: Dictionary = material_dict.get("floats", {})
			if material_name == "" or color_dict.is_empty():
				continue
			result[material_name] = {
				"color": Color(
					float(color_dict.get("r", 0.0)),
					float(color_dict.get("g", 0.0)),
					float(color_dict.get("b", 0.0)),
					float(color_dict.get("a", 1.0))
				),
				"roughness": 1.0 - float(floats.get("_Glossiness", 0.5)),
				"metallic": float(floats.get("_Metallic", 0.0))
			}
	return result


func _apply_material_report_by_name(node: Node, materials_by_name: Dictionary) -> void:
	if node is MeshInstance3D:
		var mesh_instance := node as MeshInstance3D
		var mesh := mesh_instance.mesh
		if mesh != null:
			for surface_index in mesh.get_surface_count():
				var material := mesh_instance.get_active_material(surface_index) as StandardMaterial3D
				if material == null or material.albedo_texture != null:
					continue
				var material_name := material.resource_name
				if material_name == "" and material.has_meta("resource_name"):
					material_name = String(material.get_meta("resource_name"))
				if not materials_by_name.has(material_name):
					continue
				var report_material: Dictionary = materials_by_name.get(material_name)
				var duplicate_material := material.duplicate() as StandardMaterial3D
				duplicate_material.albedo_color = report_material.get("color", material.albedo_color)
				duplicate_material.roughness = float(report_material.get("roughness", material.roughness))
				duplicate_material.metallic = float(report_material.get("metallic", material.metallic))
				mesh_instance.set_surface_override_material(surface_index, duplicate_material)
	for child in node.get_children():
		_apply_material_report_by_name(child, materials_by_name)


func _apply_float_env(object: Object, property_name: String, env_name: String) -> void:
	var value := OS.get_environment(env_name).strip_edges()
	if value == "":
		return
	if not value.is_valid_float():
		_fail_invalid(env_name, value)
		return
	var property_exists := false
	for property in object.get_property_list():
		if String(property.get("name", "")) == property_name:
			property_exists = true
			break
	if property_exists:
		object.set(property_name, value.to_float())


func _load_texture_variant(texture_path: String) -> Texture2D:
	var texture := load(texture_path) as Texture2D
	if texture != null:
		return texture
	var image := Image.new()
	var absolute_path := ProjectSettings.globalize_path(texture_path) if texture_path.begins_with("res://") else texture_path
	if image.load(absolute_path) != OK:
		return null
	return ImageTexture.create_from_image(image)


func _apply_int_env(object: Object, property_name: String, env_name: String) -> void:
	var value := OS.get_environment(env_name).strip_edges()
	if value == "":
		return
	if not value.is_valid_int():
		_fail_invalid(env_name, value)
		return
	var property_exists := false
	for property in object.get_property_list():
		if String(property.get("name", "")) == property_name:
			property_exists = true
			break
	if property_exists:
		object.set(property_name, value.to_int())


func _color_env(env_name: String, fallback: Variant = null) -> Variant:
	var value := OS.get_environment(env_name).strip_edges()
	if value == "":
		return fallback
	var parts := value.split(",")
	if parts.size() != 3 and parts.size() != 4:
		_fail_invalid(env_name, value)
		return null
	var numbers: Array[float] = []
	for part in parts:
		var trimmed := part.strip_edges()
		if not trimmed.is_valid_float():
			_fail_invalid(env_name, value)
			return null
		numbers.append(trimmed.to_float())
	return Color(numbers[0], numbers[1], numbers[2], numbers[3] if numbers.size() == 4 else 1.0)


func _bool_env(env_name: String) -> bool:
	var value := OS.get_environment(env_name).strip_edges().to_lower()
	return value == "1" or value == "true" or value == "yes"


func _apply_shader_float_env(material: ShaderMaterial, parameter_name: String, env_name: String) -> void:
	var value := OS.get_environment(env_name).strip_edges()
	if value == "":
		return
	if not value.is_valid_float():
		_fail_invalid(env_name, value)
		return
	material.set_shader_parameter(parameter_name, value.to_float())


func _fail_invalid(env_name: String, value: String) -> void:
	push_error("Invalid %s value: %s" % [env_name, value])
	quit(1)


func _resolve_output_path() -> String:
	var env_path := OS.get_environment(OUTPUT_ENV).strip_edges()
	if env_path != "":
		return ProjectSettings.globalize_path(env_path) if env_path.begins_with("res://") else env_path
	return ProjectSettings.globalize_path(DEFAULT_OUTPUT_PATH)
