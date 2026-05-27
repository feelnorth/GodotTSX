extends SceneTree

const CAPTURE_SIZE := Vector2i(512, 512)
const WAIT_FRAMES := 8
const SHADER_PATH := "res://shaders/unity_standard_compat.gdshader"

const VARIANTS := {
	"baseline": {"ambient": 0.2, "directional": 1.0},
	"ambient020": {"ambient": 0.2, "directional": 0.0},
	"ambient100": {"ambient": 1.0, "directional": 0.0},
	"direct100": {"ambient": 0.0, "directional": 1.0},
}


func _init() -> void:
	call_deferred("_capture")


func _capture() -> void:
	var variant_name := OS.get_environment("JSBRADGE_COMPAT_PROBE_VARIANT").strip_edges()
	if variant_name == "":
		variant_name = "baseline"
	if not VARIANTS.has(variant_name):
		push_error("Unknown Unity Standard compatibility probe variant: %s" % variant_name)
		quit(1)
		return

	var shader := load(SHADER_PATH) as Shader
	if shader == null:
		push_error("Unity Standard compatibility shader not found: %s" % SHADER_PATH)
		quit(1)
		return

	var output_path := OS.get_environment("JSBRADGE_COMPAT_PROBE_OUTPUT").strip_edges()
	if output_path == "":
		output_path = ProjectSettings.globalize_path("res://.generated-checks/unity-standard-compat/%s.png" % variant_name)
	if output_path.begins_with("res://"):
		output_path = ProjectSettings.globalize_path(output_path)
	DirAccess.make_dir_recursive_absolute(output_path.get_base_dir())

	DisplayServer.window_set_size(CAPTURE_SIZE)
	root.size = CAPTURE_SIZE
	root.msaa_3d = Viewport.MSAA_DISABLED
	root.screen_space_aa = Viewport.SCREEN_SPACE_AA_DISABLED

	var variant: Dictionary = VARIANTS[variant_name]
	var scene := Node3D.new()
	root.add_child(scene)
	_configure_environment(scene)
	_create_camera(scene)
	_create_light(scene, float(variant["directional"]))
	_create_quad(scene, shader, "orange", Vector3(-1.5, 0.7, 0.0), Color(1.0, 0.55, 0.25, 1.0), float(variant["ambient"]), 0.0)
	_create_quad(scene, shader, "teal", Vector3(0.0, 0.7, 0.0), Color(0.1, 0.48, 0.55, 1.0), float(variant["ambient"]), 0.0)
	_create_quad(scene, shader, "white", Vector3(1.5, 0.7, 0.0), Color(0.8, 0.8, 0.8, 1.0), float(variant["ambient"]), 0.0)
	_create_quad(scene, shader, "gray", Vector3(-0.75, -0.9, 0.0), Color(0.35, 0.35, 0.35, 1.0), float(variant["ambient"]), 0.0)
	_create_quad(scene, shader, "angledOrange", Vector3(0.95, -0.9, 0.0), Color(1.0, 0.55, 0.25, 1.0), float(variant["ambient"]), deg_to_rad(45.0))

	for frame_index in WAIT_FRAMES:
		await process_frame

	var image := root.get_texture().get_image()
	if image == null or image.is_empty():
		push_error("Unity Standard compatibility probe produced an empty image.")
		quit(1)
		return
	var save_error := image.save_png(output_path)
	if save_error != OK:
		push_error("Failed to save Unity Standard compatibility probe: %s" % save_error)
		quit(1)
		return
	print("[JsBradge] Unity Standard compatibility probe saved (%s): %s" % [variant_name, output_path])
	quit(0)


func _configure_environment(scene: Node3D) -> void:
	var world := WorldEnvironment.new()
	var environment := Environment.new()
	environment.background_mode = Environment.BG_COLOR
	environment.background_color = Color(0.25, 0.25, 0.25, 1.0)
	environment.ambient_light_source = Environment.AMBIENT_SOURCE_DISABLED
	world.environment = environment
	scene.add_child(world)


func _create_camera(scene: Node3D) -> void:
	var camera := Camera3D.new()
	camera.name = "ProbeCamera"
	camera.projection = Camera3D.PROJECTION_ORTHOGONAL
	camera.size = 4.0
	camera.near = 0.1
	camera.far = 100.0
	camera.position = Vector3(0.0, 0.0, 10.0)
	camera.rotation = Vector3.ZERO
	scene.add_child(camera)
	camera.current = true


func _create_light(scene: Node3D, energy: float) -> void:
	var light := DirectionalLight3D.new()
	light.name = "ProbeDirectionalLight"
	light.light_color = Color.WHITE
	light.light_energy = energy
	light.shadow_enabled = false
	light.rotation = Vector3.ZERO
	scene.add_child(light)


func _create_quad(scene: Node3D, shader: Shader, quad_name: String, position: Vector3, color: Color, ambient: float, y_rotation: float) -> void:
	var mesh_instance := MeshInstance3D.new()
	mesh_instance.name = quad_name
	var mesh := QuadMesh.new()
	mesh.size = Vector2(0.9, 0.9)
	mesh_instance.mesh = mesh
	mesh_instance.position = position
	mesh_instance.rotation = Vector3(0.0, y_rotation, 0.0)

	var material := ShaderMaterial.new()
	material.shader = shader
	material.set_shader_parameter("unity_albedo_color", color)
	material.set_shader_parameter("unity_ambient_color", Color(ambient, ambient, ambient, 1.0))
	material.set_shader_parameter("unity_use_texture", false)
	_apply_optional_float_parameter(material, "unity_direct_diffuse_scale", "JSBRADGE_COMPAT_DIFFUSE_SCALE")
	_apply_optional_float_parameter(material, "unity_direct_specular_scale", "JSBRADGE_COMPAT_SPECULAR_SCALE")
	_apply_optional_float_parameter(material, "unity_direct_specular_power", "JSBRADGE_COMPAT_SPECULAR_POWER")
	_apply_optional_float_parameter(material, "unity_direct_specular_albedo_power", "JSBRADGE_COMPAT_SPECULAR_ALBEDO_POWER")
	_apply_optional_float_parameter(material, "unity_direct_albedo_compensation", "JSBRADGE_COMPAT_ALBEDO_COMPENSATION")
	_apply_optional_float_parameter(material, "unity_direct_output_scale", "JSBRADGE_COMPAT_DIRECT_OUTPUT_SCALE")
	mesh_instance.material_override = material
	scene.add_child(mesh_instance)


func _apply_optional_float_parameter(material: ShaderMaterial, parameter_name: String, env_name: String) -> void:
	var value := OS.get_environment(env_name).strip_edges()
	if value == "":
		return
	if not value.is_valid_float():
		push_error("Invalid %s value: %s" % [env_name, value])
		quit(1)
		return
	material.set_shader_parameter(parameter_name, value.to_float())
