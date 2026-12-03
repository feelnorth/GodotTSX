extends SceneTree

var _failures: Array[String] = []
var _reference_manifest: Dictionary = {}
var _reference_manifest_required := false

const UNITY_STANDARD_GAMMA_TEXTURE_COMPENSATION := Color(1.045, 1.205, 1.43, 1.0)
const UNITY_STANDARD_COMPAT_DIFFUSE_MODE := 1
const UNITY_STANDARD_COMPAT_ROUGHNESS := 0.65
const UNITY_STANDARD_COMPAT_METALLIC := 0.025
const UNITY_STANDARD_COMPAT_SPECULAR := 0.7


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var validation_viewport_size := Vector2i(
		int(ProjectSettings.get_setting("display/window/size/viewport_width", 960)),
		int(ProjectSettings.get_setting("display/window/size/viewport_height", 600))
	)
	root.size = validation_viewport_size
	var packed_scene := load("res://scenes/basketball/basketball_demo.tscn") as PackedScene
	_check(packed_scene != null, "basketball_scene_loads")
	_check(int(ProjectSettings.get_setting("rendering/anti_aliasing/quality/msaa_3d", 0)) == int(Viewport.MSAA_8X), "basketball_project_msaa_matches_unity_editor_reference")
	if packed_scene == null:
		_finish()
		return

	_reference_manifest_required = OS.get_environment("JSBRADGE_BASKETBALL_REFERENCE_MANIFEST").strip_edges() != ""
	_reference_manifest = _load_reference_manifest()
	if _reference_manifest_required:
		_check(not _reference_manifest.is_empty(), "basketball_reference_manifest_loaded")

	var scene := packed_scene.instantiate()
	root.add_child(scene)
	await process_frame

	var runtime := scene.get_node_or_null("JsBradgeRuntime")
	var manager := scene.get_node_or_null("BasketballRuntimeService")
	var court_asset := scene.get_node_or_null("BasketballCourtAsset")
	var stand_asset := scene.get_node_or_null("BasketballStandAsset")
	var camera := scene.get_node_or_null("Camera3D") as Camera3D
	var light := scene.get_node_or_null("DirectionalLight3D") as DirectionalLight3D
	var world := scene.get_node_or_null("UnityParityWorldEnvironment") as WorldEnvironment
	var ball_scene := load("res://scenes/basketball/basketball_ball.tscn") as PackedScene
	var ball: RigidBody3D = null
	if ball_scene != null:
		ball = ball_scene.instantiate() as RigidBody3D

	_check(runtime != null, "basketball_generic_runtime_node_exists")
	_check(manager is Node3D, "basketball_ts_script_slot_node_is_plain_godot_node")
	_check(manager != null and manager.get_class() == "Node3D", "basketball_no_native_gameplay_service_class")
	_check(manager != null and manager.get_script() != null, "basketball_ts_script_slot_attached")
	if manager != null and manager.get_script() != null:
		_check(String(manager.get_script().resource_path).ends_with("scripts/ts/BasketballGameManager.ts"), "basketball_ts_script_slot_uses_game_manager_ts")

	_check(court_asset != null, "basketball_puerts_court_asset_instanced")
	_check(stand_asset != null, "basketball_puerts_stand_asset_instanced")
	_check(scene.get_node_or_null("UnityCourtTextureOverlay") == null, "basketball_visual_has_no_non_unity_court_texture_overlay")
	_check(_has_visible_mesh(court_asset), "basketball_parity_court_has_visible_mesh")
	_check(_has_visible_mesh(stand_asset), "basketball_parity_stand_has_visible_mesh")
	_check(_static_court_mesh_uses_unity_texture(court_asset), "basketball_editor_static_court_uses_unity_texture")
	_check(_static_court_material_matches_unity_standard(court_asset), "basketball_editor_static_court_material_matches_unity_standard")
	_check(_unity_imported_materials_match(scene, Color(0.8645, 0.8645, 0.836, 1.0)), "basketball_editor_static_imported_materials_match_unity_renderer_report")
	_check(_trigger_has_collision(scene, "PrescoreTrigger"), "basketball_prescore_trigger_has_collision")
	_check(_trigger_has_collision(scene, "ScoredTrigger"), "basketball_scored_trigger_has_collision")

	_check(camera != null, "basketball_direct_camera_exists")
	if camera != null:
		var play_area := Vector3(5.69, 2.8, 0.0)
		var spawn_point := Vector3(2.95, 1.87, 0.0)
		var hoop_point := Vector3(5.69, 3.056, 0.0)
		var interaction_midpoint := Vector3(4.32, 2.46, 0.0)
		var camera_forward := -camera.global_transform.basis.z.normalized()
		var camera_up := camera.global_transform.basis.y.normalized()
		var to_play_area := (play_area - camera.global_position).normalized()
		var play_area_screen := camera.unproject_position(play_area)
		var spawn_screen := camera.unproject_position(spawn_point)
		var hoop_screen := camera.unproject_position(hoop_point)
		var midpoint_screen := camera.unproject_position(interaction_midpoint)
		var viewport_size := Vector2(
			float(ProjectSettings.get_setting("display/window/size/viewport_width", 960)),
			float(ProjectSettings.get_setting("display/window/size/viewport_height", 600))
		)
		_check(camera_forward.dot(to_play_area) > 0.90, "basketball_direct_camera_faces_play_area")
		_check(camera_up.dot(Vector3.UP) > 0.35, "basketball_camera_roll_uses_world_up")
		_check(not camera.is_position_behind(play_area), "basketball_direct_camera_keeps_play_area_in_front")
		_check(
			play_area_screen.x >= 0.0
				and play_area_screen.y >= 0.0
				and play_area_screen.x <= viewport_size.x
				and play_area_screen.y <= viewport_size.y,
			"basketball_direct_camera_projects_play_area_inside_viewport"
		)
		_check(_screen_point_in_rect(spawn_screen, viewport_size, Vector2(0.37, 0.53), Vector2(0.39, 0.55)), "basketball_camera_frames_spawn_for_unity_reference")
		_check(_screen_point_in_rect(hoop_screen, viewport_size, Vector2(0.45, 0.37), Vector2(0.47, 0.39)), "basketball_camera_frames_hoop_for_unity_reference")
		_check(_screen_point_in_rect(midpoint_screen, viewport_size, Vector2(0.41, 0.45), Vector2(0.43, 0.47)), "basketball_camera_frames_shooting_midpoint_for_unity_reference")
		_check(hoop_screen.x > midpoint_screen.x, "basketball_camera_places_hoop_right_of_shooting_midpoint")
		_check(absf(camera.fov - 60.0) < 0.1, "basketball_camera_fov_matches_unity_reference")
		_check(absf(camera.near - 0.3) < 0.001, "basketball_camera_near_matches_unity_reference")
		_check(absf(camera.far - 1000.0) < 0.001, "basketball_camera_far_matches_unity_reference")

	_check(light != null, "basketball_directional_light_exists")
	if light != null:
		_check(light.visible, "basketball_directional_light_visible")
		_check((-light.global_transform.basis.z.normalized()).y < -0.5, "basketball_directional_light_shines_downward")
		_check(absf(light.light_energy - 1.0) < 0.001, "basketball_directional_light_intensity")
		_check(light.shadow_enabled, "basketball_directional_light_shadow_enabled")
		_check(absf(light.shadow_bias - 0.05) < 0.001, "basketball_directional_light_shadow_bias")
		_check(absf(light.shadow_normal_bias - 0.4) < 0.001, "basketball_directional_light_shadow_normal_bias")
		_check(absf(light.shadow_blur - 0.25) < 0.001, "basketball_directional_light_shadow_blur")
		_check(absf(light.shadow_opacity - 0.83) < 0.001, "basketball_directional_light_shadow_opacity")
		_check(absf(light.light_angular_distance - 0.8) < 0.001, "basketball_directional_light_angular_distance")
		_check(absf(light.directional_shadow_max_distance - 65.0) < 0.001, "basketball_directional_shadow_distance")

	_check(world != null, "basketball_world_environment_exists")
	if world != null and world.environment != null:
		_check(world.environment.background_mode == Environment.BG_COLOR, "basketball_world_uses_unity_default_skybox_color_sample")
		_check(_color_close(world.environment.background_color, Color(0.411765, 0.384314, 0.360784, 1.0)), "basketball_background_matches_unity_frame_sample")
		_check(world.environment.ambient_light_source == Environment.AMBIENT_SOURCE_COLOR, "basketball_ambient_uses_unity_probe_color")
		_check(_color_close(world.environment.ambient_light_color, Color(0.118220739, 0.190076739, 0.340963334, 1.0)), "basketball_ambient_probe_floor_color")

	_check(ball_scene != null, "basketball_ball_scene_loads")
	_check(ball != null, "basketball_ball_scene_instantiates_rigidbody")
	if ball != null:
		_check(ball.is_in_group("basketball_ball"), "basketball_ball_scene_group")
		_check(ball.freeze, "basketball_ball_scene_starts_frozen")
		_check(absf(ball.mass - 1.0) < 0.01, "basketball_ball_scene_mass")
		_check(absf(ball.gravity_scale - 1.0) < 0.01, "basketball_ball_scene_gravity")
		_check(ball.contact_monitor, "basketball_ball_scene_contact_monitor")
		_check(ball.max_contacts_reported == 4, "basketball_ball_scene_contact_count")
		_check(ball.get_node_or_null("BallCollision") is CollisionShape3D, "basketball_ball_scene_collision")
		_check(ball.get_node_or_null("BallMesh") is MeshInstance3D, "basketball_ball_scene_mesh")
		_check(ball.get_script() != null, "basketball_ball_ts_script_attached")
		if ball.get_script() != null:
			_check(String(ball.get_script().resource_path).ends_with("scripts/ts/BasketballBall.ts"), "basketball_ball_ts_script_uses_ball_behaviour")
		ball.queue_free()

	if not _reference_manifest.is_empty():
		_validate_reference_manifest(scene, camera, light)
	else:
		_check(_node_position_close(scene, "BallSpawnPoint", Vector3(2.95, 1.87, 0.0), 0.25), "basketball_spawn_position")
		_check(_node_position_close(scene, "PrescoreTrigger", Vector3(5.69, 3.056, 0.0), 0.25), "basketball_prescore_position")
		_check(_node_position_close(scene, "ScoredTrigger", Vector3(5.69, 2.707, 0.0), 0.25), "basketball_scored_position")

	scene.queue_free()
	await process_frame
	_finish()


func _validate_reference_manifest(scene: Node, camera: Camera3D, light: DirectionalLight3D) -> void:
	var reference_scene: Dictionary = _reference_manifest.get("scene", {})
	var reference_ball: Dictionary = _reference_manifest.get("ball", {})
	var reference_camera: Dictionary = reference_scene.get("camera", {})
	var reference_light: Dictionary = reference_scene.get("directionalLight", {})
	var reference_content: Dictionary = reference_scene.get("content", {})
	var reference_spawn: Dictionary = reference_scene.get("ballSpawnPoint", {})
	var reference_prescore: Dictionary = reference_scene.get("prescoreTrigger", {})
	var reference_scored: Dictionary = reference_scene.get("scoredTrigger", {})
	var reference_settings: Dictionary = _reference_manifest.get("projectSettings", {})
	var reference_player: Dictionary = reference_settings.get("player", {})
	var reference_time: Dictionary = reference_settings.get("time", {})
	var reference_physics: Dictionary = reference_settings.get("physics", {})

	if camera != null:
		_check(_vector3_close(camera.global_position, _dict_vector3(reference_camera.get("position", {})), 0.35), "basketball_camera_position_matches_reference")
		_check(absf(camera.fov - float(reference_camera.get("fov", 0.0))) < 0.1, "basketball_camera_fov_matches_reference")
		_check(absf(camera.near - float(reference_camera.get("nearClipPlane", 0.0))) < 0.001, "basketball_camera_near_matches_reference")
		_check(absf(camera.far - float(reference_camera.get("farClipPlane", 0.0))) < 0.001, "basketball_camera_far_matches_reference")
	if light != null:
		_check(light.visible == bool(reference_light.get("enabled", false)), "basketball_directional_light_visibility_matches_reference")
		_check(absf(light.light_energy - float(reference_light.get("intensity", 0.0))) < 0.001, "basketball_directional_light_intensity_matches_reference")
		_check(_color_close(light.light_color, _dict_color(reference_light.get("color", {}))), "basketball_directional_light_color_matches_reference")
		_check(light.shadow_enabled == (int(reference_light.get("shadowType", 0)) > 0), "basketball_directional_light_shadow_enabled_matches_reference")
	_check(int(ProjectSettings.get_setting("display/window/size/viewport_width", 0)) == int(reference_player.get("defaultScreenWidthWeb", -1)), "basketball_project_viewport_width_matches_unity_web")
	_check(int(ProjectSettings.get_setting("display/window/size/viewport_height", 0)) == int(reference_player.get("defaultScreenHeightWeb", -1)), "basketball_project_viewport_height_matches_unity_web")
	var expected_ticks := int(round(1.0 / float(reference_time.get("fixedTimestep", 0.02))))
	_check(int(ProjectSettings.get_setting("physics/common/physics_ticks_per_second", 60)) == expected_ticks, "basketball_project_fixed_timestep_matches_reference")
	_check(_vector3_close(ProjectSettings.get_setting("physics/3d/default_gravity_vector", Vector3.DOWN), _dict_vector3(reference_physics.get("gravity", {})).normalized(), 0.001), "basketball_project_gravity_direction_matches_reference")
	_check(absf(float(ProjectSettings.get_setting("physics/3d/default_gravity", 0.0)) - absf(_dict_vector3(reference_physics.get("gravity", {})).y)) < 0.001, "basketball_project_gravity_magnitude_matches_reference")
	_check(_vector3_close(_visual_asset_scale(scene.get_node_or_null("BasketballCourtAsset")), _dict_vector3(reference_content.get("scale", {})), 0.01), "basketball_visual_court_uses_unity_content_scale")
	_check(_vector3_close(_visual_asset_scale(scene.get_node_or_null("BasketballStandAsset")), _dict_vector3(reference_content.get("scale", {})), 0.01), "basketball_visual_stand_uses_unity_content_scale")
	_check(_node_position_close(scene, "BallSpawnPoint", _dict_vector3(reference_spawn.get("position", {})), 0.25), "basketball_spawn_position_matches_reference")
	_check(_node_position_close(scene, "PrescoreTrigger", _dict_vector3(reference_prescore.get("position", {})), 0.25), "basketball_prescore_position_matches_reference")
	_check(_node_position_close(scene, "ScoredTrigger", _dict_vector3(reference_scored.get("position", {})), 0.25), "basketball_scored_position_matches_reference")
	_check(absf(float(reference_ball.get("mass", 0.0)) - 1.0) < 0.01, "basketball_ball_mass_reference_matches_scene")
	_check(absf(float(reference_ball.get("effectiveRadius", 0.0)) - 0.15) < 0.02, "basketball_ball_radius_reference_matches_scene")


func _check(condition: bool, name: String) -> void:
	if condition:
		print("[PASS] ", name)
	else:
		print("[FAIL] ", name)
		_failures.append(name)


func _trigger_has_collision(scene: Node, node_name: String) -> bool:
	var area := scene.get_node_or_null(node_name) as Area3D
	if area == null or not area.monitoring or not area.monitorable:
		return false
	var collision := area.get_node_or_null("CollisionShape3D") as CollisionShape3D
	return collision != null and collision.shape != null


func _node_position_close(scene: Node, node_name: String, expected: Vector3, tolerance: float) -> bool:
	var node := scene.get_node_or_null(node_name) as Node3D
	return node != null and node.global_position.distance_to(expected) <= tolerance


func _color_close(actual: Color, expected: Color, tolerance: float = 0.01) -> bool:
	return (
		absf(actual.r - expected.r) < tolerance
		and absf(actual.g - expected.g) < tolerance
		and absf(actual.b - expected.b) < tolerance
		and absf(actual.a - expected.a) < tolerance
	)


func _screen_point_in_rect(point: Vector2, viewport_size: Vector2, min_ratio: Vector2, max_ratio: Vector2) -> bool:
	return (
		point.x >= viewport_size.x * min_ratio.x
		and point.y >= viewport_size.y * min_ratio.y
		and point.x <= viewport_size.x * max_ratio.x
		and point.y <= viewport_size.y * max_ratio.y
	)


func _vector3_close(actual: Variant, expected: Vector3, tolerance: float) -> bool:
	if not actual is Vector3:
		return false
	return (actual as Vector3).distance_to(expected) <= tolerance


func _load_reference_manifest() -> Dictionary:
	var manifest_path := OS.get_environment("JSBRADGE_BASKETBALL_REFERENCE_MANIFEST")
	if manifest_path.strip_edges() == "":
		return {}
	if not FileAccess.file_exists(manifest_path):
		_check(false, "basketball_reference_manifest_file_exists")
		push_error("Basketball reference manifest does not exist: %s" % manifest_path)
		return {}
	var content := FileAccess.get_file_as_string(manifest_path)
	var parsed = JSON.parse_string(content)
	if not (parsed is Dictionary):
		_check(false, "basketball_reference_manifest_json_parses")
		push_error("Basketball reference manifest must parse to a Dictionary: %s" % manifest_path)
		return {}
	var manifest := parsed as Dictionary
	if not _reference_manifest_has_required_fields(manifest):
		_check(false, "basketball_reference_manifest_has_required_fields")
		push_error("Basketball reference manifest is missing required scene/ball fields: %s" % manifest_path)
		return {}
	_check(true, "basketball_reference_manifest_file_exists")
	_check(true, "basketball_reference_manifest_json_parses")
	_check(true, "basketball_reference_manifest_has_required_fields")
	return manifest


func _dict_vector3(value: Variant) -> Vector3:
	if value is Dictionary:
		return Vector3(float(value.get("x", 0.0)), float(value.get("y", 0.0)), float(value.get("z", 0.0)))
	return Vector3.ZERO


func _dict_color(value: Variant) -> Color:
	if value is Dictionary:
		return Color(float(value.get("r", 0.0)), float(value.get("g", 0.0)), float(value.get("b", 0.0)), float(value.get("a", 1.0)))
	return Color.BLACK


func _reference_manifest_has_required_fields(manifest: Dictionary) -> bool:
	if not manifest.has("scene") or not (manifest.get("scene") is Dictionary):
		return false
	if not manifest.has("ball") or not (manifest.get("ball") is Dictionary):
		return false
	if not manifest.has("projectSettings") or not (manifest.get("projectSettings") is Dictionary):
		return false
	var scene: Dictionary = manifest.get("scene", {})
	if not (scene.get("camera") is Dictionary):
		return false
	if not (scene.get("directionalLight") is Dictionary):
		return false
	if not (scene.get("ballSpawnPoint") is Dictionary):
		return false
	if not (scene.get("prescoreTrigger") is Dictionary):
		return false
	if not (scene.get("scoredTrigger") is Dictionary):
		return false
	var camera: Dictionary = scene.get("camera", {})
	var ball: Dictionary = manifest.get("ball", {})
	var settings: Dictionary = manifest.get("projectSettings", {})
	return (
		camera.has("position")
		and camera.has("fov")
		and _is_number(camera.get("fov"))
		and camera.has("nearClipPlane")
		and camera.has("farClipPlane")
		and ball.has("mass")
		and ball.has("effectiveRadius")
		and settings.has("player")
		and settings.has("time")
		and settings.has("physics")
	)


func _is_number(value: Variant) -> bool:
	return typeof(value) == TYPE_INT or typeof(value) == TYPE_FLOAT


func _has_visible_mesh(node: Node) -> bool:
	if node == null:
		return false
	if node is MeshInstance3D and (node as MeshInstance3D).is_visible_in_tree() and (node as MeshInstance3D).mesh != null:
		return true
	for child in node.get_children():
		if _has_visible_mesh(child):
			return true
	return false


func _static_court_mesh_uses_unity_texture(court_asset: Node) -> bool:
	var court_mesh := _find_mesh_instance(court_asset, "Court")
	if court_mesh == null:
		return false
	var material := court_mesh.get_active_material(0)
	var texture := _unity_court_material_texture(material)
	return texture != null and texture.resource_path.ends_with("12_unity_runtime.png")


func _static_court_material_matches_unity_standard(court_asset: Node) -> bool:
	var court_mesh := _find_mesh_instance(court_asset, "Court")
	if court_mesh == null:
		return false
	var material := court_mesh.get_active_material(0)
	return _unity_court_material_matches(material, UNITY_STANDARD_GAMMA_TEXTURE_COMPENSATION, "12_unity_runtime.png")


func _unity_imported_materials_match(scene: Node, color_scale: Color = Color.WHITE) -> bool:
	return (
		_material_surface_matches(scene, "BasketballCourtAsset/Base", 0, _scaled_color(Color(1.0, 0.846943, 0.598409, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Base", 1, _scaled_color(Color(0.325026, 0.365848, 0.388279, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Base", 2, _scaled_color(Color(0.707979, 0.700103, 0.719808, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Base", 3, _scaled_color(Color(0.425902, 0.410818, 0.414585, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Base", 4, _scaled_color(Color(0.637364, 0.598409, 0.590642, 1.0), color_scale), 0.4)
		and _material_surface_matches(scene, "BasketballCourtAsset/Benches", 0, _scaled_color(Color(0.931266, 0.771248, 0.532674, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Benches", 1, _scaled_color(Color(0.184088, 0.201764, 0.223147, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Dust_Bin", 0, _scaled_color(Color(0.803047, 0.751428, 0.688302, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Light Pillars", 0, _scaled_color(Color(0.49622, 0.469632, 0.445808, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballCourtAsset/Mesh_Bars", 0, _scaled_color(Color(0.637364, 0.598409, 0.590642, 1.0), color_scale), 0.4)
		and _material_surface_matches(scene, "BasketballStandAsset/Basketball_Stand", 0, _scaled_color(Color(0.551941, 0.49814, 0.494315, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballStandAsset/Basketball_Stand", 1, _scaled_color(Color(0.903545, 0.903545, 0.903545, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballStandAsset/Basketball_Stand", 2, _scaled_color(Color(0.610074, 0.365848, 0.332418, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballStandAsset/Basketball_Stand", 3, _scaled_color(Color(0.184088, 0.201764, 0.223147, 1.0), color_scale), 0.5)
		and _material_surface_matches(scene, "BasketballStandAsset/Basketball_Net", 0, _scaled_color(Color(0.903545, 0.903545, 0.903545, 1.0), color_scale), 0.5)
	)


func _scaled_color(color: Color, scale: Color) -> Color:
	return Color(color.r * scale.r, color.g * scale.g, color.b * scale.b, color.a)


func _material_surface_matches(scene: Node, node_path: String, surface_index: int, expected_color: Color, expected_roughness: float) -> bool:
	var mesh := scene.get_node_or_null(node_path) as MeshInstance3D
	if mesh == null:
		return false
	var material := mesh.get_active_material(surface_index)
	if not (material is StandardMaterial3D):
		return false
	var standard_material := material as StandardMaterial3D
	return (
		_color_close(standard_material.albedo_color, expected_color, 0.002)
		and absf(standard_material.roughness - expected_roughness) < 0.002
		and absf(standard_material.metallic - 0.0) < 0.001
		and not standard_material.vertex_color_use_as_albedo
	)


func _unity_court_material_matches(material: Material, expected_color: Color, expected_texture_suffix: String = "") -> bool:
	if not (material is StandardMaterial3D):
		return false
	var standard_material := material as StandardMaterial3D
	if not _color_close(standard_material.albedo_color, expected_color, 0.002):
		return false
	if int(standard_material.diffuse_mode) != UNITY_STANDARD_COMPAT_DIFFUSE_MODE:
		return false
	if absf(standard_material.roughness - UNITY_STANDARD_COMPAT_ROUGHNESS) > 0.002:
		return false
	if absf(standard_material.metallic - UNITY_STANDARD_COMPAT_METALLIC) > 0.001:
		return false
	if absf(standard_material.metallic_specular - UNITY_STANDARD_COMPAT_SPECULAR) > 0.001:
		return false
	if expected_texture_suffix != "":
		var texture := _unity_court_material_texture(material)
		if texture == null or not texture.resource_path.ends_with(expected_texture_suffix):
			return false
	return true


func _unity_court_material_texture(material: Material) -> Texture2D:
	if not (material is StandardMaterial3D):
		return null
	return (material as StandardMaterial3D).albedo_texture


func _visual_asset_scale(node: Node) -> Vector3:
	if node is Node3D:
		return (node as Node3D).scale
	return Vector3.ZERO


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


func _finish() -> void:
	if _failures.is_empty():
		print("Godot Puerts Basketball migration headless validation passed.")
		quit(0)
	else:
		push_error("Godot Puerts Basketball migration headless validation failed: %s" % ", ".join(_failures))
		quit(1)
