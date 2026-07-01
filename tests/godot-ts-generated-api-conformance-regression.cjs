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
for (const cls of ["Object", "Node", "Node3D", "RigidBody3D", "Resource", "PackedScene", "ResourceLoader"]) {
  assert.ok(exposure.classIds[cls], `missing class id for ${cls}`);
  assert.ok(exposure.classes[cls], `missing exposure class ${cls}`);
}

const ts = read("js-core/generated/godot.typed.generated.ts");
for (const symbol of ["export class Node3D", "export class RigidBody3D", "export class PackedScene", "export class ResourceLoader"]) {
  assert.match(ts, new RegExp(symbol.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}
assert.match(ts, /applyCentralImpulse/);
assert.match(ts, /instantiate/);
assert.match(ts, /static load/);
assert.match(ts, /get position\(\): Vector3/);
assert.match(ts, /set position\(value: Vector3\)/);
assert.match(ts, /getPosition\(\): Vector3/);
assert.match(ts, /setPosition\(value: Vector3\): void/);

const dts = read("js-core/generated/godot.typed.generated.d.ts");
assert.match(dts, /declare class Node3D/);
assert.match(dts, /position: Vector3/);
assert.match(dts, /linearVelocity: Vector3/);

const nativeHeader = read("native/jsbradge_runtime/generated/godot_typed_bindings.h");
assert.match(nativeHeader, /jsb_typed_construct_Node3D/);
assert.match(nativeHeader, /jsb_typed_construct_RigidBody3D/);

const manifest = json("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
assert.equal(manifest.failClosed, true);
assert.ok(manifest.classes.Node3D.methods);
assert.ok(manifest.classes.RigidBody3D.methods.apply_central_impulse || manifest.classes.RigidBody3D.methods.applyCentralImpulse);

const report = json(".generated/godot-typed-bindings/godot-typed-binding-report.json");
assert.ok(report.generatedClasses >= 7);
assert.equal(report.failClosed, true);

console.log("Godot TS generated API conformance regression passed.");
