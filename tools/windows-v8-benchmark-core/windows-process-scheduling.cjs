#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { observedWindowsJob, recordJobExit, spawnWithLogs } = require("./process-observation.cjs");

const PRIORITY_CLASSES = new Set([
  "Idle",
  "BelowNormal",
  "Normal",
  "AboveNormal",
  "High",
  "RealTime",
]);
const LEGACY_WINDOWS_RESOURCE_EVIDENCE_SCHEMA = "godottsx-windows-benchmark-resource-snapshot-v1";
const LEGACY_WINDOWS_RESOURCE_EVIDENCE_SOURCES = Object.freeze({
  availablePhysicalBytes: "Win32_PerfRawData_PerfOS_Memory.AvailableBytes",
  totalVisiblePhysicalBytes: "Win32_OperatingSystem.TotalVisibleMemorySize*1024",
  committedBytes: "Win32_PerfRawData_PerfOS_Memory.CommittedBytes",
  commitLimitBytes: "Win32_PerfRawData_PerfOS_Memory.CommitLimit",
  workingSetBytes: "System.Diagnostics.Process.WorkingSet64",
  privateBytes: "System.Diagnostics.Process.PrivateMemorySize64",
});
const WINDOWS_RESOURCE_EVIDENCE_SCHEMA = "godottsx-windows-benchmark-resource-snapshot-v2";
const WINDOWS_RESOURCE_EVIDENCE_SOURCES = Object.freeze({
  availablePhysicalBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.PhysicalAvailable*PageSize",
  totalVisiblePhysicalBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.PhysicalTotal*PageSize",
  committedBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.CommitTotal*PageSize",
  commitLimitBytes: "Psapi.dll.GetPerformanceInfo.PERFORMANCE_INFORMATION.CommitLimit*PageSize",
  workingSetBytes: "System.Diagnostics.Process.WorkingSet64",
  privateBytes: "System.Diagnostics.Process.PrivateMemorySize64",
});
const WINDOWS_SCHEDULING_CAPTURE_TIMEOUT_MS = 10_000;
const WINDOWS_NATIVE_EVIDENCE_CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;

[StructLayout(LayoutKind.Sequential)]
public sealed class GodotTSXWindowsPerformanceInformation {
  public uint cb;
  public UIntPtr CommitTotal;
  public UIntPtr CommitLimit;
  public UIntPtr CommitPeak;
  public UIntPtr PhysicalTotal;
  public UIntPtr PhysicalAvailable;
  public UIntPtr SystemCache;
  public UIntPtr KernelTotal;
  public UIntPtr KernelPaged;
  public UIntPtr KernelNonpaged;
  public UIntPtr PageSize;
  public uint HandleCount;
  public uint ProcessCount;
  public uint ThreadCount;
}

[StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
public struct GodotTSXWindowsProcessEntry32 {
  public uint dwSize;
  public uint cntUsage;
  public uint th32ProcessID;
  public UIntPtr th32DefaultHeapID;
  public uint th32ModuleID;
  public uint cntThreads;
  public uint th32ParentProcessID;
  public int pcPriClassBase;
  public uint dwFlags;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szExeFile;
}

public static class GodotTSXWindowsNativeEvidence {
  private const uint SnapshotProcesses = 0x00000002;

  [DllImport("psapi.dll", SetLastError=true)]
  public static extern bool GetPerformanceInfo(
    [In, Out] GodotTSXWindowsPerformanceInformation information,
    uint size
  );

  [DllImport("kernel32.dll", SetLastError=true)]
  private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint processId);

  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  private static extern bool Process32FirstW(
    IntPtr snapshot,
    ref GodotTSXWindowsProcessEntry32 entry
  );

  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  private static extern bool Process32NextW(
    IntPtr snapshot,
    ref GodotTSXWindowsProcessEntry32 entry
  );

  [DllImport("kernel32.dll", SetLastError=true)]
  private static extern bool CloseHandle(IntPtr handle);

  public static uint[] GetAncestorProcessIds(uint processId, int maxDepth) {
    IntPtr snapshot = CreateToolhelp32Snapshot(SnapshotProcesses, 0);
    if (snapshot == new IntPtr(-1)) {
      throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    var parents = new Dictionary<uint, uint>();
    try {
      var entry = new GodotTSXWindowsProcessEntry32();
      entry.dwSize = (uint)Marshal.SizeOf(entry);
      if (!Process32FirstW(snapshot, ref entry)) {
        throw new Win32Exception(Marshal.GetLastWin32Error());
      }
      do {
        if (entry.th32ProcessID != 0) {
          parents[entry.th32ProcessID] = entry.th32ParentProcessID;
        }
        entry.dwSize = (uint)Marshal.SizeOf(entry);
      } while (Process32NextW(snapshot, ref entry));
    } finally {
      CloseHandle(snapshot);
    }

    var values = new List<uint>();
    var seen = new HashSet<uint>();
    uint cursor = processId;
    for (int index = 0; index < maxDepth; index += 1) {
      uint parent;
      if (!parents.TryGetValue(cursor, out parent) ||
          parent == 0 ||
          parent == processId ||
          !seen.Add(parent)) {
        break;
      }
      values.Add(parent);
      cursor = parent;
    }
    return values.ToArray();
  }
}
`;

function resolveWindowsSchedulingPolicy(input = {}) {
  assert.equal(process.platform, "win32", "Windows process scheduling is only available on Windows");
  assert.ok(input && typeof input === "object", "Windows scheduling policy input must be an object");
  const processorAffinityMask = canonicalAffinityMask(
    resolvePolicyInput(
      input,
      "processorAffinityMask",
      "GODOTTSX_BENCHMARK_AFFINITY_MASK",
      defaultWindowsBenchmarkAffinityMask(),
    ),
  );
  const priorityClass = resolvePolicyInput(
    input,
    "priorityClass",
    "GODOTTSX_BENCHMARK_PRIORITY_CLASS",
    "High",
  );
  assert.equal(typeof priorityClass, "string", "Windows priority class must be a string");
  assert.ok(PRIORITY_CLASSES.has(priorityClass), `Unsupported Windows priority class: ${priorityClass}`);
  return { processorAffinityMask, priorityClass };
}

function defaultWindowsBenchmarkAffinityMask() {
  const logicalProcessorCount = Math.max(1, Math.min(64, os.cpus().length));
  return `0x${((1n << BigInt(logicalProcessorCount)) - 1n).toString(16)}`;
}

function resolvePolicyInput(input, propertyName, environmentName, fallbackValue) {
  if (Object.hasOwn(input, propertyName)) return input[propertyName];
  if (Object.hasOwn(process.env, environmentName)) return process.env[environmentName];
  return fallbackValue;
}

function captureWindowsProcessScheduling(processId, policy = null, options = {}) {
  assert.equal(process.platform, "win32", "Windows process scheduling is only available on Windows");
  assert.ok(Number.isInteger(processId) && processId > 0, "Windows processId must be a positive integer");
  assert.ok(options && typeof options === "object", "Windows scheduling capture options must be an object");
  if (Object.hasOwn(options, "includeAncestry")) {
    assert.equal(typeof options.includeAncestry, "boolean", "Windows includeAncestry must be a boolean");
  }
  if (Object.hasOwn(options, "includeResources")) {
    assert.equal(typeof options.includeResources, "boolean", "Windows includeResources must be a boolean");
  }
  const includeAncestry = options.includeAncestry ?? true;
  const includeResources = options.includeResources ?? false;
  const normalizedPolicy = policy ? resolveWindowsSchedulingPolicy(policy) : null;
  const affinityDecimal = normalizedPolicy
    ? affinityMaskToSignedInt64Decimal(normalizedPolicy.processorAffinityMask)
    : "";
  const applySource = normalizedPolicy
    ? `$p.ProcessorAffinity=[IntPtr]([Int64]${affinityDecimal});$p.PriorityClass=[System.Diagnostics.ProcessPriorityClass]::${normalizedPolicy.priorityClass};$p.Refresh();`
    : "";
  const script = [
    "$ErrorActionPreference='Stop'",
    `$p=Get-Process -Id ${processId}`,
    applySource,
    windowsNativeProcessEvidencePowerShellSource({ includeAncestry, includeResources }),
    "$value=[ordered]@{processId=[int]$p.Id;processorAffinityMask=('0x'+$p.ProcessorAffinity.ToInt64().ToString('x'));priorityClass=$p.PriorityClass.ToString();ancestorProcessIds=@($ancestorIds);resourceEvidence=$resourceEvidence}",
    "$value|ConvertTo-Json -Compress -Depth 6",
  ].filter(Boolean).join(";");
  const result = childProcess.spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: WINDOWS_SCHEDULING_CAPTURE_TIMEOUT_MS },
  );
  if (result.error) {
    throw createWindowsSchedulingCaptureError(result.error, {
      processId,
      includeAncestry,
      includeResources,
      policyMode: normalizedPolicy ? "apply-and-observe" : "observe-only",
    });
  }
  assert.equal(result.status, 0, result.stderr || "Windows process scheduling query failed");
  const parsed = JSON.parse(String(result.stdout || "").trim());
  const observation = {
    processId: Number(parsed.processId),
    processorAffinityMask: canonicalAffinityMask(parsed.processorAffinityMask),
    priorityClass: String(parsed.priorityClass),
    ancestorProcessIds: Array.isArray(parsed.ancestorProcessIds)
      ? parsed.ancestorProcessIds.map(Number)
      : [],
    observedAt: new Date().toISOString(),
    source: "windows-get-process",
    ...(parsed.resourceEvidence === null || parsed.resourceEvidence === undefined
      ? {}
      : { resourceEvidence: validateWindowsResourceEvidence(parsed.resourceEvidence, processId) }),
  };
  assert.equal(observation.processId, processId, "Windows scheduling query returned another process");
  assert.ok(PRIORITY_CLASSES.has(observation.priorityClass), "Windows scheduling query returned an invalid priority");
  if (normalizedPolicy) {
    assert.equal(observation.processorAffinityMask, normalizedPolicy.processorAffinityMask, "Windows affinity policy was not applied");
    assert.equal(observation.priorityClass, normalizedPolicy.priorityClass, "Windows priority policy was not applied");
  }
  return observation;
}

function windowsNativeProcessEvidencePowerShellSource(options = {}) {
  assert.ok(options && typeof options === "object", "Windows native evidence options must be an object");
  const includeAncestry = options.includeAncestry ?? true;
  const includeResources = options.includeResources ?? true;
  assert.equal(typeof includeAncestry, "boolean", "Windows native ancestry option must be a boolean");
  assert.equal(typeof includeResources, "boolean", "Windows native resources option must be a boolean");
  const source = [
    "$ancestorIds=@()",
    "$resourceEvidence=$null",
  ];
  if (!includeAncestry && !includeResources) return source.join(";");

  const nativeSourceBase64 = Buffer.from(WINDOWS_NATIVE_EVIDENCE_CSHARP, "utf8").toString("base64");
  source.push(
    "$ProgressPreference='SilentlyContinue'",
    `$nativeEvidenceSource=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${nativeSourceBase64}'))`,
    "Add-Type -TypeDefinition $nativeEvidenceSource",
  );
  if (includeAncestry) {
    source.push(
      "$ancestorIds=@([GodotTSXWindowsNativeEvidence]::GetAncestorProcessIds([UInt32]$p.Id,32))",
    );
  }
  if (includeResources) {
    source.push(windowsResourceEvidencePowerShellSource());
  }
  return source.join(";");
}

function windowsResourceEvidencePowerShellSource() {
  const sourceEntries = Object.entries(WINDOWS_RESOURCE_EVIDENCE_SOURCES)
    .map(([key, value]) => `${key}='${value.replace(/'/gu, "''")}'`)
    .join(";");
  return [
    "$p.Refresh()",
    "$resourceAttemptCount=1",
    "$performanceInformation=New-Object GodotTSXWindowsPerformanceInformation",
    "$performanceInformation.cb=[UInt32][Runtime.InteropServices.Marshal]::SizeOf($performanceInformation)",
    "if(-not [GodotTSXWindowsNativeEvidence]::GetPerformanceInfo($performanceInformation,$performanceInformation.cb)){throw [ComponentModel.Win32Exception]::new([Runtime.InteropServices.Marshal]::GetLastWin32Error())}",
    "$nativePageSize=[UInt64]$performanceInformation.PageSize.ToUInt64()",
    `$resourceSources=[ordered]@{${sourceEntries}}`,
    `$resourceEvidence=[ordered]@{schema='${WINDOWS_RESOURCE_EVIDENCE_SCHEMA}';captureAttemptCount=[int]$resourceAttemptCount;process=[ordered]@{processId=[int]$p.Id;workingSetBytes=[string]$p.WorkingSet64;privateBytes=[string]$p.PrivateMemorySize64};system=[ordered]@{availablePhysicalBytes=[string]([UInt64]$performanceInformation.PhysicalAvailable.ToUInt64()*$nativePageSize);totalVisiblePhysicalBytes=[string]([UInt64]$performanceInformation.PhysicalTotal.ToUInt64()*$nativePageSize);committedBytes=[string]([UInt64]$performanceInformation.CommitTotal.ToUInt64()*$nativePageSize);commitLimitBytes=[string]([UInt64]$performanceInformation.CommitLimit.ToUInt64()*$nativePageSize)};sources=$resourceSources}`,
  ].join(";");
}

function createWindowsSchedulingCaptureError(cause, context) {
  const code = String(cause?.code || "WINDOWS_SCHEDULING_CAPTURE_FAILED");
  const timedOut = code === "ETIMEDOUT";
  const providers = [
    ...(context.includeAncestry ? ["kernel32-toolhelp32-process-snapshot"] : []),
    ...(context.includeResources ? ["psapi-get-performance-info"] : []),
  ];
  const failureDiagnostics = {
    schemaVersion: 1,
    kind: "windows-process-scheduling-capture-failure",
    code,
    command: "powershell.exe",
    causeMessage: String(cause?.message || cause),
    processId: context.processId,
    timeoutMs: WINDOWS_SCHEDULING_CAPTURE_TIMEOUT_MS,
    policyMode: context.policyMode,
    includeAncestry: context.includeAncestry,
    includeResources: context.includeResources,
    providers,
  };
  const operationDescription = timedOut
    ? `timed out after ${WINDOWS_SCHEDULING_CAPTURE_TIMEOUT_MS} ms`
    : `failed (timeoutMs=${WINDOWS_SCHEDULING_CAPTURE_TIMEOUT_MS})`;
  const error = new Error(
    `Windows process scheduling capture ${operationDescription} ` +
      `(processId=${context.processId}, policyMode=${context.policyMode}, ` +
      `includeAncestry=${context.includeAncestry}, includeResources=${context.includeResources}, ` +
      `providers=${providers.join(",") || "none"})`,
    { cause },
  );
  error.code = code;
  error.failureDiagnostics = failureDiagnostics;
  return error;
}

function validateWindowsResourceEvidence(
  value,
  expectedProcessId,
  expectedSchema = WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), "Windows resource evidence missing");
  assert.ok(
    expectedSchema === WINDOWS_RESOURCE_EVIDENCE_SCHEMA ||
      expectedSchema === LEGACY_WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
    "Windows expected resource evidence schema is unsupported",
  );
  assert.equal(value.schema, expectedSchema, "Windows resource evidence schema mismatch");
  assert.ok(
    Number.isInteger(value.captureAttemptCount) &&
      value.captureAttemptCount >= 1 &&
      value.captureAttemptCount <= (expectedSchema === WINDOWS_RESOURCE_EVIDENCE_SCHEMA ? 1 : 3),
    "Windows resource evidence captureAttemptCount is invalid",
  );
  assert.ok(value.process && typeof value.process === "object", "Windows process resource evidence missing");
  assert.equal(value.process.processId, expectedProcessId, "Windows process resource evidence processId mismatch");
  for (const key of ["workingSetBytes", "privateBytes"]) {
    assertPositiveDecimalBytes(value.process[key], `Windows process ${key}`);
  }
  assert.ok(value.system && typeof value.system === "object", "Windows system resource evidence missing");
  for (const key of [
    "availablePhysicalBytes",
    "totalVisiblePhysicalBytes",
    "committedBytes",
    "commitLimitBytes",
  ]) {
    assertPositiveDecimalBytes(value.system[key], `Windows system ${key}`);
  }
  assert.ok(
    BigInt(value.system.availablePhysicalBytes) <= BigInt(value.system.totalVisiblePhysicalBytes),
    "Windows available physical memory exceeds total visible physical memory",
  );
  assert.ok(
    BigInt(value.system.committedBytes) <= BigInt(value.system.commitLimitBytes),
    "Windows committed bytes exceed commit limit",
  );
  const expectedSources = expectedSchema === WINDOWS_RESOURCE_EVIDENCE_SCHEMA
    ? WINDOWS_RESOURCE_EVIDENCE_SOURCES
    : LEGACY_WINDOWS_RESOURCE_EVIDENCE_SOURCES;
  assert.deepEqual(value.sources, expectedSources, "Windows resource evidence sources mismatch");
  return structuredClone(value);
}

function assertPositiveDecimalBytes(value, label) {
  assert.equal(typeof value, "string", `${label} must be a decimal string`);
  assert.match(value, /^[1-9][0-9]*$/u, `${label} must be canonical positive decimal bytes`);
  assert.ok(BigInt(value) <= 0xffffffffffffffffn, `${label} exceeds UInt64`);
}

function runWindowsScheduledProcessSync(options) {
  assert.ok(options && typeof options === "object", "Scheduled process options missing");
  assert.ok(typeof options.command === "string" && options.command.length > 0, "Scheduled process command missing");
  assert.ok(Array.isArray(options.args), "Scheduled process args must be an array");
  assert.ok(typeof options.rawSamplePath === "string" && options.rawSamplePath.length > 0, "Scheduled process rawSamplePath missing");
  const policy = resolveWindowsSchedulingPolicy(options.policy || {});
  const originalControllerScheduling = captureWindowsProcessScheduling(process.pid, null, { includeAncestry: false });
  let controllerPre;
  let controllerPost;
  let result;
  let completedResult;
  let primaryError;
  let controllerPostCaptureError;
  let processTreeCleanupError;
  try {
    controllerPre = captureWindowsProcessScheduling(process.pid, policy, {
      includeAncestry: false,
      includeResources: true,
    });
    result = runWindowsJobContainedProcessSync(options, policy);
    if (result?.error?.code === "ETIMEDOUT" &&
        Number.isInteger(result.pid) && result.pid > 0) {
      try {
        terminateWindowsProcessDescendants(result.pid);
      } catch (error) {
        processTreeCleanupError = error;
      }
    }
    try {
      controllerPost = captureWindowsProcessScheduling(process.pid, null, {
        includeAncestry: false,
        includeResources: true,
      });
    } catch (error) {
      controllerPostCaptureError = error;
    }
    completedResult = finalizeScheduledProcessResult(
      result,
      options.rawSamplePath,
      policy,
      controllerPre,
      controllerPost,
    );
    if (controllerPostCaptureError && completedResult.scheduling !== null) {
      throw controllerPostCaptureError;
    }
  } catch (error) {
    primaryError = error;
  }
  let controllerRestoreError;
  try {
    captureWindowsProcessScheduling(process.pid, originalControllerScheduling, { includeAncestry: false });
  } catch (error) {
    controllerRestoreError = error;
  }
  if (primaryError) {
    if (processTreeCleanupError) {
      primaryError.processTreeCleanupError = processTreeCleanupError;
    }
    if (controllerPostCaptureError && primaryError !== controllerPostCaptureError) {
      primaryError.controllerPostCaptureError = controllerPostCaptureError;
    }
    if (controllerRestoreError) primaryError.controllerRestoreError = controllerRestoreError;
    throw primaryError;
  }
  if (processTreeCleanupError) {
    completedResult.processTreeCleanupError = processTreeCleanupError;
    if (completedResult.error) {
      completedResult.error.processTreeCleanupError = processTreeCleanupError;
    }
  }
  if (controllerPostCaptureError) {
    completedResult.controllerPostCaptureError = controllerPostCaptureError;
    if (completedResult.error) {
      completedResult.error.controllerPostCaptureError = controllerPostCaptureError;
    }
  }
  if (controllerRestoreError) {
    if (completedResult?.scheduling === null) {
      completedResult.controllerRestoreError = controllerRestoreError;
      if (completedResult.error) completedResult.error.controllerRestoreError = controllerRestoreError;
      return completedResult;
    }
    throw controllerRestoreError;
  }
  return completedResult;
}

function finalizeScheduledProcessResult(result, rawSamplePath, policy, controllerPre, controllerPost) {
  if (result.error || result.status !== 0 || !fs.existsSync(rawSamplePath)) {
    return { ...result, scheduling: null };
  }
  const jobEvidence = result.jobEvidence;
  assert.ok(jobEvidence?.complete === true, "Complete Windows Job evidence missing");
  const rawSample = readSupervisorRawSample(rawSamplePath, jobEvidence.rawArtifact);
  assert.ok(Number.isInteger(result.pid) && result.pid > 0, "Scheduled spawn processId missing");
  assert.ok(
    Number.isInteger(jobEvidence.job?.root?.processId) && jobEvidence.job.root.processId > 0,
    "Scheduled Job root processId missing",
  );
  const benchmarkProcess = rawSample.processScheduling;
  assert.ok(benchmarkProcess?.pre && benchmarkProcess?.post, "Godot raw sample scheduling evidence missing");
  for (const observation of [benchmarkProcess.pre, benchmarkProcess.post]) {
    assert.equal(observation.processId, rawSample.processId, "Godot scheduling processId mismatch");
    assert.equal(observation.processorAffinityMask, policy.processorAffinityMask, "Godot affinity did not inherit benchmark policy");
    assert.equal(observation.priorityClass, policy.priorityClass, "Godot priority did not inherit benchmark policy");
    assert.equal(observation.source, "windows-get-process", "Godot scheduling source mismatch");
    validateWindowsResourceEvidence(observation.resourceEvidence, rawSample.processId);
    assert.ok(Array.isArray(observation.ancestorProcessIds), "Godot process ancestry missing");
    assert.equal(
      observation.processId === result.pid || observation.ancestorProcessIds.includes(result.pid),
      true,
      "Godot process ancestry does not contain the scheduled spawn processId",
    );
  }
  validateWindowsResourceEvidence(controllerPre.resourceEvidence, controllerPre.processId);
  validateWindowsResourceEvidence(controllerPost.resourceEvidence, controllerPost.processId);
  assert.equal(
    rawSample.processId,
    jobEvidence.rawArtifact.contentProducer.processId,
    "Raw content producer processId mismatch",
  );
  assert.equal(
    rawSample.processId,
    jobEvidence.job.root.processId,
    "Raw sample processId does not match the trusted Job root",
  );
  return {
    ...result,
    scheduling: {
      schemaVersion: 5,
      platform: "windows",
      policy,
      spawnProcessId: result.pid,
      job: jobEvidence.job,
      rawArtifact: jobEvidence.rawArtifact,
      controller: { pre: controllerPre, post: controllerPost },
      benchmarkProcess,
    },
  };
}

function canonicalAffinityMask(value) {
  assert.equal(typeof value, "string", "Windows affinity mask must be a string");
  assert.match(value, /^0x[1-9a-f][0-9a-f]*$/u, "Windows affinity mask must be canonical lowercase hexadecimal");
  const numeric = BigInt(value);
  assert.ok(numeric <= 0xffffffffffffffffn, "Windows affinity mask must fit in 64-bit unsigned storage");
  return value;
}

function affinityMaskToSignedInt64Decimal(value) {
  const numeric = BigInt(value);
  const signed = numeric >= 0x8000000000000000n
    ? numeric - 0x10000000000000000n
    : numeric;
  return signed.toString(10);
}

function runWindowsJobContainedProcessSync(options, policy) {
  const supervisorPath = path.join(__dirname, "windows-job-supervisor.ps1");
  assert.ok(fs.existsSync(supervisorPath), "Windows Job Object supervisor is missing");
  const commandLine = [options.command, ...options.args]
    .map(quoteWindowsCommandLineArgument)
    .join(" ");
  const timeoutMs = Number(options.timeoutMs || 120_000);
  assert.ok(
    Number.isSafeInteger(timeoutMs) && timeoutMs > 0,
    "Windows scheduled process timeout must be a positive integer",
  );
  const supervisorStartupGraceMs = 30_000;
  const supervisorProcessTimeoutMs = timeoutMs + supervisorStartupGraceMs;
  assert.ok(
    Number.isSafeInteger(supervisorProcessTimeoutMs),
    "Windows supervisor process timeout exceeds safe integer range",
  );
  const rawPipeName = `godottsx-benchmark-${process.pid}-${crypto.randomBytes(16).toString("hex")}`;
  const observation = observedWindowsJob.getStore();
  const exitFile = observation && path.join(observation.directory, "job-root-exit.json");
  const spec = Buffer.from(JSON.stringify({
    commandLine,
    workingDirectory: path.resolve(options.cwd || process.cwd()),
    rawSamplePath: path.resolve(options.rawSamplePath),
    attestationTimeoutMilliseconds: timeoutMs,
    processObservationFile: exitFile,
  }), "utf8").toString("base64");
  const evidenceDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "godottsx-windows-job-evidence-"),
  );
  const evidencePath = path.join(evidenceDirectory, "job-evidence.json");
  const evidenceKey = crypto.randomBytes(32);
  let result;
  let operationError;
  try {
    const spawn = observation ? spawnWithLogs.bind(null, observation.directory) : childProcess.spawnSync;
    result = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        supervisorPath,
      ],
      {
        cwd: options.cwd,
        env: {
          ...(options.env || process.env),
          GODOTTSX_BENCHMARK_AFFINITY_MASK: policy.processorAffinityMask,
          GODOTTSX_BENCHMARK_PRIORITY_CLASS: policy.priorityClass,
          GODOTTSX_WINDOWS_JOB_SPEC_BASE64: spec,
          GODOTTSX_WINDOWS_JOB_EVIDENCE_PATH: evidencePath,
          GODOTTSX_WINDOWS_JOB_EVIDENCE_KEY: evidenceKey.toString("base64"),
          GODOTTSX_WINDOWS_RAW_STREAM_PIPE_NAME: rawPipeName,
        },
        encoding: options.encoding || "utf8",
        timeout: supervisorProcessTimeoutMs,
        windowsHide: options.windowsHide !== false,
      },
    );
    let evidence;
    let jobEvidenceError;
    try {
      evidence = readSignedWindowsJobEvidence(evidencePath, evidenceKey);
    } catch (error) {
      jobEvidenceError = error;
    }
    if (observation) recordJobExit(observation.launch, options, result, exitFile, evidence?.job.root);
    if (jobEvidenceError && result.error) {
      result.jobEvidenceError = jobEvidenceError;
      result.error.jobEvidenceError = jobEvidenceError;
    } else if (jobEvidenceError) {
      throw jobEvidenceError;
    }
    if (evidence) {
      result.jobEvidenceComplete = evidence.complete;
      result.jobEvidence = evidence;
    }
    if (!result.error && result.status === 0 && evidence?.complete !== true) {
      result.error = Object.assign(
        new Error("Windows Job Object supervisor did not publish complete signed evidence"),
        { code: "GODOTTSX_JOB_EVIDENCE_INCOMPLETE" },
      );
    }
    if (!result.error && result.status === 253 && evidence?.complete !== true) {
      result.error = decodeWindowsJobSupervisorError(result.stderr);
    }
  } catch (error) {
    operationError = error;
  }
  let evidenceDirectoryCleanupError;
  try {
    fs.rmSync(evidenceDirectory, { recursive: true, force: true });
  } catch (error) {
    evidenceDirectoryCleanupError = error;
  }
  if (operationError) {
    if (evidenceDirectoryCleanupError) {
      operationError.jobEvidenceDirectoryCleanupError =
        evidenceDirectoryCleanupError;
    }
    throw operationError;
  }
  if (evidenceDirectoryCleanupError) {
    if (result?.error) {
      result.jobEvidenceDirectoryCleanupError = evidenceDirectoryCleanupError;
      result.error.jobEvidenceDirectoryCleanupError =
        evidenceDirectoryCleanupError;
    } else {
      throw evidenceDirectoryCleanupError;
    }
  }
  return result;
}

function readSignedWindowsJobEvidence(evidencePath, evidenceKey) {
  if (!fs.existsSync(evidencePath)) return null;
  const parsed = JSON.parse(
    fs.readFileSync(evidencePath, "utf8").replace(/^\uFEFF/u, ""),
  );
  assert.equal(typeof parsed.payload, "string", "Windows Job evidence payload missing");
  assert.match(
    parsed.hmacSha256,
    /^[0-9a-f]{64}$/u,
    "Windows Job evidence signature is invalid",
  );
  const expectedSignature = crypto
    .createHmac("sha256", evidenceKey)
    .update(parsed.payload, "utf8")
    .digest();
  const actualSignature = Buffer.from(parsed.hmacSha256, "hex");
  assert.equal(
    actualSignature.length,
    expectedSignature.length,
    "Windows Job evidence signature length mismatch",
  );
  assert.equal(
    crypto.timingSafeEqual(actualSignature, expectedSignature),
    true,
    "Windows Job evidence signature mismatch",
  );
  const payload = JSON.parse(parsed.payload);
  assert.equal(payload.schemaVersion, 3, "Windows Job evidence payload schema mismatch");
  assert.equal(typeof payload.complete, "boolean", "Windows Job evidence completeness missing");
  assert.ok(payload.job && typeof payload.job === "object", "Windows Job evidence job missing");
  const root = payload.job.root;
  assert.ok(
    Number.isInteger(root?.processId) && root.processId > 0,
    "Windows Job evidence root processId is invalid",
  );
  assert.match(root.creationTimeFileTime, /^\d+$/u, "Windows Job root creation time is invalid");
  assert.equal(typeof root.imagePath, "string", "Windows Job root image path missing");
  assert.match(root.imageSha256, /^[0-9a-f]{64}$/u, "Windows Job root image SHA-256 is invalid");
  assert.deepEqual(payload.job.membershipProof, {
    method: "IsProcessInJob(original-process-handle)",
    verified: true,
  });
  assert.equal(
    payload.job.drain?.method,
    "QueryInformationJobObject.ActiveProcesses",
    "Windows Job drain method mismatch",
  );
  assert.equal(typeof payload.job.drain?.reachedZero, "boolean", "Windows Job drain state missing");
  const diagnostics = payload.job.completionDiagnostics;
  assert.equal(diagnostics?.deliveryGuaranteed, false, "Completion diagnostics must not claim reliable delivery");
  assert.ok(Array.isArray(diagnostics.observedNewProcessIds), "Completion diagnostic processIds missing");
  assert.equal(
    diagnostics.observedNewProcessIds.every(value => Number.isInteger(value) && value > 0),
    true,
    "Completion diagnostic processIds are invalid",
  );
  assert.equal(typeof diagnostics.observedActiveProcessZero, "boolean");
  if (payload.complete) {
    assert.equal(payload.job.drain.reachedZero, true, "Complete Windows Job evidence did not drain");
    validateRawArtifactEvidence(payload.rawArtifact, root.processId);
  } else {
    assert.equal(payload.rawArtifact, null, "Incomplete Windows Job evidence must not publish rawArtifact");
  }
  return payload;
}

function validateRawArtifactEvidence(rawArtifact, rootProcessId) {
  assert.ok(rawArtifact && typeof rawArtifact === "object", "Windows rawArtifact missing");
  assert.deepEqual(rawArtifact.contentProducer, {
    processId: rootProcessId,
    equalsJobRoot: true,
  });
  assert.deepEqual(rawArtifact.fileWriter, { role: "windows-job-supervisor" });
  assert.equal(rawArtifact.transport?.protocol, "named-pipe-raw-stream-v1");
  assert.match(rawArtifact.transport?.challengeSha256, /^[0-9a-f]{64}$/u);
  assert.ok(Number.isSafeInteger(rawArtifact.file?.bytes) && rawArtifact.file.bytes > 0);
  assert.match(rawArtifact.file?.sha256, /^[0-9a-f]{64}$/u);
  assert.match(rawArtifact.file?.fileId, /^[0-9a-f]{8}:[0-9a-f]{16}$/u);
  assert.equal(rawArtifact.file?.flushed, true);
}

function readSupervisorRawSample(rawSamplePath, rawArtifact) {
  validateRawArtifactEvidence(rawArtifact, rawArtifact?.contentProducer?.processId);
  const capture = captureRegularFile(rawSamplePath);
  assert.equal(capture.bytes.length, rawArtifact.file.bytes, "Windows raw sample byte length mismatch");
  assert.equal(
    capture.sha256,
    rawArtifact.file.sha256,
    "Windows raw sample does not match the supervisor-produced SHA-256",
  );
  assert.equal(
    capture.fileId,
    rawArtifact.file.fileId,
    "Windows raw sample file identity does not match the supervisor-produced fileId",
  );
  const rawSample = JSON.parse(capture.bytes.toString("utf8").replace(/^\uFEFF/u, ""));
  assert.equal(
    rawSample.processId,
    rawArtifact.contentProducer.processId,
    "Windows raw sample processId does not match the raw content producer processId",
  );
  return rawSample;
}

function captureRegularFile(filePath) {
  const resolvedPath = path.resolve(filePath);
  const pathBefore = fs.lstatSync(resolvedPath, { bigint: true });
  assert.equal(pathBefore.isSymbolicLink(), false, "Windows raw sample must not be a symbolic link");
  assert.equal(pathBefore.isFile(), true, "Windows raw sample must be a regular file");
  const fd = fs.openSync(resolvedPath, "r");
  try {
    const before = fs.fstatSync(fd, { bigint: true });
    assertSameFileIdentity(pathBefore, before, "Windows raw sample changed while opening");
    assert.ok(before.size <= BigInt(Number.MAX_SAFE_INTEGER), "Windows raw sample is too large");
    const bytes = Buffer.alloc(Number(before.size));
    let offset = 0;
    while (offset < bytes.length) {
      const count = fs.readSync(fd, bytes, offset, bytes.length - offset, offset);
      assert.ok(count > 0, "Windows raw sample ended before its captured size");
      offset += count;
    }
    const after = fs.fstatSync(fd, { bigint: true });
    assertSameFileIdentity(before, after, "Windows raw sample changed while reading");
    const pathAfter = fs.lstatSync(resolvedPath, { bigint: true });
    assertSameFileIdentity(after, pathAfter, "Windows raw sample path was replaced");
    return {
      bytes,
      sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      fileId: `${before.dev.toString(16).padStart(8, "0")}:${before.ino.toString(16).padStart(16, "0")}`,
    };
  } finally {
    fs.closeSync(fd);
  }
}

function assertSameFileIdentity(expected, actual, message) {
  assert.equal(actual.isFile(), true, `${message}: not a regular file`);
  assert.equal(actual.isSymbolicLink(), false, `${message}: symbolic link`);
  assert.equal(actual.dev, expected.dev, `${message}: device mismatch`);
  assert.equal(actual.ino, expected.ino, `${message}: inode mismatch`);
  assert.equal(actual.size, expected.size, `${message}: size mismatch`);
  assert.equal(actual.mtimeNs, expected.mtimeNs, `${message}: modification time mismatch`);
  assert.equal(actual.ctimeNs, expected.ctimeNs, `${message}: change time mismatch`);
}

function quoteWindowsCommandLineArgument(value) {
  assert.equal(typeof value, "string", "Windows scheduled process arguments must be strings");
  assert.doesNotMatch(
    value,
    /\u0000/u,
    "Windows scheduled process arguments must not contain NUL",
  );
  if (value.length > 0 && !/[\s"]/u.test(value)) return value;
  let quoted = '"';
  let backslashCount = 0;
  for (const character of value) {
    if (character === "\\") {
      backslashCount += 1;
      continue;
    }
    if (character === '"') {
      quoted += "\\".repeat(backslashCount * 2 + 1) + '"';
      backslashCount = 0;
      continue;
    }
    quoted += "\\".repeat(backslashCount) + character;
    backslashCount = 0;
  }
  quoted += "\\".repeat(backslashCount * 2) + '"';
  return quoted;
}

function decodeWindowsJobSupervisorError(stderr) {
  const match = String(stderr || "").match(
    /GODOTTSX_JOB_SUPERVISOR_ERROR:([A-Za-z0-9+/=]+)/u,
  );
  if (!match) {
    return Object.assign(
      new Error("Windows Job Object supervisor failed without structured diagnostics"),
      { code: "GODOTTSX_JOB_SUPERVISOR_FAILED" },
    );
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(match[1], "base64").toString("utf8"));
  } catch (cause) {
    return Object.assign(
      new Error("Windows Job Object supervisor output is malformed", { cause }),
      { code: "GODOTTSX_JOB_SUPERVISOR_OUTPUT_INVALID" },
    );
  }
  return Object.assign(
    new Error(String(payload.message || "Windows Job Object supervisor failed")),
    {
      code: "GODOTTSX_JOB_SUPERVISOR_FAILED",
      supervisorType: String(payload.type || ""),
      supervisorHresult: Number(payload.hresult || 0),
    },
  );
}

function terminateWindowsProcessDescendants(rootProcessId) {
  assert.ok(
    Number.isInteger(rootProcessId) && rootProcessId > 0,
    "Windows process-tree cleanup root processId must be a positive integer",
  );
  const script = [
    "$ErrorActionPreference='Stop'",
    `$rootProcessId=[int]${rootProcessId}`,
    "$known=@{}",
    "$terminated=New-Object System.Collections.Generic.List[int]",
    "for($pass=0;$pass -lt 4;$pass++){",
    "$queue=New-Object System.Collections.Generic.Queue[int]",
    "$depth=@{}",
    "$depth[$rootProcessId]=0",
    "$queue.Enqueue($rootProcessId)",
    "foreach($pid in @($known.Keys)){$depth[[int]$pid]=1;$queue.Enqueue([int]$pid)}",
    "$scanned=New-Object System.Collections.Generic.HashSet[int]",
    "while($queue.Count -gt 0){$parent=[int]$queue.Dequeue();if(-not $scanned.Add($parent)){continue};$rows=@(Get-CimInstance -ClassName Win32_Process -Filter ('ParentProcessId = '+$parent) | Select-Object ProcessId,ParentProcessId);foreach($row in $rows){$pid=[int]$row.ProcessId;if($pid -le 0 -or $pid -eq $rootProcessId){continue};if(-not $known.ContainsKey($pid)){$known[$pid]=1};if(-not $depth.ContainsKey($pid)){$depth[$pid]=[int]$depth[$parent]+1};$queue.Enqueue($pid)}}",
    "$targets=@($depth.GetEnumerator() | Where-Object {[int]$_.Key -ne $rootProcessId} | Sort-Object Value -Descending)",
    "foreach($entry in $targets){$pid=[int]$entry.Key;if(Get-Process -Id $pid -ErrorAction SilentlyContinue){try{Stop-Process -Id $pid -Force -ErrorAction Stop}catch{if(Get-Process -Id $pid -ErrorAction SilentlyContinue){throw}};if(-not $terminated.Contains($pid)){$terminated.Add($pid)}}}",
    "Start-Sleep -Milliseconds 25",
    "}",
    "$remaining=New-Object System.Collections.Generic.List[int]",
    "foreach($pid in @($known.Keys)){if(Get-Process -Id ([int]$pid) -ErrorAction SilentlyContinue){$remaining.Add([int]$pid)}}",
    "if($remaining.Count -gt 0){throw ('Windows process-tree cleanup left descendants alive: '+($remaining -join ','))}",
    "$value=[ordered]@{rootProcessId=$rootProcessId;terminatedProcessIds=@($terminated)}",
    "$value|ConvertTo-Json -Compress",
  ].join(";");
  const result = childProcess.spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
    { encoding: "utf8", windowsHide: true, timeout: 15_000 },
  );
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    0,
    result.stderr || "Windows process-tree cleanup failed",
  );
  const parsed = JSON.parse(String(result.stdout || "").trim());
  assert.equal(
    Number(parsed.rootProcessId),
    rootProcessId,
    "Windows process-tree cleanup returned another root processId",
  );
  assert.ok(
    Array.isArray(parsed.terminatedProcessIds),
    "Windows process-tree cleanup result is missing terminated processIds",
  );
  return parsed;
}

module.exports = {
  LEGACY_WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
  LEGACY_WINDOWS_RESOURCE_EVIDENCE_SOURCES,
  WINDOWS_RESOURCE_EVIDENCE_SCHEMA,
  WINDOWS_RESOURCE_EVIDENCE_SOURCES,
  captureWindowsProcessScheduling,
  defaultWindowsBenchmarkAffinityMask,
  resolveWindowsSchedulingPolicy,
  runWindowsScheduledProcessSync,
  validateWindowsResourceEvidence,
  windowsNativeProcessEvidencePowerShellSource,
  windowsResourceEvidencePowerShellSource,
};
