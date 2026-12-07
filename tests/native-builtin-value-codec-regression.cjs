#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const typedApi = read("js-core/godot-typed-api.ts");
for (const symbol of ["Vector4", "Vector4i", "Rect2", "Quaternion", "Plane", "Basis", "Transform2D", "Transform3D", "Projection"]) {
  assert.match(typedApi, new RegExp(`export class ${symbol}\\b`));
  assert.match(typedApi, new RegExp(`readonly __godotType = "${symbol}"`));
}

const nativeCodec = read("native/godottsx_runtime/core/native_godot_variant_codec.cpp");
for (const symbol of ["Vector4", "Quaternion", "Basis", "Transform3D", "Projection"]) {
  assert.match(nativeCodec, new RegExp(`godot_type == "${symbol}"`));
}

for (const file of [
  "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
]) {
  const text = read(file);
  assert.match(text, /godot_type == "Vector4"/, `${file} must preserve Vector4 instead of misclassifying it as Vector3`);
  assert.match(text, /GodotTSXTypedValueCodec::encode_vector4/, `${file} must route Vector4 through typed ABI`);
  assert.match(text, /GodotTSXTypedValueCodec::encode_quaternion/, `${file} must route Quaternion through typed ABI`);
  assert.match(text, /GodotTSXTypedValueCodec::encode_basis/, `${file} must route Basis through typed ABI`);
  assert.match(text, /GodotTSXTypedValueCodec::encode_transform3d/, `${file} must route Transform3D through typed ABI`);
  assert.match(text, /GodotTSXTypedValueCodec::encode_rect2/, `${file} must route Rect2 through typed ABI`);
  assert.match(text, /GodotTSXTypedValueCodec::encode_variant\(variant_value\)/, `${file} must retain explicit Variant slot for unsupported complex values`);
  assert.ok(
    text.indexOf('godot_type == "Vector4"') < text.indexOf("encode_vector3"),
    `${file} must inspect __godotType before x/y/z shape heuristics`,
  );
}

console.log("Native builtin value codec regression passed.");
