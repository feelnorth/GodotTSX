#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const { runBenchmarkImport } = require("../tools/high-performance-benchmark/run-benchmark.cjs");

assert.match(
  packageJson.scripts["test:high-performance-benchmark-external-comparison"] || "",
  /high-performance-benchmark-import-regression/,
  "high performance external comparison gate must execute the real import regression",
);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-hp-benchmark-"));
const sameOutput = path.join(tmp, "same-device-report.json");
const mismatchOutput = path.join(tmp, "runtime-mismatch-report.json");
const scenarios = [
  ["rigidbody-apply-central-impulse", 0.004159],
  ["property-get-set", 0.0039],
];

const jsbradge = writeSample(tmp, "jsbradge", "godot-v8-native", scenarios);
const godotjs = writeSample(tmp, "godotjs", "godot-v8-native", scenarios);
const puerts = writeSample(tmp, "puerts", "godot-v8-native", scenarios);

runBenchmarkImport([
  "--jsbradge", jsbradge,
  "--godotjs", godotjs,
  "--puerts", puerts,
  "--output", sameOutput,
]);

const sameReport = JSON.parse(fs.readFileSync(sameOutput, "utf8"));
assert.equal(sameReport.generatedBy, "tools/high-performance-benchmark/run-benchmark.cjs");
assert.equal(sameReport.git.commit, currentCommit());
assert.equal(sameReport.scenarios.length, scenarios.length);
for (const scenario of sameReport.scenarios) {
  assert.equal(scenario.device.sameMachine, true);
  assert.equal(scenario.device.sameRuntimeClass, true);
  assert.equal(scenario.comparableWithGodotJS, true);
  assert.equal(scenario.comparableWithPuerts, true);
  assert.equal(scenario.externalPerformanceClaimAllowed, true);
  assert.match(scenario.godotjs.source, /godotjs\.json$/);
  assert.match(scenario.puerts.source, /puerts\.json$/);
}

const puertsRuntimeMismatch = writeSample(tmp, "puerts", "unity-v8-native", scenarios);
runBenchmarkImport([
  "--jsbradge", jsbradge,
  "--godotjs", godotjs,
  "--puerts", puertsRuntimeMismatch,
  "--output", mismatchOutput,
]);

const mismatchReport = JSON.parse(fs.readFileSync(mismatchOutput, "utf8"));
for (const scenario of mismatchReport.scenarios) {
  assert.equal(scenario.device.sameMachine, true);
  assert.equal(scenario.device.sameRuntimeClass, false);
  assert.equal(scenario.externalPerformanceClaimAllowed, false);
}

console.log("High performance benchmark import regression passed.");

function writeSample(dir, engine, runtimeClass, scenarioTuples) {
  const filePath = path.join(dir, `${engine}.json`);
  const sample = {
    engine,
    device: {
      os: "Windows",
      cpu: "same-machine-cpu",
      gpu: "same-machine-gpu",
      runtimeClass,
    },
    scenarios: scenarioTuples.map(([name, avgDispatchMs]) => ({
      name,
      iterations: 100000,
      avgDispatchMs,
    })),
  };
  fs.writeFileSync(filePath, `${JSON.stringify(sample, null, 2)}\n`, "utf8");
  return filePath;
}

function currentCommit() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}
