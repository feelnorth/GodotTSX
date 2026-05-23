extends SceneTree

var _failures: Array[String] = []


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

	var bridge := scene.get_node_or_null("BridgeRuntime")
	var behaviour_host := scene.get_node_or_null("JSGameManagerHost")
	var court_asset := scene.get_node_or_null("BasketballCourtAsset")
	var stand_asset := scene.get_node_or_null("BasketballStandAsset")
	var manager := scene
	_check(bridge != null, "basketball_bridge_runtime_exists")
	_check(behaviour_host != null, "basketball_js_behaviour_host_exists")
	_check(court_asset != null, "basketball_puerts_court_asset_instanced")
	_check(stand_asset != null, "basketball_puerts_stand_asset_instanced")
	var render_profile = manager.get_render_profile_snapshot() if manager.has_method("get_render_profile_snapshot") else {}
	_check(render_profile.get("meshInstanceCount", 0) >= 2, "basketball_render_profile_meshes_present")
	_check(render_profile.get("shadowCastingDisabled", false) == true, "basketball_render_profile_shadows_disabled")
	_check(render_profile.get("usesUnshadedMaterials", false) == true, "basketball_render_profile_unshaded_materials")
	_check(render_profile.get("usesGodot3DRenderer", false) == true, "basketball_render_profile_godot_3d")
	_check(render_profile.get("lightsDisabled", false) == true, "basketball_render_profile_lights_disabled")
	var camera := scene.get_node_or_null("Camera3D") as Camera3D
	_check(camera != null, "basketball_direct_camera_exists")
	if camera != null:
		var camera_forward := -camera.global_transform.basis.z.normalized()
		var to_play_area := (Vector3(0.0, 0.7, 0.0) - camera.global_position).normalized()
		_check(camera_forward.dot(to_play_area) > 0.85, "basketball_direct_camera_faces_play_area")
	_check(_has_direct_visual_anchor(scene, "DirectVisualCourt", Color(0.08, 0.48, 0.42, 1.0)), "basketball_direct_visual_court_anchor")
	_check(_has_direct_visual_anchor(scene, "DirectVisualBackboard", Color(0.86, 0.94, 0.92, 1.0)), "basketball_direct_visual_backboard_anchor")
	_check(_has_direct_visual_anchor(scene, "DirectVisualBall", Color(1.0, 0.45, 0.08, 1.0)), "basketball_direct_visual_ball_anchor")
	_check(_anchor_position_close(scene, "DirectVisualCourt", Vector3(0.0, 0.22, 0.0)), "basketball_direct_visual_court_visible_position")
	_check(_anchor_position_close(scene, "DirectVisualBackboard", Vector3(1.05, 1.55, -1.35)), "basketball_direct_visual_backboard_visible_position")
	_check(_anchor_position_close(scene, "DirectVisualBall", Vector3(0.1, 1.05, -1.2)), "basketball_direct_visual_ball_visible_position")
	_check(_has_direct_visual_overlay(scene, "DirectVisualCourtOverlay", Color(0.08, 0.48, 0.42, 1.0), Vector2(52, 196), Vector2(536, 644)), "basketball_direct_visual_court_overlay")
	_check(_has_direct_visual_overlay(scene, "DirectVisualBackboardOverlay", Color(0.86, 0.94, 0.92, 1.0), Vector2(452, 308), Vector2(108, 28)), "basketball_direct_visual_backboard_overlay")
	_check(_has_direct_visual_overlay(scene, "DirectVisualBallOverlay", Color(1.0, 0.45, 0.08, 1.0), Vector2(88, 876), Vector2(68, 68)), "basketball_direct_visual_ball_overlay")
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

	var prescore := scene.get_node_or_null("PrescoreTrigger") as Area3D
	prescore.body_entered.emit(manager.get("current_ball"))
	await process_frame
	var events = bridge.get_state_snapshot().get("apiEvents", [])
	_check(events.size() > 0, "basketball_signal_event_recorded")
	if events.size() > 0:
		var event = events[events.size() - 1]
		_check(event.get("callbackId") == "callback_prescore_body", "basketball_signal_callback_id")
		_check(event.get("args", []).size() == 1, "basketball_signal_arg_count")
		_check(event.get("args", [])[0].get("__godotType") == "ObjectRef", "basketball_signal_arg_object_ref")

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


func _finish() -> void:
	if _failures.is_empty():
		print("Godot Puerts Basketball migration headless validation passed.")
		quit(0)
	else:
		push_error("Godot Puerts Basketball migration headless validation failed: %s" % ", ".join(_failures))
		quit(1)
