#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const boundary = readJson("docs/project/commercial-acceptance-boundary.json");
const boundaryMarkdown = read("docs/project/commercial-acceptance-boundary.md");
const highPerformanceGate = read("tests/commercial-high-performance-path-gates-regression.cjs");
const puertsAuditReport = read("docs/project/current-commercial-puerts-audit-report.md");

const reportJsonPath = ".generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json";
const reportMarkdownPath = ".generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.md";
const reportToolPath = "tools/web-wasm-papi-performance/report-writer.cjs";

assert.equal(
  packageJson.scripts["generate:web-wasm-papi-performance-report"],
  "npm run test:wechat-minigame-package && npm run test:douyin-minigame-package && node tools/web-wasm-papi-performance/report-writer.cjs",
);
assert.equal(
  packageJson.scripts["test:web-wasm-papi-performance-report"],
  "npm run generate:web-wasm-papi-performance-report && node tools/web-wasm-papi-performance/report-writer.cjs --check && node tests/web-wasm-papi-performance-report-regression.cjs",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:web-wasm-papi-performance-report/,
  "Commercial gate must generate and verify the web-wasm-cpp PAPI performance report.",
);
assert.match(
  highPerformanceGate,
  /test:web-wasm-papi-performance-report/,
  "High performance path gate must include the web-wasm-cpp PAPI performance report.",
);

assert.ok(fs.existsSync(path.join(root, reportToolPath)), "web-wasm PAPI performance report writer is missing.");
const reportTool = read(reportToolPath);
for (const requiredToken of [
  "web-wasm-cpp",
  "wechat-jsvm",
  "douyin-jsvm",
  "papi.node.get",
  "BasketballController",
  "elapsedMs",
  "sourceCommit",
  "finalCommercialClaimAllowed: false",
  "commercialUse",
  "notComparableToPuertsUntilSameDeviceBenchmark",
  "--check",
  "withUtf8Bom",
]) {
  assert.match(reportTool, new RegExp(escapeRegExp(requiredToken)), `Report tool must contain ${requiredToken}.`);
}
assert.doesNotMatch(
  reportTool,
  /sourceAudit must match HEAD|PAPI smoke operation count must be positive/i,
  "web-wasm-cpp PAPI 性能报告工具的用户可见诊断必须使用中文。",
);

const selfSource = read("tests/web-wasm-papi-performance-report-regression.cjs");
const englishCompletionPattern = new RegExp(["Web/WASM PAPI", "performance report regression passed"].join("\\s+"), "i");
assert.doesNotMatch(
  selfSource,
  englishCompletionPattern,
  "web-wasm-cpp PAPI 性能报告回归门禁的完成输出必须使用中文。",
);

assert.equal(boundary.sourceEvidence.webWasmPapiPerformance.report, reportJsonPath);
assert.equal(boundary.sourceEvidence.webWasmPapiPerformance.markdown, reportMarkdownPath);
assert.equal(boundary.sourceEvidence.webWasmPapiPerformance.gate, "test:web-wasm-papi-performance-report");
assert.ok(
  boundary.automaticGates.some(gate =>
    gate.script === "test:web-wasm-papi-performance-report" &&
    String(gate.evidence).includes("web-wasm-cpp") &&
    String(gate.evidence).includes("wechat-jsvm") &&
    String(gate.evidence).includes("douyin-jsvm") &&
    String(gate.evidence).includes("elapsedMs")),
  "Commercial boundary must list the web-wasm-cpp PAPI performance report as high performance path evidence.",
);
assert.match(boundaryMarkdown, /npm run test:web-wasm-papi-performance-report/);
assert.match(boundaryMarkdown, /web-wasm-cpp PAPI 性能报告/);
assert.match(boundaryMarkdown, /elapsedMs/);

assert.match(puertsAuditReport, new RegExp(escapeRegExp(reportJsonPath)));
assert.match(puertsAuditReport, /web-wasm-cpp PAPI 性能报告/);
assert.match(puertsAuditReport, /微信\/抖音/);
assert.match(puertsAuditReport, /不替代真机 FPS/);

const reportJsonAbsolute = path.join(root, reportJsonPath);
if (fs.existsSync(reportJsonAbsolute)) {
  const report = readJson(reportJsonPath);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "web-wasm-papi-performance-report");
  assert.equal(report.dispatcherBackend, "web-wasm-cpp");
  assert.equal(report.runtimeKind, "minigame-host");
  assert.equal(report.finalCommercialClaimAllowed, false);
  assert.equal(report.commercialUse.claimScope, "baseline-performance-evidence");
  assert.equal(report.commercialUse.notComparableToPuertsUntilSameDeviceBenchmark, true);
  assert.equal(report.sourceAudit.sourceCommit, gitHead());
  assert.equal(report.platforms.wechat.runtimeBackend, "wechat-jsvm");
  assert.equal(report.platforms.douyin.runtimeBackend, "douyin-jsvm");
  for (const platform of ["wechat", "douyin"]) {
    const item = report.platforms[platform];
    assert.equal(item.dispatcherBackend, "web-wasm-cpp");
    assert.equal(item.requiredSmoke.op, "papi.node.get");
    assert.equal(item.requiredSmoke.target, "BasketballController");
    assert.equal(item.requiredSmoke.result, "ok");
    assert.ok(item.metrics.smokeOperationCount > 0);
    assert.equal(item.metrics.elapsedMsFieldInstrumented, true);
    assert.ok(
      item.metrics.elapsedMs === null || (Number.isFinite(item.metrics.elapsedMs) && item.metrics.elapsedMs >= 0),
      "elapsedMs must be null without runtime observation, or a non-negative measured value.",
    );
    assert.ok(item.metrics.dispatcherWasmBytes > 0);
    assert.ok(item.sourceAudit.sourceCommit === gitHead());
  }
}

console.log("web-wasm-cpp PAPI 性能报告回归门禁通过。");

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
