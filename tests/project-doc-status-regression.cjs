#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const projectDocDir = path.join(root, "docs", "project");
const mojibakePattern = createVisibleMojibakePattern();

for (const entry of fs.readdirSync(projectDocDir, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
  const relativePath = `docs/project/${entry.name}`;
  const content = read(relativePath);
  assert.doesNotMatch(content, mojibakePattern, `${relativePath} must be readable Chinese, not mojibake.`);
}

const openPlanStatus = read("docs/project/superpowers-open-plan-status.md");
assert.match(openPlanStatus, /# Superpowers 开放计划状态台账/);
assert.match(openPlanStatus, /Godot TS Commercial Core/);
assert.match(openPlanStatus, /2026-06-30-godot-ts-commercial-core\.md/);
assert.match(openPlanStatus, /当前状态：`in-progress`/);
assert.match(openPlanStatus, /external-evidence-required/);
assert.doesNotMatch(openPlanStatus, /当前范围可以声明 current final 闭合/);
assert.doesNotMatch(openPlanStatus, /当前无可继续收敛计划/);

const finalGoal = read("docs/project/final-commercial-goal.md");
assert.match(finalGoal, /# Godot TS Commercial Core 最终目标/);
assert.match(finalGoal, /当前阻断项/);
assert.match(finalGoal, /new Node3D\(\)/);
assert.match(finalGoal, /docs\/project\/godot-ts-commercial-core-final-audit\.md/);
assertNoOldFinalClaim(finalGoal, "docs/project/final-commercial-goal.md");

const currentAudit = read("docs/project/current-architecture-commercial-audit-report.md");
assert.match(currentAudit, /当前 Godot TS Commercial Core 架构审计报告/);
assert.match(currentAudit, /当前缺口/);
assert.match(currentAudit, /小游戏平台 typed object model/);
assertNoOldFinalClaim(currentAudit, "docs/project/current-architecture-commercial-audit-report.md");
assert.doesNotMatch(currentAudit, /JsBradgeBasketballRuntimeService/);

const comparisonAudit = read("docs/project/final-puerts-godotjs-commercial-audit-report.md");
assert.match(comparisonAudit, /Puerts \/ GodotJS 对比审计报告/);
assert.match(comparisonAudit, /当前不得声明 JsBradge 快于 GodotJS 或 Puerts/);
assert.match(comparisonAudit, /真实性能样本/);
assertNoOldFinalClaim(comparisonAudit, "docs/project/final-puerts-godotjs-commercial-audit-report.md");

const statusReport = read("docs/project/godot-ts-commercial-core-current-status.md");
assert.match(statusReport, /Godot TS Commercial Core 当前状态/);
assert.match(statusReport, /closed: true/);
assert.match(statusReport, /no-old-final-claim/);
assert.match(statusReport, /no-native-gameplay-service/);

const readme = read("README.md");
assert.match(readme, /商业化 TypeScript 运行时/);
assert.match(readme, /generated typed binding API/);
assert.match(readme, /native-typed-binding/);
assert.match(readme, /web-wasm-typed-abi/);
assert.doesNotMatch(readme, /窄业务命令 demo|demo 已能/);
assert.doesNotMatch(readme, /GodotPapiRuntime|GeneratedGodotApi/);

console.log("Project doc status regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assertNoOldFinalClaim(content, name) {
  assert.doesNotMatch(content, /finalFullPlatformCommercialClosed\s*=\s*true/, `${name} must not keep old true final flag.`);
  assert.doesNotMatch(content, /finalBlockers\s*=\s*\[\]/, `${name} must not keep old empty blocker final flag.`);
  assert.doesNotMatch(content, /完整最终商业级全平台闭合/, `${name} must not keep old final closure wording.`);
  assert.doesNotMatch(content, /当前范围完整商业级已闭合/, `${name} must not keep old current closure wording.`);
}
