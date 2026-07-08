#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");

const ts = read("js-core/generated/godot.full.generated.ts");
const dts = read("js-core/generated/godot.full.generated.d.ts");
const variantTypes = read("js-core/godot-variant-types.ts");
const typedApi = read("js-core/godot-typed-api.ts");
const propertyTypePattern = (name, type) => new RegExp(`(?:get\\s+)?${name}(?:\\(\\))?: ${type}`);

for (const token of ["PackedByteArray", "PackedInt64Array", "PackedStringArray", "PackedVector4Array"]) {
  assert.match(variantTypes, new RegExp(`export type ${token}\\b`));
}
for (const token of ["Vector4", "Quaternion", "Basis", "Transform3D", "Rect2"]) {
  assert.match(typedApi, new RegExp(`export class ${token}\\b`));
}
assert.match(variantTypes, /export type PackedVector4Array = readonly Vector4\[];/);

for (const source of [ts, dts]) {
  assert.match(source, /import type \{[^}]*GodotArray/);
  assert.match(source, /import type \{[^}]*GodotDictionary/);
  assert.match(source, /import type \{[^}]*GodotCallableFunction/);
  assert.match(source, /import type \{[^}]*PackedVector3Array/);
  assert.match(source, /import type \{[^}]*PackedVector4Array/);
  assert.match(source, /import type \{[^}]*PackedStringArray/);
  assert.match(source, /import type \{[^}]*CallableVariant/);
  assert.match(source, /import type \{[^}]*SignalVariant/);
  assert.match(source, /import \{[^}]*Quaternion/);
  assert.match(source, /import \{[^}]*Basis/);
  assert.match(source, /import \{[^}]*Transform3D/);
  assert.match(source, /import \{[^}]*Rect2/);
  assert.match(source, /getAnimationLibraryList\(\): GodotArray<string>/);
  assert.match(source, /setConnections\(connections: GodotArray<GodotDictionary<string, GodotVariant>>\): void/);
  assert.match(source, propertyTypePattern("connections", "GodotArray<GodotDictionary<string, GodotVariant>>"));
  assert.match(source, propertyTypePattern("compositorEffects", "GodotArray<CompositorEffect>"));
  assert.match(source, propertyTypePattern("customEffects", "GodotArray<RichTextEffect>"));
  assert.match(source, propertyTypePattern("fallbacks", "GodotArray<Font>"));
  assert.match(source, propertyTypePattern("events", "GodotArray<InputEvent>"));
  assert.match(source, /surfaceGetBlendShapeArrays2\(surfIdx: number\): GodotArray<GodotArray<GodotVariant>>/);
  assert.match(source, /setPacketData\(packetData: GodotArray<GodotArray<GodotVariant>>\): void/);
  assert.match(source, /meshCreateFromSurfaces\(surfaces: GodotArray<GodotDictionary<string, GodotVariant>>, blendShapeCount: number\): RidVariant/);
  assert.match(source, /tweenCallback\(callback: CallableVariant \| GodotCallableFunction\): CallbackTweener/);
  assert.match(source, /getCurrentNavigationPath\(\): PackedVector3Array/);
  assert.match(source, /getQuaternion\(\): Quaternion/);
  assert.match(source, /getBasis\(\): Basis/);
  assert.match(source, /getGlobalTransform\(\): Transform3D/);
  assert.match(source, /export type GraphEditFrameRectChangedHandler = \(frame: GraphFrame, newRect: Rect2\) => void;/);
  assert.match(source, /connectWaypointReached\(callback: NavigationAgent3DWaypointReachedHandler \| string\): void/);
}

assert.doesNotMatch(ts, /tweenCallback\(callback: GodotVariant\): GodotVariant/);
assert.doesNotMatch(ts, /getCurrentNavigationPath\(\): GodotVariant/);
assert.doesNotMatch(ts, /getQuaternion\(\): GodotVariant/);
assert.doesNotMatch(ts, /GraphEditFrameRectChangedHandler = \(frame: GraphFrame, newRect: GodotVariant\) => void/);
assert.doesNotMatch(ts, /compositorEffects\(\): GodotArray<GodotVariant>/);
assert.doesNotMatch(ts, /get compositorEffects\(\): GodotArray<GodotVariant>/);
assert.doesNotMatch(ts, /get connections\(\): GodotArray<GodotVariant>/);
assert.doesNotMatch(ts, /GodotArray<GodotDictionary>/);
assert.doesNotMatch(ts, /GodotArray<GodotArray>/);

console.log("Godot full API complex type facade regression passed.");
