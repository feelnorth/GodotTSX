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
	var packed_scene := load("res://scenes/basketball/basketball_demo.tscn") as PackedScene
	_check(packed_scene != null, "basketball_scene_loads")
	_check(int(ProjectSettings.get_setting("rendering/anti_aliasing/quality/msaa_3d", 0)) == int(Viewport.MSAA_8X), "basketball_project_msaa_matches_unity_editor_reference")
	if packed_scene == null:
		_finish()
		return

	var scene := packed_scene.instantiate()
	_check(_static_court_mesh_uses_unity_texture(scene.get_node_or_null("BasketballCourtAsset")), "basketball_editor_static_court_uses_unity_texture")
	_check(_static_court_material_matches_unity_standard(scene.get_node_or_null("BasketballCourtAsset")), "basketball_editor_static_court_material_matches_unity_standard")
	_check(_unity_imported_materials_match(scene, Color(0.8645, 0.8645, 0.836, 1.0)), "basketball_editor_static_imported_materials_match_unity_renderer_report")
	var static_light := scene.get_node_or_null("DirectionalLight3D") as DirectionalLight3D
	_check(static_light != null, "basketball_editor_static_directional_light_exists")
	if static_light != null:
		_check(static_light.visible, "basketball_editor_static_directional_light_visible")
		_check(absf(static_light.light_energy - 1.0) < 0.001, "basketball_editor_static_directional_light_intensity")
		_check(static_light.shadow_enabled, "basketball_editor_static_directional_light_shadow_enabled")
		_check(absf(static_light.shadow_bias - 0.05) < 0.001, "basketball_editor_static_directional_light_shadow_bias")
		_check(absf(static_light.shadow_normal_bias - 0.4) < 0.001, "basketball_editor_static_directional_light_shadow_normal_bias")
		_check(absf(static_light.shadow_blur - 0.25) < 0.001, "basketball_editor_static_directional_light_shadow_blur")
		_check(absf(static_light.shadow_opacity - 0.83) < 0.001, "basketball_editor_static_directional_light_shadow_opacity")
		_check(absf(static_light.light_angular_distance - 0.8) < 0.001, "basketball_editor_static_directional_light_angular_distance")
		_check(absf(static_light.directional_shadow_max_distance - 65.0) < 0.001, "basketball_editor_static_directional_shadow_distance")
	var static_world := scene.get_node_or_null("UnityParityWorldEnvironment") as WorldEnvironment
	_check(static_world != null, "basketball_editor_static_world_environment_exists")
	if static_world != null:
		var static_environment := static_world.environment
		_check(static_environment != null, "basketball_editor_static_world_environment_resource_exists")
		if static_environment != null:
			_check(static_environment.background_mode == Environment.BG_COLOR, "basketball_editor_static_world_uses_unity_default_skybox_color_sample")
			_check(_color_close(static_environment.background_color, Color(0.411765, 0.384314, 0.360784, 1.0)), "basketball_editor_static_background_matches_unity_frame_sample")
			_check(static_environment.ambient_light_source == Environment.AMBIENT_SOURCE_COLOR, "basketball_editor_static_ambient_uses_unity_probe_color")
			_check(_color_close(static_environment.ambient_light_color, Color(0.118220739, 0.190076739, 0.340963334, 1.0)), "basketball_editor_static_ambient_probe_floor_color")
	root.add_child(scene)
	if OS.get_environment("JSBRADGE_BASKETBALL_EDITOR_TS_HOST_VALIDATION") == "1":
		_check(bool(scene.get("editor_ts_first_enabled")), "basketball_editor_ts_first_enabled_from_env")
		var pre_ts_start_state = scene.get_game_state() if scene.has_method("get_game_state") else {}
		_check(pre_ts_start_state.get("hasBall") == false, "basketball_editor_ts_host_no_gdscript_ball_before_ts_start")
	await process_frame
	_reference_manifest_required = OS.get_environment("JSBRADGE_BASKETBALL_REFERENCE_MANIFEST").strip_edges() != ""
	_reference_manifest = _load_reference_manifest()
	if _reference_manifest_required:
		_check(not _reference_manifest.is_empty(), "basketball_reference_manifest_loaded")

	var bridge := scene.get_node_or_null("BridgeRuntime")
	var behaviour_host := scene.get_node_or_null("JSGameManagerHost")
	var editor_host_client := scene.get_node_or_null("EditorTsHostClient")
	var court_asset := scene.get_node_or_null("BasketballCourtAsset")
	var stand_asset := scene.get_node_or_null("BasketballStandAsset")
	var manager := scene
	var editor_ts_host_validation := OS.get_environment("JSBRADGE_BASKETBALL_EDITOR_TS_HOST_VALIDATION") == "1"
	_check(bridge != null, "basketball_bridge_runtime_exists")
	_check(behaviour_host != null, "basketball_js_behaviour_host_exists")
	_check(editor_host_client != null, "basketball_editor_ts_host_client_exists")
	if editor_host_client != null and editor_host_client.has_method("get_snapshot"):
		var editor_host_snapshot: Dictionary = editor_host_client.get_snapshot()
		_check(editor_host_snapshot.has("connected"), "basketball_editor_ts_host_snapshot_has_connected")
		if not editor_ts_host_validation and editor_host_snapshot.has("connected") and not bool(editor_host_snapshot.get("connected", false)):
			_check(behaviour_host != null and not bool(behaviour_host.get("editor_ts_host_required")), "basketball_editor_ts_host_disconnected_not_required")
	if editor_ts_host_validation:
		_check(behaviour_host != null and bool(behaviour_host.get("editor_ts_host_required")), "basketball_editor_ts_host_required")
		for frame in range(120):
			await process_frame
			if editor_host_client != null and editor_host_client.has_method("get_snapshot"):
				var connected_snapshot: Dictionary = editor_host_client.get_snapshot()
				if bool(connected_snapshot.get("connected", false)):
					break
		var final_editor_host_snapshot: Dictionary = editor_host_client.get_snapshot() if editor_host_client != null and editor_host_client.has_method("get_snapshot") else {}
		_check(bool(final_editor_host_snapshot.get("connected", false)), "basketball_editor_ts_host_connected")
		for frame in range(180):
			await process_frame
			var pending_ts_snapshot: Dictionary = editor_host_client.get_snapshot() if editor_host_client != null and editor_host_client.has_method("get_snapshot") else {}
			if _snapshot_has_runtime_log(pending_ts_snapshot, "basketball-ts-ball-spawned"):
				break
		var editor_ts_snapshot: Dictionary = editor_host_client.get_snapshot() if editor_host_client != null and editor_host_client.has_method("get_snapshot") else {}
		_check(_snapshot_has_runtime_log(editor_ts_snapshot, "basketball-ts-ball-spawned"), "basketball_editor_ts_host_ts_ball_spawned_event")
		var editor_ts_state = manager.get_game_state() if manager != null and manager.has_method("get_game_state") else {}
		_check(editor_ts_state.get("hasBall") == true, "basketball_editor_ts_host_ts_spawned_ball")
	_check(court_asset != null, "basketball_puerts_court_asset_instanced")
	_check(scene.get_node_or_null("UnityCourtTextureOverlay") == null, "basketball_visual_has_no_non_unity_court_texture_overlay")
	_check(stand_asset != null, "basketball_puerts_stand_asset_instanced")
	var render_profile = manager.get_render_profile_snapshot() if manager.has_method("get_render_profile_snapshot") else {}
	_check(render_profile.get("meshInstanceCount", 0) >= 2, "basketball_render_profile_meshes_present")
	_check(render_profile.get("shadowCastingDisabled", true) == false, "basketball_local_parity_keeps_unity_shadows")
	_check(render_profile.get("lightsDisabled", true) == false, "basketball_local_parity_keeps_unity_light")
	_check(render_profile.get("visualProfile", "") == "unity-parity-local", "basketball_visual_profile_unity_parity_local")
	_check(render_profile.get("assetMaterialOverrideCount", -1) == 0, "basketball_visual_profile_preserves_imported_materials")
	_check(render_profile.get("courtTextureApplied", false) == true, "basketball_visual_profile_applies_unity_court_texture")
	_check(render_profile.get("cameraClearFlags", "") == "Skybox", "basketball_visual_profile_uses_unity_camera_skybox_clear_flags")
	_check(render_profile.get("skyboxMaterial", "") == "Default-Skybox", "basketball_visual_profile_uses_unity_default_skybox")
	_check(_color_close(render_profile.get("skyboxBackgroundColor", Color.BLACK), Color(0.411765, 0.384314, 0.360784, 1.0)), "basketball_visual_profile_uses_unity_skybox_frame_color")
	_check(render_profile.get("ambientLightSource", "") == "UnityAmbientProbe", "basketball_visual_profile_uses_unity_ambient_probe")
	_check(_color_close(render_profile.get("ambientProbeFloorColor", Color.BLACK), Color(0.118220739, 0.190076739, 0.340963334, 1.0)), "basketball_visual_profile_uses_unity_probe_floor_color")
	_check(_court_mesh_uses_unity_texture(court_asset), "basketball_visual_court_mesh_uses_unity_texture")
	_check(_court_mesh_uses_unity_standard_gamma_compensation(court_asset), "basketball_visual_court_uses_unity_standard_gamma_compensation")
	_check(_color_close(render_profile.get("untexturedMaterialCompensationScale", Color.WHITE), Color(0.8645, 0.8645, 0.836, 1.0), 0.002), "basketball_visual_profile_untextured_material_compensation_scale")
	_check(int(render_profile.get("untexturedMaterialCompensationSurfaceCount", 0)) > 0, "basketball_visual_profile_untextured_material_compensation_applied")
	_check(_unity_imported_materials_match(scene, Color(0.8645, 0.8645, 0.836, 1.0)), "basketball_visual_imported_materials_match_unity_renderer_report")
	_check(_count_unity_mesh_colliders(scene) >= 3, "basketball_visual_has_unity_mesh_colliders")
	_check(render_profile.get("usesGodot3DRenderer", false) == true, "basketball_render_profile_godot_3d")
	_check(_has_visible_mesh(court_asset), "basketball_parity_court_has_visible_mesh")
	_check(_has_visible_mesh(stand_asset), "basketball_parity_stand_has_visible_mesh")
	var camera := scene.get_node_or_null("Camera3D") as Camera3D
	_check(camera != null, "basketball_direct_camera_exists")
	if camera != null:
		var camera_forward := -camera.global_transform.basis.z.normalized()
		var to_play_area := (Vector3(5.69, 2.8, 0.0) - camera.global_position).normalized()
		_check(camera_forward.dot(to_play_area) > 0.85, "basketball_direct_camera_faces_play_area")
	_check(manager.has_method("get_commercial_scene_snapshot"), "basketball_commercial_snapshot_method_exists")
	var commercial_snapshot = manager.get_commercial_scene_snapshot() if manager.has_method("get_commercial_scene_snapshot") else {}
	_check(commercial_snapshot.get("profile") == "basketball-commercial", "basketball_commercial_snapshot_profile")
	_check(commercial_snapshot.get("godotOwnsSceneAndPhysics") == true, "basketball_commercial_godot_owns_scene")
	_check(commercial_snapshot.get("directVisualOverlayVisible") == false, "basketball_commercial_overlay_hidden")
	_check(commercial_snapshot.get("wechatCanvasFallbackAllowed") == false, "basketball_commercial_canvas_fallback_forbidden")
	_check(commercial_snapshot.get("courtAssetPresent") == true, "basketball_commercial_court_asset_present")
	_check(commercial_snapshot.get("standAssetPresent") == true, "basketball_commercial_stand_asset_present")
	var camera_snapshot: Dictionary = commercial_snapshot.get("camera", {})
	var spawn_snapshot: Dictionary = commercial_snapshot.get("ballSpawnPoint", {})
	var prescore_snapshot: Dictionary = commercial_snapshot.get("prescoreTrigger", {})
	var scored_snapshot: Dictionary = commercial_snapshot.get("scoredTrigger", {})
	var ball_snapshot: Dictionary = commercial_snapshot.get("ball", {})
	_check(ball_snapshot.get("present") == true, "basketball_parity_ball_present_for_first_frame")
	_check(_color_close(ball_snapshot.get("meshColor", Color.BLACK), Color.WHITE), "basketball_parity_ball_uses_unity_default_white")
	if not _reference_manifest.is_empty():
		var reference_scene: Dictionary = _reference_manifest.get("scene", {})
		var reference_ball: Dictionary = _reference_manifest.get("ball", {})
		var reference_camera: Dictionary = reference_scene.get("camera", {})
		var reference_light: Dictionary = reference_scene.get("directionalLight", {})
		var reference_content: Dictionary = reference_scene.get("content", {})
		var reference_court_asset: Dictionary = reference_scene.get("courtAsset", {})
		var reference_spawn: Dictionary = reference_scene.get("ballSpawnPoint", {})
		var reference_prescore: Dictionary = reference_scene.get("prescoreTrigger", {})
		var reference_scored: Dictionary = reference_scene.get("scoredTrigger", {})
		var reference_skybox: Dictionary = reference_scene.get("renderSettings", {}).get("skyboxMaterial", {})
		var reference_settings: Dictionary = _reference_manifest.get("projectSettings", {})
		var reference_player: Dictionary = reference_settings.get("player", {})
		var reference_time: Dictionary = reference_settings.get("time", {})
		var reference_physics: Dictionary = reference_settings.get("physics", {})
		var reference_quality: Dictionary = reference_settings.get("quality", {})
		_check(render_profile.get("cameraClearFlags", "") == reference_camera.get("clearFlagsName", ""), "basketball_visual_profile_camera_clear_flags_matches_reference")
		_check(render_profile.get("skyboxMaterial", "") == reference_skybox.get("name", ""), "basketball_visual_profile_skybox_material_matches_reference")
		_check(render_profile.get("ambientMode", -1) == int(reference_scene.get("renderSettings", {}).get("ambientMode", -999)), "basketball_visual_profile_ambient_mode_matches_reference")
		_check(_vector3_close(camera_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_camera.get("position", {})), 0.35), "basketball_commercial_camera_position_matches_reference")
		_check(_vector3_close(camera_snapshot.get("unityEulerHint", Vector3.ZERO), _dict_vector3(reference_camera.get("eulerHint", {})), 0.01), "basketball_commercial_camera_unity_euler_hint_recorded")
		_check(_quaternion_close(camera_snapshot.get("unityRotation", Quaternion.IDENTITY), _dict_quaternion(reference_camera.get("rotation", {})), 0.0001), "basketball_commercial_camera_unity_rotation_recorded")
		_check(absf(float(camera_snapshot.get("unityFovHint", 0.0)) - float(reference_camera.get("fov", 0.0))) < 0.1, "basketball_commercial_camera_unity_fov_hint_recorded")
		var camera_has_numeric_fov := camera_snapshot.has("fov") and _is_number(camera_snapshot.get("fov"))
		_check(camera_has_numeric_fov, "basketball_commercial_camera_fov_present")
		_check(camera_has_numeric_fov and absf(float(camera_snapshot.get("fov")) - float(reference_camera.get("fov", 0.0))) < 0.1, "basketball_commercial_camera_fov_matches_reference")
		if camera != null:
			_check(absf(camera.near - float(reference_camera.get("nearClipPlane", 0.0))) < 0.001, "basketball_commercial_camera_near_matches_reference")
			_check(absf(camera.far - float(reference_camera.get("farClipPlane", 0.0))) < 0.001, "basketball_commercial_camera_far_matches_reference")
			_check(camera.projection == Camera3D.PROJECTION_PERSPECTIVE, "basketball_commercial_camera_projection_matches_reference")
			_check(_basis_close(camera.global_transform.basis, _unity_basis(_dict_quaternion(reference_camera.get("rotation", {}))), 0.001), "basketball_commercial_camera_basis_matches_unity_quaternion")
		_check(int(ProjectSettings.get_setting("display/window/size/viewport_width", 0)) == int(reference_player.get("defaultScreenWidthWeb", -1)), "basketball_project_viewport_width_matches_unity_web")
		_check(int(ProjectSettings.get_setting("display/window/size/viewport_height", 0)) == int(reference_player.get("defaultScreenHeightWeb", -1)), "basketball_project_viewport_height_matches_unity_web")
		var expected_ticks := int(round(1.0 / float(reference_time.get("fixedTimestep", 0.02))))
		_check(int(ProjectSettings.get_setting("physics/common/physics_ticks_per_second", 60)) == expected_ticks, "basketball_project_fixed_timestep_matches_reference")
		_check(_vector3_close(ProjectSettings.get_setting("physics/3d/default_gravity_vector", Vector3.DOWN), _dict_vector3(reference_physics.get("gravity", {})).normalized(), 0.001), "basketball_project_gravity_direction_matches_reference")
		_check(absf(float(ProjectSettings.get_setting("physics/3d/default_gravity", 0.0)) - absf(_dict_vector3(reference_physics.get("gravity", {})).y)) < 0.001, "basketball_project_gravity_magnitude_matches_reference")
		var light := scene.get_node_or_null("DirectionalLight3D") as DirectionalLight3D
		_check(light != null, "basketball_directional_light_exists")
		if light != null:
			_check(light.visible == bool(reference_light.get("enabled", false)), "basketball_directional_light_visibility_matches_reference")
			_check(absf(float(light.get_meta("unity_intensity", -1.0)) - float(reference_light.get("intensity", 0.0))) < 0.001, "basketball_directional_light_unity_intensity_recorded")
			_check(absf(light.light_energy - float(reference_light.get("intensity", 0.0))) < 0.001, "basketball_directional_light_intensity_matches_reference")
			_check(_color_close(light.light_color, _dict_color(reference_light.get("color", {}))), "basketball_directional_light_color_matches_reference")
			_check(light.shadow_enabled == (int(reference_light.get("shadowType", 0)) > 0), "basketball_directional_light_shadow_enabled_matches_reference")
			_check(_vector3_close(light.global_position, _dict_vector3(reference_light.get("position", {})), 0.001), "basketball_directional_light_position_matches_reference")
			_check(_basis_close(light.global_transform.basis, _unity_basis(_dict_quaternion(reference_light.get("rotation", {}))), 0.001), "basketball_directional_light_rotation_matches_reference")
			_check(absf(light.shadow_bias - float(reference_light.get("shadowBias", 0.0))) < 0.001, "basketball_directional_light_shadow_bias_matches_reference")
			_check(absf(light.shadow_normal_bias - float(reference_light.get("shadowNormalBias", 0.0))) < 0.001, "basketball_directional_light_shadow_normal_bias_matches_reference")
			_check(absf(light.shadow_blur - 0.25) < 0.001, "basketball_directional_light_shadow_blur_matches_unity_soft_shadow_probe")
			_check(absf(light.shadow_opacity - 0.83) < 0.001, "basketball_directional_light_shadow_opacity_matches_unity_soft_shadow_probe")
			_check(absf(light.light_angular_distance - 0.8) < 0.001, "basketball_directional_light_angular_distance_matches_unity_soft_shadow_probe")
			_check(absf(light.directional_shadow_max_distance - 65.0) < 0.001, "basketball_directional_shadow_distance_matches_unity_soft_shadow_probe")
			var webgl_quality_index := int(reference_quality.get("perPlatformDefaultQuality", {}).get("WebGL", -1))
			var quality_profiles: Array = reference_quality.get("profiles", [])
			var webgl_quality: Dictionary = quality_profiles[webgl_quality_index] if webgl_quality_index >= 0 and webgl_quality_index < quality_profiles.size() else {}
			_check(int(ProjectSettings.get_setting("rendering/lights_and_shadows/directional_shadow/size", 0)) >= _unity_shadow_resolution_min_size(int(webgl_quality.get("shadowResolution", 0))), "basketball_directional_shadow_resolution_matches_unity_web_quality")
		_check(_color_close(render_profile.get("cameraBackgroundColor", Color.BLACK), _dict_color(reference_camera.get("backgroundColor", {}))), "basketball_local_parity_uses_unity_camera_background")
		_check(_vector3_close(_visual_asset_scale(scene.get_node_or_null("BasketballCourtAsset")), _dict_vector3(reference_content.get("scale", {})), 0.01), "basketball_visual_court_uses_unity_content_scale")
		_check(_court_mesh_matches_unity_material(court_asset, reference_court_asset), "basketball_visual_court_material_matches_reference")
		_check(_vector3_close(_visual_asset_scale(scene.get_node_or_null("BasketballStandAsset")), _dict_vector3(reference_content.get("scale", {})), 0.01), "basketball_visual_stand_uses_unity_content_scale")
		_check(_vector3_close(_visual_asset_position(scene.get_node_or_null("BasketballCourtAsset")), Vector3.ZERO, 0.01), "basketball_visual_court_uses_unity_content_origin")
		_check(_vector3_close(_visual_asset_position(scene.get_node_or_null("BasketballStandAsset")), Vector3.ZERO, 0.01), "basketball_visual_stand_uses_unity_content_origin")
		_check(_visual_mesh_center_x_matches(scene.get_node_or_null("BasketballStandAsset"), "Basketball_Net", _dict_vector3(reference_scored.get("position", {})).x, 0.2), "basketball_visual_net_aligns_with_unity_score_x")
		_check(_visual_mesh_center_z_matches(scene.get_node_or_null("BasketballStandAsset"), "Basketball_Net", _dict_vector3(reference_scored.get("position", {})).z, 0.2), "basketball_visual_net_aligns_with_unity_score_z")
		_check(_vector3_close(spawn_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_spawn.get("position", {})), 0.25), "basketball_commercial_spawn_position_matches_reference")
		_check(_vector3_close(prescore_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_prescore.get("position", {})), 0.25), "basketball_commercial_prescore_position_matches_reference")
		_check(_vector3_close(scored_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_scored.get("position", {})), 0.25), "basketball_commercial_scored_position_matches_reference")
		_check(_vector3_close(prescore_snapshot.get("size", Vector3.ZERO), _dict_vector3(reference_prescore.get("size", {})), 0.05), "basketball_commercial_prescore_size_matches_reference")
		_check(_vector3_close(scored_snapshot.get("size", Vector3.ZERO), _dict_vector3(reference_scored.get("size", {})), 0.05), "basketball_commercial_scored_size_matches_reference")
		_check(absf(float(ball_snapshot.get("mass", 0.0)) - float(reference_ball.get("mass", 0.0))) < 0.01, "basketball_commercial_ball_mass_matches_reference")
		_check(absf(float(ball_snapshot.get("radius", 0.0)) - float(reference_ball.get("effectiveRadius", 0.0))) < 0.02, "basketball_commercial_ball_radius_matches_reference")
	else:
		_check(_vector3_close(camera_snapshot.get("position", Vector3.ZERO), Vector3(-1.26, 10.76, -7.29), 0.35), "basketball_commercial_camera_position")
		_check(_vector3_close(spawn_snapshot.get("position", Vector3.ZERO), Vector3(2.95, 1.87, 0.0), 0.25), "basketball_commercial_spawn_position")
		_check(_vector3_close(prescore_snapshot.get("position", Vector3.ZERO), Vector3(5.69, 3.056, 0.0), 0.25), "basketball_commercial_prescore_position")
		_check(_vector3_close(scored_snapshot.get("position", Vector3.ZERO), Vector3(5.69, 2.707, 0.0), 0.25), "basketball_commercial_scored_position")
		_check(_vector3_close(prescore_snapshot.get("size", Vector3.ZERO), Vector3(0.7, 0.1, 0.7), 0.05), "basketball_commercial_prescore_size")
		_check(_vector3_close(scored_snapshot.get("size", Vector3.ZERO), Vector3(0.5, 0.1, 0.5), 0.05), "basketball_commercial_scored_size")
		_check(absf(float(ball_snapshot.get("mass", 0.0)) - 1.0) < 0.01, "basketball_commercial_ball_mass")
		_check(absf(float(ball_snapshot.get("radius", 0.0)) - 0.15) < 0.02, "basketball_commercial_ball_radius")
	_check(absf(float(ball_snapshot.get("bounce", 0.0)) - 0.8) < 0.05, "basketball_commercial_ball_bounce")
	_check(absf(float(ball_snapshot.get("friction", 0.0)) - 0.6) < 0.05, "basketball_commercial_ball_friction")
	_check(int(ProjectSettings.get_setting("rendering/limits/opengl/max_lights_per_object", 8)) <= 1, "basketball_render_profile_limits_lights_per_object")
	_check(int(ProjectSettings.get_setting("rendering/limits/opengl/max_renderable_lights", 32)) <= 1, "basketball_render_profile_limits_renderable_lights")
	_check(int(ProjectSettings.get_setting("rendering/limits/opengl/max_renderable_elements", 65536)) <= 256, "basketball_render_profile_limits_renderable_elements")
	_check(manager != null and manager.has_method("get_game_state"), "basketball_manager_script_exists")
	if bridge == null or manager == null or not manager.has_method("get_game_state"):
		_finish()
		return

	var initial_state = manager.get_game_state()
	_check(initial_state.get("hasBall") == true, "basketball_initial_ball_spawned")
	_check(initial_state.get("ballFrozen") == true, "basketball_initial_ball_frozen")
	if behaviour_host != null and behaviour_host.has_method("get_debug_events"):
		await process_frame
		await process_frame
		var behaviour_events: Array = behaviour_host.get_debug_events()
		_check(_has_event_type(behaviour_events, "godot.behaviour.start"), "basketball_js_behaviour_start_event")
		_check(_has_event_type(behaviour_events, "godot.behaviour.update"), "basketball_js_behaviour_update_event")
		behaviour_host.emit_trigger_enter(manager.get("current_ball"))
		var trigger_events: Array = behaviour_host.get_debug_events()
		_check(_has_event_type(trigger_events, "godot.behaviour.trigger_enter"), "basketball_js_behaviour_trigger_event")

	var get_manager = _api(bridge, "papi.node.get", {
		"path": "/root/BasketballDemo",
		"handle": "basketball_manager",
		"typeHint": "BasketballGameManager"
	})
	_check(get_manager.get("ok") == true, "basketball_papi_get_manager")

	var get_input = _api(bridge, "papi.singleton.get", {
		"name": "Input",
		"handle": "Input"
	})
	_check(get_input.get("ok") == true, "basketball_papi_input_singleton_get")
	var initial_touch_count = _api(bridge, "papi.object.call", {
		"target": "Input",
		"method": "get_touch_count",
		"args": []
	})
	_check(initial_touch_count.get("ok") == true and int(initial_touch_count.get("value", -1)) == 0, "basketball_papi_input_touch_count_initial_zero")
	var papi_mouse_down := InputEventMouseButton.new()
	papi_mouse_down.button_index = MOUSE_BUTTON_LEFT
	papi_mouse_down.pressed = true
	Input.parse_input_event(papi_mouse_down)
	await process_frame
	var mouse_button_down_result = _api(bridge, "papi.object.call", {
		"target": "Input",
		"method": "get_mouse_button_down",
		"args": [MOUSE_BUTTON_LEFT]
	})
	_check(mouse_button_down_result.get("ok") == true and bool(mouse_button_down_result.get("value", false)), "basketball_papi_input_mouse_button_down")
	var mouse_button_pressed_result = _api(bridge, "papi.object.call", {
		"target": "Input",
		"method": "get_mouse_button",
		"args": [MOUSE_BUTTON_LEFT]
	})
	_check(mouse_button_pressed_result.get("ok") == true and bool(mouse_button_pressed_result.get("value", false)), "basketball_papi_input_mouse_button_pressed")
	var papi_mouse_up := InputEventMouseButton.new()
	papi_mouse_up.button_index = MOUSE_BUTTON_LEFT
	papi_mouse_up.pressed = false
	Input.parse_input_event(papi_mouse_up)
	await process_frame
	var mouse_button_up_result = _api(bridge, "papi.object.call", {
		"target": "Input",
		"method": "get_mouse_button_up",
		"args": [MOUSE_BUTTON_LEFT]
	})
	_check(mouse_button_up_result.get("ok") == true and bool(mouse_button_up_result.get("value", false)), "basketball_papi_input_mouse_button_up")

	var spawn_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "spawn_ball",
		"args": []
	})
	_check(spawn_result.get("ok") == true, "basketball_papi_spawn_ball")
	_check(spawn_result.get("value", {}).get("__godotType") == "ObjectRef", "basketball_spawn_returns_object_ref")
	_check(String(spawn_result.get("value", {}).get("handle", "")) != "", "basketball_spawn_return_has_handle")
	var spawned_ball := manager.get("current_ball") as RigidBody3D
	_check(spawned_ball != null, "basketball_spawned_ball_exists")
	_check(spawned_ball != null and spawned_ball.get_node_or_null("JSBallBehaviourHost") != null, "basketball_spawned_ball_js_behaviour_host_exists")
	var ball_behaviour_host := spawned_ball.get_node_or_null("JSBallBehaviourHost") if spawned_ball != null else null
	var prescore := scene.get_node_or_null("PrescoreTrigger") as Area3D
	var scored := scene.get_node_or_null("ScoredTrigger") as Area3D
	_check(manager.has_method("record_prescore"), "basketball_manager_record_prescore_exists")
	_check(manager.has_method("record_score"), "basketball_manager_record_score_exists")
	var record_prescore_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_prescore",
		"args": [spawn_result.get("value")]
	})
	_check(record_prescore_result.get("ok") == true, "basketball_papi_service_record_prescore_callable_for_local_validation")
	var record_score_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_score",
		"args": [spawn_result.get("value")]
	})
	_check(record_score_result.get("ok") == true, "basketball_papi_service_record_score_callable_for_local_validation")
	_check(int(manager.get_game_state().get("score", 0)) >= 1, "basketball_papi_service_score_entry_increments_score_for_local_validation")
	var score_after_current_ball_score := int(manager.get_game_state().get("score", 0))
	manager.spawn_ball()
	var stale_prescore_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_prescore",
		"args": [spawn_result.get("value")]
	})
	_check(stale_prescore_result.get("ok") == true, "basketball_papi_service_stale_record_prescore_callable_for_local_validation")
	var stale_score_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_score",
		"args": [spawn_result.get("value")]
	})
	_check(stale_score_result.get("ok") == true, "basketball_papi_service_stale_record_score_callable_for_local_validation")
	_check(int(manager.get_game_state().get("score", -1)) == score_after_current_ball_score, "basketball_papi_stale_ball_does_not_score")
	spawned_ball = manager.get("current_ball") as RigidBody3D
	ball_behaviour_host = spawned_ball.get_node_or_null("JSBallBehaviourHost") if spawned_ball != null else null
	_check(ball_behaviour_host != null, "basketball_current_ball_js_behaviour_host_exists")
	if ball_behaviour_host != null and ball_behaviour_host.has_method("get_debug_events"):
		await process_frame
		await process_frame
		prescore = scene.get_node_or_null("PrescoreTrigger") as Area3D
		scored = scene.get_node_or_null("ScoredTrigger") as Area3D
		if prescore != null:
			prescore.body_entered.emit(spawned_ball)
		if scored != null:
			scored.body_entered.emit(spawned_ball)
		var ball_trigger_events: Array = ball_behaviour_host.get_debug_events()
		_check(_has_trigger_other_handle(ball_trigger_events, "prescore_trigger"), "basketball_ball_host_prescore_trigger_source_ref")
		_check(_has_trigger_other_handle(ball_trigger_events, "scored_trigger"), "basketball_ball_host_scored_trigger_source_ref")

	var shoot_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "shoot_ball",
		"args": [0.75]
	})
	_check(shoot_result.get("ok") == true, "basketball_papi_service_shoot_ball_callable_for_local_validation")

	var state_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "get_game_state",
		"args": []
	})
	_check(state_result.get("ok") == true, "basketball_papi_get_game_state")
	var state = state_result.get("value", {})
	_check(state.get("ballFrozen") == false, "basketball_papi_service_shoot_ball_unfreezes_ball_for_local_validation")
	_check(state.get("ballVelocity", {}).get("__godotType") == "Vector3", "basketball_papi_service_velocity_encoded")
	_check(float(state.get("ballVelocity", {}).get("y", 0.0)) > 3.0, "basketball_papi_service_velocity_power_applied")
	if not _reference_manifest.is_empty():
		var reference_velocity: Dictionary = _reference_manifest.get("gameplay", {}).get("velocityFormula", {})
		var expected_power0 := _dict_vector3(reference_velocity.get("power0", {}))
		var expected_power1 := _dict_vector3(reference_velocity.get("power1", {}))
		var expected_velocity := expected_power0.lerp(expected_power1, 0.75)
		var actual_velocity := Vector3(
			float(state.get("ballVelocity", {}).get("x", 0.0)),
			float(state.get("ballVelocity", {}).get("y", 0.0)),
			float(state.get("ballVelocity", {}).get("z", 0.0))
		)
		_check(_vector3_close(actual_velocity, expected_velocity, 0.001), "basketball_papi_service_shot_velocity_matches_puerts_formula")
	manager.set("editor_ts_first_enabled", true)
	manager.reset_game()
	var ts_first_snapshot = manager.get_commercial_scene_snapshot()
	_check(ts_first_snapshot.get("editorTsFirstEnabled") == true, "basketball_editor_ts_first_flag_enabled")
	_check(ts_first_snapshot.get("localGdscriptGameplayEnabled") == false, "basketball_editor_ts_first_disables_local_gdscript_gameplay")
	var ts_first_state = manager.get_game_state()
	_check(ts_first_state.get("hasBall") == false, "basketball_editor_ts_first_does_not_pre_spawn_gdscript_ball")
	var before_ts_first_input = manager.get_game_state()
	var mouse_down_ts_first := InputEventMouseButton.new()
	mouse_down_ts_first.button_index = MOUSE_BUTTON_LEFT
	mouse_down_ts_first.pressed = true
	Input.parse_input_event(mouse_down_ts_first)
	await process_frame
	var after_ts_first_input = manager.get_game_state()
	_check(after_ts_first_input.get("pressed") == before_ts_first_input.get("pressed"), "basketball_editor_ts_first_input_not_handled_by_gdscript")
	manager.set("editor_ts_first_enabled", false)
	manager.reset_game()
	var mouse_down := InputEventMouseButton.new()
	mouse_down.button_index = MOUSE_BUTTON_LEFT
	mouse_down.pressed = true
	Input.parse_input_event(mouse_down)
	await process_frame
	var input_pressed_state = manager.get_game_state()
	_check(input_pressed_state.get("pressed") == true, "basketball_engine_mouse_press_starts_charge")
	var mouse_up := InputEventMouseButton.new()
	mouse_up.button_index = MOUSE_BUTTON_LEFT
	mouse_up.pressed = false
	Input.parse_input_event(mouse_up)
	await process_frame
	var input_shot_state = manager.get_game_state()
	_check(input_shot_state.get("ballFrozen") == false, "basketball_engine_mouse_release_shoots_ball")
	_check(input_shot_state.get("ballVelocity") is Vector3 and (input_shot_state.get("ballVelocity") as Vector3).length() > 0.0, "basketball_engine_mouse_release_applies_velocity")
	if input_shot_state.get("ballVelocity") is Vector3:
		var shot_velocity := (input_shot_state.get("ballVelocity") as Vector3).normalized()
		var hoop_direction := ((scene.get_node("ScoredTrigger") as Node3D).global_position - (scene.get_node("BallSpawnPoint") as Node3D).global_position).normalized()
		_check(shot_velocity.dot(hoop_direction) > 0.25, "basketball_shot_velocity_points_toward_unity_hoop")
		var raw_shot_velocity := input_shot_state.get("ballVelocity") as Vector3
		var horizontal_velocity := Vector3(raw_shot_velocity.x, 0.0, raw_shot_velocity.z)
		var horizontal_hoop_direction := Vector3(hoop_direction.x, 0.0, hoop_direction.z).normalized()
		_check(horizontal_velocity.length() > 0.0, "basketball_shot_velocity_has_horizontal_component")
		if horizontal_velocity.length() > 0.0:
			_check(horizontal_velocity.normalized().dot(horizontal_hoop_direction) > 0.999, "basketball_shot_horizontal_velocity_matches_hoop_direction")
	var input_ball := manager.get("current_ball") as RigidBody3D
	var input_ball_id := input_ball.get_instance_id() if input_ball != null else 0
	var input_ball_position := input_ball.global_position if input_ball != null else Vector3.ZERO
	for physics_step in range(5):
		await physics_frame
	var moved_ball_position := input_ball.global_position if input_ball != null and is_instance_valid(input_ball) else Vector3.ZERO
	_check(input_ball != null and moved_ball_position.distance_to(input_ball_position) > 0.01, "basketball_engine_mouse_release_moves_ball")
	if input_ball != null and is_instance_valid(input_ball):
		var spawn_point_for_trajectory := (scene.get_node("BallSpawnPoint") as Node3D).global_position
		var scored_point_for_trajectory := (scene.get_node("ScoredTrigger") as Node3D).global_position
		var forward_axis := Vector3(
			scored_point_for_trajectory.x - spawn_point_for_trajectory.x,
			0.0,
			scored_point_for_trajectory.z - spawn_point_for_trajectory.z
		).normalized()
		var side_axis := Vector3(-forward_axis.z, 0.0, forward_axis.x)
		var max_side_drift := 0.0
		var max_forward_progress := 0.0
		for physics_step in range(24):
			await physics_frame
			var horizontal_delta := Vector3(
				input_ball.global_position.x - spawn_point_for_trajectory.x,
				0.0,
				input_ball.global_position.z - spawn_point_for_trajectory.z
			)
			max_forward_progress = maxf(max_forward_progress, horizontal_delta.dot(forward_axis))
			max_side_drift = maxf(max_side_drift, absf(horizontal_delta.dot(side_axis)))
		_check(max_forward_progress > 0.2, "basketball_shot_initial_trajectory_progresses_toward_hoop")
		_check(max_side_drift < 0.05, "basketball_shot_initial_trajectory_has_no_side_drift")
	manager._process(0.6)
	var respawned_input_ball := manager.get("current_ball") as RigidBody3D
	_check(respawned_input_ball != null and respawned_input_ball.get_instance_id() != input_ball_id, "basketball_shot_respawns_next_ball")
	var respawned_state = manager.get_game_state()
	_check(respawned_state.get("ballFrozen") == true, "basketball_respawned_ball_is_ready")
	_check(_count_valid_basketball_balls(scene) >= 2, "basketball_shot_keeps_previous_ball_like_unity")
	for physics_step in range(150):
		await physics_frame
	var old_ball_height := input_ball.global_position.y if input_ball != null and is_instance_valid(input_ball) else -INF
	_check(old_ball_height > -0.5, "basketball_previous_shot_ball_collides_with_unity_court")

	var get_prescore = _api(bridge, "papi.node.get", {
		"path": "/root/BasketballDemo/PrescoreTrigger",
		"handle": "prescore_trigger",
		"typeHint": "Area3D"
	})
	_check(get_prescore.get("ok") == true, "basketball_papi_get_prescore")

	var connect_result = _api(bridge, "papi.signal.connect", {
		"target": "prescore_trigger",
		"signalName": "body_entered",
		"callbackId": "callback_prescore_body"
	})
	_check(connect_result.get("ok") == true, "basketball_signal_connect_with_arg")

	_check(prescore != null, "basketball_prescore_trigger_exists")
	var events = []
	if prescore != null:
		prescore.body_entered.emit(manager.get("current_ball"))
		await process_frame
		events = bridge.get_state_snapshot().get("apiEvents", [])
	_check(events.size() > 0, "basketball_signal_event_recorded")
	if events.size() > 0:
		var event = events[events.size() - 1]
		_check(event.get("callbackId") == "callback_prescore_body", "basketball_signal_callback_id")
		var signal_args: Array = event.get("args", [])
		_check(signal_args.size() == 1, "basketball_signal_arg_count")
		_check(signal_args.size() > 0 and signal_args[0].get("__godotType") == "ObjectRef", "basketball_signal_arg_object_ref")

	_check(scored != null, "basketball_scored_trigger_exists")
	if prescore != null and scored != null:
		var replaced_ball := manager.get("current_ball") as RigidBody3D
		var score_before_replacement := int(manager.get_game_state().get("score", -1))
		prescore.body_entered.emit(replaced_ball)
		manager.spawn_ball()
		scored.body_entered.emit(replaced_ball)
		_check(int(manager.get_game_state().get("score", -1)) == score_before_replacement, "basketball_spawn_clears_replaced_ball_prescore_state")

	_api(bridge, "papi.signal.disconnect", {
		"target": "prescore_trigger",
		"signalName": "body_entered",
		"callbackId": "callback_prescore_body"
	})

	scene.queue_free()
	await process_frame
	_finish()


func _api(bridge: Object, op: String, params: Dictionary) -> Dictionary:
	return bridge.dispatch({
		"type": "api_call",
		"payload": {
			"op": op,
			"params": params
		}
	})


func _check(condition: bool, name: String) -> void:
	if condition:
		print("[PASS] ", name)
	else:
		print("[FAIL] ", name)
		_failures.append(name)


func _has_event_type(events: Array, event_type: String) -> bool:
	for event in events:
		if typeof(event) == TYPE_DICTIONARY and String(event.get("type", "")) == event_type:
			return true
	return false


func _snapshot_has_runtime_log(snapshot: Dictionary, event_type: String) -> bool:
	var logs = snapshot.get("recentRuntimeLogs", [])
	if not logs is Array:
		return false
	for log_entry in logs:
		if typeof(log_entry) == TYPE_DICTIONARY and String(log_entry.get("event", "")) == event_type:
			return true
	return false


func _has_trigger_other_handle(events: Array, expected_handle: String) -> bool:
	for event in events:
		if typeof(event) != TYPE_DICTIONARY or String(event.get("type", "")) != "godot.behaviour.trigger_enter":
			continue
		var payload: Dictionary = event.get("payload", {})
		var other = payload.get("other")
		if other is Dictionary and String(other.get("handle", "")) == expected_handle:
			return true
	return false


func _has_direct_visual_anchor(scene: Node, node_name: String, expected_color: Color) -> bool:
	var mesh_instance := scene.get_node_or_null(node_name) as MeshInstance3D
	if mesh_instance == null or mesh_instance.mesh == null or not mesh_instance.visible:
		return false
	var material := mesh_instance.material_override as ShaderMaterial
	if material == null:
		return false
	var shader := material.shader
	if shader == null:
		return false
	var shader_code := shader.code
	if not shader_code.contains("render_mode unshaded, depth_test_disabled, cull_disabled"):
		return false
	var anchor_color = material.get_meta("direct_visual_color", Color.BLACK)
	if not anchor_color is Color:
		return false
	return _color_close(anchor_color, expected_color)


func _anchor_position_close(scene: Node, node_name: String, expected_position: Vector3) -> bool:
	var mesh_instance := scene.get_node_or_null(node_name) as MeshInstance3D
	if mesh_instance == null:
		return false
	return mesh_instance.position.distance_to(expected_position) < 0.01


func _has_direct_visual_overlay(scene: Node, node_name: String, expected_color: Color, expected_position: Vector2, expected_size: Vector2) -> bool:
	var overlay := scene.get_node_or_null("DirectVisualOverlay") as CanvasLayer
	if overlay == null or not overlay.visible:
		return false
	var rect := overlay.get_node_or_null(node_name) as ColorRect
	if rect == null or not rect.visible:
		return false
	if rect.position.distance_to(expected_position) > 0.01:
		return false
	if rect.size.distance_to(expected_size) > 0.01:
		return false
	return _color_close(rect.color, expected_color)


func _color_close(actual: Color, expected: Color, tolerance: float = 0.01) -> bool:
	return (
		absf(actual.r - expected.r) < tolerance
		and absf(actual.g - expected.g) < tolerance
		and absf(actual.b - expected.b) < tolerance
		and absf(actual.a - expected.a) < tolerance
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


func _dict_quaternion(value: Variant) -> Quaternion:
	if value is Dictionary:
		return Quaternion(float(value.get("x", 0.0)), float(value.get("y", 0.0)), float(value.get("z", 0.0)), float(value.get("w", 1.0)))
	return Quaternion.IDENTITY


func _dict_color(value: Variant) -> Color:
	if value is Dictionary:
		return Color(float(value.get("r", 0.0)), float(value.get("g", 0.0)), float(value.get("b", 0.0)), float(value.get("a", 1.0)))
	return Color.BLACK


func _quaternion_close(actual: Variant, expected: Quaternion, tolerance: float) -> bool:
	if not actual is Quaternion:
		return false
	var actual_quaternion := actual as Quaternion
	return (
		absf(actual_quaternion.x - expected.x) <= tolerance
		and absf(actual_quaternion.y - expected.y) <= tolerance
		and absf(actual_quaternion.z - expected.z) <= tolerance
		and absf(actual_quaternion.w - expected.w) <= tolerance
	)


func _basis_close(actual: Basis, expected: Basis, tolerance: float) -> bool:
	return (
		actual.x.distance_to(expected.x) <= tolerance
		and actual.y.distance_to(expected.y) <= tolerance
		and actual.z.distance_to(expected.z) <= tolerance
	)


func _unity_basis(unity_rotation: Quaternion) -> Basis:
	var right := unity_rotation * Vector3.RIGHT
	var up := unity_rotation * Vector3.UP
	var forward := unity_rotation * Vector3(0.0, 0.0, 1.0)
	return Basis(right, up, -forward).orthonormalized()


func _unity_shadow_resolution_min_size(unity_shadow_resolution: int) -> int:
	match unity_shadow_resolution:
		0:
			return 512
		1:
			return 1024
		2:
			return 2048
		_:
			return 512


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
		and settings.has("quality")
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


func _court_mesh_matches_unity_material(court_asset: Node, reference_court_asset: Dictionary) -> bool:
	var court_mesh := _find_mesh_instance(court_asset, "Court")
	if court_mesh == null:
		return false
	var material := court_mesh.get_active_material(0)
	var reference_material: Dictionary = reference_court_asset.get("material", {})
	var reference_main_texture: Dictionary = reference_material.get("mainTexture", {})
	var reference_texture: Dictionary = reference_main_texture.get("texture", {})
	return (
		_unity_court_material_matches(material, UNITY_STANDARD_GAMMA_TEXTURE_COMPENSATION, "12_unity_runtime.png")
		and str(reference_texture.get("guid", "")) == "c2946c8be69834d67a595998edaa095c"
	)


func _court_mesh_uses_unity_texture(court_asset: Node) -> bool:
	var court_mesh := _find_mesh_instance(court_asset, "Court")
	if court_mesh == null or court_mesh.mesh == null:
		return false
	var material := court_mesh.get_active_material(0)
	var texture := _unity_court_material_texture(material)
	if texture == null:
		return false
	return texture.resource_path.ends_with("12_unity_runtime.png")


func _court_mesh_uses_unity_standard_gamma_compensation(court_asset: Node) -> bool:
	var court_mesh := _find_mesh_instance(court_asset, "Court")
	if court_mesh == null:
		return false
	return _unity_court_material_matches(court_mesh.get_active_material(0), UNITY_STANDARD_GAMMA_TEXTURE_COMPENSATION, "12_unity_runtime.png")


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


func _visual_bounds_max_y(node: Node) -> float:
	var found := false
	var max_y := -INF
	if node is MeshInstance3D:
		var mesh_instance := node as MeshInstance3D
		var mesh := mesh_instance.mesh
		if mesh != null:
			var bounds := mesh_instance.global_transform * mesh.get_aabb()
			max_y = maxf(max_y, bounds.position.y + bounds.size.y)
			found = true
	for child in node.get_children():
		var child_max_y := _visual_bounds_max_y(child)
		if is_finite(child_max_y):
			max_y = maxf(max_y, child_max_y)
			found = true
	return max_y if found else NAN


func _visual_asset_scale(node: Node) -> Vector3:
	if node is Node3D:
		return (node as Node3D).scale
	return Vector3.ZERO


func _visual_asset_position(node: Node) -> Vector3:
	if node is Node3D:
		return (node as Node3D).position
	return Vector3.ZERO


func _visual_mesh_center_x_matches(node: Node, mesh_name: String, expected_x: float, tolerance: float) -> bool:
	var mesh := _find_mesh_instance(node, mesh_name)
	if mesh == null or mesh.mesh == null:
		return false
	var aabb := mesh.get_aabb()
	var center := mesh.global_transform * (aabb.position + aabb.size * 0.5)
	return absf(center.x - expected_x) <= tolerance


func _visual_mesh_center_z_matches(node: Node, mesh_name: String, expected_z: float, tolerance: float) -> bool:
	var mesh := _find_mesh_instance(node, mesh_name)
	if mesh == null or mesh.mesh == null:
		return false
	var aabb := mesh.get_aabb()
	var center := mesh.global_transform * (aabb.position + aabb.size * 0.5)
	return absf(center.z - expected_z) <= tolerance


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


func _count_valid_basketball_balls(scene: Node) -> int:
	var count := 0
	for node in scene.get_tree().get_nodes_in_group("basketball_ball"):
		if node is RigidBody3D and is_instance_valid(node):
			count += 1
	return count


func _count_unity_mesh_colliders(scene: Node) -> int:
	var count := 0
	for node in scene.get_tree().get_nodes_in_group("unity_mesh_collider"):
		if node is StaticBody3D and is_instance_valid(node):
			var collision := (node as StaticBody3D).get_node_or_null("CollisionShape3D") as CollisionShape3D
			if collision != null and collision.shape != null:
				count += 1
	return count


func _camera_frames_mesh(camera: Camera3D, mesh_instance: MeshInstance3D) -> bool:
	if camera == null or mesh_instance == null or mesh_instance.mesh == null:
		return false
	var aabb := mesh_instance.get_aabb()
	var corners: Array[Vector3] = []
	for x in [aabb.position.x, aabb.position.x + aabb.size.x]:
		for y in [aabb.position.y, aabb.position.y + aabb.size.y]:
			for z in [aabb.position.z, aabb.position.z + aabb.size.z]:
				corners.append(mesh_instance.global_transform * Vector3(x, y, z))
	var min_screen := Vector2(INF, INF)
	var max_screen := Vector2(-INF, -INF)
	for point in corners:
		if camera.is_position_behind(point):
			return false
		var screen_point := camera.unproject_position(point)
		min_screen.x = minf(min_screen.x, screen_point.x)
		min_screen.y = minf(min_screen.y, screen_point.y)
		max_screen.x = maxf(max_screen.x, screen_point.x)
		max_screen.y = maxf(max_screen.y, screen_point.y)
	var viewport_size := Vector2(
		float(ProjectSettings.get_setting("display/window/size/viewport_width", 960)),
		float(ProjectSettings.get_setting("display/window/size/viewport_height", 540))
	)
	if viewport_size.x <= 0.0 or viewport_size.y <= 0.0:
		return false
	var rect_size := max_screen - min_screen
	var visible_min := Vector2(maxf(min_screen.x, 0.0), maxf(min_screen.y, 0.0))
	var visible_max := Vector2(minf(max_screen.x, viewport_size.x), minf(max_screen.y, viewport_size.y))
	var visible_size := visible_max - visible_min
	return (
		visible_size.x > viewport_size.x * 0.18
		and visible_size.y > viewport_size.y * 0.16
		and rect_size.x < viewport_size.x * 2.0
		and rect_size.y < viewport_size.y * 2.0
	)


func _camera_focuses_hoop_half(camera: Camera3D, mesh_instance: MeshInstance3D) -> bool:
	if camera == null or mesh_instance == null or mesh_instance.mesh == null:
		return false
	var viewport_size := Vector2(
		float(ProjectSettings.get_setting("display/window/size/viewport_width", 960)),
		float(ProjectSettings.get_setting("display/window/size/viewport_height", 540))
	)
	var ball_spawn := camera.unproject_position(Vector3(2.95, 1.87, 0.0))
	var hoop := camera.unproject_position(Vector3(5.69, 3.056, 0.0))
	var center := camera.unproject_position(Vector3(0.0, 0.0, 0.0))
	return (
		hoop.x > viewport_size.x * 0.40
		and hoop.y < viewport_size.y * 0.48
		and ball_spawn.x > viewport_size.x * 0.25
		and ball_spawn.y < viewport_size.y * 0.78
		and center.y > viewport_size.y * 0.70
	)


func _camera_frames_world_point(camera: Camera3D, point: Vector3, margin_ratio: float) -> bool:
	if camera == null or camera.is_position_behind(point):
		return false
	var viewport_size := Vector2(
		float(ProjectSettings.get_setting("display/window/size/viewport_width", 960)),
		float(ProjectSettings.get_setting("display/window/size/viewport_height", 540))
	)
	var margin := viewport_size * margin_ratio
	var screen_point := camera.unproject_position(point)
	return (
		screen_point.x >= margin.x
		and screen_point.y >= margin.y
		and screen_point.x <= viewport_size.x - margin.x
		and screen_point.y <= viewport_size.y - margin.y
	)


func _finish() -> void:
	if _failures.is_empty():
		print("Godot Puerts Basketball migration headless validation passed.")
		quit(0)
	else:
		push_error("Godot Puerts Basketball migration headless validation failed: %s" % ", ".join(_failures))
		quit(1)
