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
  "PackedFloat32Array",
  "PackedVector3Array",
  "CallableVariant",
  "SignalVariant",
  "RidVariant",
  "Transform3D",
  "Basis",
  "Quaternion",
]) {
  assert.match(ts, new RegExp(`\\b${symbol}\\b`));
}
for (const symbol of ["ARRAY", "DICTIONARY", "CALLABLE", "SIGNAL", "RID", "PACKED_VECTOR3_ARRAY", "TRANSFORM3D"]) {
  assert.match(native, new RegExp(symbol));
  assert.match(abi, new RegExp(symbol));
}

console.log("Godot complex variant types regression passed.");
