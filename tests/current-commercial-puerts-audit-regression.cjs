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
const minigameTypedAbiRuntimeGate = finalAcceptanceReport.computedFinalClosureReadiness
  && finalAcceptanceReport.computedFinalClosureReadiness.gates
  && finalAcceptanceReport.computedFinalClosureReadiness.gates.minigameTypedAbiPerformanceReport;

assert.equal(
  minigameTypedAbiRuntimeGate && minigameTypedAbiRuntimeGate.closed,
  true,
  "generated final acceptance report should show minigame typed ABI runtime evidence closed before this audit can claim it.",
);

for (const required of [
  "# 当前商业化 Puerts 对比审计报告",
  "审计结论",
  "除 iOS/macOS",
  "Android V8 目标运行证据尚未闭合",
  "微信、抖音、Godot 编辑器、Windows、Android 已列入当前商业基线可复核范围",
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
  "native-typed-binding 性能报告：`.generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json`",
  "web-wasm-typed-abi 性能报告：`.generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json`",
  "`minigame-typed-abi-performance-report`",
  "runtime-observed `typed-abi-smoke-passed`",
  "微信/抖音 runtime-observed typed ABI 样本均已闭合",
  "`typedAvgDispatchMs`",
  "`peakMemory`",
  "`dispatcherBackend=native-typed-binding`",
  "`dispatcherBackend=web-wasm-typed-abi`",
  "`elapsedMs`",
  "不替代真机 FPS",
  "Godot MethodBind/ptrcall",
  "web-wasm-typed-abi",
  "gd-reference",
  "Puerts 微信参考包：82 个文件，25,244,275 bytes",
  "JsBradge 微信包：90 个文件，11,008,811 bytes",
  "JsBradge 抖音包：82 个文件，22,444,271 bytes",
  "Puerts `unity-sdk`：49 个文件，427,458 bytes",
  "JsBradge `wechat-host/godot-sdk`：44 个文件，171,355 bytes",
  "mini-game-host/shared-sdk`：11 个文件，33,854 bytes",
  "Puerts WX 方法面：303",
  "JsBradge WX 方法面：303",
  "Windows V8 目标证据已闭合",
  "Android V8 当前缺少标准 `android.json`",
  "typed binding smoke",
]) {
  assert.match(report, new RegExp(escapeRegExp(required)), `report missing required evidence: ${required}`);
}

assert.doesNotMatch(report, /已经完整最终商业级全平台闭合/);
assert.doesNotMatch(report, /runtime_soak_validation_passed samples=20 dispatch=2000 avgDispatchMs=0\.592 peakMemory=146962 dispatcherBackend=native-cpp/);
assert.doesNotMatch(report, /native-cpp dispatcher|`native-cpp` dispatcher|dispatcherBackend=native-cpp/);
assert.doesNotMatch(report, /微信\/抖音 Web dispatcher 迁移属于阶段 B/);
assert.doesNotMatch(report, /小游戏侧重绘篮球|visual demo|默认 visual/);
assert.doesNotMatch(report, /web-wasm-papi-runtime-evidence|papi-smoke-passed|PAPI dispatch smoke|papi\.node\.get|dispatcherBackend=web-wasm-cpp/);
assert.doesNotMatch(report, /微信开发者工具人工验收待确认|人工验收待确认|尚待用户复核|不可声明：微信当前已人工最终商业闭合/);
assert.doesNotMatch(report, /Android APK hash 已过期|Android APK 证据已过期|hash stale|apkRuntimeEntry\.apkSha256 不匹配/);
assert.doesNotMatch(report, /Android V8 目标证据仍未闭合|尚无 Android V8 目标运行证据包|x86_64 模拟器 native bridge 不能作为商业 V8 目标证据/);

assert.equal(v8EvidenceReport.finalV8TargetEvidenceClosed, false);
assert.match(report, /Windows V8 目标证据已闭合/);
assert.match(report, /Android V8 当前缺少标准 `android\.json`|Android V8 目标证据未闭合/);
assert.doesNotMatch(report, /Windows\/Android V8 目标证据已闭合/);

console.log("Current commercial Puerts audit regression passed.");

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
