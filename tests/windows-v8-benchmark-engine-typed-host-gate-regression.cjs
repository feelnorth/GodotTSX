#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const reportWriter = require("../tools/windows-v8-benchmark-core/report-writer.cjs");

const createEngineTypedHostEvidence = reportWriter.__testOnly?.createEngineTypedHostEvidence;
assert.equal(typeof createEngineTypedHostEvidence, "function");

const requiredMetrics = Object.freeze({
  engineTypedHostMode: "engine-typed-host-required",
  engineTypedHostRequired: true,
  engineTypedHostProbeEnabled: true,
  engineTypedHostAvailable: true,
  engineTypedHostAbiValid: true,
  engineTypedHostSatisfied: true,
  engineTypedHostCapabilities: 511,
  engineTypedHostResolveSuccessCount: 0,
  engineTypedHostResolveRejectCount: 0,
  engineTypedHostCallSuccessCount: 20000,
  engineTypedHostCallRejectCount: 0,
});

const accepted = createEngineTypedHostEvidence(records(requiredMetrics, 5));
assert.equal(accepted.requiredMode, "engine-typed-host-required");
assert.equal(accepted.requiredCapabilityMask, 511);
assert.equal(accepted.allSatisfied, true);
assert.deepEqual(accepted.blockers, []);
assert.equal(accepted.processes.length, 5);
assert.equal(accepted.processes.every(item => item.satisfiedForEvidence), true);

const releaseAccepted = createEngineTypedHostEvidence(records({
  ...requiredMetrics,
  engineTypedHostCallSuccessCounterEnabled: false,
  engineTypedHostCallSuccessCount: 0,
  generatedMethodDispatchCount: 12000,
  generatedPropertyDispatchCount: 8000,
}, 1));
assert.equal(releaseAccepted.allSatisfied, true);
assert.equal(releaseAccepted.processes[0].satisfiedForEvidence, true);

const releaseWithoutDispatchEvidence = createEngineTypedHostEvidence(records({
  ...requiredMetrics,
  engineTypedHostCallSuccessCounterEnabled: false,
  engineTypedHostCallSuccessCount: 0,
  generatedMethodDispatchCount: 0,
  generatedPropertyDispatchCount: 0,
}, 1));
assert.ok(releaseWithoutDispatchEvidence.blockers.includes(
  "jsbradge-engine-typed-host:generated-dispatch-evidence:process-1",
));

const unavailable = createEngineTypedHostEvidence(records({
  ...requiredMetrics,
  engineTypedHostMode: "typed-host-disabled",
  engineTypedHostRequired: false,
  engineTypedHostProbeEnabled: false,
  engineTypedHostAvailable: false,
  engineTypedHostAbiValid: false,
  engineTypedHostSatisfied: false,
  engineTypedHostCapabilities: 0,
  engineTypedHostCallSuccessCount: 0,
}, 1));
assert.equal(unavailable.allSatisfied, false);
for (const failure of [
  "mode",
  "required",
  "probe-enabled",
  "available",
  "abi-valid",
  "satisfied",
  "capabilities",
  "call-success",
]) {
  assert.ok(unavailable.blockers.includes(`jsbradge-engine-typed-host:${failure}:process-1`), failure);
}

for (const [field, value, blocker] of [
  ["engineTypedHostCapabilities", 510, "capabilities"],
  ["engineTypedHostResolveSuccessCount", -1, "resolve-success"],
  ["engineTypedHostResolveRejectCount", 1, "resolve-reject"],
  ["engineTypedHostCallSuccessCount", 0, "call-success"],
  ["engineTypedHostCallRejectCount", 1, "call-reject"],
]) {
  const rejected = createEngineTypedHostEvidence(records({ ...requiredMetrics, [field]: value }, 1));
  assert.equal(rejected.allSatisfied, false, field);
  assert.ok(rejected.blockers.includes(`jsbradge-engine-typed-host:${blocker}:process-1`), field);
}

console.log("Windows V8 benchmark core Engine Typed Host gate regression passed.");

function records(runtimeMetrics, count) {
  return Array.from({ length: count }, (_unused, index) => ({
    processIndex: index + 1,
    sample: {
      processId: 1000 + index,
      runtimeMetrics: { ...runtimeMetrics },
    },
  }));
}
