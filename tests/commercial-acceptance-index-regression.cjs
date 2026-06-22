#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const indexPath = path.join(root, "docs", "project", "final-commercial-acceptance-index.md");
const boundaryPath = path.join(root, "docs", "project", "commercial-acceptance-boundary.json");
const finalReportPath = path.join(root, ".generated-checks", "commercial-final-acceptance", "commercial-final-acceptance-report.json");
const generatorPath = path.join(root, "tools", "commercial-acceptance-index", "generate-commercial-acceptance-index.cjs");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const boundary = JSON.parse(fs.readFileSync(boundaryPath, "utf8"));
const finalReport = JSON.parse(fs.readFileSync(finalReportPath, "utf8"));
const nativeV8TargetEvidenceClosed = finalReport.computedFinalClosureReadiness.gates.nativeV8TargetEvidence.closed === true;
const generatorSource = fs.readFileSync(generatorPath, "utf8");

assert.equal(
  packageJson.scripts["generate:commercial-acceptance-index"],
  "node tools/commercial-acceptance-index/generate-commercial-acceptance-index.cjs",
);

assert.equal(
  packageJson.scripts["test:commercial-acceptance-index"],
  "node tools/commercial-acceptance-index/generate-commercial-acceptance-index.cjs --check && node tests/commercial-acceptance-index-regression.cjs",
);

assert.ok(fs.existsSync(generatorPath), "commercial acceptance index generator must exist");

assert.match(
  generatorSource,
  /require\("\.\.\/commercial-final-acceptance-report\/utf8-bom\.cjs"\)/,
  "commercial acceptance index generator must use the shared UTF-8 BOM helper",
);
assert.match(
  generatorSource,
  /withUtf8Bom\(renderIndex\(boundary, finalReport\)\)/,
  "commercial acceptance index generator must compare and write BOM-prefixed Markdown",
);

const rawIndex = fs.readFileSync(indexPath);
assert.deepEqual(
  Array.from(rawIndex.slice(0, 3)),
  [0xef, 0xbb, 0xbf],
  "commercial acceptance index Markdown must keep UTF-8 BOM for Windows default readability",
);

const index = fs.readFileSync(indexPath, "utf8");

assert.match(index, /# 最终商业验收索引/);
assert.match(index, /由 `tools\/commercial-acceptance-index\/generate-commercial-acceptance-index\.cjs` 生成/);
assert.match(index, /权威数据源：`docs\/project\/commercial-acceptance-boundary\.json`/);
assert.match(index, /如需更新，请执行 `npm run generate:commercial-acceptance-index`/);
assert.match(index, /当前范围最终商业级闭合范围/);
if (nativeV8TargetEvidenceClosed) {
  assert.match(index, /当前范围最终商业级闭合：微信、抖音、Godot 编辑器、Windows、Android/);
  assert.match(index, /当前范围最终商业级闭合，可以进入最终验收通知/);
} else {
  assert.match(index, /当前范围最终商业级仍有阻断项/);
  assert.match(index, /native-v8-target-evidence 未闭合前不能通知当前范围最终验收/);
  assert.match(index, /不可以说：微信、抖音、Godot 编辑器、Windows、Android 当前范围最终商业级已经闭合或可以进入最终验收通知/);
  assert.doesNotMatch(index, /当前范围最终商业级闭合，可以进入最终验收通知/);
}
assert.match(index, /小游戏侧不承载游戏业务逻辑/);
assert.match(index, /Godot\/TS 业务逻辑/);
assert.match(index, /微信、抖音小游戏使用宿主 JS VM/);
assert.match(index, /编辑器、Windows、Android 使用内嵌 QuickJS-ng/);
if (nativeV8TargetEvidenceClosed) {
  assert.match(index, /V8 Windows\/Android 目标运行证据已闭合/);
  assert.match(index, /iOS\/macOS 以及依赖 Apple 目标运行环境的 JavaScriptCore 不纳入本轮最终商业级验证范围/);
  assert.match(index, /iOS\/macOS 与 JavaScriptCore 作为延期扩展项/);
  assert.doesNotMatch(index, /V8 Windows\/Android 目标运行证据当前未闭合/);
  assert.doesNotMatch(index, /V8 已经作为商业可选后端完成/);
} else {
  assert.match(index, /当前范围内的 V8 Windows\/Android 目标证据仍未全部闭合/);
  assert.match(index, /Windows 目标证据已单独闭合/);
  assert.match(index, /Android 目标证据当前未闭合/);
  assert.match(index, /闭合前不能声明 V8 为当前商业可选后端/);
  assert.match(index, /当前 Android V8 目标证据未闭合时/);
  assert.doesNotMatch(index, /V8 Windows\/Android 目标运行证据已闭合/);
  assert.doesNotMatch(index, /当前缺少 V8\/JSC 依赖和 iOS\/macOS 目标证据/);
}
assert.match(index, /当前基线证据复核范围/);
assert.match(index, /JavaScriptCore.*仍需 iOS\/macOS 目标运行证据/);
assert.doesNotMatch(index, /已可验收范围/);
assert.doesNotMatch(index, /当前商业基线可以人工验收/);
assert.doesNotMatch(index, /V8\/JSC 已经作为商业可选后端完成/);

for (const platform of boundary.currentCommercialBaselineClosedPlatforms) {
  assert.match(index, new RegExp(`\\| ${escapeRegExp(renderPlatformName(platform))} \\|`), `验收索引必须列出已闭合平台：${platform}`);
}

for (const command of [
  "npm run test:commercial",
  "npm run test:cross-platform-commercial-acceptance",
  "npm run test:godot-ts-commercial-dev-workflow",
  "npm run test:commercial-final-current-state",
  "npm run generate:commercial-final-evidence-package-checklist",
  "npm run test:commercial-final-evidence-package-checklist",
  "npm run preflight:commercial-final-evidence-package",
  "npm run report:commercial-final-evidence-handoff",
  "npm run test:commercial-final-evidence-handoff",
  "npm run validate:commercial-final-evidence-package",
  "npm run validate:native-runtime-backend-dependencies-closed",
  "npm run validate:native-v8-target-evidence-closed",
  "npm run validate:native-jsc-target-evidence-closed",
  "npm run validate:native-target-platform-evidence-closed",
  "npm run validate:commercial-final-closure",
  "npm run test:wechat-minigame-package",
  "npm run test:douyin-minigame-package",
  "npm run test:godot-windows-embedded-export",
  "npm run test:godot-android-embedded-export",
]) {
  assert.match(index, new RegExp(escapeRegExp(command)), `验收索引必须列出命令：${command}`);
}

assert.match(index, /工作区干净/);
assert.match(index, /git\.commit/);
assert.match(index, /当前 `HEAD`/);
assert.match(index, /最终报告、阻断诊断和证据交接包/);

const strictClosureBlock = extractCommandBlockAfter(index, "严格判断是否可以声明当前范围最终商业级闭合时");
for (const command of [
  "npm run validate:native-runtime-backend-dependencies-closed",
  "npm run validate:native-v8-target-evidence-closed",
  "npm run validate:commercial-final-closure",
]) {
  assert.match(strictClosureBlock, new RegExp(escapeRegExp(command)), `严格闭合命令块必须列出命令：${command}`);
}
assert.doesNotMatch(strictClosureBlock, /npm run validate:native-jsc-target-evidence-closed/);
assert.doesNotMatch(strictClosureBlock, /npm run validate:native-target-platform-evidence-closed/);

for (const blocker of finalReport.conclusion.finalBlockers) {
  assert.match(index, new RegExp(escapeRegExp(blocker)), `验收索引必须列出最终阻断项：${blocker}`);
}

assert.match(index, /证据门禁状态（含延期项）/);
for (const evidenceBlocker of finalReport.conclusion.finalEvidenceBlockers) {
  assert.match(index, new RegExp(escapeRegExp(evidenceBlocker)), `验收索引必须列出最终证据阻断项：${evidenceBlocker}`);
}
assert.match(index, /`native-runtime-backend-dependencies` \| 已闭合 \| `npm run validate:native-runtime-backend-dependencies-closed`/);
assert.doesNotMatch(index, /`native-runtime-backend-dependencies` \| 未闭合/);
if (nativeV8TargetEvidenceClosed) {
  assert.match(index, /`native-v8-target-evidence` \| 已闭合 \| `npm run validate:native-v8-target-evidence-closed`/);
} else {
  assert.match(index, /`native-v8-target-evidence` \| 未闭合：android \| `npm run validate:native-v8-target-evidence-closed`/);
}
assert.match(index, /`native-jsc-target-evidence` \| 延期（不阻断当前范围）：ios, macos/);
assert.match(index, /`native-target-platform-evidence` \| 延期（不阻断当前范围）：ios, macos/);

for (const evidencePath of [
  "docs/project/commercial-acceptance-boundary.json",
  "docs/project/commercial-acceptance-boundary.md",
  "docs/project/commercial-final-evidence-package-checklist.json",
  "docs/project/commercial-final-evidence-package-checklist.md",
  "docs/project/godot-side-commercial-readiness-audit.md",
  "docs/project/puerts-commercial-parity-verification-report.md",
  "docs/project/final-puerts-godotjs-commercial-audit-report.md",
  "docs/project/final-commercial-manual-acceptance-guide.md",
  "docs/project/high-performance-runtime-commercial-acceptance.md",
  ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json",
  ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.md",
  ".generated-checks/commercial-final-acceptance/final-evidence-handoff.json",
  ".generated-checks/commercial-final-acceptance/final-evidence-handoff.md",
]) {
  assert.match(index, new RegExp(escapeRegExp(evidencePath)), `验收索引必须列出证据文件：${evidencePath}`);
}

assert.match(index, /最终证据交接包/);
assert.match(index, /自动门禁与人工\/外部证据边界/);
assert.match(index, /平台粒度阻断仅作为来源边界说明/);
assert.match(index, /不额外增加最终阻断项数量/);
assert.match(index, /最终通知口径以 `final-evidence-handoff\.json` 的 `blockerIds` 和 `canNotifyFinalAcceptance` 为准/);

assert.doesNotMatch(index, /MVP|demo 性质|可以最终验收完整商业级|完整最终商业级已完成/);

console.log("Commercial acceptance index regression passed.");

function renderPlatformName(platform) {
  return {
    "godot-editor": "Godot 编辑器",
    wechat: "微信",
    douyin: "抖音",
    windows: "Windows",
    android: "Android",
  }[platform] ?? platform;
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractCommandBlockAfter(markdown, marker) {
  const markerIndex = markdown.indexOf(marker);
  assert.notEqual(markerIndex, -1, `验收索引必须包含段落：${marker}`);

  const blockStart = markdown.indexOf("```powershell", markerIndex);
  assert.notEqual(blockStart, -1, `段落 ${marker} 后必须包含 powershell 命令块`);

  const contentStart = blockStart + "```powershell".length;
  const blockEnd = markdown.indexOf("```", contentStart);
  assert.notEqual(blockEnd, -1, `段落 ${marker} 后的 powershell 命令块必须闭合`);

  return markdown.slice(contentStart, blockEnd);
}
