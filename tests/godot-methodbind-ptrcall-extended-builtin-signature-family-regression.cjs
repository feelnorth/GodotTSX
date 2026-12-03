#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
assert.ok(fs.existsSync(reportPath), "typed fast path report must be generated.");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const candidates = new Map(
  report.methodBindSignatureFamilyCandidates.map((candidate) => [candidate.member, candidate]),
);

const expectedMembers = {
  "TileSetSource.get_tile_id": {
    type: "Vector2i",
    signature: "method:Vector2i(int)",
  },
  "GridMap.local_to_map": {
    type: "Vector3i",
    signature: "method:Vector3i(Vector3)",
  },
  "TileSetAtlasSource.get_tile_texture_region": {
    type: "Rect2i",
    signature: "method:Rect2i(Vector2i,int)",
  },
  "CanvasLayer.get_transform": {
    type: "Transform2D",
    signature: "method:Transform2D()",
  },
  "MultiMesh.get_aabb": {
    type: "AABB",
    signature: "method:AABB()",
  },
  "WorldBoundaryShape3D.get_plane": {
    type: "Plane",
    signature: "method:Plane()",
  },
  "Camera3D.get_camera_projection": {
    type: "Projection",
    signature: "method:Projection()",
  },
};

for (const [member, expectation] of Object.entries(expectedMembers)) {
  const candidate = candidates.get(member);
  assert.ok(candidate, `${member} using ${expectation.type} must enter MethodBind ptrcall signature-family candidates.`);
  assert.equal(candidate.signatureKey, expectation.signature);
  assert.equal(candidate.reason, "methodbind-signature-family");
}

const valueHeader = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.h");
const valueImpl = read("native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp");
const returnHeader = read("native/jsbradge_runtime/core/jsbradge_typed_return.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const jsFacade = read("js-core/godot-typed-api.ts");

const typedValueExpectations = {
  Vector2i: { kind: "VECTOR2I", slot: "vector2i_value", codec: "vector2i", variant: "VECTOR2I" },
  Vector3i: { kind: "VECTOR3I", slot: "vector3i_value", codec: "vector3i", variant: "VECTOR3I" },
  Vector4i: { kind: "VECTOR4I", slot: "vector4i_value", codec: "vector4i", variant: "VECTOR4I" },
  Rect2i: { kind: "RECT2I", slot: "rect2i_value", codec: "rect2i", variant: "RECT2I" },
  AABB: { kind: "AABB", slot: "aabb_value", codec: "aabb", variant: "AABB" },
  Plane: { kind: "PLANE", slot: "plane_value", codec: "plane", variant: "PLANE" },
  Transform2D: { kind: "TRANSFORM2D", slot: "transform2d_value", codec: "transform2d", variant: "TRANSFORM2D" },
  Projection: { kind: "PROJECTION", slot: "projection_value", codec: "projection", variant: "PROJECTION" },
};

for (const [type, expectation] of Object.entries(typedValueExpectations)) {
  assert.match(valueHeader, new RegExp(`\\b${expectation.kind}\\b`), `typed value kind must include ${expectation.kind}.`);
  assert.match(returnHeader, new RegExp(`\\b${expectation.kind}\\b`), `typed return kind must include ${expectation.kind}.`);
  assert.match(valueHeader, new RegExp(`encode_${expectation.codec}\\b`), `${type} encoder must be declared.`);
  assert.match(valueHeader, new RegExp(`decode_${expectation.codec}\\b`), `${type} decoder must be declared.`);
  assert.match(valueImpl, new RegExp(`JsBradgeTypedValueCodec::encode_${expectation.codec}\\b`), `${type} encoder must be implemented.`);
  assert.match(valueImpl, new RegExp(`JsBradgeTypedValueCodec::decode_${expectation.codec}\\b`), `${type} decoder must be implemented.`);
  assert.match(valueImpl, new RegExp(`Variant::${expectation.variant}`), `${type} must round-trip through Variant conversion.`);
  assert.match(registryCpp, new RegExp(`\\b${type}\\s+${expectation.slot}\\b`), `${type} must have a typed ptrcall slot.`);
  assert.match(registryCpp, new RegExp(`type == "${type}"`), `${type} must be accepted by ptrcall type checks.`);
  assert.match(registryCpp, new RegExp(`decode_${expectation.codec}\\(`), `${type} ptrcall arguments must decode from typed value.`);
  assert.match(registryCpp, new RegExp(`encode_${expectation.codec}\\(`), `${type} ptrcall returns must encode as typed return.`);
  assert.match(generator, new RegExp(`case "${type}"[\\s\\S]*return "${type}"`), `${type} must be generated as a C++ value type.`);
  assert.match(jsFacade, new RegExp(`class ${type}\\b`), `${type} must be available in the TS facade.`);
}

console.log("Godot MethodBind ptrcall extended builtin signature-family regression passed.");
