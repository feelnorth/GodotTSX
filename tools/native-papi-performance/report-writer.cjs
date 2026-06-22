#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const REPORT_DIR = path.join(root, ".generated-checks", "native-papi-performance");
const REPORT_JSON_PATH = path.join(REPORT_DIR, "native-papi-performance-report.json");
const REPORT_MARKDOWN_PATH = path.join(REPORT_DIR, "native-papi-performance-report.md");
const REPORT_JSON_RELATIVE = ".generated-checks/native-papi-performance/native-papi-performance-report.json";
const REPORT_MARKDOWN_RELATIVE = ".generated-checks/native-papi-performance/native-papi-performance-report.md";
const EXPECTED_DISPATCHER_BACKEND = "native-typed-binding";

function writeNativePapiPerformanceReport(options) {
  const report = createNativePapiPerformanceReport(options);
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(REPORT_MARKDOWN_PATH, withUtf8Bom(renderMarkdown(report)), "utf8");
  return report;
}

function createNativePapiPerformanceReport(options = {}) {
  const output = String(options.output || "");
  const metrics = parseSoakOutput(output);
  const command = options.command || {};
  const env = options.env || {};
  return {
    schemaVersion: 1,
    kind: "native-typed-binding-soak-performance-report",
    generatedBy: "tools/native-papi-performance/report-writer.cjs",
    compatibilityPath: "native-papi-performance",
    generatedAt: new Date().toISOString(),
    sourceAudit: {
      sourceCommit: options.sourceCommit || gitHead(),
      reportMustMatchHead: true,
    },
    platform: process.platform,
    runtimeKind: "embedded-js",
    runtimeBackend: "quickjs-ng",
    dispatcherBackend: metrics.dispatcherBackend,
    finalCommercialClaimAllowed: false,
    commercialUse: {
      claimScope: "typed-binding-soak-baseline",
      notComparableToPuertsUntilSameDeviceBenchmark: true,
      legacyPathDoesNotMeanPapiHotPath: true,
    },
    commercialBoundary:
      "该兼容报告只证明当前平台 native-typed-binding soak 性能基线，不替代 iOS/macOS、JavaScriptCore 或完整最终商业闭合证据。",
    command: {
      executable: command.executable || "",
      args: Array.isArray(command.args) ? command.args : [],
      cwd: command.cwd || root,
      timeoutMs: Number(command.timeoutMs || 0),
    },
    environment: {
      JSBRADGE_SOAK_DISPATCH_COUNT: String(env.JSBRADGE_SOAK_DISPATCH_COUNT || metrics.dispatchCount),
      JSBRADGE_SOAK_SAMPLE_INTERVAL: String(env.JSBRADGE_SOAK_SAMPLE_INTERVAL || ""),
      JSBRADGE_SOAK_MIN_SAMPLES: String(env.JSBRADGE_SOAK_MIN_SAMPLES || metrics.sampleCount),
      JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS: String(env.JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS || "0"),
      JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES: String(env.JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES || "0"),
    },
    metrics,
    rawEvidence: {
      matchedLine: metrics.matchedLine,
    },
  };
}

function parseSoakOutput(output) {
  const match = output.match(
    /runtime_soak_validation_passed\s+samples=(\d+)\s+dispatch=(\d+)\s+avgDispatchMs=([0-9]+(?:\.[0-9]+)?)\s+peakMemory=(\d+)\s+dispatcherBackend=([A-Za-z0-9_-]+)/,
  );
  assert.ok(match, "Godot soak 输出必须包含 runtime_soak_validation_passed 指标。");
  const dispatcherBackend = match[5];
  assert.equal(
    dispatcherBackend,
    EXPECTED_DISPATCHER_BACKEND,
    `原生 soak 性能报告必须使用 dispatcherBackend=${EXPECTED_DISPATCHER_BACKEND}。`,
  );
  return {
    sampleCount: Number(match[1]),
    dispatchCount: Number(match[2]),
    avgDispatchMs: Number(match[3]),
    peakMemory: Number(match[4]),
    dispatcherBackend,
    matchedLine: match[0],
  };
}

function assertNativePapiPerformanceReportFresh() {
  assert.ok(fs.existsSync(REPORT_JSON_PATH), `缺少原生 typed binding soak 性能报告：${REPORT_JSON_RELATIVE}`);
  assert.ok(fs.existsSync(REPORT_MARKDOWN_PATH), `缺少原生 typed binding soak 性能报告：${REPORT_MARKDOWN_RELATIVE}`);
  const report = JSON.parse(fs.readFileSync(REPORT_JSON_PATH, "utf8"));
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.kind, "native-typed-binding-soak-performance-report");
  assert.equal(report.compatibilityPath, "native-papi-performance");
  assert.equal(report.runtimeKind, "embedded-js");
  assert.equal(report.runtimeBackend, "quickjs-ng");
  assert.equal(report.dispatcherBackend, EXPECTED_DISPATCHER_BACKEND);
  assert.equal(report.finalCommercialClaimAllowed, false);
  assert.equal(report.commercialUse?.claimScope, "typed-binding-soak-baseline");
  assert.equal(report.commercialUse?.notComparableToPuertsUntilSameDeviceBenchmark, true);
  assert.equal(report.commercialUse?.legacyPathDoesNotMeanPapiHotPath, true);
  assert.equal(report.sourceAudit.sourceCommit, gitHead(), "原生 typed binding soak 性能报告必须绑定当前 HEAD。");
  assert.ok(report.metrics.dispatchCount >= 2000, "原生 typed binding soak 性能报告 dispatchCount 不足。");
  assert.ok(report.metrics.sampleCount >= 20, "原生 typed binding soak 性能报告 sampleCount 不足。");
  assert.ok(Number.isFinite(report.metrics.avgDispatchMs), "原生 typed binding soak 性能报告缺少 avgDispatchMs。");
  assert.ok(report.metrics.avgDispatchMs >= 0, "原生 typed binding soak 性能报告 avgDispatchMs 无效。");
  assert.ok(report.metrics.peakMemory > 0, "原生 typed binding soak 性能报告缺少 peakMemory。");
  const markdown = fs.readFileSync(REPORT_MARKDOWN_PATH, "utf8");
  assert.match(markdown, /# 原生 typed binding soak 性能报告/);
  assert.match(markdown, /avgDispatchMs/);
  assert.match(markdown, /peakMemory/);
  assert.match(markdown, /dispatcherBackend=native-typed-binding/);
  assert.doesNotMatch(markdown, /dispatcherBackend=native-cpp|PAPI dispatch/);
  console.log("原生 typed binding soak 性能报告已是最新。");
}

function renderMarkdown(report) {
  return [
    "# 原生 typed binding soak 性能报告",
    "",
    `生成时间：${report.generatedAt}`,
    `提交：${report.sourceAudit.sourceCommit}`,
    "",
    "## 结论",
    "",
    "- 当前报告证明 Windows/Godot headless 环境中 `native-typed-binding` dispatch 的性能基线。",
    "- 文件路径仍保留 `native-papi-performance` 只是历史兼容名，不代表商业热路径保留 PAPI。",
    "- 本报告不能用于声明同机超过 Puerts/GodotJS，也不替代 iOS/macOS、JavaScriptCore 或最终商业闭合证据。",
    "",
    "## 指标",
    "",
    "| 指标 | 值 |",
    "| --- | --- |",
    `| dispatcherBackend | ${report.dispatcherBackend} |`,
    `| runtimeBackend | ${report.runtimeBackend} |`,
    `| dispatchCount | ${report.metrics.dispatchCount} |`,
    `| sampleCount | ${report.metrics.sampleCount} |`,
    `| avgDispatchMs | ${report.metrics.avgDispatchMs} |`,
    `| peakMemory | ${report.metrics.peakMemory} |`,
    "",
    "## 原始证据",
    "",
    "```text",
    report.rawEvidence.matchedLine,
    "```",
    "",
  ].join("\n");
}

function gitHead() {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

if (require.main === module) {
  if (process.argv.includes("--check")) {
    assertNativePapiPerformanceReportFresh();
  } else {
    throw new Error("请通过 npm run generate:native-papi-performance-report 运行 Godot soak 并生成报告。");
  }
}

module.exports = {
  REPORT_JSON_RELATIVE,
  REPORT_MARKDOWN_RELATIVE,
  assertNativePapiPerformanceReportFresh,
  createNativePapiPerformanceReport,
  parseSoakOutput,
  writeNativePapiPerformanceReport,
};
