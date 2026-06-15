#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(read("package.json"));
const goalPath = "docs/project/final-commercial-goal.md";
const planPath = "docs/superpowers/plans/2026-06-12-final-commercial-grade-closure.md";
const nativePapiDesignPath = "docs/superpowers/specs/2026-06-11-native-godot-papi-dispatcher-commercial-design.md";
const finalReportPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json";
const webWasmPapiReportPath = ".generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json";

assert.equal(
    packageJson.scripts["test:final-commercial-goal"],
    "node tests/final-commercial-goal-regression.cjs",
    "package.json 必须暴露最终商业目标回归门禁。",
);
assert.match(
    packageJson.scripts["test:commercial"],
    /npm run test:final-commercial-goal/,
    "商业总门禁必须覆盖最终商业目标边界。",
);

for (const relativePath of [goalPath, planPath, nativePapiDesignPath]) {
    assert.ok(fs.existsSync(path.join(root, relativePath)), `${relativePath} 必须存在。`);
    const content = read(relativePath);
    assertReadableChinese(relativePath, content);
    assertNoTemporaryAcceptanceLanguage(relativePath, content);
}

const goal = read(goalPath);
const finalReport = JSON.parse(read(finalReportPath));
const webWasmPapiReport = JSON.parse(read(webWasmPapiReportPath));
assert.match(goal, /# JsBradge 最终商业级目标/);
assert.match(goal, /## 唯一完成定义/);
assert.match(goal, /最终商业目标只有一个/);
assert.match(goal, /`?finalFullPlatformCommercialClosed=true`? 且 `?finalBlockers=\[\]`?/);
assert.match(goal, /对标 Puerts\/GodotJS 的商业架构/);
assert.match(goal, /TypeScript 是游戏业务主语言/);
assert.match(goal, /小游戏平台使用宿主 JS 引擎/);
assert.match(goal, /编辑器、Windows、Android、iOS、macOS 使用内嵌 JS 引擎/);
assert.match(goal, /Godot 负责渲染、物理、输入、场景和资源生命周期/);
assert.match(goal, /web-wasm-cpp/);
assert.match(goal, /PAPI dispatch smoke/);
assert.match(goal, /papi\.node\.get/);
assert.match(goal, /`?finalFullPlatformCommercialClosed=false`? 时不得通知最终验收/);
assert.match(goal, /阶段证据，不能作为最终商业级验收通知/);
assert.match(goal, /不允许为了短期验收新增一次性演示链路/);
assert.match(goal, /未闭合前不再发起最终验收/);
assert.match(goal, /当前真实状态以 `\.generated-checks\/commercial-final-acceptance\/commercial-final-acceptance-report\.json` 为准/);
assert.deepEqual(finalReport.conclusion.finalEvidenceBlockers, [
    "native-v8-target-evidence",
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
]);
assert.equal(
    finalReport.conclusion.finalEvidenceBlockers.includes("web-wasm-papi-runtime-evidence"),
    false,
    "web-wasm PAPI runtime evidence closed 后不得继续列为最终证据阻断项。",
);
for (const platform of ["wechat", "douyin"]) {
    assert.equal(webWasmPapiReport.platforms[platform].dispatcherBackend, "web-wasm-cpp");
    assert.equal(webWasmPapiReport.platforms[platform].metrics.elapsedMsObserved, true);
    assert.ok(webWasmPapiReport.platforms[platform].runtimeObservation, `${platform} 必须有 runtime observation。`);
}
assert.match(goal, /`web-wasm-papi-runtime-evidence` 已闭合/);
assert.match(goal, /微信：[\s\S]*runtime-observed `papi-smoke-passed` 样本已闭合/);
assert.match(goal, /抖音：[\s\S]*runtime-observed `papi-smoke-passed` 样本已闭合/);
assert.doesNotMatch(
    extractSection(goal, "## 最终阻断项"),
    /web-wasm-papi-runtime-evidence/,
    "最终阻断项章节不得继续列出已闭合的 web-wasm PAPI runtime evidence。",
);
for (const blocker of finalReport.conclusion.finalBlockers) {
    assert.match(goal, new RegExp(escapeRegExp(blocker)), `最终商业目标必须包含 ${blocker}。`);
}

const plan = read(planPath);
assert.match(plan, /# 最终商业级闭合实施计划/);
assert.match(plan, /## 商业目标/);
assert.match(plan, /唯一完成定义/);
assert.match(plan, /最终报告必须显示 `?finalFullPlatformCommercialClosed=true`? 且 `?finalBlockers=\[\]`?/);
assert.match(plan, /都只能作为阶段证据，不能触发最终验收通知/);
assert.match(plan, /不允许新增一次性演示链路/);
assert.match(plan, /## 执行顺序/);
assert.match(plan, /## 执行任务/);
for (const taskTitle of [
    "任务 1：重置中文商业目标与门禁",
    "任务 2：补齐 Apple 目标证据采集准备",
    "任务 2.2：补齐微信/抖音 Web/WASM PAPI smoke 后端证据",
    "任务 3：闭合 JavaScriptCore iOS\/macOS 目标证据",
    "任务 4：闭合 iOS\/macOS 默认原生目标证据",
    "任务 5：最终闭合门禁、提交与验收通知",
]) {
    assert.match(plan, new RegExp(escapeRegExp(taskTitle)), `最终商业计划必须包含 ${taskTitle}。`);
}
assert.match(plan, /- \[x\] 任务 1/);
assert.match(plan, /npm\.cmd run test:final-commercial-goal/);
assert.match(plan, /npm\.cmd run test:commercial-final-current-state/);
assert.match(plan, /npm\.cmd run validate:native-jsc-target-evidence-closed/);
assert.match(plan, /npm\.cmd run validate:native-target-platform-evidence-closed/);
assert.match(plan, /npm\.cmd run validate:commercial-final-closure/);
assert.match(plan, /PAPI dispatch smoke/);
assert.match(plan, /papi\.node\.get/);

const nativePapiDesign = read(nativePapiDesignPath);
assert.match(nativePapiDesign, /状态：已批准，按 A 后 B 执行/);
assert.match(nativePapiDesign, /A：原生\/编辑器 C\+\+ PAPI Dispatcher/);
assert.match(nativePapiDesign, /B：Web\/小游戏 C\+\+\/WASM Dispatcher/);
assert.match(nativePapiDesign, /BridgeRuntime\.gd` 只保留为 `gd-reference`/);
assert.match(nativePapiDesign, /不得作为运行时自动降级路径/);
assert.doesNotMatch(
    nativePapiDesign,
    /待 review|请 review|调试和故障定位 fallback|自动 fallback|隐藏 fallback/i,
    "Native Godot PAPI Dispatcher 设计文档必须是已批准执行口径，且不得保留运行时 fallback 表述。",
);

console.log("最终商业目标回归门禁通过。");

function read(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assertReadableChinese(name, content) {
    assert.doesNotMatch(
        content,
        createVisibleMojibakePattern(),
        `${name} 必须是可读中文，不能包含乱码。`,
    );
}

function assertNoTemporaryAcceptanceLanguage(name, content) {
    assert.doesNotMatch(
        content,
        /Implementation Plan|For agentic workers|Puerts-style|Puerts-like|MVP|demo|TODO|TBD|可以最终验收完整商业级|完整最终商业级已完成/i,
        `${name} 不能使用临时验收、英文模板或提前声明最终闭合的表述。`,
    );
}

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractSection(content, heading) {
    const start = content.indexOf(heading);
    assert.notEqual(start, -1, `缺少章节：${heading}`);
    const next = content.indexOf("\n## ", start + heading.length);
    return next === -1 ? content.slice(start) : content.slice(start, next);
}
