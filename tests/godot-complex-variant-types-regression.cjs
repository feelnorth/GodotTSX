#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const ts = fs.readFileSync(path.join(root, "js-core/godot-variant-types.ts"), "utf8");
const native = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_complex_variant_codec.h"), "utf8");
const abi = fs.readFileSync(path.join(root, "mini-game-host/shared-sdk/godot-typed-abi.js"), "utf8");

for (const symbol of [
  "GodotArray",
  "GodotDictionary",
  "PackedByteArray",
  "PackedInt32Array",
  "PackedInt64Array",
  "PackedFloat32Array",
  "PackedFloat64Array",
  "PackedStringArray",
  "PackedVector2Array",
  "PackedVector3Array",
  "PackedVector4Array",
  "PackedColorArray",
  "CallableVariant",
  "SignalVariant",
  "RidVariant",
  "Transform3D",
  "Basis",
  "Quaternion",
]) {
  assert.match(ts, new RegExp(`\\b${symbol}\\b`));
}
const nativeComplexKinds = [
  "ARRAY",
  "DICTIONARY",
  "CALLABLE",
  "SIGNAL",
  "RID",
  "PACKED_BYTE_ARRAY",
  "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY",
  "PACKED_FLOAT32_ARRAY",
  "PACKED_FLOAT64_ARRAY",
  "PACKED_STRING_ARRAY",
  "PACKED_VECTOR2_ARRAY",
  "PACKED_VECTOR3_ARRAY",
  "PACKED_VECTOR4_ARRAY",
  "PACKED_COLOR_ARRAY",
  "TRANSFORM3D",
];
for (const symbol of nativeComplexKinds) {
  assert.match(native, new RegExp(symbol));
}
for (const symbol of [
  "VARIANT_HANDLE",
  "RID",
  "PACKED_BYTE_ARRAY",
  "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY",
  "PACKED_FLOAT32_ARRAY",
  "PACKED_FLOAT64_ARRAY",
  "PACKED_STRING_ARRAY",
  "PACKED_VECTOR2_ARRAY",
  "PACKED_VECTOR3_ARRAY",
  "PACKED_VECTOR4_ARRAY",
  "PACKED_COLOR_ARRAY",
  "TRANSFORM3D",
]) {
  assert.match(abi, new RegExp(symbol));
}
assert.match(abi, /class GodotVariantRef/);
assert.match(abi, /class GodotContainerRefBase extends GodotVariantRef/);
assert.match(abi, /if \(handle\.kind === 2\) wrapper = new GodotArrayRef/);
assert.match(abi, /else if \(handle\.kind === 3\) wrapper = new GodotDictionaryRef/);
assert.match(abi, /else wrapper = new GodotVariantRef\(bridge, handle\)/);
assert.match(abi, /const VARIANT_HANDLE = Symbol\(/);
assert.match(abi, /function getHandle\(/);
assert.doesNotMatch(abi, /this\.handle\b|Symbol\.for\(/);
assert.match(abi, /GodotVariantRef,[\s\S]*VALUE_KIND/);

console.log("Godot complex variant types regression passed.");
