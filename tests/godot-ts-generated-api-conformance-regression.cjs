#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const json = (file) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const exposure = json("tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json");
assert.equal(exposure.failClosed, true);
const requiredClasses = [
  "Object",
  "Node",
  "Node3D",
  "Camera3D",
  "MeshInstance3D",
  "PhysicsBody3D",
  "RigidBody3D",
  "CharacterBody3D",
  "RayCast3D",
  "Area3D",
  "CanvasItem",
  "Control",
  "Label",
  "Button",
  "Node2D",
  "Sprite2D",
  "ColorRect",
  "Resource",
  "Texture2D",
  "CompressedTexture2D",
  "PackedScene",
  "Material",
  "StandardMaterial3D",
  "ResourceLoader",
  "Engine",
  "ProjectSettings",
  "Input",
  "Time",
];
for (const cls of requiredClasses) {
  assert.ok(exposure.classIds[cls], `missing class id for ${cls}`);
  assert.ok(exposure.classes[cls], `missing exposure class ${cls}`);
}

const ts = read("js-core/generated/godot.typed.generated.ts");
for (const symbol of [
  "export class Node3D",
  "export class RigidBody3D",
  "export class CharacterBody3D",
  "export class Button",
  "export class Sprite2D",
  "export class StandardMaterial3D",
  "export class PackedScene",
  "export class ResourceLoader",
]) {
  assert.match(ts, new RegExp(symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}
assert.match(ts, /applyCentralImpulse/);
assert.match(ts, /moveAndSlide/);
assert.match(ts, /connectPressed/);
assert.match(ts, /get color\(\): Color/);
assert.match(ts, /get position\(\): Vector2/);
assert.match(ts, /instantiate/);
assert.match(ts, /static load/);
assert.match(ts, /get position\(\): Vector3/);
assert.match(ts, /set position\(value: Vector3\)/);
assert.match(ts, /getPosition\(\): Vector3/);
assert.match(ts, /setPosition\(value: Vector3\): void/);

const dts = read("js-core/generated/godot.typed.generated.d.ts");
assert.match(dts, /declare class Node3D/);
assert.match(dts, /position: Vector3/);
assert.match(dts, /declare class Button/);
assert.match(dts, /text: string/);
assert.match(dts, /declare class Node2D/);
assert.match(dts, /position: Vector2/);
assert.match(dts, /linearVelocity: Vector3/);

const nativeHeader = read("native/jsbradge_runtime/generated/godot_typed_bindings.h");
assert.match(nativeHeader, /jsb_typed_construct_Node3D/);
assert.match(nativeHeader, /jsb_typed_construct_RigidBody3D/);

const manifest = json("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
assert.equal(manifest.failClosed, true);
assert.ok(manifest.classes.Node3D.methods);
assert.ok(manifest.classes.RigidBody3D.methods.apply_central_impulse || manifest.classes.RigidBody3D.methods.applyCentralImpulse);
assert.equal(manifest.classes.Button.signals.pressed.path, "typed-fast-path");
assert.equal(manifest.classes.ProjectSettings.methods.get_setting.path, "variant-slow-path");

const report = json(".generated/godot-typed-bindings/godot-typed-binding-report.json");
assert.ok(report.generatedClasses >= requiredClasses.length);
assert.ok(report.generatedMethods >= 35);
assert.ok(report.generatedProperties >= 25);
assert.ok(report.generatedSignals >= 8);
assert.equal(report.failClosed, true);

console.log("Godot TS generated API conformance regression passed.");
