#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const scannedRoots = [
  "native/jsbradge_runtime",
  "wechat-host",
  "douyin-host",
  "mini-game-host/shared-sdk",
  "tools/package-wechat-minigame",
  "tools/package-douyin-minigame",
];

const forbiddenBusinessTokens = [
  "JsBradgeBasketballRuntimeService",
  "jsbradge_basketball_runtime_service",
  "JSB_TYPED_METHOD_BASKETBALL",
  "spawn_ball",
  "get_shot_velocity",
  "record_prescore",
  "record_score",
  "basketball_manager",
];

const textFileExtensions = new Set([
  ".c",
  ".cc",
  ".cpp",
  ".cxx",
  ".h",
  ".hpp",
  ".js",
  ".cjs",
  ".mjs",
  ".ts",
  ".json",
  ".py",
  ".gd",
  ".gdextension",
  ".cfg",
]);

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".git") {
        continue;
      }
      yield* walk(absolute);
      continue;
    }
    if (entry.isFile()) {
      yield absolute;
    }
  }
}

const violations = [];

for (const scannedRoot of scannedRoots) {
  const absoluteRoot = path.join(root, scannedRoot);
  assert.ok(fs.existsSync(absoluteRoot), `商业边界扫描目录不存在: ${scannedRoot}`);
  for (const file of walk(absoluteRoot)) {
    if (!textFileExtensions.has(path.extname(file))) {
      continue;
    }
    const text = fs.readFileSync(file, "utf8");
    for (const token of forbiddenBusinessTokens) {
      if (text.includes(token)) {
        violations.push({
          file: path.relative(root, file).replace(/\\/g, "/"),
          token,
        });
      }
    }
  }
}

assert.equal(
  violations.length,
  0,
  [
    "通用 runtime、平台 adapter 和打包器不能包含具体篮球业务 token。",
    "篮球样例可以保留在 sample-game/godot-js-bridge-demo 场景资源中，但通用层必须只暴露 Godot typed API、runtime、manifest 和平台能力。",
    JSON.stringify(violations, null, 2),
  ].join("\n"),
);

const scripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts;
assert.match(
  scripts["test:commercial"] || "",
  /test:commercial-runtime-business-boundary/,
  "商业总门禁必须包含 runtime 业务边界检查。",
);

console.log("Commercial runtime business boundary regression passed.");
