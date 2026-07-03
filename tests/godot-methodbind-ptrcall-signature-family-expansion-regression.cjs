#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function countOccurrences(source, pattern) {
  return (source.match(pattern) || []).length;
}

function extractMethodDispatchBody(registryCpp) {
  const start = registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_method");
  const end = registryCpp.indexOf("bool JsBradgeTypedBindingRegistry::try_call_methodbind_ptrcall_property_get");
  assert.ok(start >= 0 && end > start, "method ptrcall dispatch body must be present.");
  return registryCpp.slice(start, end);
}

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.ok(Array.isArray(report.profilePtrcallCandidates), "profilePtrcallCandidates must stay available.");
assert.ok(Array.isArray(report.ptrcallCandidates), "ptrcallCandidates compatibility field must stay available.");
assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated for automatic MethodBind signature-family expansion.",
);
assert.ok(
  report.methodBindSignatureFamilyCandidates.length > report.profilePtrcallCandidates.length,
  "signature-family candidates must exceed the profile/hot member subset.",
);

const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));
for (const signatureKey of [
  "method:void()",
  "method:void(bool)",
  "method:void(int)",
  "method:void(float)",
  "method:void(String)",
  "method:void(StringName)",
  "method:bool()",
  "method:bool(int)",
  "method:bool(String)",
  "method:bool(StringName)",
  "method:int()",
  "method:int(int)",
  "method:int(String)",
  "method:float()",
  "method:float(int)",
  "method:String()",
  "method:String(int)",
  "method:StringName()",
  "method:NodePath()",
  "method:Vector2()",
  "method:void(Vector2)",
  "method:Vector3()",
  "method:void(Vector3)",
  "method:Color()",
  "method:void(Color)",
]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be included in MethodBind signature-family candidates.`);
}

for (const member of [
  "Timer.stop",
  "Timer.set_one_shot",
  "Timer.set_wait_time",
  "Timer.get_wait_time",
  "Node.set_name",
  "Node.get_name",
  "Node2D.set_position",
  "Node2D.get_position",
  "Node3D.set_position",
  "Node3D.get_position",
  "ColorRect.set_color",
  "ColorRect.get_color",
]) {
  assert.ok(
    report.methodBindSignatureFamilyCandidates.some((item) => item.member === member),
    `${member} must be generated from signature-family expansion.`,
  );
  const [className, memberName] = member.split(".");
  assert.match(
    generatedCpp,
    new RegExp(`jsb_methodbind_hotspot_${className}_${memberName}`),
    `${member} must be registered as a MethodBind hotspot.`,
  );
}

const profileCount = report.profilePtrcallCandidates.length;
const hotspotCount = countOccurrences(generatedCpp, /register_methodbind_ptrcall_hotspot/g);
assert.ok(hotspotCount > profileCount, `generated MethodBind hotspot count ${hotspotCount} must exceed profile count ${profileCount}.`);

const methodDispatchBody = extractMethodDispatchBody(registryCpp);
assert.match(methodDispatchBody, /dispatch_signature_family_methodbind_ptrcall/, "method dispatch must call generic signature-family dispatch.");
for (const token of [
  "decode_ptrcall_arg",
  "encode_ptrcall_return",
]) {
  assert.match(registryCpp, new RegExp(token), `${token} must be part of generic signature-family dispatch.`);
}
for (const token of [
  "dispatch_signature_family_methodbind_ptrcall",
]) {
  assert.match(methodDispatchBody, new RegExp(token.replace(/[()]/g, "\\$&")), `${token} must be part of generic signature-family dispatch.`);
}
for (const signatureKey of ["method:void(Vector3)", "method:Color()"]) {
  assert.match(registryCpp, new RegExp(signatureKey.replace(/[()]/g, "\\$&")), `${signatureKey} must be supported by generic signature-family dispatch.`);
}

for (const forbidden of [
  /is_timer_stop_hotspot/,
  /is_timer_set_one_shot_hotspot/,
  /is_timer_set_wait_time_hotspot/,
  /is_node2d_get_position_hotspot/,
  /is_color_rect_get_color_hotspot/,
]) {
  assert.doesNotMatch(registryCpp, forbidden, "signature-family expansion must not add per-API hotspot helpers.");
}

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-ptrcall-signature-family-expansion"],
  "package.json must expose test:godot-methodbind-ptrcall-signature-family-expansion.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-signature-family-expansion/,
  "signature-family expansion validation must be part of the ptrcall dispatch aggregate gate.",
);

console.log("Godot MethodBind ptrcall signature-family expansion regression passed.");
