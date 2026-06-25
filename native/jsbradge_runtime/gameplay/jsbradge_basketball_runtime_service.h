#pragma once

#include <godot_cpp/classes/area3d.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/vector3.hpp>

namespace godot {

class JsBradgeBasketballRuntimeService : public Node3D {
  GDCLASS(JsBradgeBasketballRuntimeService, Node3D)

public:
  JsBradgeBasketballRuntimeService() = default;
  ~JsBradgeBasketballRuntimeService() override = default;

  void _ready() override;
  RigidBody3D *spawn_ball();
  Vector3 get_shot_velocity(double power) const;
  Dictionary get_game_state() const;
  Dictionary get_commercial_scene_snapshot() const;
  Dictionary get_render_profile_snapshot();
  void record_prescore(Object *ball);
  void record_score(Object *ball);
  void reset_game();

  void set_ball_spawn_point_path(const NodePath &path);
  NodePath get_ball_spawn_point_path() const;
  void set_prescore_trigger_path(const NodePath &path);
  NodePath get_prescore_trigger_path() const;
  void set_scored_trigger_path(const NodePath &path);
  NodePath get_scored_trigger_path() const;

protected:
  static void _bind_methods();

private:
  NodePath ball_spawn_point_path = NodePath("../BallSpawnPoint");
  NodePath prescore_trigger_path = NodePath("../PrescoreTrigger");
  NodePath scored_trigger_path = NodePath("../ScoredTrigger");
  RigidBody3D *current_ball = nullptr;
  int64_t score = 0;
  Dictionary prescore_bodies;

  Node3D *resolve_node3d(const NodePath &path) const;
  bool is_current_scoring_ball(Object *ball) const;
  void attach_ball_visuals(RigidBody3D *ball) const;
  void ensure_unity_mesh_colliders();
  void ensure_unity_camera_metadata() const;
  void ensure_unity_light_metadata() const;
  void ensure_unity_scene_metadata() const;
  int64_t count_mesh_instances(Node *node) const;
  int64_t count_unity_mesh_colliders() const;
  RigidBody3D *get_valid_current_ball() const;
  Dictionary snapshot_node3d(Node3D *node) const;
  Dictionary snapshot_node3d(const NodePath &path) const;
  Dictionary snapshot_area3d(const NodePath &path) const;
  Dictionary snapshot_current_ball() const;
};

} // namespace godot
