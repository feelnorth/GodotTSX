#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, "docs/project/current-commercial-puerts-audit-report.md");
const v8EvidenceReportPath = path.join(root, ".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json");
const finalAcceptanceReportPath = path.join(root, ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json");

assert.ok(fs.existsSync(reportPath), "current commercial Puerts audit report is missing.");
assert.ok(fs.existsSync(v8EvidenceReportPath), "native V8 target evidence report is missing.");
assert.ok(fs.existsSync(finalAcceptanceReportPath), "commercial final acceptance report is missing.");

const report = fs.readFileSync(reportPath, "utf8");
const v8EvidenceReport = JSON.parse(fs.readFileSync(v8EvidenceReportPath, "utf8"));
const finalAcceptanceReport = JSON.parse(fs.readFileSync(finalAcceptanceReportPath, "utf8"));
const webWasmRuntimeGate = finalAcceptanceReport.computedFinalClosureReadiness
  && finalAcceptanceReport.computedFinalClosureReadiness.gates
  && finalAcceptanceReport.computedFinalClosureReadiness.gates.webWasmPapiRuntimeEvidence;

assert.equal(
  webWasmRuntimeGate && webWasmRuntimeGate.closed,
  true,
  "generated final acceptance report should show web-wasm PAPI runtime evidence closed before this audit can claim it.",
);

for (const required of [
  "# 当前商业化 Puerts 对比审计报告",
  "审计结论",
  "除 iOS/macOS",
  "不得声明完整最终商业级全平台闭合",
  "Puerts 对比",
  "性能与体积指标",
  "WX API 覆盖",
  "微信小游戏包",
  "抖音小游戏包",
  "Godot 编辑器",
  "Windows",
  "Android",
  "V8",
  "QuickJS-ng",
  "JavaScriptCore",
  "native-cpp PAPI 性能报告：`.generated-checks/native-papi-performance/native-papi-performance-report.json`",
  "web-wasm-cpp PAPI 性能报告：`.generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json`",
  "`web-wasm-papi-runtime-evidence` 已闭合",
  "runtime-observed `papi-smoke-passed`",
  "微信/抖音 runtime-observed `papi-smoke-passed` 样本均已闭合",
  "`avgDispatchMs`",
  "`peakMemory`",
  "`dispatcherBackend=native-cpp`",
  "`elapsedMs`",
  "不替代真机 FPS",
  "runtime_stability_validation_passed dispatcherBackend=native-cpp",
  "native-cpp dispatcher",
  "web-wasm-cpp",
  "gd-reference",
  "Puerts 微信参考包：82 个文件，25,244,275 bytes",
  "JsBradge 微信包：90 个文件，11,008,811 bytes",
  "JsBradge 抖音包：82 个文件，22,444,271 bytes",
  "Puerts `unity-sdk`：49 个文件，427,458 bytes",
  "JsBradge `wechat-host/godot-sdk`：44 个文件，171,355 bytes",
  "mini-game-host/shared-sdk`：11 个文件，33,854 bytes",
  "Puerts WX 方法面：303",
  "JsBradge WX 方法面：303",
]) {
  assert.match(report, new RegExp(escapeRegExp(required)), `report missing required evidence: ${required}`);
}

assert.doesNotMatch(report, /已经完整最终商业级全平台闭合/);
assert.doesNotMatch(report, /runtime_soak_validation_passed samples=20 dispatch=2000 avgDispatchMs=0\.592 peakMemory=146962 dispatcherBackend=native-cpp/);
assert.doesNotMatch(report, /微信\/抖音 Web dispatcher 迁移属于阶段 B/);
assert.doesNotMatch(report, /小游戏侧重绘篮球|visual demo|默认 visual/);
assert.doesNotMatch(report, /web-wasm-papi-runtime-evidence[^。；\n]*阻断/);
assert.doesNotMatch(report, /Android APK hash 已过期|Android APK 证据已过期|hash stale|apkRuntimeEntry\.apkSha256 不匹配/);

if (v8EvidenceReport.finalV8TargetEvidenceClosed !== true) {
  assert.doesNotMatch(report, /V8 Windows\/Android 目标证据已闭合/);
  assert.doesNotMatch(report, /finalV8TargetEvidenceClosed=true/);
  assert.match(report, /V8 目标证据当前未闭合/);
  const androidReason = v8EvidenceReport.platforms
    && v8EvidenceReport.platforms.android
    && v8EvidenceReport.platforms.android.reason;
  assert.match(report, new RegExp(escapeRegExp(String(androidReason || v8EvidenceReport.error || ""))));
}

console.log("Current commercial Puerts audit regression passed.");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
