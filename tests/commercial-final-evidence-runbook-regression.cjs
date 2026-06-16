#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const runbookPath = path.join(root, "docs", "project", "commercial-final-evidence-runbook.md");

assert.equal(
  packageJson.scripts["test:commercial-final-evidence-runbook"],
  "node tests/commercial-final-evidence-runbook-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:commercial-final-evidence-runbook/,
  "商业总门禁必须覆盖最终外部证据 runbook。",
);

assert.ok(fs.existsSync(runbookPath), "最终外部证据 runbook 必须存在。");
const runbook = fs.readFileSync(runbookPath, "utf8");
assert.doesNotMatch(runbook, createVisibleMojibakePattern(), "最终外部证据 runbook 必须保持可读中文。");
assert.match(runbook, /# 最终商业外部证据执行手册/);
assert.match(runbook, /不得通知最终验收/);
assert.match(runbook, /所有阻断项闭合后/);
assert.match(runbook, /npm run test:commercial-final-current-state/);
assert.match(runbook, /npm run validate:commercial-final-closure/);

for (const id of [
  "current-baseline-manual-recheck",
  "native-runtime-backend-dependencies",
  "native-v8-target-evidence",
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
]) {
  assert.match(runbook, new RegExp(escapeRegExp(id)), `runbook must include ${id}`);
}

for (const token of [
  "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS",
  "JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR",
  "JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR",
  "JSBRADGE_V8_INCLUDE_DIR",
  "JSBRADGE_V8_WINDOWS_LIB_DIR",
  "JSBRADGE_V8_ANDROID_LIB_DIR",
  "JSBRADGE_V8_LIBS",
  "ADB_BIN",
  "JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR",
  "JSBRADGE_IOS_JSC_TARGET_RUNNER",
  "JSBRADGE_IOS_JSC_ARTIFACT",
  "JSBRADGE_MACOS_JSC_ARTIFACT",
  "JSBRADGE_MACOS_JSC_TARGET_RUNNER",
  "godot-js-bridge-demo/build/ios-jsc/JsBradge.ipa",
  "godot-js-bridge-demo/build/macos-jsc/JsBradge.zip",
  "JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR",
  "JSBRADGE_IOS_TARGET_RUNNER",
  "JSBRADGE_MACOS_TARGET_RUNNER",
  "godot-js-bridge-demo/build/ios-embedded-js/JsBradge.ipa",
  "godot-js-bridge-demo/build/macos-embedded-js/JsBradge.zip",
  "macos-inspect",
  "可以从任意工作目录执行",
  "xcodebuild",
  "unzip",
  "strings",
  "plutil",
]) {
  assert.match(runbook, new RegExp(escapeRegExp(token)), `runbook must include ${token}`);
}

assert.match(
  runbook,
  /macOS 产物必须始终显式绑定[\s\S]*JSBRADGE_MACOS_JSC_TARGET_RUNNER/,
  "macOS JSC 产物必须始终绑定匹配的 JSC 目标 runner。",
);
assert.match(
  runbook,
  /macOS 产物必须始终显式绑定[\s\S]*JSBRADGE_MACOS_TARGET_RUNNER/,
  "macOS 默认原生 runtime 产物必须始终绑定匹配的目标 runner。",
);
assert.match(
  runbook,
  /不能依赖默认 `macos-inspect` 路径冒充目标启动证据/,
  "runbook 必须说明 zip 产物与默认 macos-inspect 启动路径不一致的风险。",
);

for (const command of [
  "npm run preflight:commercial-final-evidence-package",
  "npm run generate:native-runtime-backend-dependencies",
  "npm run validate:native-runtime-backend-dependencies-closed",
  "npm run collect:native-v8-windows-target-evidence",
  "npm run collect:native-v8-android-device-evidence",
  "npm run validate:native-v8-target-evidence-closed",
  "npm run test:godot-ios-jsc-export",
  "npm run test:godot-macos-jsc-export",
  "npm run collect:native-jsc-ios-target-evidence",
  "npm run collect:native-jsc-macos-target-evidence",
  "npm run validate:native-jsc-target-evidence-closed",
  "npm run collect:native-target-ios-evidence",
  "npm run collect:native-target-macos-evidence",
  "npm run validate:native-target-platform-evidence-closed",
  "npm run validate:commercial-final-evidence-package",
  "npm run validate:commercial-final-closure",
]) {
  assert.match(runbook, new RegExp(escapeRegExp(command)), `runbook must include ${command}`);
}

for (const option of [
  "--project",
  "--output-dir",
  "--artifact",
  "--launch-command",
  "--device-model",
  "--os-version",
  "--runner",
  "--serial",
]) {
  assert.match(runbook, new RegExp(escapeRegExp(option)), `runbook must include ${option}`);
}

assert.match(runbook, /runtimeBackend=v8/);
assert.match(runbook, /runtimeBackend=javascriptcore/);
assert.match(runbook, /runtimeBackend=quickjs-ng/);
assert.match(runbook, /ro\.product\.cpu\.abilist[\s\S]*arm64-v8a/);
assert.match(runbook, /abiList` 不包含 `arm64-v8a` 的设备或模拟器不能作为 Android V8 商业目标证据/);
assert.doesNotMatch(runbook, /x86_64`? 模拟器[\s\S]{0,40}不能闭合 Android V8 商业目标证据/);
assert.match(runbook, /basketball-shoot/);
assert.match(runbook, /BasketballController\.onPointerPressed/);
assert.match(runbook, /targetArchitecture=x64/);
assert.match(runbook, /targetArchitecture=arm64-v8a/);
assert.match(runbook, /targetArchitecture=arm64/);
assert.match(runbook, /targetArchitecture=universal/);
assert.doesNotMatch(runbook, /MVP|demo 性质|完整最终商业级已完成|可以最终验收完整商业级|跳过真机|伪造证据/i);

console.log("最终商业证据执行手册回归门禁通过。");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
