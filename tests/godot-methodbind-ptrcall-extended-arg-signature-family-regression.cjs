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

function readJson(relativePath) {
  return JSON.parse(read(relativePath).replace(/^\uFEFF/, ""));
}

const report = readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const generatedCpp = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const runtimeCpp = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const packageJson = readJson("package.json");

assert.equal(report.methodBindSignatureFamilyMaxArgs, 8, "MethodBind signature family max args must be 8.");
assert.ok(
  Number.isInteger(report.methodBindExtendedArgSignatureFamilyCandidates) &&
    report.methodBindExtendedArgSignatureFamilyCandidates > 0,
  "extended 4-8 arg candidate count must be present.",
);

const candidates = report.methodBindSignatureFamilyCandidates || [];
const textEditSearch = candidates.find((item) => item.member === "TextEdit.search");
assert.ok(textEditSearch, "TextEdit.search must be generated as a 4-arg MethodBind candidate.");
assert.equal(textEditSearch.argumentCount, 4);
assert.deepEqual(textEditSearch.argumentTypes, ["String", "int", "int", "int"]);
assert.equal(textEditSearch.returnType, "Vector2i");
assert.equal(textEditSearch.signatureKey, "method:Vector2i(String,int,int,int)");

assert.ok(
  candidates.some((item) => Number(item.argumentCount) >= 5 && Number(item.argumentCount) <= 8),
  "5-8 arg candidates must be represented in the structured report.",
);

assert.match(registryHeader, /JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\s*=\s*8/);
assert.match(registryHeader, /argument_class_ids\[JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\]/);
assert.doesNotMatch(registryCpp, /GDExtensionConstTypePtr\s+active_args\[3\]/);
assert.doesNotMatch(registryCpp, /\{\s*nullptr,\s*nullptr,\s*nullptr\s*\}/);
assertStaticMethodBindHotspot(generatedCpp, "TextEdit", "search");
assert.match(generatedCpp, /method:Vector2i\(String,int,int,int\)/);
assert.doesNotMatch(registryCpp, /TextEdit\.search|is_text_edit_search/);
assert.match(runtimeCpp, /case JsBradgeTypedReturnKind::VECTOR2I:/);
assert.match(runtimeCpp, /"__godotType"\]\s*=\s*"Vector2i"/);

assert.ok(packageJson.scripts?.["test:godot-methodbind-ptrcall-extended-arg-signature-family"]);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-extended-arg-signature-family/,
);

console.log("Godot MethodBind ptrcall extended-arg signature-family regression passed.");
