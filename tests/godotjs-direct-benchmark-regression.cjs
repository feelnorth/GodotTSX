#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  packageJson.scripts["generate:godotjs-direct-benchmark"],
  "node tools/godotjs-direct-benchmark/report-writer.cjs",
);
assert.equal(
  packageJson.scripts["validate:godotjs-direct-benchmark"],
  "node tools/godotjs-direct-benchmark/report-writer.cjs --validate",
);
assert.match(
  packageJson.scripts["test:godotjs-direct-benchmark"] || "",
  /tests\/godotjs-direct-benchmark-regression\.cjs/,
);
assert.match(
  packageJson.scripts["test:high-performance-commercial-next"] || "",
  /test:godotjs-direct-benchmark/,
);

const {
  CORE_SCENARIOS,
  createGodotJsDirectComparison,
  writeGodotJsDirectComparison,
  validateGodotJsDirectComparison,
} = require("../tools/godotjs-direct-benchmark/report-writer.cjs");

assert.deepEqual(CORE_SCENARIOS, [
  "object_create_free",
  "method_call",
  "property_get_set",
  "vector3_write",
  "builtin_vector_method",
  "signal_callback",
]);

const pending = createGodotJsDirectComparison();
assert.equal(pending.finalGodotJsDirectComparisonClosed, false);
assert.equal(pending.finalGodotJsPerformanceClaimAllowed, false);
assert.equal(pending.requiresRealSamples, true);
assert.equal(pending.reason, "missing-real-samples");
assert.ok(pending.blockers.includes("godotjs-measured-sample-missing"));
validateGodotJsDirectComparison(pending);

const device = {
  os: "Windows 11",
  cpu: "same-cpu",
  gpu: "same-gpu",
  runtimeClass: "godot-v8-native",
};
const common = {
  schemaVersion: 1,
  sampleSource: "measured-same-device-benchmark",
  platform: "windows-x64",
  godotVersion: "4.6.2",
  jsEngine: "v8",
  buildType: "release",
  device,
};

const jsbradgeFast = {
  ...common,
  engine: "jsbradge",
  scenarios: CORE_SCENARIOS.map((name, index) => scenario(name, 4000 + index * 10)),
};
const godotjsSlow = {
  ...common,
  engine: "godotjs",
  scenarios: CORE_SCENARIOS.map((name, index) => scenario(name, 5000 + index * 10)),
};
const closed = createGodotJsDirectComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: godotjsSlow,
});
assert.equal(closed.finalGodotJsDirectComparisonClosed, true);
assert.equal(closed.finalGodotJsPerformanceClaimAllowed, true);
assert.equal(closed.summary.totalCoreScenarios, CORE_SCENARIOS.length);
assert.equal(closed.summary.jsbradgeNotSlowerScenarios, CORE_SCENARIOS.length);
assert.equal(closed.scenarios.every(item => item.jsbradgeNotSlower === true), true);
validateGodotJsDirectComparison(closed);

const patchVersionDifference = createGodotJsDirectComparison({
  jsbradgeSample: {
    ...jsbradgeFast,
    godotVersion: "4.6.2-stable (official)",
  },
  godotjsSample: {
    ...godotjsSlow,
    godotVersion: "4.6.1",
  },
});
assert.equal(patchVersionDifference.finalGodotJsDirectComparisonClosed, true);
assert.equal(patchVersionDifference.finalGodotJsPerformanceClaimAllowed, true);
assert.equal(patchVersionDifference.environment.sameGodotVersion, false);
assert.equal(patchVersionDifference.environment.sameGodotMajorMinor, true);
assert.equal(patchVersionDifference.environment.godotVersionCompatibility, "same-major-minor");
assert.ok(patchVersionDifference.warnings.includes("godot-patch-version-mismatch"));
assert.equal(patchVersionDifference.blockers.includes("godot-version-mismatch"), false);
validateGodotJsDirectComparison(patchVersionDifference);

const editorHeadlessClosed = createGodotJsDirectComparison({
  jsbradgeSample: {
    ...jsbradgeFast,
    buildType: "editor-headless",
  },
  godotjsSample: {
    ...godotjsSlow,
    buildType: "editor-headless",
  },
});
assert.equal(editorHeadlessClosed.finalGodotJsDirectComparisonClosed, true);
assert.equal(editorHeadlessClosed.finalGodotJsPerformanceClaimAllowed, true);
assert.equal(editorHeadlessClosed.environment.sameBuildType, true);
validateGodotJsDirectComparison(editorHeadlessClosed);

const jsbradgeNotEquivalent = {
  ...common,
  engine: "jsbradge",
  scenarios: CORE_SCENARIOS.map((name, index) => ({
    ...scenario(name, 3000 + index * 10),
    comparableWithGodotJS: name !== "object_create_free",
    comparabilityNote: name === "object_create_free" ? "not equivalent with GodotJS new/free" : "",
  })),
};
const notEquivalent = createGodotJsDirectComparison({
  jsbradgeSample: jsbradgeNotEquivalent,
  godotjsSample: godotjsSlow,
});
assert.equal(notEquivalent.finalGodotJsDirectComparisonClosed, false);
assert.equal(notEquivalent.finalGodotJsPerformanceClaimAllowed, false);
assert.ok(notEquivalent.blockers.includes("non-equivalent-core-scenario:object_create_free"));
assert.equal(notEquivalent.scenarios.find(item => item.name === "object_create_free").comparable, false);
validateGodotJsDirectComparison(notEquivalent);

const jsbradgeSlow = {
  ...common,
  engine: "jsbradge",
  scenarios: CORE_SCENARIOS.map((name, index) =>
    scenario(name, name === "vector3_write" ? 9000 : 4000 + index * 10),
  ),
};
const blocked = createGodotJsDirectComparison({
  jsbradgeSample: jsbradgeSlow,
  godotjsSample: godotjsSlow,
});
assert.equal(blocked.finalGodotJsDirectComparisonClosed, true);
assert.equal(blocked.finalGodotJsPerformanceClaimAllowed, false);
assert.ok(blocked.blockers.includes("slower-than-godotjs:vector3_write"));
validateGodotJsDirectComparison(blocked);

const mismatch = createGodotJsDirectComparison({
  jsbradgeSample: jsbradgeFast,
  godotjsSample: {
    ...godotjsSlow,
    jsEngine: "quickjs",
  },
});
assert.equal(mismatch.finalGodotJsDirectComparisonClosed, false);
assert.equal(mismatch.finalGodotJsPerformanceClaimAllowed, false);
assert.ok(mismatch.blockers.includes("js-engine-mismatch"));
validateGodotJsDirectComparison(mismatch);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-godotjs-benchmark-"));
const jsbradgePath = path.join(tmp, "jsbradge.json");
const godotjsPath = path.join(tmp, "godotjs.json");
fs.writeFileSync(jsbradgePath, `${JSON.stringify(jsbradgeFast, null, 2)}\n`, "utf8");
fs.writeFileSync(godotjsPath, `${JSON.stringify(godotjsSlow, null, 2)}\n`, "utf8");
const imported = createGodotJsDirectComparison({
  jsbradgeSamplePath: jsbradgePath,
  godotjsSamplePath: godotjsPath,
});
assert.equal(imported.inputs.jsbradge.source.endsWith("jsbradge.json"), true);
assert.equal(imported.inputs.godotjs.source.endsWith("godotjs.json"), true);
assert.equal(imported.finalGodotJsPerformanceClaimAllowed, true);

const outputPath = path.join(tmp, "comparison.json");
const written = writeGodotJsDirectComparison({
  jsbradgeSamplePath: jsbradgePath,
  godotjsSamplePath: godotjsPath,
  output: outputPath,
  generatedAt: "2026-06-30T00:00:00.000Z",
  sourceCommit: "test-commit",
});
const markdown = fs.readFileSync(written.markdownPath, "utf8");
assert.match(markdown, /GodotJS 直连性能对比报告/);
assert.match(markdown, /性能声明允许：是/);
assert.doesNotMatch(markdown, /\{report\./);
assert.doesNotMatch(markdown, new RegExp(["\\u9429", "\\u6fb9", "\\u8930", "\\u951f"].join("|"), "u"));

console.log("GodotJS direct benchmark regression passed.");

function scenario(name, avgNs) {
  return {
    name,
    iterations: name.includes("10k") ? 100000 : 20000,
    avgNs,
    p50Ns: avgNs,
    p95Ns: Math.round(avgNs * 1.1),
    p99Ns: Math.round(avgNs * 1.2),
    maxNs: Math.round(avgNs * 1.4),
    allocBytesPerOp: 0,
    peakMemoryBytes: 1024 * 1024,
  };
}
