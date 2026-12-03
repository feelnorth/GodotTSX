#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const bridgeScriptNames = fs
  .readdirSync(path.join(root, "godot-js-bridge-demo", "scripts", "bridge"))
  .sort();
assert.deepEqual(
  bridgeScriptNames,
  ["native_target_smoke.gd", "native_target_smoke.gd.uid"],
  "商业 Godot 工程的 bridge 脚本目录只能保留正式 native target smoke。",
);

const exportPresets = read("godot-js-bridge-demo/export_presets.cfg");
const presetBlocks = exportPresets.split(/\r?\n(?=\[preset\.\d+\])/).filter(block => /^\[preset\.\d+\]/.test(block));
const windowsPreset = presetBlocks.find(block => /name="Windows Embedded JS"/.test(block));
assert.ok(windowsPreset, "当前阶段必须保留 Windows Embedded JS 正式导出预设。");
const windowsExcludeFilter = windowsPreset.match(/exclude_filter="([^"]*)"/)?.[1] || "";
for (const requiredPattern of [
  "tests/**",
  "tools/**",
  "export_templates/**",
  "scenes/native_script_slot/**",
  "scripts/bridge/native_target_smoke.*",
  "scripts/ts/*Demo.ts",
  "extension_api.json",
]) {
  assert.ok(
    windowsExcludeFilter.split(",").includes(requiredPattern),
    `Windows Embedded JS 正式导出预设必须排除开发/验收资源：${requiredPattern}`,
  );
}

const packageJson = JSON.parse(read("package.json"));
assert.equal(
  packageJson.scripts["test:release-resource-purity"],
  "node tests/release-resource-purity-regression.cjs",
  "package.json 必须公开商业发布资源纯净性门禁。",
);
assert.match(
  packageJson.scripts["test:windows-v8-development-stage"],
  /test:release-resource-purity/,
  "Windows V8 开发阶段门禁必须包含发布资源纯净性检查。",
);

console.log("商业发布资源纯净性门禁通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
