#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const runnerSource = read("tests/run-godot-native-runtime-soak-validation.cjs");
const boundary = readJson("docs/project/commercial-acceptance-boundary.json");
const boundaryMarkdown = read("docs/project/commercial-acceptance-boundary.md");
const puertsAuditReport = read("docs/project/current-commercial-puerts-audit-report.md");

const reportJsonPath = ".generated-checks/native-papi-performance/native-papi-performance-report.json";
const reportMarkdownPath = ".generated-checks/native-papi-performance/native-papi-performance-report.md";
const reportToolPath = "tools/native-papi-performance/report-writer.cjs";

assert.equal(
  packageJson.scripts["generate:native-papi-performance-report"],
  "npm run test:godot-native-runtime-soak",
);
assert.equal(
  packageJson.scripts["test:native-papi-performance-report"],
  "npm run generate:native-papi-performance-report && node tools/native-papi-performance/report-writer.cjs --check && node tests/native-papi-performance-report-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:native-papi-performance-report/,
  "商业总门禁必须生成并校验 native-cpp PAPI 性能报告。",
);
assert.match(
  packageJson.scripts["test:commercial-high-performance-path-gates"],
  /commercial-high-performance-path-gates-regression\.cjs/,
);

assert.ok(fs.existsSync(path.join(root, reportToolPath)), "native PAPI performance report writer is missing.");
const reportTool = read(reportToolPath);
assert.match(reportTool, /runtime_soak_validation_passed/, "报告工具必须从真实 Godot soak 输出解析证据。");
assert.match(reportTool, /avgDispatchMs/, "报告工具必须记录平均 dispatch 耗时。");
assert.match(reportTool, /peakMemory/, "报告工具必须记录峰值内存。");
assert.match(reportTool, /dispatcherBackend/, "报告工具必须记录 dispatcherBackend。");
assert.match(reportTool, /sourceCommit/, "报告工具必须绑定当前提交。");
assert.match(reportTool, /finalCommercialClaimAllowed:\s*false/, "性能报告不能被误用为最终商业闭合声明。");
assert.match(reportTool, /commercialUse/, "原生性能报告必须声明商业使用边界。");
assert.match(reportTool, /notComparableToPuertsUntilSameDeviceBenchmark/, "原生性能报告不能被误用为 Puerts 同机性能对比。");
assert.match(reportTool, /withUtf8Bom/, "中文 Markdown 报告必须带 UTF-8 BOM。");
assert.match(reportTool, /--check/, "报告工具必须支持新鲜度检查。");
assert.doesNotMatch(reportTool, /# Native PAPI 性能报告/);
assert.doesNotMatch(reportTool, /Godot soak output must|native PAPI performance report must/i);
assert.doesNotMatch(reportTool, /缺少 native PAPI 性能报告|native PAPI 性能报告已是最新/);
assert.match(reportTool, /# 原生 PAPI 性能报告/);

assert.match(runnerSource, /writeNativePapiPerformanceReport/);
assert.match(runnerSource, /native-papi-performance\/report-writer\.cjs/);
assert.match(runnerSource, /runtime_soak_validation_passed/);
assert.doesNotMatch(runnerSource, /Native PAPI performance report generated|Godot native runtime soak validation passed|Godot executable not found/i);

assert.equal(boundary.sourceEvidence.nativePapiPerformance.report, reportJsonPath);
assert.equal(boundary.sourceEvidence.nativePapiPerformance.markdown, reportMarkdownPath);
assert.equal(boundary.sourceEvidence.nativePapiPerformance.gate, "test:native-papi-performance-report");
assert.ok(
  boundary.automaticGates.some(gate =>
    gate.script === "test:native-papi-performance-report" &&
    String(gate.evidence).includes("avgDispatchMs") &&
    String(gate.evidence).includes("peakMemory") &&
    String(gate.evidence).includes("dispatcherBackend=native-cpp")),
  "商业验收边界必须把 native PAPI 性能报告列为高性能路径证据。",
);
assert.match(boundaryMarkdown, /npm run test:native-papi-performance-report/);
assert.match(boundaryMarkdown, /avgDispatchMs/);
assert.match(boundaryMarkdown, /peakMemory/);

assert.match(puertsAuditReport, new RegExp(escapeRegExp(reportJsonPath)));
assert.match(puertsAuditReport, /native-cpp PAPI 性能报告/);
assert.doesNotMatch(
  puertsAuditReport,
  /runtime_soak_validation_passed samples=20 dispatch=2000 avgDispatchMs=0\.592 peakMemory=146962 dispatcherBackend=native-cpp/,
  "Puerts 对比审计不能继续固化旧的单次性能数值，必须引用新鲜性能报告。",
);

const reportJsonAbsolute = path.join(root, reportJsonPath);
if (fs.existsSync(reportJsonAbsolute)) {
  const report = readJson(reportJsonPath);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "native-papi-performance-report");
  assert.equal(report.dispatcherBackend, "native-cpp");
  assert.equal(report.runtimeBackend, "quickjs-ng");
  assert.equal(report.finalCommercialClaimAllowed, false);
  assert.equal(report.commercialUse.claimScope, "baseline-performance-evidence");
  assert.equal(report.commercialUse.notComparableToPuertsUntilSameDeviceBenchmark, true);
  assert.equal(report.sourceAudit.sourceCommit, gitHead());
  assert.ok(report.metrics.dispatchCount >= 2000);
  assert.ok(report.metrics.sampleCount >= 20);
  assert.ok(Number.isFinite(report.metrics.avgDispatchMs));
  assert.ok(report.metrics.avgDispatchMs >= 0);
  assert.ok(report.metrics.peakMemory > 0);
}

console.log("原生 PAPI 性能报告回归门禁通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function gitHead() {
  return require("node:child_process")
    .spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" })
    .stdout.trim();
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
