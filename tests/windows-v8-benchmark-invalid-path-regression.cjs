#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  createGodotJsCoreComparison,
} = require("../tools/windows-v8-benchmark-core/report-writer.cjs");

const root = path.resolve(__dirname, "..");
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-invalid-path-sample-"));
const samplePath = path.join(tempRoot, "duplicate-scenario-sample.json");

function scenario() {
  return {
    name: "duplicate_diagnostic",
    iterations: 20000,
    avgNs: 1000,
    p50Ns: 1000,
    p95Ns: 1000,
    sampleRounds: 20,
    samplesNs: Array(20).fill(1000),
    maxNs: 1000,
    allocBytesPerOp: null,
    peakMemoryBytes: null,
    observableResult: 20000,
  };
}

const sink = {
  type: "int32",
  algorithm: "imul-xor-signed-safe-integer-v2",
  value: 123456789,
  foldCount: 50,
};
const sample = {
  schemaVersion: 1,
  engine: "jsbradge",
  sampleSource: "measured-same-device-benchmark",
  platform: "windows-x64",
  godotVersion: "4.6.2",
  jsEngine: "v8",
  jsEngineVersion: "v8 13.6.233.10",
  buildType: "release",
  clockSource: "godot.Time.get_ticks_usec",
  timingBoundary: "scenario-run-only-cleanup-outside",
  measurementOrder: "round-robin-rotating-start-v1",
  measurementProtocol: {
    name: "round-robin-rotating-start-v1",
    warmupRounds: 20,
    sampleRounds: 20,
    iterationMultiplier: 1,
    cleanupBoundary: "outside-timed-scenario-run",
  },
  processId: 41001,
  observableSink: sink,
  coreObservableSink: { ...sink, foldCount: 0 },
  device: {
    os: "Windows 11",
    cpu: "same-cpu",
    gpu: "same-gpu",
    runtimeClass: "godot-v8-native",
  },
  scenarios: [scenario(), scenario()],
};

try {
  fs.writeFileSync(samplePath, `${JSON.stringify(sample)}\n`, "utf8");
  const report = createGodotJsCoreComparison({
    jsbradgeSamplePath: path.relative(root, samplePath),
  });
  assert.ok(
    report.blockers.some(item =>
      item.startsWith("invalid-sample:jsbradge:process-1:") &&
      item.includes("duplicate scenario name")),
  );
  assert.equal(report.inputs.jsbradge.processes[0].present, false);
  assert.equal(report.scenarios.every(item => item.processes.length === 0), true);
  assert.equal(report.observableEvidence.processPairs.length, 0);
  for (const slot of report.processLineage.slots || []) {
    assert.equal(slot.jsbradge?.sampleIdentity ?? null, null);
  }
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("Windows V8 benchmark core invalid path sample regression passed.");
