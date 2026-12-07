#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  listGeneratedTypedBindingCppFiles,
  readRepositoryGeneratedTypedBindings,
} = require("./helpers/generated-typed-bindings-source.cjs");

const repoRoot = path.resolve(__dirname, "..");

const expectedFiles = [
  "js-core/generated/godot.typed.ids.ts",
  "js-core/generated/godot.typed.generated.ts",
  "native/godottsx_runtime/generated/godot_typed_binding_ids.h",
  "native/godottsx_runtime/generated/godot_typed_bindings.h",
  "native/godottsx_runtime/generated/godot_typed_bindings.cpp",
  "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json",
];

for (const relativePath of expectedFiles) {
  const absolutePath = path.join(repoRoot, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Expected generated source file to exist: ${relativePath}`);
  }
}

const nativeBindings = readRepositoryGeneratedTypedBindings(repoRoot);
const nativeBindingFiles = listGeneratedTypedBindingCppFiles(path.join(
  repoRoot,
  "native/godottsx_runtime/generated",
));
if (nativeBindingFiles.length !== 21) {
  throw new Error(`Expected aggregate + 20 typed binding shards, got ${nativeBindingFiles.length}.`);
}
const generatedTsPath = path.join(
  repoRoot,
  "js-core/generated/godot.typed.generated.ts"
);
const generatedTs = fs.readFileSync(generatedTsPath, "utf8");
if (!generatedTs.includes("static load(path: string, typeHint?: string, cacheMode?: number): Resource")) {
  throw new Error("Expected ResourceLoader.load generated TypeScript facade to preserve optional Godot default arguments.");
}
if (!nativeBindings.includes("target->apply_central_impulse")) {
  throw new Error("Expected native typed bindings to call Godot C++ wrappers directly.");
}
if (!nativeBindings.includes("target->add_child(node, forceReadableName, internal)")) {
  throw new Error("Expected Node.add_child typed fast path to preserve forceReadableName/internal arguments.");
}
if (!nativeBindings.includes("target->instantiate(editState)")) {
  throw new Error("Expected PackedScene.instantiate typed fast path to preserve editState argument.");
}
if (!nativeBindings.includes("target->load(path, typeHint, cacheMode)")) {
  throw new Error("Expected ResourceLoader.load typed fast path to preserve cacheMode argument.");
}
for (const expectedPropertyThunk of [
  "double ret = target->get_zoom();",
  "String ret = target->get_text();",
  "Color ret = target->get_tint_color();",
]) {
  if (!nativeBindings.includes(expectedPropertyThunk)) {
    throw new Error(`Expected generated property accessor fast path: ${expectedPropertyThunk}`);
  }
}
for (const expectedPropertySetter of ["set_zoom", "set_text", "set_tint_color"]) {
  const setterPattern = new RegExp(`target->${expectedPropertySetter}\\([^)]*\\);`);
  if (!setterPattern.test(nativeBindings)) {
    throw new Error(`Expected generated property setter fast path: target->${expectedPropertySetter}(...)`);
  }
}
for (const forbiddenPropertySlowPath of [
  'target->get(StringName("zoom"))',
  'target->set(StringName("zoom")',
  'target->get(StringName("text"))',
  'target->set(StringName("text")',
  'target->get(StringName("tint_color"))',
  'target->set(StringName("tint_color")',
]) {
  if (nativeBindings.includes(forbiddenPropertySlowPath)) {
    throw new Error(`Accessor-proven properties must not use generic property slow path: ${forbiddenPropertySlowPath}`);
  }
}
if (nativeBindings.includes("ClassDB::get_method") || nativeBindings.includes("MethodBind")) {
  throw new Error("Expected native typed bindings not to use dynamic MethodBind lookup in the commercial hot path.");
}

const manifestPath = path.join(
  repoRoot,
  "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json"
);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
if (manifest.schemaVersion !== 1) {
  throw new Error("Expected typed ABI manifest schemaVersion to be 1.");
}
if (manifest.failClosed !== true) {
  throw new Error("Expected typed ABI manifest failClosed to be true.");
}
for (const [className, propertyName] of [
  ["GraphEdit", "zoom"],
  ["Label", "text"],
  ["GraphFrame", "tint_color"],
]) {
  const property = manifest.classes?.[className]?.properties?.[propertyName];
  if (!property) {
    throw new Error(`Expected typed ABI manifest property ${className}.${propertyName}`);
  }
  if (property.path !== "typed-fast-path") {
    throw new Error(`Expected accessor-proven property ${className}.${propertyName} to use typed-fast-path, got ${property.path}`);
  }
}

const slowPathMembers = new Set(manifest.variantSlowPathMembers || []);
const manifestMethodMembers = new Set();
for (const [className, classManifest] of Object.entries(manifest.classes || {})) {
  for (const methodName of Object.keys(classManifest.methods || {})) {
    manifestMethodMembers.add(`${className}.${methodName}`);
  }
}
const nativeMethodBlocks = Array.from(nativeBindings.matchAll(
  /GodotTSXTypedCallResult\s+jsb_typed_call_([A-Za-z0-9]+)_([A-Za-z0-9_]+)\([^]*?(?=\nGodotTSXTypedCallResult\s+jsb_typed_call_|\nGodotTSXTypedCallResult\s+jsb_typed_get_|\nGodotTSXTypedCallResult\s+jsb_typed_set_|\nGodotTSXTypedCallResult\s+jsb_typed_construct_|\nGodotTSXTypedCallResult\s+jsb_typed_connect_|$)/g,
));
const callvMembers = [];
for (const match of nativeMethodBlocks) {
  const memberName = `${match[1]}.${match[2]}`;
  const block = match[0];
  if (!/target->callv\(StringName\(/.test(block)) {
    continue;
  }
  callvMembers.push(memberName);
  if (!slowPathMembers.has(memberName)) {
    throw new Error(`Typed fast path member must not use callv: ${memberName}`);
  }
}
for (const memberName of slowPathMembers) {
  if (!manifestMethodMembers.has(memberName)) {
    continue;
  }
  if (!callvMembers.includes(memberName)) {
    throw new Error(`Variant slow path method must be explicit in native generated source: ${memberName}`);
  }
}

const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
if (!gitignore.split(/\r?\n/).includes(".generated/")) {
  throw new Error("Expected .generated/ to be ignored.");
}

const generator = fs.readFileSync(
  path.join(repoRoot, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  "utf8"
);
if (generator.includes("knownGodotMethodSignatures")) {
  throw new Error("Generator must not use hard-coded Godot method signature backfill.");
}

const nonRepoOutput = path.join(repoRoot, ".generated-checks", "godot-typed-bindings-nonrepo-package");
const generatedRegistryPath = path.join(
  repoRoot,
  ".generated",
  "godot-full-api-registry",
  "godot-full-api-registry.json",
);
if (!fs.existsSync(generatedRegistryPath)) {
  throw new Error("Expected the real Godot API registry generated by test:godot-typed-binding-source.");
}
const generatedRegistry = JSON.parse(fs.readFileSync(generatedRegistryPath, "utf8"));
const registryNode = generatedRegistry.classes.find((cls) => cls.name === "Node");
const registryNodeName = registryNode?.properties?.find((property) => property.name === "name");
const registryNodeNameGetter = registryNode?.methods?.find(
  (method) => method.name === registryNodeName?.getter,
);
const registryNodeNameSetter = registryNode?.methods?.find(
  (method) => method.name === registryNodeName?.setter,
);
if (
  registryNodeName?.getter !== "get_name" ||
  registryNodeName?.setter !== "set_name" ||
  !Number.isInteger(registryNodeNameGetter?.hash) ||
  registryNodeNameGetter.hash <= 0 ||
  !Number.isInteger(registryNodeNameSetter?.hash) ||
  registryNodeNameSetter.hash <= 0
) {
  throw new Error("Expected the real Godot API registry to close Node.name accessor MethodBind hashes.");
}
fs.rmSync(nonRepoOutput, { recursive: true, force: true });
fs.mkdirSync(nonRepoOutput, { recursive: true });
fs.writeFileSync(path.join(nonRepoOutput, "package.json"), JSON.stringify({ name: "not-godottsx" }, null, 2));
const nonRepoApiPath = path.join(nonRepoOutput, "layout-api.json");
const nonRepoExposurePath = path.join(nonRepoOutput, "layout-exposure.json");
fs.writeFileSync(nonRepoApiPath, JSON.stringify({
  classes: [{
    name: "Object",
    is_abstract: true,
    is_instantiable: false,
    is_refcounted: false,
    methods: [],
    properties: [],
    signals: [],
  }],
}, null, 2));
fs.writeFileSync(nonRepoExposurePath, JSON.stringify({
  schemaVersion: 1,
  failClosed: true,
  classIds: { Object: 1000 },
  methodIds: {},
  propertyIds: {},
  signalIds: {},
  classes: { Object: { methods: [], properties: [], signals: [] } },
  nonConstructibleClasses: ["Object"],
  singletons: [],
}, null, 2));
execFileSync(process.execPath, [
  path.join(repoRoot, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  nonRepoApiPath,
  nonRepoOutput,
  nonRepoExposurePath,
], { stdio: "inherit" });
listGeneratedTypedBindingCppFiles(nonRepoOutput);
if (!fs.existsSync(path.join(nonRepoOutput, "godot.typed.ids.ts"))) {
  throw new Error("Non-repo package output should remain flat.");
}
if (fs.existsSync(path.join(nonRepoOutput, "js-core", "generated", "godot.typed.ids.ts"))) {
  throw new Error("Non-repo package output must not be treated as GodotTSX repo root.");
}

console.log("Godot typed binding source regression passed.");
