#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const ts = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
const cpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"), "utf8");

assert.match(ts, /setPosition\(/);
assert.match(ts, /getPosition\(/);
assert.match(ts, /connectTypedSignal\(/);
assert.match(ts, /export class RigidBody3D extends Node3D/);
assert.match(cpp, /jsb_typed_set_Node3D_position/);
assert.match(cpp, /jsb_typed_get_Node3D_position/);
assert.match(cpp, /jsb_typed_signal_connect/);
assert.doesNotMatch(cpp, /papi\.object/);

console.log("Godot typed property/signal regression passed.");
