#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const jsbradgeRunner = require("../tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs");
const godotjsRunner = require("../tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs");
const csharpRunner = require("../tools/godot-commercial-benchmark/run-csharp-benchmark.cjs");

assert.equal(typeof jsbradgeRunner.runCommercialJsBradgeBenchmark, "function");
assert.equal(typeof jsbradgeRunner.parseArgs, "function");
assert.equal(typeof godotjsRunner.runCommercialGodotJsBenchmark, "function");
assert.equal(typeof csharpRunner.runCommercialCSharpBenchmark, "function");
assert.equal(typeof csharpRunner.parseArgs, "function");
assert.ok(csharpRunner.CSHARP_RUNNER_SCENARIOS.includes("builtin_vector_method"));
assert.match(packageJson.scripts["test:godot-commercial-benchmark"], /test:godot-commercial-benchmark-runners/);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-commercial-runner-"));
const jsbradgeOutput = path.join(tmp, "jsbradge-sample.json");
const godotjsOutput = path.join(tmp, "godotjs-sample.json");
const csharpOutput = path.join(tmp, "csharp-sample.json");

let jsbradgeCalled = false;
const jsbradgeResult = jsbradgeRunner.runCommercialJsBradgeBenchmark({
  outputPath: jsbradgeOutput,
  directRunner: (options) => {
    jsbradgeCalled = true;
    assert.equal(options.outputPath, jsbradgeOutput);
    fs.writeFileSync(jsbradgeOutput, sample("jsbradge"), "utf8");
    return { outputPath: jsbradgeOutput };
  },
});
assert.equal(jsbradgeCalled, true);
assert.equal(jsbradgeResult.outputPath, jsbradgeOutput);
assert.equal(JSON.parse(fs.readFileSync(jsbradgeOutput, "utf8")).fixture, undefined);

let godotjsCalled = false;
const godotjsResult = godotjsRunner.runCommercialGodotJsBenchmark({
  outputPath: godotjsOutput,
  directRunner: (options) => {
    godotjsCalled = true;
    assert.equal(options.outputPath, godotjsOutput);
    fs.writeFileSync(godotjsOutput, sample("godotjs"), "utf8");
    return { outputPath: godotjsOutput };
  },
});
assert.equal(godotjsCalled, true);
assert.equal(godotjsResult.outputPath, godotjsOutput);
assert.equal(JSON.parse(fs.readFileSync(godotjsOutput, "utf8")).fixture, undefined);

let csharpCalled = false;
const csharpResult = csharpRunner.runCommercialCSharpBenchmark({
  outputPath: csharpOutput,
  directRunner: (options) => {
    csharpCalled = true;
    assert.equal(options.outputPath, csharpOutput);
    fs.writeFileSync(csharpOutput, sample("csharp"), "utf8");
    return { outputPath: csharpOutput };
  },
});
assert.equal(csharpCalled, true);
assert.equal(csharpResult.outputPath, csharpOutput);
assert.equal(JSON.parse(fs.readFileSync(csharpOutput, "utf8")).fixture, undefined);

assert.deepEqual(jsbradgeRunner.parseArgs(["--fixture", "--output", jsbradgeOutput, "--godot-bin", "C:/Godot.exe", "--project-dir", "C:/bench", "--timeout-ms", "600000"]), {
  fixture: true,
  outputPath: jsbradgeOutput,
  godotBin: "C:/Godot.exe",
  projectDir: "C:/bench",
  timeoutMs: 600000,
});

assert.deepEqual(csharpRunner.parseArgs(["--fixture", "--output", csharpOutput, "--godot-bin", "C:/GodotSharp.exe", "--project-dir", "C:/bench"]), {
  fixture: true,
  outputPath: csharpOutput,
  godotBin: "C:/GodotSharp.exe",
  projectDir: "C:/bench",
});

const csharpProject = csharpRunner.createCSharpBenchmarkProject({
  projectDir: path.join(tmp, "csharp-project"),
});
const csharpSource = fs.readFileSync(path.join(csharpProject.projectDir, "BenchmarkRunner.cs"), "utf8");
const csharpObjectCreateFree = csharpSource.match(/RunObjectCreateFree[\s\S]*?private static long RunSignalCallback/);
assert.ok(csharpObjectCreateFree, "C# RunObjectCreateFree block missing");
assert.match(csharpObjectCreateFree[0], /\.Free\(\)/);
assert.doesNotMatch(csharpObjectCreateFree[0], /\.QueueFree\(\)/);
assert.match(csharpSource, /"builtin_vector_method"/);
assert.match(csharpSource, /RunBuiltinVectorMethod/);
assert.match(csharpSource, /\.Normalized\(\)/);
assert.match(csharpSource, /\.Dot\(/);

console.log("Godot commercial benchmark runner integration regression passed.");

function sample(engine) {
  return `${JSON.stringify({
    schemaVersion: 1,
    engine,
    sampleSource: "measured-same-device-benchmark",
    platform: "windows-x64",
    godotVersion: "4.6.2",
    jsEngine: engine === "csharp" ? "mono" : "v8",
    buildType: "release",
    device: {
      os: "Windows",
      cpu: "same-cpu",
      gpu: "same-gpu",
      runtimeClass: "godot-v8-native",
    },
    scenarios: ["object_create_free", "method_call", "property_get_set", "vector3_write", "builtin_vector_method", "signal_callback"].map((name, index) => ({
      name,
      iterations: 20000,
      avgNs: 1000 + index,
      p50Ns: 1000 + index,
      p95Ns: 1100 + index,
      p99Ns: 1200 + index,
      maxNs: 1400 + index,
    })),
  }, null, 2)}\n`;
}
