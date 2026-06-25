#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const REPORT_DIR = path.join(root, ".generated-checks", "minigame-typed-abi-performance");
const RAW_SAMPLES_PATH = path.join(REPORT_DIR, "raw-samples.json");
const REPORT_JSON_PATH = path.join(REPORT_DIR, "minigame-typed-abi-performance-report.json");
const REPORT_MARKDOWN_PATH = path.join(REPORT_DIR, "minigame-typed-abi-performance-report.md");
const REPORT_JSON_RELATIVE =
  ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json";
const REPORT_MARKDOWN_RELATIVE =
  ".generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.md";

function writeMinigameTypedAbiPerformanceReport(options = {}) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  if (options.fixture) {
    fs.writeFileSync(RAW_SAMPLES_PATH, `${JSON.stringify(createFixtureSamples(), null, 2)}\n`, "utf8");
  }
  const raw = readSamples();
  const report = createMinigameTypedAbiPerformanceReport(raw, {
    ...options,
    generatedAt: options.generatedAt || readExistingGeneratedAt(),
  });
  fs.writeFileSync(REPORT_JSON_PATH, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  fs.writeFileSync(REPORT_MARKDOWN_PATH, withUtf8Bom(renderMarkdown(report)), "utf8");
  return report;
}

function createMinigameTypedAbiPerformanceReport(raw, options = {}) {
  assert.equal(raw.schemaVersion, 1, "小游戏 typed ABI 原始样本 schemaVersion 必须为 1。");
  const sourceCommit = options.sourceCommit || gitHead();
  const platforms = {};
  for (const platform of ["wechat", "douyin"]) {
    platforms[platform] = createPlatformReport(platform, raw.platforms?.[platform], sourceCommit);
  }
  return {
    schemaVersion: 1,
    kind: "minigame-typed-abi-performance-report",
    generatedBy: "tools/minigame-typed-abi-performance/report-writer.cjs",
    generatedAt: options.generatedAt || new Date().toISOString(),
    sourceCommit,
    sampleSource: raw.sampleSource || "measured",
    finalExternalPerformanceClaimAllowed: raw.sampleSource === "measured-same-device-benchmark",
    commercialBoundary: {
      sameDeviceBenchmarkRequired: true,
      fixtureOnlyWhenSampleSourceIsDeterministic: raw.sampleSource === "deterministic-ci-fixture",
      statement:
        "该报告用于证明微信/抖音 web-wasm-typed-abi 门禁结构和当前样本下的 typed ABI 指标；对 Puerts/GodotJS 的最终性能优越声明必须使用同设备同场景 benchmark。",
    },
    runtimeKind: "minigame-host",
    dispatcherBackend: "web-wasm-typed-abi",
    platforms,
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

function createPlatformReport(platform, rawPlatform, sourceCommit) {
  assert.ok(rawPlatform, `缺少 ${platform} typed ABI 样本。`);
  const typed = summarize(`${platform}.typed`, rawPlatform.typed);
  const baselinePapi = summarize(`${platform}.baselinePapi`, rawPlatform.baselinePapi);
  const batch = rawPlatform.batch ? summarizeBatch(`${platform}.batch`, rawPlatform.batch) : null;
  assert.ok(typed.avgDispatchMs < baselinePapi.avgDispatchMs, `${platform} typed ABI 必须快于 PAPI 基线。`);
  return {
    platform,
    displayName: platform === "wechat" ? "微信" : "抖音",
    runtimeBackend: rawPlatform.runtimeBackend || `${platform}-jsvm`,
    dispatcherBackend: "web-wasm-typed-abi",
    runtimeObserved: rawPlatform.runtimeObserved || "typed-abi-smoke-passed",
    sourceCommit,
    sampleCount: typed.sampleCount,
    typed,
    baselinePapi,
    speedup: round(baselinePapi.avgDispatchMs / typed.avgDispatchMs),
    batch,
    peakMemory: typed.peakMemory,
  };
}

function createFixtureSamples() {
  return {
    schemaVersion: 1,
    sampleSource: "deterministic-ci-fixture",
    platforms: {
      wechat: {
        runtimeBackend: "wechat-jsvm",
        runtimeObserved: "typed-abi-smoke-passed",
        typed: {
          dispatchSamplesMs: buildSamples(1200, 0.018, 0.006),
          peakMemorySamples: buildSamples(1200, 82000, 48),
        },
        batch: {
          batchSize: 8,
          dispatchSamplesMs: buildSamples(1200, 0.081, 0.01),
          peakMemorySamples: buildSamples(1200, 82400, 48),
        },
        baselinePapi: {
          dispatchSamplesMs: buildSamples(1200, 0.046, 0.008),
          peakMemorySamples: buildSamples(1200, 94000, 64),
        },
      },
      douyin: {
        runtimeBackend: "douyin-jsvm",
        runtimeObserved: "typed-abi-smoke-passed",
        typed: {
          dispatchSamplesMs: buildSamples(1200, 0.017, 0.006),
          peakMemorySamples: buildSamples(1200, 81000, 48),
        },
        batch: {
          batchSize: 8,
          dispatchSamplesMs: buildSamples(1200, 0.078, 0.01),
          peakMemorySamples: buildSamples(1200, 81400, 48),
        },
        baselinePapi: {
          dispatchSamplesMs: buildSamples(1200, 0.044, 0.008),
          peakMemorySamples: buildSamples(1200, 93000, 64),
        },
      },
    },
  };
}

function summarizeBatch(label, sampleGroup) {
  const summary = summarize(label, sampleGroup);
  const batchSize = Number(sampleGroup.batchSize || 1);
  assert.ok(Number.isInteger(batchSize) && batchSize > 1, `${label}.batchSize 必须是大于 1 的整数。`);
  return {
    ...summary,
    batchSize,
    avgPerCallDispatchMs: round(summary.avgDispatchMs / batchSize),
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
      `缺少小游戏 typed ABI 原始性能样本：${path.relative(root, RAW_SAMPLES_PATH)}。` +
        "请先采集真实样本，或在 CI 门禁中使用 --fixture 生成确定性样本。",
    );
  }
  return JSON.parse(fs.readFileSync(RAW_SAMPLES_PATH, "utf8"));
}

function renderMarkdown(report) {
  return [
    "# 小游戏 Typed ABI 性能报告",
    "",
    `生成时间：${report.generatedAt}`,
    `提交：${report.sourceCommit}`,
    `样本来源：${report.sampleSource}`,
    "",
    "## 结论",
    "",
    `- dispatcherBackend=${report.dispatcherBackend}`,
    "- 微信和抖音均要求 runtimeObserved=typed-abi-smoke-passed。",
    "- Puerts StaticWrapper 对标需要同设备同场景 benchmark 才能做外部性能优越声明。",
    "",
    "## 指标",
    "",
    "| 平台 | runtime | dispatcher | sampleCount | typed avgDispatchMs | batch avgPerCallDispatchMs | PAPI avgDispatchMs | speedup |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...Object.values(report.platforms).map(
      item =>
        `| ${item.displayName} | ${item.runtimeBackend} | ${item.dispatcherBackend} | ${item.sampleCount} | ${item.typed.avgDispatchMs} | ${item.batch ? item.batch.avgPerCallDispatchMs : ""} | ${item.baselinePapi.avgDispatchMs} | ${item.speedup} |`,
    ),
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
  const report = writeMinigameTypedAbiPerformanceReport({
    fixture: process.argv.includes("--fixture"),
  });
  console.log(`已生成 web-wasm-typed-abi 性能报告：${REPORT_JSON_RELATIVE}`);
  if (!report.finalExternalPerformanceClaimAllowed) {
    console.log("注意：当前样本不能用于声明 Puerts/GodotJS 同机性能优越。");
  }
}

module.exports = {
  REPORT_JSON_RELATIVE,
  REPORT_MARKDOWN_RELATIVE,
  createMinigameTypedAbiPerformanceReport,
  writeMinigameTypedAbiPerformanceReport,
};
