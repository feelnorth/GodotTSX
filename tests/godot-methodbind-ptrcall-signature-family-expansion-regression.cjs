#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  assertStaticMethodBindBinding,
  countStaticMethodBindBindings,
} = require("./helpers/godot-ptrcall-binding-assertions.cjs");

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
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated for automatic MethodBind signature-family expansion.",
);
assert.equal("profilePtrcallCandidates" in report, false);
assert.equal("ptrcallCandidates" in report, false);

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
  assertStaticMethodBindBinding(
    generatedCpp,
    className,
    memberName,
    `${member} must be registered as a MethodBind binding.`,
  );
}

const bindingCount = countStaticMethodBindBindings(generatedCpp);
assert.ok(
  bindingCount >= report.methodBindSignatureFamilyCandidates.length,
  `generated MethodBind binding count ${bindingCount} must cover every signature-family candidate.`,
);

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
for (const token of ["is_ptrcall_value_type", "is_ptrcall_return_type", "parse_method_signature"]) {
  assert.match(registryCpp, new RegExp(token), `${token} must support generic signature-family dispatch.`);
}

for (const forbidden of [
  /is_timer_stop_binding/,
  /is_timer_set_one_shot_binding/,
  /is_timer_set_wait_time_binding/,
  /is_node2d_get_position_binding/,
  /is_color_rect_get_color_binding/,
]) {
  assert.doesNotMatch(registryCpp, forbidden, "signature-family expansion must not add per-API binding helpers.");
}

assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-binding-generation"],
  /godot-methodbind-ptrcall-signature-family-expansion-regression/,
  "signature-family expansion validation must be part of the binding-generation gate.",
);

console.log("Godot MethodBind ptrcall signature-family expansion regression passed.");
