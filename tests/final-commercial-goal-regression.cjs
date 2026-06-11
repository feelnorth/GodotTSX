#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(read("package.json"));
const goalPath = "docs/project/final-commercial-goal.md";
const planPath = "docs/superpowers/plans/2026-06-12-final-commercial-grade-closure.md";

assert.equal(
    packageJson.scripts["test:final-commercial-goal"],
    "node tests/final-commercial-goal-regression.cjs",
    "package.json must expose the final commercial goal regression gate.",
);
assert.match(
    packageJson.scripts["test:commercial"],
    /npm run test:final-commercial-goal/,
    "commercial gate must cover the final commercial goal boundary.",
);

for (const relativePath of [goalPath, planPath]) {
    assert.ok(fs.existsSync(path.join(root, relativePath)), `${relativePath} must exist.`);
    const content = read(relativePath);
    assertReadableChinese(relativePath, content);
    assertNoTemporaryAcceptanceLanguage(relativePath, content);
}

const goal = read(goalPath);
assert.match(goal, /# JsBradge 最终商业级目标/);
assert.match(goal, /对标 Puerts\/GodotJS 的商业架构/);
assert.match(goal, /TypeScript 是游戏业务主语言/);
assert.match(goal, /小游戏平台使用宿主 JS 引擎/);
assert.match(goal, /编辑器、Windows、Android、iOS、macOS 使用内嵌 JS 引擎/);
assert.match(goal, /Godot 负责渲染、物理、输入、场景和资源生命周期/);
assert.match(goal, /web-wasm-cpp/);
assert.match(goal, /PAPI dispatch smoke/);
assert.match(goal, /papi\.node\.get/);
assert.match(goal, /`?finalFullPlatformCommercialClosed=false`? 时不得通知最终验收/);
assert.match(goal, /当前真实状态以 `\.generated-checks\/commercial-final-acceptance\/commercial-final-acceptance-report\.json` 为准/);
for (const blocker of [
    "native-jsc-target-evidence",
    "native-target-platform-evidence",
    "ios-device-validation-required",
    "macos-runner-validation-required",
]) {
    assert.match(goal, new RegExp(escapeRegExp(blocker)), `goal must include ${blocker}.`);
}

const plan = read(planPath);
assert.match(plan, /# 最终商业级闭合实施计划/);
assert.match(plan, /## 商业目标/);
assert.match(plan, /## 执行任务/);
for (const taskTitle of [
    "任务 1：重置中文商业目标与门禁",
    "任务 2：补齐 Apple 目标证据采集准备",
    "任务 2.2：补齐微信/抖音 Web/WASM PAPI smoke 后端证据",
    "任务 3：闭合 JavaScriptCore iOS\/macOS 目标证据",
    "任务 4：闭合 iOS\/macOS 默认原生目标证据",
    "任务 5：最终闭合门禁、提交与验收通知",
]) {
    assert.match(plan, new RegExp(escapeRegExp(taskTitle)), `plan must include ${taskTitle}.`);
}
assert.match(plan, /- \[x\] 任务 1/);
assert.match(plan, /npm\.cmd run test:final-commercial-goal/);
assert.match(plan, /npm\.cmd run test:commercial-final-current-state/);
assert.match(plan, /npm\.cmd run validate:native-jsc-target-evidence-closed/);
assert.match(plan, /npm\.cmd run validate:native-target-platform-evidence-closed/);
assert.match(plan, /npm\.cmd run validate:commercial-final-closure/);
assert.match(plan, /PAPI dispatch smoke/);
assert.match(plan, /papi\.node\.get/);

console.log("Final commercial goal regression passed.");

function read(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assertReadableChinese(name, content) {
    assert.doesNotMatch(
        content,
        /锟|�|鍘|鍚|绔|涓|闈|瀹|瑕|戠|銆|乄|丄|乵|€\?/u,
        `${name} must be readable Chinese, not mojibake.`,
    );
}

function assertNoTemporaryAcceptanceLanguage(name, content) {
    assert.doesNotMatch(
        content,
        /Implementation Plan|For agentic workers|Puerts-style|Puerts-like|MVP|demo|TODO|TBD|可以最终验收完整商业级|完整最终商业级已完成/i,
        `${name} must not use temporary, English-template, or premature final-closure wording.`,
    );
}

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
