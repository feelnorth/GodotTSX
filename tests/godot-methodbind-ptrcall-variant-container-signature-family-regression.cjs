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
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const packageJson = JSON.parse(read("package.json"));

assert.ok(
  Array.isArray(report.methodBindSignatureFamilyCandidates),
  "methodBindSignatureFamilyCandidates must be generated.",
);

const variantCandidates = report.methodBindSignatureFamilyCandidates.filter((item) => hasExactType(item.signatureKey, "Variant"));
const arrayCandidates = report.methodBindSignatureFamilyCandidates.filter((item) => hasExactType(item.signatureKey, "Array"));
const dictionaryCandidates = report.methodBindSignatureFamilyCandidates.filter((item) => hasExactType(item.signatureKey, "Dictionary"));

assert.ok(variantCandidates.length >= 100, `Variant signature-family candidates must be generated, got ${variantCandidates.length}.`);
assert.ok(arrayCandidates.length >= 50, `Array signature-family candidates must be generated, got ${arrayCandidates.length}.`);
assert.ok(dictionaryCandidates.length >= 50, `Dictionary signature-family candidates must be generated, got ${dictionaryCandidates.length}.`);

const candidateMembers = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.member));
const candidateSignatures = new Set(report.methodBindSignatureFamilyCandidates.map((item) => item.signatureKey));

for (const member of [
  "Object.set_meta",
  "Object.get_meta",
  "LineEdit.set_structured_text_bidi_override_options",
  "LineEdit.get_structured_text_bidi_override_options",
  "GraphEdit.set_type_names",
  "GraphEdit.get_type_names",
]) {
  assert.ok(candidateMembers.has(member), `${member} must be generated as a Variant container signature-family candidate.`);
}

for (const signatureKey of [
  "method:void(StringName,Variant)",
  "method:Variant(StringName,Variant)",
  "method:void(Array)",
  "method:Array()",
  "method:void(Dictionary)",
  "method:Dictionary()",
]) {
  assert.ok(candidateSignatures.has(signatureKey), `${signatureKey} must be generated.`);
}

for (const [className, memberName] of [
  ["Object", "set_meta"],
  ["Object", "get_meta"],
  ["LineEdit", "set_structured_text_bidi_override_options"],
  ["LineEdit", "get_structured_text_bidi_override_options"],
  ["GraphEdit", "set_type_names"],
  ["GraphEdit", "get_type_names"],
]) {
  assertStaticMethodBindHotspot(generatedCpp, className, memberName);
}

for (const token of [
  "\"method:void(StringName,Variant)\"",
  "\"method:Variant(StringName,Variant)\"",
  "\"method:void(Array)\"",
  "\"method:Array()\"",
  "\"method:void(Dictionary)\"",
  "\"method:Dictionary()\"",
]) {
  assert.match(generatedCpp, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

assert.match(registryCpp, /is_ptrcall_variant_container_type/);
assert.match(registryCpp, /decode_ptrcall_variant_container_arg/);
assert.match(registryCpp, /encode_ptrcall_variant_container_return/);
assert.match(registryCpp, /Variant::ARRAY/);
assert.match(registryCpp, /Variant::DICTIONARY/);

assert.ok(
  packageJson.scripts?.["test:godot-methodbind-ptrcall-variant-container-signature-family"],
  "package.json must expose test:godot-methodbind-ptrcall-variant-container-signature-family.",
);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-variant-container-signature-family/,
  "Variant container signature-family validation must be part of the ptrcall dispatch aggregate gate.",
);

console.log("Godot MethodBind ptrcall Variant container signature-family regression passed.");
