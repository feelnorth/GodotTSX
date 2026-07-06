#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const registryCppPath = path.join(root, "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");

assert.ok(fs.existsSync(reportPath), "typed fast path report must be generated.");
assert.ok(fs.existsSync(registryCppPath), "typed binding registry source must exist.");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
const registryCpp = fs.readFileSync(registryCppPath, "utf8");
const candidates = new Map(
  report.methodBindSignatureFamilyCandidates.map((candidate) => [candidate.member, candidate])
);

const expectedComplexBuiltinMembers = {
  "VisualShaderNodeVec4Parameter.get_default_value": {
    type: "Vector4",
    signature: "method:Vector4()",
  },
  "SpringBoneCollision3D.get_rotation_offset": {
    type: "Quaternion",
    signature: "method:Quaternion()",
  },
  "Node3D.get_basis": {
    type: "Basis",
    signature: "method:Basis()",
  },
  "Node3D.get_global_transform": {
    type: "Transform3D",
    signature: "method:Transform3D()",
  },
  "TabBar.get_tab_rect": {
    type: "Rect2",
    signature: "method:Rect2(int)",
  },
};

for (const [member, expectation] of Object.entries(expectedComplexBuiltinMembers)) {
  const candidate = candidates.get(member);
  assert.ok(candidate, `${member} using ${expectation.type} must enter MethodBind ptrcall signature-family candidates.`);
  assert.equal(candidate.signatureKey, expectation.signature);
  assert.equal(candidate.reason, "methodbind-signature-family");
}

const expectedPtrcallSlots = {
  Vector4: "vector4_value",
  Quaternion: "quaternion_value",
  Basis: "basis_value",
  Transform3D: "transform3d_value",
  Rect2: "rect2_value",
};

for (const [type, slotName] of Object.entries(expectedPtrcallSlots)) {
  assert.match(registryCpp, new RegExp(`\\b${type}\\s+${slotName}\\b`), `${type} must have a typed ptrcall slot.`);
  assert.match(registryCpp, new RegExp(`type == "${type}"`), `${type} must be accepted by ptrcall type checks.`);
}

for (const codec of ["vector4", "quaternion", "basis", "transform3d", "rect2"]) {
  assert.match(registryCpp, new RegExp(`decode_${codec}\\(`), `${codec} must decode typed ptrcall arguments.`);
  assert.match(registryCpp, new RegExp(`encode_${codec}\\(`), `${codec} must encode typed ptrcall return values.`);
}

for (const kind of ["VECTOR4", "QUATERNION", "BASIS", "TRANSFORM3D", "RECT2"]) {
  assert.match(registryCpp, new RegExp(`JsBradgeTypedReturnKind::${kind}`), `${kind} return kind must be used by ptrcall return encoding.`);
}

console.log("Godot MethodBind ptrcall complex builtin signature-family regression passed.");
