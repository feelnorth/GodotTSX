#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  assertStaticMethodBindBinding,
} = require("./helpers/godot-ptrcall-binding-assertions.cjs");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function extractMethodDispatchBody(registryCpp) {
  const start = registryCpp.indexOf("bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_method");
  const end = registryCpp.indexOf("bool GodotTSXTypedBindingRegistry::try_call_methodbind_ptrcall_property_get");
  assert.ok(start >= 0 && end > start, "method ptrcall dispatch body must be present.");
  return registryCpp.slice(start, end);
}

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const generatedCpp = read("native/godottsx_runtime/generated/godot_ptrcall_bindings.cpp");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const registryCpp = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));
const methodDispatchBody = extractMethodDispatchBody(registryCpp);
const objectReturnBody = registryCpp.slice(
  registryCpp.indexOf("bool encode_ptrcall_object_return"),
  registryCpp.indexOf("bool encode_ptrcall_rid_return"),
);

assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated.",
);
assert.ok(
  report.methodBindSignatureFamilyCandidates.length > 9000,
  `Object pointer signature-family candidates must exceed value-only candidates, got ${report.methodBindSignatureFamilyCandidates.length}.`,
);

const candidateMembers = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.member));
const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));

for (const member of ["Node.add_child", "Node.get_node", "Tween.bind_node", "Resource.duplicate"]) {
  assert.ok(candidateMembers.has(member), `${member} must be generated as an Object pointer signature-family candidate.`);
}

for (const signatureKey of [
  "method:void(Node,bool,enum::Node.InternalMode)",
  "method:Node(NodePath)",
  "method:Tween(Node)",
  "method:Resource(bool)",
]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be generated.`);
}

assert.match(registryHeader, /GODOTTSX_METHODBIND_PTRCALL_MAX_ARGS\s*=\s*14/);
assert.match(registryHeader, /return_class_id/);
assert.match(registryHeader, /argument_class_ids/);
assertStaticMethodBindBinding(generatedCpp, "Node", "add_child");
assert.match(generatedCpp, /"method:void\(Node,bool,enum::Node\.InternalMode\)"/);
assertStaticMethodBindBinding(generatedCpp, "Node", "get_node");
assert.match(generatedCpp, /"method:Node\(NodePath\)"/);
assert.match(generatedCpp, /argumentClassIds|argument_class_ids|\{\s*JSB_CLASS_NODE/);

assert.match(registryCpp, /decode_ptrcall_object_arg/);
assert.match(registryCpp, /encode_ptrcall_object_return/);
assert.match(registryCpp, /GodotTSXTypedReturnKind::OBJECT_POINTER/);
assert.match(registryCpp, /encode_object_pointer/);
assert.match(registryCpp, /object_lifetime_guard/);
assert.doesNotMatch(objectReturnBody, /handle_store\.bind_object/);
assert.match(registryCpp, /is_ptrcall_enum_type/);
assert.match(registryCpp, /is_ptrcall_object_type/);
assert.match(registryCpp, /godottsx_typed_class_id_for_object/);
assert.doesNotMatch(registryCpp, /is_void_node_bool_int_method_binding/);
assert.doesNotMatch(registryCpp, /is_object_nodepath_method_binding/);
assert.match(methodDispatchBody, /dispatch_signature_family_methodbind_ptrcall/);
assert.doesNotMatch(methodDispatchBody, /GDExtensionObjectPtr\s+child_owner/);
assert.doesNotMatch(methodDispatchBody, /GodotObject\s*\*\s*ret\s*=\s*nullptr;\s*const GDExtensionConstTypePtr ptrcall_args\[1\]/);

assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-binding-generation"],
  /godot-methodbind-ptrcall-object-pointer-signature-family-regression/,
);

console.log("Godot MethodBind ptrcall Object pointer signature-family regression passed.");
