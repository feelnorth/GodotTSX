#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const expectedCases = [
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
];

const {
  CORE_SCENARIOS,
  createGodotJsDirectComparison,
} = require("../tools/godotjs-direct-benchmark/report-writer.cjs");
assert.deepEqual(CORE_SCENARIOS, expectedCases);

const pending = createGodotJsDirectComparison();
assert.equal(pending.requiresRealSamples, true);
assert.equal(pending.finalGodotJsPerformanceClaimAllowed, false);
assert.equal(pending.reason, "missing-real-samples");

const reportWriter = read("tools/godotjs-direct-benchmark/report-writer.cjs");
for (const name of expectedCases) {
  assert.match(reportWriter, new RegExp(name));
}
assert.match(reportWriter, /requiresRealSamples/);
assert.match(reportWriter, /finalGodotJsPerformanceClaimAllowed/);
assert.doesNotMatch(reportWriter, /method_call_empty|vector3_set_position|signal_or_callback|batch_transform_1k|batch_transform_10k/);

const jsbradgeRunner = read("tools/godotjs-direct-benchmark/jsbradge-runner.cjs");
for (const name of expectedCases) {
  assert.match(jsbradgeRunner, new RegExp(name));
}
assert.match(jsbradgeRunner, /require\(["']jsbradge\/godot["']\)/);
assert.match(jsbradgeRunner, /setGodotRuntimeBridge/);
assert.match(jsbradgeRunner, /createGlobalTypedBindingBridge/);
assert.match(jsbradgeRunner, /new Node3D\(\)/);
assert.match(jsbradgeRunner, /\.position\s*=/);
assert.match(jsbradgeRunner, /\.getInstanceId\(\)/);
assert.match(jsbradgeRunner, /\.connectTreeExited\(/);
assert.doesNotMatch(jsbradgeRunner, /typed\.wrap|__jsbradgeTypedGodot\.wrap|MemoryTypedBindingBridge|papi\.class\.create/);
assert.doesNotMatch(jsbradgeRunner, /method_call_empty|vector3_set_position|signal_or_callback|batch_transform_1k|batch_transform_10k/);

const godotjsRunner = read("tools/godotjs-direct-benchmark/godotjs-runner.cjs");
for (const name of expectedCases) {
  assert.match(godotjsRunner, new RegExp(name));
}
assert.doesNotMatch(godotjsRunner, /method_call_empty|vector3_set_position|signal_or_callback|batch_transform_1k|batch_transform_10k/);

const runbook = read("docs/project/high-performance-benchmark-runbook.md");
assert.match(runbook, /GodotJS/);
assert.match(runbook, /同机/);
assert.match(runbook, /真实样本/);
assert.doesNotMatch(runbook, /fixture.*超过 GodotJS/);

const audit = read("docs/project/final-puerts-godotjs-commercial-audit-report.md");
assert.match(audit, /性能声明必须来自真实同机样本/);
assert.doesNotMatch(audit, /已经超过 GodotJS/);

console.log("Godot TS commercial core performance regression passed.");
