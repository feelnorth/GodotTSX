"use strict";

// Pure configuration/report fixtures. No engine process or timing is invoked.
const assert = require("node:assert/strict");
const { readCanonicalCommercialContract, readCanonicalContractForMode, validateCanonicalCommercialContract } =
  require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");
const runner = require("../tools/windows-v8-benchmark-core/godottsx-runner.cjs");
const canonical = require("../tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs");
const { createEngineTypedHostEvidence } = require("../tools/windows-v8-benchmark-core/report-writer.cjs").__testOnly;

const legacy = readCanonicalCommercialContract();
const current = readCanonicalContractForMode("public-gdextension");
assert.equal(legacy.sha256, "8aea0d2b196a02b16ce0b9ce5fed2c8161855c0248432641d9b45e050b7def45");
assert.equal(current.workloadContractSha256, legacy.sha256);
assert.notEqual(current.sha256, legacy.sha256);
assert.equal(current.contract.runtime.lifetimeBackend, "public-gdextension-v1");
assert.equal(readCanonicalContractForMode().sha256, legacy.sha256);
for (const mutate of [
  c => { c.runtime.typedHostMode = "engine-typed-host-required"; },
  c => { c.runtime.lifetimeBackend = "engine-object-host-v1"; },
  c => { c.runtime.fallbackAllowed = true; },
  c => { c.runtime.testProbes = true; },
  c => { c.sampling.processPairs = 6; },
  c => { c.sampling.sampleRounds = 1; },
  c => { c.budgets.commercialWorkload.bootstrapUpperMaximum = 2; },
  c => { c.commercialWorkloads[0].operationsPerFrame.methodCalls = 1; },
  c => { c.longSession.cycleCount = 1; },
  c => { c.workloadBasis.sha256 = "0".repeat(64); },
  c => { c.workloadBasis.path = "other-contract.json"; },
  c => { c.comparator.commonGodotHostRequired = false; },
  c => { c.extraUnreviewedField = true; },
]) {
  const candidate = structuredClone(current.contract);
  mutate(candidate);
  assert.throws(() => validateCanonicalCommercialContract(candidate));
}

assert.deepEqual(canonical.parseArgs(["--typed-host-mode=public-gdextension", "--binding-profile=speed"]),
  { typedHostMode: "public-gdextension", bindingProfile: "speed" });
assert.throws(() => canonical.parseArgs(["--typed-host-mode=disabled"]), /Unknown canonical/);
assert.throws(() => canonical.parseArgs(["--typed-host-mode=public-gdextension", "--typed-host-mode=public-gdextension"]), /duplicate/);
const previousMode = process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE;
try {
  delete process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE;
  assert.equal(runner.resolveTypedHostMode(), "engine-typed-host-required");
  assert.equal(runner.resolveTypedHostMode({ typedHostMode: "public-gdextension" }), "public-gdextension");
  assert.throws(() => runner.resolveTypedHostMode({ typedHostMode: "public-gdextension", env: {
    GODOTTSX_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required" } }), /conflict/);
  assert.throws(() => runner.resolveTypedHostMode({ typedHostMode: "disabled" }), /invalid/);
} finally {
  if (previousMode === undefined) delete process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE;
  else process.env.GODOTTSX_ENGINE_TYPED_HOST_MODE = previousMode;
}

const metrics = {
  engineTypedHostMode: "public-gdextension", engineTypedHostRequired: true,
  engineTypedHostProbeEnabled: true, engineTypedHostAvailable: true,
  engineTypedHostAbiValid: true, engineTypedHostSatisfied: true, engineTypedHostCapabilities: 511,
  engineTypedHostResolveSuccessCount: 0, engineTypedHostResolveRejectCount: 0,
  engineTypedHostCallSuccessCounterEnabled: false, engineTypedHostCallSuccessCount: 0,
  generatedMethodDispatchCount: 12000, generatedPropertyDispatchCount: 8000,
  engineTypedHostCallRejectCount: 0,
};
const records = () => Array.from({ length: 5 }, (_, i) => ({ processIndex: i + 1,
  sample: { processId: 1000 + i, runtimeMetrics: { ...metrics } } }));
const accepted = createEngineTypedHostEvidence(records());
assert.equal(accepted.requiredMode, "public-gdextension");
assert.equal(accepted.allSatisfied, true);
for (const [key, value] of [
  ["engineTypedHostMode", "engine-typed-host-required"], ["engineTypedHostMode", "disabled"],
  ["engineTypedHostRequired", false], ["engineTypedHostProbeEnabled", false],
  ["engineTypedHostAvailable", false], ["engineTypedHostAbiValid", false],
  ["engineTypedHostSatisfied", false], ["engineTypedHostCapabilities", 510],
  ["engineTypedHostResolveRejectCount", 1], ["engineTypedHostCallRejectCount", 1],
  ["engineTypedHostCallSuccessCount", 1],
]) {
  const rows = records(); rows[2].sample.runtimeMetrics[key] = value;
  assert.equal(createEngineTypedHostEvidence(rows).allSatisfied, false, key);
}
const mixed = records(); mixed[0].sample.runtimeMetrics.engineTypedHostMode = "engine-typed-host-required";
assert.equal(createEngineTypedHostEvidence(mixed).allSatisfied, false);
const missing = records(); missing[0].sample.runtimeMetrics = {};
assert.equal(createEngineTypedHostEvidence(missing).allSatisfied, false);
console.log(JSON.stringify({ passed: true, scope: "public deployment and fail-closed report fixtures",
  workloadContractSha256: current.workloadContractSha256, contractSha256: current.sha256,
  runtimeExecuted: false, formalSamples: 0 }));
