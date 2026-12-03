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
const objectModel = readJson("mini-game-host/shared-sdk/generated/godot-typed-object-model.manifest.json");
const generatedTyped = readRepositoryGeneratedTypedBindings(root);
const generatedPtrcall = read("native/jsbradge_runtime/generated/godot_ptrcall_bindings.cpp");
const generatedTs = read("js-core/generated/godot.typed.generated.ts");
const generatedDts = read("js-core/generated/godot.typed.generated.d.ts");

const required = [
  {
    className: "Timer",
    propertyName: "time_left",
    getter: "get_time_left",
    propertyId: 300372,
    effectiveKind: "float",
    manifestType: "number",
    manifestTag: "float",
    tsPropertyName: "timeLeft",
    getterMethodName: "getTimeLeft",
    setterMethodName: "setTimeLeft",
  },
  {
    className: "SceneTree",
    propertyName: "root",
    getter: "get_root",
    propertyId: 303417,
    effectiveKind: "Window",
    manifestType: "Window",
    manifestTag: "class:Window",
    tsPropertyName: "root",
    getterMethodName: "getRoot",
    setterMethodName: "setRoot",
  },
  {
    className: "Node",
    propertyName: "multiplayer",
    getter: "get_multiplayer",
    propertyId: 303608,
    effectiveKind: "MultiplayerAPI",
    manifestType: "MultiplayerAPI",
    manifestTag: "class:MultiplayerAPI",
    tsPropertyName: "multiplayer",
    getterMethodName: "getMultiplayer",
    setterMethodName: "setMultiplayer",
  },
  {
    className: "World3D",
    propertyName: "space",
    getter: "get_space",
    propertyId: 300393,
    effectiveKind: "RID",
    manifestType: "RidVariant",
    manifestTag: "rid",
    tsPropertyName: "space",
    getterMethodName: "getSpace",
    setterMethodName: "setSpace",
  },
];

function generatedFunctionBlock(functionName, { required: requiredFunction = true } = {}) {
  const marker = `JsBradgeTypedCallResult ${functionName}(`;
  const start = generatedTyped.indexOf(marker);
  if (start === -1) {
    assert.equal(requiredFunction, false, `missing generated function ${functionName}`);
    return "";
  }
  const next = generatedTyped.indexOf("\nJsBradgeTypedCallResult ", start + marker.length);
  return generatedTyped.slice(start, next === -1 ? generatedTyped.length : next);
}

function classBlock(source, className, declarationPrefix) {
  const marker = `${declarationPrefix} ${className} `;
  const start = source.indexOf(marker);
  assert.notEqual(start, -1, `missing TS class block ${className}`);
  const next = source.indexOf(`\n${declarationPrefix} `, start + marker.length);
  return source.slice(start, next === -1 ? source.length : next);
}

for (const item of required) {
  const member = `${item.className}.${item.propertyName}`;
  assert.ok(
    report.nativeDirectPropertyMembers.some(
      (entry) => entry.member === member && entry.reason === "native-direct-readonly-property-accessor-proof",
    ),
    `${member} must be proven by readonly property accessor proof.`,
  );
  assert.ok(
    !report.genericVariantMembers.some((entry) => entry.member === member),
    `${member} must not remain on generic Variant property path.`,
  );

  const manifestProperty = typedAbi.classes?.[item.className]?.properties?.[item.propertyName];
  assert.equal(manifestProperty?.path, "typed-fast-path", `${member} must be typed-fast-path in typed ABI manifest.`);
  assert.equal(manifestProperty?.type, item.manifestType, `${member} must use effective accessor ABI type.`);
  assert.equal(manifestProperty?.tag, item.manifestTag, `${member} must use effective accessor ABI tag.`);
  assert.equal(manifestProperty?.readonly, true, `${member} must be marked readonly in typed ABI manifest.`);
  assert.equal(manifestProperty?.writable, false, `${member} must be marked not writable in typed ABI manifest.`);

  const modelProperty = objectModel.classes?.[item.className]?.properties?.[item.propertyName];
  assert.equal(modelProperty?.readonly, true, `${member} must be marked readonly in object model manifest.`);
  assert.equal(modelProperty?.writable, false, `${member} must be marked not writable in object model manifest.`);

  const getterBlock = generatedFunctionBlock(`jsb_typed_get_${item.className}_${item.propertyName}`);
  const setterBlock = generatedFunctionBlock(`jsb_typed_set_${item.className}_${item.propertyName}`, { required: false });
  assert.match(getterBlock, new RegExp(`target->${item.getter}\\(\\)`), `${member} getter must call real accessor.`);
  assert.equal(setterBlock, "", `${member} must not generate a fake setter thunk.`);
  assert.doesNotMatch(
    generatedTyped,
    new RegExp(`register_typed_property_setter\\(JSB_CLASS_${item.className}, ${item.propertyId}, jsb_typed_set_${item.className}_${item.propertyName}\\)`),
    `${member} must not register a setter thunk.`,
  );

  const tsBlock = classBlock(generatedTs, item.className, "export class");
  assert.match(tsBlock, new RegExp(`get ${item.tsPropertyName}\\(\\)`), `${member} TS facade must expose a getter.`);
  assert.doesNotMatch(tsBlock, new RegExp(`set ${item.tsPropertyName}\\(`), `${member} TS facade must not expose a setter.`);
  assert.match(tsBlock, new RegExp(`${item.getterMethodName}\\(\\)`), `${member} TS facade must expose getter helper.`);
  assert.doesNotMatch(tsBlock, new RegExp(`${item.setterMethodName}\\(`), `${member} TS facade must not expose setter helper.`);

  const dtsBlock = classBlock(generatedDts, item.className, "export declare class");
  assert.match(dtsBlock, new RegExp(`readonly ${item.tsPropertyName}:`), `${member} d.ts must declare readonly property.`);
  assert.match(dtsBlock, new RegExp(`${item.getterMethodName}\\(\\):`), `${member} d.ts must declare getter helper.`);
  assert.doesNotMatch(dtsBlock, new RegExp(`${item.setterMethodName}\\(`), `${member} d.ts must not declare setter helper.`);

  assert.match(
    generatedPtrcall,
    new RegExp(`${JSON.stringify(item.className)}[\\s\\S]*${JSON.stringify(item.propertyName)}[\\s\\S]*"property"[\\s\\S]*${JSON.stringify(item.effectiveKind)}[\\s\\S]*${JSON.stringify(`property:${item.effectiveKind}`)}`),
    `${member} ptrcall metadata must use effective readonly getter ABI kind ${item.effectiveKind}.`,
  );
}

console.log("Godot readonly property accessor regression passed.");
