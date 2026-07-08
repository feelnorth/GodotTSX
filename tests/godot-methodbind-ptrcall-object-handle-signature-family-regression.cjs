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
  report.methodBindSignatureFamilyCandidates.length > 9000,
  `Object handle signature-family candidates must exceed value-only candidates, got ${report.methodBindSignatureFamilyCandidates.length}.`,
);

const candidateMembers = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.member));
const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));

for (const member of ["Node.add_child", "Node.get_node", "Tween.bind_node", "Resource.duplicate"]) {
  assert.ok(candidateMembers.has(member), `${member} must be generated as an Object handle signature-family candidate.`);
}

for (const signatureKey of [
  "method:void(Node,bool,enum::Node.InternalMode)",
  "method:Node(NodePath)",
  "method:Tween(Node)",
  "method:Resource(bool)",
]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be generated.`);
}

assert.match(registryHeader, /JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\s*=\s*14/);
assert.match(registryHeader, /return_class_id/);
assert.match(registryHeader, /argument_class_ids/);
assertStaticMethodBindHotspot(generatedCpp, "Node", "add_child");
assert.match(generatedCpp, /"method:void\(Node,bool,enum::Node\.InternalMode\)"/);
assertStaticMethodBindHotspot(generatedCpp, "Node", "get_node");
assert.match(generatedCpp, /"method:Node\(NodePath\)"/);
assert.match(generatedCpp, /argumentClassIds|argument_class_ids|\{\s*JSB_CLASS_NODE/);

assert.match(registryCpp, /decode_ptrcall_object_arg/);
assert.match(registryCpp, /encode_ptrcall_object_return/);
assert.match(registryCpp, /is_ptrcall_enum_type/);
assert.match(registryCpp, /is_ptrcall_object_type/);
assert.match(registryCpp, /jsbradge_typed_class_id_for_object/);
assert.doesNotMatch(registryCpp, /is_void_node_bool_int_method_hotspot/);
assert.doesNotMatch(registryCpp, /is_object_nodepath_method_hotspot/);
assert.match(methodDispatchBody, /dispatch_signature_family_methodbind_ptrcall/);
assert.doesNotMatch(methodDispatchBody, /GDExtensionObjectPtr\s+child_owner/);
assert.doesNotMatch(methodDispatchBody, /GodotObject\s*\*\s*ret\s*=\s*nullptr;\s*const GDExtensionConstTypePtr ptrcall_args\[1\]/);

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-ptrcall-object-handle-signature-family"],
  "package.json must expose test:godot-methodbind-ptrcall-object-handle-signature-family.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-object-handle-signature-family"],
  /build:native-runtime-windows-debug/,
  "Object handle runtime validation must rebuild the Windows debug GDExtension before Godot headless runs.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-object-handle-signature-family/,
  "Object handle signature-family validation must be part of the ptrcall dispatch aggregate gate.",
);

console.log("Godot MethodBind ptrcall Object handle signature-family regression passed.");
