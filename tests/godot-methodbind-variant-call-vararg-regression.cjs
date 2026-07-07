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
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.ok(
  Array.isArray(report.methodBindVariantCallCandidates),
  "methodBindVariantCallCandidates must be generated.",
);

const members = new Set(report.methodBindVariantCallCandidates.map((item) => item.member));
assert.ok(report.methodBindVariantCallCandidates.length >= 10, `vararg MethodBind call candidates must cover Godot vararg methods, got ${report.methodBindVariantCallCandidates.length}.`);

for (const member of [
  "Object.call",
  "Object.emit_signal",
  "Node.rpc",
  "Node.rpc_id",
  "SceneTree.call_group",
  "SceneTree.call_group_flags",
]) {
  assert.ok(members.has(member), `${member} must be generated as a MethodBind Variant call candidate.`);
}

assertStaticMethodBindHotspot(generatedCpp, "Object", "call");
assertStaticMethodBindHotspot(generatedCpp, "Object", "emit_signal");
assertStaticMethodBindHotspot(generatedCpp, "Node", "rpc");
assert.match(generatedCpp, /variant_call/);
assert.match(generatedCpp, /true,\s*\/\/ variant_call/);

assert.match(registryHeader, /variant_call/);
assert.match(registryHeader, /method_bind_call_dispatch_count/);
assert.match(registryCpp, /object_method_bind_call/);
assert.match(registryCpp, /dispatch_methodbind_variant_call/);
assert.match(registryCpp, /methodBindVariantCallDispatchCount/);
assert.doesNotMatch(registryCpp, /target->callv\(StringName/);

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-variant-call-vararg"],
  "package.json must expose test:godot-methodbind-variant-call-vararg.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-variant-call-vararg/,
  "vararg MethodBind Variant call validation must be part of the MethodBind aggregate gate.",
);

console.log("Godot MethodBind Variant call vararg regression passed.");
