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

assertStaticMethodBindBinding(generatedCpp, "Object", "call");
assertStaticMethodBindBinding(generatedCpp, "Object", "emit_signal");
assertStaticMethodBindBinding(generatedCpp, "Node", "rpc");
assert.match(generatedCpp, /variant_call/);
assert.match(generatedCpp, /true,\s*\/\/ variant_call/);

assert.match(registryHeader, /variant_call/);
assert.match(registryHeader, /method_bind_call_dispatch_count/);
assert.match(registryCpp, /object_method_bind_call/);
assert.match(registryCpp, /dispatch_methodbind_variant_call/);
assert.match(registryCpp, /methodBindVariantCallDispatchCount/);
assert.match(
  registryCpp,
  /if \(\(!binding->variant_call && arg_count != int\(binding->argument_count\)\) \|\|[\s\S]*?\(binding->variant_call && arg_count < int\(binding->argument_count\)\)\)/,
  "Variant-call MethodBind 必须允许固定参数之后继续携带 vararg。",
);
assert.doesNotMatch(registryCpp, /target->callv\(StringName/);

assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-binding-generation"],
  /godot-methodbind-variant-call-vararg-regression/,
);

console.log("Godot MethodBind Variant call vararg regression passed.");
