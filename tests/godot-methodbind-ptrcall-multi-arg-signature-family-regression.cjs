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

function extractMethodDispatchBody(registryCpp) {
  const start = registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_method");
  const end = registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_get");
  assert.ok(start >= 0 && end > start, "method ptrcall dispatch body must be present.");
  return registryCpp.slice(start, end);
}

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));
const methodDispatchBody = extractMethodDispatchBody(registryCpp);

assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated.",
);
assert.ok(
  report.methodBindSignatureFamilyCandidates.length > 7519,
  `multi-arg signature-family candidates must exceed previous 0/1-arg count, got ${report.methodBindSignatureFamilyCandidates.length}.`,
);

const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));
for (const signatureKey of [
  "method:void(float,bool)",
  "method:void(Vector2,bool)",
  "method:void(Vector3,float)",
  "method:void(Vector3,Vector3,bool)",
  "method:bool(StringName,StringName)",
  "method:int(StringName,StringName)",
  "method:Color(StringName,StringName)",
]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be included in multi-arg signature-family candidates.`);
}

assert.ok(
  [...candidateSignatures].some((signatureKey) => /^method:[^(]+\([^,]+,[^,]+\)$/.test(signatureKey)),
  "two-argument signature families must be generated.",
);
assert.ok(
  [...candidateSignatures].some((signatureKey) => /^method:[^(]+\([^,]+,[^,]+,[^,]+\)$/.test(signatureKey)),
  "three-argument signature families must be generated.",
);

for (const member of ["Node2D.move_local_x", "Node3D.look_at", "Control.get_theme_color"]) {
  assert.ok(
    report.methodBindSignatureFamilyCandidates.some((item) => item.member === member),
    `${member} must be generated from multi-arg signature-family expansion.`,
  );
  const [className, memberName] = member.split(".");
  assertStaticMethodBindHotspot(
    generatedCpp,
    className,
    memberName,
    `${member} must be registered as MethodBind hotspot metadata.`,
  );
}

assert.match(registryHeader, /JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\s*=\s*14/, "runtime must expose a fixed fourteen-argument ptrcall capacity.");
assert.match(
  registryCpp,
  /kMaxMethodBindPtrcallArgs\s*=\s*JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS/,
  "runtime must use the shared fourteen-argument ptrcall capacity.",
);
assert.match(registryCpp, /struct\s+PtrcallMethodSignature/, "runtime must parse method signatures into a fixed-capacity structure.");
assert.match(registryCpp, /parse_method_signature/, "runtime must use a generic method signature parser.");
assert.doesNotMatch(registryCpp, /method_signature_single_argument_type/, "single-argument-only parser must be removed.");
assert.doesNotMatch(registryCpp, /GDExtensionConstTypePtr\s+active_args\[1\]/, "ptrcall dispatch must not be limited to one argument.");
assert.doesNotMatch(registryCpp, /is_void_vector3_vector3_bool_method_hotspot/, "Node3D.look_at must not require a per-API multi-arg helper.");
assert.match(methodDispatchBody, /dispatch_signature_family_methodbind_ptrcall/, "method dispatch must keep the generic signature-family entrypoint.");

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-ptrcall-multi-arg-signature-family"],
  "package.json must expose test:godot-methodbind-ptrcall-multi-arg-signature-family.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-multi-arg-signature-family"],
  /build:native-runtime-windows-debug/,
  "multi-arg runtime validation must rebuild the Windows debug GDExtension before Godot headless runs.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-multi-arg-signature-family/,
  "multi-arg signature-family validation must be part of the ptrcall dispatch aggregate gate.",
);

console.log("Godot MethodBind ptrcall multi-arg signature-family regression passed.");
