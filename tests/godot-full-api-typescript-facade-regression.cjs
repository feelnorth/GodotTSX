#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const ids = read("js-core/generated/godot.full.ids.ts");

for (const symbol of ["Node3D", "RigidBody3D", "AnimationPlayer", "AudioStreamPlayer", "ResourceLoader", "ProjectSettings"]) {
  assert.match(ts, new RegExp(`export class ${symbol}\\b|export class ${symbol} extends`));
  assert.match(dts, new RegExp(`declare class ${symbol}\\b|declare class ${symbol} extends`));
}

assert.match(ts, /constructor\(objectHandle\?: TypedObjectHandle \| NativeTypedGodotObject/);
assert.match(ts, /get position\(\)/);
assert.match(ts, /set position\(value/);
assert.match(ts, /connect[A-Z][A-Za-z0-9_]*\(/);
assert.match(ids, /GODOT_FULL_CLASS_IDS/);
assert.match(ids, /GODOT_FULL_METHOD_IDS/);
assert.match(ids, /GODOT_FULL_PROPERTY_IDS/);
assert.match(ids, /GODOT_FULL_SIGNAL_IDS/);
assert.match(ids, /GODOT_FULL_ENUM_IDS/);
assert.match(ids, /GODOT_FULL_CONSTANT_IDS/);
assert.match(ids, /GODOT_FULL_ENUM_BITFIELD_FLAGS/);
assert.match(ts, /export const NodeProcessMode/);
assert.match(dts, /export declare const NodeProcessMode/);

console.log("Godot full API TypeScript facade regression passed.");
