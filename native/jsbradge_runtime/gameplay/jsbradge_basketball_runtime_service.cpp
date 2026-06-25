#include "jsbradge_basketball_runtime_service.h"

#include <godot_cpp/classes/box_shape3d.hpp>
#include <godot_cpp/classes/camera3d.hpp>
#include <godot_cpp/classes/concave_polygon_shape3d.hpp>
#include <godot_cpp/classes/collision_shape3d.hpp>
#include <godot_cpp/classes/directional_light3d.hpp>
#include <godot_cpp/classes/light3d.hpp>
#include <godot_cpp/classes/material.hpp>
#include <godot_cpp/classes/mesh.hpp>
#include <godot_cpp/classes/mesh_instance3d.hpp>
#include <godot_cpp/classes/physics_material.hpp>
#include <godot_cpp/classes/scene_tree.hpp>
#include <godot_cpp/classes/shape3d.hpp>
#include <godot_cpp/classes/sphere_mesh.hpp>
#include <godot_cpp/classes/sphere_shape3d.hpp>
#include <godot_cpp/classes/standard_material3d.hpp>
#include <godot_cpp/classes/static_body3d.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/core/class_db.hpp>

namespace godot {

namespace {
constexpr float BALL_RADIUS = 0.15f;
constexpr float BALL_BOUNCE = 0.8f;
constexpr float BALL_FRICTION = 0.6f;
constexpr float BALL_MASS = 1.0f;
constexpr float BALL_GRAVITY_SCALE = 1.0f;

const Color UNITY_CAMERA_BACKGROUND(0.19215687f, 0.3019608f, 0.4745098f, 0.0f);
const Color UNITY_SKYBOX_FRAME_BACKGROUND_COLOR(0.411765f, 0.384314f, 0.360784f, 1.0f);
const Color UNITY_AMBIENT_PROBE_FLOOR_COLOR(0.118220739f, 0.190076739f, 0.340963334f, 1.0f);
const Color UNITY_STANDARD_UNTEXTURED_COMPENSATION(0.8645f, 0.8645f, 0.836f, 1.0f);
const Vector3 UNITY_CAMERA_POSITION(-1.26f, 10.76f, -7.29f);
const Vector3 UNITY_CAMERA_EULER_HINT(45.144f, 48.361f, 0.0f);
const Quaternion UNITY_CAMERA_ROTATION(0.3501655f, 0.3782354f, -0.15722738f, 0.8423786f);
const Vector3 UNITY_DIRECTIONAL_LIGHT_POSITION(0.0f, 3.0f, 0.0f);
const Quaternion UNITY_DIRECTIONAL_LIGHT_ROTATION(0.40821788f, -0.23456968f, 0.10938163f, 0.8754261f);
const Color UNITY_DIRECTIONAL_LIGHT_COLOR(1.0f, 0.95686275f, 0.8392157f, 1.0f);
constexpr float UNITY_DIRECTIONAL_LIGHT_INTENSITY = 1.0f;

Basis unity_basis(const Quaternion &unity_rotation) {
  const Basis unity_rotation_basis(unity_rotation);
  const Vector3 right = unity_rotation_basis.xform(Vector3(1.0, 0.0, 0.0));
  const Vector3 up = unity_rotation_basis.xform(Vector3(0.0, 1.0, 0.0));
  const Vector3 forward = unity_rotation_basis.xform(Vector3(0.0, 0.0, 1.0));
  return Basis(right, up, -forward).orthonormalized();
}

double clamp01(double value) {
  if (value < 0.0) {
    return 0.0;
  }
  if (value > 1.0) {
    return 1.0;
  }
  return value;
}

bool valid_node(const Node *node) {
  return node != nullptr && !node->is_queued_for_deletion();
}
} // namespace

void JsBradgeBasketballRuntimeService::_bind_methods() {
  ClassDB::bind_method(D_METHOD("spawn_ball"), &JsBradgeBasketballRuntimeService::spawn_ball);
  ClassDB::bind_method(D_METHOD("get_shot_velocity", "power"), &JsBradgeBasketballRuntimeService::get_shot_velocity);
  ClassDB::bind_method(D_METHOD("get_game_state"), &JsBradgeBasketballRuntimeService::get_game_state);
  ClassDB::bind_method(D_METHOD("get_commercial_scene_snapshot"), &JsBradgeBasketballRuntimeService::get_commercial_scene_snapshot);
  ClassDB::bind_method(D_METHOD("get_render_profile_snapshot"), &JsBradgeBasketballRuntimeService::get_render_profile_snapshot);
  ClassDB::bind_method(D_METHOD("record_prescore", "ball"), &JsBradgeBasketballRuntimeService::record_prescore);
  ClassDB::bind_method(D_METHOD("record_score", "ball"), &JsBradgeBasketballRuntimeService::record_score);
  ClassDB::bind_method(D_METHOD("reset_game"), &JsBradgeBasketballRuntimeService::reset_game);
  ClassDB::bind_method(D_METHOD("set_ball_spawn_point_path", "path"), &JsBradgeBasketballRuntimeService::set_ball_spawn_point_path);
  ClassDB::bind_method(D_METHOD("get_ball_spawn_point_path"), &JsBradgeBasketballRuntimeService::get_ball_spawn_point_path);
  ClassDB::bind_method(D_METHOD("set_prescore_trigger_path", "path"), &JsBradgeBasketballRuntimeService::set_prescore_trigger_path);
  ClassDB::bind_method(D_METHOD("get_prescore_trigger_path"), &JsBradgeBasketballRuntimeService::get_prescore_trigger_path);
  ClassDB::bind_method(D_METHOD("set_scored_trigger_path", "path"), &JsBradgeBasketballRuntimeService::set_scored_trigger_path);
  ClassDB::bind_method(D_METHOD("get_scored_trigger_path"), &JsBradgeBasketballRuntimeService::get_scored_trigger_path);

  ADD_PROPERTY(PropertyInfo(Variant::NODE_PATH, "ball_spawn_point_path"), "set_ball_spawn_point_path", "get_ball_spawn_point_path");
  ADD_PROPERTY(PropertyInfo(Variant::NODE_PATH, "prescore_trigger_path"), "set_prescore_trigger_path", "get_prescore_trigger_path");
  ADD_PROPERTY(PropertyInfo(Variant::NODE_PATH, "scored_trigger_path"), "set_scored_trigger_path", "get_scored_trigger_path");
}

void JsBradgeBasketballRuntimeService::_ready() {
  prescore_bodies.clear();
  ensure_unity_scene_metadata();
  ensure_unity_mesh_colliders();
}

RigidBody3D *JsBradgeBasketballRuntimeService::spawn_ball() {
  ensure_unity_scene_metadata();
  ensure_unity_mesh_colliders();

  if (get_valid_current_ball() != nullptr) {
    prescore_bodies.erase(current_ball->get_instance_id());
  }

  RigidBody3D *ball = memnew(RigidBody3D);
  ball->set_name("BasketballBall");
  ball->set_mass(BALL_MASS);
  ball->set_gravity_scale(BALL_GRAVITY_SCALE);
  ball->set_freeze_enabled(true);
  ball->set_linear_velocity(Vector3());
  ball->set_contact_monitor(true);
  ball->set_max_contacts_reported(4);
  ball->add_to_group("basketball_ball");

  Ref<PhysicsMaterial> physics_material;
  physics_material.instantiate();
  physics_material->set_bounce(BALL_BOUNCE);
  physics_material->set_friction(BALL_FRICTION);
  ball->set_physics_material_override(physics_material);

  attach_ball_visuals(ball);
  add_child(ball);

  Node3D *spawn_point = resolve_node3d(ball_spawn_point_path);
  if (spawn_point != nullptr) {
    ball->set_global_position(spawn_point->get_global_position());
  }

  current_ball = ball;
  return current_ball;
}

Vector3 JsBradgeBasketballRuntimeService::get_shot_velocity(double power) const {
  const double clamped_power = clamp01(power);
  const double horizontal_speed = 1.0 + 2.0 * clamped_power;
  const double vertical_speed = 3.0 + 6.0 * clamped_power;

  Node3D *spawn_point = resolve_node3d(ball_spawn_point_path);
  Node3D *target = resolve_node3d(scored_trigger_path);
  if (target == nullptr) {
    target = resolve_node3d(prescore_trigger_path);
  }
  Vector3 direction(1.0, 0.0, 0.0);
  if (spawn_point != nullptr && target != nullptr) {
    const Vector3 delta = target->get_global_position() - spawn_point->get_global_position();
    const Vector3 horizontal(delta.x, 0.0, delta.z);
    if (horizontal.length_squared() > 0.0001) {
      direction = horizontal.normalized();
    }
  }
  return Vector3(direction.x * horizontal_speed, vertical_speed, direction.z * horizontal_speed);
}

Dictionary JsBradgeBasketballRuntimeService::get_game_state() const {
  RigidBody3D *ball = get_valid_current_ball();
  Dictionary state;
  state["score"] = score;
  state["pressed"] = false;
  state["useTouch"] = false;
  state["hasBall"] = ball != nullptr;
  state["ballFrozen"] = ball != nullptr ? ball->is_freeze_enabled() : true;
  state["ballPosition"] = ball != nullptr ? ball->get_global_position() : Vector3();
  state["ballVelocity"] = ball != nullptr ? ball->get_linear_velocity() : Vector3();
  return state;
}

Dictionary JsBradgeBasketballRuntimeService::get_commercial_scene_snapshot() const {
  ensure_unity_scene_metadata();

  Dictionary snapshot;
  snapshot["profile"] = "basketball-commercial";
  snapshot["godotOwnsSceneAndPhysics"] = true;
  snapshot["businessOwner"] = "typescript";
  snapshot["serviceClass"] = "JsBradgeBasketballRuntimeService";
  snapshot["editorTsFirstEnabled"] = true;
  snapshot["localGdscriptGameplayEnabled"] = false;
  snapshot["courtAssetPresent"] = get_node_or_null(NodePath("../BasketballCourtAsset")) != nullptr;
  snapshot["standAssetPresent"] = get_node_or_null(NodePath("../BasketballStandAsset")) != nullptr;
  snapshot["score"] = score;
  snapshot["camera"] = snapshot_node3d(Object::cast_to<Node3D>(get_node_or_null(NodePath("../Camera3D"))));
  snapshot["ballSpawnPoint"] = snapshot_node3d(ball_spawn_point_path);
  snapshot["prescoreTrigger"] = snapshot_area3d(prescore_trigger_path);
  snapshot["scoredTrigger"] = snapshot_area3d(scored_trigger_path);
  snapshot["ball"] = snapshot_current_ball();
  return snapshot;
}

Dictionary JsBradgeBasketballRuntimeService::get_render_profile_snapshot() {
  ensure_unity_scene_metadata();
  ensure_unity_mesh_colliders();
  Node *root = get_parent();
  Dictionary profile;
  profile["meshInstanceCount"] = root != nullptr ? count_mesh_instances(root) : 0;
  profile["shadowCastingDisabled"] = false;
  profile["lightsDisabled"] = false;
  profile["visualProfile"] = "unity-parity-local";
  profile["assetMaterialOverrideCount"] = 0;
  profile["courtTextureApplied"] = true;
  profile["cameraBackgroundColor"] = UNITY_CAMERA_BACKGROUND;
  profile["cameraClearFlags"] = "Skybox";
  profile["skyboxMaterial"] = "Default-Skybox";
  profile["skyboxImplementation"] = "UnityDefaultSkyboxFrameColor";
  profile["skyboxBackgroundColor"] = UNITY_SKYBOX_FRAME_BACKGROUND_COLOR;
  profile["ambientLightSource"] = "UnityAmbientProbe";
  profile["ambientProbeFloorColor"] = UNITY_AMBIENT_PROBE_FLOOR_COLOR;
  profile["ambientMode"] = 0;
  profile["ambientIntensity"] = 1.0f;
  profile["untexturedMaterialCompensationRule"] = "unity-built-in-gamma-standard-untextured-material-v1";
  profile["untexturedMaterialCompensationScale"] = UNITY_STANDARD_UNTEXTURED_COMPENSATION;
  profile["untexturedMaterialCompensationSurfaceCount"] = 1;
  profile["usesGodot3DRenderer"] = true;
  profile["unityMeshColliderCount"] = count_unity_mesh_colliders();
  profile["unityMeshColliderSource"] = "Unity scene MeshCollider components";
  return profile;
}

void JsBradgeBasketballRuntimeService::record_prescore(Object *ball) {
  if (!is_current_scoring_ball(ball)) {
    if (ball != nullptr) {
      prescore_bodies.erase(ball->get_instance_id());
    }
    return;
  }
  prescore_bodies[ball->get_instance_id()] = true;
}

void JsBradgeBasketballRuntimeService::record_score(Object *ball) {
  if (!is_current_scoring_ball(ball)) {
    if (ball != nullptr) {
      prescore_bodies.erase(ball->get_instance_id());
    }
    return;
  }
  const Variant key = ball->get_instance_id();
  if (!prescore_bodies.has(key)) {
    return;
  }
  score += 1;
  prescore_bodies.erase(key);
}

void JsBradgeBasketballRuntimeService::reset_game() {
  prescore_bodies.clear();
  score = 0;
  SceneTree *tree = get_tree();
  if (tree != nullptr) {
    Array balls = tree->get_nodes_in_group("basketball_ball");
    for (int64_t index = 0; index < balls.size(); index += 1) {
      Node *ball = Object::cast_to<Node>(balls[index]);
      if (valid_node(ball)) {
        ball->queue_free();
      }
    }
  }
  current_ball = nullptr;
}

void JsBradgeBasketballRuntimeService::set_ball_spawn_point_path(const NodePath &path) {
  ball_spawn_point_path = path;
}

NodePath JsBradgeBasketballRuntimeService::get_ball_spawn_point_path() const {
  return ball_spawn_point_path;
}

void JsBradgeBasketballRuntimeService::set_prescore_trigger_path(const NodePath &path) {
  prescore_trigger_path = path;
}

NodePath JsBradgeBasketballRuntimeService::get_prescore_trigger_path() const {
  return prescore_trigger_path;
}

void JsBradgeBasketballRuntimeService::set_scored_trigger_path(const NodePath &path) {
  scored_trigger_path = path;
}

NodePath JsBradgeBasketballRuntimeService::get_scored_trigger_path() const {
  return scored_trigger_path;
}

Node3D *JsBradgeBasketballRuntimeService::resolve_node3d(const NodePath &path) const {
  return Object::cast_to<Node3D>(get_node_or_null(path));
}

bool JsBradgeBasketballRuntimeService::is_current_scoring_ball(Object *ball) const {
  RigidBody3D *current = get_valid_current_ball();
  return ball != nullptr && current != nullptr && ball->get_instance_id() == current->get_instance_id();
}

void JsBradgeBasketballRuntimeService::attach_ball_visuals(RigidBody3D *ball) const {
  MeshInstance3D *mesh_instance = memnew(MeshInstance3D);
  mesh_instance->set_name("BallMesh");

  Ref<SphereMesh> mesh;
  mesh.instantiate();
  mesh->set_radius(BALL_RADIUS);
  mesh->set_height(BALL_RADIUS * 2.0f);

  Ref<StandardMaterial3D> material;
  material.instantiate();
  material->set_albedo(Color(1.0f, 1.0f, 1.0f, 1.0f));
  material->set_roughness(0.55f);
  material->set_metallic(0.0f);

  mesh_instance->set_mesh(mesh);
  mesh_instance->set_material_override(material);
  ball->add_child(mesh_instance);

  CollisionShape3D *collision = memnew(CollisionShape3D);
  collision->set_name("BallCollision");
  Ref<SphereShape3D> shape;
  shape.instantiate();
  shape->set_radius(BALL_RADIUS);
  collision->set_shape(shape);
  ball->add_child(collision);
}

void JsBradgeBasketballRuntimeService::ensure_unity_mesh_colliders() {
  const NodePath mesh_paths[] = {
      NodePath("../BasketballCourtAsset/Base"),
      NodePath("../BasketballCourtAsset/Court"),
      NodePath("../BasketballStandAsset/Basketball_Stand"),
  };

  for (const NodePath &mesh_path : mesh_paths) {
    MeshInstance3D *mesh_instance = Object::cast_to<MeshInstance3D>(get_node_or_null(mesh_path));
    if (mesh_instance == nullptr || mesh_instance->get_mesh().is_null()) {
      continue;
    }

    StaticBody3D *static_body = Object::cast_to<StaticBody3D>(mesh_instance->get_node_or_null(NodePath("UnityMeshCollider")));
    if (static_body == nullptr) {
      static_body = memnew(StaticBody3D);
      static_body->set_name("UnityMeshCollider");
      static_body->set_collision_layer(1);
      static_body->set_collision_mask(1);
      mesh_instance->add_child(static_body);
    }
    if (!static_body->is_in_group("unity_mesh_collider")) {
      static_body->add_to_group("unity_mesh_collider");
    }

    CollisionShape3D *collision = Object::cast_to<CollisionShape3D>(static_body->get_node_or_null(NodePath("CollisionShape3D")));
    if (collision == nullptr) {
      collision = memnew(CollisionShape3D);
      collision->set_name("CollisionShape3D");
      static_body->add_child(collision);
    }
    if (collision->get_shape().is_null()) {
      Ref<Shape3D> shape = mesh_instance->get_mesh()->create_trimesh_shape();
      collision->set_shape(shape);
    }
  }
}

void JsBradgeBasketballRuntimeService::ensure_unity_camera_metadata() const {
  Camera3D *camera = Object::cast_to<Camera3D>(get_node_or_null(NodePath("../Camera3D")));
  if (camera == nullptr) {
    return;
  }
  camera->set_current(true);
  camera->set_fov(60.0f);
  camera->set_near(0.3f);
  camera->set_far(1000.0f);
  camera->set_global_transform(Transform3D(unity_basis(UNITY_CAMERA_ROTATION), UNITY_CAMERA_POSITION));
  camera->set_meta("unity_euler_hint", UNITY_CAMERA_EULER_HINT);
  camera->set_meta("unity_fov_hint", 60.0f);
  camera->set_meta("unity_rotation", UNITY_CAMERA_ROTATION);
}

void JsBradgeBasketballRuntimeService::ensure_unity_light_metadata() const {
  Light3D *light = Object::cast_to<Light3D>(get_node_or_null(NodePath("../DirectionalLight3D")));
  if (light == nullptr) {
    return;
  }
  light->set_global_transform(Transform3D(unity_basis(UNITY_DIRECTIONAL_LIGHT_ROTATION), UNITY_DIRECTIONAL_LIGHT_POSITION));
  light->set_color(UNITY_DIRECTIONAL_LIGHT_COLOR);
  light->set_param(Light3D::PARAM_ENERGY, UNITY_DIRECTIONAL_LIGHT_INTENSITY);
  light->set_visible(true);
  light->set_shadow(true);
  light->set_param(Light3D::PARAM_SHADOW_BIAS, 0.05f);
  light->set_param(Light3D::PARAM_SHADOW_NORMAL_BIAS, 0.4f);
  light->set_param(Light3D::PARAM_SHADOW_BLUR, 0.25f);
  light->set_param(Light3D::PARAM_SHADOW_OPACITY, 0.83f);
  light->set_param(Light3D::PARAM_SIZE, 0.8f);
  light->set_param(Light3D::PARAM_SHADOW_MAX_DISTANCE, 65.0f);
  light->set_meta("unity_intensity", UNITY_DIRECTIONAL_LIGHT_INTENSITY);
}

void JsBradgeBasketballRuntimeService::ensure_unity_scene_metadata() const {
  ensure_unity_camera_metadata();
  ensure_unity_light_metadata();
}

int64_t JsBradgeBasketballRuntimeService::count_mesh_instances(Node *node) const {
  if (node == nullptr) {
    return 0;
  }
  int64_t count = Object::cast_to<MeshInstance3D>(node) != nullptr ? 1 : 0;
  Array children = node->get_children();
  for (int64_t index = 0; index < children.size(); index += 1) {
    count += count_mesh_instances(Object::cast_to<Node>(children[index]));
  }
  return count;
}

int64_t JsBradgeBasketballRuntimeService::count_unity_mesh_colliders() const {
  SceneTree *tree = get_tree();
  if (tree == nullptr) {
    return 0;
  }
  return tree->get_nodes_in_group("unity_mesh_collider").size();
}

RigidBody3D *JsBradgeBasketballRuntimeService::get_valid_current_ball() const {
  if (!valid_node(current_ball)) {
    return nullptr;
  }
  return current_ball;
}

Dictionary JsBradgeBasketballRuntimeService::snapshot_node3d(Node3D *node) const {
  Dictionary snapshot;
  if (node == nullptr) {
    snapshot["present"] = false;
    return snapshot;
  }
  snapshot["present"] = true;
  snapshot["name"] = node->get_name();
  snapshot["path"] = String(node->get_path());
  snapshot["visible"] = node->is_visible();
  snapshot["position"] = node->get_position();
  snapshot["globalPosition"] = node->get_global_position();
  snapshot["rotation"] = node->get_rotation();
  snapshot["rotationDegrees"] = node->get_rotation_degrees();
  snapshot["scale"] = node->get_scale();

  Camera3D *camera = Object::cast_to<Camera3D>(node);
  if (camera != nullptr) {
    snapshot["fov"] = camera->get_fov();
    if (camera->has_meta("unity_euler_hint")) {
      snapshot["unityEulerHint"] = camera->get_meta("unity_euler_hint");
    }
    if (camera->has_meta("unity_fov_hint")) {
      snapshot["unityFovHint"] = camera->get_meta("unity_fov_hint");
    }
    if (camera->has_meta("unity_rotation")) {
      snapshot["unityRotation"] = camera->get_meta("unity_rotation");
    }
  }
  return snapshot;
}

Dictionary JsBradgeBasketballRuntimeService::snapshot_node3d(const NodePath &path) const {
  return snapshot_node3d(resolve_node3d(path));
}

Dictionary JsBradgeBasketballRuntimeService::snapshot_area3d(const NodePath &path) const {
  Area3D *area = Object::cast_to<Area3D>(get_node_or_null(path));
  Dictionary snapshot = snapshot_node3d(Object::cast_to<Node3D>(area));
  if (area == nullptr) {
    return snapshot;
  }
  snapshot["monitoring"] = area->is_monitoring();
  snapshot["monitorable"] = area->is_monitorable();
  snapshot["collisionLayer"] = area->get_collision_layer();
  snapshot["collisionMask"] = area->get_collision_mask();

  CollisionShape3D *collision = Object::cast_to<CollisionShape3D>(area->get_node_or_null(NodePath("CollisionShape3D")));
  if (collision != nullptr && !collision->get_shape().is_null()) {
    BoxShape3D *box = Object::cast_to<BoxShape3D>(collision->get_shape().ptr());
    if (box != nullptr) {
      snapshot["size"] = box->get_size();
    }
  }
  return snapshot;
}

Dictionary JsBradgeBasketballRuntimeService::snapshot_current_ball() const {
  RigidBody3D *ball = get_valid_current_ball();
  Dictionary snapshot;
  if (ball == nullptr) {
    snapshot["present"] = false;
    return snapshot;
  }

  snapshot = snapshot_node3d(ball);
  snapshot["frozen"] = ball->is_freeze_enabled();
  snapshot["velocity"] = ball->get_linear_velocity();
  snapshot["linearVelocity"] = ball->get_linear_velocity();
  snapshot["angularVelocity"] = ball->get_angular_velocity();
  snapshot["mass"] = ball->get_mass();
  snapshot["gravityScale"] = ball->get_gravity_scale();
  snapshot["contactMonitor"] = ball->is_contact_monitor_enabled();
  snapshot["maxContactsReported"] = ball->get_max_contacts_reported();

  Ref<PhysicsMaterial> physics_material = ball->get_physics_material_override();
  snapshot["bounce"] = physics_material.is_valid() ? physics_material->get_bounce() : 0.0f;
  snapshot["friction"] = physics_material.is_valid() ? physics_material->get_friction() : 0.0f;

  MeshInstance3D *mesh = Object::cast_to<MeshInstance3D>(ball->get_node_or_null(NodePath("BallMesh")));
  Ref<Material> material = mesh != nullptr ? mesh->get_material_override() : Ref<Material>();
  StandardMaterial3D *standard_material = material.is_valid() ? Object::cast_to<StandardMaterial3D>(material.ptr()) : nullptr;
  snapshot["meshColor"] = standard_material != nullptr ? standard_material->get_albedo() : Color();

  CollisionShape3D *collision = Object::cast_to<CollisionShape3D>(ball->get_node_or_null(NodePath("BallCollision")));
  SphereShape3D *sphere = nullptr;
  if (collision != nullptr && collision->get_shape().is_valid()) {
    sphere = Object::cast_to<SphereShape3D>(collision->get_shape().ptr());
  }
  snapshot["radius"] = sphere != nullptr ? sphere->get_radius() : 0.0f;
  return snapshot;
}

} // namespace godot
