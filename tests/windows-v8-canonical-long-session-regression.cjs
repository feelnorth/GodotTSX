"use strict";
const assert = require("node:assert/strict"), vm = require("node:vm");
const { readCanonicalCommercialContract } = require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");
const { entrySource, fixtureSource } = require("../tools/windows-v8-runtime-validation/canonical-long-session-source.cjs");
const { analyzeCanonicalWorker } = require("../tools/windows-v8-runtime-validation/canonical-long-session-evidence.cjs");
const spec = readCanonicalCommercialContract().contract.longSession, MiB = 1048576, base = 1700000000000;
new vm.Script(entrySource(spec));
const gd = fixtureSource(spec);
assert.doesNotMatch(gd, /var initialized[^\n]*initialize_runtime/u, "initialize_runtime是void，不能把返回值当Dictionary。");
assert.match(gd, /var initialized: Dictionary = runtime\.call\("get_runtime_health"\)/u);
for (const marker of ["run_runtime_gc", "reload_bundle", "long.verify", "previous_ids", "active_started", "target_ms", "while Time.get_ticks_msec()", "get_methodbind_ptrcall_report", "dispose_runtime"])
  assert.ok(gd.includes(marker), marker);
assert.match(gd, /if not await _record_cycle\(boundary_dir, \{"phase": "cycle",[\s\S]*?\}\): return\n  var cleaned:/u);
const recorder = gd.slice(gd.indexOf("func _record_cycle("), gd.indexOf("func _prepare("));
assert.match(recorder, /record\["timestampUnixMs"\] = int\(Time\.get_unix_time_from_system\(\) \* 1000\.0\)\n  if not await _sample_cycle\(boundary_dir, cycle\): return false\n  var ack :=[^\n]*"timestampUnixMs"[^\n]+\n  _write_progress\(record\)\n  _write_progress\(ack\)/u);
const handshake = gd.slice(gd.indexOf("func _sample_cycle("), gd.indexOf("func _record_cycle("));
assert.doesNotMatch(handshake, /_emit\(|_write_progress\(|JSON\.stringify\(|progress\./u);
const zeroArena = { engineObjectHostSessionOpen: false };
for (const key of ["activeRecordCount", "identityMapEntryCount", "signalConnectionCacheEntryCount", "engineObjectHostLiveBindingCount",
  "engineObjectHostCallbacksInFlight", "pendingGcReleaseCount", "pendingNativeDestroyCount", "pendingRefTransitionCount", "rejectedRefTransitionCount", "jsOwnedNodeCount"]) zeroArena[key] = 0;
const nativeZero = {};
for (const key of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount"]) nativeZero[key] = 0;
const teardown = { ok: true, allBackendsDisposed: true, nativeVariantSafepointError: 0, nativeVariantTeardownError: 0,
  typedObjectArenaAfter: zeroArena, nativeVariantAfter: nativeZero, variantCellAfter: { activeCount: 0 } };
const ids = Array.from({ length: spec.persistentNativeWrappers }, (_, i) => String(i + 100));
const runtimeReport = { ok: true, activeElapsedMs: 1800000, cleanup: { retiredWrapperRejected: true },
  sessions: Array.from({ length: 13 }, () => ({ ok: true, persistentNativeWrappers: 2048, identities: ids })),
  finalHealth: { quickjs: { engine: "v8" }, lastBackendSessionTeardown: teardown },
  finalHandles: { activeHandleCount: 0 }, finalSnapshot: { initialized: false, instanceCount: 0,
    dispatcherBackend: "native-typed-binding", scriptRecords: {}, dispatcherStats: { payloadStore: { total: 0, objectCount: 0 } } } };
const progress = [{ phase: "ready", cycle: 0, processId: 12345, timestampUnixMs: base }], samples = [];
const metrics = { workingSetBytes: 200 * MiB, privateBytes: 250 * MiB, peakWorkingSetBytes: 250 * MiB };
for (let cycle = 1; cycle <= 60; cycle++) {
  const stamp = base + cycle * 30000;
  const periodic = cycle >= 58 ? { ...metrics, workingSetBytes: 240 * MiB, privateBytes: 290 * MiB } : metrics;
  samples.push({ timestampUnixMs: stamp - 5, ...periodic }, { timestampUnixMs: stamp + 100, cycleBoundary: cycle, ...metrics },
    { timestampUnixMs: stamp + 150, ...periodic });
  progress.push({ phase: "cycle", cycle, timestampUnixMs: stamp,
    activeElapsedMs: cycle * 30000, gcRunCount: cycle, reloadCount: Math.floor(cycle / 5),
    work: { ok: true, cycle, persistentNativeWrappers: 2048, typedApiOperations: 4096, sceneChurn: 256, signalCallbacks: 768, checksum: 1 },
    verify: { ok: true, persistentNativeWrappers: 2048 }, reload: { ok: true, runtimeReady: true }, reloadTeardown: teardown,
    arena: { ...zeroArena, engineObjectHostSessionOpen: true, activeRecordCount: 2049, identityMapEntryCount: 2049 } },
  { phase: "memory-sampled", cycle, timestampUnixMs: stamp + 125 });
}
progress.push({ phase: "disposed", cycle: 60, timestampUnixMs: base + 1800200 });
const input = { workerIndex: 1, spec, runtimeReport, progress, memory: { schema: "jsbradge-windows-process-memory-samples-v1",
  exitCode: 0, timedOut: false, limitReason: null, processId: 12345, durationMs: 1800300, cycleBoundaryCount: 60, samples } };
const result = analyzeCanonicalWorker(input); assert.equal(result.durationMinutes, 30); assert.equal(result.cycleSeries.length, 60);
assert.equal(result.workingSetMedianDeltaBytes, 0); assert.equal(result.privateBytesMedianDeltaBytes, 0);
assert.equal(result.maximumPrivateBytesPeakBytes, 290 * MiB);
assert.ok(result.cycleSeries.every(cycle => cycle.sampleDistanceMs === 100));
const cycleSample = (test, cycle) => test.memory.samples.find(sample => sample.cycleBoundary === cycle);
const clone = () => JSON.parse(JSON.stringify(input));
const onTimeLimit = clone();
onTimeLimit.progress[1].timestampUnixMs -= 650;
assert.equal(analyzeCanonicalWorker(onTimeLimit).cycleSeries[0].sampleDistanceMs, 750);
for (const [field, verdictField, reason] of [["workingSetBytes", "workingSetMedianDeltaBytes", /Working Set中位数增量超门/u],
  ["privateBytes", "privateBytesMedianDeltaBytes", /Private Bytes中位数增量超门/u]]) {
  const threshold = clone();
  for (const cycle of [58, 59, 60]) cycleSample(threshold, cycle)[field] += 32 * MiB;
  assert.equal(analyzeCanonicalWorker(threshold)[verdictField], 32 * MiB);
  for (const cycle of [58, 59, 60]) cycleSample(threshold, cycle)[field]++;
  assert.throws(() => analyzeCanonicalWorker(threshold), reason);
}
let rejected = 0;
for (const mutate of [
  x => { x.runtimeReport.activeElapsedMs = 1799999; }, x => { x.memory.timedOut = true; },
  x => { x.memory.limitReason = "private-bytes-exceeded"; }, x => { x.memory.samples[20].privateBytes = 385 * MiB; },
  x => { x.memory.samples[20].peakWorkingSetBytes = 513 * MiB; },
  x => { x.progress.splice(1, 1); }, x => { x.progress[1].work.typedApiOperations--; },
  x => { x.progress[1].work.sceneChurn--; }, x => { x.progress[1].work.signalCallbacks--; },
  x => { x.progress[1].gcRunCount = 0; }, x => { x.progress[9].reloadCount = 0; },
  x => { x.progress[3].arena.pendingNativeDestroyCount = 1; },
  x => { x.progress[3].timestampUnixMs += 10000; },
  x => { x.runtimeReport.sessions[4].identities[0] = "changed"; },
  x => { x.runtimeReport.finalHandles.activeHandleCount = 1; },
  x => { x.runtimeReport.finalSnapshot.dispatcherStats.payloadStore.objectCount = 1; },
  x => { x.runtimeReport.finalHealth.lastBackendSessionTeardown.typedObjectArenaAfter.identityMapEntryCount = 1; },
  x => { delete x.memory.cycleBoundaryCount; },
  x => { delete cycleSample(x, 59).cycleBoundary; },
  x => { cycleSample(x, 59).cycleBoundary = 58; },
  x => { const a = cycleSample(x, 59), b = cycleSample(x, 60); a.cycleBoundary = 60; b.cycleBoundary = 59; },
  x => { x.progress[0].processId++; },
  x => { x.progress[2].phase = "not-acknowledged"; },
  x => { x.progress[2].cycle++; },
  x => { x.progress[1].timestampUnixMs = cycleSample(x, 1).timestampUnixMs + 1; },
  x => { x.progress[2].timestampUnixMs = cycleSample(x, 1).timestampUnixMs - 1; },
  x => { x.progress[1].timestampUnixMs -= 651; },
  x => { x.progress[4].timestampUnixMs = x.progress[5].timestampUnixMs + 1; },
  x => { x.progress.at(-1).timestampUnixMs = x.progress.at(-2).timestampUnixMs - 1; },
]) {
  // 解除夹具内有意共享的引用，不能让一处变异把全部session一起改掉。
  const bad = clone(); mutate(bad);
  assert.throws(() => analyzeCanonicalWorker(bad), String(mutate)); rejected++;
}
assert.equal(rejected, 29);
console.log("canonical long-session evidence: existing 3x60/30min work, ordered boundary samples, independent 32 MiB growth and 29 rejection controls passed (no Runtime).");
