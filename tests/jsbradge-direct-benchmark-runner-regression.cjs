#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  packageJson.scripts["generate:jsbradge-direct-runner"],
  "node tools/godotjs-direct-benchmark/jsbradge-runner.cjs --write-project",
);
assert.equal(
  packageJson.scripts["run:jsbradge-direct-sample"],
  "node tools/godotjs-direct-benchmark/jsbradge-runner.cjs --run",
);
assert.equal(
  packageJson.scripts["test:jsbradge-direct-runner"],
  "node tests/jsbradge-direct-benchmark-runner-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godotjs-direct-benchmark"] || "",
  /test:jsbradge-direct-runner/,
);

const {
  JSBRADGE_RUNNER_SCENARIOS,
  JSBRADGE_DIAGNOSTIC_SCENARIOS,
  createJsBradgeBenchmarkProject,
  createJsBradgeSampleFromRaw,
  resolveJsBradgeGodotExecutable,
  buildJsBradgeRunnerCommand,
} = require("../tools/godotjs-direct-benchmark/jsbradge-runner.cjs");

assert.deepEqual(JSBRADGE_RUNNER_SCENARIOS, [
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);
assert.deepEqual(JSBRADGE_DIAGNOSTIC_SCENARIOS, [
  "diagnostic_property_name_alias",
  "diagnostic_property_name_direct",
  "diagnostic_object_construct_only",
  "diagnostic_object_construct_add_remove",
  "diagnostic_object_construct_add_remove_queue_free",
]);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-direct-runner-"));
const project = createJsBradgeBenchmarkProject({
  projectDir: path.join(tmp, "godot-js-bridge-demo"),
});

for (const filePath of [
  "project.godot",
  ".godot/extension_list.cfg",
  "scenes/jsbradge_direct_benchmark/jsbradge_direct_benchmark.tscn",
  "scripts/ts/JsBradgeDirectBenchmark.ts",
  "tests/headless_jsbradge_direct_benchmark_validation.gd",
  "../sample-game/jsbradge-direct-benchmark/jsbradge.bundle.json",
  "../sample-game/jsbradge-direct-benchmark/entry.js",
]) {
  assert.ok(fs.existsSync(path.join(project.projectDir, filePath)), `${filePath} missing`);
}

const scene = fs.readFileSync(path.join(project.projectDir, "scenes/jsbradge_direct_benchmark/jsbradge_direct_benchmark.tscn"), "utf8");
assert.match(scene, /type="JsBradgeRuntime"/);
assert.match(scene, /path="res:\/\/scripts\/ts\/JsBradgeDirectBenchmark\.ts"/);
assert.match(scene, /script = ExtResource\("1_bench"\)/);
const extensionList = fs.readFileSync(path.join(project.projectDir, ".godot/extension_list.cfg"), "utf8");
assert.match(extensionList, /res:\/\/addons\/jsbradge_runtime\/jsbradge_runtime\.gdextension/);
const releaseV8Dll = fs.statSync(path.join(project.projectDir, "addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"));
const releaseDll = fs.statSync(path.join(project.projectDir, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"));
const debugDll = fs.statSync(path.join(project.projectDir, "addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll"));
assert.equal(releaseDll.size, releaseV8Dll.size);
assert.equal(debugDll.size, releaseV8Dll.size);

const tsSource = fs.readFileSync(path.join(project.projectDir, "scripts/ts/JsBradgeDirectBenchmark.ts"), "utf8");
assert.match(tsSource, /@jsbradge class JsBradgeDirectBenchmark/);
assert.match(tsSource, /@jsbradge manifest res:\/\/\.\.\/sample-game\/jsbradge-direct-benchmark\/jsbradge\.bundle\.json/);
assert.match(tsSource, /@jsbradge runtime \.\.\/JsBradgeRuntime/);
assert.match(tsSource, /@jsbradge owner typescript/);

const entry = fs.readFileSync(path.join(project.rootDir, "sample-game/jsbradge-direct-benchmark/entry.js"), "utf8");
for (const scenario of JSBRADGE_RUNNER_SCENARIOS) {
  assert.match(entry, new RegExp(`name:\\s*["']${scenario}["']`));
}
for (const scenario of JSBRADGE_DIAGNOSTIC_SCENARIOS) {
  assert.match(entry, new RegExp(`name:\\s*["']${scenario}["']`));
}
assert.match(entry, /JSBRADGE_DIRECT_BENCHMARK_SAMPLE:/);
assert.match(entry, /require\(["']\.\/jsbradge\/godot["']\)/);
assert.match(entry, /setGodotRuntimeBridge/);
assert.match(entry, /createGlobalTypedBindingBridge/);
assert.match(entry, /selectedScenarios\(context\)/);
assert.match(entry, /scenarioFilter/);
assert.match(entry, /DEFAULT_SCENARIO_NAMES/);
assert.match(entry, /DEFAULT_SCENARIO_NAMES\.has\(scenario\.name\)/);
assert.match(entry, /new Node3D\(\)/);
assert.match(entry, /typedObjectHandle/);
assert.match(entry, /\.getInstanceId\(\)/);
assert.match(entry, /\.setName\(/, "JsBradge property_get_set must write native Node name through the typed setName method like GodotJS.");
assert.match(entry, /\.getName\(\)/, "JsBradge property_get_set must read native Node name through the typed getName method like GodotJS.");
const propertyGetSetFunction = entry.match(/function runPropertyGetSet[\s\S]*?function runDiagnosticPropertyNameAlias/);
assert.ok(propertyGetSetFunction, "runPropertyGetSet block missing");
assert.doesNotMatch(propertyGetSetFunction[0], /rootNode\.name\s*=/, "JsBradge property_get_set must not compare generated JS property accessor overhead against GodotJS direct methods.");
assert.match(entry, /\.position\s*=/);
assert.match(entry, /runBuiltinVectorMethod/);
assert.match(entry, /\.normalized\(\)/);
assert.match(entry, /\.dot\(/);
assert.match(entry, /\.connectTreeExited\(/);
const signalCallbackFunction = entry.match(/function runSignalCallback[\s\S]*?function nowMs/);
assert.ok(signalCallbackFunction, "runSignalCallback block missing");
assert.doesNotMatch(signalCallbackFunction[0], /\.hasSignal\(/, "JsBradge signal_callback must measure the typed signal connect path, not a hasSignal query.");
const objectCreateFreeFunction = entry.match(/function runObjectCreateFree[\s\S]*?function runMethodCall/);
assert.ok(objectCreateFreeFunction, "runObjectCreateFree block missing");
assert.match(objectCreateFreeFunction[0], /\.free\(\)/, "JsBradge object_create_free must use immediate Object.free for a true create/free benchmark.");
assert.doesNotMatch(objectCreateFreeFunction[0], /\.queueFree\(\)/, "JsBradge object_create_free must not use deferred queueFree.");
assert.match(entry, /\.queueFree\(\)/, "diagnostic queueFree scenario must remain available explicitly.");
assert.match(entry, /runDiagnosticPropertyNameAlias/);
assert.match(entry, /runDiagnosticPropertyNameDirect/);
assert.match(entry, /runDiagnosticObjectConstructOnly/);
assert.match(entry, /runDiagnosticObjectConstructAddRemove/);
assert.match(entry, /runDiagnosticObjectConstructAddRemoveQueueFree/);
assert.doesNotMatch(entry, /MemoryTypedBindingBridge/);
assert.doesNotMatch(entry, /papi\.class\.create/);
assert.doesNotMatch(entry, /dispatch_api_call/);
assert.doesNotMatch(entry, /typed\.wrap|__jsbradgeTypedGodot\.wrap/);

const validation = fs.readFileSync(path.join(project.projectDir, "tests/headless_jsbradge_direct_benchmark_validation.gd"), "utf8");
assert.match(validation, /JSBRADGE_JS_SAMPLE_OUTPUT/);
assert.match(validation, /JsBradgeRuntime/);
assert.match(validation, /var benchmark_root := Node3D\.new\(\)/);
assert.match(validation, /scene\.add_child\(benchmark_root\)/);
assert.match(validation, /root_node_ref/);
assert.match(validation, /register_external_object", "JsBradgeBenchmarkRootNode", benchmark_root, "Node3D"/);
assert.match(validation, /"object": root_node_ref/);
assert.doesNotMatch(validation, /"object": object_ref/);
assert.match(validation, /JSBRADGE_DIRECT_BENCHMARK_SCENARIOS/);
assert.match(validation, /"scenarioFilter": scenario_filter_env/);
assert.match(validation, /jsbradge_direct_benchmark_validation_passed/);

const sample = createJsBradgeSampleFromRaw({
  engine: "jsbradge",
  platform: "windows-x64",
  godotVersion: "4.6.2",
  jsEngine: "v8",
  buildType: "release",
  device: {
    os: "Windows",
    cpu: "CPU",
    gpu: "GPU",
    runtimeClass: "godot-v8-native",
  },
  scenarios: JSBRADGE_RUNNER_SCENARIOS.map((name, index) => ({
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
assert.equal(sample.engine, "jsbradge");
assert.equal(sample.sampleSource, "measured-same-device-benchmark");
assert.equal(sample.scenarios.length, JSBRADGE_RUNNER_SCENARIOS.length);
assert.equal(sample.scenarios[0].avgNs, 1400);
assert.equal(sample.scenarios[0].p95Ns, 1700);

assert.equal(
  resolveJsBradgeGodotExecutable({
    env: { JSBRADGE_GODOT_BIN: "D:\\godot-v8\\godot.windows.editor.x86_64.exe" },
    fileExists: filePath => filePath.endsWith("godot.windows.editor.x86_64.exe"),
  }),
  "D:\\godot-v8\\godot.windows.editor.x86_64.exe",
);
assert.notEqual(
  resolveJsBradgeGodotExecutable({
    env: { GODOTJS_BIN: "D:\\godot-v8\\godot.windows.editor.x86_64.exe" },
    fileExists: filePath => filePath.endsWith("godot.windows.editor.x86_64.exe"),
  }),
  "D:\\godot-v8\\godot.windows.editor.x86_64.exe",
);

const command = buildJsBradgeRunnerCommand({
  godotBin: "D:\\godot-v8\\godot.windows.editor.x86_64.exe",
  projectDir: project.projectDir,
  outputPath: path.join(tmp, "jsbradge-sample.json"),
});
assert.deepEqual(command.args.slice(0, 4), ["--headless", "--path", project.projectDir, "--script"]);
assert.ok(command.args.includes("res://tests/headless_jsbradge_direct_benchmark_validation.gd"));
assert.ok(command.env.JSBRADGE_JS_SAMPLE_OUTPUT.endsWith("jsbradge-sample.json"));
assert.equal(command.env.JSBRADGE_BENCHMARK_BUILD_TYPE, "editor-headless");

console.log("JsBradge direct benchmark runner regression passed.");
