#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const report = JSON.parse(
  fs.readFileSync(path.join(root, ".generated-checks/high-performance-benchmark/high-performance-benchmark.json"), "utf8"),
);

assert.equal(report.sampleSource, "same-device-benchmark");
for (const scenario of report.scenarios) {
  assert.ok(Object.hasOwn(scenario, "godotjs"));
  assert.ok(Object.hasOwn(scenario, "puerts"));
  assert.ok(typeof scenario.godotjs.source === "string");
  assert.ok(typeof scenario.puerts.source === "string");
  if (scenario.externalPerformanceClaimAllowed) {
    assert.equal(scenario.device.sameMachine, true);
    assert.equal(scenario.device.sameRuntimeClass, true);
    assert.ok(Number.isFinite(scenario.jsbradge.avgDispatchMs));
    assert.ok(Number.isFinite(scenario.godotjs.avgDispatchMs));
    assert.ok(Number.isFinite(scenario.puerts.avgDispatchMs));
  }
}

console.log("High performance external comparison regression passed.");
