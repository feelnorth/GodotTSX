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
  GODOTJS_DIAGNOSTIC_SCENARIOS,
  createGodotJsBenchmarkProject,
  createGodotJsSampleFromRaw,
  resolveGodotJsExecutable,
  buildGodotJsRunnerCommand,
} = require("../tools/godotjs-direct-benchmark/godotjs-runner.cjs");

assert.deepEqual(GODOTJS_RUNNER_SCENARIOS, [
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);
assert.deepEqual(GODOTJS_DIAGNOSTIC_SCENARIOS, [
  "diagnostic_property_name_alias",
  "diagnostic_property_name_direct",
  "diagnostic_object_construct_only",
  "diagnostic_object_construct_add_remove",
  "diagnostic_object_construct_add_remove_queue_free",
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
for (const scenario of GODOTJS_DIAGNOSTIC_SCENARIOS) {
  assert.match(source, new RegExp(`name:\\s*["']${scenario}["']`));
}
assert.match(source, /sampleSource:\s*"measured-same-device-benchmark"/);
assert.match(source, /FileAccess\.open/);
assert.match(source, /Time\.get_ticks_usec/);
assert.match(source, /createSample\(this\)/, "GodotJS benchmark must build its measured root under the live scene owner like JsBradge.");
assert.match(source, /selectedScenarios\(\)/, "GodotJS benchmark must use the same default-core/explicit-diagnostic scenario policy as JsBradge.");
assert.match(source, /JSBRADGE_GODOTJS_BENCHMARK_SCENARIOS/);
assert.match(source, /DEFAULT_SCENARIO_NAMES\.has\(scenario\.name\)/);
assert.match(source, /owner\.add_child\(rootNode\)/, "GodotJS benchmark rootNode must be attached to SceneTree before measuring.");
assert.match(source, /owner\.remove_child\(rootNode\)/, "GodotJS benchmark rootNode must be detached during cleanup.");
assert.match(source, /rootNode\.add_child\(node\)/, "GodotJS object_create_free must match JsBradge Node3D add/remove/queueFree semantics.");
assert.match(source, /rootNode\.remove_child\(node\)/, "GodotJS object_create_free must remove the same Node3D child.");
const objectCreateFreeFunction = source.match(/function runObjectCreateFree[\s\S]*?function runDiagnosticObjectConstructOnly/);
assert.ok(objectCreateFreeFunction, "GodotJS runObjectCreateFree block missing");
assert.match(objectCreateFreeFunction[0], /node\.free\(\)/, "GodotJS object_create_free must use immediate Object.free like JsBradge.");
assert.doesNotMatch(objectCreateFreeFunction[0], /node\.queue_free\(\)/, "GodotJS object_create_free must not use deferred queue_free.");
assert.match(source, /state\.rootNode\.get_instance_id\(\)/, "GodotJS method_call must benchmark the same Node3D instance id call.");
assert.match(source, /state\.rootNode\.set_name\(/, "GodotJS property_get_set must write the native Node name, not a JS-only property.");
assert.match(source, /state\.rootNode\.get_name\(\)/, "GodotJS property_get_set must read the native Node name, not a JS-only property.");
assert.match(source, /state\.rootNode\.position\s*=/, "GodotJS vector3_write must use Node3D.position like JsBradge.");
assert.match(source, /runBuiltinVectorMethod/);
assert.match(source, /state\.vector\.normalized\(\)/);
assert.match(source, /state\.vector\.dot\(/);
assert.match(source, /Callable/, "GodotJS signal_callback must use a real Godot Callable.");
assert.match(source, /new Callable\(owner,\s*['"]onTreeExited['"]\)/, "GodotJS signal_callback must create a callable bound to the live owner.");
assert.match(source, /rootNode\.connect\(['"]tree_exited['"],\s*state\.signalCallable\)/, "GodotJS signal_callback must measure the signal connect path.");
const signalCallbackFunction = source.match(/function runSignalCallback[\s\S]*?function writeJson/);
assert.ok(signalCallbackFunction, "runSignalCallback block missing");
assert.doesNotMatch(signalCallbackFunction[0], /\.has_signal\(/, "GodotJS signal_callback must not compare has_signal against JsBradge connectTreeExited.");
assert.match(source, /runDiagnosticPropertyNameAlias/);
assert.match(source, /runDiagnosticPropertyNameDirect/);
assert.match(source, /runDiagnosticObjectConstructOnly/);
assert.match(source, /runDiagnosticObjectConstructAddRemove/);
assert.match(source, /runDiagnosticObjectConstructAddRemoveQueueFree/);
assert.doesNotMatch(source, /new GodotObject\(\)/, "GodotJS benchmark must not compare Object.free against JsBradge Node3D queueFree.");
assert.doesNotMatch(source, /process_mode/, "GodotJS benchmark must not compare integer process_mode against JsBradge string name.");
assert.doesNotMatch(source, /callable\.callv/, "GodotJS signal case must not compare Callable.callv against JsBradge signal validation.");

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
assert.equal(command.env.JSBRADGE_GODOTJS_BENCHMARK_BUILD_TYPE, "editor-headless");

console.log("GodotJS direct benchmark runner regression passed.");
