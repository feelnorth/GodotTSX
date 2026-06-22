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
  "commercial gate must include the final evidence runbook regression.",
);

assert.ok(fs.existsSync(runbookPath), "final evidence runbook must exist.");
const runbook = fs.readFileSync(runbookPath, "utf8");
assert.doesNotMatch(runbook, createVisibleMojibakePattern(), "runbook must keep readable Chinese text.");
assert.match(runbook, /^\uFEFF?# /, "runbook must have a top-level title.");
assert.match(runbook, /finalFullPlatformCommercialClosed=true/);
assert.match(runbook, /finalBlockers=\[\]/);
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
  "xcodebuild",
  "unzip",
  "strings",
  "plutil",
]) {
  assert.match(runbook, new RegExp(escapeRegExp(token)), `runbook must include ${token}`);
}

assert.match(
  runbook,
  /macOS [\s\S]*JSBRADGE_MACOS_JSC_TARGET_RUNNER/,
  "macOS JSC artifact must be bound to its matching target runner.",
);
assert.match(
  runbook,
  /macOS [\s\S]*JSBRADGE_MACOS_TARGET_RUNNER/,
  "macOS native artifact must be bound to its matching target runner.",
);
assert.match(
  runbook,
  /macos-inspect/,
  "runbook must document the macos-inspect mismatch risk.",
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
assert.match(runbook, /ro\.product\.cpu\.abi=x86_64/);
assert.match(runbook, /targetArchitecture=x86_64/);
assert.match(runbook, /lib\/x86_64\/libjsbradge_runtime\.so/);
assert.match(runbook, /typed binding smoke/);
assert.match(runbook, /typedBindingSmoke\.dispatcherContract=native-typed-binding/);
assert.match(runbook, /typedBindingSmoke\.objectStore=ok/);
assert.match(runbook, /typedBindingSmoke\.result=ok/);
assert.doesNotMatch(runbook, /abiList contains arm64-v8a|nativeBridge=libnb\.so|PAPI dispatch smoke|papiDispatchSmoke|papi\.node\.get/);
assert.doesNotMatch(runbook, /targetArchitecture=arm64-v8a|lib\/arm64-v8a\/libjsbradge_runtime\.so/);
assert.match(runbook, /basketball-shoot/);
assert.match(runbook, /BasketballController\.onPointerPressed/);
assert.match(runbook, /targetArchitecture=x64/);
assert.match(runbook, /targetArchitecture=arm64/);
assert.match(runbook, /targetArchitecture=universal/);
assert.doesNotMatch(runbook, /MVP|demo 性质/i);

console.log("最终商业证据执行手册回归门禁通过。");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
