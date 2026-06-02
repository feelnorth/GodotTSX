extends Node3D
class_name BasketballGameManager

signal basketball_ball_spawned(ball: RigidBody3D)
signal basketball_ball_shot(power: float, velocity: Vector3)
signal basketball_score_changed(score: int)

const COMMERCIAL_BALL_RADIUS := 0.15
const COMMERCIAL_BALL_BOUNCE := 0.8
const COMMERCIAL_BALL_FRICTION := 0.6
const UNITY_CAMERA_BACKGROUND := Color(0.19215687, 0.3019608, 0.4745098, 0.0)
const UNITY_CONTENT_SCALE := Vector3(3.0, 3.0, 3.0)
const UNITY_SKYBOX_TOP_COLOR := Color(0.50, 0.70, 1.0, 1.0)
const UNITY_SKYBOX_HORIZON_COLOR := Color(1.0, 1.0, 1.0, 1.0)
const UNITY_SKYBOX_GROUND_COLOR := Color(0.37, 0.35, 0.34, 1.0)
const UNITY_SKYBOX_FRAME_BACKGROUND_COLOR := Color(0.411765, 0.384314, 0.360784, 1.0)
const UNITY_AMBIENT_PROBE_FLOOR_COLOR := Color(0.118220739, 0.190076739, 0.340963334, 1.0)
const UNITY_STANDARD_GAMMA_TEXTURE_COMPENSATION := Color(1.045, 1.205, 1.43, 1.0)
const UNITY_RENDER_PROFILE_PATH := "res://assets/basketball/render_profiles/unity_basketball_render_profile.json"
const UNITY_CAMERA_POSITION := Vector3(-1.26, 10.76, -7.29)
const UNITY_CAMERA_ROTATION := Quaternion(0.3501655, 0.3782354, -0.15722738, 0.8423786)
const UNITY_DIRECTIONAL_LIGHT_POSITION := Vector3(0.0, 3.0, 0.0)
const UNITY_DIRECTIONAL_LIGHT_ROTATION := Quaternion(0.40821788, -0.23456968, 0.10938163, 0.8754261)
const UNITY_DIRECTIONAL_LIGHT_COLOR := Color(1.0, 0.95686275, 0.8392157, 1.0)
const UNITY_DIRECTIONAL_LIGHT_INTENSITY := 1.0
const JS_BEHAVIOUR_HOST_SCRIPT := preload("res://scripts/bridge/js_behaviour_host.gd")

@export var bridge_runtime_path: NodePath = NodePath("BridgeRuntime")
@export var ball_spawn_point_path: NodePath = NodePath("BallSpawnPoint")
@export var prescore_trigger_path: NodePath = NodePath("PrescoreTrigger")
@export var scored_trigger_path: NodePath = NodePath("ScoredTrigger")
@export var diagnostics_visual_enabled := false
@export var wechat_canvas_fallback_allowed := false
@export var mobile_safe_materials_enabled := false
@export var editor_ts_first_enabled := false

var current_ball: RigidBody3D
var score := 0
var pressed_at_msec := 0
var use_touch := false
var _respawn_remaining_sec := -1.0

var _prescore_bodies: Dictionary = {}
var _unity_render_profile := {}
var _render_profile := {
	"meshInstanceCount": 0,
	"shadowCastingDisabled": true,
	"usesUnshadedMaterials": true,
	"usesGodot3DRenderer": true,
	"lightsDisabled": true
}


func _ready() -> void:
	print("[JsBradge] BasketballGameManager.ready")
	_configure_editor_ts_host_validation_environment()
	_unity_render_profile = _load_unity_render_profile()
	_install_static_scene()
	_apply_unity_content_transform()
	_apply_mobile_safe_scene_profile()
	_ensure_unity_mesh_colliders()
	_configure_local_parity_environment()
	if diagnostics_visual_enabled:
		_ensure_direct_visual_anchor_meshes()
		_ensure_direct_visual_canvas_layer()
	_configure_commercial_camera()
	_hide_direct_visual_overlay_when_disabled()
	_connect_score_triggers()
	_register_commercial_handles()
	if _should_use_local_gdscript_gameplay():
		spawn_ball()
	var bridge := get_node_or_null(bridge_runtime_path)
	if bridge != null and bridge.has_method("initialize"):
		bridge.initialize()


func _process(delta: float) -> void:
	if _respawn_remaining_sec < 0.0:
		return
	_respawn_remaining_sec -= delta
	if _respawn_remaining_sec <= 0.0:
		_respawn_remaining_sec = -1.0
		spawn_ball()


func _input(event: InputEvent) -> void:
	if not _should_use_local_gdscript_gameplay():
		return
	if event is InputEventMouseButton and event.button_index == MOUSE_BUTTON_LEFT:
		if event.pressed:
			begin_press(false)
		else:
			release_press()
	elif event is InputEventScreenTouch:
		if event.pressed:
			begin_press(true)
		else:
			release_press()


func begin_press(touch: bool = false, now_msec: int = -1) -> void:
	use_touch = touch
	pressed_at_msec = Time.get_ticks_msec() if now_msec < 0 else now_msec


func release_press(now_msec: int = -1) -> float:
	if pressed_at_msec <= 0:
		return 0.0
	var end_msec := Time.get_ticks_msec() if now_msec < 0 else now_msec
	var held_msec = clampi(end_msec - pressed_at_msec, 0, 1000)
	pressed_at_msec = 0
	var power := float(held_msec) / 1000.0
	shoot_ball(power)
	return power


func spawn_ball() -> RigidBody3D:
	if current_ball != null and is_instance_valid(current_ball):
		var old_ball_id := current_ball.get_instance_id()
		_prescore_bodies.erase(old_ball_id)
	current_ball = _create_ball()
	add_child(current_ball)
	var spawn_point := get_node_or_null(ball_spawn_point_path) as Node3D
	if spawn_point != null:
		current_ball.global_position = spawn_point.global_position
	current_ball.freeze = true
	current_ball.linear_velocity = Vector3.ZERO
	basketball_ball_spawned.emit(current_ball)
	return current_ball


func shoot_ball(power: float) -> void:
	if current_ball == null or not is_instance_valid(current_ball):
		spawn_ball()
	var clamped_power = clampf(power, 0.0, 1.0)
	var velocity := get_shot_velocity(clamped_power)
	current_ball.freeze = false
	current_ball.linear_velocity = velocity
	basketball_ball_shot.emit(clamped_power, velocity)
	_schedule_next_ball()


func get_shot_velocity(power: float) -> Vector3:
	var clamped_power = clampf(power, 0.0, 1.0)
	var horizontal_speed: float = 1.0 + 2.0 * clamped_power
	var vertical_speed: float = 3.0 + 6.0 * clamped_power
	var direction := _get_hoop_horizontal_direction()
	return Vector3(direction.x * horizontal_speed, vertical_speed, direction.z * horizontal_speed)


func get_game_state() -> Dictionary:
	var ball_position := Vector3.ZERO
	var ball_velocity := Vector3.ZERO
	var ball_frozen := true
	if current_ball != null and is_instance_valid(current_ball):
		ball_position = current_ball.global_position
		ball_velocity = current_ball.linear_velocity
		ball_frozen = current_ball.freeze
	return {
		"score": score,
		"pressed": pressed_at_msec > 0,
		"useTouch": use_touch,
		"hasBall": current_ball != null and is_instance_valid(current_ball),
		"ballFrozen": ball_frozen,
		"ballPosition": ball_position,
		"ballVelocity": ball_velocity
	}


func get_render_profile_snapshot() -> Dictionary:
	return _render_profile.duplicate(true)


func _load_unity_render_profile() -> Dictionary:
	if not FileAccess.file_exists(UNITY_RENDER_PROFILE_PATH):
		return {}
	var file := FileAccess.open(UNITY_RENDER_PROFILE_PATH, FileAccess.READ)
	if file == null:
		return {}
	var parsed = JSON.parse_string(file.get_as_text())
	if parsed is Dictionary:
		return parsed as Dictionary
	return {}


func _profile_value(path: String, fallback: Variant = null) -> Variant:
	var current: Variant = _unity_render_profile
	for key in path.split("."):
		if not (current is Dictionary):
			return fallback
		var dictionary: Dictionary = current
		if not dictionary.has(key):
			return fallback
		current = dictionary.get(key)
	return current


func _profile_color(path: String, fallback: Color) -> Color:
	var value: Variant = _profile_value(path, null)
	if value is Array and value.size() >= 3:
		var alpha := float(value[3]) if value.size() >= 4 else fallback.a
		return Color(float(value[0]), float(value[1]), float(value[2]), alpha)
	if value is Dictionary:
		return Color(
			float(value.get("r", fallback.r)),
			float(value.get("g", fallback.g)),
			float(value.get("b", fallback.b)),
			float(value.get("a", fallback.a))
		)
	return fallback


func _profile_float(path: String, fallback: float) -> float:
	var value: Variant = _profile_value(path, fallback)
	if typeof(value) == TYPE_INT or typeof(value) == TYPE_FLOAT:
		return float(value)
	return fallback


func _profile_int(path: String, fallback: int) -> int:
	var value: Variant = _profile_value(path, fallback)
	if typeof(value) == TYPE_INT or typeof(value) == TYPE_FLOAT:
		return int(value)
	return fallback


func _profile_string(path: String, fallback: String) -> String:
	var value: Variant = _profile_value(path, fallback)
	if value is String:
		return value
	return fallback


func _color_close(actual: Color, expected: Color, tolerance: float) -> bool:
	return (
		absf(actual.r - expected.r) <= tolerance
		and absf(actual.g - expected.g) <= tolerance
		and absf(actual.b - expected.b) <= tolerance
		and absf(actual.a - expected.a) <= tolerance
	)


func get_commercial_scene_snapshot() -> Dictionary:
	var overlay := get_node_or_null("DirectVisualOverlay") as CanvasLayer
	return {
		"profile": "basketball-commercial",
		"godotOwnsSceneAndPhysics": true,
		"wechatCanvasFallbackAllowed": wechat_canvas_fallback_allowed,
		"editorTsFirstEnabled": editor_ts_first_enabled,
		"localGdscriptGameplayEnabled": _should_use_local_gdscript_gameplay(),
		"directVisualOverlayVisible": overlay != null and overlay.visible,
		"courtAssetPresent": get_node_or_null("BasketballCourtAsset") != null,
		"standAssetPresent": get_node_or_null("BasketballStandAsset") != null,
		"camera": _snapshot_node3d(get_node_or_null("Camera3D") as Node3D),
		"ballSpawnPoint": _snapshot_node3d(get_node_or_null(ball_spawn_point_path) as Node3D),
		"prescoreTrigger": _snapshot_area3d(get_node_or_null(prescore_trigger_path) as Area3D),
		"scoredTrigger": _snapshot_area3d(get_node_or_null(scored_trigger_path) as Area3D),
		"ball": _snapshot_current_ball()
	}


func _get_hoop_horizontal_direction() -> Vector3:
	var spawn_point := get_node_or_null(ball_spawn_point_path) as Node3D
	var target := get_node_or_null(scored_trigger_path) as Node3D
	if target == null:
		target = get_node_or_null(prescore_trigger_path) as Node3D
	if spawn_point == null or target == null:
		return Vector3.RIGHT
	var delta := target.global_position - spawn_point.global_position
	var horizontal := Vector3(delta.x, 0.0, delta.z)
	if horizontal.length_squared() <= 0.0001:
		return Vector3.RIGHT
	return horizontal.normalized()


func reset_game() -> void:
	_respawn_remaining_sec = -1.0
	score = 0
	pressed_at_msec = 0
	use_touch = false
	_prescore_bodies.clear()
	_clear_spawned_balls()
	if _should_use_local_gdscript_gameplay():
		spawn_ball()
	else:
		current_ball = null
	basketball_score_changed.emit(score)


func record_prescore(ball: Object) -> void:
	if not _is_current_scoring_ball(ball):
		_clear_prescore_body(ball)
		return
	_prescore_bodies[ball.get_instance_id()] = true


func record_score(ball: Object) -> void:
	if not _is_current_scoring_ball(ball):
		_clear_prescore_body(ball)
		return
	if bool(_prescore_bodies.get(ball.get_instance_id(), false)):
		score += 1
		_prescore_bodies.erase(ball.get_instance_id())
		print("score")
		basketball_score_changed.emit(score)


func _is_current_scoring_ball(ball: Object) -> bool:
	return (
		ball is RigidBody3D
		and is_instance_valid(ball)
		and current_ball != null
		and is_instance_valid(current_ball)
		and ball == current_ball
	)


func _clear_prescore_body(ball: Object) -> void:
	if ball != null and is_instance_valid(ball):
		_prescore_bodies.erase(ball.get_instance_id())


func _register_commercial_handles() -> void:
	var bridge := get_node_or_null(bridge_runtime_path)
	if bridge == null or not bridge.has_method("register_external_object"):
		return
	bridge.register_external_object("basketball_manager", self)
	var prescore := get_node_or_null(prescore_trigger_path)
	if prescore != null:
		bridge.register_external_object("prescore_trigger", prescore)
	var scored := get_node_or_null(scored_trigger_path)
	if scored != null:
		bridge.register_external_object("scored_trigger", scored)


func _connect_score_triggers() -> void:
	var prescore := get_node_or_null(prescore_trigger_path) as Area3D
	if prescore != null and not prescore.body_entered.is_connected(_on_prescore_body_entered):
		prescore.body_entered.connect(_on_prescore_body_entered)
	var scored := get_node_or_null(scored_trigger_path) as Area3D
	if scored != null and not scored.body_entered.is_connected(_on_scored_body_entered):
		scored.body_entered.connect(_on_scored_body_entered)


func _on_prescore_body_entered(body: Node3D) -> void:
	if body is RigidBody3D:
		_prescore_bodies[body.get_instance_id()] = true


func _on_scored_body_entered(body: Node3D) -> void:
	if body is RigidBody3D:
		basketball_ball_shot.emit(0.0, body.linear_velocity)


func _create_ball() -> RigidBody3D:
	var ball := RigidBody3D.new()
	ball.name = "BasketballBall"
	ball.mass = 1.0
	ball.gravity_scale = 1.0
	ball.continuous_cd = true
	ball.contact_monitor = true
	ball.max_contacts_reported = 4
	ball.add_to_group("basketball_ball")
	var physics_material := PhysicsMaterial.new()
	physics_material.bounce = COMMERCIAL_BALL_BOUNCE
	physics_material.friction = COMMERCIAL_BALL_FRICTION
	ball.physics_material_override = physics_material

	var mesh_instance := MeshInstance3D.new()
	mesh_instance.name = "BallMesh"
	var sphere := SphereMesh.new()
	sphere.radius = COMMERCIAL_BALL_RADIUS
	sphere.height = COMMERCIAL_BALL_RADIUS * 2.0
	mesh_instance.mesh = sphere
	mesh_instance.material_override = _lit_material(Color.WHITE)
	mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	ball.add_child(mesh_instance)

	var collision := CollisionShape3D.new()
	collision.name = "BallCollision"
	var shape := SphereShape3D.new()
	shape.radius = COMMERCIAL_BALL_RADIUS
	collision.shape = shape
	ball.add_child(collision)

	_attach_ball_behaviour_host(ball)
	return ball


func _schedule_next_ball() -> void:
	_respawn_remaining_sec = 0.5


func _should_use_local_gdscript_gameplay() -> bool:
	return not OS.has_feature("web") and not editor_ts_first_enabled


func _configure_editor_ts_host_validation_environment() -> void:
	if OS.get_environment("JSBRADGE_BASKETBALL_EDITOR_TS_HOST_VALIDATION") != "1":
		return
	editor_ts_first_enabled = true
	var game_manager_host := get_node_or_null("JSGameManagerHost")
	if game_manager_host != null:
		game_manager_host.set("editor_ts_host_required", true)
	var editor_host := get_node_or_null("EditorTsHostClient")
	if editor_host != null and editor_host.has_method("connect_to_host"):
		editor_host.set("auto_connect", true)
		editor_host.connect_to_host()


func _clear_spawned_balls() -> void:
	for node in get_tree().get_nodes_in_group("basketball_ball"):
		if node is Node and is_instance_valid(node):
			(node as Node).queue_free()


func _ensure_unity_mesh_colliders() -> void:
	var mesh_paths: Array[NodePath] = [
		NodePath("BasketballCourtAsset/Base"),
		NodePath("BasketballCourtAsset/Court"),
		NodePath("BasketballStandAsset/Basketball_Stand")
	]
	var collider_count := 0
	for mesh_path in mesh_paths:
		var mesh_instance := get_node_or_null(mesh_path) as MeshInstance3D
		if mesh_instance == null or mesh_instance.mesh == null:
			continue
		var static_body := mesh_instance.get_node_or_null("UnityMeshCollider") as StaticBody3D
		if static_body == null:
			static_body = StaticBody3D.new()
			static_body.name = "UnityMeshCollider"
			static_body.collision_layer = 1
			static_body.collision_mask = 1
			static_body.add_to_group("unity_mesh_collider")
			mesh_instance.add_child(static_body)
		elif not static_body.is_in_group("unity_mesh_collider"):
			static_body.add_to_group("unity_mesh_collider")
		var collision := static_body.get_node_or_null("CollisionShape3D") as CollisionShape3D
		if collision == null:
			collision = CollisionShape3D.new()
			collision.name = "CollisionShape3D"
			static_body.add_child(collision)
		if collision.shape == null:
			collision.shape = mesh_instance.mesh.create_trimesh_shape()
		collider_count += 1
	_render_profile["unityMeshColliderCount"] = collider_count
	_render_profile["unityMeshColliderSource"] = "Unity scene MeshCollider components"


func _attach_ball_behaviour_host(ball: RigidBody3D) -> void:
	var host := Node.new()
	host.name = "JSBallBehaviourHost"
	host.set_script(JS_BEHAVIOUR_HOST_SCRIPT)
	host.set("bridge_runtime_path", NodePath("../../BridgeRuntime"))
	host.set("target_node_path", NodePath(".."))
	host.set("js_class_name", "JSBallBehaviour")
	host.set("object_handle", "basketball_ball_%d" % ball.get_instance_id())
	host.set("auto_process_updates", false)
	host.set("editor_ts_host_required", editor_ts_first_enabled)
	var trigger_sources: Array[NodePath] = [NodePath("../../PrescoreTrigger"), NodePath("../../ScoredTrigger")]
	host.set("trigger_sources", trigger_sources)
	ball.add_child(host)


func _install_static_scene() -> void:
	if get_node_or_null("BasketballCourtAsset") == null:
		_ensure_mesh_box("Court", Vector3(12.0, 0.1, 8.0), Vector3(0.0, -0.05, 0.0), Color(0.06, 0.37, 0.32, 1.0))
	if get_node_or_null("BasketballStandAsset") == null:
		_ensure_mesh_box("Backboard", Vector3(0.16, 1.2, 1.8), Vector3(3.6, 2.35, 0.0), Color(0.92, 0.96, 1.0, 1.0))
		_ensure_mesh_box("Hoop", Vector3(0.16, 0.08, 1.0), Vector3(3.25, 2.05, 0.0), Color(0.95, 0.2, 0.05, 1.0))


func _apply_unity_content_transform() -> void:
	for node_name in ["BasketballCourtAsset", "BasketballStandAsset"]:
		var visual_node := get_node_or_null(node_name) as Node3D
		if visual_node != null:
			visual_node.position = Vector3.ZERO
			visual_node.scale = UNITY_CONTENT_SCALE
			if node_name == "BasketballStandAsset":
				visual_node.rotation_degrees = Vector3(0.0, 180.0, 0.0)


func _ensure_direct_visual_anchor_meshes() -> void:
	_ensure_mesh_box("DirectVisualCourt", Vector3(6.4, 0.12, 4.2), Vector3(0.0, 0.22, 0.0), Color(0.08, 0.48, 0.42, 1.0), true)
	_ensure_mesh_box("DirectVisualBackboard", Vector3(1.8, 1.2, 0.12), Vector3(1.05, 1.55, -1.35), Color(0.86, 0.94, 0.92, 1.0), true)
	var ball := get_node_or_null("DirectVisualBall") as MeshInstance3D
	if ball == null:
		ball = MeshInstance3D.new()
		ball.name = "DirectVisualBall"
		var sphere := SphereMesh.new()
		sphere.radius = 0.46
		sphere.height = 0.92
		ball.mesh = sphere
		add_child(ball)
	ball.position = Vector3(0.1, 1.05, -1.2)
	ball.material_override = _direct_visual_material(Color(1.0, 0.45, 0.08, 1.0))
	ball.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


func _ensure_direct_visual_canvas_layer() -> void:
	var overlay := get_node_or_null("DirectVisualOverlay") as CanvasLayer
	if overlay == null:
		overlay = CanvasLayer.new()
		overlay.name = "DirectVisualOverlay"
		add_child(overlay)
	overlay.layer = 100
	overlay.visible = true
	_ensure_overlay_rect(overlay, "DirectVisualCourtOverlay", Vector2(52, 196), Vector2(536, 644), Color(0.08, 0.48, 0.42, 1.0))
	_ensure_overlay_rect(overlay, "DirectVisualBackboardOverlay", Vector2(452, 308), Vector2(108, 28), Color(0.86, 0.94, 0.92, 1.0))
	_ensure_overlay_rect(overlay, "DirectVisualBallOverlay", Vector2(88, 876), Vector2(68, 68), Color(1.0, 0.45, 0.08, 1.0))


func _ensure_overlay_rect(overlay: CanvasLayer, node_name: String, position: Vector2, size: Vector2, color: Color) -> ColorRect:
	var rect := overlay.get_node_or_null(node_name) as ColorRect
	if rect == null:
		rect = ColorRect.new()
		rect.name = node_name
		overlay.add_child(rect)
	rect.position = position
	rect.size = size
	rect.color = color
	rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	rect.visible = true
	return rect


func _configure_commercial_camera() -> void:
	var camera := get_node_or_null("Camera3D") as Camera3D
	if camera == null:
		return
	camera.current = true
	camera.fov = 60.0
	camera.near = 0.3
	camera.far = 1000.0
	camera.global_transform = Transform3D(_unity_basis(UNITY_CAMERA_ROTATION), UNITY_CAMERA_POSITION)
	camera.set_meta("unity_euler_hint", Vector3(45.144, 48.361, 0.0))
	camera.set_meta("unity_fov_hint", 60.0)
	camera.set_meta("unity_rotation", UNITY_CAMERA_ROTATION)


func _configure_local_parity_environment() -> void:
	if mobile_safe_materials_enabled:
		return
	var world := get_node_or_null("UnityParityWorldEnvironment") as WorldEnvironment
	if world == null:
		world = WorldEnvironment.new()
		world.name = "UnityParityWorldEnvironment"
		add_child(world)
	var skybox_background := _profile_color("environment.backgroundColor", UNITY_SKYBOX_FRAME_BACKGROUND_COLOR)
	var ambient_probe_floor := _profile_color("environment.ambientProbeFloorColor", UNITY_AMBIENT_PROBE_FLOOR_COLOR)
	var environment := Environment.new()
	var sky_material := ProceduralSkyMaterial.new()
	sky_material.sky_top_color = UNITY_SKYBOX_TOP_COLOR
	sky_material.sky_horizon_color = UNITY_SKYBOX_HORIZON_COLOR
	sky_material.ground_bottom_color = UNITY_SKYBOX_GROUND_COLOR
	sky_material.ground_horizon_color = UNITY_SKYBOX_HORIZON_COLOR
	var sky := Sky.new()
	sky.sky_material = sky_material
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = skybox_background
	environment.sky = sky
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color = ambient_probe_floor
	environment.ambient_light_energy = 1.0
	world.environment = environment
	_render_profile["cameraBackgroundColor"] = UNITY_CAMERA_BACKGROUND
	_render_profile["cameraClearFlags"] = "Skybox"
	_render_profile["skyboxMaterial"] = "Default-Skybox"
	_render_profile["skyboxImplementation"] = "UnityDefaultSkyboxFrameColor"
	_render_profile["skyboxBackgroundColor"] = skybox_background
	_render_profile["skyboxTopColor"] = UNITY_SKYBOX_TOP_COLOR
	_render_profile["skyboxHorizonColor"] = UNITY_SKYBOX_HORIZON_COLOR
	_render_profile["ambientSkyColor"] = Color(0.212, 0.227, 0.259, 1.0)
	_render_profile["ambientProbeFloorColor"] = ambient_probe_floor
	_render_profile["ambientLightSource"] = "UnityAmbientProbe"
	_render_profile["ambientMode"] = 0
	_render_profile["ambientIntensity"] = 1.0


func _hide_direct_visual_overlay_when_disabled() -> void:
	if diagnostics_visual_enabled:
		return
	var overlay := get_node_or_null("DirectVisualOverlay") as CanvasLayer
	if overlay != null:
		overlay.visible = false
		for child in overlay.get_children():
			if child is CanvasItem:
				(child as CanvasItem).visible = false
	for node_name in ["DirectVisualCourt", "DirectVisualBackboard", "DirectVisualBall"]:
		var direct_visual := get_node_or_null(node_name) as Node3D
		if direct_visual != null:
			direct_visual.visible = false


func _snapshot_node3d(node: Node3D) -> Dictionary:
	if node == null:
		return {
			"present": false
		}
	var result := {
		"present": true,
		"name": node.name,
		"path": str(node.get_path()),
		"visible": node.visible,
		"position": node.position,
		"globalPosition": node.global_position,
		"rotation": node.rotation,
		"rotationDegrees": node.rotation_degrees,
		"scale": node.scale
	}
	if node is Camera3D:
		result["fov"] = (node as Camera3D).fov
		if node.has_meta("unity_euler_hint"):
			result["unityEulerHint"] = node.get_meta("unity_euler_hint")
		if node.has_meta("unity_fov_hint"):
			result["unityFovHint"] = node.get_meta("unity_fov_hint")
		if node.has_meta("unity_rotation"):
			result["unityRotation"] = node.get_meta("unity_rotation")
	return result


func _snapshot_area3d(area: Area3D) -> Dictionary:
	var snapshot := _snapshot_node3d(area)
	if area == null:
		return snapshot
	snapshot["monitoring"] = area.monitoring
	snapshot["monitorable"] = area.monitorable
	snapshot["collisionLayer"] = area.collision_layer
	snapshot["collisionMask"] = area.collision_mask
	var collision := area.get_node_or_null("CollisionShape3D") as CollisionShape3D
	var box := collision.shape as BoxShape3D if collision != null else null
	if box != null:
		snapshot["size"] = box.size
	return snapshot


func _snapshot_current_ball() -> Dictionary:
	if current_ball == null or not is_instance_valid(current_ball):
		return {
			"present": false
		}
	var snapshot := _snapshot_node3d(current_ball)
	snapshot["frozen"] = current_ball.freeze
	snapshot["linearVelocity"] = current_ball.linear_velocity
	snapshot["angularVelocity"] = current_ball.angular_velocity
	snapshot["mass"] = current_ball.mass
	snapshot["gravityScale"] = current_ball.gravity_scale
	snapshot["contactMonitor"] = current_ball.contact_monitor
	snapshot["maxContactsReported"] = current_ball.max_contacts_reported
	var material := current_ball.physics_material_override
	var mesh := current_ball.get_node_or_null("BallMesh") as MeshInstance3D
	var mesh_material := mesh.material_override as StandardMaterial3D if mesh != null else null
	var collision := current_ball.get_node_or_null("BallCollision") as CollisionShape3D
	var sphere := collision.shape as SphereShape3D if collision != null else null
	snapshot["radius"] = sphere.radius if sphere != null else 0.0
	snapshot["bounce"] = material.bounce if material != null else 0.0
	snapshot["friction"] = material.friction if material != null else 0.0
	snapshot["meshColor"] = mesh_material.albedo_color if mesh_material != null else Color.BLACK
	return snapshot


func _apply_mobile_safe_scene_profile() -> void:
	_render_profile = {
		"meshInstanceCount": 0,
		"shadowCastingDisabled": true,
		"usesUnshadedMaterials": mobile_safe_materials_enabled,
		"usesGodot3DRenderer": true,
		"lightsDisabled": true,
		"visualProfile": "wechat-mobile-safe" if mobile_safe_materials_enabled else "unity-parity-local",
		"unityRenderProfilePath": UNITY_RENDER_PROFILE_PATH,
		"unityRenderProfileLoaded": not _unity_render_profile.is_empty(),
		"assetMaterialOverrideCount": 0,
		"usesImportedMaterials": not mobile_safe_materials_enabled
	}
	var court := get_node_or_null("BasketballCourtAsset")
	if court != null:
		_apply_scene_asset_profile(court, _material(Color(0.06, 0.37, 0.32, 1.0)))
		if not mobile_safe_materials_enabled:
			_render_profile["courtTextureApplied"] = _apply_unity_court_texture(court)
	var stand := get_node_or_null("BasketballStandAsset")
	if stand != null:
		_apply_scene_asset_profile(stand, _material(Color(0.92, 0.96, 1.0, 1.0)))
	var light := get_node_or_null("DirectionalLight3D") as Light3D
	if light != null:
		light.global_transform = Transform3D(_unity_basis(UNITY_DIRECTIONAL_LIGHT_ROTATION), UNITY_DIRECTIONAL_LIGHT_POSITION)
		light.light_color = _profile_color("directionalLight.color", UNITY_DIRECTIONAL_LIGHT_COLOR)
		light.set_meta("unity_intensity", UNITY_DIRECTIONAL_LIGHT_INTENSITY)
		if mobile_safe_materials_enabled:
			light.shadow_enabled = false
			light.light_energy = 0.0
			light.visible = false
		else:
			light.shadow_enabled = true
			light.light_energy = _profile_float("directionalLight.energy", UNITY_DIRECTIONAL_LIGHT_INTENSITY)
			light.shadow_bias = _profile_float("directionalLight.shadowBias", 0.05)
			light.shadow_normal_bias = _profile_float("directionalLight.shadowNormalBias", 0.4)
			light.shadow_blur = _profile_float("directionalLight.shadowBlur", 0.25)
			light.shadow_opacity = _profile_float("directionalLight.shadowOpacity", 0.83)
			light.light_angular_distance = _profile_float("directionalLight.lightAngularDistance", 0.8)
			if light is DirectionalLight3D:
				(light as DirectionalLight3D).directional_shadow_max_distance = _profile_float("directionalLight.directionalShadowMaxDistance", 65.0)
			light.visible = true
		_render_profile["lightsDisabled"] = not light.visible and is_zero_approx(light.light_energy)
		_render_profile["directionalLightUnityIntensity"] = UNITY_DIRECTIONAL_LIGHT_INTENSITY
		_render_profile["directionalLightGodotEnergy"] = light.light_energy


func _apply_scene_asset_profile(node: Node, material: Material) -> void:
	if node is MeshInstance3D:
		var mesh_instance := node as MeshInstance3D
		if mobile_safe_materials_enabled:
			mesh_instance.material_override = material
		else:
			_apply_untextured_imported_material_compensation(mesh_instance)
		mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if mobile_safe_materials_enabled else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		_render_profile["meshInstanceCount"] = int(_render_profile.get("meshInstanceCount", 0)) + 1
		_render_profile["shadowCastingDisabled"] = bool(_render_profile.get("shadowCastingDisabled", true)) and mesh_instance.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if mesh_instance.material_override != null:
			_render_profile["assetMaterialOverrideCount"] = int(_render_profile.get("assetMaterialOverrideCount", 0)) + 1
		if mobile_safe_materials_enabled:
			_render_profile["usesUnshadedMaterials"] = bool(_render_profile.get("usesUnshadedMaterials", true)) and material is StandardMaterial3D and (material as StandardMaterial3D).shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED
	for child in node.get_children():
		_apply_scene_asset_profile(child, material)


func _apply_untextured_imported_material_compensation(mesh_instance: MeshInstance3D) -> void:
	var mesh := mesh_instance.mesh
	if mesh == null:
		return
	var scale := _profile_color("importedMaterials.untexturedGodotAlbedoScale", Color.WHITE)
	if _color_close(scale, Color.WHITE, 0.0001):
		return
	var applied_count := 0
	var preserved_override_count := 0
	for surface_index in mesh.get_surface_count():
		var active_material := mesh_instance.get_active_material(surface_index)
		if not (active_material is StandardMaterial3D):
			continue
		var standard_material := active_material as StandardMaterial3D
		if standard_material.albedo_texture != null:
			continue
		if mesh_instance.get_surface_override_material(surface_index) != null:
			preserved_override_count += 1
			continue
		var compensated_material := standard_material.duplicate() as StandardMaterial3D
		compensated_material.albedo_color = Color(
			standard_material.albedo_color.r * scale.r,
			standard_material.albedo_color.g * scale.g,
			standard_material.albedo_color.b * scale.b,
			standard_material.albedo_color.a
		)
		mesh_instance.set_surface_override_material(surface_index, compensated_material)
		applied_count += 1
	var profiled_count := applied_count + preserved_override_count
	if profiled_count > 0:
		_render_profile["untexturedMaterialCompensationRule"] = _profile_string(
			"importedMaterials.compensationRule",
			"unity-built-in-gamma-standard-untextured-material-v1"
		)
		_render_profile["untexturedMaterialCompensationScale"] = scale
		_render_profile["untexturedMaterialCompensationSurfaceCount"] = (
			int(_render_profile.get("untexturedMaterialCompensationSurfaceCount", 0)) + profiled_count
		)


func _apply_unity_court_texture(node: Node) -> bool:
	var texture_path := _profile_string("court.material.texture", "res://assets/basketball/models/12_unity_runtime.png")
	var texture := load(texture_path) as Texture2D
	if texture == null:
		return false
	return _apply_texture_to_named_mesh(node, "Court", texture)


func _apply_texture_to_named_mesh(node: Node, mesh_name: String, texture: Texture2D) -> bool:
	var applied := false
	if node is MeshInstance3D and node.name == mesh_name:
		var mesh_instance := node as MeshInstance3D
		var mesh := mesh_instance.mesh
		if mesh != null and mesh.get_surface_count() > 0:
			var material := _unity_court_material(
				_profile_color("court.material.godotAlbedoColor", UNITY_STANDARD_GAMMA_TEXTURE_COMPENSATION),
				texture
			)
			mesh_instance.set_surface_override_material(0, material)
			applied = true
	for child in node.get_children():
		applied = _apply_texture_to_named_mesh(child, mesh_name, texture) or applied
	return applied


func _ensure_mesh_box(node_name: String, size: Vector3, position: Vector3, color: Color, direct_visual: bool = false) -> MeshInstance3D:
	var existing := get_node_or_null(node_name) as MeshInstance3D
	if existing != null:
		existing.position = position
		existing.material_override = _direct_visual_material(color) if direct_visual else _material(color)
		existing.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if direct_visual:
			existing.visible = true
		return existing
	var mesh_instance := MeshInstance3D.new()
	mesh_instance.name = node_name
	var mesh := BoxMesh.new()
	mesh.size = size
	mesh_instance.mesh = mesh
	mesh_instance.position = position
	mesh_instance.material_override = _direct_visual_material(color) if direct_visual else _material(color)
	mesh_instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(mesh_instance)
	return mesh_instance


func _direct_visual_material(color: Color) -> ShaderMaterial:
	var shader := Shader.new()
	shader.code = "shader_type spatial;\nrender_mode unshaded, depth_test_disabled, cull_disabled;\nvoid fragment() {\n\tALBEDO = vec3(%.4f, %.4f, %.4f);\n\tALPHA = %.4f;\n}\n" % [color.r, color.g, color.b, color.a]
	var material := ShaderMaterial.new()
	material.shader = shader
	material.set_meta("direct_visual_color", color)
	return material


func _material(color: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = 0.75
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	return material


func _lit_material(color: Color) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.roughness = 0.75
	return material


func _unity_court_material(color: Color, texture: Texture2D = null) -> StandardMaterial3D:
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	material.diffuse_mode = _profile_int("court.material.diffuseMode", 1)
	material.roughness = _profile_float("court.material.roughness", 0.65)
	material.metallic = _profile_float("court.material.metallic", 0.025)
	material.metallic_specular = _profile_float("court.material.metallicSpecular", 0.7)
	if texture != null:
		material.albedo_texture = texture
	return material


func _unity_basis(unity_rotation: Quaternion) -> Basis:
	var right := unity_rotation * Vector3.RIGHT
	var up := unity_rotation * Vector3.UP
	var forward := unity_rotation * Vector3(0.0, 0.0, 1.0)
	return Basis(right, up, -forward).orthonormalized()
