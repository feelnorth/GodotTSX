#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const childProcess = require("node:child_process");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const runnerSource = read("tests/run-godot-native-runtime-soak-validation.cjs");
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

const reportTool = read(reportToolPath);
assert.match(reportTool, /runtime_soak_validation_passed/);
assert.match(reportTool, /avgDispatchMs/);
assert.match(reportTool, /peakMemory/);
assert.match(reportTool, /dispatcherBackend/);
assert.match(reportTool, /sourceCommit/);
assert.match(reportTool, /finalCommercialClaimAllowed:\s*false/);
assert.match(reportTool, /legacyPathDoesNotMeanPapiHotPath/);
assert.match(reportTool, /notComparableToPuertsUntilSameDeviceBenchmark/);
assert.match(reportTool, /withUtf8Bom/);
assert.match(reportTool, /--check/);
assert.match(reportTool, /# 原生 typed binding soak 性能报告/);
assert.doesNotMatch(reportTool, /EXPECTED_DISPATCHER_BACKEND\s*=\s*"native-cpp"/);
assert.doesNotMatch(reportTool, /assert\.equal\(\s*dispatcherBackend,\s*"native-cpp"/);

assert.match(runnerSource, /writeNativePapiPerformanceReport/);
assert.match(runnerSource, /native-papi-performance\/report-writer\.cjs/);
assert.match(runnerSource, /runtime_soak_validation_passed/);
assert.doesNotMatch(runnerSource, /Native PAPI performance report generated|Godot native runtime soak validation passed/i);

const reportJsonAbsolute = path.join(root, reportJsonPath);
if (fs.existsSync(reportJsonAbsolute)) {
  const report = readJson(reportJsonPath);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "native-typed-binding-soak-performance-report");
  assert.equal(report.compatibilityPath, "native-papi-performance");
  assert.equal(report.dispatcherBackend, "native-typed-binding");
  assert.equal(report.runtimeBackend, "quickjs-ng");
  assert.equal(report.finalCommercialClaimAllowed, false);
  assert.equal(report.commercialUse.claimScope, "typed-binding-soak-baseline");
  assert.equal(report.commercialUse.notComparableToPuertsUntilSameDeviceBenchmark, true);
  assert.equal(report.commercialUse.legacyPathDoesNotMeanPapiHotPath, true);
  assert.equal(report.sourceAudit.sourceCommit, gitHead());
  assert.ok(report.metrics.dispatchCount >= 2000);
  assert.ok(report.metrics.sampleCount >= 20);
  assert.ok(Number.isFinite(report.metrics.avgDispatchMs));
  assert.ok(report.metrics.avgDispatchMs >= 0);
  assert.ok(report.metrics.peakMemory > 0);
}

const reportMarkdownAbsolute = path.join(root, reportMarkdownPath);
if (fs.existsSync(reportMarkdownAbsolute)) {
  const markdown = read(reportMarkdownPath);
  assert.match(markdown, /# 原生 typed binding soak 性能报告/);
  assert.match(markdown, /dispatcherBackend \| native-typed-binding/);
  assert.doesNotMatch(markdown, /dispatcherBackend=native-cpp|PAPI dispatch/);
}

console.log("原生 typed binding soak 兼容性能报告回归门禁通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}
