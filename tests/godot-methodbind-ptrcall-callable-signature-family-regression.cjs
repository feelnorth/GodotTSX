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

function signatureTypes(signatureKey) {
  const match = String(signatureKey || "").match(/^method:([^(]+)\((.*)\)$/);
  if (!match) return [];
  const args = match[2] ? match[2].split(",").map((item) => item.trim()).filter(Boolean) : [];
  return [match[1], ...args];
}

function hasExactType(signatureKey, typeName) {
  return signatureTypes(signatureKey).includes(typeName);
}

const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));
const generatedCpp = read("native/godottsx_runtime/generated/godot_ptrcall_bindings.cpp");
const registryCpp = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated.",
);

const callableCandidates = report.methodBindSignatureFamilyCandidates.filter((item) =>
  hasExactType(item.signatureKey, "Callable")
);
assert.ok(callableCandidates.length >= 20, `Callable signature-family candidates must be generated, got ${callableCandidates.length}.`);

const candidateMembers = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.member));
const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));

for (const member of [
  "MultiplayerSpawner.set_spawn_function",
  "MultiplayerSpawner.get_spawn_function",
  "SceneMultiplayer.set_auth_callback",
  "SceneMultiplayer.get_auth_callback",
]) {
  assert.ok(candidateMembers.has(member), `${member} must be generated as a Callable signature-family candidate.`);
}

for (const signatureKey of [
  "method:void(Callable)",
  "method:Callable()",
]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be generated.`);
}

for (const [className, memberName] of [
  ["MultiplayerSpawner", "set_spawn_function"],
  ["MultiplayerSpawner", "get_spawn_function"],
  ["SceneMultiplayer", "set_auth_callback"],
  ["SceneMultiplayer", "get_auth_callback"],
]) {
  assertStaticMethodBindBinding(generatedCpp, className, memberName);
}

for (const token of [
  "\"method:void(Callable)\"",
  "\"method:Callable()\"",
]) {
  assert.match(generatedCpp, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

assert.match(registryCpp, /#include <godot_cpp\/variant\/callable\.hpp>/);
assert.match(registryCpp, /is_ptrcall_callable_type/);
assert.match(registryCpp, /decode_ptrcall_callable_arg/);
assert.match(registryCpp, /encode_ptrcall_callable_return/);
assert.match(registryCpp, /Variant::CALLABLE/);

assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-binding-generation"],
  /godot-methodbind-ptrcall-callable-signature-family-regression/,
);

console.log("Godot MethodBind ptrcall Callable signature-family regression passed.");
