#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { CORE_SCENARIOS } = require("../tools/windows-v8-benchmark-core/report-writer.cjs");
const {
  EXPECTED_FAMILY_IDS,
  EXPECTED_WORKLOAD_IDS,
  readCanonicalCommercialContract,
  validateCanonicalCommercialContract,
} = require("../tools/windows-v8-canonical-commercial/mechanism-family-contract.cjs");

const evidence = readCanonicalCommercialContract();
const contract = evidence.contract;

assert.equal(evidence.relativePath, "tools/windows-v8-canonical-commercial/workload-contract.json");
assert.match(evidence.sha256, /^[0-9a-f]{64}$/u);
assert.equal(Object.isFrozen(contract), true);
assert.deepEqual(contract.mechanismFamilies.map(item => item.id), [...EXPECTED_FAMILY_IDS]);
assert.deepEqual(contract.commercialWorkloads.map(item => item.id), [...EXPECTED_WORKLOAD_IDS]);
assert.deepEqual(
  contract.mechanismFamilies.flatMap(item => item.coreScenarios).sort(),
  [...CORE_SCENARIOS].sort(),
);
assert.equal(contract.runtime.lifetimeBackend, "engine-object-host-v1");
assert.equal(contract.runtime.testProbes, false);
assert.equal(contract.runtime.fallbackAllowed, false);
assert.equal(contract.comparator.name, "GodotJS");
assert.equal(contract.comparator.sourceCommit, "b1d8b3f4d4688d216657364ddc53db0813444411");
assert.equal(contract.comparator.commonGodotHostRequired, true);
assert.equal(contract.comparator.crossVersionSamplesInformationalOnly, true);
assert.deepEqual(contract.budgets.objectDomainParity, {
  geometricMeanMaximum: 1.05,
  bootstrapUpperMaximum: 1.1,
});
assert.deepEqual(contract.budgets.structuralAdvantage, { bootstrapLowerMinimum: 1.2 });
assert.deepEqual(contract.budgets.containerAdvantage, { bootstrapLowerMinimum: 1.05 });
assert.equal(
  Object.prototype.hasOwnProperty.call(contract.budgets, "lifecycleSpeedup"),
  false,
  "生命周期 family 领先 20% 的门禁已被判定不可满足，不得复活。",
);
assert.deepEqual(
  contract.mechanismFamilies.find(item => item.id === "object_lifecycle"),
  {
    id: "object_lifecycle",
    budget: "objectDomainParity",
    coreScenarios: [
      "object_create_free",
      "object_return_first_materialization",
      "object_identity_cache_hit",
      "object_explicit_free",
      "node_parent_destroy",
    ],
  },
);
assert.equal(
  contract.mechanismFamilies.find(item => item.id === "builtin_utility").budget,
  "structuralAdvantage",
);
assert.equal(
  contract.mechanismFamilies.find(item => item.id === "packed_array").budget,
  "structuralAdvantage",
);
assert.equal(
  contract.mechanismFamilies.find(item => item.id === "variant_container").budget,
  "containerAdvantage",
);
assert.equal(contract.longSession.processCount, 3);
assert.equal(contract.longSession.cycleCount, 60);
assert.equal(contract.longSession.minimumDurationMinutes, 30);
assert.equal(contract.longSession.maximumWorkingSetPeakBytes, 512 * 1024 * 1024);
assert.equal(contract.longSession.maximumPrivateBytesPeakBytes, 384 * 1024 * 1024);
assert.equal(contract.longSession.maximumWorkingSetMedianDeltaBytes, 32 * 1024 * 1024);
assert.equal(contract.longSession.maximumPrivateBytesMedianDeltaBytes, 32 * 1024 * 1024);

for (const mutate of [
  value => { value.runtime.lifetimeBackend = "direct"; },
  value => { value.runtime.testProbes = true; },
  value => { value.comparator.commonGodotHostRequired = false; },
  value => { value.sampling.processPairs = 3; },
  value => { value.mechanismFamilies[0].coreScenarios.push("method_call"); },
  value => { value.mechanismFamilies.at(-1).codecSubfamilies.numeric.pop(); },
  value => { value.commercialWorkloads[0].operationsPerFrame.methodCalls = 1; },
  value => { value.longSession.cycleCount = 12; },
  value => { value.longSession.maximumWorkingSetPeakBytes = 1024 * 1024 * 1024; },
]) {
  const candidate = structuredClone(contract);
  mutate(candidate);
  assert.throws(() => validateCanonicalCommercialContract(candidate));
}

console.log(`Windows V8 canonical 商业 contract 回归通过：sha256=${evidence.sha256}`);
