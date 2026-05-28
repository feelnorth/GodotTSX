#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function walk(dir) {
  const absolute = path.join(root, dir);
  const result = [];
  for (const entry of fs.readdirSync(absolute, { withFileTypes: true })) {
    const relative = path.join(dir, entry.name).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      result.push(...walk(relative));
    } else {
      result.push(relative);
    }
  }
  return result;
}

function stripGdscriptComments(source) {
  return source
    .split(/\r?\n/u)
    .map((line) => {
      let inString = false;
      let quote = "";
      for (let index = 0; index < line.length; index += 1) {
        const char = line[index];
        const previous = line[index - 1];
        if (inString) {
          if (char === quote && previous !== "\\") {
            inString = false;
            quote = "";
          }
          continue;
        }
        if (char === "\"" || char === "'") {
          inString = true;
          quote = char;
          continue;
        }
        if (char === "#") {
          return line.slice(0, index);
        }
      }
      return line;
    })
    .join("\n");
}

function stripJsComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, "")
    .replace(/(^|[^:])\/\/.*$/gmu, "$1");
}

const matrix = read("docs/project/godot-editor-ts-host-api-matrix.md");
for (const token of [
  "papi.node.get",
  "papi.node.get_child",
  "papi.node.get_parent",
  "papi.object.get",
  "papi.object.set",
  "papi.object.call",
  "papi.object.is_valid",
  "papi.object.release",
  "papi.signal.connect",
  "papi.signal.disconnect",
  "papi.resource.load",
  "papi.scene.instantiate",
  "papi.scene.change_to_file",
  "papi.scene.reload_current",
  "papi.singleton.get",
  "Vector2/3/4",
  "Color",
  "Quaternion",
  "Basis",
  "Transform",
  "Array",
  "Dictionary",
  "ObjectRef",
  "ok=false",
  "errorCode",
  "details",
]) {
  assert.ok(matrix.includes(token), `API matrix must document ${token}.`);
}

for (const file of walk("js-core")) {
  const source = read(file);
  assert.doesNotMatch(
    source,
    /puerts-basketball|JSGameManager|JSBallBehaviour|Basketball/iu,
    `${file} must not depend on Basketball sample code.`,
  );
}

const bridgeRuntime = stripGdscriptComments(read("godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd"));
assert.doesNotMatch(
  bridgeRuntime,
  /\b(?:shoot_ball|record_score|record_prescore)\b/u,
  "BridgeRuntime.gd must not contain Basketball gameplay method shortcuts.",
);

const basketballShortcutMethodPattern = /["']?method["']?\s*:\s*["'](?:shoot_ball|record_score|record_prescore)["']/u;
for (const shortcutCall of [
  'method: "shoot_ball"',
  '"method": "record_score"',
  "'method': 'record_prescore'",
]) {
  assert.match(shortcutCall, basketballShortcutMethodPattern, `Shortcut scanner must catch ${shortcutCall}.`);
}

const packageTool = stripJsComments(read("tools/package-wechat-minigame/package-wechat-minigame.cjs"));
assert.doesNotMatch(
  packageTool,
  basketballShortcutMethodPattern,
  "WeChat package runtime must not directly call Basketball gameplay shortcuts.",
);

console.log("Editor TS Host commercial boundary regression passed.");
