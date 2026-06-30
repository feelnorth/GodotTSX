#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  packageJson.scripts["generate:godotjs-direct-runner"],
  "node tools/godotjs-direct-benchmark/godotjs-runner.cjs --write-project",
);
assert.match(
  packageJson.scripts["test:godotjs-direct-benchmark"] || "",
  /test:godotjs-direct-runner/,
);

const {
  GODOTJS_RUNNER_SCENARIOS,
  createGodotJsBenchmarkProject,
  createGodotJsSampleFromRaw,
  resolveGodotJsExecutable,
  buildGodotJsRunnerCommand,
} = require("../tools/godotjs-direct-benchmark/godotjs-runner.cjs");

assert.deepEqual(GODOTJS_RUNNER_SCENARIOS, [
  "method_call_empty",
  "property_get_set",
  "vector3_set_position",
  "object_create_free",
  "signal_or_callback",
  "batch_transform_1k",
  "batch_transform_10k",
]);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "godotjs-direct-runner-"));
const projectDir = path.join(tmp, "godotjs-project");
const project = createGodotJsBenchmarkProject({ projectDir });

assert.ok(fs.existsSync(path.join(project.projectDir, "project.godot")));
assert.ok(fs.existsSync(path.join(project.projectDir, "main.tscn")));
assert.ok(fs.existsSync(path.join(project.projectDir, "benchmark_runner.js")));

const scene = fs.readFileSync(path.join(project.projectDir, "main.tscn"), "utf8");
assert.match(scene, /type="Script" path="res:\/\/benchmark_runner\.js"/);

const source = fs.readFileSync(path.join(project.projectDir, "benchmark_runner.js"), "utf8");
for (const scenario of GODOTJS_RUNNER_SCENARIOS) {
  assert.match(source, new RegExp(`name:\\s*["']${scenario}["']`));
}
assert.match(source, /sampleSource:\s*"measured-same-device-benchmark"/);
assert.match(source, /FileAccess\.open/);
assert.match(source, /Time\.get_ticks_usec/);

const sample = createGodotJsSampleFromRaw({
  engine: "godotjs",
  platform: "windows-x64",
  godotVersion: "4.6.1",
  jsEngine: "v8",
  buildType: "release",
  device: {
    os: "Windows",
    cpu: "CPU",
    gpu: "GPU",
    runtimeClass: "godot-v8-native",
  },
  scenarios: GODOTJS_RUNNER_SCENARIOS.map((name, index) => ({
    name,
    iterations: 20000,
    samplesNs: [
      1000 + index,
      1100 + index,
      1200 + index,
      1300 + index,
      1400 + index,
      1500 + index,
      1600 + index,
      1700 + index,
      1800 + index,
    ],
    allocBytesPerOp: 0,
    peakMemoryBytes: 1024,
  })),
});

assert.equal(sample.schemaVersion, 1);
assert.equal(sample.engine, "godotjs");
assert.equal(sample.sampleSource, "measured-same-device-benchmark");
assert.equal(sample.scenarios.length, GODOTJS_RUNNER_SCENARIOS.length);
assert.equal(sample.scenarios[0].avgNs, 1400);
assert.equal(sample.scenarios[0].p95Ns, 1700);

assert.equal(
  resolveGodotJsExecutable({
    env: { GODOTJS_BIN: "D:\\godot-v8\\godot.windows.editor.x86_64.exe" },
    fileExists: filePath => filePath.endsWith("godot.windows.editor.x86_64.exe"),
  }),
  "D:\\godot-v8\\godot.windows.editor.x86_64.exe",
);

const command = buildGodotJsRunnerCommand({
  godotBin: "D:\\godot-v8\\godot.windows.editor.x86_64.exe",
  projectDir,
  outputPath: path.join(tmp, "godotjs-sample.json"),
});
assert.deepEqual(command.args.slice(0, 5), ["--headless", "--path", projectDir, "--quit-after", "120"]);
assert.ok(command.args.includes("--"));
assert.ok(command.env.JSBRADGE_GODOTJS_BENCHMARK_OUTPUT.endsWith("godotjs-sample.json"));

console.log("GodotJS direct benchmark runner regression passed.");
