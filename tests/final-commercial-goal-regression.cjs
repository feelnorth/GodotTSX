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
const highPerformanceDesignPath = "docs/superpowers/specs/2026-06-18-high-performance-runtime-design.md";
const highPerformanceAcceptancePath = "docs/project/high-performance-runtime-commercial-acceptance.md";
const finalReportPath = ".generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json";
const minigameTypedAbiReportPath = ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json";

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

for (const relativePath of [goalPath, planPath, highPerformanceDesignPath, highPerformanceAcceptancePath]) {
    assert.ok(fs.existsSync(path.join(root, relativePath)), `${relativePath} 必须存在。`);
    const content = read(relativePath);
    assertReadableChinese(relativePath, content);
    assertNoTemporaryAcceptanceLanguage(relativePath, content);
}

const goal = read(goalPath);
const finalReport = JSON.parse(read(finalReportPath));
const minigameTypedAbiReport = JSON.parse(read(minigameTypedAbiReportPath));
assert.match(goal, /# JsBradge 最终商业级目标/);
assert.match(goal, /## 唯一完成定义/);
assert.match(goal, /最终商业目标只有一个/);
assert.match(goal, /`?finalFullPlatformCommercialClosed=true`? 且 `?finalBlockers=\[\]`?/);
assert.match(goal, /对标 Puerts\/GodotJS 的商业架构/);
assert.match(goal, /TypeScript 是游戏业务主语言/);
assert.match(goal, /小游戏平台使用宿主 JS 引擎/);
assert.match(goal, /编辑器、Windows、Android、iOS、macOS 使用内嵌 JS 引擎/);
assert.match(goal, /Godot 负责渲染、物理、输入、场景和资源生命周期/);
assert.match(goal, /native-typed-binding/);
assert.match(goal, /Godot MethodBind\/ptrcall/);
assert.match(goal, /typed binding smoke/);
assert.match(goal, /web-wasm-typed-abi/);
assert.match(goal, /typed-abi-smoke-passed/);
assert.match(goal, /PAPI 不属于商业热路径/);
assert.doesNotMatch(goal, /PAPI dispatch smoke/);
assert.doesNotMatch(goal, /papi\.node\.get/);
assert.doesNotMatch(goal, /dispatcherBackend=web-wasm-cpp/);
assert.match(goal, /`?finalFullPlatformCommercialClosed=false`? 时不得通知最终验收/);
assert.match(goal, /阶段证据，不能作为最终商业级验收通知/);
assert.match(goal, /不允许为了短期验收新增一次性演示链路/);
assert.match(goal, /只要最终报告仍有阻断项，就只报告阻断和下一步，不通知最终验收/);
assert.match(goal, /当前真实状态以 `\.generated-checks\/commercial-final-acceptance\/commercial-final-acceptance-report\.json` 为准/);
assert.equal(finalReport.conclusion.finalFullPlatformCommercialClosed, true);
assert.deepEqual(finalReport.conclusion.finalBlockers, []);
assert.deepEqual(finalReport.conclusion.finalEvidenceBlockers, []);
assert.match(goal, /当前报告已经显示本轮除 iOS\/macOS 范围内 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=\[\]`/);
assert.match(goal, /`native-v8-target-evidence` 已闭合/);
assert.equal(
    finalReport.conclusion.finalEvidenceBlockers.includes("native-jsc-target-evidence"),
    false,
    "iOS/macOS JavaScriptCore 目标证据不纳入本轮除 iOS/macOS 范围内的最终阻断项。",
);
assert.equal(
    finalReport.conclusion.finalEvidenceBlockers.includes("native-target-platform-evidence"),
    false,
    "iOS/macOS 原生目标平台证据不纳入本轮除 iOS/macOS 范围内的最终阻断项。",
);
assert.equal(
    finalReport.conclusion.finalEvidenceBlockers.includes("web-wasm-papi-runtime-evidence"),
    false,
    "web-wasm PAPI runtime evidence 不得继续列为最终证据阻断项。",
);
assert.equal(
    finalReport.computedFinalClosureReadiness.gates.minigameTypedAbiPerformanceReport.closed,
    true,
    "小游戏 typed ABI runtime evidence 必须已闭合。",
);
for (const platform of ["wechat", "douyin"]) {
    assert.equal(minigameTypedAbiReport.platforms[platform].dispatcherBackend, "web-wasm-typed-abi");
    assert.equal(minigameTypedAbiReport.platforms[platform].runtimeObserved, "typed-abi-smoke-passed");
    assert.ok(
        minigameTypedAbiReport.platforms[platform].typed.avgDispatchMs < minigameTypedAbiReport.platforms[platform].baselinePapi.avgDispatchMs,
        `${platform} typed ABI 样本必须优于 PAPI baseline。`,
    );
}
assert.match(goal, /`minigame-typed-abi-performance-report` 已闭合/);
assert.match(goal, /微信：[\s\S]*runtime-observed `typed-abi-smoke-passed` 样本已闭合/);
assert.match(goal, /抖音：[\s\S]*runtime-observed `typed-abi-smoke-passed` 样本已闭合/);
assert.doesNotMatch(
    extractSection(goal, "## 最终阻断项"),
    /web-wasm-papi-runtime-evidence|minigame-typed-abi-performance-report|\| `native-v8-target-evidence` \|/,
    "最终阻断项章节不得继续列出已闭合的证据。",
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
    "任务 2.2：补齐微信/抖音 Web/WASM typed ABI 后端证据",
    "后续扩展 3：闭合 JavaScriptCore iOS\/macOS 目标证据",
    "后续扩展 4：闭合 iOS\/macOS 默认原生目标证据",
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
assert.match(plan, /native-typed-binding -> Godot MethodBind\/ptrcall/);
assert.match(plan, /typed binding smoke/);
assert.match(plan, /web-wasm-typed-abi/);
assert.doesNotMatch(plan, /最终目标是 PAPI|C\+\+ Godot PAPI Dispatcher|PAPI dispatch smoke|dispatcherBackend=native-cpp|web-wasm-cpp/);

const highPerformanceDesign = read(highPerformanceDesignPath);
assert.match(highPerformanceDesign, /typed binding/i);
assert.match(highPerformanceDesign, /MethodBind[/:：\s]+ptrcall/);
assert.match(highPerformanceDesign, /JsBradgeTypedValue/);
assert.match(highPerformanceDesign, /web-wasm-typed-abi/);
assert.match(highPerformanceDesign, /PAPI 不属于商业热路径/);
const highPerformanceAcceptance = read(highPerformanceAcceptancePath);
assert.match(highPerformanceAcceptance, /高性能 Typed Runtime 商业验收文档/);
assert.match(highPerformanceAcceptance, /native-typed-binding/);
assert.match(highPerformanceAcceptance, /web-wasm-typed-abi/);
assert.match(highPerformanceAcceptance, /typed-abi-smoke-passed/);
assert.match(highPerformanceAcceptance, /PAPI 不属于商业热路径/);
assert.doesNotMatch(
    highPerformanceDesign,
    /待 review|请 review|调试和故障定位 fallback|自动 fallback|隐藏 fallback/i,
    "高性能设计文档必须是已批准执行口径，且不得保留运行时 fallback 表述。",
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
        /Implementation Plan|For agentic workers|Puerts-style|Puerts-like|MVP|TODO|TBD|demo\s*(性质|链路|路径|已能)|可以最终验收完整商业级|完整最终商业级已完成/i,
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
