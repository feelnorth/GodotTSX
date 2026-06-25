#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  writeMinigameTypedAbiPerformanceReport,
} = require("../tools/minigame-typed-abi-performance/report-writer.cjs");

const reportPath = path.resolve(
  __dirname,
  "../.generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json",
);

const report = readReport();

assert.equal(report.schemaVersion, 1);
for (const platform of ["wechat", "douyin"]) {
  assert.equal(report.platforms[platform].dispatcherBackend, "web-wasm-typed-abi");
  assert.ok(report.platforms[platform].sampleCount >= 1000);
  assert.ok(report.platforms[platform].typed.avgDispatchMs < report.platforms[platform].baselinePapi.avgDispatchMs);
  assert.ok(report.platforms[platform].batch.batchSize > 1);
  assert.ok(report.platforms[platform].batch.avgPerCallDispatchMs < report.platforms[platform].typed.avgDispatchMs);
  assert.equal(report.platforms[platform].runtimeObserved, "typed-abi-smoke-passed");
}

writeMinigameTypedAbiPerformanceReport();
assert.equal(
  readReport().generatedAt,
  report.generatedAt,
  "mini-game typed ABI performance report must keep generatedAt stable across repeated deterministic writes.",
);

console.log("Mini-game typed ABI performance report regression passed.");

function readReport() {
  return JSON.parse(fs.readFileSync(reportPath, "utf8"));
}
