#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const projectDocDir = path.join(root, "docs", "project");

const documents = {
  basketballMigration: read("docs/project/puerts-basketball-godot-migration.md"),
  godotSideAudit: read("docs/project/godot-side-commercial-readiness-audit.md"),
  puertsParityReport: read("docs/project/puerts-commercial-parity-verification-report.md"),
  wechatBridgePlan: read("docs/project/wechat-js-bridge-plan.md"),
  nativeRuntimeBackendContract: read("docs/project/native-runtime-backend-extension-contract.md"),
  nativeGodotPapiDispatcher: read("docs/project/native-godot-papi-dispatcher.md"),
  currentCommercialAcceptanceManual: read("docs/project/current-commercial-acceptance-manual.md"),
  finalCommercialAcceptanceIndex: read("docs/project/final-commercial-acceptance-index.md"),
  nativeRuntimeDependencyReport: read(".generated-checks/native-runtime-backend-dependencies/native-runtime-backend-dependencies.md"),
  superpowersOpenPlanStatus: read("docs/project/superpowers-open-plan-status.md"),
  commercialTsAuthoringExperiencePlan: read("docs/superpowers/plans/2026-06-01-commercial-ts-authoring-experience.md"),
  commercialRendererAcceptanceCalibrationPlan: read("docs/superpowers/plans/2026-06-02-commercial-renderer-acceptance-calibration.md"),
  commercialStartupDiagnosticsPlan: read("docs/superpowers/plans/2026-06-03-commercial-startup-diagnostics.md"),
  puertsStrictCommercialImplementationPlan: read("docs/superpowers/plans/2026-06-03-puerts-strict-commercial-implementation.md"),
  godotTsCommercialDevPlan: read("docs/superpowers/plans/2026-06-04-godot-ts-commercial-dev-workflow.md"),
  godotEditorCommercialAuthoringFlowPlan: read("docs/superpowers/plans/2026-06-04-godot-editor-commercial-authoring-flow.md"),
  godotTsEditorDebuggerCommercializationPlan: read("docs/superpowers/plans/2026-06-05-godot-ts-editor-debugger-commercialization.md"),
  commercialMinigameResourceNoDefaultPlan: read("docs/superpowers/plans/2026-06-06-commercial-minigame-resource-no-default.md"),
  quickjsVmDebuggerCommercialClosurePlan: read("docs/superpowers/plans/2026-06-06-quickjs-vm-debugger-commercial-closure.md"),
  godotTsDebuggerBoundaryControlsPlan: read("docs/superpowers/plans/2026-06-05-godot-ts-debugger-boundary-controls.md"),
  godotTsDebuggerEditorPanelPlan: read("docs/superpowers/plans/2026-06-05-godot-ts-debugger-editor-panel.md"),
  godotTsDebuggerWorkbenchPlan: read("docs/superpowers/plans/2026-06-05-godot-ts-debugger-workbench.md"),
  planningReadme: read("docs/planning/README.md"),
  designReadme: read("docs/design/README.md"),
  readme: read("README.md"),
  architecture: read("docs/project/architecture.md"),
};

const mojibakePattern = createVisibleMojibakePattern();

for (const entry of fs.readdirSync(projectDocDir, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
  const relativePath = `docs/project/${entry.name}`;
  const content = read(relativePath);
  assert.doesNotMatch(content, mojibakePattern, `${relativePath} must be readable Chinese, not mojibake.`);
}

for (const [name, content] of Object.entries(documents)) {
  assert.doesNotMatch(content, mojibakePattern, `${name} must be readable Chinese, not mojibake.`);
}

assert.match(documents.basketballMigration, /微信、抖音、Windows、Android 篮球人工验收已通过/);
assert.match(documents.basketballMigration, /V8 实现与依赖已接入/);
assert.match(documents.basketballMigration, /Windows V8 目标证据与 Android V8 标准 `input\/android\.json` 均已闭合/);
assert.match(documents.basketballMigration, /可以声明 Windows\/Android V8 聚合闭合/);
assert.doesNotMatch(documents.basketballMigration, /Android V8 当前缺少标准 `input\/android\.json`/);
assert.match(documents.basketballMigration, /当前仍不声明 iOS\/macOS 或 JavaScriptCore 后端闭合/);
assert.match(documents.basketballMigration, /Puerts-like Godot 商业核心 API 基线/);
assert.match(documents.basketballMigration, /Godot 编辑器 TS Host 商业基线/);
assert.doesNotMatch(documents.basketballMigration, /后端实装项/);

assert.match(documents.godotSideAudit, /VM pause 调用栈/);
assert.match(documents.godotSideAudit, /变量树来源标注/);
assert.match(documents.godotSideAudit, /hitCondition 断点策略矩阵/);
assert.match(documents.godotSideAudit, /QuickJS 原生 args\/locals 只读快照/);
assert.match(documents.godotSideAudit, /quickjsVmDebugHook\.localVariables/);
assert.match(documents.godotSideAudit, /nativeLocalsAvailable=true/);
assert.match(documents.godotSideAudit, /args-and-locals-readonly-snapshot/);
assert.match(documents.godotSideAudit, /watch-expression-readonly-evaluate/);
assert.match(documents.godotSideAudit, /sideEffectsAllowed=false/);
assert.doesNotMatch(documents.godotSideAudit, /nativeLocalsAvailable=false/);
assert.doesNotMatch(documents.godotSideAudit, /quickjs-ng-debug-hook-does-not-expose-frame-locals/);
assert.doesNotMatch(documents.godotSideAudit, /quickjs-native-locals-enumeration/);
assert.doesNotMatch(documents.godotSideAudit, /完整 QuickJS inspector 级调试器、V8 inspector 级协议能力和全后端调试一致性已经(?:完成|闭合)/);
assert.doesNotMatch(documents.godotSideAudit, /V8\/JSC 原生后端实装与真实运行门禁/);
assert.match(documents.godotSideAudit, /Windows V8 与 Android V8 目标证据已闭合/);
assert.match(documents.godotSideAudit, /可以声明 V8 为当前范围商业可选后端聚合闭合/);
assert.doesNotMatch(documents.godotSideAudit, /Android V8 当前缺少标准 `input\/android\.json`/);
assert.doesNotMatch(documents.godotSideAudit, /补齐前不能声明 V8 为当前范围商业可选后端聚合闭合/);
assert.match(documents.godotSideAudit, /补齐 JavaScriptCore iOS\/macOS 目标运行证据/);
assert.match(documents.godotSideAudit, /V8 和 JavaScriptCore 已具备真实 NativeJsRuntimeBackend 适配类、selector 接入、no-fallback 选择契约和实现门禁/);
assert.doesNotMatch(documents.godotSideAudit, /当前只有 QuickJS-ng 是已实装原生后端/);
assert.doesNotMatch(documents.godotSideAudit, /V8\/JSC 是后续扩展项/);
assert.doesNotMatch(documents.godotSideAudit, /V8\/JSC 已经作为可选择商业后端实装/);

assert.doesNotMatch(documents.puertsParityReport, /基线提交：`[0-9a-f]{7,40}\b/);
assert.match(documents.puertsParityReport, /基线范围：当前仓库商业门禁与人工验收记录/);
assert.match(documents.puertsParityReport, /QuickJS VM 源码行暂停\/单步基础/);
assert.match(documents.puertsParityReport, /调试面板 Profile\/Session\/watch expression 工作流/);
assert.match(documents.puertsParityReport, /仍不声明完整 QuickJS inspector 级调试器、V8 inspector 级协议能力或全后端调试一致性闭合/);
assert.doesNotMatch(documents.puertsParityReport, /断点、单步、变量查看仍是后续实装项/);

assert.match(documents.godotTsCommercialDevPlan, /QuickJS VM 源码行暂停\/单步基础/);
assert.match(documents.godotTsCommercialDevPlan, /调试面板 Profile\/Session\/watch expression 工作流/);
assert.doesNotMatch(documents.godotTsCommercialDevPlan, /断点、单步、变量查看仍是后续实装项/);
assertClosedPlan("godotTsCommercialDevPlan", documents.godotTsCommercialDevPlan, [
  /npm run test:godot-ts-commercial-dev-workflow/,
]);
assertClosedPlan("godotEditorCommercialAuthoringFlowPlan", documents.godotEditorCommercialAuthoringFlowPlan, [
  /npm run test:godot-editor-commercial-authoring-flow/,
  /npm run test:godot-editor-commercial-runtime/,
  /npm run test:godot-windows-embedded-export/,
  /npm run test:godot-android-embedded-export/,
]);
assertClosedPlan("godotTsEditorDebuggerCommercializationPlan", documents.godotTsEditorDebuggerCommercializationPlan, [
  /npm run test:godot-ts-editor-debugger-commercial/,
  /npm run test:godot-ts-commercial-dev-workflow/,
]);

assert.doesNotMatch(documents.wechatBridgePlan, /V8\/JSC 后端实装/);
assert.match(documents.wechatBridgePlan, /V8\/JSC 依赖与目标运行证据/);

assert.match(documents.nativeRuntimeBackendContract, /# 原生 JS Runtime 后端扩展契约/);
assert.match(documents.nativeGodotPapiDispatcher, /# 原生 Godot 分发器与 typed 主路径/);
assert.match(documents.nativeGodotPapiDispatcher, /native-typed-binding/);
assert.match(documents.nativeGodotPapiDispatcher, /web-wasm-typed-abi/);
assert.match(documents.nativeGodotPapiDispatcher, /gd-reference/);
assert.match(documents.nativeGodotPapiDispatcher, /旧 PAPI dispatcher 只用于 baseline/);
assert.match(documents.nativeGodotPapiDispatcher, /gdscriptSemanticFallbackAllowed=false|禁止隐藏 GDScript 语义 fallback/);
assert.match(documents.nativeGodotPapiDispatcher, /npm run test:native-typed-binding-runtime/);
assert.match(documents.nativeGodotPapiDispatcher, /npm run test:godot-typed-api/);
assert.match(documents.nativeGodotPapiDispatcher, /npm run test:native-godot-papi-conformance/);
assert.match(documents.nativeGodotPapiDispatcher, /npm run test:minigame-typed-abi/);
assert.match(documents.nativeGodotPapiDispatcher, /npm run test:minigame-commercial-manifest-contract/);
assert.doesNotMatch(documents.nativeGodotPapiDispatcher, /仍属于阶段 B/);
assert.match(documents.nativeRuntimeDependencyReport, /# 原生 JS Runtime 后端依赖探测报告/);
assertClosedPlan("commercialTsAuthoringExperiencePlan", documents.commercialTsAuthoringExperiencePlan, [
  /npm run test:commercial-ts-authoring-acceptance/,
  /npm run test:cross-platform-commercial-acceptance/,
]);
assertClosedPlan("commercialRendererAcceptanceCalibrationPlan", documents.commercialRendererAcceptanceCalibrationPlan, [
  /npm run test:commercial-renderer-acceptance-calibration/,
  /npm run test:mini-game-platform-commercial-matrix/,
  /npm run test:cross-platform-commercial-acceptance/,
]);
assertClosedPlan("commercialStartupDiagnosticsPlan", documents.commercialStartupDiagnosticsPlan, [
  /npm run test:commercial-startup-diagnostics/,
  /npm run test:mini-game-platform-commercial-matrix/,
]);
assertClosedPlan("puertsStrictCommercialImplementationPlan", documents.puertsStrictCommercialImplementationPlan, [
  /npm run test:commercial-boundary/,
  /npm run test:wechat-commercial-final-acceptance/,
  /npm run test:douyin-commercial-final-acceptance/,
  /npm run test:commercial/,
  /npm run validate:commercial-final-closure/,
]);
assert.match(documents.superpowersOpenPlanStatus, /# Superpowers 剩余开放计划状态台账/);
assert.match(documents.superpowersOpenPlanStatus, /npm run validate:commercial-final-closure/);
assert.match(documents.superpowersOpenPlanStatus, /外部证据阻断/);
assert.match(documents.superpowersOpenPlanStatus, /可继续收敛/);
assert.match(documents.superpowersOpenPlanStatus, /当前无可继续收敛计划/);
assert.doesNotMatch(
  documents.superpowersOpenPlanStatus,
  /\| `2026-06-03-puerts-strict-commercial-implementation\.md` \| 可继续收敛 \|/,
  "Puerts strict commercial plan must not remain in the open actionable plan table.",
);
for (const planFile of [
  "2026-06-01-commercial-ts-authoring-experience.md",
  "2026-06-01-godot-embedded-js-runtime.md",
  "2026-06-01-godot-ts-script-language.md",
  "2026-06-02-commercial-renderer-acceptance-calibration.md",
  "2026-06-02-douyin-renderer-runtime-evidence.md",
  "2026-06-03-commercial-startup-diagnostics.md",
  "2026-06-03-puerts-strict-commercial-implementation.md",
]) {
  assert.match(documents.superpowersOpenPlanStatus, new RegExp(planFile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}
assert.doesNotMatch(documents.readme, /窄业务命令 demo/);
assert.doesNotMatch(documents.readme, /demo 已能/);
assert.match(documents.readme, /商业化可用 SDK 工程/);

assert.doesNotMatch(documents.commercialMinigameResourceNoDefaultPlan, /^- \[ \]/m);
assert.match(documents.commercialMinigameResourceNoDefaultPlan, /commercial: true/);
assert.match(documents.commercialMinigameResourceNoDefaultPlan, /defaultResourceGenerated: false/);
assert.match(documents.commercialMinigameResourceNoDefaultPlan, /npm run test:commercial-boundary/);

assertClosedPlan("quickjsVmDebuggerCommercialClosurePlan", documents.quickjsVmDebuggerCommercialClosurePlan, [
  /npm run test:godot-quickjs-vm-debugger/,
  /npm run test:godot-ts-debugger-boundary-controls/,
  /npm run test:godot-ts-editor-debugger-commercial/,
]);
assertClosedPlan("godotTsDebuggerBoundaryControlsPlan", documents.godotTsDebuggerBoundaryControlsPlan, [
  /npm run test:godot-ts-debugger-boundary-controls/,
  /npm run test:godot-ts-editor-debugger-commercial/,
]);
assertClosedPlan("godotTsDebuggerEditorPanelPlan", documents.godotTsDebuggerEditorPanelPlan, [
  /npm run test:godot-ts-debugger-editor-panel/,
  /npm run test:godot-ts-editor-debugger-commercial/,
]);
assertClosedPlan("godotTsDebuggerWorkbenchPlan", documents.godotTsDebuggerWorkbenchPlan, [
  /npm run test:godot-ts-debugger-editor-panel/,
  /npm run test:godot-ts-commercial-dev-workflow/,
]);

for (const [name, content] of Object.entries({
  planningReadme: documents.planningReadme,
  designReadme: documents.designReadme,
})) {
  assert.doesNotMatch(content, /待补充|TBD|TODO/i, `${name} must not keep placeholder content.`);
  assert.match(content, /Superpowers|商业级|最终闭合|证据/);
}

assert.match(documents.designReadme, /V8 已有真实适配、依赖接入和 no-fallback 选择契约/);
assert.match(documents.designReadme, /Windows V8 与 Android V8 标准目标证据已闭合/);
assert.doesNotMatch(documents.designReadme, /Android V8 标准证据当前缺失/);
assert.doesNotMatch(documents.designReadme, /Android V8、iOS\/macOS 目标平台证据与 JavaScriptCore iOS\/macOS 目标运行证据未闭合前/);
assert.match(documents.designReadme, /JavaScriptCore.*仍需要 iOS\/macOS 目标运行证据/);
assert.doesNotMatch(documents.designReadme, /V8\/JSC 已有真实适配和 no-fallback 选择契约，但商业可选闭合仍需要外部 SDK 与目标运行证据/);

assert.match(documents.currentCommercialAcceptanceManual, /当前商业基线证据复核结论/);
assert.match(documents.currentCommercialAcceptanceManual, /当前范围商业基线复核结论/);
assert.match(documents.currentCommercialAcceptanceManual, /Windows V8 与 Android V8 目标证据已闭合/);
assert.match(documents.currentCommercialAcceptanceManual, /Android V8 标准 `input\/android\.json` 已闭合/);
assert.doesNotMatch(documents.currentCommercialAcceptanceManual, /Android V8 标准证据当前缺失/);
assert.match(documents.currentCommercialAcceptanceManual, /当前范围最终商业级证据已闭合/);
assert.match(documents.currentCommercialAcceptanceManual, /native-v8-target-evidence/);
assert.match(documents.currentCommercialAcceptanceManual, /`minigame-typed-abi-performance-report` 均已闭合/);
assert.match(documents.currentCommercialAcceptanceManual, /微信\/抖音双端 `typed-abi-smoke-passed` 样本均已闭合/);
assert.doesNotMatch(documents.currentCommercialAcceptanceManual, /web-wasm-papi-runtime-evidence|papi-smoke-passed|PAPI dispatch smoke|papi\.node\.get|dispatcherBackend=web-wasm-cpp/);
assert.doesNotMatch(documents.currentCommercialAcceptanceManual, /抖音 runtime-observed `typed-abi-smoke-passed` 样本当前未闭合/);
assert.doesNotMatch(documents.currentCommercialAcceptanceManual, /剩余项是抖音 Web\/WASM runtime observation/);
assert.doesNotMatch(documents.currentCommercialAcceptanceManual, /当前允许验收结论/);
assert.doesNotMatch(documents.currentCommercialAcceptanceManual, /已达到 Puerts-like 当前商业化全平台验收状态/);

assert.match(documents.finalCommercialAcceptanceIndex, /当前基线证据复核范围/);
assert.match(documents.finalCommercialAcceptanceIndex, /V8 Windows\/Android 目标运行证据已闭合/);
assert.match(documents.finalCommercialAcceptanceIndex, /JavaScriptCore.*仍需 iOS\/macOS 目标运行证据/);
assert.match(documents.finalCommercialAcceptanceIndex, /当前范围最终商业级闭合，可以进入最终验收通知/);
assert.match(documents.finalCommercialAcceptanceIndex, /V8 Windows\/Android 目标证据已闭合/);
assert.doesNotMatch(documents.finalCommercialAcceptanceIndex, /当前商业基线可以人工验收/);
assert.doesNotMatch(documents.finalCommercialAcceptanceIndex, /V8\/JSC 已经作为商业可选后端完成/);

assert.match(documents.architecture, /web-wasm-typed-abi/);
assert.match(documents.architecture, /native-typed-binding/);
assert.match(documents.architecture, /Typed Binding \/ Web WASM Typed ABI 层/);
assert.doesNotMatch(documents.architecture, /Godot Web \/ GDScript Dispatcher/);

console.log("Project doc status regression passed.");

function assertClosedPlan(name, content, requiredPatterns) {
  assert.doesNotMatch(content, /^- \[ \]/m, `${name} must not keep unchecked tasks after its implementation gate is closed.`);
  for (const pattern of requiredPatterns) {
    assert.match(content, pattern, `${name} must record verification command ${pattern}.`);
  }
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
