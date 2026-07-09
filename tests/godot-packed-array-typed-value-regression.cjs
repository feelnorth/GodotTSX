#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const readJson = (file) => JSON.parse(read(file));

const packedTypes = [
  ["PackedByteArray", "PACKED_BYTE_ARRAY", "packed-byte-array", "encode_packed_byte_array", "decode_packed_byte_array"],
  ["PackedInt32Array", "PACKED_INT32_ARRAY", "packed-int32-array", "encode_packed_int32_array", "decode_packed_int32_array"],
  ["PackedInt64Array", "PACKED_INT64_ARRAY", "packed-int64-array", "encode_packed_int64_array", "decode_packed_int64_array"],
  ["PackedFloat32Array", "PACKED_FLOAT32_ARRAY", "packed-float32-array", "encode_packed_float32_array", "decode_packed_float32_array"],
  ["PackedFloat64Array", "PACKED_FLOAT64_ARRAY", "packed-float64-array", "encode_packed_float64_array", "decode_packed_float64_array"],
  ["PackedStringArray", "PACKED_STRING_ARRAY", "packed-string-array", "encode_packed_string_array", "decode_packed_string_array"],
  ["PackedVector2Array", "PACKED_VECTOR2_ARRAY", "packed-vector2-array", "encode_packed_vector2_array", "decode_packed_vector2_array"],
  ["PackedVector3Array", "PACKED_VECTOR3_ARRAY", "packed-vector3-array", "encode_packed_vector3_array", "decode_packed_vector3_array"],
  ["PackedVector4Array", "PACKED_VECTOR4_ARRAY", "packed-vector4-array", "encode_packed_vector4_array", "decode_packed_vector4_array"],
  ["PackedColorArray", "PACKED_COLOR_ARRAY", "packed-color-array", "encode_packed_color_array", "decode_packed_color_array"],
];

const analyzer = read("tools/godot-typed-fast-path/analyze-typed-fast-path.cjs");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const valueHeader = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.h");
const valueImpl = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp");
const returnHeader = read("native/jsbradge_runtime/core/jsbradge_typed_return.h");
const generatedCpp = read("native/jsbradge_runtime/generated/godot_typed_bindings.cpp");
const manifest = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const fastReport = readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");

function generatedCppFunctionBody(functionName) {
  const signature = `JsBradgeTypedCallResult ${functionName}(`;
  const start = generatedCpp.indexOf(signature);
  assert.notEqual(start, -1, `generated C++ must include ${functionName}`);
  const next = generatedCpp.indexOf("\n\nJsBradgeTypedCallResult ", start + signature.length);
  return generatedCpp.slice(start, next === -1 ? generatedCpp.length : next);
}

for (const [typeName, enumName, tag, encoder, decoder] of packedTypes) {
  assert.match(analyzer, new RegExp(`packedArrayTypes[\\s\\S]*"${typeName}"`), `analyzer must list ${typeName}`);
  assert.match(generator, new RegExp(`packedArrayTypes[\\s\\S]*"${typeName}"`), `generator must list ${typeName}`);
  assert.match(generator, new RegExp(`case "${typeName}"[\\s\\S]*return "${typeName}"`), `generator must map ${typeName} to TS/C++ type`);
  assert.match(generator, new RegExp(`case "${typeName}"[\\s\\S]*return "${tag}"`), `generator must map ${typeName} to stable tag`);

  assert.match(valueHeader, new RegExp(`\\b${enumName}\\b`), `typed value kind must include ${enumName}`);
  assert.match(returnHeader, new RegExp(`\\b${enumName}\\b`), `typed return kind must include ${enumName}`);
  assert.match(valueHeader, new RegExp(`\\b${encoder}\\b`), `typed codec header must declare ${encoder}`);
  assert.match(valueHeader, new RegExp(`\\b${decoder}\\b`), `typed codec header must declare ${decoder}`);
  assert.match(valueImpl, new RegExp(`JsBradgeTypedValueCodec::${encoder}\\b`), `typed codec implementation must define ${encoder}`);
  assert.match(valueImpl, new RegExp(`JsBradgeTypedValueCodec::${decoder}\\b`), `typed codec implementation must define ${decoder}`);
}

for (const variant of [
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
]) {
  assert.match(valueImpl, new RegExp(`Variant::${variant}`), `from_variant/to_variant must cover Variant::${variant}`);
}

const genericReasons = new Set((fastReport.genericVariantMembers || []).map((item) => item.reason));
for (const [typeName] of packedTypes) {
  assert.equal(
    [...genericReasons].some((reason) => String(reason).includes(typeName)),
    false,
    `${typeName} must not remain a generic slow-path reason`,
  );
}

assert.equal(manifest.classes.GLTFState.methods.get_glb_data.path, "typed-fast-path");
assert.equal(manifest.classes.GLTFState.methods.get_glb_data.returnTag, "packed-byte-array");
assert.equal(manifest.classes.GLTFState.methods.set_glb_data.path, "typed-fast-path");
assert.equal(manifest.classes.GLTFState.methods.set_glb_data.arguments[0].tag, "packed-byte-array");
assert.equal(manifest.classes.GLTFState.methods.get_root_nodes.returnTag, "packed-int32-array");
assert.equal(manifest.classes.OggPacketSequence.methods.get_packet_granule_positions.returnTag, "packed-int64-array");
assert.equal(manifest.classes.ENetPacketPeer.methods.send.arguments[1].tag, "packed-byte-array");

assert.match(generatedCpp, /JsBradgeTypedValueCodec::encode_packed_byte_array/);
assert.match(generatedCpp, /decode_packed_byte_array\(args\[/);
assert.doesNotMatch(
  generatedCppFunctionBody("jsb_typed_call_GLTFState_get_glb_data"),
  /make_variant_slow_path_result/,
  "GLTFState.get_glb_data must not use Variant slow path after PackedArray typed support",
);

console.log("Godot PackedArray typed value regression passed.");
