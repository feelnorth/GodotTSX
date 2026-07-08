#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const reportPath = path.join(root, ".generated/godot-commercial-benchmark/comparison.json");
const { createComparisonReport, writeFixtureSample } = require("../tools/godot-commercial-benchmark/write-comparison-report.cjs");

assert.equal(
  packageJson.scripts["generate:godot-commercial-benchmark"],
  "node tools/godot-commercial-benchmark/write-comparison-report.cjs",
);
assert.match(
  packageJson.scripts["test:godot-commercial-benchmark"],
  /node tests\/godot-commercial-benchmark-regression\.cjs/,
);
assert.match(
  packageJson.scripts["test:godot-commercial-benchmark"],
  /test:godot-commercial-benchmark-runners/,
);

assert.ok(fs.existsSync(path.join(root, "tools/godot-commercial-benchmark/run-jsbradge-benchmark.cjs")));
assert.ok(fs.existsSync(path.join(root, "tools/godot-commercial-benchmark/run-godotjs-benchmark.cjs")));
assert.ok(fs.existsSync(path.join(root, "tools/godot-commercial-benchmark/run-csharp-benchmark.cjs")));
assert.ok(fs.existsSync(reportPath), "commercial benchmark comparison report must exist");

const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));

assert.equal(report.schemaVersion, 1);
assert.equal(report.sampleSource, "same-device-benchmark");
assert.equal(report.generatedBy, "tools/godot-commercial-benchmark/write-comparison-report.cjs");
assert.equal(report.sourceCommit, currentCommit(), "commercial benchmark report must bind to current HEAD");
assert.equal(report.requiresRealSamples, true);
assert.equal(
  report.externalPerformanceClaimAllowed,
  report.sameDevice === true &&
    report.godotVersionCompatibility !== "mismatch" &&
    report.sameBuildType === true &&
    report.hasFixtureSample === false &&
    report.scenarios.every((item) => item.comparable === true),
);

for (const engine of ["jsbradge", "godotjs", "csharp"]) {
  assert.equal(typeof report.inputs[engine].present, "boolean");
}

for (const scenario of ["object_create_free", "method_call", "property_get_set", "vector3_write", "builtin_vector_method", "signal_callback"]) {
  const item = report.scenarios.find((candidate) => candidate.name === scenario);
  assert.ok(item, `missing scenario ${scenario}`);
  assert.ok(Number.isFinite(item.jsbradge.avgNs));
  assert.ok(Number.isFinite(item.godotjs.avgNs));
  assert.ok(Number.isFinite(item.csharp.avgNs));
}

if (!report.inputs.jsbradge.present || !report.inputs.godotjs.present || !report.inputs.csharp.present) {
  assert.equal(report.externalPerformanceClaimAllowed, false);
  assert.ok(report.blockers.some((item) => item.endsWith("-sample-missing")));
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-commercial-benchmark-"));
const fixturePaths = {
  jsbradge: path.join(tmp, "jsbradge.json"),
  godotjs: path.join(tmp, "godotjs.json"),
  csharp: path.join(tmp, "csharp.json"),
};
writeFixtureSample("jsbradge", { outputPath: fixturePaths.jsbradge });
writeFixtureSample("godotjs", { outputPath: fixturePaths.godotjs });
writeFixtureSample("csharp", { outputPath: fixturePaths.csharp });
const fixtureReport = createComparisonReport({
  jsbradgeSamplePath: fixturePaths.jsbradge,
  godotjsSamplePath: fixturePaths.godotjs,
  csharpSamplePath: fixturePaths.csharp,
});
assert.equal(fixtureReport.sameDevice, true);
assert.equal(fixtureReport.sameGodotVersion, true);
assert.equal(fixtureReport.externalPerformanceClaimAllowed, false);
assert.ok(fixtureReport.blockers.includes("fixture-sample-not-real"));

for (const fixturePath of Object.values(fixturePaths)) {
  const sample = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
  delete sample.fixture;
  fs.writeFileSync(fixturePath, `${JSON.stringify(sample, null, 2)}\n`, "utf8");
}
const legacyFixtureReport = createComparisonReport({
  jsbradgeSamplePath: fixturePaths.jsbradge,
  godotjsSamplePath: fixturePaths.godotjs,
  csharpSamplePath: fixturePaths.csharp,
});
assert.equal(legacyFixtureReport.sameDevice, true);
assert.equal(legacyFixtureReport.sameGodotVersion, true);
assert.equal(legacyFixtureReport.externalPerformanceClaimAllowed, false);
assert.ok(legacyFixtureReport.blockers.includes("fixture-sample-not-real"));

const realJsBradgePath = path.join(tmp, "real-jsbradge.json");
const realGodotJsPath = path.join(tmp, "real-godotjs.json");
const staleCSharpFixturePath = path.join(tmp, "stale-csharp-fixture.json");
fs.writeFileSync(realJsBradgePath, realSample("jsbradge", "4.6.2-stable (official)"), "utf8");
fs.writeFileSync(realGodotJsPath, realSample("godotjs", "4.6.1"), "utf8");
writeFixtureSample("csharp", {
  outputPath: staleCSharpFixturePath,
  platform: "fixture-platform",
  godotVersion: "fixture-version",
  deviceId: "fixture-stale-device",
});
const mixedRealAndFixtureReport = createComparisonReport({
  jsbradgeSamplePath: realJsBradgePath,
  godotjsSamplePath: realGodotJsPath,
  csharpSamplePath: staleCSharpFixturePath,
});
assert.equal(mixedRealAndFixtureReport.externalPerformanceClaimAllowed, false);
assert.equal(mixedRealAndFixtureReport.sameDevice, true);
assert.equal(mixedRealAndFixtureReport.sameGodotVersion, false);
assert.equal(mixedRealAndFixtureReport.sameGodotMajorMinor, true);
assert.equal(mixedRealAndFixtureReport.godotVersionCompatibility, "same-major-minor");
assert.ok(mixedRealAndFixtureReport.warnings.includes("godot-patch-version-mismatch"));
assert.equal(mixedRealAndFixtureReport.samePlatform, true);
assert.ok(mixedRealAndFixtureReport.blockers.includes("fixture-sample-not-real"));
assert.equal(mixedRealAndFixtureReport.blockers.includes("device-mismatch"), false);
assert.equal(mixedRealAndFixtureReport.blockers.includes("godot-version-mismatch"), false);
assert.equal(mixedRealAndFixtureReport.blockers.includes("platform-mismatch"), false);
assert.equal(mixedRealAndFixtureReport.blockers.some((item) => item.startsWith("scenario-not-comparable:")), false);

const realCSharpPath = path.join(tmp, "real-csharp.json");
fs.writeFileSync(realJsBradgePath, realSample("jsbradge", "4.6.2-stable (official)", "godot-v8-native"), "utf8");
fs.writeFileSync(realGodotJsPath, realSample("godotjs", "4.6.1", "godot-v8-native"), "utf8");
fs.writeFileSync(realCSharpPath, realSample("csharp", "4.6.2-stable (official)", "godot-dotnet-csharp"), "utf8");
const realDifferentRuntimeReport = createComparisonReport({
  jsbradgeSamplePath: realJsBradgePath,
  godotjsSamplePath: realGodotJsPath,
  csharpSamplePath: realCSharpPath,
});
assert.equal(realDifferentRuntimeReport.sameDevice, true);
assert.equal(realDifferentRuntimeReport.sameBuildType, true);
assert.equal(realDifferentRuntimeReport.externalPerformanceClaimAllowed, true);
assert.equal(realDifferentRuntimeReport.blockers.includes("device-mismatch"), false);

console.log("Godot commercial benchmark regression passed.");

function realSample(engine, godotVersion = "4.6.2", runtimeClass = "godot-v8-native") {
  return `${JSON.stringify({
    schemaVersion: 1,
    engine,
    sampleSource: "measured-same-device-benchmark",
    platform: "windows-x64",
    godotVersion,
    jsEngine: engine === "csharp" ? "mono" : "v8",
    buildType: "release",
    device: {
      os: "Windows",
      cpu: "same-cpu",
      gpu: "same-gpu",
      runtimeClass,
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

function currentCommit() {
  return childProcess.execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
}
