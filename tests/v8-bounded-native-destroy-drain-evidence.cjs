const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const reportPath = path.resolve(
  __dirname,
  '..',
  '.generated-checks',
  'v8-binding-plan',
  'speed',
  'test-probes.json',
);
assert.ok(fs.existsSync(reportPath), `missing binding-plan evidence: ${reportPath}`);
const envelope = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
assert.equal(envelope.formalBenchmark, false);
assert.equal(envelope.timingClaim, null);
assert.equal(envelope.report.ok, true);

const after = envelope.report.after;
assert.ok(after && after.nativeDestroyDeferredDrainCount > 0);
assert.equal(after.pendingNativeDestroyCount, 0);
assert.equal(after.nativeDestroyEnqueueCount, after.nativeDestroyDrainCount);
assert.ok(after.pageCount >= 1);
assert.ok(after.recordReuseCount >= after.nativeDestroyDrainCount);

console.log(JSON.stringify({
  schema: 'jsbradge-v8-bounded-native-destroy-drain-evidence-v1',
  formalBenchmark: envelope.formalBenchmark,
  timingClaim: envelope.timingClaim,
  nativeDestroyDeferredDrainCount: after.nativeDestroyDeferredDrainCount,
  nativeDestroyEnqueueCount: after.nativeDestroyEnqueueCount,
  nativeDestroyDrainCount: after.nativeDestroyDrainCount,
  pendingNativeDestroyCount: after.pendingNativeDestroyCount,
  pageCount: after.pageCount,
  recordReuseCount: after.recordReuseCount,
  recordAllocationCount: after.recordAllocationCount,
}));
