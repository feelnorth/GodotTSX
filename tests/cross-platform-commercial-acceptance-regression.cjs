#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const acceptanceSource = fs.readFileSync(
  path.join(root, "tests", "cross-platform-commercial-acceptance.cjs"),
  "utf8",
);
const normalizedAcceptanceSource = acceptanceSource
  .replaceAll("\\/", "/")
  .replaceAll("\\|", "|");
const matrix = fs.readFileSync(
  path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md"),
  "utf8",
);

for (const mojibakeToken of ["寰", "楠", "鍐", "缂", "鏈", "褰"]) {
  assert.equal(
    acceptanceSource.includes(mojibakeToken),
    false,
    `cross-platform acceptance assertions must not contain mojibake token: ${mojibakeToken}`,
  );
}

const invokedScripts = Array.from(
  acceptanceSource.matchAll(/"((?:test|package):[^"]+)"/g),
  (match) => match[1],
);
assert.equal(
  invokedScripts.includes("test:embedded-js-runtime-commercial-acceptance"),
  false,
  "cross-platform acceptance should run embedded runtime leaf gates directly to avoid nested aggregate duplication",
);
assert.equal(
  invokedScripts.includes("test:native-ts-script-slot-commercial-acceptance"),
  false,
  "cross-platform acceptance should run the native TS script slot leaf gates directly to avoid repeated package exports",
);
assert.equal(
  invokedScripts.includes("test:commercial-ts-authoring-acceptance"),
  false,
  "cross-platform acceptance should run the commercial TS authoring leaf gates directly to avoid repeated package exports",
);
for (const requiredLeafGate of [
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
  "test:wechat-minigame-package",
  "test:douyin-minigame-package",
  "test:commercial-acceptance-boundary",
]) {
  assert.equal(
    invokedScripts.includes(requiredLeafGate),
    true,
    `cross-platform acceptance should keep leaf gate coverage: ${requiredLeafGate}`,
  );
}

for (const expectedText of [
  "当前结论：微信、抖音、Windows、Android 已在当前可用环境内完成验收",
  "最终商业闭合：未闭合",
  "微信 | Renderer | renderer-closed",
  "抖音 | Renderer | renderer-closed",
  "Godot 编辑器 | 内嵌 JS 引擎",
  "Windows | 内嵌 JS 引擎导出",
  "Android | 内嵌 JS 引擎导出",
  "商业启动诊断已通过自动门禁",
  "目标设备或 macOS runner 验收",
]) {
  assert.match(matrix, new RegExp(escapeRegExp(expectedText)));
  assert.match(normalizedAcceptanceSource, new RegExp(escapeRegExp(expectedText)));
}

for (const expectedText of [
  "iOS/macOS 待目标设备或 macOS runner 验收",
  "iOS/macOS | 内嵌 JS 引擎导出",
]) {
  assert.match(matrix, new RegExp(escapeRegExp(expectedText)));
  assert.match(normalizedAcceptanceSource, new RegExp(escapeRegExp(expectedText)));
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
