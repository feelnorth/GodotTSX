#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const ts = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
const cpp = readRepositoryGeneratedTypedBindings(root);
const v8 = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");

assert.match(ts, /get position\(\): Vector3/);
assert.match(ts, /set position\(value: Vector3\)/);
assert.match(ts, /"position" in nativeObject/);
assert.match(ts, /return nativeObject\.position as Vector3/);
assert.match(ts, /nativeObject\.position = value/);
assert.match(ts, /getTypedProperty\(GODOT_TYPED_PROPERTY_IDS\["Node3D\.position"\]\)/);
assert.match(ts, /setTypedProperty\(GODOT_TYPED_PROPERTY_IDS\["Node3D\.position"\], value\)/);
assert.match(ts, /connectTypedSignal\(/);
assert.match(ts, /export class CollisionObject3D extends Node3D/);
assert.match(ts, /export class PhysicsBody3D extends CollisionObject3D/);
assert.match(ts, /export class RigidBody3D extends PhysicsBody3D/);
assert.match(cpp, /jsb_typed_set_Node3D_position/);
assert.match(cpp, /jsb_typed_get_Node3D_position/);
assert.match(cpp, /jsb_typed_signal_connect/);
assert.match(cpp, /store\.connect_signal\(/, "typed signal connect must call the runtime signal connector, not only validate has_signal.");
assert.match(cpp, /const Error connect_error = target->connect\(signal_name, callable\);/);
assert.match(cpp, /connect_error == ERR_INVALID_PARAMETER &&[\s\S]*?target->is_connected\(signal_name, callable\)/);
assert.match(
  cpp,
  /if \(operation != GodotTSXTypedSignalOperation::CONNECT &&\s*!target->has_signal\(signal_name\)\) \{[\s\S]*?return make_typed_error\(GodotTSXTypedError::JSB_METHOD_NOT_BOUND\);\s*\}\s*Variant callback_variant;/,
  "typed signal non-connect operations must retain the signal existence check while CONNECT delegates validation to Object::connect.",
);
assert.match(v8, /SetNativeDataProperty/);
assert.match(v8, /v8_direct_typed_property_get/);
assert.match(v8, /v8_direct_typed_property_set/);

console.log("Godot typed property/signal regression passed.");
