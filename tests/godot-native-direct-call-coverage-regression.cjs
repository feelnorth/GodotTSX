#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
assert.ok(fs.existsSync(reportPath), "typed fast path report must exist");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedFromFullApiRegistry, true);
assert.ok(Array.isArray(report.nativeDirectCallMembers), "nativeDirectCallMembers must exist");
assert.ok(Array.isArray(report.nativeDirectPropertyMembers), "nativeDirectPropertyMembers must exist");
assert.ok(Array.isArray(report.profilePtrcallCandidates), "profilePtrcallCandidates must exist");

assert.ok(
  report.nativeDirectCallMembers.length >= 8000,
  `native direct method coverage must stay broad, got ${report.nativeDirectCallMembers.length}`,
);
assert.ok(
  report.nativeDirectCallMembers.some((item) => item.member === "RigidBody3D.apply_central_impulse"),
  "RigidBody3D.apply_central_impulse must be a native direct call member",
);
assert.ok(
  report.nativeDirectCallMembers.some((item) => item.member === "Node.add_child"),
  "Node.add_child must be a native direct call member",
);
assert.ok(
  report.nativeDirectPropertyMembers.some((item) => item.member === "Node3D.position"),
  "Node3D.position must be a native direct property member",
);
assert.ok(
  report.nativeDirectPropertyMembers.length >= 2500,
  `native direct property coverage must be generated from accessor proofs, got ${report.nativeDirectPropertyMembers.length}`,
);
for (const member of ["GraphEdit.zoom", "Label.text", "GraphFrame.tint_color"]) {
  assert.ok(
    report.nativeDirectPropertyMembers.some((item) => item.member === member && item.reason === "native-direct-property-accessor-proof"),
    `${member} must be a generated native direct property member proven from getter/setter signatures`,
  );
  assert.ok(
    !report.genericVariantMembers.some((item) => item.member === member),
    `${member} must not remain on the generic variant property path`,
  );
}
assert.ok(
  report.profilePtrcallCandidates.some((item) => item.member === "RigidBody3D.apply_central_impulse"),
  "profile ptrcall candidates must retain existing hot members",
);
assert.ok(
  report.profilePtrcallCandidates.length < report.nativeDirectCallMembers.length,
  "profile ptrcall candidates must remain a hot subset, not masquerade as full direct-call coverage",
);

console.log("Godot native direct call coverage regression passed.");
