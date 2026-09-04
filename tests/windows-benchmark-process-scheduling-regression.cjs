#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

assert.equal(process.platform, "win32", "Windows scheduling regression requires Windows");

const root = path.resolve(__dirname, "..");
const schedulingModulePath = path.join(
  root,
  "tools",
  "windows-v8-benchmark-core",
  "windows-process-scheduling.cjs",
);
const {
  LEGACY_WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
  captureWindowsProcessScheduling,
  defaultWindowsBenchmarkAffinityMask,
  resolveWindowsSchedulingPolicy,
  runWindowsScheduledProcessSync,
  validateWindowsResourceEvidence,
} = require(schedulingModulePath);
const fixturePath = path.join(__dirname, "fixtures", "windows-scheduled-process-child.cjs");
const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-scheduling-regression-"));
const rawSamplePath = path.join(outputRoot, "raw-sample.json");

try {
  assertStrictPolicyInputPresence();
  assert.throws(
    () => resolveWindowsSchedulingPolicy({ processorAffinityMask: "0X8" }),
    /affinity mask must be (?:canonical lowercase )?hexadecimal/i,
    "Uppercase 0X prefix must be rejected before normalization",
  );
  assert.throws(
    () => resolveWindowsSchedulingPolicy({ processorAffinityMask: "0xA" }),
    /affinity mask must be (?:canonical lowercase )?hexadecimal/i,
    "Uppercase hexadecimal digits must be rejected before normalization",
  );
  for (const invalidAffinityMask of [
    "0x08",
    "0x0",
    " 0x8",
    "0x8 ",
    { toString() { return "0x8"; } },
  ]) {
    assert.throws(
      () => resolveWindowsSchedulingPolicy({ processorAffinityMask: invalidAffinityMask }),
      /affinity mask must be a string|affinity mask must be (?:canonical lowercase )?hexadecimal|affinity mask must be non-zero/i,
      "Affinity validation must reject whitespace and string-coercible objects",
    );
  }
  assert.throws(
    () => resolveWindowsSchedulingPolicy({ processorAffinityMask: "0x10000000000000000" }),
    /affinity mask.*64-bit|64-bit.*affinity mask/i,
    "Affinity masks wider than 64 bits must be rejected",
  );
  assertSignedInt64AffinityScripts();
  assertWindowsCommandLineQuoting(outputRoot);
  assertLightweightCaptureOmitsCimAncestry();
  assertSchedulingCaptureTimeoutDiagnostics();
  assertResourceEvidenceSchemaCompatibility();
  assertPrimaryFailureSurvivesMalformedJobEvidence(outputRoot);
  assertPrimaryFailureSurvivesEvidenceDirectoryCleanupFailure(outputRoot);
  assertPrimaryFailuresSurvivePostCaptureFailure(outputRoot);
  assertPrimaryFailuresSurviveRestoreFailure(outputRoot);
  assertTimeoutSurvivesProcessTreeCleanupFailure(outputRoot);

  const originalScheduling = captureWindowsProcessScheduling(process.pid);
  const result = runFixture("success", rawSamplePath);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /scheduled-child-ok/u);
  const rawSample = JSON.parse(fs.readFileSync(rawSamplePath, "utf8"));
  assert.notEqual(result.pid, rawSample.processId, "Job supervisor PID must be distinct from the benchmark PID");
  assert.ok(
    rawSample.processScheduling.pre.ancestorProcessIds.includes(result.pid),
    "Benchmark ancestry must bind the Windows Job supervisor PID",
  );
  assert.equal(result.scheduling.schemaVersion, 5);
  assert.equal(result.scheduling.platform, "windows");
  assert.equal(result.scheduling.job.root.processId, rawSample.processId);
  assert.equal(result.scheduling.job.membershipProof.method, "IsProcessInJob(original-process-handle)");
  assert.equal(result.scheduling.job.membershipProof.verified, true);
  assert.equal(result.scheduling.job.drain.method, "QueryInformationJobObject.ActiveProcesses");
  assert.equal(result.scheduling.job.drain.reachedZero, true);
  assert.equal(result.scheduling.job.completionDiagnostics.deliveryGuaranteed, false);
  assert.deepEqual(result.scheduling.policy, {
    processorAffinityMask: "0x1",
    priorityClass: "High",
  });
  assert.equal(result.scheduling.rawArtifact.contentProducer.processId, rawSample.processId);
  assert.equal(result.scheduling.rawArtifact.contentProducer.equalsJobRoot, true);
  assert.equal(result.scheduling.rawArtifact.fileWriter.role, "windows-job-supervisor");
  assert.equal(result.scheduling.rawArtifact.transport.protocol, "named-pipe-raw-stream-v1");
  assert.match(result.scheduling.rawArtifact.transport.challengeSha256, /^[0-9a-f]{64}$/u);
  assert.equal(result.scheduling.rawArtifact.file.bytes, fs.statSync(rawSamplePath).size);
  assert.equal(result.scheduling.rawArtifact.file.sha256, sha256File(rawSamplePath));
  assert.match(result.scheduling.rawArtifact.file.fileId, /^[0-9a-f]+:[0-9a-f]+$/u);
  assert.equal(result.scheduling.rawArtifact.file.flushed, true);
  assertSchedulingPair(result.scheduling.controller, result.scheduling.controller.pre.processId);
  assertSchedulingPair(result.scheduling.benchmarkProcess, rawSample.processId);
  assertSchedulingRestored(originalScheduling, captureWindowsProcessScheduling(process.pid), "success");

  const nestedPath = path.join(outputRoot, "nested-launcher.json");
  const nestedResult = runFixture("nested-launcher", nestedPath);
  assert.ok(nestedResult.error, "Nested raw producer must be rejected");
  assert.match(
    nestedResult.error.message,
    /raw stream client processId.*Job root|client processId.*root/i,
  );
  assert.equal(fs.existsSync(nestedPath), false, "Rejected nested producer must not publish raw output");
  assertSchedulingRestored(originalScheduling, captureWindowsProcessScheduling(process.pid), "nested-launcher");

  const earlyExitStartedAt = Date.now();
  const earlyExitResult = runFixture(
    "early-exit-no-raw",
    path.join(outputRoot, "early-exit-no-raw.json"),
    20_000,
  );
  const earlyExitElapsedMs = Date.now() - earlyExitStartedAt;
  assert.ok(earlyExitResult.error, "Root exit before raw publication must fail");
  assert.match(earlyExitResult.error.message, /exited before raw.*17|exit code 17/i);
  assert.ok(
    earlyExitElapsedMs < 15_000,
    `Root early exit must beat the raw pipe timeout; elapsed=${earlyExitElapsedMs}ms`,
  );
  assertSchedulingRestored(
    originalScheduling,
    captureWindowsProcessScheduling(process.pid),
    "early-exit-no-raw",
  );

  const nestedForgedPath = path.join(outputRoot, "nested-forged-pid.json");
  const nestedForgedResult = runFixture("nested-forged-pid", nestedForgedPath);
  assert.ok(nestedForgedResult.error, "Nested forged producer must be rejected");
  assert.match(
    nestedForgedResult.error.message,
    /raw stream client processId.*Job root|client processId.*root/i,
  );
  assertSchedulingRestored(
    originalScheduling,
    captureWindowsProcessScheduling(process.pid),
    "nested-forged-pid",
  );

  const forgedPath = path.join(outputRoot, "forged-pid.json");
  assert.throws(
    () => runFixture("forged-pid", forgedPath),
    /raw content producer processId|processId.*content producer|processId.*Job root/i,
  );
  assertSchedulingRestored(originalScheduling, captureWindowsProcessScheduling(process.pid), "forged-pid");

  const forgedMemberPath = path.join(outputRoot, "job-member-forged-pid.json");
  const forgedMemberFailure = captureRejectedScheduledRun(
    () => runFixture("job-member-forged-pid", forgedMemberPath, 90_000),
    "A real Job member must not be accepted as the raw writer unless it performed attestation",
  );
  assert.match(
    forgedMemberFailure.message,
    /raw content producer processId|processId.*content producer/i,
  );
  assertSchedulingRestored(
    originalScheduling,
    captureWindowsProcessScheduling(process.pid),
    "job-member-forged-pid",
  );

  const postAttestationTamperPath = path.join(outputRoot, "post-attestation-tamper.json");
  const postAttestationTamperResult = runFixture(
    "post-attestation-tamper",
    postAttestationTamperPath,
  );
  assert.ok(postAttestationTamperResult.error, "Canonical raw path preemption must fail");
  assert.match(
    postAttestationTamperResult.error.message,
    /already exists|canonical raw|publish raw/i,
  );
  assertSchedulingRestored(
    originalScheduling,
    captureWindowsProcessScheduling(process.pid),
    "post-attestation-tamper",
  );

  const spawnFailure = runWindowsScheduledProcessSync({
    command: path.join(outputRoot, "missing-executable.exe"),
    args: [],
    cwd: root,
    env: process.env,
    rawSamplePath: path.join(outputRoot, "spawn-failure.json"),
    timeoutMs: 1_000,
    policy: benchmarkPolicy(),
  });
  assert.ok(spawnFailure.error, "Missing executable must report spawn error");
  assert.equal(spawnFailure.scheduling, null);
  assertSchedulingRestored(originalScheduling, captureWindowsProcessScheduling(process.pid), "spawn-failure");

  const timeoutResult = runFixture("timeout", path.join(outputRoot, "timeout.json"), 100);
  assert.ok(timeoutResult.error, "Timed out child must report an error");
  assert.equal(timeoutResult.scheduling, null);
  assertSchedulingRestored(originalScheduling, captureWindowsProcessScheduling(process.pid), "timeout");

  const nestedTimeoutRawPath = path.join(outputRoot, "nested-timeout-raw.json");
  const nestedTimeoutPidPath = path.join(outputRoot, "nested-timeout-pid.json");
  const nestedTimeoutResult = runFixture("nested-timeout", nestedTimeoutRawPath, 750, {
    nestedPidPath: nestedTimeoutPidPath,
    nestedWriteDelayMs: 1_800,
  });
  assert.ok(nestedTimeoutResult.error, "Nested launcher must time out");
  assert.equal(nestedTimeoutResult.scheduling, null);
  const nestedTimeoutChildPid = JSON.parse(fs.readFileSync(nestedTimeoutPidPath, "utf8")).processId;
  try {
    assert.equal(
      isProcessRunning(nestedTimeoutChildPid),
      false,
      "Scheduled helper must terminate the nested child before returning",
    );
    sleepSync(2_000);
    assert.equal(
      fs.existsSync(nestedTimeoutRawPath),
      false,
      "Terminated nested child must not write a delayed raw sample",
    );
  } finally {
    stopProcessForTestCleanup(nestedTimeoutChildPid);
  }
  assertSchedulingRestored(originalScheduling, captureWindowsProcessScheduling(process.pid), "nested-timeout");

  const invalidJsonPath = path.join(outputRoot, "invalid-json.json");
  const invalidJsonResult = runFixture("invalid-json", invalidJsonPath);
  assert.ok(invalidJsonResult.error, "Invalid JSON must fail in the supervisor");
  assert.match(
    invalidJsonResult.error.message,
    /JSON|Unexpected token|property name/i,
  );
  assert.equal(fs.existsSync(invalidJsonPath), false, "Invalid JSON must not publish canonical raw output");
  assertSchedulingRestored(originalScheduling, captureWindowsProcessScheduling(process.pid), "invalid-json");
} finally {
  fs.rmSync(outputRoot, { recursive: true, force: true });
}

function runFixture(mode, targetRawSamplePath, timeoutMs = 30_000, fixtureOptions = {}) {
  return runWindowsScheduledProcessSync({
    command: process.execPath,
    args: [fixturePath],
    cwd: root,
    env: {
      ...process.env,
      JSBRADGE_TEST_RAW_SAMPLE_PATH: targetRawSamplePath,
      JSBRADGE_TEST_SCHEDULING_MODE: mode,
      ...(fixtureOptions.nestedPidPath
        ? { JSBRADGE_TEST_NESTED_PID_PATH: fixtureOptions.nestedPidPath }
        : {}),
      ...(fixtureOptions.nestedWriteDelayMs
        ? { JSBRADGE_TEST_NESTED_WRITE_DELAY_MS: String(fixtureOptions.nestedWriteDelayMs) }
        : {}),
    },
    rawSamplePath: targetRawSamplePath,
    timeoutMs,
    policy: benchmarkPolicy(),
  });
}

for (const runnerName of ["jsbradge-runner.cjs", "godotjs-runner.cjs"]) {
  const source = fs.readFileSync(
    path.join(root, "tools", "windows-v8-benchmark-core", runnerName),
    "utf8",
  );
  assert.match(source, /runWindowsScheduledProcessSync/u, `${runnerName} must use the Windows scheduled process runner`);
  assert.match(source, /scheduling:\s*result\.scheduling/u, `${runnerName} must persist observed scheduling evidence`);
  if (runnerName === "jsbradge-runner.cjs") {
    assert.match(source, /func _is_lower_hex\(value: String\) -> bool:/u);
    assert.match(source, /not _is_lower_hex\(affinity_hex\)/u);
    assert.match(source, /affinity_hex\.begins_with\("0"\)/u);
  } else {
    assert.match(source, /\^0x\[1-9a-f\]\[0-9a-f\]\*\$/u);
  }
}

const jobSupervisorSource = fs.readFileSync(
  path.join(root, "tools", "windows-v8-benchmark-core", "windows-job-supervisor.cs"),
  "utf8",
);
for (const requiredJobPrimitive of [
  "CreateSuspended",
  "JobObjectLimitKillOnJobClose",
  "AssignProcessToJobObject",
  "CreateIoCompletionPort",
  "QueryInformationJobObject",
  "GetNamedPipeClientProcessId",
  "FileShare.None",
  "File.Move",
  "ResumeThread",
]) {
  assert.match(
    jobSupervisorSource,
    new RegExp(requiredJobPrimitive),
    `Windows Job supervisor is missing ${requiredJobPrimitive}`,
  );
}
const jobDrainSource = jobSupervisorSource.match(
  /private static void WaitForJobToDrain\([\s\S]*?private static JobObjectBasicAccountingInformationStruct QueryJobAccounting/u,
);
assert.ok(jobDrainSource, "Windows Job drain implementation missing");
assert.match(
  jobDrainSource[0],
  /if \(accounting\.ActiveProcesses == 0\)\s*\{\s*return;/u,
  "Job drain must terminate only from queried ActiveProcesses == 0",
);
const activeProcessZeroDiagnostic = jobDrainSource[0].match(
  /else if \(completionCode == JobObjectMessageActiveProcessZero\)\s*\{[\s\S]*?\}/u,
);
assert.ok(activeProcessZeroDiagnostic, "ACTIVE_PROCESS_ZERO diagnostic branch missing");
assert.match(activeProcessZeroDiagnostic[0], /ObservedActiveProcessZero = true/u);
assert.doesNotMatch(
  activeProcessZeroDiagnostic[0],
  /\b(?:return|break)\b/u,
  "ACTIVE_PROCESS_ZERO completion messages are diagnostic and must not terminate Job drain",
);

console.log("Windows benchmark process scheduling regression tests passed.");

function assertSchedulingPair(pair, expectedProcessId) {
  for (const observation of [pair.pre, pair.post]) {
    assert.equal(observation.processId, expectedProcessId);
    assert.equal(observation.processorAffinityMask, "0x1");
    assert.equal(observation.priorityClass, "High");
    assert.equal(observation.source, "windows-get-process");
    assert.match(observation.observedAt, /^\d{4}-\d{2}-\d{2}T/u);
    assert.equal(observation.resourceEvidence.process.processId, expectedProcessId);
    assert.match(observation.resourceEvidence.process.workingSetBytes, /^[1-9][0-9]*$/u);
    assert.match(observation.resourceEvidence.process.privateBytes, /^[1-9][0-9]*$/u);
    assert.match(observation.resourceEvidence.system.availablePhysicalBytes, /^[1-9][0-9]*$/u);
    assert.match(observation.resourceEvidence.system.committedBytes, /^[1-9][0-9]*$/u);
    assert.ok(
      BigInt(observation.resourceEvidence.system.committedBytes) <=
        BigInt(observation.resourceEvidence.system.commitLimitBytes),
    );
  }
}

function captureRejectedScheduledRun(run, message) {
  let result;
  try {
    result = run();
  } catch (error) {
    return error;
  }
  assert.ok(result?.error instanceof Error, message);
  assert.equal(result.scheduling, null, `${message}: rejected result must not contain scheduling evidence`);
  return result.error;
}

function assertSchedulingRestored(expected, actual, label) {
  assert.equal(actual.processorAffinityMask, expected.processorAffinityMask, `${label} affinity was not restored`);
  assert.equal(actual.priorityClass, expected.priorityClass, `${label} priority was not restored`);
}

function isProcessRunning(processId) {
  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    if (error?.code === "ESRCH") return false;
    throw error;
  }
}

function stopProcessForTestCleanup(processId) {
  if (!Number.isInteger(processId) || processId <= 0 || !isProcessRunning(processId)) return;
  childProcess.spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-Command",
      `Stop-Process -Id ${processId} -Force -ErrorAction SilentlyContinue`,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 10_000 },
  );
}

function sleepSync(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function benchmarkPolicy() {
  return {
    processorAffinityMask: "0x1",
    priorityClass: "High",
  };
}

function assertStrictPolicyInputPresence() {
  withSchedulingEnvironment(undefined, undefined, () => {
    assert.deepEqual(resolveWindowsSchedulingPolicy({}), {
      processorAffinityMask: defaultWindowsBenchmarkAffinityMask(),
      priorityClass: "High",
    });
    const expectedCpuCount = Math.max(1, Math.min(64, os.cpus().length));
    assert.equal(
      defaultWindowsBenchmarkAffinityMask(),
      `0x${((1n << BigInt(expectedCpuCount)) - 1n).toString(16)}`,
      "Default benchmark affinity must retain every logical processor visible to Node/V8 workers",
    );
    for (const invalidAffinityMask of ["", 0, false, null]) {
      assert.throws(
        () => resolveWindowsSchedulingPolicy({ processorAffinityMask: invalidAffinityMask }),
        /affinity mask must be a string|affinity mask must be (?:canonical lowercase )?hexadecimal/i,
        `Explicit affinity value ${String(invalidAffinityMask)} must not fall back to a default`,
      );
    }
    for (const invalidPriorityClass of ["", 0, false, null]) {
      assert.throws(
        () => resolveWindowsSchedulingPolicy({
          processorAffinityMask: "0x1",
          priorityClass: invalidPriorityClass,
        }),
        /priority class/i,
        `Explicit priority value ${String(invalidPriorityClass)} must not fall back to a default`,
      );
    }
  });

  withSchedulingEnvironment("", undefined, () => {
    assert.throws(
      () => resolveWindowsSchedulingPolicy({ priorityClass: "High" }),
      /affinity mask must be (?:canonical lowercase )?hexadecimal/i,
      "Present-but-empty affinity environment variable must be rejected",
    );
  });
  withSchedulingEnvironment(undefined, "", () => {
    assert.throws(
      () => resolveWindowsSchedulingPolicy({ processorAffinityMask: "0x1" }),
      /priority class/i,
      "Present-but-empty priority environment variable must be rejected",
    );
  });
}

function withSchedulingEnvironment(affinity, priority, callback) {
  const namesAndValues = [
    ["JSBRADGE_BENCHMARK_AFFINITY_MASK", affinity],
    ["JSBRADGE_BENCHMARK_PRIORITY_CLASS", priority],
  ];
  const previous = namesAndValues.map(([name]) => ({
    name,
    exists: Object.hasOwn(process.env, name),
    value: process.env[name],
  }));
  try {
    for (const [name, value] of namesAndValues) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    callback();
  } finally {
    for (const item of previous) {
      if (item.exists) process.env[item.name] = item.value;
      else delete process.env[item.name];
    }
  }
}

function assertSignedInt64AffinityScripts() {
  assert.match(
    captureAffinityApplyScript("0xffffffffffffffff"),
    /ProcessorAffinity=\[IntPtr\]\(\[Int64\]-1\)/u,
    "The full 64-bit affinity mask must use signed two's-complement decimal",
  );
  assert.match(
    captureAffinityApplyScript("0x8000000000000000"),
    /ProcessorAffinity=\[IntPtr\]\(\[Int64\]-9223372036854775808\)/u,
    "A bit-63 affinity mask must use signed two's-complement decimal",
  );
}

function assertWindowsCommandLineQuoting(tempRoot) {
  const commandLine = captureScheduledCommandLineSpec(tempRoot, [
    "",
    "two words",
    'embedded"quote',
    "trailing slash \\",
  ]);
  assert.equal(
    commandLine,
    '"synthetic child.exe" "" "two words" "embedded\\"quote" "trailing slash \\\\"',
    "Windows command line quoting must follow CommandLineToArgvW-compatible escaping",
  );
  assert.throws(
    () => captureScheduledCommandLineSpec(tempRoot, ["contains\0nul"]),
    /must not contain NUL/i,
    "Windows command line arguments containing NUL must be rejected before spawn",
  );
}

function captureScheduledCommandLineSpec(tempRoot, args) {
  const targetRawSamplePath = path.join(tempRoot, `command-line-${crypto.randomUUID()}.json`);
  const originalSpawnSync = childProcess.spawnSync;
  const spawnError = Object.assign(new Error("synthetic command-line capture"), { code: "ENOENT" });
  let encodedSpec = "";
  let captureCallCount = 0;
  childProcess.spawnSync = (command, childArgs, spawnOptions) => {
    if (isWindowsJobSupervisorSpawn(command, childArgs)) {
      encodedSpec = String(spawnOptions?.env?.JSBRADGE_WINDOWS_JOB_SPEC_BASE64 || "");
      return { error: spawnError, status: null, pid: undefined, stdout: "", stderr: "" };
    }
    assert.equal(command, "powershell.exe");
    captureCallCount += 1;
    const priorityClass = captureCallCount === 1 || captureCallCount === 4 ? "Normal" : "High";
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask: "0x1",
        priorityClass,
        ancestorProcessIds: [],
        resourceEvidence: syntheticResourceEvidence(process.pid),
      }),
      stderr: "",
    };
  };
  try {
    const result = runWindowsScheduledProcessSync({
      command: "synthetic child.exe",
      args,
      cwd: root,
      env: process.env,
      rawSamplePath: targetRawSamplePath,
      timeoutMs: 1_000,
      policy: benchmarkPolicy(),
    });
    assert.strictEqual(result.error, spawnError);
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
  assert.notEqual(encodedSpec, "", "Windows Job supervisor spec must be captured");
  return JSON.parse(Buffer.from(encodedSpec, "base64").toString("utf8")).commandLine;
}

function assertPrimaryFailureSurvivesMalformedJobEvidence(tempRoot) {
  const targetRawSamplePath = path.join(tempRoot, "malformed-job-evidence.json");
  const originalSpawnSync = childProcess.spawnSync;
  const spawnError = Object.assign(new Error("synthetic primary spawn failure"), { code: "ENOENT" });
  let captureCallCount = 0;
  childProcess.spawnSync = (command, args, spawnOptions) => {
    if (isWindowsJobSupervisorSpawn(command, args)) {
      fs.writeFileSync(
        spawnOptions.env.JSBRADGE_WINDOWS_JOB_EVIDENCE_PATH,
        "{malformed-json\n",
        { encoding: "utf8", flag: "wx" },
      );
      return { error: spawnError, status: null, pid: undefined, stdout: "", stderr: "" };
    }
    assert.equal(command, "powershell.exe");
    captureCallCount += 1;
    const priorityClass = captureCallCount === 1 || captureCallCount === 4 ? "Normal" : "High";
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask: "0x1",
        priorityClass,
        ancestorProcessIds: [],
        resourceEvidence: syntheticResourceEvidence(process.pid),
      }),
      stderr: "",
    };
  };
  let result;
  try {
    result = runWindowsScheduledProcessSync({
      command: "synthetic-child.exe",
      args: [],
      cwd: root,
      env: process.env,
      rawSamplePath: targetRawSamplePath,
      timeoutMs: 1_000,
      policy: benchmarkPolicy(),
    });
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
  assert.strictEqual(result.error, spawnError, "Malformed evidence must not replace the spawn failure");
  assert.ok(result.jobEvidenceError instanceof SyntaxError);
  assert.strictEqual(result.error.jobEvidenceError, result.jobEvidenceError);
}

function assertPrimaryFailureSurvivesEvidenceDirectoryCleanupFailure(tempRoot) {
  const targetRawSamplePath = path.join(tempRoot, "job-evidence-cleanup-failure.json");
  const originalSpawnSync = childProcess.spawnSync;
  const originalRmSync = fs.rmSync;
  const spawnError = Object.assign(new Error("synthetic primary spawn failure"), { code: "ENOENT" });
  const cleanupError = new Error("synthetic Job evidence directory cleanup failure");
  let evidenceDirectory = "";
  let captureCallCount = 0;
  childProcess.spawnSync = (command, args, spawnOptions) => {
    if (isWindowsJobSupervisorSpawn(command, args)) {
      evidenceDirectory = path.dirname(spawnOptions.env.JSBRADGE_WINDOWS_JOB_EVIDENCE_PATH);
      return { error: spawnError, status: null, pid: undefined, stdout: "", stderr: "" };
    }
    assert.equal(command, "powershell.exe");
    captureCallCount += 1;
    const priorityClass = captureCallCount === 1 || captureCallCount === 4 ? "Normal" : "High";
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask: "0x1",
        priorityClass,
        ancestorProcessIds: [],
        resourceEvidence: syntheticResourceEvidence(process.pid),
      }),
      stderr: "",
    };
  };
  fs.rmSync = (targetPath, options) => {
    if (evidenceDirectory && path.resolve(targetPath) === path.resolve(evidenceDirectory)) {
      throw cleanupError;
    }
    return originalRmSync(targetPath, options);
  };
  let result;
  try {
    result = runWindowsScheduledProcessSync({
      command: "synthetic-child.exe",
      args: [],
      cwd: root,
      env: process.env,
      rawSamplePath: targetRawSamplePath,
      timeoutMs: 1_000,
      policy: benchmarkPolicy(),
    });
  } finally {
    childProcess.spawnSync = originalSpawnSync;
    fs.rmSync = originalRmSync;
    if (evidenceDirectory) originalRmSync(evidenceDirectory, { recursive: true, force: true });
  }
  assert.strictEqual(result.error, spawnError, "Evidence cleanup failure must not replace the spawn failure");
  assert.strictEqual(result.jobEvidenceDirectoryCleanupError, cleanupError);
  assert.strictEqual(result.error.jobEvidenceDirectoryCleanupError, cleanupError);
}

function captureAffinityApplyScript(processorAffinityMask) {
  const originalSpawnSync = childProcess.spawnSync;
  let powershellScript = "";
  childProcess.spawnSync = (command, args) => {
    assert.equal(command, "powershell.exe");
    powershellScript = String(args.at(-1));
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask,
        priorityClass: "High",
        ancestorProcessIds: [],
      }),
      stderr: "",
    };
  };
  try {
    captureWindowsProcessScheduling(process.pid, {
      processorAffinityMask,
      priorityClass: "High",
    }, { includeAncestry: false });
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
  return powershellScript;
}

function assertLightweightCaptureOmitsCimAncestry() {
  const originalSpawnSync = childProcess.spawnSync;
  let powershellScript = "";
  childProcess.spawnSync = (command, args) => {
    assert.equal(command, "powershell.exe");
    powershellScript = String(args.at(-1));
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask: "0x1",
        priorityClass: "Normal",
      }),
      stderr: "",
    };
  };
  try {
    const observation = captureWindowsProcessScheduling(process.pid, null, {
      includeAncestry: false,
    });
    assert.equal(observation.processId, process.pid);
    assert.deepEqual(observation.ancestorProcessIds, []);
    assert.doesNotMatch(
      powershellScript,
      /Get-CimInstance|Add-Type|GetPerformanceInfo|GetAncestorProcessIds/u,
      "Lightweight controller capture must not load native evidence providers",
    );
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
}

function assertSchedulingCaptureTimeoutDiagnostics() {
  const originalSpawnSync = childProcess.spawnSync;
  const timeoutCause = Object.assign(new Error("synthetic scheduling timeout"), {
    code: "ETIMEDOUT",
  });
  childProcess.spawnSync = () => ({
    error: timeoutCause,
    status: null,
    stdout: "",
    stderr: "",
  });
  let failure;
  try {
    captureWindowsProcessScheduling(process.pid, null, {
      includeAncestry: false,
      includeResources: true,
    });
  } catch (error) {
    failure = error;
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
  assert.ok(failure instanceof Error, "Scheduling timeout must throw a decorated failure");
  assert.equal(failure.code, "ETIMEDOUT");
  assert.match(failure.message, /timed out after 10000 ms/u);
  assert.deepEqual(failure.failureDiagnostics, {
    schemaVersion: 1,
    kind: "windows-process-scheduling-capture-failure",
    code: "ETIMEDOUT",
    command: "powershell.exe",
    causeMessage: "synthetic scheduling timeout",
    processId: process.pid,
    timeoutMs: 10_000,
    policyMode: "observe-only",
    includeAncestry: false,
    includeResources: true,
    providers: ["psapi-get-performance-info"],
  });
}

function assertResourceEvidenceSchemaCompatibility() {
  validateWindowsResourceEvidence(syntheticResourceEvidence(process.pid), process.pid);
  validateWindowsResourceEvidence(
    syntheticLegacyResourceEvidence(process.pid),
    process.pid,
    LEGACY_WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
  );
  assert.throws(
    () => validateWindowsResourceEvidence(syntheticLegacyResourceEvidence(process.pid), process.pid),
    /schema mismatch/i,
    "Legacy WMI resource evidence must not pass as current native evidence",
  );
}

function assertPrimaryFailuresSurviveRestoreFailure(tempRoot) {
  const spawnError = Object.assign(new Error("synthetic spawn failure"), { code: "ENOENT" });
  const spawnResult = runWithSyntheticRestoreFailure({
    label: "spawn-failure",
    tempRoot,
    childResult: { error: spawnError, status: null, pid: undefined, stdout: "", stderr: "" },
  });
  assert.equal(spawnResult.restoreAttempted, true, "Spawn failure must attempt controller restoration");
  assertControllerScriptsAreLightweight(spawnResult.controllerScripts, "spawn failure");
  assert.equal(spawnResult.error, undefined, "Controller restoration must not replace the spawn failure result");
  assert.strictEqual(spawnResult.value.error, spawnError, "Spawn failure must retain the original error object");
  assert.strictEqual(
    spawnResult.value.controllerRestoreError,
    spawnResult.restoreError,
    "Spawn failure must expose restoration failure as secondary diagnostics",
  );

  const timeoutError = Object.assign(new Error("synthetic timeout"), { code: "ETIMEDOUT" });
  const timeoutResult = runWithSyntheticRestoreFailure({
    label: "timeout",
    tempRoot,
    childResult: { error: timeoutError, status: null, pid: 45002, stdout: "", stderr: "" },
  });
  assert.equal(timeoutResult.restoreAttempted, true, "Timeout must attempt controller restoration");
  assertControllerScriptsAreLightweight(timeoutResult.controllerScripts, "timeout");
  assert.equal(timeoutResult.error, undefined, "Controller restoration must not replace the timeout result");
  assert.strictEqual(timeoutResult.value.error, timeoutError, "Timeout must retain the original error object");
  assert.strictEqual(
    timeoutResult.value.controllerRestoreError,
    timeoutResult.restoreError,
    "Timeout must expose restoration failure as secondary diagnostics",
  );

  const invalidJsonResult = runWithSyntheticRestoreFailure({
    label: "invalid-json",
    tempRoot,
    childResult: { error: undefined, status: 0, pid: 45003, stdout: "", stderr: "" },
    rawContents: "{invalid-json\n",
  });
  assert.equal(invalidJsonResult.restoreAttempted, true, "Invalid JSON must attempt controller restoration");
  assertControllerScriptsAreLightweight(invalidJsonResult.controllerScripts, "invalid JSON");
  assert.ok(invalidJsonResult.error instanceof SyntaxError, "Invalid JSON must retain its original SyntaxError");
  assert.strictEqual(
    invalidJsonResult.error.controllerRestoreError,
    invalidJsonResult.restoreError,
    "Invalid JSON must expose restoration failure as secondary diagnostics",
  );
}

function assertPrimaryFailuresSurvivePostCaptureFailure(tempRoot) {
  const spawnError = Object.assign(new Error("synthetic spawn failure"), { code: "ENOENT" });
  const spawnResult = runWithSyntheticPostCaptureFailure({
    label: "spawn-failure-post-capture",
    tempRoot,
    childResult: { error: spawnError, status: null, pid: undefined, stdout: "", stderr: "" },
  });
  assert.equal(spawnResult.error, undefined, "Controller post capture must not replace the spawn failure result");
  assert.strictEqual(spawnResult.value.error, spawnError, "Spawn failure must retain the original error object");
  assert.strictEqual(
    spawnResult.value.controllerPostCaptureError,
    spawnResult.postCaptureError,
    "Spawn failure must expose post-capture failure as secondary diagnostics",
  );

  const timeoutError = Object.assign(new Error("synthetic timeout"), { code: "ETIMEDOUT" });
  const timeoutResult = runWithSyntheticPostCaptureFailure({
    label: "timeout-post-capture",
    tempRoot,
    childResult: { error: timeoutError, status: null, pid: 45012, stdout: "", stderr: "" },
  });
  assert.equal(timeoutResult.error, undefined, "Controller post capture must not replace the timeout result");
  assert.strictEqual(timeoutResult.value.error, timeoutError, "Timeout must retain the original error object");
  assert.strictEqual(
    timeoutResult.value.controllerPostCaptureError,
    timeoutResult.postCaptureError,
    "Timeout must expose post-capture failure as secondary diagnostics",
  );

  const invalidJsonResult = runWithSyntheticPostCaptureFailure({
    label: "invalid-json-post-capture",
    tempRoot,
    childResult: { error: undefined, status: 0, pid: 45013, stdout: "", stderr: "" },
    rawContents: "{invalid-json\n",
  });
  assert.ok(invalidJsonResult.error instanceof SyntaxError, "Invalid JSON must remain the primary error");
  assert.strictEqual(
    invalidJsonResult.error.controllerPostCaptureError,
    invalidJsonResult.postCaptureError,
    "Invalid JSON must expose post-capture failure as secondary diagnostics",
  );
}

function assertTimeoutSurvivesProcessTreeCleanupFailure(tempRoot) {
  const targetRawSamplePath = path.join(tempRoot, "synthetic-timeout-cleanup-failure.json");
  const originalSpawnSync = childProcess.spawnSync;
  const timeoutError = Object.assign(new Error("synthetic nested timeout"), {
    code: "ETIMEDOUT",
  });
  const cleanupError = new Error("synthetic process-tree cleanup failure");
  let captureCallCount = 0;
  childProcess.spawnSync = (command, args) => {
    if (isWindowsJobSupervisorSpawn(command, args)) {
      return {
        error: timeoutError,
        status: null,
        pid: 45022,
        stdout: "",
        stderr: "",
      };
    }
    assert.equal(command, "powershell.exe");
    const script = String(args.at(-1));
    if (/\$rootProcessId=/u.test(script)) throw cleanupError;
    captureCallCount += 1;
    const priorityClass = captureCallCount === 1 || captureCallCount === 4
      ? "Normal"
      : "High";
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask: "0x1",
        priorityClass,
        ancestorProcessIds: [],
        resourceEvidence: syntheticResourceEvidence(process.pid),
      }),
      stderr: "",
    };
  };
  let result;
  try {
    result = runWindowsScheduledProcessSync({
      command: "synthetic-child.exe",
      args: [],
      cwd: root,
      env: process.env,
      rawSamplePath: targetRawSamplePath,
      timeoutMs: 1_000,
      policy: benchmarkPolicy(),
    });
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
  assert.strictEqual(result.error, timeoutError, "Timeout must remain the primary error");
  assert.strictEqual(
    result.processTreeCleanupError,
    cleanupError,
    "Process-tree cleanup failure must be exposed as secondary diagnostics",
  );
  assert.strictEqual(result.error.processTreeCleanupError, cleanupError);
}

function runWithSyntheticPostCaptureFailure({ label, tempRoot, childResult, rawContents = null }) {
  const targetRawSamplePath = path.join(tempRoot, `synthetic-${label}.json`);
  const originalSpawnSync = childProcess.spawnSync;
  const postCaptureError = new Error(`synthetic ${label} post capture failure`);
  let captureCallCount = 0;
  childProcess.spawnSync = (command, args, spawnOptions) => {
    if (isWindowsJobSupervisorSpawn(command, args)) {
      if (rawContents !== null) {
        fs.writeFileSync(targetRawSamplePath, rawContents, { encoding: "utf8", flag: "wx" });
      }
      if (!childResult.error) {
        writeSyntheticSignedJobEvidence(spawnOptions, childResult.pid + 1);
      }
      return childResult;
    }
    assert.equal(command, "powershell.exe");
    const script = String(args.at(-1));
    if (/\$rootProcessId=/u.test(script)) {
      return syntheticProcessTreeCleanupResult(script);
    }
    captureCallCount += 1;
    if (captureCallCount === 3) throw postCaptureError;
    const priorityClass = captureCallCount === 1 || captureCallCount === 4 ? "Normal" : "High";
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask: "0x1",
        priorityClass,
        ancestorProcessIds: [],
        resourceEvidence: syntheticResourceEvidence(process.pid),
      }),
      stderr: "",
    };
  };
  let value;
  let error;
  try {
    value = runWindowsScheduledProcessSync({
      command: "synthetic-child.exe",
      args: [],
      cwd: root,
      env: process.env,
      rawSamplePath: targetRawSamplePath,
      timeoutMs: 1_000,
      policy: benchmarkPolicy(),
    });
  } catch (caught) {
    error = caught;
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
  return { value, error, postCaptureError };
}

function runWithSyntheticRestoreFailure({ label, tempRoot, childResult, rawContents = null }) {
  const targetRawSamplePath = path.join(tempRoot, `synthetic-${label}.json`);
  const originalSpawnSync = childProcess.spawnSync;
  const restoreError = new Error(`synthetic ${label} restore failure`);
  let powershellCallCount = 0;
  let restoreAttempted = false;
  const controllerScripts = [];
  childProcess.spawnSync = (command, args, spawnOptions) => {
    if (isWindowsJobSupervisorSpawn(command, args)) {
      if (rawContents !== null) {
        fs.writeFileSync(targetRawSamplePath, rawContents, { encoding: "utf8", flag: "wx" });
      }
      if (!childResult.error) {
        writeSyntheticSignedJobEvidence(spawnOptions, childResult.pid + 1);
      }
      return childResult;
    }
    assert.equal(command, "powershell.exe");
    const script = String(args.at(-1));
    if (/\$rootProcessId=/u.test(script)) {
      return syntheticProcessTreeCleanupResult(script);
    }
    powershellCallCount += 1;
    controllerScripts.push(script);
    if (powershellCallCount === 4) {
      restoreAttempted = true;
      throw restoreError;
    }
    const priorityClass = powershellCallCount === 1 ? "Normal" : "High";
    return {
      status: 0,
      stdout: JSON.stringify({
        processId: process.pid,
        processorAffinityMask: "0x1",
        priorityClass,
        ancestorProcessIds: [],
        resourceEvidence: syntheticResourceEvidence(process.pid),
      }),
      stderr: "",
    };
  };
  let value;
  let error;
  try {
    value = runWindowsScheduledProcessSync({
      command: "synthetic-child.exe",
      args: [],
      cwd: root,
      env: process.env,
      rawSamplePath: targetRawSamplePath,
      timeoutMs: 1_000,
      policy: benchmarkPolicy(),
    });
  } catch (caught) {
    error = caught;
  } finally {
    childProcess.spawnSync = originalSpawnSync;
  }
  return { value, error, restoreAttempted, restoreError, controllerScripts };
}

function assertControllerScriptsAreLightweight(scripts, label) {
  assert.equal(scripts.length, 4, `${label} must capture original/pre/post and attempt restoration`);
  for (const script of scripts) {
    assert.doesNotMatch(
      script,
      /Get-CimInstance/u,
      `${label} controller scheduling must not execute WMI/CIM queries`,
    );
  }
  assert.doesNotMatch(scripts[0], /GetPerformanceInfo/u);
  assert.match(scripts[1], /GetPerformanceInfo/u);
  assert.match(scripts[2], /GetPerformanceInfo/u);
  assert.doesNotMatch(scripts[3], /GetPerformanceInfo/u);
  assert.doesNotMatch(scripts[1], /GetAncestorProcessIds/u);
  assert.doesNotMatch(scripts[2], /GetAncestorProcessIds/u);
}

function syntheticResourceEvidence(processId) {
  return {
    schema: "jsbradge-windows-benchmark-resource-snapshot-v2",
    captureAttemptCount: 1,
    process: {
      processId,
      workingSetBytes: "268435456",
      privateBytes: "201326592",
    },
    system: {
      availablePhysicalBytes: "17179869184",
      totalVisiblePhysicalBytes: "34359738368",
      committedBytes: "25769803776",
      commitLimitBytes: "51539607552",
    },
    sources: {
      availablePhysicalBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.PhysicalAvailable*PageSize",
      totalVisiblePhysicalBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.PhysicalTotal*PageSize",
      committedBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.CommitTotal*PageSize",
      commitLimitBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.CommitLimit*PageSize",
      workingSetBytes: "System.Diagnostics.Process.WorkingSet64",
      privateBytes: "System.Diagnostics.Process.PrivateMemorySize64",
    },
  };
}

function syntheticLegacyResourceEvidence(processId) {
  return {
    ...syntheticResourceEvidence(processId),
    schema: "jsbradge-windows-benchmark-resource-snapshot-v1",
    sources: {
      availablePhysicalBytes: "Win32_PerfRawData_PerfOS_Memory.AvailableBytes",
      totalVisiblePhysicalBytes: "Win32_OperatingSystem.TotalVisibleMemorySize*1024",
      committedBytes: "Win32_PerfRawData_PerfOS_Memory.CommittedBytes",
      commitLimitBytes: "Win32_PerfRawData_PerfOS_Memory.CommitLimit",
      workingSetBytes: "System.Diagnostics.Process.WorkingSet64",
      privateBytes: "System.Diagnostics.Process.PrivateMemorySize64",
    },
  };
}

function syntheticProcessTreeCleanupResult(script) {
  const match = script.match(/\$rootProcessId=\[int\](\d+)/u);
  assert.ok(match, "Synthetic process-tree cleanup root PID is missing");
  return {
    status: 0,
    stdout: JSON.stringify({
      rootProcessId: Number(match[1]),
      terminatedProcessIds: [],
    }),
    stderr: "",
  };
}

function isWindowsJobSupervisorSpawn(command, args) {
  return command === "powershell.exe" &&
    Array.isArray(args) &&
    args.includes("-File") &&
    /windows-job-supervisor\.ps1$/iu.test(String(args.at(-1)));
}

function writeSyntheticSignedJobEvidence(spawnOptions, rootProcessId) {
  const evidencePath = spawnOptions?.env?.JSBRADGE_WINDOWS_JOB_EVIDENCE_PATH;
  const evidenceKey = spawnOptions?.env?.JSBRADGE_WINDOWS_JOB_EVIDENCE_KEY;
  assert.ok(evidencePath, "Synthetic Job evidence path is missing");
  assert.ok(evidenceKey, "Synthetic Job evidence key is missing");
  const spec = JSON.parse(
    Buffer.from(spawnOptions.env.JSBRADGE_WINDOWS_JOB_SPEC_BASE64, "base64").toString("utf8"),
  );
  const rawSampleSha256 = sha256File(spec.rawSamplePath);
  const rawStat = fs.statSync(spec.rawSamplePath, { bigint: true });
  const payload = JSON.stringify({
    schemaVersion: 3,
    complete: true,
    job: {
      root: {
        processId: rootProcessId,
        creationTimeFileTime: "1",
        imagePath: process.execPath,
        imageSha256: sha256File(process.execPath),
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
        observedNewProcessIds: [rootProcessId],
        observedActiveProcessZero: true,
      },
    },
    rawArtifact: {
      contentProducer: { processId: rootProcessId, equalsJobRoot: true },
      fileWriter: { role: "windows-job-supervisor" },
      transport: {
        protocol: "named-pipe-raw-stream-v1",
        challengeSha256: "a".repeat(64),
      },
      file: {
        bytes: Number(rawStat.size),
        sha256: rawSampleSha256,
        fileId: `${rawStat.dev.toString(16).padStart(8, "0")}:${rawStat.ino.toString(16).padStart(16, "0")}`,
        flushed: true,
      },
    },
  });
  const hmacSha256 = crypto
    .createHmac("sha256", Buffer.from(evidenceKey, "base64"))
    .update(payload, "utf8")
    .digest("hex");
  fs.writeFileSync(
    evidencePath,
    `${JSON.stringify({ payload, hmacSha256 })}\n`,
    { encoding: "utf8", flag: "wx" },
  );
}
