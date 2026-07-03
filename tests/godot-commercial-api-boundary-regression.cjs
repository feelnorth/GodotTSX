#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function exists(relativePath) {
  return fs.existsSync(path.join(root, relativePath));
}

function walk(relativeDir) {
  const absolute = path.join(root, relativeDir);
  const files = [];
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    const relative = path.join(relativeDir, entry.name).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      files.push(...walk(relative));
    } else {
      files.push(relative);
    }
  }
  return files;
}

const matrix = read("docs/project/godot-editor-ts-host-api-matrix.md");
for (const token of [
  "ObjectRef.get/set/call/release/isValid",
  "NodeRef.getChild/getParent/getTree/addChild/removeChild/queueFree",
  "ResourceRef",
  "PackedSceneRef.instantiate",
  "SceneTreeRef.root/currentScene/changeToFile/reloadCurrent",
  "SignalRef.connect/disconnect",
  "ProjectSettings",
  "GodotApiError",
  "callBatch",
  "test:ui-scene-resource-local",
]) {
  assert.ok(matrix.includes(token), `Commercial API matrix must document ${token}.`);
}

const legacyPublicApiFiles = [
  "js-core/godot-api.ts",
  "js-core/godot-papi-runtime.ts",
  "dist/js-core/godot-api.js",
  "dist/js-core/godot-api.d.ts",
  "dist/js-core/godot-papi-runtime.js",
  "dist/js-core/godot-papi-runtime.d.ts",
];
for (const file of legacyPublicApiFiles) {
  assert.equal(exists(file), false, `${file} must not be restored as a commercial public API surface.`);
}

const typedApiSource = read("js-core/godot-typed-api.ts");
for (const token of [
  "class TypedGodotObject",
  "class GodotTypedApi",
  "interface NativeTypedBindingBridge",
  "createGlobalTypedBindingBridge",
  "createGodotBridgeTypedBindingBridge",
  "constructObject(classId",
  "freeObject(objectHandle",
  "queueFreeObject(objectHandle",
]) {
  assert.ok(typedApiSource.includes(token), `js-core/godot-typed-api.ts must expose ${token}.`);
}

const generatedTypedApiSource = read("js-core/generated/godot.typed.generated.ts");
for (const token of [
  "export class Object extends TypedGodotObject",
  "export class Node extends",
  "export class Resource extends",
  "export class PackedScene extends",
  "export class SceneTree extends",
  "GODOT_TYPED_METHOD_IDS",
  "GODOT_TYPED_PROPERTY_IDS",
]) {
  assert.ok(generatedTypedApiSource.includes(token), `generated typed API must expose ${token}.`);
}

const indexSource = read("js-core/index.ts");
assert.match(indexSource, /godot-typed-api\.js/);
assert.match(indexSource, /generated\/godot\.typed\.generated\.js/);
assert.doesNotMatch(indexSource, /godot-api\.js/);
assert.doesNotMatch(indexSource, /godot-papi-runtime\.js/);

for (const file of walk("js-core")) {
  const source = read(file);
  assert.doesNotMatch(
    source,
    /puerts-basketball|JSGameManager|JSBallBehaviour|shoot_ball|record_score|record_prescore/i,
    `${file} must not contain Basketball gameplay special cases.`,
  );
}

const packageTool = read("tools/package-wechat-minigame/package-wechat-minigame.cjs");
assert.doesNotMatch(
  packageTool,
  /method["']?\s*:\s*["'](?:shoot_ball|record_score|record_prescore)["']/,
  "WeChat runtime must not call Basketball gameplay shortcuts.",
);

console.log("Godot commercial API boundary regression passed.");
