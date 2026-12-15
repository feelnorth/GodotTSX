"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { INTERLEAVE_PROTOCOL_VERSION, runInterleavedGroup } = require("./interleaved-coordinator.cjs");
const { runGodotJsBenchmark } = require("./godotjs-runner.cjs");
const { runGodotTSXBenchmark } = require("./godottsx-runner.cjs");
const { ALLOWED_SAMPLE_SCENARIOS } = require("./scenario-contract.cjs");
const { bootstrapGeometricMeanUpperBound, geometricMean } = require("./statistics.cjs");
const { resolveWindowsSchedulingPolicy } = require("./windows-process-scheduling.cjs");
const { buildStartupEnvironment, prepareStartupEnvironment } = require("./startup-environment.cjs");
const { observeDirectProcess } = require("./process-observation.cjs");

const root = path.resolve(__dirname, "..", "..");

function sha256FileStream(filePath) {
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.allocUnsafe(1024 * 1024);
  const h = crypto.createHash("sha256");
  try {
    for (;;) {
      const readBytes = fs.readSync(fd, buf, 0, buf.length, null);
      if (readBytes === 0) break;
      h.update(buf.subarray(0, readBytes));
    }
    return h.digest("hex");
  } finally {
    fs.closeSync(fd);
  }
}

function assertNonGodotBaseName(executablePath, label = "host executable") {
  const baseName = path.basename(executablePath);
  assert.equal(
    baseName.toLowerCase().startsWith("godot"),
    false,
    `${label} filename must not start with godot: ${baseName}`,
  );
}

function stageNonGodotHostExecutable(
  sourcePath,
  expectedSha256,
  stageDir,
  renamedBaseName = "e1_common_host_v8136shared.exe",
) {
  const resolvedSource = path.resolve(sourcePath);
  assert.ok(fs.existsSync(resolvedSource), `Host executable missing: ${resolvedSource}`);
  assert.match(expectedSha256, /^[0-9a-f]{64}$/u, "expectedSha256 must be lowercase hex SHA-256");
  const sourceSha = sha256FileStream(resolvedSource);
  assert.equal(sourceSha, expectedSha256, `Source host SHA-256 mismatch: ${resolvedSource}`);

  if (!path.basename(resolvedSource).toLowerCase().startsWith("godot")) {
    return {
      sourcePath: resolvedSource,
      executablePath: resolvedSource,
      expectedSha256,
      renamedCopy: false,
    };
  }

  assertNonGodotBaseName(renamedBaseName, "staged host executable");
  fs.mkdirSync(stageDir, { recursive: true });
  const targetPath = path.resolve(stageDir, renamedBaseName);
  if (!fs.existsSync(targetPath) || sha256FileStream(targetPath) !== expectedSha256) {
    const tmpPath = `${targetPath}.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
    try {
      fs.copyFileSync(resolvedSource, tmpPath);
      fs.renameSync(tmpPath, targetPath);
    } finally {
      if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
    }
  }
  const stagedSha = sha256FileStream(targetPath);
  assert.equal(stagedSha, expectedSha256, `Staged non-godot host SHA-256 mismatch: ${targetPath}`);
  return {
    sourcePath: resolvedSource,
    executablePath: targetPath,
    expectedSha256,
    renamedCopy: true,
  };
}

function verifyHostExecutableUnchanged(hostRecord, label = "host executable") {
  assert.ok(hostRecord && typeof hostRecord.executablePath === "string", `${label} record missing`);
  assertNonGodotBaseName(hostRecord.executablePath, label);
  const currentSha = sha256FileStream(hostRecord.executablePath);
  assert.equal(currentSha, hostRecord.expectedSha256, `${label} SHA-256 changed: ${hostRecord.executablePath}`);
  if (hostRecord.sourcePath && path.resolve(hostRecord.sourcePath) !== path.resolve(hostRecord.executablePath)) {
    assert.equal(
      sha256FileStream(hostRecord.sourcePath),
      hostRecord.expectedSha256,
      `${label} source SHA-256 changed: ${hostRecord.sourcePath}`,
    );
  }
  return currentSha;
}

function shippingUntimedAdmissionHoldMs({ stepIndex }) {
  if (stepIndex === 0 || stepIndex === 250 || stepIndex === 500 || stepIndex === 750 || stepIndex === 999) {
    return 3500;
  }
  if (stepIndex % 50 === 25) {
    return 600;
  }
  if (stepIndex % 10 === 5) {
    return 200;
  }
  return 5;
}

function runShippingInterleavedArm(armSpec, interleavePort, interleaveSlot) {
  const exe = path.join(armSpec.gameDir, "ShippingCase.exe");
  assertNonGodotBaseName(exe, "shipping package executable");
  const file = path.resolve(armSpec.resultSamplePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const policy = resolveWindowsSchedulingPolicy();
  const env = buildStartupEnvironment("godottsx", file, process.env, {
    GODOTTSX_SHIPPING_COMPARISON_MODE: armSpec.mode,
    GODOTTSX_SHIPPING_COMPARISON_RESULT: file,
    GODOTTSX_BENCHMARK_AFFINITY_MASK: policy.processorAffinityMask,
    GODOTTSX_BENCHMARK_PRIORITY_CLASS: policy.priorityClass,
    GODOTTSX_INTERLEAVE_PORT: String(interleavePort),
    GODOTTSX_INTERLEAVE_SLOT: String(interleaveSlot),
  });
  prepareStartupEnvironment(env, "godottsx");
  const options = {
    cwd: armSpec.gameDir,
    windowsHide: true,
    encoding: "utf8",
    timeout: Number(armSpec.timeoutMs || 600000),
    env,
  };
  const launch = {};
  const run =
    armSpec.observeLaunch !== false
      ? observeDirectProcess(launch, path.dirname(file), exe, ["--headless"], options)
      : childProcess.spawnSync(exe, ["--headless"], options);
  fs.writeFileSync(`${file}.log`, (run.stdout || "") + (run.stderr || ""), { flag: "wx" });
  assert.ifError(run.error);
  assert.equal(run.status, 0, `${file}.log`);
  assert.ok(fs.existsSync(file), `${file}.log`);
  const sample = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(sample.mode, armSpec.mode);
  assert.equal(sample.processId, run.pid);
  for (const observation of [sample.processScheduling.pre, sample.processScheduling.post]) {
    assert.equal(observation.processId, run.pid);
    assert.equal(observation.processorAffinityMask, policy.processorAffinityMask);
    assert.equal(observation.priorityClass, policy.priorityClass);
  }
  assert.doesNotMatch((run.stdout || "") + (run.stderr || ""), /SCRIPT ERROR:|^ERROR:/m);
  assert.deepEqual(
    sample.scenarios.map((s) => s.name),
    ALLOWED_SAMPLE_SCENARIOS,
  );
  for (const s of sample.scenarios) {
    assert.ok(Number.isSafeInteger(s.observableResult) && Number.isSafeInteger(s.iterations) && s.iterations > 0, s.name);
    if (armSpec.mode === "admission") {
      assert.equal(Object.hasOwn(s, "samplesNs"), false, `${s.name} admission must not record timed samplesNs`);
    } else {
      for (const key of ["warmupResults", "measuredResults", "samplesNs"]) {
        assert.equal(s[key].length, 20, `${s.name} ${key}`);
      }
      assert.ok(s.samplesNs.every((ns) => Number.isFinite(ns) && ns > 0), s.name);
      assert.ok(s.measuredResults.every((x) => x === s.observableResult), s.name);
    }
  }
  return {
    kind: "shipping-godottsx",
    id: armSpec.id,
    resultSamplePath: file,
    processId: sample.processId,
    exitCode: run.status,
    launch: armSpec.observeLaunch !== false ? launch : null,
  };
}

function executeArmWorkerCli(armSpecPath) {
  const armSpec = JSON.parse(fs.readFileSync(armSpecPath, "utf8"));
  const interleavePort = String(process.env.GODOTTSX_INTERLEAVE_PORT || "");
  const interleaveSlot = String(process.env.GODOTTSX_INTERLEAVE_SLOT || "");
  assert.ok(Number(interleavePort) > 0, "GODOTTSX_INTERLEAVE_PORT missing in arm worker");
  assert.ok(interleaveSlot.length > 0 && Number.isInteger(Number(interleaveSlot)), "GODOTTSX_INTERLEAVE_SLOT missing");

  let summary;
  if (armSpec.kind === "godotjs") {
    const result = runGodotJsBenchmark({
      ...armSpec.runnerOptions,
      timeoutMs: Number(armSpec.runnerOptions?.timeoutMs || 600000),
      env: {
        ...(armSpec.runnerOptions?.env || {}),
        GODOTTSX_INTERLEAVE_PORT: interleavePort,
        GODOTTSX_INTERLEAVE_SLOT: interleaveSlot,
      },
    });
    summary = {
      kind: "godotjs",
      id: armSpec.id,
      outputPath: result.outputPath,
      rawSamplePath: result.rawSamplePath,
      logPath: result.logPath,
      provenancePath: result.provenancePath,
      processId: result.sample.processId,
      jsEngineVersion: result.sample.jsEngineVersion,
    };
  } else if (armSpec.kind === "godottsx") {
    const result = runGodotTSXBenchmark({
      ...armSpec.runnerOptions,
      timeoutMs: Number(armSpec.runnerOptions?.timeoutMs || 600000),
      env: {
        ...(armSpec.runnerOptions?.env || {}),
        GODOTTSX_INTERLEAVE_PORT: interleavePort,
        GODOTTSX_INTERLEAVE_SLOT: interleaveSlot,
      },
    });
    summary = {
      kind: "godottsx",
      id: armSpec.id,
      outputPath: result.outputPath,
      rawSamplePath: result.rawSamplePath,
      logPath: result.logPath,
      provenancePath: result.provenancePath,
      processId: result.sample.processId,
      jsEngineVersion: result.sample.jsEngineVersion,
    };
  } else if (armSpec.kind === "shipping-godottsx") {
    summary = runShippingInterleavedArm(armSpec, interleavePort, interleaveSlot);
  } else {
    throw new Error(`Unsupported interleaved arm kind: ${armSpec.kind}`);
  }

  fs.writeFileSync(armSpec.resultFile, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
}

async function executeRunGroupCli(groupSpecPath) {
  const groupSpec = JSON.parse(fs.readFileSync(groupSpecPath, "utf8"));
  const coordDir = path.resolve(groupSpec.coordinationDir);
  fs.mkdirSync(coordDir, { recursive: true });

  const hostChecks = Array.isArray(groupSpec.hostChecks) ? groupSpec.hostChecks : [];
  const preHostDigests = hostChecks.map((h) => ({
    label: h.label || "host",
    executablePath: h.executablePath,
    sha256: verifyHostExecutableUnchanged(h, `${h.label || "host"} pre-group`),
  }));

  const armSpecs = groupSpec.arms.map((arm, idx) => {
    const armSpecFile = path.join(coordDir, `arm-${idx}-${arm.id}-spec.json`);
    const armResultFile = path.join(coordDir, `arm-${idx}-${arm.id}-result.json`);
    const fullSpec = { ...arm, resultFile: armResultFile };
    fs.writeFileSync(armSpecFile, `${JSON.stringify(fullSpec, null, 2)}\n`, "utf8");
    return { armSpecFile, armResultFile, id: arm.id, kind: arm.kind };
  });

  const holdBeforeStepMs =
    groupSpec.holdProfile === "shipping-untimed-admission"
      ? shippingUntimedAdmissionHoldMs
      : Number(groupSpec.holdBeforeStepMs || 0);

  const workers = armSpecs.map((item) => ({
    id: item.id,
    command: process.execPath,
    args: [__filename, "--arm-worker", item.armSpecFile],
    cwd: root,
    env: process.env,
  }));

  let coordination;
  try {
    coordination = await runInterleavedGroup({
      groupIndex: Number(groupSpec.groupIndex || 0),
      ...(Array.isArray(groupSpec.baseOrder) ? { baseOrder: groupSpec.baseOrder } : {}),
      workers,
      warmupRounds: groupSpec.warmupRounds ?? 20,
      measuredRounds: groupSpec.measuredRounds ?? 20,
      itemsPerRound: groupSpec.itemsPerRound ?? ALLOWED_SAMPLE_SCENARIOS.length,
      holdBeforeStepMs,
      timeoutMs: Number(groupSpec.timeoutMs || 1800000),
    });
  } catch (error) {
    const errorPayload = {
      message: error && error.message ? error.message : String(error),
      code: error?.code || null,
      reason: error?.reason || null,
      groupIndex: error?.groupIndex ?? groupSpec.groupIndex ?? 0,
      details: error?.details || null,
      workerLogs: error?.workerLogs || null,
      stack: error?.stack || null,
    };
    fs.writeFileSync(groupSpec.errorFile, `${JSON.stringify(errorPayload, null, 2)}\n`, "utf8");
    throw error;
  }

  const postHostDigests = hostChecks.map((h) => ({
    label: h.label || "host",
    executablePath: h.executablePath,
    sha256: verifyHostExecutableUnchanged(h, `${h.label || "host"} post-group`),
  }));

  const armResults = {};
  for (const item of armSpecs) {
    assert.ok(fs.existsSync(item.armResultFile), `Interleaved arm result missing for ${item.id}`);
    armResults[item.id] = JSON.parse(fs.readFileSync(item.armResultFile, "utf8"));
  }

  const payload = {
    protocol: coordination.protocol,
    groupIndex: coordination.groupIndex,
    startedAt: coordination.startedAt,
    finishedAt: coordination.finishedAt,
    elapsedMs: coordination.elapsedMs,
    cpuBusyPercent: coordination.cpuBusyPercent,
    baseOrder: coordination.baseOrder,
    warmupRounds: coordination.warmupRounds,
    measuredRounds: coordination.measuredRounds,
    itemsPerRound: coordination.itemsPerRound,
    totalStepGrants: coordination.totalStepGrants,
    maxConcurrentActiveSlots: coordination.maxConcurrentActiveSlots,
    holdCount: coordination.holdCount,
    totalObservedHoldMs: coordination.totalObservedHoldMs,
    maxObservedHoldMs: coordination.maxObservedHoldMs,
    hostVerification: { pre: preHostDigests, post: postHostDigests },
    arms: armResults,
  };
  fs.writeFileSync(groupSpec.resultFile, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function runInterleavedE1GroupSync(groupSpec) {
  const coordDir = path.resolve(groupSpec.coordinationDir);
  fs.mkdirSync(coordDir, { recursive: true });
  const specFile = path.join(coordDir, "group-spec.json");
  const resultFile = path.join(coordDir, "group-result.json");
  const errorFile = path.join(coordDir, "group-error.json");
  fs.writeFileSync(
    specFile,
    `${JSON.stringify({ ...groupSpec, coordinationDir: coordDir, resultFile, errorFile }, null, 2)}\n`,
    "utf8",
  );
  const timeoutMs = Number(groupSpec.timeoutMs || 1800000) + 60000;
  const spawned = childProcess.spawnSync(process.execPath, [__filename, "--run-group", specFile], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (spawned.error) throw spawned.error;
  if (spawned.status !== 0) {
    let parsedErr = null;
    if (fs.existsSync(errorFile)) {
      try {
        parsedErr = JSON.parse(fs.readFileSync(errorFile, "utf8"));
      } catch (_e) {
        parsedErr = null;
      }
    }
    const detail = parsedErr?.message || String(spawned.stderr || spawned.stdout || `exit ${spawned.status}`).trim();
    const err = new Error(`Interleaved E1 group ${(groupSpec.groupIndex ?? 0) + 1} failed: ${detail}`);
    err.code = parsedErr?.code || "INTERLEAVED_GROUP_FAILED";
    err.interleavedFailure = parsedErr;
    err.childStdout = spawned.stdout || "";
    err.childStderr = spawned.stderr || "";
    throw err;
  }
  assert.ok(fs.existsSync(resultFile), `Interleaved group result file missing: ${resultFile}`);
  return JSON.parse(fs.readFileSync(resultFile, "utf8"));
}

function avgSamples(values) {
  assert.ok(Array.isArray(values) && values.length === 20, "Expected 20 round samplesNs");
  return values.reduce((sum, v) => sum + Number(v), 0) / values.length;
}

function evaluateE1InterleavedControl(groupPairs, options = {}) {
  assert.ok(Array.isArray(groupPairs) && groupPairs.length >= 1, "groupPairs must be non-empty");
  const minOverall = options.minOverall ?? 0.99;
  const maxOverall = options.maxOverall ?? 1.01;
  const flagMin = options.flagMin ?? 0.95;
  const flagMax = options.flagMax ?? 1.05;

  const scenarios = ALLOWED_SAMPLE_SCENARIOS.map((name) => {
    const perGroup = groupPairs.map((pair) => {
      const aScen = pair.aSample.scenarios.find((s) => s.name === name);
      const bScen = pair.bSample.scenarios.find((s) => s.name === name);
      assert.ok(aScen && bScen, `Missing scenario ${name} in control pair group ${pair.processIndex}`);
      assert.equal(aScen.iterations, bScen.iterations, `${name} control iterations mismatch`);
      assert.equal(aScen.observableResult, bScen.observableResult, `${name} control observableResult mismatch`);
      const aAvgNs = Number.isFinite(aScen.avgNs) ? Number(aScen.avgNs) : avgSamples(aScen.samplesNs);
      const bAvgNs = Number.isFinite(bScen.avgNs) ? Number(bScen.avgNs) : avgSamples(bScen.samplesNs);
      const ratioBOverA = bAvgNs / aAvgNs;
      return {
        processIndex: pair.processIndex,
        aProcessId: pair.aSample.processId,
        bProcessId: pair.bSample.processId,
        aAvgNs,
        bAvgNs,
        ratioBOverA,
        aSamplesNs: aScen.samplesNs,
        bSamplesNs: bScen.samplesNs,
      };
    });
    const ratios = perGroup.map((g) => g.ratioBOverA);
    const gm = geometricMean(ratios);
    const bootstrap = ratios.length >= 2 ? bootstrapGeometricMeanUpperBound(ratios) : null;
    const outside095To105 = gm < flagMin || gm > flagMax;
    return {
      name,
      groupCount: perGroup.length,
      groupRatiosBOverA: ratios,
      geometricMeanBOverA: gm,
      bootstrapUpperBoundBOverA: bootstrap ? bootstrap.upperBound : null,
      outside095To105,
      perGroup: perGroup.map((g) => ({
        processIndex: g.processIndex,
        aProcessId: g.aProcessId,
        bProcessId: g.bProcessId,
        aAvgNs: g.aAvgNs,
        bAvgNs: g.bAvgNs,
        ratioBOverA: g.ratioBOverA,
      })),
      ...(outside095To105 ? { flaggedPerProcessSamples: perGroup } : {}),
    };
  });

  const overallGeomeanBOverA = geometricMean(scenarios.map((s) => s.geometricMeanBOverA));
  const valid = overallGeomeanBOverA >= minOverall && overallGeomeanBOverA <= maxOverall;
  const flaggedScenariosOutside095To105 = scenarios
    .filter((s) => s.outside095To105)
    .map((s) => ({
      name: s.name,
      geometricMeanBOverA: s.geometricMeanBOverA,
      groupRatiosBOverA: s.groupRatiosBOverA,
      perProcess: s.flaggedPerProcessSamples,
    }));

  return {
    schema: "godottsx-e1-interleaved-control-validity-v1",
    protocol: INTERLEAVE_PROTOCOL_VERSION,
    generatedAt: new Date().toISOString(),
    baselineDenominator: "godotjs-a",
    duplicateBaselineControl: "godotjs-b",
    groupCount: groupPairs.length,
    acceptableOverallRange: [minOverall, maxOverall],
    singleScenarioFlagRange: [flagMin, flagMax],
    overallGeomeanBOverA,
    valid,
    flaggedScenarioCount: flaggedScenariosOutside095To105.length,
    flaggedScenariosOutside095To105,
    groups: groupPairs.map((g) => ({
      processIndex: g.processIndex,
      cpuBusyPercent: g.cpuBusyPercent ?? null,
      elapsedMs: g.elapsedMs ?? null,
      maxConcurrentActiveSlots: g.maxConcurrentActiveSlots ?? 1,
      aProcessId: g.aSample.processId,
      bProcessId: g.bSample.processId,
      aSamplePath: g.aPath || null,
      bSamplePath: g.bPath || null,
    })),
    scenarios,
  };
}

module.exports = {
  INTERLEAVE_PROTOCOL_VERSION,
  assertNonGodotBaseName,
  evaluateE1InterleavedControl,
  runInterleavedE1GroupSync,
  sha256FileStream,
  shippingUntimedAdmissionHoldMs,
  stageNonGodotHostExecutable,
  verifyHostExecutableUnchanged,
};

if (require.main === module) {
  const [mode, specPath] = process.argv.slice(2);
  if (mode === "--arm-worker") {
    assert.ok(specPath, "Missing armSpecPath");
    try {
      executeArmWorkerCli(path.resolve(specPath));
    } catch (error) {
      console.error(error?.stack || String(error));
      process.exitCode = 1;
    }
  } else if (mode === "--run-group") {
    assert.ok(specPath, "Missing groupSpecPath");
    executeRunGroupCli(path.resolve(specPath)).catch((error) => {
      console.error(error?.stack || String(error));
      process.exitCode = 1;
    });
  } else {
    console.error("Usage: --arm-worker <spec.json> | --run-group <spec.json>");
    process.exitCode = 1;
  }
}
