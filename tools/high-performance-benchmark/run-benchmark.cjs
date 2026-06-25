#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");

if (require.main === module) {
  try {
    const reportPath = runBenchmarkImport(process.argv.slice(2));
    console.log(`High performance benchmark import generated: ${path.relative(root, reportPath)}`);
  } catch (error) {
    console.error(error && error.stack ? error.stack : String(error));
    process.exit(1);
  }
}

function runBenchmarkImport(argv) {
  const options = parseArgs(argv);
  const jsbradge = readSample(options.jsbradge, "jsbradge");
  const godotjs = readSample(options.godotjs, "godotjs");
  const puerts = readSample(options.puerts, "puerts");
  const report = createReport({ jsbradge, godotjs, puerts }, {
    output: options.output,
  });
  const outputPath = path.resolve(root, options.output || ".generated-checks/high-performance-benchmark/high-performance-benchmark.json");
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return outputPath;
}

function createReport(samples) {
  const scenarioNames = new Set(samples.jsbradge.scenarios.map(item => item.name));
  const scenarios = [];
  for (const name of scenarioNames) {
    const jsbradge = findScenario(samples.jsbradge, name);
    const godotjs = findScenario(samples.godotjs, name);
    const puerts = findScenario(samples.puerts, name);
    if (!jsbradge) {
      continue;
    }
    const sameGodotJsDevice = Boolean(godotjs && sameDevice(samples.jsbradge.device, samples.godotjs.device));
    const samePuertsDevice = Boolean(puerts && sameDevice(samples.jsbradge.device, samples.puerts.device));
    const sameRuntimeClass = sameGodotJsDevice && samePuertsDevice && sameRuntimeClassDevice([
      samples.jsbradge.device,
      samples.godotjs.device,
      samples.puerts.device,
    ]);
    const comparableWithGodotJS = Boolean(godotjs && sameGodotJsDevice && sameRuntimeClass);
    const comparableWithPuerts = Boolean(puerts && samePuertsDevice && sameRuntimeClass);
    scenarios.push({
      name,
      iterations: Math.min(
        Number(jsbradge.iterations),
        Number(godotjs?.iterations || jsbradge.iterations),
        Number(puerts?.iterations || jsbradge.iterations),
      ),
      device: {
        sameMachine: sameGodotJsDevice && samePuertsDevice,
        sameRuntimeClass,
        jsbradge: samples.jsbradge.device,
        godotjs: samples.godotjs.device,
        puerts: samples.puerts.device,
      },
      jsbradge: metric(jsbradge, samples.jsbradge.source),
      godotjs: metric(godotjs, samples.godotjs.source),
      puerts: metric(puerts, samples.puerts.source),
      comparableWithGodotJS,
      comparableWithPuerts,
      externalPerformanceClaimAllowed: comparableWithGodotJS && comparableWithPuerts,
    });
  }
  return {
    schemaVersion: 1,
    generatedBy: "tools/high-performance-benchmark/run-benchmark.cjs",
    sampleSource: "same-device-benchmark",
    git: { commit: gitCommit() },
    scenarios,
  };
}

function metric(scenario, source) {
  return {
    avgDispatchMs: Number(scenario?.avgDispatchMs),
    source,
  };
}

function readSample(filePath, expectedEngine) {
  assert.ok(filePath, `Missing --${expectedEngine} benchmark sample path.`);
  const resolved = path.resolve(root, filePath);
  const sample = JSON.parse(fs.readFileSync(resolved, "utf8"));
  assert.equal(sample.engine, expectedEngine, `${filePath} engine must be ${expectedEngine}.`);
  assert.ok(sample.device && typeof sample.device === "object", `${filePath} must include device.`);
  assert.ok(Array.isArray(sample.scenarios), `${filePath} must include scenarios.`);
  for (const scenario of sample.scenarios) {
    assert.ok(typeof scenario.name === "string" && scenario.name.length > 0, `${filePath} scenario name is required.`);
    assert.ok(Number.isFinite(Number(scenario.iterations)) && Number(scenario.iterations) >= 10000, `${filePath} scenario iterations must be >= 10000.`);
    assert.ok(Number.isFinite(Number(scenario.avgDispatchMs)), `${filePath} scenario avgDispatchMs must be numeric.`);
  }
  return {
    ...sample,
    source: normalizePath(resolved),
  };
}

function findScenario(sample, name) {
  return sample.scenarios.find(item => item.name === name) || null;
}

function sameDevice(a, b) {
  return ["os", "cpu", "gpu"].every(key => String(a?.[key] || "") === String(b?.[key] || ""));
}

function sameRuntimeClassDevice(devices) {
  const values = devices.map(device => String(device?.runtimeClass || "native-godot-runtime"));
  return values.every(value => value === values[0]);
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) {
      continue;
    }
    const key = arg.slice(2);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${arg}.`);
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

function gitCommit() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}

function normalizePath(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

module.exports = {
  createReport,
  runBenchmarkImport,
};
