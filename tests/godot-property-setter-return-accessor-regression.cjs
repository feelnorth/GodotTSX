#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const readJson = (relativePath) => JSON.parse(read(relativePath));

const report = readJson(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
const typedAbi = readJson("mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json");
const generatedTyped = readRepositoryGeneratedTypedBindings(root);
const generatedPtrcall = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");

const required = [
  {
    className: "CompressedTextureLayered",
    propertyName: "load_path",
    getter: "get_load_path",
    setter: "load",
    effectiveKind: "String",
    tag: "string",
  },
  {
    className: "CompressedTexture3D",
    propertyName: "load_path",
    getter: "get_load_path",
    setter: "load",
    effectiveKind: "String",
    tag: "string",
  },
  {
    className: "CompressedTexture2D",
    propertyName: "load_path",
    getter: "get_load_path",
    setter: "load",
    effectiveKind: "String",
    tag: "string",
  },
  {
    className: "XRInterface",
    propertyName: "xr_play_area_mode",
    getter: "get_play_area_mode",
    setter: "set_play_area_mode",
    effectiveKind: "enum::XRInterface.PlayAreaMode",
    tag: "int",
  },
  {
    className: "XRInterface",
    propertyName: "environment_blend_mode",
    getter: "get_environment_blend_mode",
    setter: "set_environment_blend_mode",
    effectiveKind: "enum::XRInterface.EnvironmentBlendMode",
    tag: "int",
  },
];

function generatedFunctionBlock(functionName) {
  const marker = `JsBradgeTypedCallResult ${functionName}(`;
  const start = generatedTyped.indexOf(marker);
  assert.notEqual(start, -1, `missing generated function ${functionName}`);
  const next = generatedTyped.indexOf("\nJsBradgeTypedCallResult ", start + marker.length);
  return generatedTyped.slice(start, next === -1 ? generatedTyped.length : next);
}

for (const item of required) {
  const member = `${item.className}.${item.propertyName}`;
  const propertyLiteral = JSON.stringify(item.propertyName);
  assert.ok(
    report.nativeDirectPropertyMembers.some(
      (entry) =>
        entry.member === member &&
        entry.reason === "native-direct-setter-return-ignored-property-accessor-proof",
    ),
    `${member} must be proven by setter-return ignored property accessor proof.`,
  );
  assert.ok(
    !report.genericVariantMembers.some((entry) => entry.member === member),
    `${member} must not remain on generic Variant property path.`,
  );

  const manifestProperty = typedAbi.classes?.[item.className]?.properties?.[item.propertyName];
  assert.equal(manifestProperty?.path, "typed-fast-path", `${member} must be typed-fast-path in typed ABI manifest.`);
  assert.equal(manifestProperty?.tag, item.tag, `${member} must keep the expected mini-game typed ABI tag.`);

  const getterBlock = generatedFunctionBlock(`jsb_typed_get_${item.className}_${item.propertyName}`);
  const setterBlock = generatedFunctionBlock(`jsb_typed_set_${item.className}_${item.propertyName}`);
  assert.match(getterBlock, new RegExp(`target->${item.getter}\\(\\)`), `${member} getter must call real accessor.`);
  assert.match(setterBlock, new RegExp(`target->${item.setter}\\([^)]*\\)`), `${member} setter must call real accessor.`);
  assert.doesNotMatch(getterBlock, new RegExp(`target->get\\(StringName\\(${propertyLiteral}\\)\\)`));
  assert.doesNotMatch(setterBlock, new RegExp(`target->set\\(StringName\\(${propertyLiteral}\\),`));

  assert.match(
    generatedPtrcall,
    new RegExp(
      `${JSON.stringify(item.className)}[\\s\\S]*${JSON.stringify(item.propertyName)}[\\s\\S]*"property"[\\s\\S]*${JSON.stringify(item.effectiveKind)}[\\s\\S]*${JSON.stringify(`property:${item.effectiveKind}`)}`,
    ),
    `${member} ptrcall metadata must use effective accessor ABI kind ${item.effectiveKind}.`,
  );
}

console.log("Godot property setter-return accessor regression passed.");
