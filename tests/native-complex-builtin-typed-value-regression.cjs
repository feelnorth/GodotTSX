#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const valueHeader = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.h");
const valueImpl = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp");
const returnHeader = read("native/jsbradge_runtime/core/jsbradge_typed_return.h");
const generatedCpp = readRepositoryGeneratedTypedBindings(root);
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const fastPathAnalyzer = read("tools/godot-typed-fast-path/analyze-typed-fast-path.cjs");

for (const symbol of ["VECTOR4", "QUATERNION", "BASIS", "TRANSFORM3D", "RECT2"]) {
  assert.match(valueHeader, new RegExp(`\\b${symbol}\\b`), `typed value kind must include ${symbol}`);
  assert.match(returnHeader, new RegExp(`\\b${symbol}\\b`), `typed return kind must include ${symbol}`);
}

for (const fn of [
  "encode_vector4",
  "decode_vector4",
  "encode_quaternion",
  "decode_quaternion",
  "encode_basis",
  "decode_basis",
  "encode_transform3d",
  "decode_transform3d",
  "encode_rect2",
  "decode_rect2",
]) {
  assert.match(valueHeader, new RegExp(`\\b${fn}\\b`), `typed codec header must declare ${fn}`);
  assert.match(valueImpl, new RegExp(`JsBradgeTypedValueCodec::${fn}\\b`), `typed codec implementation must define ${fn}`);
}

for (const variantType of ["VECTOR4", "QUATERNION", "BASIS", "TRANSFORM3D", "RECT2"]) {
  assert.match(valueImpl, new RegExp(`Variant::${variantType}`), `from_variant/to_variant must cover Variant::${variantType}`);
}

for (const type of ["Vector4", "Quaternion", "Basis", "Transform3D", "Rect2"]) {
  assert.match(
    fastPathAnalyzer,
    new RegExp(`nativeDirectValueTypes[\\s\\S]*"${type}"`),
    `fast-path analyzer must treat ${type} as native direct value type`,
  );
  assert.match(generator, new RegExp(`case "${type}"[\\s\\S]*return "${type}"`), `generator must use ${type} C++ value type`);
}

for (const [type, encoder] of [
  ["Vector4", "encode_vector4"],
  ["Quaternion", "encode_quaternion"],
  ["Basis", "encode_basis"],
  ["Transform3D", "encode_transform3d"],
  ["Rect2", "encode_rect2"],
]) {
  assert.match(
    generator,
    new RegExp(`case "${type}"[\\s\\S]*JsBradgeTypedReturnKind::${type.toUpperCase()}[\\s\\S]*${encoder}`),
    `generator must emit typed return for ${type}`,
  );
}

for (const file of [
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp",
]) {
  const text = read(file);
  for (const [kind, encoder] of [
    ["Vector4", "encode_vector4"],
    ["Quaternion", "encode_quaternion"],
    ["Basis", "encode_basis"],
    ["Transform3D", "encode_transform3d"],
    ["Rect2", "encode_rect2"],
  ]) {
    assert.match(text, new RegExp(`${kind}[\\s\\S]*${encoder}`), `${file} must fast-encode ${kind}`);
  }
  for (const kind of ["VECTOR4", "QUATERNION", "BASIS", "TRANSFORM3D", "RECT2"]) {
    assert.match(text, new RegExp(`JsBradgeTypedReturnKind::${kind}`), `${file} must decode typed return ${kind}`);
  }
}

for (const [method, encoder, returnKind] of [
  ["Node3D_get_quaternion", "encode_quaternion", "QUATERNION"],
  ["Node3D_get_basis", "encode_basis", "BASIS"],
  ["Node3D_get_global_transform", "encode_transform3d", "TRANSFORM3D"],
]) {
  assert.match(generatedCpp, new RegExp(method), `generated binding must expose ${method}`);
  assert.match(
    generatedCpp,
    new RegExp(`${method}[\\s\\S]*JsBradgeTypedReturnKind::${returnKind}[\\s\\S]*${encoder}`),
    `${method} must return through complex typed ABI instead of Variant slow path`,
  );
}

console.log("Native complex builtin typed value regression passed.");
