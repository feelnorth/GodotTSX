#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const normalizer = read("tools/godot-full-api-registry/normalize-extension-api.cjs");
const analyzer = read("tools/godot-typed-fast-path/analyze-typed-fast-path.cjs");
const generator = read("tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs");
const registryHeader = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const generatedPtrcall = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const audit = read("docs/project/full-commercial-framework-final-audit.md");
const report = JSON.parse(read(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json"));

for (const member of [
  "TextureProgressBar.stretch_margin_left",
  "NinePatchRect.patch_margin_left",
  "Camera2D.limit_left",
]) {
  assert.ok(
    report.nativeDirectPropertyMembers.some((item) => item.member === member && item.reason === "native-direct-indexed-property-accessor-proof"),
    `${member} must be proven as a generated indexed native direct property.`,
  );
  assert.ok(
    !report.genericVariantMembers.some((item) => item.member === member),
    `${member} must not remain on the generic variant property path.`,
  );
  assert.match(generatedPtrcall, new RegExp(`"${member.split(".")[0]}"[\\s\\S]*"${member.split(".")[1]}"[\\s\\S]*"property"`));
}

assert.match(normalizer, /index:/, "Full API normalizer must preserve property.index from extension_api.json.");
assert.match(analyzer, /hasNativeDirectIndexedPropertyAccessorProof/);
assert.match(generator, /propertyIndex/);
assert.match(generatedPtrcall, /has_property_index/);
assert.match(generatedPtrcall, /property_index/);
assert.match(registryHeader, /has_property_index/);
assert.match(registryHeader, /property_index/);
assert.match(registryCpp, /indexed_property/);
assert.match(audit, /indexedPropertyPtrcallEvidence=true/);
assert.match(audit, /indexedPropertyPtrcallMembers=TextureProgressBar\.stretch_margin_left, NinePatchRect\.patch_margin_left, Camera2D\.limit_left/);

console.log("Godot MethodBind ptrcall indexed property regression passed.");
