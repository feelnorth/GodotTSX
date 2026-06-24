#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportPath = path.join(root, ".generated-checks/high-performance-benchmark/high-performance-benchmark.json");

assert.ok(fs.existsSync(reportPath), "benchmark report must exist");
const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
assert.equal(report.schemaVersion, 1);
assert.equal(report.sampleSource, "same-device-benchmark");
assert.match(report.git.commit, /^[a-f0-9]{40}$/);
assert.ok(report.scenarios.some(item => item.name === "rigidbody-apply-central-impulse"));
for (const scenario of report.scenarios) {
  assert.ok(Number.isFinite(scenario.jsbradge.avgDispatchMs));
  assert.ok(Number.isFinite(scenario.iterations));
  assert.ok(scenario.iterations >= 10000);
  assert.equal(scenario.externalPerformanceClaimAllowed, scenario.comparableWithGodotJS && scenario.comparableWithPuerts);
}

console.log("High performance benchmark regression passed.");
