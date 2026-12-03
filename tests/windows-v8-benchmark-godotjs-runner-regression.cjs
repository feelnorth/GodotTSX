#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "tools/windows-v8-benchmark-core/godotjs-runner.cjs"),
  "utf8",
);
const { CORE_SCENARIOS } = require("../tools/windows-v8-benchmark-core/report-writer.cjs");
const { WORKLOAD_SCENARIO_NAMES } = require(
  "../tools/windows-v8-canonical-commercial/workload-runtime-source.cjs",
);
const {
  GODOTJS_RUNNER_SCENARIOS,
  GODOTJS_COMMERCIAL_WORKLOAD_SCENARIOS,
  executeWithGuaranteedCleanup,
  splitSignedSafeIntegerWords,
  foldObservableSinkValue,
} = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");

assert.deepEqual(GODOTJS_RUNNER_SCENARIOS, CORE_SCENARIOS);
assert.deepEqual(GODOTJS_COMMERCIAL_WORKLOAD_SCENARIOS, WORKLOAD_SCENARIO_NAMES);
assert.equal(new Set(GODOTJS_RUNNER_SCENARIOS).size, GODOTJS_RUNNER_SCENARIOS.length);
assert.match(source, /createWorkloadScenarioDefinitionsSource/u);
assert.doesNotMatch(source, /JSBRADGE_GODOTJS_BENCHMARK_SCENARIOS|scenarioFilter|selectedScenarioNames/u);
assert.match(source, /round-robin-rotating-start-v1/u);
assert.match(source, /writeBenchmarkProvenance/u);
assert.doesNotMatch(source, /nativeObjectLifecycleControl|measure_native_node3d/u);
assert.doesNotMatch(source, /require\.main\s*===\s*module|case "--run"/u);

const order = [];
assert.equal(
  executeWithGuaranteedCleanup(
    () => { order.push("run"); return 7; },
    () => { order.push("cleanup"); },
    "godotjs-runner-test",
  ),
  7,
);
assert.deepEqual(order, ["run", "cleanup"]);
assert.throws(
  () => executeWithGuaranteedCleanup(
    () => { throw new Error("run-failed"); },
    () => { throw new Error("cleanup-failed"); },
    "godotjs-runner-test",
  ),
  AggregateError,
);
assert.deepEqual(splitSignedSafeIntegerWords(-1), { lowWord: -1, highWord: -1 });
assert.equal(Number.isInteger(foldObservableSinkValue(0x13579bdf, 42)), true);

console.log("GodotJS 共同宿主 runner 核心/组合负载回归通过。");
