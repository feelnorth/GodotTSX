#include "jsbradge_basketball_runtime_service.h"

#include <godot_cpp/classes/collision_shape3d.hpp>
#include <godot_cpp/classes/mesh.hpp>
#include <godot_cpp/classes/mesh_instance3d.hpp>
#include <godot_cpp/classes/physics_material.hpp>
#include <godot_cpp/classes/sphere_mesh.hpp>
#include <godot_cpp/classes/sphere_shape3d.hpp>
#include <godot_cpp/classes/standard_material3d.hpp>
#include <godot_cpp/core/class_db.hpp>

namespace godot {

namespace {
constexpr float BALL_RADIUS = 0.15f;
constexpr float BALL_BOUNCE = 0.8f;
constexpr float BALL_FRICTION = 0.6f;

double clamp01(double value) {
  if (value < 0.0) {
    return 0.0;
  }
  if (value > 1.0) {
    return 1.0;
  }
  return value;
}
} // namespace

void JsBradgeBasketballRuntimeService::_bind_methods() {
  ClassDB::bind_method(D_METHOD("spawn_ball"), &JsBradgeBasketballRuntimeService::spawn_ball);
  ClassDB::bind_method(D_METHOD("get_shot_velocity", "power"), &JsBradgeBasketballRuntimeService::get_shot_velocity);
  ClassDB::bind_method(D_METHOD("get_game_state"), &JsBradgeBasketballRuntimeService::get_game_state);
  ClassDB::bind_method(D_METHOD("get_commercial_scene_snapshot"), &JsBradgeBasketballRuntimeService::get_commercial_scene_snapshot);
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
}

RigidBody3D *JsBradgeBasketballRuntimeService::spawn_ball() {
  if (current_ball != nullptr) {
    prescore_bodies.erase(current_ball->get_instance_id());
    if (current_ball->is_inside_tree()) {
      current_ball->queue_free();
    }
  }

  RigidBody3D *ball = memnew(RigidBody3D);
  ball->set_name("Basketball");
  ball->set_mass(0.6f);
  ball->set_freeze_enabled(true);
  ball->set_linear_velocity(Vector3());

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
  Dictionary state;
  state["score"] = score;
  state["hasBall"] = current_ball != nullptr;
  state["ballFrozen"] = current_ball != nullptr ? current_ball->is_freeze_enabled() : true;
  state["ballPosition"] = current_ball != nullptr ? current_ball->get_global_position() : Vector3();
  state["ballVelocity"] = current_ball != nullptr ? current_ball->get_linear_velocity() : Vector3();
  return state;
}

Dictionary JsBradgeBasketballRuntimeService::get_commercial_scene_snapshot() const {
  Dictionary snapshot;
  snapshot["profile"] = "basketball-commercial-native-service";
  snapshot["godotOwnsSceneAndPhysics"] = true;
  snapshot["businessOwner"] = "typescript";
  snapshot["serviceClass"] = "JsBradgeBasketballRuntimeService";
  snapshot["score"] = score;
  snapshot["ballSpawnPoint"] = snapshot_node3d(ball_spawn_point_path);
  snapshot["prescoreTrigger"] = snapshot_node3d(prescore_trigger_path);
  snapshot["scoredTrigger"] = snapshot_node3d(scored_trigger_path);
  snapshot["ball"] = snapshot_current_ball();
  return snapshot;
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
  if (current_ball != nullptr && current_ball->is_inside_tree()) {
    current_ball->queue_free();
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
  return ball != nullptr && current_ball != nullptr && ball->get_instance_id() == current_ball->get_instance_id();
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
  material->set_albedo(Color(1.0, 0.42, 0.08, 1.0));
  material->set_roughness(0.55f);
  material->set_metallic(0.0f);
  mesh->surface_set_material(0, material);

  mesh_instance->set_mesh(mesh);
  ball->add_child(mesh_instance);

  CollisionShape3D *collision = memnew(CollisionShape3D);
  collision->set_name("BallCollision");
  Ref<SphereShape3D> shape;
  shape.instantiate();
  shape->set_radius(BALL_RADIUS);
  collision->set_shape(shape);
  ball->add_child(collision);
}

Dictionary JsBradgeBasketballRuntimeService::snapshot_node3d(const NodePath &path) const {
  Dictionary snapshot;
  Node3D *node = resolve_node3d(path);
  snapshot["path"] = String(path);
  snapshot["present"] = node != nullptr;
  snapshot["position"] = node != nullptr ? node->get_global_position() : Vector3();
  return snapshot;
}

Dictionary JsBradgeBasketballRuntimeService::snapshot_current_ball() const {
  Dictionary snapshot;
  snapshot["present"] = current_ball != nullptr;
  snapshot["position"] = current_ball != nullptr ? current_ball->get_global_position() : Vector3();
  snapshot["velocity"] = current_ball != nullptr ? current_ball->get_linear_velocity() : Vector3();
  snapshot["frozen"] = current_ball != nullptr ? current_ball->is_freeze_enabled() : true;
  return snapshot;
}

} // namespace godot
