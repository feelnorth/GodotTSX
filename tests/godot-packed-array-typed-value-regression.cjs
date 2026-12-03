#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const readJson = (file) => JSON.parse(read(file));

const packedTypes = [
  ["PackedByteArray", "PACKED_BYTE_ARRAY", "packed-byte-array", "packed_byte_array", "encode_packed_byte_array", "decode_packed_byte_array", "GodotPackedByteArrayRef", "number, Uint8Array", 1n],
  ["PackedInt32Array", "PACKED_INT32_ARRAY", "packed-int32-array", "packed_int32_array", "encode_packed_int32_array", "decode_packed_int32_array", "GodotPackedInt32ArrayRef", "number, Int32Array", 2n],
  ["PackedInt64Array", "PACKED_INT64_ARRAY", "packed-int64-array", "packed_int64_array", "encode_packed_int64_array", "decode_packed_int64_array", "GodotPackedInt64ArrayRef", "bigint, BigInt64Array", 3n],
  ["PackedFloat32Array", "PACKED_FLOAT32_ARRAY", "packed-float32-array", "packed_float32_array", "encode_packed_float32_array", "decode_packed_float32_array", "GodotPackedFloat32ArrayRef", "number, Float32Array", 4n],
  ["PackedFloat64Array", "PACKED_FLOAT64_ARRAY", "packed-float64-array", "packed_float64_array", "encode_packed_float64_array", "decode_packed_float64_array", "GodotPackedFloat64ArrayRef", "number, Float64Array", 5n],
  ["PackedStringArray", "PACKED_STRING_ARRAY", "packed-string-array", "packed_string_array", "encode_packed_string_array", "decode_packed_string_array", "GodotPackedStringArrayRef", "string, readonly string[]", 6n],
  ["PackedVector2Array", "PACKED_VECTOR2_ARRAY", "packed-vector2-array", "packed_vector2_array", "encode_packed_vector2_array", "decode_packed_vector2_array", "GodotPackedVector2ArrayRef", "Vector2, readonly Vector2[]", 7n],
  ["PackedVector3Array", "PACKED_VECTOR3_ARRAY", "packed-vector3-array", "packed_vector3_array", "encode_packed_vector3_array", "decode_packed_vector3_array", "GodotPackedVector3ArrayRef", "Vector3, readonly Vector3[]", 8n],
  ["PackedVector4Array", "PACKED_VECTOR4_ARRAY", "packed-vector4-array", "packed_vector4_array", "encode_packed_vector4_array", "decode_packed_vector4_array", "GodotPackedVector4ArrayRef", "Vector4, readonly Vector4[]", 9n],
  ["PackedColorArray", "PACKED_COLOR_ARRAY", "packed-color-array", "packed_color_array", "encode_packed_color_array", "decode_packed_color_array", "GodotPackedColorArrayRef", "Color, readonly Color[]", 10n],
];

const analyzer = read("tools/godot-typed-fast-path/analyze-typed-fast-path.cjs");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const valueHeader = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.h");
const valueImpl = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp");
const returnHeader = read("native/jsbradge_runtime/core/jsbradge_typed_return.h");
const generatedCpp = readRepositoryGeneratedTypedBindings(root);
const nativeContainers = read("js-core/godot-native-containers.ts");
const variantTypes = read("js-core/godot-variant-types.ts");
const manifest = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const fastReport = readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");

function parseStringMap(name) {
  const body = generator.match(new RegExp(`const ${name} = new Map\\(\\[([\\s\\S]*?)\\]\\);`));
  assert.ok(body, `generator must define ${name}`);
  return new Map([...body[1].matchAll(/\["([^"]+)",\s*"([^"]+)"\]/g)].map((match) => [match[1], match[2]]));
}

function parseBigIntMap(name) {
  const body = generator.match(new RegExp(`const ${name} = new Map\\(\\[([\\s\\S]*?)\\]\\);`));
  assert.ok(body, `generator must define ${name}`);
  return new Map([...body[1].matchAll(/\["([^"]+)",\s*(\d+)n\]/g)].map((match) => [match[1], BigInt(match[2])]));
}

const codecSuffixes = parseStringMap("PACKED_ARRAY_CODEC_SUFFIX");
const returnKinds = parseStringMap("PACKED_ARRAY_RETURN_KIND");
const signatureKinds = parseBigIntMap("PACKED_ARRAY_SIGNATURE_KIND");
assert.equal(codecSuffixes.size, packedTypes.length, "codec mapping must fail closed to the ten supported PackedArray types");
assert.equal(returnKinds.size, packedTypes.length, "return mapping must fail closed to the ten supported PackedArray types");
assert.equal(signatureKinds.size, packedTypes.length, "signature mapping must fail closed to the ten supported PackedArray types");
assert.match(generator, /function packedArrayCodecSuffix\([\s\S]*?PACKED_ARRAY_CODEC_SUFFIX\.get\([\s\S]*?throw new Error\(`Unsupported PackedArray type/);
assert.match(generator, /function packedArrayReturnKind\([\s\S]*?PACKED_ARRAY_RETURN_KIND\.get\([\s\S]*?throw new Error\(`Unsupported PackedArray return type/);
assert.match(generator, /function packedArraySignatureKind\([\s\S]*?PACKED_ARRAY_SIGNATURE_KIND\.get\([\s\S]*?throw new Error\(`Unsupported PackedArray signature type/);
assert.match(generator, /if \(isPackedArrayType\(type\)\) return type;/, "PackedArray TS types must retain their live alias names.");
assert.match(generator, /if \(isPackedArrayType\(type\)\) \{[\s\S]*?replace\(\/\^Packed\/[\s\S]*?toLowerCase\(\)/, "PackedArray manifest tags must be derived systematically from the real type.");

function generatedCppFunctionBody(functionName) {
  const signature = `JsBradgeTypedCallResult ${functionName}(`;
  const start = generatedCpp.indexOf(signature);
  assert.notEqual(start, -1, `generated C++ must include ${functionName}`);
  const next = generatedCpp.indexOf("\n\nJsBradgeTypedCallResult ", start + signature.length);
  return generatedCpp.slice(start, next === -1 ? generatedCpp.length : next);
}

for (const [typeName, enumName, tag, codecSuffix, encoder, decoder, refType, , signatureKind] of packedTypes) {
  assert.match(analyzer, new RegExp(`packedArrayTypes[\\s\\S]*"${typeName}"`), `analyzer must list ${typeName}`);
  assert.match(generator, new RegExp(`packedArrayTypes[\\s\\S]*"${typeName}"`), `generator must list ${typeName}`);
  assert.equal(codecSuffixes.get(typeName), codecSuffix, `generator must map ${typeName} to its codec`);
  assert.equal(returnKinds.get(typeName), enumName, `generator must map ${typeName} to its live return kind`);
  assert.equal(signatureKinds.get(typeName), signatureKind, `generator must map ${typeName} to its target signature kind`);
  assert.match(
    variantTypes,
    new RegExp(`export type \\{[\\s\\S]*?\\b${typeName}\\b[\\s\\S]*?\\} from "\\./godot-native-containers\\.js";`),
    `${typeName} must be re-exported as the live native wrapper type`,
  );
  assert.match(nativeContainers, new RegExp(`export class ${typeName}\\b`));
  assert.match(nativeContainers, new RegExp(`export type ${refType} = ${typeName};`));
  assert.match(nativeContainers, new RegExp(`${typeName} as Godot${typeName}`));

  assert.match(valueHeader, new RegExp(`\\b${enumName}\\b`), `typed value kind must include ${enumName}`);
  assert.match(returnHeader, new RegExp(`\\b${enumName}\\b`), `typed return kind must include ${enumName}`);
  assert.match(valueHeader, new RegExp(`\\b${encoder}\\b`), `typed codec header must declare ${encoder}`);
  assert.match(valueHeader, new RegExp(`\\b${decoder}\\b`), `typed codec header must declare ${decoder}`);
  assert.match(valueImpl, new RegExp(`JsBradgeTypedValueCodec::${encoder}\\b`), `typed codec implementation must define ${encoder}`);
  assert.match(valueImpl, new RegExp(`JsBradgeTypedValueCodec::${decoder}\\b`), `typed codec implementation must define ${decoder}`);
}

assert.equal(
  packedTypes.map(([typeName, , tag]) => typeName.replace(/^Packed/, "packed-").replace(/Array$/, "-array").replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase()).every((tag, index) => tag === packedTypes[index][2]),
  true,
  "stable manifest tags must match the systematic PackedArray name transform",
);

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
