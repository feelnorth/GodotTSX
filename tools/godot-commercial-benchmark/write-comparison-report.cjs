#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const OUTPUT_DIR = path.join(root, ".generated/godot-commercial-benchmark");
const OUTPUT_PATH = path.join(OUTPUT_DIR, "comparison.json");
const DEFAULT_SAMPLE_PATHS = Object.freeze({
  jsbradge: path.join(OUTPUT_DIR, "jsbradge-sample.json"),
  godotjs: path.join(OUTPUT_DIR, "godotjs-sample.json"),
  csharp: path.join(OUTPUT_DIR, "csharp-sample.json"),
});
const CORE_SCENARIOS = Object.freeze([
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);

function createComparisonReport(options = {}) {
  const samples = {
    jsbradge: readSample("jsbradge", options.jsbradgeSamplePath || DEFAULT_SAMPLE_PATHS.jsbradge),
    godotjs: readSample("godotjs", options.godotjsSamplePath || DEFAULT_SAMPLE_PATHS.godotjs),
    csharp: readSample("csharp", options.csharpSamplePath || DEFAULT_SAMPLE_PATHS.csharp),
  };
  const blockers = [];
  for (const engine of Object.keys(samples)) {
    if (!samples[engine].sample) {
      blockers.push(`${engine}-sample-missing`);
    }
  }

  const presentSamples = Object.values(samples).map((item) => item.sample).filter(Boolean);
  const hasFixtureSample = presentSamples.some(isFixtureSample);
  const realSamples = presentSamples.filter((sample) => !isFixtureSample(sample));
  const environmentSamples = realSamples.length >= 2 ? realSamples : presentSamples;
  const sameDevice = environmentSamples.length >= 2 && allEqual(environmentSamples.map((sample) => stableJson(deviceIdentity(sample.device))));
  const sameGodotVersion = environmentSamples.length >= 2 && allEqual(environmentSamples.map((sample) => sample.godotVersion));
  const sameGodotMajorMinor = environmentSamples.length >= 2 && allEqual(environmentSamples.map((sample) => godotMajorMinor(sample.godotVersion)));
  const godotVersionCompatibility = sameGodotVersion
    ? "exact"
    : (sameGodotMajorMinor ? "same-major-minor" : (environmentSamples.length >= 2 ? "mismatch" : "missing"));
  const samePlatform = environmentSamples.length >= 2 && allEqual(environmentSamples.map((sample) => sample.platform));
  const sameBuildType = environmentSamples.length >= 2 && allEqual(environmentSamples.map((sample) => sample.buildType));
  const warnings = [];
  if (godotVersionCompatibility === "same-major-minor") {
    warnings.push("godot-patch-version-mismatch");
  }

  if (presentSamples.length === 3) {
    if (!sameDevice && (!hasFixtureSample || realSamples.length >= 2)) blockers.push("device-mismatch");
    if (godotVersionCompatibility === "mismatch" && (!hasFixtureSample || realSamples.length >= 2)) blockers.push("godot-version-mismatch");
    if (!samePlatform && (!hasFixtureSample || realSamples.length >= 2)) blockers.push("platform-mismatch");
    if (!sameBuildType && (!hasFixtureSample || realSamples.length >= 2)) blockers.push("build-type-mismatch");
    if (hasFixtureSample) blockers.push("fixture-sample-not-real");
  }

  const scenarios = CORE_SCENARIOS.map((name) => {
    const metrics = {
      jsbradge: metricFor(samples.jsbradge.sample, name),
      godotjs: metricFor(samples.godotjs.sample, name),
      csharp: metricFor(samples.csharp.sample, name),
    };
    const comparable = Boolean(
      sameDevice &&
      godotVersionCompatibility !== "mismatch" &&
      godotVersionCompatibility !== "missing" &&
      samePlatform &&
      sameBuildType &&
      hasFixtureSample === false &&
      metrics.jsbradge.present &&
      metrics.godotjs.present &&
      metrics.csharp.present,
    );
    if (presentSamples.length === 3 && hasFixtureSample === false && !comparable) {
      blockers.push(`scenario-not-comparable:${name}`);
    }
    return {
      name,
      comparable,
      jsbradge: metrics.jsbradge,
      godotjs: metrics.godotjs,
      csharp: metrics.csharp,
      ratios: comparable ? {
        jsbradgeToGodotJsAvg: round(metrics.jsbradge.avgNs / metrics.godotjs.avgNs),
        jsbradgeToCSharpAvg: round(metrics.jsbradge.avgNs / metrics.csharp.avgNs),
      } : {
        jsbradgeToGodotJsAvg: 0,
        jsbradgeToCSharpAvg: 0,
      },
    };
  });

  const externalPerformanceClaimAllowed =
    sameDevice === true &&
    godotVersionCompatibility !== "mismatch" &&
    godotVersionCompatibility !== "missing" &&
    hasFixtureSample === false &&
    scenarios.every((item) => item.comparable === true);

  return {
    schemaVersion: 1,
    sampleSource: "same-device-benchmark",
    generatedBy: "tools/godot-commercial-benchmark/write-comparison-report.cjs",
    generatedAt: options.generatedAt || new Date().toISOString(),
    sourceCommit: options.sourceCommit || gitHead(),
    requiresRealSamples: true,
    sameDevice,
    sameGodotVersion,
    sameGodotMajorMinor,
    godotVersionCompatibility,
    samePlatform,
    sameBuildType,
    hasFixtureSample,
    inputs: {
      jsbradge: inputSummary(samples.jsbradge),
      godotjs: inputSummary(samples.godotjs),
      csharp: inputSummary(samples.csharp),
    },
    scenarios,
    externalPerformanceClaimAllowed,
    blockers: Array.from(new Set(blockers)),
    warnings: Array.from(new Set(warnings)),
    claimBoundary: externalPerformanceClaimAllowed
      ? "same-device evidence is closed; compare scenario ratios before making any public claim"
      : "do not claim JsBradge performance parity or superiority until real same-device samples close this report",
  };
}

function writeComparisonReport(options = {}) {
  const outputPath = path.resolve(root, options.outputPath || OUTPUT_PATH);
  const report = createComparisonReport(options);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return { report, outputPath };
}

function validateSample(sample, expectedEngine) {
  assert.equal(sample.schemaVersion, 1);
  assert.equal(sample.engine, expectedEngine);
  assert.equal(sample.sampleSource, "measured-same-device-benchmark");
  assert.ok(typeof sample.buildType === "string" && sample.buildType.length > 0);
  assert.ok(typeof sample.platform === "string" && sample.platform.length > 0);
  assert.ok(typeof sample.godotVersion === "string" && sample.godotVersion.length > 0);
  assert.ok(typeof sample.jsEngine === "string" && sample.jsEngine.length > 0);
  assert.ok(sample.device && typeof sample.device === "object");
  assert.ok(Array.isArray(sample.scenarios));
  for (const scenario of sample.scenarios) {
    assert.ok(typeof scenario.name === "string" && scenario.name.length > 0);
    assert.ok(Number(scenario.iterations) >= 10000);
    for (const key of ["avgNs", "p50Ns", "p95Ns", "p99Ns", "maxNs"]) {
      assert.ok(Number.isFinite(Number(scenario[key])), `${scenario.name}.${key} must be numeric`);
    }
  }
}

function writeFixtureSample(engine, options = {}) {
  const outputPath = path.resolve(root, options.outputPath || DEFAULT_SAMPLE_PATHS[engine]);
  const base = engine === "jsbradge" ? 900 : (engine === "godotjs" ? 1000 : 700);
  const sample = {
    schemaVersion: 1,
    engine,
    sampleSource: "measured-same-device-benchmark",
    platform: options.platform || `${os.platform()}-${os.arch()}`,
    godotVersion: options.godotVersion || "4.6",
    jsEngine: engine === "csharp" ? "mono" : "v8",
    buildType: "release",
    device: {
      id: options.deviceId || "fixture-same-device",
      os: os.type(),
      cpu: os.cpus()[0]?.model || "unknown-cpu",
      gpu: "fixture-gpu",
      runtimeClass: "commercial-benchmark-fixture",
    },
    fixture: true,
    commit: gitHead(),
    scenarios: CORE_SCENARIOS.map((name, index) => metricScenario(name, base + index * 10)),
  };
  validateSample(sample, engine);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(sample, null, 2)}\n`, "utf8");
  return outputPath;
}

function readSample(engine, filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { present: false, source: "", sample: null };
  }
  const sample = JSON.parse(fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  validateSample(sample, engine);
  return {
    present: true,
    source: path.relative(root, filePath).replace(/\\/g, "/"),
    sample,
  };
}

function isFixtureSample(sample) {
  return Boolean(
    sample?.fixture === true ||
    sample?.device?.id === "fixture-same-device" ||
    sample?.device?.runtimeClass === "commercial-benchmark-fixture",
  );
}

function inputSummary(resolved) {
  if (!resolved.sample) {
    return { present: false, source: "" };
  }
  return {
    present: true,
    source: resolved.source,
    engine: resolved.sample.engine,
    platform: resolved.sample.platform,
    godotVersion: resolved.sample.godotVersion,
    jsEngine: resolved.sample.jsEngine,
    buildType: resolved.sample.buildType,
    fixture: isFixtureSample(resolved.sample),
    device: resolved.sample.device,
  };
}

function metricFor(sample, name) {
  const scenario = sample?.scenarios.find((item) => item.name === name);
  if (!scenario) {
    return emptyMetric();
  }
  return {
    present: true,
    avgNs: Number(scenario.avgNs),
    p50Ns: Number(scenario.p50Ns),
    p95Ns: Number(scenario.p95Ns),
    p99Ns: Number(scenario.p99Ns),
    maxNs: Number(scenario.maxNs),
    iterations: Number(scenario.iterations),
  };
}

function emptyMetric() {
  return {
    present: false,
    avgNs: 0,
    p50Ns: 0,
    p95Ns: 0,
    p99Ns: 0,
    maxNs: 0,
    iterations: 0,
  };
}

function metricScenario(name, avgNs) {
  return {
    name,
    iterations: 100000,
    avgNs,
    p50Ns: avgNs,
    p95Ns: Math.round(avgNs * 1.1),
    p99Ns: Math.round(avgNs * 1.2),
    maxNs: Math.round(avgNs * 1.4),
  };
}

function allEqual(values) {
  return values.length > 0 && values.every((value) => value === values[0]);
}

function stableJson(value) {
  return JSON.stringify(value, Object.keys(value || {}).sort());
}

function deviceIdentity(device) {
  return {
    id: device?.id || "",
    os: device?.os || "",
    cpu: device?.cpu || "",
    gpu: device?.gpu || "",
  };
}

function godotMajorMinor(version) {
  const match = String(version || "").match(/(\d+)\.(\d+)/);
  return match ? `${match[1]}.${match[2]}` : "";
}

function round(value) {
  return Number(Number(value).toFixed(6));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  return result.status === 0 ? result.stdout.trim() : "";
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    switch (arg) {
      case "--output":
        options.outputPath = next;
        index += 1;
        break;
      case "--jsbradge":
        options.jsbradgeSamplePath = path.resolve(root, next);
        index += 1;
        break;
      case "--godotjs":
        options.godotjsSamplePath = path.resolve(root, next);
        index += 1;
        break;
      case "--csharp":
        options.csharpSamplePath = path.resolve(root, next);
        index += 1;
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

if (require.main === module) {
  const result = writeComparisonReport(parseArgs(process.argv.slice(2)));
  console.log(`Godot commercial benchmark comparison written: ${path.relative(root, result.outputPath)}`);
  if (!result.report.externalPerformanceClaimAllowed) {
    console.log(`Performance claim disabled: ${result.report.blockers.join(",") || "comparison-not-closed"}`);
  }
}

module.exports = {
  CORE_SCENARIOS,
  createComparisonReport,
  writeComparisonReport,
  validateSample,
  writeFixtureSample,
};
