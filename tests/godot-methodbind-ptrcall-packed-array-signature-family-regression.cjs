#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  assertStaticMethodBindHotspot,
} = require("./helpers/godot-ptrcall-hotspot-assertions.cjs");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function signatureTypes(signatureKey) {
  const match = String(signatureKey || "").match(/^method:([^(]+)\((.*)\)$/);
  if (!match) return [];
  const args = match[2] ? match[2].split(",").map((item) => item.trim()).filter(Boolean) : [];
  return [match[1], ...args];
}

function functionBody(source, name) {
  const signatures = [
    `bool ${name}(`,
    `Variant ${name}(`,
    `Dictionary ${name}(`,
  ];
  const start = signatures
    .map((signature) => source.indexOf(signature))
    .filter((index) => index >= 0)
    .sort((left, right) => left - right)[0] ?? -1;
  assert.notEqual(start, -1, `${name} must exist.`);
  const nextCandidates = ["\nbool ", "\nVariant ", "\nDictionary "]
    .map((marker) => source.indexOf(marker, start + name.length))
    .filter((index) => index >= 0)
    .sort((left, right) => left - right);
  const next = nextCandidates[0] ?? -1;
  return source.slice(start, next === -1 ? source.length : next);
}

const packedArrayTypes = new Set([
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
]);

function hasPackedArrayType(signatureKey) {
  return signatureTypes(signatureKey).some((type) => packedArrayTypes.has(type));
}

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const runtimeCpp = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated.",
);

const packedArrayCandidates = report.methodBindSignatureFamilyCandidates.filter((item) => hasPackedArrayType(item.signatureKey));
assert.ok(
  packedArrayCandidates.length >= 100,
  `PackedArray signature-family candidates must be generated, got ${packedArrayCandidates.length}.`,
);

const candidateMembers = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.member));
const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));

for (const member of [
  "Gradient.set_offsets",
  "Gradient.get_offsets",
  "Gradient.set_colors",
  "Gradient.get_colors",
  "Polygon2D.set_polygon",
  "Polygon2D.get_polygon",
  "NavigationObstacle3D.set_vertices",
  "NavigationObstacle3D.get_vertices",
  "VisualShaderNodeFrame.set_attached_nodes",
  "VisualShaderNodeFrame.get_attached_nodes",
  "VisualShaderNodeIntParameter.set_enum_names",
  "VisualShaderNodeIntParameter.get_enum_names",
  "GLTFAccessor.set_min",
  "GLTFAccessor.get_min",
  "OggPacketSequence.set_packet_granule_positions",
  "OggPacketSequence.get_packet_granule_positions",
  "AudioStreamWAV.set_data",
  "AudioStreamWAV.get_data",
]) {
  assert.ok(candidateMembers.has(member), `${member} must be generated as a PackedArray signature-family candidate.`);
}

for (const signatureKey of [
  "method:void(PackedFloat32Array)",
  "method:PackedFloat32Array()",
  "method:void(PackedColorArray)",
  "method:PackedColorArray()",
  "method:void(PackedVector2Array)",
  "method:PackedVector2Array()",
  "method:void(PackedVector3Array)",
  "method:PackedVector3Array()",
  "method:void(PackedInt32Array)",
  "method:PackedInt32Array()",
  "method:void(PackedStringArray)",
  "method:PackedStringArray()",
  "method:void(PackedFloat64Array)",
  "method:PackedFloat64Array()",
  "method:void(PackedInt64Array)",
  "method:PackedInt64Array()",
  "method:void(PackedByteArray)",
  "method:PackedByteArray()",
]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be generated.`);
}

for (const [className, memberName] of [
  ["Gradient", "set_offsets"],
  ["Gradient", "get_offsets"],
  ["Gradient", "set_colors"],
  ["Gradient", "get_colors"],
  ["Polygon2D", "set_polygon"],
  ["NavigationObstacle3D", "set_vertices"],
  ["VisualShaderNodeFrame", "set_attached_nodes"],
  ["VisualShaderNodeIntParameter", "set_enum_names"],
  ["GLTFAccessor", "set_min"],
  ["OggPacketSequence", "set_packet_granule_positions"],
  ["AudioStreamWAV", "set_data"],
]) {
  assertStaticMethodBindHotspot(generatedCpp, className, memberName);
}

for (const token of [
  "\"method:void(PackedFloat32Array)\"",
  "\"method:PackedFloat32Array()\"",
  "\"method:void(PackedColorArray)\"",
  "\"method:PackedColorArray()\"",
  "\"method:void(PackedVector2Array)\"",
  "\"method:void(PackedVector3Array)\"",
  "\"method:void(PackedInt32Array)\"",
  "\"method:void(PackedStringArray)\"",
  "\"method:void(PackedFloat64Array)\"",
  "\"method:void(PackedInt64Array)\"",
  "\"method:void(PackedByteArray)\"",
]) {
  assert.match(generatedCpp, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

assert.match(registryCpp, /is_ptrcall_packed_array_type/);
assert.match(registryCpp, /decode_ptrcall_packed_array_arg/);
assert.match(registryCpp, /encode_ptrcall_packed_array_return/);
assert.match(functionBody(registryCpp, "decode_ptrcall_packed_array_arg"), /JsBradgeTypedValueCodec::decode_packed_float32_array/);
assert.match(functionBody(registryCpp, "encode_ptrcall_packed_array_return"), /JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY/);
assert.match(functionBody(runtimeCpp, "encode_typed_return_value"), /JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY/);
assert.match(registryCpp, /Variant::PACKED_FLOAT32_ARRAY/);
assert.match(registryCpp, /PackedVector3Array/);
assert.match(registryCpp, /PackedVector4Array/);

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-ptrcall-packed-array-signature-family"],
  "package.json must expose test:godot-methodbind-ptrcall-packed-array-signature-family.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-packed-array-signature-family/,
  "PackedArray signature-family validation must be part of the ptrcall dispatch aggregate gate.",
);

console.log("Godot MethodBind ptrcall PackedArray signature-family regression passed.");
