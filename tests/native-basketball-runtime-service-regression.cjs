#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const headerPath = path.join(root, "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h");
const sourcePath = path.join(root, "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp");
assert.ok(fs.existsSync(headerPath), "native basketball service header must exist");
assert.ok(fs.existsSync(sourcePath), "native basketball service source must exist");

const header = fs.readFileSync(headerPath, "utf8");
const source = fs.readFileSync(sourcePath, "utf8");
assert.match(header, /class JsBradgeBasketballRuntimeService : public Node3D/);
for (const method of [
  "spawn_ball",
  "get_shot_velocity",
  "record_prescore",
  "record_score",
  "get_game_state",
  "get_commercial_scene_snapshot",
  "get_render_profile_snapshot",
]) {
  assert.match(header, new RegExp(method), `header must expose ${method}`);
  assert.match(source, new RegExp(`D_METHOD\\("${method}"`), `source must bind ${method}`);
}
assert.match(source, /RigidBody3D::create|memnew\(RigidBody3D\)/);
assert.match(source, /SphereShape3D/);
assert.match(source, /PhysicsMaterial/);
assert.match(
  source,
  /RigidBody3D \*JsBradgeBasketballRuntimeService::spawn_ball\(\) \{\s*ensure_unity_scene_metadata\(\);\s*ensure_unity_mesh_colliders\(\);/s,
  "spawn_ball must prepare Unity mesh colliders before TS-driven gameplay creates a live ball",
);
assert.match(source, /ensure_unity_scene_metadata/, "native basketball service must expose a Unity scene metadata preparation path");
assert.match(source, /set_meta\("unity_rotation", UNITY_CAMERA_ROTATION\)/, "camera Unity rotation metadata must be prepared by native service");
assert.match(source, /set_meta\("unity_intensity", UNITY_DIRECTIONAL_LIGHT_INTENSITY\)/, "directional light Unity intensity metadata must be prepared by native service");
assert.match(source, /UNITY_DIRECTIONAL_LIGHT_ROTATION/, "directional light rotation must remain tied to the Unity reference quaternion");
assert.match(source, /StaticBody3D/, "native service must install Unity mesh colliders");
assert.match(source, /create_trimesh_shape/, "native service must build mesh collider shapes from imported meshes");
assert.match(source, /add_to_group\("unity_mesh_collider"\)/, "native mesh colliders must be grouped for validation");
assert.match(source, /add_to_group\("basketball_ball"\)/, "spawned balls must be grouped for lifecycle cleanup");
assert.match(source, /set_name\("BasketballBall"\)/, "spawned ball name must match the Unity/Godot parity contract");
assert.match(source, /BALL_MASS\s*=\s*1\.0f?/, "ball mass constant must match the Unity reference");
assert.match(source, /set_mass\(BALL_MASS\)/, "spawned balls must use the Unity mass constant");
assert.match(source, /BALL_GRAVITY_SCALE\s*=\s*1\.0f?/, "ball gravity constant must match the Unity reference");
assert.match(source, /set_gravity_scale\(BALL_GRAVITY_SCALE\)/, "spawned balls must use the Unity gravity constant");
assert.match(source, /set_contact_monitor\(true\)/, "ball trigger monitoring must be enabled");
assert.match(source, /set_max_contacts_reported\(4\)/, "ball contact report count must match the Unity reference");
assert.match(source, /Color\(1\.0f?, 1\.0f?, 1\.0f?, 1\.0f?\)/, "ball material must use Unity default white");
assert.match(source, /"basketball-commercial"/, "commercial snapshot profile must remain stable");
assert.match(source, /"unity-parity-local"/, "render profile must preserve Unity parity mode");
assert.match(source, /"courtAssetPresent"/, "commercial snapshot must expose court presence");
assert.match(source, /"standAssetPresent"/, "commercial snapshot must expose stand presence");

const registerTypes = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/register_types.cpp"), "utf8");
assert.match(registerTypes, /register_class<JsBradgeBasketballRuntimeService>/);
const runtimeSources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");
assert.match(runtimeSources, /gameplay\/jsbradge_basketball_runtime_service\.cpp/);

console.log("Native basketball runtime service regression passed.");
