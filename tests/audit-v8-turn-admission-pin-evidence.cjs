#!/usr/bin/env node
"use strict";

// Source-aligned, non-timing acceptance audit for the generic Object
// admission pin.  It deliberately consumes only already-produced evidence;
// it never starts Godot and never treats a timing result as proof.
const fs = require("node:fs");
const assert = require("node:assert/strict");

const files = process.argv.slice(2);
assert.equal(files.length, 3, "expected lifecycle, explicit-free, parent-destroy evidence paths");

function read(file) {
  const evidence = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(evidence.status, 0, `${file}: diagnostic failed`);
  assert.equal(evidence.canonicalEvidence, false, `${file}: must not be canonical evidence`);
  assert.equal(evidence.perCallTimingCollected, false, `${file}: must be non-timing evidence`);
  const before = evidence.result.before.quickjs.typedObjectArena;
  const after = evidence.result.after.quickjs.typedObjectArena;
  const delta = key => Number(after[key] ?? 0) - Number(before[key] ?? 0);
  return { file, evidence, before, after, delta };
}

const [lifecycle, explicitFree, parentDestroy] = files.map(read);
const iterations = lifecycle.evidence.iterations;
assert.equal(iterations, 1024, "audit fixture must retain its fixed 1024-loop contract");

// The object argument is used by addChild and removeChild.  With generic turn
// admission, each newly-created node is fully admitted once, then the second
// call reuses the proof.  Dead pins are reclaimed before the bounded list is
// full, so churn does not silently fall back after 64 records.
assert.equal(lifecycle.delta("objectArgumentResolveCount"), iterations);
assert.equal(lifecycle.delta("recordContextValidationCount"), iterations);
assert.equal(lifecycle.delta("receiverTurnPinFallbackCount"), 0);
assert.equal(
  lifecycle.delta("receiverTurnPinAcquireCount"),
  lifecycle.delta("receiverTurnPinReleaseCount"),
);
assert.equal(lifecycle.delta("nativeDestroyCount"), iterations);
assert.equal(lifecycle.after.activeRecordCount, lifecycle.before.activeRecordCount);
assert.equal(lifecycle.after.nodeStateQueryFailureCount, 0);

// Explicit free has no Object argument and must remain on the old lifecycle
// path; the optimization must not alter its ownership/recycle accounting.
assert.equal(explicitFree.delta("objectArgumentResolveCount"), 0);
assert.equal(explicitFree.delta("nativeDestroyCount"), iterations);
assert.equal(explicitFree.after.activeRecordCount, explicitFree.before.activeRecordCount);
assert.equal(explicitFree.after.pendingNativeDestroyCount, 0);

// Parent destruction exercises hierarchy invalidation and state projection.
// It may legitimately perform many cold state queries; the safety invariant is
// that all records and pending queues close exactly as before.
assert.equal(parentDestroy.delta("nativeDestroyCount"), iterations);
assert.equal(parentDestroy.after.activeRecordCount, parentDestroy.before.activeRecordCount);
assert.equal(parentDestroy.after.pendingNativeDestroyCount, 0);
assert.equal(parentDestroy.after.nodeStateQueryFailureCount, 0);
assert.equal(parentDestroy.after.identityMapEntryCount, parentDestroy.before.identityMapEntryCount);

console.log(JSON.stringify({
  schema: "godottsx-v8-turn-admission-pin-audit-v1",
  timing: false,
  lifecycle: {
    file: lifecycle.file,
    objectArgumentResolveDelta: lifecycle.delta("objectArgumentResolveCount"),
    receiverPinFallbackDelta: lifecycle.delta("receiverTurnPinFallbackCount"),
    nativeDestroyDelta: lifecycle.delta("nativeDestroyCount"),
    activeRecordBefore: lifecycle.before.activeRecordCount,
    activeRecordAfter: lifecycle.after.activeRecordCount,
  },
  explicitFree: { file: explicitFree.file },
  parentDestroy: { file: parentDestroy.file },
  status: "passed",
}, null, 2));
