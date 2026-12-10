#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { parseSelectionArgument, resolveValidationInputs } = require("./validation-inputs.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const {
  copyProject,
  git,
  root,
  runtimeArtifactPath,
  runtimeProvenancePath,
  sha256,
  shouldExcludeProjectCopyPath,
  sourceProjectDir,
  sourceSampleGameDir,
  stageV8Runtime,
  writeJson,
} = require("./run.cjs");

const processCountDefault = 3;
const cycleCount = 12;
const dispatchPerCycle = 250;
const nodeChurnPerCycle = 1;
const sampleIntervalMs = 250;
const timeoutMs = 600000;
const minimumOsSampleCount = 20;
const minimumObservationMs = (minimumOsSampleCount + 2) * sampleIntervalMs;
const maximumWorkingSetMedianDeltaBytes = 32 * 1024 * 1024;
const maximumPrivateBytesMedianDeltaBytes = 32 * 1024 * 1024;
const samplerPath = path.join(
  __dirname,
  "run-process-with-memory-sampling.ps1",
);
const fixtureRelativePath = path.join(
  "godot-js-bridge-demo",
  "tests",
  "headless_windows_v8_long_session_validation.gd",
);
const fixturePath = path.join(root, fixtureRelativePath);

function parseArgs(argv) {
  const options = {
    processCount: processCountDefault,
    runtimeArtifactPath,
    outputRoot: null,
    bindingProfile: "compact",
    commonHost: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (parseSelectionArgument(argument, options)) continue;
    if (argument === "--process-count") {
      options.processCount = Number(argv[++index]);
      continue;
    }
    if (argument === "--runtime-artifact") {
      options.runtimeArtifactPath = path.resolve(root, String(argv[++index] || ""));
      continue;
    }
    if (argument === "--output-root") {
      options.outputRoot = path.resolve(root, String(argv[++index] || ""));
      continue;
    }
    throw new Error(`unknown_argument:${argument}`);
  }
  assert.ok(
    Number.isSafeInteger(options.processCount) &&
      options.processCount >= 1 &&
      options.processCount <= 8,
    "--process-count 必须是 1 至 8 的整数。",
  );
  assert.ok(options.runtimeArtifactPath.length > 0, "--runtime-artifact 不能为空。 ");
  if (!argv.includes("--runtime-artifact") && options.bindingProfile === "speed") {
    const { windowsV8RuntimeArtifactDefinition } = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
    options.runtimeArtifactPath = windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed" }).artifactPath;
  }
  return options;
}

function powershellPath() {
  const systemRoot = process.env.SystemRoot || "C:\\Windows";
  const candidate = path.join(
    systemRoot,
    "System32",
    "WindowsPowerShell",
    "v1.0",
    "powershell.exe",
  );
  return fs.existsSync(candidate) ? candidate : "powershell.exe";
}

function parseJsonLines(filePath) {
  assert.ok(fs.existsSync(filePath), `缺少 JSONL：${filePath}`);
  return fs.readFileSync(filePath, "utf8")
    .split(/\r?\n/u)
    .map(line => line.trim())
    .filter(Boolean)
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (error) {
        throw new Error(`JSONL 第 ${index + 1} 行无效：${filePath}：${error.message}`);
      }
    });
}

function parseMarker(output, marker) {
  const line = output
    .split(/\r?\n/u)
    .find(candidate => candidate.startsWith(marker));
  assert.ok(line, `输出缺少 ${marker}`);
  return JSON.parse(line.slice(marker.length));
}

function median(values) {
  assert.ok(values.length > 0, "中位数输入不能为空。" );
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function nearestMemorySample(samples, timestampUnixMs) {
  assert.ok(samples.length > 0, "OS memory sample 不能为空。" );
  let nearest = samples[0];
  let nearestDistance = Math.abs(Number(nearest.timestampUnixMs) - timestampUnixMs);
  for (let index = 1; index < samples.length; index += 1) {
    const distance = Math.abs(Number(samples[index].timestampUnixMs) - timestampUnixMs);
    if (distance < nearestDistance) {
      nearest = samples[index];
      nearestDistance = distance;
    }
  }
  return { sample: nearest, distanceMs: nearestDistance };
}

function analyzeWorker({ workerIndex, memoryReport, progress, runtimeReport }) {
  assert.equal(memoryReport.schema, "godottsx-windows-process-memory-samples-v1");
  assert.equal(memoryReport.timedOut, false);
  assert.equal(memoryReport.exitCode, 0);
  assert.ok(
    Number(memoryReport.durationMs) >= minimumObservationMs,
    `进程 ${workerIndex} 未达到最短观测时长。`,
  );
  assert.ok(
    Array.isArray(memoryReport.samples) &&
      memoryReport.samples.length >= minimumOsSampleCount,
    `进程 ${workerIndex} OS sample 不足。`,
  );
  for (const sample of memoryReport.samples) {
    assert.ok(Number(sample.workingSetBytes) > 0);
    assert.ok(Number(sample.privateBytes) > 0);
    assert.ok(Number(sample.timestampUnixMs) > 0);
  }

  const cycles = progress.filter(item => item.phase === "cycle");
  assert.equal(cycles.length, cycleCount, `进程 ${workerIndex} cycle 数量不符。`);
  assert.deepEqual(
    cycles.map(item => Number(item.cycle)),
    Array.from({ length: cycleCount }, (_, index) => index + 1),
  );
  const cycleSeries = cycles.map(item => {
    const nearest = nearestMemorySample(
      memoryReport.samples,
      Number(item.timestampUnixMs),
    );
    return {
      cycle: Number(item.cycle),
      progressTimestampUnixMs: Number(item.timestampUnixMs),
      osSampleDistanceMs: nearest.distanceMs,
      workingSetBytes: Number(nearest.sample.workingSetBytes),
      privateBytes: Number(nearest.sample.privateBytes),
      pagedMemoryBytes: Number(nearest.sample.pagedMemoryBytes),
      virtualMemoryBytes: Number(nearest.sample.virtualMemoryBytes),
      handleCount: Number(nearest.sample.handleCount),
      threadCount: Number(nearest.sample.threadCount),
      scriptRecordCount: Number(item.scriptRecordCount),
      instanceCount: Number(item.instanceCount),
      payloadStoreTotal: Number(item.payloadStoreTotal),
      dispatchCount: Number(item.dispatchCount),
      failedDispatchCount: Number(item.failedDispatchCount),
      reloadCount: Number(item.reloadCount),
      memoryUsedSize: Number(item.memoryUsedSize),
      mallocSize: Number(item.mallocSize),
      arenaActiveRecordCount: Number(item.arenaActiveRecordCount),
      arenaEngineObjectHostLiveBindingCount: Number(
        item.arenaEngineObjectHostLiveBindingCount,
      ),
      arenaPendingGcReleaseCount: Number(item.arenaPendingGcReleaseCount),
      arenaPendingNativeDestroyCount: Number(item.arenaPendingNativeDestroyCount),
      arenaSignalCacheCount: Number(item.arenaSignalCacheCount),
    };
  });
  assert.equal(
    cycleSeries.every(item => item.osSampleDistanceMs <= sampleIntervalMs * 3),
    true,
    `进程 ${workerIndex} cycle 与 OS sample 时间无法对齐。`,
  );
  const baselineScriptRecordCount = Number(runtimeReport.baselineScriptRecordCount);
  const baselinePayloadStoreTotal = Number(runtimeReport.baselinePayloadStoreTotal);
  for (const item of cycleSeries) {
    assert.equal(item.scriptRecordCount, baselineScriptRecordCount);
    assert.equal(item.instanceCount, baselineScriptRecordCount);
    assert.equal(item.payloadStoreTotal, baselinePayloadStoreTotal);
    assert.equal(item.failedDispatchCount, 0);
    assert.equal(item.reloadCount, item.cycle);
    assert.equal(
      item.arenaEngineObjectHostLiveBindingCount,
      baselineScriptRecordCount,
      `进程 ${workerIndex} Engine Object Host live binding 数量漂移。`,
    );
    assert.equal(item.arenaPendingGcReleaseCount, 0);
    assert.equal(item.arenaPendingNativeDestroyCount, 0);
  }

  const adjudicated = cycleSeries.slice(2);
  assert.ok(adjudicated.length >= 6);
  const earlyWindow = adjudicated.slice(0, 3);
  const lateWindow = adjudicated.slice(-3);
  const workingSetEarlyMedian = median(earlyWindow.map(item => item.workingSetBytes));
  const workingSetLateMedian = median(lateWindow.map(item => item.workingSetBytes));
  const privateBytesEarlyMedian = median(earlyWindow.map(item => item.privateBytes));
  const privateBytesLateMedian = median(lateWindow.map(item => item.privateBytes));
  const workingSetMedianDeltaBytes = workingSetLateMedian - workingSetEarlyMedian;
  const privateBytesMedianDeltaBytes = privateBytesLateMedian - privateBytesEarlyMedian;
  assert.ok(
    workingSetMedianDeltaBytes <= maximumWorkingSetMedianDeltaBytes,
    `进程 ${workerIndex} Working Set 增长超门槛：${workingSetMedianDeltaBytes}`,
  );
  assert.ok(
    privateBytesMedianDeltaBytes <= maximumPrivateBytesMedianDeltaBytes,
    `进程 ${workerIndex} Private Bytes 增长超门槛：${privateBytesMedianDeltaBytes}`,
  );

  const disposed = progress.findLast(item => item.phase === "disposed");
  assert.ok(disposed, `进程 ${workerIndex} 缺少 disposed marker。`);
  assert.equal(Number(disposed.scriptRecordCount), 0);
  assert.equal(Number(disposed.payloadStoreTotal), 0);
  assert.equal(disposed.teardownOk, true);
  assert.equal(runtimeReport.ok, true);
  assert.equal(Number(runtimeReport.cycleCount), cycleCount);
  assert.equal(Number(runtimeReport.reloadCount), cycleCount);
  assert.equal(Number(runtimeReport.failedDispatchCount), 0);
  assert.equal(Number(runtimeReport.finalScriptRecordCount), 0);
  assert.equal(Number(runtimeReport.finalPayloadStoreTotal), 0);
  assert.ok(Number(runtimeReport.observationElapsedMs) >= minimumObservationMs);
  assert.equal(runtimeReport.teardownClosed, true);
  assert.equal(runtimeReport.engine, "v8");
  assert.equal(runtimeReport.dispatcherBackend, "native-typed-binding");

  return {
    workerIndex,
    processId: Number(memoryReport.processId),
    durationMs: Number(memoryReport.durationMs),
    osSampleCount: memoryReport.samples.length,
    workingSetPeakBytes: Math.max(...memoryReport.samples.map(item => Number(item.workingSetBytes))),
    privateBytesPeakBytes: Math.max(...memoryReport.samples.map(item => Number(item.privateBytes))),
    workingSetEarlyMedian,
    workingSetLateMedian,
    workingSetMedianDeltaBytes,
    privateBytesEarlyMedian,
    privateBytesLateMedian,
    privateBytesMedianDeltaBytes,
    cycleSeries,
    runtimeReport,
  };
}

function runWorker({ workerIndex, runRoot, envBase, runtimeInput, hostPath }) {
  const workerRoot = path.join(runRoot, `process-${workerIndex}`);
  const projectDir = path.join(workerRoot, "project", "godot-js-bridge-demo");
  copyProject(sourceProjectDir, projectDir);
  copyProject(
    sourceSampleGameDir,
    path.join(workerRoot, "project", "sample-game"),
  );
  const stagedArtifacts = stageV8Runtime(projectDir, runtimeInput);
  const progressPath = path.join(workerRoot, "cycle-progress.jsonl");
  const stdoutPath = path.join(workerRoot, "godot.stdout.log");
  const stderrPath = path.join(workerRoot, "godot.stderr.log");
  const memoryPath = path.join(workerRoot, "os-memory-samples.json");
  const godotArgs = [
    "--headless",
    "--path",
    projectDir,
    "--script",
    "res://tests/headless_windows_v8_long_session_validation.gd",
  ];
  const env = {
    ...envBase,
    GODOTTSX_LONG_SESSION_CYCLES: String(cycleCount),
    GODOTTSX_LONG_SESSION_DISPATCH_PER_CYCLE: String(dispatchPerCycle),
    GODOTTSX_LONG_SESSION_NODE_CHURN_PER_CYCLE: String(nodeChurnPerCycle),
    GODOTTSX_LONG_SESSION_PROGRESS_PATH: progressPath,
    GODOTTSX_LONG_SESSION_MINIMUM_OBSERVATION_MS: String(minimumObservationMs),
  };
  delete env.GODOTTSX_NATIVE_TRACE;
  const wrapperArgs = [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    samplerPath,
    "-Executable",
    hostPath,
    "-WorkingDirectory",
    root,
    "-ArgumentsBase64",
    Buffer.from(JSON.stringify(godotArgs), "utf8").toString("base64"),
    "-StdoutPath",
    stdoutPath,
    "-StderrPath",
    stderrPath,
    "-SamplesPath",
    memoryPath,
    "-SampleIntervalMs",
    String(sampleIntervalMs),
    "-TimeoutMs",
    String(timeoutMs),
  ];
  const wrapperResult = spawnSync(powershellPath(), wrapperArgs, {
    cwd: root,
    encoding: "utf8",
    env,
    timeout: timeoutMs + 60000,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (wrapperResult.error) throw wrapperResult.error;
  const stdout = fs.existsSync(stdoutPath) ? fs.readFileSync(stdoutPath, "utf8") : "";
  const stderr = fs.existsSync(stderrPath) ? fs.readFileSync(stderrPath, "utf8") : "";
  const output = `${stdout}${stderr}`;
  if (stdout) process.stdout.write(stdout);
  if (stderr) process.stderr.write(stderr);
  assert.equal(
    wrapperResult.status,
    0,
    `${wrapperResult.stderr || wrapperResult.stdout || ""}\n${output}`,
  );
  assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/u);
  const runtimeReport = parseMarker(output, "windows_v8_long_session_report:");
  const memoryReport = JSON.parse(fs.readFileSync(memoryPath, "utf8"));
  const progress = parseJsonLines(progressPath);
  const analysis = analyzeWorker({
    workerIndex,
    memoryReport,
    progress,
    runtimeReport,
  });
  return {
    ...analysis,
    stagedArtifacts,
    paths: {
      project: path.relative(root, projectDir),
      stdout: path.relative(root, stdoutPath),
      stderr: path.relative(root, stderrPath),
      memorySamples: path.relative(root, memoryPath),
      progress: path.relative(root, progressPath),
    },
    hashes: {
      stdout: sha256(stdoutPath),
      stderr: sha256(stderrPath),
      memorySamples: sha256(memoryPath),
      progress: sha256(progressPath),
    },
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  assert.equal(process.platform, "win32", "长会话 OS memory runner 只支持 Windows。" );
  const selection = resolveValidationInputs(root, options);
  const editorPath = selection.hostPath;
  const editorProvenancePath = selection.hostProvenancePath;
  for (const required of [
    editorPath,
    editorProvenancePath,
    options.runtimeArtifactPath,
    `${options.runtimeArtifactPath}.provenance.json`,
    samplerPath,
    fixturePath,
  ]) {
    assert.ok(fs.existsSync(required), `缺少长会话输入：${required}`);
  }
  const runtimeProvenance = selection.releaseProvenance;
  const editorProvenance = JSON.parse(fs.readFileSync(editorProvenancePath, "utf8"));
  assert.equal(sha256(editorPath), editorProvenance.artifactSha256);

  const runId = `${Date.now()}-${process.pid}`;
  const outputRoot = options.outputRoot || path.join(
    root,
    ".generated-checks",
    "windows-v8-runtime-long-session",
  );
  const runRoot = path.join(outputRoot, runId);
  fs.mkdirSync(runRoot, { recursive: true });
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const workers = [];
  let failure = null;
  const envBase = {
    ...process.env,
    GODOTTSX_ENGINE_TYPED_HOST_MODE: options.typedHostMode || "public-gdextension",
    GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
  };
  try {
    for (let workerIndex = 1; workerIndex <= options.processCount; workerIndex += 1) {
      workers.push(runWorker({
        workerIndex,
        runRoot,
        envBase,
        runtimeInput: { artifactPath: options.runtimeArtifactPath, typedHostMode: options.typedHostMode },
        hostPath: selection.hostPath,
      }));
    }
  } catch (error) {
    failure = {
      name: error.name,
      message: error.message,
      stack: error.stack,
      failedWorkerIndex: workers.length + 1,
    };
  }

  const worktreeStatus = git(["status", "--porcelain=v1", "-z"]);
  const report = {
    schema: "godottsx-windows-v8-long-session-memory-v1",
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    sourceCommit: git(["rev-parse", "HEAD"]).trim(),
    worktreeDirty: worktreeStatus.length > 0,
    worktreeStatusSha256: crypto.createHash("sha256").update(worktreeStatus).digest("hex"),
    protocol: {
      processCount: options.processCount,
      cycleCount,
      dispatchPerCycle,
      nodeChurnPerCycle,
      sampleIntervalMs,
      timeoutMs,
      minimumOsSampleCount,
      minimumObservationMs,
      warmupCycleCount: 2,
      earlyWindowCycleCount: 3,
      lateWindowCycleCount: 3,
      maximumWorkingSetMedianDeltaBytes,
      maximumPrivateBytesMedianDeltaBytes,
      processExecution: "sequential-independent-projects",
      performanceComparisonAllowed: false,
    },
    runtime: {
      path: path.relative(root, options.runtimeArtifactPath),
      sha256: runtimeProvenance.artifactSha256,
      inputFingerprint: runtimeProvenance.inputFingerprint,
      sourceFingerprint: runtimeProvenance.sourceFingerprint,
      lifetimeBackend: runtimeProvenance.build.lifetimeBackend,
      testProbes: false,
      bindingProfile: selection.bindingProfile,
    },
    editor: {
      path: path.relative(root, editorPath),
      sha256: editorProvenance.artifactSha256,
      ...(selection.commonHost ? {inputFingerprint: editorProvenance.inputFingerprint} : {archiveSha512: editorProvenance.archiveSha512}),
      commonHost: selection.commonHost,
    },
    implementation: {
      runner: {
        path: path.relative(root, __filename),
        sha256: sha256(__filename),
      },
      sampler: {
        path: path.relative(root, samplerPath),
        sha256: sha256(samplerPath),
      },
      fixture: {
        path: fixtureRelativePath,
        sha256: sha256(fixturePath),
      },
    },
    workers,
    aggregate: workers.length > 0
      ? {
          maximumWorkingSetPeakBytes: Math.max(...workers.map(item => item.workingSetPeakBytes)),
          maximumPrivateBytesPeakBytes: Math.max(...workers.map(item => item.privateBytesPeakBytes)),
          maximumWorkingSetMedianDeltaBytes: Math.max(...workers.map(item => item.workingSetMedianDeltaBytes)),
          maximumPrivateBytesMedianDeltaBytes: Math.max(...workers.map(item => item.privateBytesMedianDeltaBytes)),
          medianWorkingSetMedianDeltaBytes: median(workers.map(item => item.workingSetMedianDeltaBytes)),
          medianPrivateBytesMedianDeltaBytes: median(workers.map(item => item.privateBytesMedianDeltaBytes)),
        }
      : {},
    failure,
    passed: failure === null && workers.length === options.processCount,
    finalCommercialClaimAllowed: false,
  };
  const reportPath = path.join(runRoot, "report.json");
  writeJson(reportPath, report);
  if (options.outputRoot === null) {
    writeJson(
      path.join(root, ".generated-checks", "windows-v8-runtime-long-session", "latest.json"),
      report,
    );
  }
  if (failure !== null) {
    throw new Error(`Windows V8 长会话验证失败：${failure.message}；证据：${path.relative(root, reportPath)}`);
  }
  assert.equal(workers.length, options.processCount);
  console.log(
    `Windows V8 长会话内存验证通过：processes=${workers.length} ` +
      `maxWorkingSetDelta=${report.aggregate.maximumWorkingSetMedianDeltaBytes} ` +
      `maxPrivateDelta=${report.aggregate.maximumPrivateBytesMedianDeltaBytes} ` +
      `report=${path.relative(root, reportPath)}`,
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  analyzeWorker,
  median,
  nearestMemorySample,
  parseArgs,
  shouldExcludeProjectCopyPath,
};
