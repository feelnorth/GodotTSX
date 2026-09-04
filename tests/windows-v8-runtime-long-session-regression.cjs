#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runnerPath = path.join(
  root,
  "tools/windows-v8-runtime-validation/run-long-session.cjs",
);
const samplerPath = path.join(
  root,
  "tools/windows-v8-runtime-validation/run-process-with-memory-sampling.ps1",
);
const fixturePath = path.join(
  root,
  "godot-js-bridge-demo/tests/headless_windows_v8_long_session_validation.gd",
);
for (const filePath of [runnerPath, samplerPath, fixturePath]) {
  assert.ok(fs.existsSync(filePath), `缺少长会话文件：${filePath}`);
}

const runner = fs.readFileSync(runnerPath, "utf8");
const sampler = fs.readFileSync(samplerPath, "utf8");
const fixture = fs.readFileSync(fixturePath, "utf8");
const packageJson = JSON.parse(
  fs.readFileSync(path.join(root, "package.json"), "utf8"),
);

assert.equal(
  packageJson.scripts["test:windows-v8-runtime-long-session"],
  "node tools/windows-v8-runtime-validation/run-long-session.cjs",
);
for (const marker of [
  "processCountDefault = 3",
  "cycleCount = 12",
  "sampleIntervalMs = 250",
  "minimumOsSampleCount = 20",
  "minimumObservationMs = (minimumOsSampleCount + 2) * sampleIntervalMs",
  "maximumWorkingSetMedianDeltaBytes = 32 * 1024 * 1024",
  "maximumPrivateBytesMedianDeltaBytes = 32 * 1024 * 1024",
  "assertNativeRuntimeArtifactFresh",
  "createWindowsV8BuildDescriptor",
  "lifetimeBackend: runtimeProvenance.build.lifetimeBackend",
  "--runtime-artifact",
  "--output-root",
  "options.outputRoot === null",
  "testProbes: false",
  "sequential-independent-projects",
  "performanceComparisonAllowed: false",
  "windows_v8_long_session_report:",
]) {
  assert.match(runner, new RegExp(escapeRegExp(marker), "u"), marker);
}
for (const marker of [
  "Start-Process",
  "-WindowStyle Hidden",
  "WorkingSet64",
  "PrivateMemorySize64",
  "PagedMemorySize64",
  "VirtualMemorySize64",
  "PeakWorkingSet64",
  "Stop-Process -Id $process.Id",
  "jsbradge-windows-process-memory-samples-v1",
]) {
  assert.match(sampler, new RegExp(escapeRegExp(marker), "u"), marker);
}
assert.doesNotMatch(sampler, /Get-Process\s+-Name|Stop-Process\s+-Name/u);
for (const marker of [
  "DEFAULT_CYCLE_COUNT := 12",
  "DEFAULT_DISPATCH_PER_CYCLE := 250",
  "DEFAULT_MINIMUM_OBSERVATION_MS := 5500",
  "EXPECTED_PERSISTENT_INSTANCE_COUNT := 3",
  "LongSessionTemporaryNode",
  "queue_free()",
  "run_runtime_gc",
  "reload_bundle",
  "dispose_runtime",
  "finalScriptRecordCount",
  "finalPayloadStoreTotal",
  "observationElapsedMs",
  "while observation_elapsed_ms < minimum_observation_ms",
  "teardownClosed",
]) {
  assert.match(fixture, new RegExp(escapeRegExp(marker), "u"), marker);
}
assert.doesNotMatch(fixture, /finalObjectStoreTotal/u);
const {
  analyzeWorker,
  median,
  nearestMemorySample,
  parseArgs,
  shouldExcludeProjectCopyPath,
} = require(runnerPath);
assert.equal(median([7, 1, 4]), 4);
assert.equal(median([8, 2, 4, 6]), 5);
assert.equal(parseArgs([]).processCount, 3);
assert.equal(parseArgs(["--process-count", "1"]).processCount, 1);
assert.throws(() => parseArgs(["--process-count", "0"]));
for (const excludedPath of [
  ".godot",
  ".generated-checks/old-report.json",
  "build/windows/old-output.bin",
  "export_templates/windows.pck",
  "addons/jsbradge_runtime/bin/android/release/runtime.so",
]) {
  assert.equal(
    shouldExcludeProjectCopyPath(excludedPath),
    true,
    `长会话复制器必须排除无关输入：${excludedPath}`,
  );
}
assert.equal(
  shouldExcludeProjectCopyPath("scenes/native_script_slot/editor_commercial_runtime_demo.tscn"),
  false,
);

const MiB = 1024 * 1024;
const samples = [];
for (let index = 0; index < 26; index += 1) {
  const timestampUnixMs = 1000 + index * 500;
  const cycle = Math.max(0, Math.floor((timestampUnixMs - 1000) / 1000));
  samples.push({
    timestampUnixMs,
    workingSetBytes: 100 * MiB + Math.max(0, cycle - 2) * MiB,
    privateBytes: 200 * MiB + Math.max(0, cycle - 2) * 512 * 1024,
    pagedMemoryBytes: 64 * MiB,
    virtualMemoryBytes: 512 * MiB,
    handleCount: 100,
    threadCount: 12,
  });
}
assert.equal(nearestMemorySample(samples, 6250).sample.timestampUnixMs, 6000);

const progress = [];
for (let cycle = 1; cycle <= 12; cycle += 1) {
  progress.push({
    phase: "cycle",
    cycle,
    timestampUnixMs: 1000 + cycle * 1000,
    scriptRecordCount: 3,
    instanceCount: 3,
    payloadStoreTotal: 6,
    dispatchCount: cycle * 250,
    failedDispatchCount: 0,
    reloadCount: cycle,
    memoryUsedSize: 2 * MiB,
    mallocSize: MiB,
    arenaActiveRecordCount: 3,
    arenaEngineObjectHostLiveBindingCount: 3,
    arenaPendingGcReleaseCount: 0,
    arenaPendingNativeDestroyCount: 0,
    arenaSignalCacheCount: 3,
  });
}
progress.push({
  phase: "disposed",
  cycle: 12,
  timestampUnixMs: 13500,
  scriptRecordCount: 0,
  payloadStoreTotal: 0,
  teardownOk: true,
});
const runtimeReport = {
  ok: true,
  cycleCount: 12,
  reloadCount: 12,
  failedDispatchCount: 0,
  baselineScriptRecordCount: 3,
  baselinePayloadStoreTotal: 6,
  finalScriptRecordCount: 0,
  finalPayloadStoreTotal: 0,
  observationElapsedMs: 14000,
  teardownClosed: true,
  engine: "v8",
  dispatcherBackend: "native-typed-binding",
};
const memoryReport = {
  schema: "jsbradge-windows-process-memory-samples-v1",
  timedOut: false,
  exitCode: 0,
  processId: 1234,
  durationMs: 14000,
  samples,
};
const analysis = analyzeWorker({
  workerIndex: 1,
  memoryReport,
  progress,
  runtimeReport,
});
assert.equal(analysis.osSampleCount, samples.length);
assert.equal(
  analysis.cycleSeries.every(item => item.arenaEngineObjectHostLiveBindingCount === 3),
  true,
);
assert.ok(analysis.workingSetMedianDeltaBytes > 0);
assert.ok(analysis.workingSetMedianDeltaBytes < 32 * MiB);

const leakingMemory = JSON.parse(JSON.stringify(memoryReport));
for (const sample of leakingMemory.samples) {
  if (sample.timestampUnixMs >= 11000) {
    sample.workingSetBytes += 64 * MiB;
    sample.privateBytes += 64 * MiB;
  }
}
assert.throws(
  () => analyzeWorker({
    workerIndex: 2,
    memoryReport: leakingMemory,
    progress,
    runtimeReport,
  }),
  /Working Set 增长超门槛/u,
);

console.log("Windows V8 长会话内存 soak regression passed.");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
