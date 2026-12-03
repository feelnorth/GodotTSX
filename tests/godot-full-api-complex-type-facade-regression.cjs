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
const nativeContainers = read("js-core/godot-native-containers.ts");
const typedApi = read("js-core/godot-typed-api.ts");
const propertyTypePattern = (name, type) => new RegExp(`(?:get\\s+)?${name}(?:\\(\\))?: ${type}`);

const packedContracts = [
  ["PackedByteArray", "GodotPackedByteArrayRef", "number", "Uint8Array"],
  ["PackedInt32Array", "GodotPackedInt32ArrayRef", "number", "Int32Array"],
  ["PackedInt64Array", "GodotPackedInt64ArrayRef", "bigint", "BigInt64Array"],
  ["PackedFloat32Array", "GodotPackedFloat32ArrayRef", "number", "Float32Array"],
  ["PackedFloat64Array", "GodotPackedFloat64ArrayRef", "number", "Float64Array"],
  ["PackedStringArray", "GodotPackedStringArrayRef", "string", "readonly string[]"],
  ["PackedVector2Array", "GodotPackedVector2ArrayRef", "Vector2", "readonly Vector2[]"],
  ["PackedVector3Array", "GodotPackedVector3ArrayRef", "Vector3", "readonly Vector3[]"],
  ["PackedVector4Array", "GodotPackedVector4ArrayRef", "Vector4", "readonly Vector4[]"],
  ["PackedColorArray", "GodotPackedColorArrayRef", "Color", "readonly Color[]"],
];

for (const [typeName, refName, elementType, snapshotType] of packedContracts) {
  assert.match(
    variantTypes,
    new RegExp(`export type \\{[\\s\\S]*?\\b${typeName}\\b[\\s\\S]*?\\} from "\\./godot-native-containers\\.js";`),
    `${typeName} must be re-exported from the native container module`,
  );
  assert.doesNotMatch(variantTypes, new RegExp(`export type ${typeName} = ${snapshotType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")};`), `${typeName} must not regress to a snapshot alias`);
  assert.match(
    nativeContainers,
    new RegExp(`export class ${typeName}\\s+extends GodotPackedArrayBase<${elementType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, ${snapshotType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}, ${typeName}>`),
    `${typeName} must be the public runtime class with its exact element and snapshot contract`,
  );
  assert.match(nativeContainers, new RegExp(`export type ${refName} = ${typeName};`), `${refName} must alias the public runtime class`);
  assert.match(nativeContainers, new RegExp(`${typeName} as Godot${typeName}`), `Godot${typeName} must remain a compatibility runtime alias`);
}
for (const token of ["Vector4", "Quaternion", "Basis", "Transform3D", "Rect2"]) {
  assert.match(typedApi, new RegExp(`export class ${token}\\b`));
}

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
  for (const [typeName, , , snapshotType] of packedContracts) {
    assert.match(source, new RegExp(`import type \\{[^}]*${typeName}`), `full facade must import the live ${typeName} alias`);
    assert.doesNotMatch(
      source,
      new RegExp(`set\\s+\\w+\\(value: ${typeName} \\| ${snapshotType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`),
      `${typeName} snapshot unions must not spread to property setters`,
    );
    assert.doesNotMatch(
      source,
      new RegExp(`\\): ${typeName} \\| ${snapshotType.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      `${typeName} snapshot unions must not spread to return types`,
    );
  }
  assert.match(source, /getAnimationLibraryList\(\): GodotArray<string>/);
  assert.match(source, /setConnections\(connections: GodotArray<GodotGraphEditConnectionDictionary>\): void/);
  assert.match(source, propertyTypePattern("connections", "GodotArray<GodotGraphEditConnectionDictionary>"));
  assert.match(source, propertyTypePattern("compositorEffects", "GodotArray<CompositorEffect>"));
  assert.match(source, propertyTypePattern("customEffects", "GodotArray<RichTextEffect>"));
  assert.match(source, propertyTypePattern("fallbacks", "GodotArray<Font>"));
  assert.match(source, propertyTypePattern("events", "GodotArray<InputEvent>"));
  assert.match(source, /surfaceGetBlendShapeArrays2\(surfIdx: number\): GodotArray<GodotArray<GodotVariant>>/);
  assert.match(source, /setPacketData\(packetData: GodotArray<GodotArray<GodotVariant>>\): void/);
  assert.match(source, /meshCreateFromSurfaces\(surfaces: GodotArray<GodotRenderingServerSurfaceDataDictionary>, blendShapeCount: number\): RidVariant/);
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
