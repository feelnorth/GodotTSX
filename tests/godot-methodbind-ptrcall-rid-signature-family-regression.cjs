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

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const runtimeCpp = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated.",
);

const ridCandidates = report.methodBindSignatureFamilyCandidates.filter((item) => /\bRID\b/.test(item.signatureKey));
assert.ok(ridCandidates.length >= 100, `RID signature-family candidates must be generated, got ${ridCandidates.length}.`);

const candidateMembers = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.member));
const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));

for (const member of [
  "CanvasLayer.get_canvas",
  "NavigationAgent3D.set_navigation_map",
  "NavigationAgent3D.get_navigation_map",
]) {
  assert.ok(candidateMembers.has(member), `${member} must be generated as a RID signature-family candidate.`);
}

for (const signatureKey of ["method:RID()", "method:void(RID)"]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be generated.`);
}

assertStaticMethodBindHotspot(generatedCpp, "CanvasLayer", "get_canvas");
assert.match(generatedCpp, /"method:RID\(\)"/);
assertStaticMethodBindHotspot(generatedCpp, "NavigationAgent3D", "set_navigation_map");
assert.match(generatedCpp, /"method:void\(RID\)"/);
assertStaticMethodBindHotspot(generatedCpp, "NavigationAgent3D", "get_navigation_map");

assert.match(registryCpp, /is_ptrcall_rid_type/);
assert.match(registryCpp, /decode_ptrcall_rid_arg/);
assert.match(registryCpp, /encode_ptrcall_rid_return/);
assert.match(registryCpp, /Variant::RID/);
assert.match(runtimeCpp, /case JsBradgeTypedReturnKind::RID:/);
assert.match(runtimeCpp, /rid\["__godotType"\] = "RID"/);
assert.match(runtimeCpp, /rid\["valid"\] = value\.typed\.rid_value\.is_valid\(\)/);

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-ptrcall-rid-signature-family"],
  "package.json must expose test:godot-methodbind-ptrcall-rid-signature-family.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-rid-signature-family/,
  "RID signature-family validation must be part of the ptrcall dispatch aggregate gate.",
);

console.log("Godot MethodBind ptrcall RID signature-family regression passed.");
