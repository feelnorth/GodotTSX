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
for (const method of ["spawn_ball", "get_shot_velocity", "record_prescore", "record_score", "get_game_state", "get_commercial_scene_snapshot"]) {
  assert.match(header, new RegExp(method), `header must expose ${method}`);
  assert.match(source, new RegExp(`D_METHOD\\("${method}"`), `source must bind ${method}`);
}
assert.match(source, /RigidBody3D::create|memnew\(RigidBody3D\)/);
assert.match(source, /SphereShape3D/);
assert.match(source, /PhysicsMaterial/);

const registerTypes = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/register_types.cpp"), "utf8");
assert.match(registerTypes, /register_class<JsBradgeBasketballRuntimeService>/);
const runtimeSources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");
assert.match(runtimeSources, /gameplay\/jsbradge_basketball_runtime_service\.cpp/);

console.log("Native basketball runtime service regression passed.");
