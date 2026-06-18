#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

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
if (!nativeBindings.includes("ptrcall")) {
  throw new Error("Expected native typed bindings to contain ptrcall.");
}
if (nativeBindings.includes("callv")) {
  throw new Error("Expected native typed bindings not to contain callv.");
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

console.log("Godot typed binding source regression passed.");
