#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const reportWriterPath = path.join(root, "tools", "windows-v8-benchmark-core", "report-writer.cjs");
const reportWriter = require(reportWriterPath);
const validateScheduling = reportWriter.__testOnly?.validateBenchmarkSchedulingEvidence;
const validateRawScheduling = reportWriter.__testOnly?.validateRawBenchmarkSchedulingEvidence;

assert.equal(typeof validateScheduling, "function", "Scheduling evidence validator must be testable");
assert.equal(typeof validateRawScheduling, "function", "Raw scheduling linkage validator must be testable");

const startedAt = Date.parse("2026-07-24T00:00:00.000Z");
const finishedAt = Date.parse("2026-07-24T00:00:01.000Z");
const processId = 33001;
const evidence = schedulingEvidence(processId);
assert.equal(validateScheduling(evidence, processId, startedAt, finishedAt), evidence);
const rawSample = {
  processId,
  processScheduling: structuredClone(evidence.benchmarkProcess),
};
const normalizedSample = structuredClone(rawSample);
assert.equal(
  validateRawScheduling(
    rawSample,
    normalizedSample,
    evidence,
    evidence.rawArtifact.file.sha256,
  ),
  true,
);

const missingRawArtifact = structuredClone(evidence);
delete missingRawArtifact.rawArtifact;
assert.throws(
  () => validateScheduling(missingRawArtifact, processId, startedAt, finishedAt),
  /rawArtifact missing/i,
);

const wrongProducerProcessId = structuredClone(evidence);
wrongProducerProcessId.rawArtifact.contentProducer.processId += 1;
assert.throws(
  () => validateScheduling(wrongProducerProcessId, processId, startedAt, finishedAt),
  /content producer.*processId mismatch/i,
);

assert.throws(
  () => validateRawScheduling(rawSample, normalizedSample, evidence, "b".repeat(64)),
  /supervisor-produced.*SHA-256|SHA-256.*supervisor-produced/i,
);

const missingRawScheduling = { processId };
assert.throws(
  () => validateRawScheduling(
    missingRawScheduling,
    normalizedSample,
    evidence,
    evidence.rawArtifact.file.sha256,
  ),
  /raw.*scheduling.*missing/i,
);

const mismatchedRawScheduling = structuredClone(rawSample);
mismatchedRawScheduling.processScheduling.post.priorityClass = "Normal";
assert.throws(
  () => validateRawScheduling(
    mismatchedRawScheduling,
    normalizedSample,
    evidence,
    evidence.rawArtifact.file.sha256,
  ),
  /raw.*scheduling.*mismatch/i,
);

const mismatchedNormalizedScheduling = structuredClone(normalizedSample);
mismatchedNormalizedScheduling.processScheduling.pre.processorAffinityMask = "0x4";
assert.throws(
  () => validateRawScheduling(
    rawSample,
    mismatchedNormalizedScheduling,
    evidence,
    evidence.rawArtifact.file.sha256,
  ),
  /normalized.*scheduling.*mismatch/i,
);

const wrongPid = structuredClone(evidence);
wrongPid.benchmarkProcess.post.processId += 1;
assert.throws(
  () => validateScheduling(wrongPid, processId, startedAt, finishedAt),
  /processId mismatch/i,
);

for (const invalidProcessId of [0, -1, 1.5]) {
  const mutuallyInvalidBenchmarkPid = schedulingEvidence(invalidProcessId);
  mutuallyInvalidBenchmarkPid.spawnProcessId = processId + 10;
  mutuallyInvalidBenchmarkPid.benchmarkProcess.pre.ancestorProcessIds = [processId + 10];
  mutuallyInvalidBenchmarkPid.benchmarkProcess.post.ancestorProcessIds = [processId + 10];
  assert.throws(
    () => validateScheduling(mutuallyInvalidBenchmarkPid, invalidProcessId, startedAt, finishedAt),
    /expected benchmark processId must be a positive integer/i,
  );

  const invalidBenchmarkPrePid = structuredClone(evidence);
  invalidBenchmarkPrePid.benchmarkProcess.pre.processId = invalidProcessId;
  assert.throws(
    () => validateScheduling(invalidBenchmarkPrePid, processId, startedAt, finishedAt),
    /Godot process pre scheduling processId must be a positive integer/i,
  );

  const invalidBenchmarkPostPid = structuredClone(evidence);
  invalidBenchmarkPostPid.benchmarkProcess.post.processId = invalidProcessId;
  assert.throws(
    () => validateScheduling(invalidBenchmarkPostPid, processId, startedAt, finishedAt),
    /Godot process post scheduling processId must be a positive integer/i,
  );
}

const wrongAffinity = structuredClone(evidence);
wrongAffinity.controller.post.processorAffinityMask = "0x4";
assert.throws(
  () => validateScheduling(wrongAffinity, processId, startedAt, finishedAt),
  /affinity mismatch/i,
);

const wrongPriority = structuredClone(evidence);
wrongPriority.benchmarkProcess.pre.priorityClass = "Normal";
assert.throws(
  () => validateScheduling(wrongPriority, processId, startedAt, finishedAt),
  /priority mismatch/i,
);

const unboundSpawn = structuredClone(evidence);
unboundSpawn.spawnProcessId = processId + 1;
unboundSpawn.benchmarkProcess.pre.ancestorProcessIds = [];
unboundSpawn.benchmarkProcess.post.ancestorProcessIds = [];
assert.equal(
  validateScheduling(unboundSpawn, processId, startedAt, finishedAt),
  unboundSpawn,
  "Self-reported ancestry must remain diagnostic rather than an identity authority",
);

const missingJobRoot = structuredClone(evidence);
delete missingJobRoot.job.root;
assert.throws(
  () => validateScheduling(missingJobRoot, processId, startedAt, finishedAt),
  /Job root processId missing/i,
);

const unboundJobRoot = structuredClone(evidence);
unboundJobRoot.job.root.processId = processId + 2;
assert.throws(
  () => validateScheduling(unboundJobRoot, processId, startedAt, finishedAt),
  /Job root processId mismatch/i,
);

const missingJobMembers = structuredClone(evidence);
delete missingJobMembers.job.membershipProof;
assert.throws(
  () => validateScheduling(missingJobMembers, processId, startedAt, finishedAt),
  /membership proof/i,
);

const claimedProcessOutsideJob = structuredClone(evidence);
claimedProcessOutsideJob.job.membershipProof.verified = false;
assert.throws(
  () => validateScheduling(claimedProcessOutsideJob, processId, startedAt, finishedAt),
  /membership proof/i,
);

const spawnMasqueradesAsBenchmark = structuredClone(evidence);
spawnMasqueradesAsBenchmark.spawnProcessId = processId;
assert.throws(
  () => validateScheduling(spawnMasqueradesAsBenchmark, processId, startedAt, finishedAt),
  /spawn.*benchmark.*distinct/i,
);

for (const invalidProcessId of [0, -1, 1.5]) {
  const invalidSpawnPid = structuredClone(evidence);
  invalidSpawnPid.spawnProcessId = invalidProcessId;
  assert.throws(
    () => validateScheduling(invalidSpawnPid, processId, startedAt, finishedAt),
    /spawn processId missing/i,
  );

  const invalidJobRootPid = structuredClone(evidence);
  invalidJobRootPid.job.root.processId = invalidProcessId;
  assert.throws(
    () => validateScheduling(invalidJobRootPid, processId, startedAt, finishedAt),
    /Job root processId missing/i,
  );

  const invalidControllerPid = structuredClone(evidence);
  invalidControllerPid.controller.pre.processId = invalidProcessId;
  invalidControllerPid.controller.post.processId = invalidProcessId;
  assert.throws(
    () => validateScheduling(invalidControllerPid, processId, startedAt, finishedAt),
    /controller processId missing/i,
  );
}

const selfReferentialAncestry = structuredClone(evidence);
selfReferentialAncestry.benchmarkProcess.pre.ancestorProcessIds = [processId];
assert.throws(
  () => validateScheduling(selfReferentialAncestry, processId, startedAt, finishedAt),
  /ancestry.*self|ancestry.*own processId/i,
);

const cyclicAncestry = structuredClone(evidence);
cyclicAncestry.spawnProcessId = processId + 1;
cyclicAncestry.benchmarkProcess.pre.ancestorProcessIds = [processId + 1, processId + 2, processId + 1];
cyclicAncestry.benchmarkProcess.post.ancestorProcessIds = [processId + 1];
assert.throws(
  () => validateScheduling(cyclicAncestry, processId, startedAt, finishedAt),
  /ancestry.*cycle/i,
);

const excessiveAncestry = structuredClone(evidence);
excessiveAncestry.spawnProcessId = processId + 1;
excessiveAncestry.benchmarkProcess.pre.ancestorProcessIds = Array.from(
  { length: 33 },
  (_, index) => processId + 1 + index,
);
excessiveAncestry.benchmarkProcess.post.ancestorProcessIds = [processId + 1];
assert.throws(
  () => validateScheduling(excessiveAncestry, processId, startedAt, finishedAt),
  /ancestry.*exceeds limit/i,
);

for (const invalidProcessId of [0, -1, 1.5]) {
  const invalidAncestryPid = structuredClone(evidence);
  invalidAncestryPid.spawnProcessId = processId + 1;
  invalidAncestryPid.benchmarkProcess.pre.ancestorProcessIds = [processId + 1, invalidProcessId];
  invalidAncestryPid.benchmarkProcess.post.ancestorProcessIds = [processId + 1];
  assert.throws(
    () => validateScheduling(invalidAncestryPid, processId, startedAt, finishedAt),
    /ancestry.*invalid processId/i,
  );
}

const overlappingProcessIdentity = structuredClone(evidence);
overlappingProcessIdentity.controller.pre.processId = processId;
overlappingProcessIdentity.controller.post.processId = processId;
assert.throws(
  () => validateScheduling(overlappingProcessIdentity, processId, startedAt, finishedAt),
  /controller.*Godot.*distinct|distinct.*process/i,
);

const childBeforeController = structuredClone(evidence);
childBeforeController.controller.pre.observedAt = "2026-07-24T00:00:00.500Z";
assert.throws(
  () => validateScheduling(childBeforeController, processId, startedAt, finishedAt),
  /controller pre.*Godot pre|nested/i,
);

const childAfterController = structuredClone(evidence);
childAfterController.controller.post.observedAt = "2026-07-24T00:00:00.500Z";
assert.throws(
  () => validateScheduling(childAfterController, processId, startedAt, finishedAt),
  /Godot post.*controller post|nested/i,
);

const reversedController = structuredClone(evidence);
reversedController.controller.pre.observedAt = "2026-07-24T00:00:00.800Z";
reversedController.controller.post.observedAt = "2026-07-24T00:00:00.700Z";
assert.throws(
  () => validateScheduling(reversedController, processId, startedAt, finishedAt),
  /controller.*observations are reversed/i,
);

const reversedBenchmark = structuredClone(evidence);
reversedBenchmark.benchmarkProcess.pre.observedAt = "2026-07-24T00:00:00.700Z";
reversedBenchmark.benchmarkProcess.post.observedAt = "2026-07-24T00:00:00.600Z";
assert.throws(
  () => validateScheduling(reversedBenchmark, processId, startedAt, finishedAt),
  /Godot process.*observations are reversed/i,
);

const source = fs.readFileSync(reportWriterPath, "utf8");
assert.match(source, /const scheduling = validateBenchmarkSchedulingEvidence\(/u);
assert.match(source, /\n\s+scheduling,\r?\n\s+runBoundary,/u);
assert.match(source, /validateBenchmarkSchedulingEvidence\(value\.scheduling,/u);
assert.match(
  source,
  /validateRawBenchmarkSchedulingEvidence\(\s*rawSample,\s*sample,\s*value\.scheduling,\s*rawSampleCapture\.sha256,\s*\)/u,
);

console.log("Windows V8 benchmark core scheduling provenance regression tests passed.");

function schedulingEvidence(targetProcessId) {
  const spawnProcessId = targetProcessId + 100;
  const observed = (observedProcessId, observedAt, ancestorProcessIds = []) => ({
    processId: observedProcessId,
    processorAffinityMask: "0x8",
    priorityClass: "High",
    observedAt,
    source: "windows-get-process",
    ancestorProcessIds,
  });
  return {
    schemaVersion: 3,
    platform: "windows",
    policy: {
      processorAffinityMask: "0x8",
      priorityClass: "High",
    },
    spawnProcessId,
    job: {
      root: {
        processId: targetProcessId,
        creationTimeFileTime: "133000000000000000",
        imagePath: "C:\\fixture\\godot.exe",
        imageSha256: "b".repeat(64),
      },
      membershipProof: {
        method: "IsProcessInJob(original-process-handle)",
        verified: true,
      },
      drain: {
        method: "QueryInformationJobObject.ActiveProcesses",
        reachedZero: true,
      },
      completionDiagnostics: {
        deliveryGuaranteed: false,
        observedNewProcessIds: [targetProcessId],
        observedActiveProcessZero: false,
      },
    },
    rawArtifact: {
      contentProducer: {
        processId: targetProcessId,
        equalsJobRoot: true,
      },
      fileWriter: { role: "windows-job-supervisor" },
      transport: {
        protocol: "named-pipe-raw-stream-v1",
        challengeSha256: "c".repeat(64),
      },
      file: {
        bytes: 123,
        sha256: "a".repeat(64),
        fileId: "1234abcd:1234567890abcdef",
        flushed: true,
      },
    },
    controller: {
      pre: observed(process.pid, "2026-07-24T00:00:00.000Z"),
      post: observed(process.pid, "2026-07-24T00:00:01.000Z"),
    },
    benchmarkProcess: {
      pre: observed(targetProcessId, "2026-07-24T00:00:00.100Z", [spawnProcessId]),
      post: observed(targetProcessId, "2026-07-24T00:00:00.900Z", [spawnProcessId]),
    },
  };
}
