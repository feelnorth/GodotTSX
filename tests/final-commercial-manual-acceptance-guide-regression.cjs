#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");

const manual = readText("docs/project/final-commercial-manual-acceptance-guide.md");
const benchmarkRunbook = readText("docs/project/high-performance-benchmark-runbook.md");
const puertsGodotJsAudit = readText("docs/project/final-puerts-godotjs-commercial-audit-report.md");
const commercialCoreAudit = readText("docs/project/godot-ts-commercial-core-final-audit.md");
const directComparison = readJson(".generated-checks/godotjs-direct-benchmark/godotjs-direct-comparison.json");
const commercialBenchmark = readJson(".generated/godot-commercial-benchmark/comparison.json");

const coreScenarios = [
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
];

assert.equal(
  packageJson.scripts["test:final-commercial-manual-acceptance-guide"],
  "node tests/final-commercial-manual-acceptance-guide-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:final-commercial-manual-acceptance-guide/,
  "商业总门禁必须覆盖最终人工验收指南口径回归。",
);

for (const documentText of [manual, benchmarkRunbook, puertsGodotJsAudit, commercialCoreAudit]) {
  for (const scenario of coreScenarios) {
    assert.match(documentText, new RegExp(escapeRegExp(scenario)), `文档必须列出 GodotJS 核心 case：${scenario}`);
  }
}

for (const stalePhrase of [
  "只覆盖五个核心桥接 case",
  "GodotJS 五个直连 case",
  "直连五个核心桥接 case",
  "五个核心 case 全部",
  "GodotJS 只验收直连五个",
]) {
  assert.doesNotMatch(manual, new RegExp(escapeRegExp(stalePhrase)), `最终验收指南不能保留旧口径：${stalePhrase}`);
  assert.doesNotMatch(benchmarkRunbook, new RegExp(escapeRegExp(stalePhrase)), `benchmark 手册不能保留旧口径：${stalePhrase}`);
  assert.doesNotMatch(puertsGodotJsAudit, new RegExp(escapeRegExp(stalePhrase)), `Puerts/GodotJS 审计不能保留旧口径：${stalePhrase}`);
  assert.doesNotMatch(commercialCoreAudit, new RegExp(escapeRegExp(stalePhrase)), `Godot TS Commercial Core 审计不能保留旧口径：${stalePhrase}`);
}

assert.match(manual, /验收日期：2026-07-09/);
assert.match(manual, /六个核心桥接 case/);
assert.match(manual, /### 5\.1 内部 typed 性能门禁/);
assert.match(manual, /### 5\.2 GodotJS\/C# 真实同机对比/);
assert.match(manual, /### 5\.3 GodotJS 直连 benchmark/);
assert.match(manual, /### 3\.1 全量 Godot API 与 ptrcall 五阶段门禁/);
assert.match(manual, /npm\.cmd run test:full-commercial-framework-v2/);
assert.match(manual, /Godot full API registry regression passed/);
assert.match(manual, /Godot MethodBind ptrcall resolver runtime validation passed/);
assert.match(manual, /Mini-game full API ABI sync regression passed/);
assert.match(manual, /Full commercial framework final audit regression passed/);
assert.match(manual, /externalPerformanceClaimAllowed=true/);
assert.match(manual, /finalGodotJsPerformanceClaimAllowed=true/);
assert.match(manual, /summary\.totalCoreScenarios=6/);
assert.match(manual, /不能外推为 GodotJS 全 API、全场景或全项目性能胜负/);
assert.match(manual, /不能外推为全 API、全项目或 Puerts\/Unity 跨引擎胜负/);

assert.match(benchmarkRunbook, /固定要求六个核心 case/);
assert.match(benchmarkRunbook, /六个核心 case 全部/);
assert.match(puertsGodotJsAudit, /六个核心 case 的真实测量结果/);
assert.match(commercialCoreAudit, /comparableScenarios: 6\/6/);
assert.match(commercialCoreAudit, /jsbradgeNotSlowerScenarios: 6\/6/);
assert.match(commercialCoreAudit, /builtin_vector_method/);

assert.equal(directComparison.summary.totalCoreScenarios, 6);
assert.equal(directComparison.finalGodotJsPerformanceClaimAllowed, true);
assert.deepEqual(directComparison.blockers, []);
for (const scenario of coreScenarios) {
  assert.ok(
    directComparison.scenarios.some((item) => item.name === scenario),
    `GodotJS direct comparison report missing scenario: ${scenario}`,
  );
}

assert.equal(commercialBenchmark.externalPerformanceClaimAllowed, true);
assert.equal(commercialBenchmark.hasFixtureSample, false);
assert.deepEqual(commercialBenchmark.blockers, []);
for (const scenario of coreScenarios) {
  assert.ok(
    commercialBenchmark.scenarios.some((item) => item.name === scenario && item.comparable === true),
    `commercial benchmark report missing comparable scenario: ${scenario}`,
  );
}

console.log("Final commercial manual acceptance guide regression passed.");

function readText(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8").replace(/^\uFEFF/, "");
}

function readJson(relativePath) {
  return JSON.parse(readText(relativePath));
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
