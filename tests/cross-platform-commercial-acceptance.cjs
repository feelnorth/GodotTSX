#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const runtimeBackend = require("../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..");
const iosAcceptanceRequired =
  process.env.JSBRADGE_IOS_ACCEPTANCE_REQUIRED === "1" ||
  process.env.JSBRADGE_FINAL_COMMERCIAL_ACCEPTANCE === "1";

for (const script of [
  "test:mini-game-platform-contract",
  "test:js-runtime-backend-contract",
  "test:node-dev-backend-contract",
  "test:minigame-host-backend-contract",
  "test:native-runtime-scaffold",
  "test:js-script-component",
  "test:native-quickjs-runtime",
  "test:native-script-language-scaffold",
  "test:jsbradge-script-metadata",
  "test:godot-native-ts-script-slot",
  "test:collect-godot-script-slot-resources",
  "test:godot-embedded-js-runtime",
  "test:windows-embedded-runtime",
  "test:godot-windows-embedded-export",
  "test:native-mobile-export-config",
  "test:godot-android-embedded-export",
  "test:commercial-ts-script-scaffold",
  "test:commercial-ts-bundle-manifest",
  "test:godot-commercial-ts-authoring",
  "test:adapter-puerts-parity-audit",
  "test:wechat-minigame-package",
  "test:wechat-commercial-release",
  "test:wechat-commercial-final-acceptance",
  "test:godot-douyin-sdk",
  "test:douyin-host",
  "test:douyin-minigame-package",
  "test:douyin-commercial-release",
  "test:douyin-commercial-final-acceptance",
  "test:douyin-devtools-resolver",
  "test:douyin-renderer-runtime-evidence",
  "test:commercial-startup-diagnostics",
  "test:commercial-acceptance-boundary",
  "test:mini-game-platform-commercial-matrix",
]) {
  run("npm", ["run", script]);
}

let iosIncluded = false;
if (process.platform === "darwin" || iosAcceptanceRequired) {
  run("npm", ["run", "test:godot-ios-embedded-export"]);
  iosIncluded = true;
} else {
  console.log("iOS embedded export acceptance is not closed in this run because the current runner is not macOS.");
}

const wechatManifest = readJson(path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "jsbradge.package.json"));
const douyinManifest = readJson(path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json"));
const wechatReleaseSummary = readJson(path.join(root, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.json"));
const douyinReleaseSummary = readJson(path.join(root, ".generated-checks", "douyin-commercial-release", "douyin-commercial-release.json"));
const windowsManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "windows" });
const androidManifest = runtimeBackend.createNativeRuntimeBackendManifest({ platform: "android" });

assert.equal(wechatManifest.runtimeBackend.kind, "minigame-host");
assert.equal(wechatManifest.runtimeBackend.engine, "wechat-jsvm");
assert.equal(douyinManifest.runtimeBackend.kind, "minigame-host");
assert.equal(douyinManifest.runtimeBackend.engine, "douyin-jsvm");
assert.equal(windowsManifest.kind, "native-embedded");
assert.equal(windowsManifest.engine, "quickjs-ng");
assert.equal(androidManifest.kind, "native-embedded");
assert.equal(androidManifest.engine, "quickjs-ng");
assert.equal(wechatManifest.scriptBusinessOwner, "typescript");
assert.equal(douyinManifest.scriptBusinessOwner, "typescript");
assert.deepEqual(wechatManifest.tsBundle, douyinManifest.tsBundle);
assertStrictCommercialReleaseSummary(wechatReleaseSummary, "wechat");
assertStrictCommercialReleaseSummary(douyinReleaseSummary, "douyin");
assert.deepEqual(
  normalizeCommercialReleaseSummary(wechatReleaseSummary),
  normalizeCommercialReleaseSummary(douyinReleaseSummary),
  "WeChat and Douyin release summaries must stay identical after platform normalization.",
);

const matrix = fs.readFileSync(path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md"), "utf8");
assert.doesNotMatch(matrix, /\|\s*待实现\s*\|/);
assert.match(matrix, /当前结论：微信、抖音、Windows、Android 已在当前可用环境内完成验收/);
assert.match(matrix, /iOS\/macOS 待目标设备或 macOS runner 验收/);
assert.match(matrix, /当前范围最终商业闭合：已闭合/);
assert.match(matrix, /微信 \| Renderer \| renderer-closed/);
assert.match(matrix, /抖音 \| Renderer \| renderer-closed/);
assert.match(matrix, /platform-sdk-closed/);
assert.match(matrix, /authoring-closed/);
assert.match(matrix, /renderer-blocked/);
assert.match(matrix, /renderer-investigating/);
assert.match(matrix, /renderer-closed/);
assert.match(matrix, /Godot 编辑器 \| 内嵌 JS 引擎/);
assert.match(matrix, /Windows \| 内嵌 JS 引擎导出/);
assert.match(matrix, /Android \| 内嵌 JS 引擎导出/);
assert.match(matrix, /iOS\/macOS \| 内嵌 JS 引擎导出/);
assert.match(matrix, /macOS runner 验收/);
assert.match(matrix, /商业启动诊断已通过自动门禁/);
assert.match(matrix, /test:embedded-js-runtime-commercial-acceptance/);
assert.match(matrix, /test:windows-embedded-runtime/);
assert.match(matrix, /test:douyin-renderer-runtime-evidence-final/);
assert.match(matrix, /目标设备或 macOS runner 验收/);

for (const relativeRoot of ["wechat-host", "douyin-host"]) {
  for (const file of walkJsFiles(path.join(root, relativeRoot))) {
    const source = fs.readFileSync(file, "utf8");
    for (const token of ["drawBasketball", "marker fallback", "direct visual overlay"]) {
      assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
    }
  }
}

if (iosIncluded) {
  console.log("Cross-platform commercial acceptance passed, including iOS macOS runner evidence.");
} else {
  console.log(
    "Cross-platform commercial acceptance passed for WeChat, Douyin SDK/API, editor, Windows, and Android. " +
      "iOS still requires target-platform evidence before final dual-runtime closure.",
  );
}

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) {
    throw result.error;
  }
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function assertStrictCommercialReleaseSummary(summary, targetPlatform) {
  assert.equal(summary.targetPlatform, targetPlatform);
  assert.equal(summary.finalCommercialClosed, FINAL_COMMERCIAL_BLOCKERS.length === 0);
  assert.deepEqual(summary.closedStages, ["A", "B"]);
  assert.deepEqual(summary.blockers, FINAL_COMMERCIAL_BLOCKERS);
  assert.deepEqual(summary.renderer, {
    godotWebglDirect: true,
    fallbackRejected: true,
  });
  assert.deepEqual(summary.input, {
    source: "godot-input-facade",
  });
  assert.deepEqual(summary.business, {
    owner: "typescript",
    sameBundle: true,
  });
  assert.deepEqual(summary.platform, {
    noBusinessLogic: true,
    noBusinessRedraw: true,
  });
  assert.deepEqual(summary.sdk, {
    matrixCommercialClosed: FINAL_COMMERCIAL_BLOCKERS.length === 0,
  });
}

function normalizeCommercialReleaseSummary(summary) {
  return {
    ...summary,
    targetPlatform: "<platform>",
  };
}

function walkJsFiles(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      result.push(full);
    }
  }
  return result;
}
