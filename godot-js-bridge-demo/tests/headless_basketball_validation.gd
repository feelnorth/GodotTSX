extends SceneTree

var _failures: Array[String] = []
var _reference_manifest: Dictionary = {}
var _reference_manifest_required := false


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var packed_scene := load("res://scenes/basketball/basketball_demo.tscn") as PackedScene
	_check(packed_scene != null, "basketball_scene_loads")
	if packed_scene == null:
		_finish()
		return

	var scene := packed_scene.instantiate()
	root.add_child(scene)
	await process_frame
	_reference_manifest_required = OS.get_environment("JSBRADGE_BASKETBALL_REFERENCE_MANIFEST").strip_edges() != ""
	_reference_manifest = _load_reference_manifest()
	if _reference_manifest_required:
		_check(not _reference_manifest.is_empty(), "basketball_reference_manifest_loaded")

	var bridge := scene.get_node_or_null("BridgeRuntime")
	var behaviour_host := scene.get_node_or_null("JSGameManagerHost")
	var court_asset := scene.get_node_or_null("BasketballCourtAsset")
	var court_texture_overlay := scene.get_node_or_null("UnityCourtTextureOverlay") as MeshInstance3D
	var stand_asset := scene.get_node_or_null("BasketballStandAsset")
	var manager := scene
	_check(bridge != null, "basketball_bridge_runtime_exists")
	_check(behaviour_host != null, "basketball_js_behaviour_host_exists")
	_check(court_asset != null, "basketball_puerts_court_asset_instanced")
	_check(_has_textured_court_overlay(court_texture_overlay), "basketball_unity_court_texture_overlay_visible")
	_check(stand_asset != null, "basketball_puerts_stand_asset_instanced")
	var render_profile = manager.get_render_profile_snapshot() if manager.has_method("get_render_profile_snapshot") else {}
	_check(render_profile.get("meshInstanceCount", 0) >= 2, "basketball_render_profile_meshes_present")
	_check(render_profile.get("shadowCastingDisabled", false) == true, "basketball_render_profile_shadows_disabled")
	_check(render_profile.get("visualProfile", "") == "unity-parity-local", "basketball_visual_profile_unity_parity_local")
	_check(render_profile.get("assetMaterialOverrideCount", -1) == 0, "basketball_visual_profile_preserves_imported_materials")
	_check(render_profile.get("courtTextureApplied", false) == true, "basketball_visual_profile_applies_unity_court_texture")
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
	if not _reference_manifest.is_empty():
		var reference_scene: Dictionary = _reference_manifest.get("scene", {})
		var reference_ball: Dictionary = _reference_manifest.get("ball", {})
		var reference_camera: Dictionary = reference_scene.get("camera", {})
		var reference_spawn: Dictionary = reference_scene.get("ballSpawnPoint", {})
		var reference_prescore: Dictionary = reference_scene.get("prescoreTrigger", {})
		var reference_scored: Dictionary = reference_scene.get("scoredTrigger", {})
		_check(_vector3_close(camera_snapshot.get("position", Vector3.ZERO), _dict_vector3(reference_camera.get("position", {})), 0.35), "basketball_commercial_camera_position_matches_reference")
		_check(_vector3_close(camera_snapshot.get("unityEulerHint", Vector3.ZERO), _dict_vector3(reference_camera.get("eulerHint", {})), 0.01), "basketball_commercial_camera_unity_euler_hint_recorded")
		var camera_has_numeric_fov := camera_snapshot.has("fov") and _is_number(camera_snapshot.get("fov"))
		_check(camera_has_numeric_fov, "basketball_commercial_camera_fov_present")
		_check(camera_has_numeric_fov and absf(float(camera_snapshot.get("fov")) - float(reference_camera.get("fov", 0.0))) < 0.1, "basketball_commercial_camera_fov_matches_reference")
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
	_check(record_prescore_result.get("ok") == true, "basketball_papi_record_prescore")
	var record_score_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_score",
		"args": [spawn_result.get("value")]
	})
	_check(record_score_result.get("ok") == true, "basketball_papi_record_score")
	_check(int(manager.get_game_state().get("score", 0)) >= 1, "basketball_ts_score_entry_increments_score")
	var score_after_current_ball_score := int(manager.get_game_state().get("score", 0))
	manager.spawn_ball()
	var stale_prescore_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_prescore",
		"args": [spawn_result.get("value")]
	})
	_check(stale_prescore_result.get("ok") == true, "basketball_papi_stale_record_prescore_no_error")
	var stale_score_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "record_score",
		"args": [spawn_result.get("value")]
	})
	_check(stale_score_result.get("ok") == true, "basketball_papi_stale_record_score_no_error")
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
	_check(shoot_result.get("ok") == true, "basketball_papi_shoot_ball")

	var state_result = _api(bridge, "papi.object.call", {
		"target": "basketball_manager",
		"method": "get_game_state",
		"args": []
	})
	_check(state_result.get("ok") == true, "basketball_papi_get_game_state")
	var state = state_result.get("value", {})
	_check(state.get("ballFrozen") == false, "basketball_shot_unfreezes_ball")
	_check(state.get("ballVelocity", {}).get("__godotType") == "Vector3", "basketball_velocity_encoded")
	_check(float(state.get("ballVelocity", {}).get("y", 0.0)) > 3.0, "basketball_velocity_power_applied")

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


func _color_close(actual: Color, expected: Color) -> bool:
	return (
		absf(actual.r - expected.r) < 0.01
		and absf(actual.g - expected.g) < 0.01
		and absf(actual.b - expected.b) < 0.01
		and absf(actual.a - expected.a) < 0.01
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


func _reference_manifest_has_required_fields(manifest: Dictionary) -> bool:
	if not manifest.has("scene") or not (manifest.get("scene") is Dictionary):
		return false
	if not manifest.has("ball") or not (manifest.get("ball") is Dictionary):
		return false
	var scene: Dictionary = manifest.get("scene", {})
	if not (scene.get("camera") is Dictionary):
		return false
	if not (scene.get("ballSpawnPoint") is Dictionary):
		return false
	if not (scene.get("prescoreTrigger") is Dictionary):
		return false
	if not (scene.get("scoredTrigger") is Dictionary):
		return false
	var camera: Dictionary = scene.get("camera", {})
	var ball: Dictionary = manifest.get("ball", {})
	return camera.has("position") and camera.has("fov") and _is_number(camera.get("fov")) and ball.has("mass") and ball.has("effectiveRadius")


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


func _has_textured_court_overlay(mesh_instance: MeshInstance3D) -> bool:
	if mesh_instance == null or not mesh_instance.is_visible_in_tree() or mesh_instance.mesh == null:
		return false
	var material := mesh_instance.get_active_material(0)
	if not (material is StandardMaterial3D):
		return false
	var standard_material := material as StandardMaterial3D
	return (
		standard_material.albedo_texture != null
		and standard_material.shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED
		and standard_material.cull_mode == BaseMaterial3D.CULL_DISABLED
	)


func _finish() -> void:
	if _failures.is_empty():
		print("Godot Puerts Basketball migration headless validation passed.")
		quit(0)
	else:
		push_error("Godot Puerts Basketball migration headless validation failed: %s" % ", ".join(_failures))
		quit(1)
