#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const repoRoot = path.resolve(__dirname, "..");

const expectedFiles = [
  "js-core/generated/godot.typed.ids.ts",
  "js-core/generated/godot.typed.generated.ts",
  "native/jsbradge_runtime/generated/godot_typed_binding_ids.h",
  "native/jsbradge_runtime/generated/godot_typed_bindings.h",
  "native/jsbradge_runtime/generated/godot_typed_bindings.cpp",
  "mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json",
];

for (const relativePath of expectedFiles) {
  const absolutePath = path.join(repoRoot, relativePath);
  if (!fs.existsSync(absolutePath)) {
    throw new Error(`Expected generated source file to exist: ${relativePath}`);
  }
}

const nativeBindingsPath = path.join(
  repoRoot,
  "native/jsbradge_runtime/generated/godot_typed_bindings.cpp"
);
const nativeBindings = fs.readFileSync(nativeBindingsPath, "utf8");
if (!nativeBindings.includes("target->apply_central_impulse")) {
  throw new Error("Expected native typed bindings to call Godot C++ wrappers directly.");
}
if (nativeBindings.includes("callv")) {
  throw new Error("Expected native typed bindings not to contain callv.");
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
fs.rmSync(nonRepoOutput, { recursive: true, force: true });
fs.mkdirSync(nonRepoOutput, { recursive: true });
fs.writeFileSync(path.join(nonRepoOutput, "package.json"), JSON.stringify({ name: "not-jsbradge" }, null, 2));
execFileSync(process.execPath, [
  path.join(repoRoot, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"),
  path.join(repoRoot, "api-fixtures/godot-typed-binding.sample.json"),
  nonRepoOutput,
  path.join(repoRoot, "tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json"),
], { stdio: "inherit" });
if (!fs.existsSync(path.join(nonRepoOutput, "godot.typed.ids.ts"))) {
  throw new Error("Non-repo package output should remain flat.");
}
if (fs.existsSync(path.join(nonRepoOutput, "js-core", "generated", "godot.typed.ids.ts"))) {
  throw new Error("Non-repo package output must not be treated as JsBradge repo root.");
}

console.log("Godot typed binding source regression passed.");
