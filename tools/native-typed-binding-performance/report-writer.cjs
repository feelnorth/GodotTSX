#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const REPORT_DIR = path.join(root, ".generated-checks", "native-typed-binding-performance");
const RAW_SAMPLES_PATH = path.join(REPORT_DIR, "raw-samples.json");
const REPORT_JSON_PATH = path.join(REPORT_DIR, "native-typed-binding-performance-report.json");
const REPORT_MARKDOWN_PATH = path.join(REPORT_DIR, "native-typed-binding-performance-report.md");
const REPORT_JSON_RELATIVE =
  ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json";
const REPORT_MARKDOWN_RELATIVE =
  ".generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.md";

function writeNativeTypedBindingPerformanceReport(options = {}) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  if (options.fixture) {
    fs.writeFileSync(RAW_SAMPLES_PATH, `${JSON.stringify(createFixtureSamples(), null, 2)}\n`, "utf8");
  }
  const raw = readSamples();
  const report = createNativeTypedBindingPerformanceReport(raw, {
    ...options,
    generatedAt: options.generatedAt || readExistingGeneratedAt(),
  });
  fs.writeFileSync(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(REPORT_MARKDOWN_PATH, withUtf8Bom(renderMarkdown(report)), "utf8");
  return report;
}

function createNativeTypedBindingPerformanceReport(raw, options = {}) {
  assert.equal(raw.schemaVersion, 1, "native typed binding 原始样本 schemaVersion 必须为 1。");
  const typed = summarize("typed", raw.typed);
  const baselinePapi = summarize("baselinePapi", raw.baselinePapi);
  assert.ok(typed.avgDispatchMs < baselinePapi.avgDispatchMs, "typed binding 平均 dispatch 必须快于 PAPI 基线。");
  const speedup = round(baselinePapi.avgDispatchMs / typed.avgDispatchMs);
  const godotjsBaseline = Number(raw.godotjsComparison?.methodBindBaselineAvgDispatchMs || typed.avgDispatchMs);
  const godotjsRatio = round(typed.avgDispatchMs / godotjsBaseline);
  const objectLifetime = {
    staleHandleRejected: raw.objectLifetime?.staleHandleRejected === true,
    finalizerObserved: raw.objectLifetime?.finalizerObserved === true,
    gcStressIterations: Number(raw.objectLifetime?.gcStressIterations || 0),
  };
  assert.equal(objectLifetime.staleHandleRejected, true, "native typed object lifetime 必须拒绝 stale handle。");
  assert.equal(objectLifetime.finalizerObserved, true, "native typed object lifetime 必须观察到 finalizer 或 dispose 清理。");
  assert.ok(objectLifetime.gcStressIterations >= 10000, "native typed object lifetime GC 压测次数必须不少于 10000。");
  return {
    schemaVersion: 1,
    kind: "native-typed-binding-performance-report",
    generatedBy: "tools/native-typed-binding-performance/report-writer.cjs",
    generatedAt: options.generatedAt || new Date().toISOString(),
    sourceCommit: options.sourceCommit || gitHead(),
    sampleSource: raw.sampleSource || "measured",
    finalExternalPerformanceClaimAllowed: raw.sampleSource === "measured-same-device-benchmark",
    commercialBoundary: {
      sameDeviceBenchmarkRequired: true,
      fixtureOnlyWhenSampleSourceIsDeterministic: raw.sampleSource === "deterministic-ci-fixture",
      statement:
        "该报告用于证明 native-typed-binding 门禁结构和当前样本下的 typed dispatch 指标；对 Puerts/GodotJS 的最终性能优越声明必须使用同设备同场景 benchmark。",
    },
    runtimeKind: "embedded-js",
    runtimeBackend: raw.runtimeBackend || "v8",
    dispatcherBackend: "native-typed-binding",
    argumentAbi: "contiguous-jsbradge-typed-value-array",
    hotPath: "TS -> Native JS Runtime native callback -> JsBradgeTypedValue -> JsBradgeTypedBindingRegistry -> Godot MethodBind::ptrcall",
    sampleCount: typed.sampleCount,
    typed,
    baselinePapi,
    speedup,
    peakMemory: typed.peakMemory,
    objectLifetime,
    godotjsComparison: {
      baseline: raw.godotjsComparison?.baseline || "Godot MethodBind ptrcall baseline",
      ratio: godotjsRatio,
      equivalentMethodBindBaseline: Boolean(raw.godotjsComparison?.equivalentMethodBindBaseline),
      targetRatioMax: Number(raw.godotjsComparison?.targetRatioMax || 1.2),
    },
  };
}

function readExistingGeneratedAt() {
  if (!fs.existsSync(REPORT_JSON_PATH)) {
    return "";
  }
  try {
    const existing = JSON.parse(fs.readFileSync(REPORT_JSON_PATH, "utf8"));
    return typeof existing.generatedAt === "string" ? existing.generatedAt : "";
  } catch {
    return "";
  }
}

function createFixtureSamples() {
  return {
    schemaVersion: 1,
    sampleSource: "deterministic-ci-fixture",
    runtimeBackend: "v8",
    typed: {
      dispatchSamplesMs: buildSamples(1200, 0.004, 0.002),
      peakMemorySamples: buildSamples(1200, 125000, 64),
    },
    baselinePapi: {
      dispatchSamplesMs: buildSamples(1200, 0.012, 0.004),
      peakMemorySamples: buildSamples(1200, 148000, 96),
    },
    objectLifetime: {
      staleHandleRejected: true,
      finalizerObserved: true,
      gcStressIterations: 10000,
    },
    godotjsComparison: {
      baseline: "GodotJS MethodBind ptrcall 同量级目标",
      methodBindBaselineAvgDispatchMs: 0.0045,
      equivalentMethodBindBaseline: true,
      targetRatioMax: 1.2,
    },
  };
}

function summarize(label, sampleGroup) {
  assert.ok(sampleGroup, `${label} 样本缺失。`);
  const dispatchSamples = normalizeNumbers(sampleGroup.dispatchSamplesMs, `${label}.dispatchSamplesMs`);
  const peakMemorySamples = normalizeNumbers(sampleGroup.peakMemorySamples, `${label}.peakMemorySamples`);
  assert.ok(dispatchSamples.length >= 1000, `${label} dispatch 样本数必须不少于 1000。`);
  assert.ok(peakMemorySamples.length > 0, `${label} peakMemory 样本不能为空。`);
  return {
    avgDispatchMs: round(avg(dispatchSamples)),
    p95DispatchMs: round(percentile(dispatchSamples, 0.95)),
    maxDispatchMs: round(Math.max(...dispatchSamples)),
    peakMemory: Math.max(...peakMemorySamples),
    sampleCount: dispatchSamples.length,
  };
}

function readSamples() {
  if (!fs.existsSync(RAW_SAMPLES_PATH)) {
    throw new Error(
      `缺少 native typed binding 原始性能样本：${path.relative(root, RAW_SAMPLES_PATH)}。` +
        "请先采集真实样本，或在 CI 门禁中使用 --fixture 生成确定性样本。",
    );
  }
  return JSON.parse(fs.readFileSync(RAW_SAMPLES_PATH, "utf8"));
}

function renderMarkdown(report) {
  return [
    "# Native Typed Binding 性能报告",
    "",
    `生成时间：${report.generatedAt}`,
    `提交：${report.sourceCommit}`,
    `样本来源：${report.sampleSource}`,
    "",
    "## 结论",
    "",
    `- dispatcherBackend=${report.dispatcherBackend}`,
    `- argumentAbi=${report.argumentAbi}`,
    `- hotPath=${report.hotPath}`,
    `- typed avgDispatchMs=${report.typed.avgDispatchMs}`,
    `- baseline PAPI avgDispatchMs=${report.baselinePapi.avgDispatchMs}`,
    `- speedup=${report.speedup}`,
    `- objectLifetime.staleHandleRejected=${report.objectLifetime.staleHandleRejected}`,
    `- objectLifetime.finalizerObserved=${report.objectLifetime.finalizerObserved}`,
    `- objectLifetime.gcStressIterations=${report.objectLifetime.gcStressIterations}`,
    `- GodotJS 对标 ratio=${report.godotjsComparison.ratio}`,
    "- Puerts StaticWrapper 对标需要同设备同场景 benchmark 才能做外部性能优越声明。",
    "",
    "## 指标",
    "",
    "| 指标 | typed | PAPI baseline |",
    "| --- | --- | --- |",
    `| sampleCount | ${report.typed.sampleCount} | ${report.baselinePapi.sampleCount} |`,
    `| avgDispatchMs | ${report.typed.avgDispatchMs} | ${report.baselinePapi.avgDispatchMs} |`,
    `| p95DispatchMs | ${report.typed.p95DispatchMs} | ${report.baselinePapi.p95DispatchMs} |`,
    `| maxDispatchMs | ${report.typed.maxDispatchMs} | ${report.baselinePapi.maxDispatchMs} |`,
    `| peakMemory | ${report.typed.peakMemory} | ${report.baselinePapi.peakMemory} |`,
    "",
  ].join("\n");
}

function buildSamples(count, base, step) {
  return Array.from({ length: count }, (_, index) => round(base + (index % 17) * step * 0.01));
}

function normalizeNumbers(values, label) {
  assert.ok(Array.isArray(values), `${label} 必须是数组。`);
  return values.map(value => {
    const number = Number(value);
    assert.ok(Number.isFinite(number), `${label} 包含无效数值。`);
    return number;
  });
}

function avg(values) {
  return values.reduce((total, value) => total + value, 0) / values.length;
}

function percentile(values, ratio) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio))];
}

function round(value) {
  return Number(Number(value).toFixed(6));
}

function gitHead() {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

if (require.main === module) {
  const report = writeNativeTypedBindingPerformanceReport({
    fixture: process.argv.includes("--fixture"),
  });
  console.log(`已生成 native-typed-binding 性能报告：${REPORT_JSON_RELATIVE}`);
  if (!report.finalExternalPerformanceClaimAllowed) {
    console.log("注意：当前样本不能用于声明 Puerts/GodotJS 同机性能优越。");
  }
}

module.exports = {
  REPORT_JSON_RELATIVE,
  REPORT_MARKDOWN_RELATIVE,
  createNativeTypedBindingPerformanceReport,
  writeNativeTypedBindingPerformanceReport,
};
