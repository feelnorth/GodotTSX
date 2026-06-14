#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { writeNativePapiPerformanceReport } = require("../tools/native-papi-performance/report-writer.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const candidates = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  "godot",
  "godot4",
].filter(Boolean);

const godot = candidates.find(candidate => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
assert.ok(godot, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");

const args = [
  "--headless",
  "--path",
  projectPath,
  "--script",
  "res://tests/headless_native_runtime_soak_validation.gd",
];
const env = {
  ...process.env,
  JSBRADGE_SOAK_DISPATCH_COUNT: process.env.JSBRADGE_SOAK_DISPATCH_COUNT || "2000",
  JSBRADGE_SOAK_SAMPLE_INTERVAL: process.env.JSBRADGE_SOAK_SAMPLE_INTERVAL || "100",
  JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS: process.env.JSBRADGE_SOAK_MAX_AVG_DISPATCH_MS || "0",
  JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES: process.env.JSBRADGE_SOAK_MAX_PEAK_MEMORY_BYTES || "0",
  JSBRADGE_SOAK_MIN_SAMPLES: process.env.JSBRADGE_SOAK_MIN_SAMPLES || "20",
};

const result = spawnSync(godot, args, {
  cwd: root,
  encoding: "utf8",
  env,
  timeout: 240000,
  windowsHide: true,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;

assert.equal(result.status, 0, result.stderr || result.stdout);
const output = result.stdout + result.stderr;
assert.match(output, /runtime_soak_validation_passed/);
assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/);
const performanceReport = writeNativePapiPerformanceReport({
  output,
  command: {
    executable: godot,
    args,
    cwd: root,
    timeoutMs: 240000,
  },
  env,
});
console.log(
  `Native PAPI performance report generated avgDispatchMs=${performanceReport.metrics.avgDispatchMs} peakMemory=${performanceReport.metrics.peakMemory} dispatcherBackend=${performanceReport.dispatcherBackend}`,
);
console.log("Godot native runtime soak validation passed.");
