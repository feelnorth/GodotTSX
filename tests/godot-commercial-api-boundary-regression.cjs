#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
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

const godotApiSource = read("js-core/godot-api.ts");
for (const token of [
  "class ObjectRef",
  "class NodeRef",
  "class ResourceRef",
  "class PackedSceneRef",
  "class SceneTreeRef",
  "class SignalRef",
]) {
  assert.ok(godotApiSource.includes(token), `js-core/godot-api.ts must expose ${token}.`);
}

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
