"use strict";
// Consume completed non-timing evidence only. No Runtime/process launch and
// no claim that a visit count is a component timing measurement.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const assert = require("node:assert/strict");
const files = process.argv.slice(2); assert.equal(files.length, 4);
const sha = p => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
function read(file) {
  const e = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(e.status, 0); assert.equal(e.failure, null);
  assert.equal(e.canonicalEvidence, false); assert.equal(e.perCallTimingCollected, false);
  assert.equal(e.etwCollected, false); assert.equal(e.measuredElapsedUsec, null);
  assert.equal(e.iterations, 1024); assert.equal(e.result.result.ok, true);
  assert.equal(e.build.bindingProfile, "speed"); assert.equal(e.build.testProbes, true);
  assert.equal(e.build.valueFast, false); assert.equal(e.build.directEngineCalls, false);
  const before = e.result.before.quickjs.typedObjectArena;
  const after = e.result.after.quickjs.typedObjectArena;
  const delta = key => { assert.ok(Number.isFinite(before[key]) && Number.isFinite(after[key]), key); return after[key] - before[key]; };
  assert.equal(after.activeRecordCount, before.activeRecordCount);
  assert.equal(delta("receiverTurnPinAcquireCount"), delta("receiverTurnPinReleaseCount"));
  assert.equal(after.pendingNativeDestroyCount, 0); assert.equal(after.pendingGcReleaseCount, 0);
  assert.equal(after.nodeStateQueryFailureCount, 0);
  assert.equal(e.teardown.lastBackendSessionTeardown.ok, true);
  const final = e.teardown.lastBackendSessionTeardown.typedObjectArenaAfter;
  for (const key of ["activeRecordCount", "pendingGcReleaseCount", "pendingNativeDestroyCount", "pendingRefTransitionCount",
    "identityMapEntryCount", "receiverTurnPinCount", "engineObjectHostLiveBindingCount"]) assert.equal(final[key], 0, key);
  return { file, sha256: sha(file), e, before, after, delta };
}
const [oldLive, oldChurn, live, churn] = files.map(read);
const results = [];
for (const [before, after, kind] of [[oldLive, live, "pin-saturation"], [oldChurn, churn, "pin-saturated-churn"]]) {
  assert.equal(before.e.kind, kind); assert.equal(after.e.kind, kind);
  assert.equal(before.e.runtimeSha256, "c22020b072e8ab659653b4514485df1cd3e7ee46bb71569e6b0afaad2afefa30");
  assert.equal(before.e.hostSha256, after.e.hostSha256);
  assert.equal(before.e.workloadSha256, after.e.workloadSha256);
  assert.deepEqual(before.e.bundleModuleSha256, after.e.bundleModuleSha256);
  assert.deepEqual(before.e.result.result, after.e.result.result);
  for (const key of ["receiverTurnPinAcquireCount", "receiverTurnPinReleaseCount", "receiverTurnPinFallbackCount",
    "receiverTurnPinAdmissionReuseCount", "objectArgumentResolveCount", "recordContextValidationCount", "nativeDestroyCount", "gcReleaseCount"]) {
    assert.equal(before.delta(key), after.delta(key), kind + ": preserved " + key);
  }
  assert.equal(after.delta("receiverTurnPinCleanupScanCount"), 0, "unchanged live pins must not scan");
  assert.equal(after.delta("receiverTurnPinCleanupVisitedCount"), 0);
  assert.equal(after.delta("receiverTurnPinCleanupSkippedCount"), after.delta("receiverTurnPinFallbackCount"));
  results.push({ kind, baseline: { file: before.file, sha256: before.sha256 }, repaired: { file: after.file, sha256: after.sha256 },
    fallbackCount: after.delta("receiverTurnPinFallbackCount"),
    derivedBaselineVisits: before.delta("receiverTurnPinFallbackCount") * 64,
    measuredRepairedVisits: after.delta("receiverTurnPinCleanupVisitedCount"),
    nativeDestroyCount: after.delta("nativeDestroyCount"),
    activeRecords: after.after.activeRecordCount, teardownClosed: true });
}
assert.equal(live.e.result.result.calls, 1048576);
assert.equal(live.delta("receiverTurnPinFallbackCount"), 917504);
assert.equal(live.delta("nativeDestroyCount"), 0); assert.equal(live.delta("gcReleaseCount"), 0);
assert.equal(churn.delta("nativeDestroyCount"), 1024);
assert.equal(live.e.runtimeSha256, churn.e.runtimeSha256);
assert.equal(live.e.sourceFingerprint, churn.e.sourceFingerprint);
const output = path.resolve(".generated-checks/v8-pin-saturation", `audit-${Date.now()}-${process.pid}.json`);
const report = { schema: "jsbradge-v8-pin-saturation-nontiming-audit-v1", generatedAt: new Date().toISOString(),
  runtimeSha256: live.e.runtimeSha256, sourceFingerprint: live.e.sourceFingerprint, hostSha256: live.e.hostSha256,
  runtimeLaunchedByAudit: false, timingCollected: false, formalBenchmarkRepeated: false, nsImprovementVerified: false,
  baselineVisitClassification: "derived from non-timing fallback count and the sealed pre-fix full-live-list source path, not timed", results };
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
console.log(JSON.stringify({ output, sha256: sha(output), ...report }, null, 2));
