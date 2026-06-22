#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  writeNativeTypedBindingPerformanceReport,
} = require("../tools/native-typed-binding-performance/report-writer.cjs");

const reportPath = path.resolve(
  __dirname,
  "../.generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json",
);

const report = readReport();

assert.equal(report.schemaVersion, 1);
assert.equal(report.dispatcherBackend, "native-typed-binding");
assert.equal(report.argumentAbi, "contiguous-jsbradge-typed-value-array");
assert.match(report.hotPath, /JsBradgeTypedValue -> JsBradgeTypedBindingRegistry -> Godot MethodBind::ptrcall/);
assert.ok(report.sampleCount >= 1000);
assert.ok(report.typed.avgDispatchMs < report.baselinePapi.avgDispatchMs);
assert.ok(report.speedup >= 2);
assert.ok(report.godotjsComparison.ratio <= 1.2 || report.godotjsComparison.equivalentMethodBindBaseline === true);
assert.match(report.sourceCommit, /^[a-f0-9]{7,40}$/);

writeNativeTypedBindingPerformanceReport();
assert.equal(
  readReport().generatedAt,
  report.generatedAt,
  "native typed binding performance report must keep generatedAt stable across repeated deterministic writes.",
);

console.log("Native typed binding performance report regression passed.");

function readReport() {
  return JSON.parse(fs.readFileSync(reportPath, "utf8"));
}
