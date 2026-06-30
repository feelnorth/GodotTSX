#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(read("package.json"));

const goalPath = "docs/project/final-commercial-goal.md";
const specPath = "docs/superpowers/specs/2026-06-30-godot-ts-commercial-core-design.md";
const planPath = "docs/superpowers/plans/2026-06-30-godot-ts-commercial-core.md";
const auditPath = "docs/project/current-architecture-commercial-audit-report.md";

assert.equal(
  packageJson.scripts["test:final-commercial-goal"],
  "node tests/final-commercial-goal-regression.cjs"
);
assert.match(packageJson.scripts["test:commercial"], /npm run test:final-commercial-goal/);

for (const relativePath of [goalPath, specPath, planPath, auditPath]) {
  assert.ok(fs.existsSync(path.join(root, relativePath)), `${relativePath} must exist.`);
  assertReadableChinese(relativePath, read(relativePath));
}

const goal = read(goalPath);
assert.match(goal, /# Godot TS Commercial Core 最终目标/);
assert.match(goal, /new Node3D\(\)/);
assert.match(goal, /new RigidBody3D\(\)/);
assert.match(goal, /编辑器、Windows、Android/);
assert.match(goal, /微信、抖音使用宿主 JSVM/);
assert.match(goal, /平台 adapter 只做宿主适配/);
assert.match(goal, /当前阻断项/);
assert.match(goal, /Task 2/);
assert.match(goal, /Task 10/);
assert.match(goal, /docs\/project\/godot-ts-commercial-core-final-audit\.md/);

assertNoOldFinalClaim(goal, goalPath);
assert.doesNotMatch(goal, /篮球场景通过.*最终/);
assert.doesNotMatch(goal, /PAPI dispatch smoke|papi\.node\.get|dispatcherBackend=web-wasm-cpp/);

const spec = read(specPath);
assert.match(spec, /Godot TS Commercial Core/);
assert.match(spec, /new Node3D\(\)/);
assert.match(spec, /Godot native object model|Godot 原生对象模型/);

const plan = read(planPath);
assert.match(plan, /Task 1: 状态重置和反向门禁/);
assert.match(plan, /Task 10: 四端构建门禁和最终审计报告/);
assert.match(plan, /test:godot-ts-commercial-core-final/);

const audit = read(auditPath);
assert.match(audit, /还不能作为新 Godot 商业项目的最终 TypeScript 框架使用/);
assert.match(audit, /TS 还不能自然构造 Godot native object/);
assert.match(audit, /native object lifecycle/);
assertNoOldFinalClaim(audit, auditPath);
assert.doesNotMatch(audit, /JsBradgeBasketballRuntimeService/);

console.log("Final commercial goal regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function assertReadableChinese(name, content) {
  assert.doesNotMatch(
    content,
    createVisibleMojibakePattern(),
    `${name} must be readable Chinese, not mojibake.`
  );
}

function assertNoOldFinalClaim(content, name) {
  assert.doesNotMatch(content, /finalFullPlatformCommercialClosed\s*=\s*true/, `${name} must not keep old true final flag.`);
  assert.doesNotMatch(content, /finalBlockers\s*=\s*\[\]/, `${name} must not keep old empty blocker final flag.`);
  assert.doesNotMatch(content, /完整最终商业级全平台闭合/, `${name} must not keep old final closure wording.`);
  assert.doesNotMatch(content, /当前范围完整商业级已闭合/, `${name} must not keep old current closure wording.`);
}
