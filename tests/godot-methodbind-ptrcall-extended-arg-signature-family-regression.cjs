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

assert.equal(report.methodBindSignatureFamilyMaxArgs, 14, "MethodBind signature family max args must cover Godot's current 14-arg ceiling.");
assert.ok(
  Number.isInteger(report.methodBindExtendedArgSignatureFamilyCandidates) &&
    report.methodBindExtendedArgSignatureFamilyCandidates >= 323,
  "extended 4-14 arg candidate count must include high-arity Godot methods.",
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
assert.ok(
  candidates.some((item) => Number(item.argumentCount) >= 9 && Number(item.argumentCount) <= 14),
  "9-14 arg candidates must be represented in the structured report.",
);

const graphNodeSetSlot = candidates.find((item) => item.member === "GraphNode.set_slot");
assert.ok(graphNodeSetSlot, "GraphNode.set_slot must be generated as a 10-arg MethodBind candidate.");
assert.equal(graphNodeSetSlot.argumentCount, 10);
assert.deepEqual(graphNodeSetSlot.argumentTypes, ["int", "bool", "int", "Color", "bool", "int", "Color", "Texture2D", "Texture2D", "bool"]);
assert.equal(graphNodeSetSlot.returnType, "void");
assert.equal(graphNodeSetSlot.signatureKey, "method:void(int,bool,int,Color,bool,int,Color,Texture2D,Texture2D,bool)");

const volumetricFog = candidates.find((item) => item.member === "RenderingServer.environment_set_volumetric_fog");
assert.ok(volumetricFog, "RenderingServer.environment_set_volumetric_fog must prove the 14-arg boundary is covered.");
assert.equal(volumetricFog.argumentCount, 14);

assert.match(registryHeader, /JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\s*=\s*14/);
assert.match(registryHeader, /argument_class_ids\[JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS\]/);
assert.doesNotMatch(registryCpp, /GDExtensionConstTypePtr\s+active_args\[3\]/);
assert.doesNotMatch(registryCpp, /GDExtensionConstTypePtr\s+active_args\[8\]/);
assert.doesNotMatch(registryCpp, /\{\s*nullptr,\s*nullptr,\s*nullptr\s*\}/);
assertStaticMethodBindHotspot(generatedCpp, "TextEdit", "search");
assertStaticMethodBindHotspot(generatedCpp, "GraphNode", "set_slot");
assert.match(generatedCpp, /method:Vector2i\(String,int,int,int\)/);
assert.match(generatedCpp, /method:void\(int,bool,int,Color,bool,int,Color,Texture2D,Texture2D,bool\)/);
assert.doesNotMatch(registryCpp, /TextEdit\.search|is_text_edit_search/);
assert.match(runtimeCpp, /case JsBradgeTypedReturnKind::VECTOR2I:/);
assert.match(runtimeCpp, /"__godotType"\]\s*=\s*"Vector2i"/);

assert.ok(packageJson.scripts?.["test:godot-methodbind-ptrcall-extended-arg-signature-family"]);
assert.match(
  packageJson.scripts["test:godot-methodbind-ptrcall-dispatch"],
  /test:godot-methodbind-ptrcall-extended-arg-signature-family/,
);

console.log("Godot MethodBind ptrcall extended-arg signature-family regression passed.");
