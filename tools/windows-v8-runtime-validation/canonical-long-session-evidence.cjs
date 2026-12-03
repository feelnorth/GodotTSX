"use strict";
const assert = require("node:assert/strict");
const { median } = require("./run-long-session.cjs");

function analyzeCanonicalWorker({ workerIndex, spec, memory, progress, runtimeReport }) {
  assert.equal(memory.schema, "jsbradge-windows-process-memory-samples-v1");
  assert.equal(memory.exitCode, 0); assert.equal(memory.timedOut, false); assert.equal(memory.limitReason, null);
  assert.ok(memory.processId > 0); assert.ok(memory.samples.length >= 20);
  const minimumMs = spec.minimumDurationMinutes * 60000;
  assert.ok(memory.durationMs >= minimumMs); assert.ok(runtimeReport.activeElapsedMs >= minimumMs);
  let previous = 0;
  for (const sample of memory.samples) {
    assert.ok(Number.isSafeInteger(sample.timestampUnixMs) && sample.timestampUnixMs > previous);
    previous = sample.timestampUnixMs;
    for (const key of ["workingSetBytes", "privateBytes", "peakWorkingSetBytes"]) assert.ok(Number.isFinite(sample[key]) && sample[key] > 0, key);
  }
  const expectedCycles = Array.from({ length: spec.cycleCount }, (_, i) => i + 1);
  assert.equal(memory.cycleBoundaryCount, spec.cycleCount, "内存采样器未按合同轮数启用采样握手。");
  const boundarySamples = memory.samples.filter(sample => Object.hasOwn(sample, "cycleBoundary"));
  assert.deepEqual(boundarySamples.map(sample => sample.cycleBoundary), expectedCycles, "轮末样本须逐轮唯一且按序。");
  const cycles = progress.filter(p => p.phase === "cycle");
  assert.deepEqual(cycles.map(p => p.cycle), expectedCycles);
  assert.equal(progress.length, 2 + 2 * spec.cycleCount);
  const ready = progress[0], disposed = progress.at(-1);
  assert.equal(ready.phase, "ready"); assert.equal(ready.cycle, 0); assert.equal(ready.processId, memory.processId);
  assert.ok(Number.isSafeInteger(ready.timestampUnixMs) && ready.timestampUnixMs > 0);
  assert.equal(disposed.phase, "disposed"); assert.equal(disposed.cycle, spec.cycleCount);
  assert.equal(runtimeReport.ok, true); assert.equal(runtimeReport.cleanup.retiredWrapperRejected, true);
  assert.equal(runtimeReport.sessions.length, 1 + spec.cycleCount / spec.reloadEveryCycles);
  const ids = runtimeReport.sessions[0].identities;
  assert.equal(ids.length, spec.persistentNativeWrappers); assert.equal(new Set(ids).size, ids.length);
  for (const s of runtimeReport.sessions) {
    assert.equal(s.ok, true); assert.equal(s.persistentNativeWrappers, spec.persistentNativeWrappers); assert.deepEqual(s.identities, ids);
  }
  let previousAck = ready.timestampUnixMs;
  const cycleSeries = cycles.map((p, i) => {
    assert.ok(p.activeElapsedMs >= minimumMs * p.cycle / spec.cycleCount);
    assert.equal(p.work.ok, true); assert.equal(p.work.cycle, p.cycle);
    assert.equal(p.work.persistentNativeWrappers, spec.persistentNativeWrappers);
    assert.equal(p.work.typedApiOperations, spec.typedApiOperationsPerCycle);
    assert.equal(p.work.sceneChurn, spec.sceneChurnPerCycle);
    assert.equal(p.work.signalCallbacks, spec.typedApiOperationsPerCycle / 8 + spec.sceneChurnPerCycle);
    assert.ok(Number.isFinite(p.work.checksum) && p.work.checksum > 0);
    assert.equal(p.verify.ok, true); assert.equal(p.verify.persistentNativeWrappers, spec.persistentNativeWrappers);
    assert.equal(p.gcRunCount, p.cycle); assert.equal(p.reloadCount, Math.floor(p.cycle / spec.reloadEveryCycles));
    assert.ok(p.arena.activeRecordCount >= spec.persistentNativeWrappers);
    assert.ok(p.arena.identityMapEntryCount >= spec.persistentNativeWrappers);
    assert.equal(p.arena.engineObjectHostSessionOpen, true); assert.equal(p.arena.engineObjectHostCallbacksInFlight, 0);
    for (const key of ["pendingGcReleaseCount", "pendingNativeDestroyCount", "pendingRefTransitionCount", "rejectedRefTransitionCount"])
      assert.equal(p.arena[key], 0, key);
    if (p.cycle % spec.reloadEveryCycles === 0) {
      assert.equal(p.reload.ok, true); assert.equal(p.reload.runtimeReady, true); assert.equal(p.reloadTeardown.ok, true);
      assert.equal(p.reloadTeardown.allBackendsDisposed, true);
      for (const key of ["activeRecordCount", "identityMapEntryCount", "signalConnectionCacheEntryCount", "engineObjectHostLiveBindingCount"])
        assert.equal(p.reloadTeardown.typedObjectArenaAfter[key], 0, key);
    }
    const sample = boundarySamples[i], ack = progress[2 * i + 2];
    assert.equal(progress[2 * i + 1], p);
    assert.equal(ack.phase, "memory-sampled"); assert.equal(ack.cycle, p.cycle);
    assert.ok(Number.isSafeInteger(p.timestampUnixMs) && Number.isSafeInteger(ack.timestampUnixMs) &&
      previousAck <= p.timestampUnixMs && p.timestampUnixMs <= sample.timestampUnixMs && sample.timestampUnixMs <= ack.timestampUnixMs,
    "轮末样本必须落在本轮完成与确认放行之间。");
    const sampleDistanceMs = sample.timestampUnixMs - p.timestampUnixMs;
    assert.ok(sampleDistanceMs <= 750, "cycle与OS内存样本未对齐。");
    previousAck = ack.timestampUnixMs;
    return { cycle: p.cycle, timestampUnixMs: p.timestampUnixMs, sampleDistanceMs,
      sampleTimestampUnixMs: sample.timestampUnixMs, sampleAcknowledgedAtUnixMs: ack.timestampUnixMs,
      workingSetBytes: sample.workingSetBytes, privateBytes: sample.privateBytes };
  });
  assert.ok(Number.isSafeInteger(disposed.timestampUnixMs) && disposed.timestampUnixMs >= previousAck,
    "最后一轮采样确认前不能清理。");
  const early = cycleSeries.slice(2, 5), late = cycleSeries.slice(-3);
  const workingSetMedianDeltaBytes = median(late.map(p => p.workingSetBytes)) - median(early.map(p => p.workingSetBytes));
  const privateBytesMedianDeltaBytes = median(late.map(p => p.privateBytes)) - median(early.map(p => p.privateBytes));
  const maximumWorkingSetPeakBytes = Math.max(...memory.samples.map(p => Math.max(p.workingSetBytes, p.peakWorkingSetBytes)));
  const maximumPrivateBytesPeakBytes = Math.max(...memory.samples.map(p => p.privateBytes));
  assert.ok(maximumWorkingSetPeakBytes <= spec.maximumWorkingSetPeakBytes, "Working Set峰值超门。");
  assert.ok(maximumPrivateBytesPeakBytes <= spec.maximumPrivateBytesPeakBytes, "Private Bytes峰值超门。");
  assert.ok(workingSetMedianDeltaBytes <= spec.maximumWorkingSetMedianDeltaBytes, "Working Set中位数增量超门。");
  assert.ok(privateBytesMedianDeltaBytes <= spec.maximumPrivateBytesMedianDeltaBytes, "Private Bytes中位数增量超门。");
  const teardown = runtimeReport.finalHealth.lastBackendSessionTeardown, arena = teardown.typedObjectArenaAfter;
  assert.equal(teardown.ok, true); assert.equal(teardown.allBackendsDisposed, true);
  assert.equal(teardown.nativeVariantSafepointError, 0); assert.equal(teardown.nativeVariantTeardownError, 0);
  assert.equal(arena.engineObjectHostSessionOpen, false);
  for (const key of ["activeRecordCount", "identityMapEntryCount", "signalConnectionCacheEntryCount", "engineObjectHostLiveBindingCount",
    "engineObjectHostCallbacksInFlight", "pendingGcReleaseCount", "pendingNativeDestroyCount", "pendingRefTransitionCount", "jsOwnedNodeCount"])
    assert.equal(arena[key], 0, key);
  for (const key of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount"])
    assert.equal(teardown.nativeVariantAfter[key], 0, key);
  assert.equal(teardown.variantCellAfter.activeCount, 0);
  const snapshot = runtimeReport.finalSnapshot;
  assert.equal(runtimeReport.finalHealth.quickjs.engine, "v8");
  assert.equal(snapshot.dispatcherBackend, "native-typed-binding");
  assert.equal(snapshot.initialized, false); assert.equal(snapshot.instanceCount, 0);
  assert.deepEqual(snapshot.scriptRecords, {});
  assert.equal(snapshot.dispatcherStats.payloadStore.objectCount, 0);
  assert.equal(snapshot.dispatcherStats.payloadStore.total, 0);
  assert.equal(runtimeReport.finalHandles.activeHandleCount, 0);
  return { workerIndex, processId: memory.processId, durationMinutes: runtimeReport.activeElapsedMs / 60000,
    osSampleCount: memory.samples.length, maximumWorkingSetPeakBytes, maximumPrivateBytesPeakBytes,
    workingSetMedianDeltaBytes, privateBytesMedianDeltaBytes, cycleSeries,
    finalActiveRecordCount: arena.activeRecordCount, finalIdentityCount: arena.identityMapEntryCount,
    finalHandleCount: runtimeReport.finalHandles.activeHandleCount, finalSignalCount: arena.signalConnectionCacheEntryCount,
    finalScriptRecordCount: Object.keys(snapshot.scriptRecords).length, finalObjectStoreCount: snapshot.dispatcherStats.payloadStore.objectCount,
    teardownClosed: teardown.ok };
}

module.exports = { analyzeCanonicalWorker };
