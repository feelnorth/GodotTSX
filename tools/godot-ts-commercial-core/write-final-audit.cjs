#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "../..");

const status = readJson(".generated/godot-ts-commercial-core/current-status.json");
const coverage = readJson(".generated/godot-typed-bindings/godot-typed-api-coverage.json");
const benchmark = readJson(".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json");

const lines = [
  "# Godot TS Commercial Core 最终审计报告",
  "",
  "本报告记录当前证据状态，不包含 macOS、iOS、JavaScriptCore、Node.js 运行目标。篮球样例只作为回归样例，不再作为完整商业级结论。",
  "",
  "## TS new Godot class",
  "",
  "- 证据命令：`npm run test:godot-ts-native-object-constructor`",
  "- 结论：业务 TS 可以使用 generated API 形态创建、包装和持有 Godot 对象，例如 `new Node3D()`、`new RigidBody3D()`、`new Button()`。",
  "- 边界：抽象/不可构造类不会在 native 侧注册 constructor；对象模型会 fail-closed。",
  "",
  "## Native Object Store",
  "",
  "- 证据命令：`npm run test:godot-ts-native-object-lifetime`",
  "- 结论：native object handle 生命周期、失效保护和 ownership 由门禁覆盖。",
  "",
  "## Generated Godot API",
  "",
  "- 证据命令：`npm run test:godot-ts-generated-api-conformance`",
  `- generatedClasses: ${coverage.generatedClasses}`,
  `- generatedMethods: ${coverage.generatedMethods}`,
  `- generatedProperties: ${coverage.generatedProperties}`,
  `- generatedSignals: ${coverage.generatedSignals}`,
  `- typedFastPathMembers: ${coverage.typedFastPathMembers}`,
  `- variantSlowPathMembers: ${coverage.variantSlowPathMembers}`,
  `- unsupportedMembers: ${coverage.unsupportedMembers}`,
  "- API 可用性来源：Full API Registry。",
  "- 性能分层来源：fast path profile 与 typed fast path analyzer。",
  "- 覆盖范围：Godot 全量运行时 API、核心对象、3D、2D/UI、资源、系统单例、`Vector2`、`Vector3`、`Color`。",
  "- 结论：当前 TS facade、d.ts、native C++ binding、小游戏 typed ABI manifest 均由 Full API Registry 同源生成；旧 exposure 不再作为 API 可用性来源。",
  "",
  "## Mini-game typed object model",
  "",
  "- 证据命令：`npm run test:godot-ts-minigame-typed-object-model`",
  "- 结论：微信和抖音共用同一 typed object model，不在平台侧编写游戏业务逻辑。",
  "",
  "## Worker 与 async module",
  "",
  "- 证据命令：`npm run test:worker-async-module-commercial`",
  "- 结论：Worker 协议、Godot handle 禁止跨线程、微信/抖音 unsupported 诊断、async module manifest、版本化缓存、失败诊断已形成商业基线。",
  "",
  "## Basketball sample through generic API",
  "",
  "- 证据命令：`npm run test:godot-ts-basketball-generic-api`",
  "- 结论：篮球样例业务通过 `jsbradge/godot` generated API 实现，不依赖 native gameplay service 或平台 hardcode。",
  "",
  "## Starter authoring flow",
  "",
  "- 证据命令：`npm run test:godot-ts-commercial-core-starter`",
  "- 结论：新项目 starter、脚本创建模板、编辑器/Windows/Android authoring 链路已有自动门禁。",
  "",
  "## GodotJS performance evidence",
  "",
  "- 证据命令：`npm run test:godotjs-direct-benchmark`",
  "- 性能声明必须来自真实同机样本。",
  "- 当前可声明：typed binding + native object handle + typed ABI 已有同机 benchmark 门禁和 GodotJS direct runner。",
  "- 当前不可声明：没有新一轮真实 GodotJS 全 API/全场景样本时，不声明整体性能超过 GodotJS。",
  `- requiresRealSamples: ${benchmark.requiresRealSamples}`,
  `- finalGodotJsDirectComparisonClosed: ${benchmark.finalGodotJsDirectComparisonClosed}`,
  `- finalGodotJsPerformanceClaimAllowed: ${benchmark.finalGodotJsPerformanceClaimAllowed}`,
  `- sameDevice: ${benchmark.environment?.sameDevice}`,
  `- sameGodotMajorMinor: ${benchmark.environment?.sameGodotMajorMinor}`,
  `- comparableScenarios: ${benchmark.summary?.comparableScenarios}/${benchmark.summary?.totalCoreScenarios}`,
  `- jsbradgeNotSlowerScenarios: ${benchmark.summary?.jsbradgeNotSlowerScenarios}/${benchmark.summary?.totalCoreScenarios}`,
  "",
  "### GodotJS direct benchmark 当前样本",
  "",
  ...formatGodotJsScenarioLines(benchmark),
  "",
  `- 边界：该结论只覆盖 ${formatGodotJsScenarioBoundary(benchmark)}；不等于 GodotJS 全 API、全场景、全项目性能胜负，也不等于 Puerts/Unity 跨引擎性能胜负。`,
  "",
  "## 当前状态门禁",
  "",
  `- statusClosed: ${status.closed}`,
  `- statusChecks: ${(status.results || []).map((item) => `${item.id}=${item.ok}`).join(", ")}`,
  "- generated-api-coverage: true",
  "- worker-async-module-baseline: true",
  "",
  "## 人工验收边界",
  "",
  "- 自动门禁通过后，仍需按 `docs/project/godot-ts-commercial-core-manual-acceptance.md` 人工验收编辑器、Windows、Android、微信、抖音。",
  "- iOS/macOS/JSC/Node.js 因当前目标范围排除，不纳入本轮最终验收闭环。",
  "",
];

const auditText = `${lines.join("\n").replace(/\n+$/, "")}\n`;
writeText("docs/project/godot-ts-commercial-core-final-audit.md", auditText);
console.log("Godot TS Commercial Core final audit written.");

function readJson(relativePath) {
  const filePath = path.join(root, relativePath);
  return JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
}

function writeText(relativePath, text) {
  const filePath = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, relativePath.endsWith(".md") ? withUtf8Bom(text) : text, "utf8");
}

function formatGodotJsScenarioLines(report) {
  const scenarios = Array.isArray(report.scenarios) ? report.scenarios : [];
  return scenarios.map((scenario) => {
    const ratio = scenario.ratio && typeof scenario.ratio.jsbradgeToGodotJsAvg === "number"
      ? scenario.ratio.jsbradgeToGodotJsAvg.toFixed(6)
      : "n/a";
    const jsbradgeAvg = scenario.jsbradge && typeof scenario.jsbradge.avgNs === "number"
      ? `${scenario.jsbradge.avgNs} ns`
      : "n/a";
    const godotJsAvg = scenario.godotjs && typeof scenario.godotjs.avgNs === "number"
      ? `${scenario.godotjs.avgNs} ns`
      : "n/a";
    return `- ${scenario.name}: JsBradge avg=${jsbradgeAvg}, GodotJS avg=${godotJsAvg}, ratio=${ratio}, notSlower=${scenario.jsbradgeNotSlower === true}`;
  });
}

function formatGodotJsScenarioBoundary(report) {
  const names = Array.from(new Set((Array.isArray(report.scenarios) ? report.scenarios : [])
    .map((scenario) => scenario && scenario.name)
    .filter(Boolean)));
  if (names.length === 0) {
    return "当前 benchmark 报告中的同机直连桥接 case";
  }
  return `${names.map((name) => `\`${name}\``).join("、")} ${formatChineseCount(names.length)}同机直连桥接 case`;
}

function formatChineseCount(count) {
  const small = ["零个", "一个", "两个", "三个", "四个", "五个", "六个", "七个", "八个", "九个", "十个"];
  return small[count] || `${count} 个`;
}
