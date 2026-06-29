#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const bannedBusinessTokens = [
  "JsBradgeBasketballRuntimeService",
  "jsbradge_basketball_runtime_service",
  "JSB_TYPED_METHOD_BASKETBALL",
  "spawn_ball",
  "get_shot_velocity",
  "record_prescore",
  "record_score",
  "ball_spawn_point_path",
  "prescore_trigger_path",
  "scored_trigger_path",
];

for (const relativePath of [
  "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.h",
  "native/jsbradge_runtime/gameplay/jsbradge_basketball_runtime_service.cpp",
]) {
  assert.ok(!fs.existsSync(path.join(root, relativePath)), `${relativePath} must not exist in the generic native runtime.`);
}

for (const relativePath of [
  "native/jsbradge_runtime/core/jsbradge_runtime.cpp",
  "native/jsbradge_runtime/godot/register_types.cpp",
  "native/jsbradge_runtime/build/scons/runtime_sources.py",
]) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  for (const token of bannedBusinessTokens) {
    assert.ok(!source.includes(token), `${relativePath} must not contain sample gameplay token: ${token}`);
  }
}

const registerTypes = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/register_types.cpp"), "utf8");
assert.match(registerTypes, /ClassDB::register_class<JsBradgeRuntime>/);
assert.doesNotMatch(registerTypes, /register_class<JsBradgeBasketballRuntimeService>/);

const runtimeSources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");
assert.match(runtimeSources, /core\/jsbradge_runtime\.cpp/);
assert.match(runtimeSources, /generated\/godot_typed_bindings\.cpp/);
assert.doesNotMatch(runtimeSources, /gameplay\//);

console.log("Native runtime no-business-service regression passed.");
