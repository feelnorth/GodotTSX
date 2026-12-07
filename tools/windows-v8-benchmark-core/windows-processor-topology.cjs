"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const path = require("node:path");

const sourcePath = path.join(__dirname, "windows-processor-topology.cs");

function resolveWindowsPhysicalCorePair(options = {}) {
  assert.equal(
    options.platform || process.platform,
    "win32",
    "Windows processor topology is only available on Windows",
  );
  const spawnSync = options.spawnSync || childProcess.spawnSync;
  const escapedSourcePath = sourcePath.replaceAll("'", "''");
  const script = [
    "$ErrorActionPreference='Stop'",
    `Add-Type -Path '${escapedSourcePath}'`,
    "$masks=[GodotTSX.WindowsBenchmark.WindowsProcessorTopology]::ReadPrimaryGroupPhysicalCoreMasks()",
    "$masks|ConvertTo-Json -Compress",
  ].join(";");
  const result = spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: 30_000 },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr || "Windows processor topology query failed");
  const parsed = JSON.parse(String(result.stdout || "").trim());
  const physicalCoreMasks = normalizePhysicalCoreMasks(parsed);
  const partitions = partitionPhysicalCoreMasks(physicalCoreMasks);
  return {
    schemaVersion: 2,
    source: "GetLogicalProcessorInformationEx(RelationProcessorCore)",
    processorGroup: 0,
    physicalCoreMasks,
    partitionStrategy: "interleaved-disjoint-physical-core-sets-v1",
    selectedPhysicalCoreIndexes: partitions.indexes,
    selectedPhysicalCoreMaskSets: partitions.maskSets,
    selectedProcessMasks: partitions.processMasks,
    selectedProcessLogicalProcessorCounts: partitions.logicalProcessorCounts,
  };
}

function partitionPhysicalCoreMasks(value) {
  const physicalCoreMasks = normalizePhysicalCoreMasks(value);
  const indexes = [[], []];
  const maskSets = [[], []];
  for (let index = 0; index < physicalCoreMasks.length; index += 1) {
    const partition = index % 2;
    indexes[partition].push(index);
    maskSets[partition].push(physicalCoreMasks[index]);
  }
  assert.ok(maskSets.every(items => items.length > 0), "Windows benchmark requires two non-empty physical-core partitions");
  const processMasks = maskSets.map(combineMasks);
  const logicalProcessorCounts = processMasks.map(countSetBits);
  assert.ok(
    logicalProcessorCounts.every(count => count >= 2),
    "Windows benchmark requires at least two logical processors in each process partition",
  );
  assert.equal(
    BigInt(processMasks[0]) & BigInt(processMasks[1]),
    0n,
    "Windows benchmark process affinity partitions must not overlap",
  );
  return { indexes, maskSets, processMasks, logicalProcessorCounts };
}

function combineMasks(values) {
  assert.ok(Array.isArray(values) && values.length > 0, "Affinity mask set must not be empty");
  const combined = values.reduce((mask, value) => mask | BigInt(value), 0n);
  assert.ok(combined > 0n, "Combined affinity mask must not be zero");
  return `0x${combined.toString(16)}`;
}

function countSetBits(value) {
  let remaining = BigInt(value);
  let count = 0;
  while (remaining !== 0n) {
    remaining &= remaining - 1n;
    count += 1;
  }
  return count;
}

function normalizePhysicalCoreMasks(value) {
  const values = Array.isArray(value) ? value : [value];
  assert.ok(values.length >= 2, "Windows benchmark requires at least two physical cores");
  const normalized = values.map((item, index) => {
    assert.equal(typeof item, "string", `physical core mask ${index} must be a string`);
    assert.match(item, /^0x[1-9a-f][0-9a-f]*$/u, `physical core mask ${index} is invalid`);
    const numeric = BigInt(item);
    assert.ok(numeric <= 0xffffffffffffffffn, `physical core mask ${index} exceeds 64 bits`);
    return `0x${numeric.toString(16)}`;
  });
  assert.equal(new Set(normalized).size, normalized.length, "Physical core masks must be unique");
  for (let left = 0; left < normalized.length; left += 1) {
    for (let right = left + 1; right < normalized.length; right += 1) {
      assert.equal(
        BigInt(normalized[left]) & BigInt(normalized[right]),
        0n,
        "Physical core masks must not overlap",
      );
    }
  }
  return normalized;
}

function lowestSetBitMask(value) {
  const numeric = BigInt(value);
  const lowest = numeric & -numeric;
  assert.ok(lowest > 0n, "Physical core mask must contain a logical processor");
  return `0x${lowest.toString(16)}`;
}

function createConcurrentCoreAssignment(labelOrder, processAffinityMasks) {
  assert.deepEqual(new Set(labelOrder), new Set(["baseline", "candidate"]));
  assert.ok(Array.isArray(processAffinityMasks) && processAffinityMasks.length === 2);
  assert.notEqual(processAffinityMasks[0], processAffinityMasks[1], "process affinity masks must differ");
  return {
    [labelOrder[0]]: processAffinityMasks[0],
    [labelOrder[1]]: processAffinityMasks[1],
  };
}

function validateProcessorTopology(value) {
  assert.ok(value && typeof value === "object");
  assert.equal(value.schemaVersion, 2);
  assert.equal(value.source, "GetLogicalProcessorInformationEx(RelationProcessorCore)");
  assert.equal(value.processorGroup, 0);
  assert.equal(value.partitionStrategy, "interleaved-disjoint-physical-core-sets-v1");
  assert.ok(Array.isArray(value.physicalCoreMasks) && value.physicalCoreMasks.length >= 2);
  assert.ok(Array.isArray(value.selectedProcessMasks) && value.selectedProcessMasks.length === 2);
  const availableMask = value.physicalCoreMasks.reduce((mask, item) => mask | BigInt(item), 0n);
  for (const mask of value.selectedProcessMasks) {
    assert.match(mask, /^0x[1-9a-f][0-9a-f]*$/u);
    const numeric = BigInt(mask);
    assert.equal(numeric & ~availableMask, 0n);
    assert.ok(countSetBits(mask) >= 2, "each process partition must contain at least two logical processors");
  }
  assert.equal(BigInt(value.selectedProcessMasks[0]) & BigInt(value.selectedProcessMasks[1]), 0n);
  assert.equal(BigInt(value.selectedProcessMasks[0]) | BigInt(value.selectedProcessMasks[1]), availableMask);
  return value;
}

module.exports = {
  combineMasks,
  countSetBits,
  createConcurrentCoreAssignment,
  lowestSetBitMask,
  normalizePhysicalCoreMasks,
  partitionPhysicalCoreMasks,
  resolveWindowsPhysicalCorePair,
  validateProcessorTopology,
};
