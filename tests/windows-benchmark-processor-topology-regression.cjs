#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const {
  combineMasks,
  countSetBits,
  createConcurrentCoreAssignment,
  lowestSetBitMask,
  normalizePhysicalCoreMasks,
  partitionPhysicalCoreMasks,
  resolveWindowsPhysicalCorePair,
  validateProcessorTopology,
} = require("../tools/windows-v8-benchmark-core/windows-processor-topology.cjs");

assert.equal(lowestSetBitMask("0xc"), "0x4");
assert.equal(lowestSetBitMask("0xc0"), "0x40");
assert.equal(combineMasks(["0x3", "0x30", "0x300"]), "0x333");
assert.equal(countSetBits("0x333"), 6);
assert.deepEqual(normalizePhysicalCoreMasks(["0x3", "0xc"]), ["0x3", "0xc"]);
assert.throws(() => normalizePhysicalCoreMasks(["0x03", "0xc"]), /mask 0 is invalid/u);
assert.throws(() => normalizePhysicalCoreMasks(["0x3"]), /at least two physical cores/u);
assert.throws(() => normalizePhysicalCoreMasks(["0x3", "0x2"]), /must not overlap/u);
assert.throws(() => normalizePhysicalCoreMasks(["0x3", "0x3"]), /must be unique/u);
assert.deepEqual(
  partitionPhysicalCoreMasks(["0x3", "0xc", "0x30", "0xc0"]),
  {
    indexes: [[0, 2], [1, 3]],
    maskSets: [["0x3", "0x30"], ["0xc", "0xc0"]],
    processMasks: ["0x33", "0xcc"],
    logicalProcessorCounts: [4, 4],
  },
);

const syntheticSpawn = (_command, _args, options) => {
  assert.equal(options.windowsHide, true);
  return {
    status: 0,
    stdout: JSON.stringify(["0x3", "0xc", "0x30", "0xc0", "0x300", "0xc00"]),
    stderr: "",
  };
};
const topology = resolveWindowsPhysicalCorePair({
  platform: "win32",
  spawnSync: syntheticSpawn,
});
assert.equal(topology.schemaVersion, 2);
assert.deepEqual(topology.selectedPhysicalCoreIndexes, [[0, 2, 4], [1, 3, 5]]);
assert.deepEqual(topology.selectedPhysicalCoreMaskSets, [
  ["0x3", "0x30", "0x300"],
  ["0xc", "0xc0", "0xc00"],
]);
assert.deepEqual(topology.selectedProcessMasks, ["0x333", "0xccc"]);
assert.deepEqual(topology.selectedProcessLogicalProcessorCounts, [6, 6]);
assert.strictEqual(validateProcessorTopology(topology), topology);

assert.deepEqual(
  createConcurrentCoreAssignment(["baseline", "candidate"], ["0x33", "0xcc"]),
  { baseline: "0x33", candidate: "0xcc" },
);
assert.deepEqual(
  createConcurrentCoreAssignment(["candidate", "baseline"], ["0x33", "0xcc"]),
  { candidate: "0x33", baseline: "0xcc" },
);
assert.throws(
  () => createConcurrentCoreAssignment(["baseline", "candidate"], ["0x33", "0x33"]),
  /must differ/u,
);
assert.throws(
  () => validateProcessorTopology({ ...topology, selectedProcessMasks: ["0x1", "0xccc"] }),
  /at least two logical processors/u,
);

console.log("Windows benchmark processor topology regression passed.");
