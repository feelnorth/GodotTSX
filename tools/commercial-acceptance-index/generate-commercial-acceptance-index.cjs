#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const boundaryPath = path.join(root, "docs", "project", "commercial-acceptance-boundary.json");
const indexPath = path.join(root, "docs", "project", "final-commercial-acceptance-index.md");
const finalReportPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");

const boundary = JSON.parse(fs.readFileSync(boundaryPath, "utf8"));
const finalReport = readJsonIfExists(finalReportPath);
const markdown = withUtf8Bom(renderIndex(boundary, finalReport));

if (process.argv.includes("--check")) {
  assertFresh(indexPath, markdown);
  console.log("Commercial acceptance index is up to date.");
} else {
  fs.writeFileSync(indexPath, markdown, "utf8");
  console.log(`Commercial acceptance index generated: ${indexPath}`);
}

function renderIndex(model, finalReport) {
  const finalBlockers = finalReport?.conclusion?.finalBlockers || model.finalCommercialBlockers;
  const v8TargetEvidenceClosed =
    finalReport?.computedFinalClosureReadiness?.gates?.nativeV8TargetEvidence?.closed === true;
  return [
    "# 最终商业验收索引",
    "",
    "> 本文档由 `tools/commercial-acceptance-index/generate-commercial-acceptance-index.cjs` 生成。",
    "> 权威数据源：`docs/project/commercial-acceptance-boundary.json`。",
    "> 如需更新，请执行 `npm run generate:commercial-acceptance-index`。",
    "",
    "## 当前结论",
    "",
    `当前范围最终商业级闭合范围：${model.currentCommercialBaselineClosedPlatforms.map(renderPlatformName).join("、")}。`,
    "",
    renderCurrentConclusion(v8TargetEvidenceClosed),
    "",
    "## 当前基线证据复核范围",
    "",
    "| 范围 | 当前状态 | 关键边界 |",
    "| --- | --- | --- |",
    ...model.currentCommercialBaselineClosedPlatforms.map(renderPlatformRow),
    "",
    "微信、抖音小游戏使用宿主 JS VM；不把 QuickJS/V8/JSC 原生 JS 引擎 artifact 打入小游戏包。",
    "",
    "## 自动门禁",
    "",
    "复核前建议顺序执行以下命令，避免多个 Godot 导出并行造成 APK 或工程文件锁。",
    "",
    "```powershell",
    "npm run test:commercial",
    "npm run test:cross-platform-commercial-acceptance",
    "npm run test:godot-ts-commercial-dev-workflow",
    "```",
    "",
    "提交并推送后，通知最终验收前必须额外执行当前状态门禁。该命令会要求工作区干净，重新生成 `.generated-checks/commercial-final-acceptance` 下的最终报告、阻断诊断和证据交接包，并确认这些报告中的 `git.commit` 等于当前 `HEAD`：",
    "",
    "```powershell",
    "npm run test:commercial-final-current-state",
    "```",
    "",
    renderStrictClosureIntro(v8TargetEvidenceClosed),
    "",
    "```powershell",
    "npm run generate:commercial-final-evidence-package-checklist",
    "npm run test:commercial-final-evidence-package-checklist",
    "npm run preflight:commercial-final-evidence-package",
    "npm run report:commercial-final-evidence-handoff",
    "npm run test:commercial-final-evidence-handoff",
    "npm run validate:commercial-final-evidence-package",
    "npm run validate:native-runtime-backend-dependencies-closed",
    "npm run validate:native-v8-target-evidence-closed",
    "npm run validate:commercial-final-closure",
    "```",
    "",
    "最终证据交接包用于查看自动门禁与人工/外部证据边界：",
    "",
    "```powershell",
    "npm run report:commercial-final-evidence-handoff",
    "npm run test:commercial-final-evidence-handoff",
    "```",
    "",
    "按平台拆分验收时可执行：",
    "",
    "```powershell",
    "npm run test:wechat-minigame-package",
    "npm run test:douyin-minigame-package",
    "npm run test:godot-windows-embedded-export",
    "npm run test:godot-android-embedded-export",
    "```",
    "",
    "## 边界数据自动门禁",
    "",
    "| 命令 | 来源 |",
    "| --- | --- |",
    ...model.automaticGates.map(gate => `| \`npm run ${gate.script}\` | \`docs/project/commercial-acceptance-boundary.json#/automaticGates\` |`),
    "",
    "## 人工验收建议",
    "",
    "1. 微信：打开 `godot-js-bridge-demo/build/wechatgame`，确认篮球场景画面、点击投篮、启动日志和 manifest 中 `runtimeBackend.engine=wechat-jsvm`。",
    "2. 抖音：打开 `godot-js-bridge-demo/build/douyingame`，确认篮球场景画面、触摸投篮、启动日志和 manifest 中 `runtimeBackend.engine=douyin-jsvm`。",
    "3. Godot 编辑器：打开 Godot 工程，检查 TS 脚本可挂到节点 `script` 槽位，Inspector exports 可见，调试面板可生成 snapshot/Profile/Session。",
    "4. Windows：运行 Windows 导出产物，确认篮球场景可运行，原生 runtime 为 `quickjs-ng`。",
    "5. Android：安装 APK 真机运行，确认篮球场景可运行，原生 runtime 为 `quickjs-ng`。",
    "",
    "## 最终阻断项",
    "",
    "| 阻断项 | 当前状态 | 需要的证据 |",
    "| --- | --- | --- |",
    ...finalBlockers.map(renderBlockerRow),
    "",
    "平台粒度阻断仅作为来源边界说明，不额外增加最终阻断项数量。最终通知口径以 `final-evidence-handoff.json` 的 `blockerIds` 和 `canNotifyFinalAcceptance` 为准。",
    "",
    "## 证据门禁状态（含延期项）",
    "",
    "| 证据门禁 | 当前状态 | 严格闭合命令 |",
    "| --- | --- | --- |",
    ...renderFinalEvidenceGateRows(finalReport),
    "",
    "## 权威证据文件",
    "",
    "- `docs/project/commercial-acceptance-boundary.json`",
    "- `docs/project/commercial-acceptance-boundary.md`",
    "- `docs/project/commercial-final-evidence-package-checklist.json`",
    "- `docs/project/commercial-final-evidence-package-checklist.md`",
    "- `docs/project/godot-side-commercial-readiness-audit.md`",
    "- `docs/project/puerts-commercial-parity-verification-report.md`",
    "- `docs/project/final-puerts-godotjs-commercial-audit-report.md`",
    "- `docs/project/final-commercial-manual-acceptance-guide.md`",
    "- `docs/project/high-performance-runtime-commercial-acceptance.md`",
    "- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`",
    "- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md`",
    "- `.generated-checks/commercial-final-acceptance/final-evidence-handoff.json`",
    "- `.generated-checks/commercial-final-acceptance/final-evidence-handoff.md`",
    "",
    "## 声明规则",
    "",
    renderCurrentFinalClaimRule(v8TargetEvidenceClosed),
    "- 可以说：小游戏平台走宿主 JS VM，原生平台当前走 QuickJS-ng。",
    renderV8ClaimRule(v8TargetEvidenceClosed),
    "- 不可以说：iOS/macOS 已经纳入本轮最终商业级验证范围。",
    "- 不可以说：JavaScriptCore 已经作为商业可选后端完成。",
    ...(v8TargetEvidenceClosed ? [] : ["- 不可以说：V8 已经作为商业可选后端完成。"]),
    ...(v8TargetEvidenceClosed ? [] : ["- 不可以说：微信、抖音、Godot 编辑器、Windows、Android 当前范围最终商业级已经闭合或可以进入最终验收通知。"]),
    "- 不可以说：iOS/macOS 已经完成目标机验收。",
    "",
  ].join("\n");
}

function renderFinalEvidenceGateRows(finalReport) {
  const gates = finalReport?.computedFinalClosureReadiness?.gates || {};
  return [
    renderEvidenceGateRow(gates.nativeRuntimeBackendDependencies, "native-runtime-backend-dependencies", "npm run validate:native-runtime-backend-dependencies-closed"),
    renderEvidenceGateRow(gates.nativeV8TargetEvidence, "native-v8-target-evidence", "npm run validate:native-v8-target-evidence-closed"),
    renderEvidenceGateRow(gates.nativeJscTargetEvidence, "native-jsc-target-evidence", "npm run validate:native-jsc-target-evidence-closed"),
    renderEvidenceGateRow(gates.nativeTargetPlatformEvidence, "native-target-platform-evidence", "npm run validate:native-target-platform-evidence-closed"),
  ];
}

function renderCurrentFinalClaimRule(v8TargetEvidenceClosed) {
  if (v8TargetEvidenceClosed) {
    return "- 可以说：微信、抖音、Godot 编辑器、Windows、Android 当前范围最终商业级闭合，可以进入最终验收通知。";
  }

  return "- 可以说：微信、抖音、Godot 编辑器、Windows、Android 当前商业基线可复核；native-v8-target-evidence 未闭合前不能通知当前范围最终验收。";
}

function renderCurrentConclusion(v8TargetEvidenceClosed) {
  if (v8TargetEvidenceClosed) {
    return "当前范围最终商业级闭合：微信、抖音、Godot 编辑器、Windows、Android 已具备自动门禁与人工验收边界证据；V8 Windows/Android 目标运行证据已闭合。iOS/macOS 以及依赖 Apple 目标运行环境的 JavaScriptCore 不纳入本轮最终商业级验证范围，后续有设备或 runner 后作为扩展闭合。";
  }

  return "当前范围最终商业级仍有阻断项。iOS/macOS 不纳入本轮最终商业级验证范围；但当前范围内的 V8 Windows/Android 目标证据仍未全部闭合，闭合前不能声明 V8 为当前商业可选后端。";
}

function renderStrictClosureIntro(v8TargetEvidenceClosed) {
  if (v8TargetEvidenceClosed) {
    return "严格判断是否可以声明当前范围最终商业级闭合时，必须执行以下命令。iOS/macOS 与 JavaScriptCore 作为延期扩展项，不进入本轮 current final 阻断链路：";
  }

  return "严格判断是否可以声明当前范围最终商业级闭合时，必须执行以下命令。当前 Android V8 目标证据未闭合时，这些命令应当失败并打印阻断项：";
}

function renderV8ClaimRule(v8TargetEvidenceClosed) {
  if (v8TargetEvidenceClosed) {
    return "- 可以说：V8 Windows/Android 目标证据已闭合；JavaScriptCore 已有真实后端适配类、selector、能力矩阵、no-fallback 和实现门禁，仍需 iOS/macOS 目标运行证据。";
  }

  return "- 可以说：V8 已有真实后端适配类、selector、能力矩阵、no-fallback 和实现门禁，Windows 目标证据已单独闭合，但 Android 目标证据当前未闭合；JavaScriptCore 已有真实后端适配类、selector、能力矩阵、no-fallback 和实现门禁，仍需 iOS/macOS 目标运行证据。";
}

function renderEvidenceGateRow(gate, fallbackId, command) {
  const id = gate?.id || fallbackId;
  const status = gate?.requiredForCurrentFinal === false
    ? `延期（不阻断当前范围）${formatBlockingPlatforms(gate?.blocking)}`
    : gate?.closed === true
    ? "已闭合"
    : `未闭合${formatBlockingPlatforms(gate?.blocking)}`;
  return `| \`${id}\` | ${status} | \`${command}\` |`;
}

function formatBlockingPlatforms(blocking) {
  return Array.isArray(blocking) && blocking.length > 0 ? `：${blocking.join(", ")}` : "";
}

function renderPlatformRow(platform) {
  const name = renderPlatformName(platform);
  const boundary = {
    "godot-editor": "`.ts/.js` 可作为 Godot Script 资源挂载，Inspector exports、调试面板和 Profile/Session 工作流已纳入门禁",
    wechat: "Godot WebGL direct，小游戏侧不承载游戏业务逻辑，业务在 Godot/TS 业务逻辑中执行",
    douyin: "Godot WebGL direct，输入链路进入 Godot，小游戏侧不做业务重绘",
    windows: "编辑器、Windows、Android 使用内嵌 QuickJS-ng，Windows 导出包含原生 runtime 产物",
    android: "APK 导出与真机验收边界已记录，原生 backend 为 QuickJS-ng",
  }[platform] ?? "当前商业基线已通过";
  return `| ${name} | 当前商业基线已通过 | ${boundary} |`;
}

function renderBlockerRow(blocker) {
  const evidence = {
    "ios-device-validation-required": "iOS 目标设备完成导出、启动、日志诊断、TS dispatch 和 smoke 验收",
    "macos-runner-validation-required": "macOS runner 或目标机完成 macOS 导出、启动和 smoke 验收",
  }[blocker] ?? "补齐目标平台商业闭合证据";
  return `| \`${blocker}\` | 未闭合 | ${evidence} |`;
}

function renderPlatformName(platform) {
  return {
    "godot-editor": "Godot 编辑器",
    wechat: "微信",
    douyin: "抖音",
    windows: "Windows",
    android: "Android",
  }[platform] ?? platform;
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Commercial acceptance index is missing: ${filePath}`);
  }

  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Commercial acceptance index is stale: ${filePath}`);
  }
}

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}
