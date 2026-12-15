"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { runExportWindows, syncBinariesAndEditor } = require("../godottsx-cli/godottsx-cli.cjs");
const { resolveWindowsShippingDllPath } = require("../godottsx-bundle-crypto/godottsx-bundle-crypto.cjs");
const { shippingScenarioEntrySource, benchmarkSchedulingGdscript } = require("../windows-v8-benchmark-core/godottsx-runner.cjs");
const { runGodotJsBenchmark } = require("../windows-v8-benchmark-core/godotjs-runner.cjs");
const { ALLOWED_SAMPLE_SCENARIOS } = require("../windows-v8-benchmark-core/scenario-contract.cjs");
const { createBenchmarkRunPlan } = require("../windows-v8-benchmark-core/run-windows-benchmark.cjs");
const {
  collectWorktreeEvidence,
  compareBenchmarkWorktreeSnapshots,
  validateBenchmarkProvenanceArtifact,
  deriveBenchmarkArtifactPaths,
} = require("../windows-v8-benchmark-core/report-writer.cjs");
const { oneSidedQuantile } = require("../windows-v8-benchmark-core/statistics.cjs");
const { resolveWindowsSchedulingPolicy } = require("../windows-v8-benchmark-core/windows-process-scheduling.cjs");
const { buildStartupEnvironment, prepareStartupEnvironment } = require("../windows-v8-benchmark-core/startup-environment.cjs");
const { normalizeV8VersionTag, validateCanonicalCommercialReport } = require("./report-writer.cjs");
const { captureV8BuildVersions, COMMON_HOST_BUILD_TYPE, inspectCanonicalAdmission } = require("./run-common-host-mechanisms.cjs");
const { artifactPath: host, provenancePath } = require("./build-common-host-shared-v8.cjs");
const { defaultEditor, inspect } = require("../windows-v8-public-gdextension/official-godot-receipts.cjs");
const { observeDirectProcess, observeScheduledJob } = require("../windows-v8-benchmark-core/process-observation.cjs");
const {
  assertNonGodotBaseName,
  evaluateE1InterleavedControl,
  runInterleavedE1GroupSync,
  stageNonGodotHostExecutable,
  verifyHostExecutableUnchanged,
} = require("../windows-v8-benchmark-core/interleaved-e1-group-runner.cjs");
const { windowsV8RuntimeArtifactDefinition, assertNativeRuntimeArtifactProvenance, windowsV8RuntimeBuildInputPaths } =
  require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const root = path.resolve(__dirname, "../..");
const base = path.join(root, ".generated-checks/windows-v8-canonical-commercial/shipping");
const read = file => JSON.parse(fs.readFileSync(file, "utf8"));
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const rel = file => path.relative(root, file).split(path.sep).join("/");
const write = (file, obj) => fs.writeFileSync(file, JSON.stringify(obj, null, 2) + "\n", {flag:"wx"});
const missingCounts = ["wrapperAllocationCount", "nativeCellCreateCount", "releaseQueueDrainCount", "reservedRecordCount",
  "awaitingGcReleaseCount", "recordAllocationCount", "recordReuseCount", "gcEnqueueCount", "drainedRecordCount"];

function createProject(project) {
  fs.mkdirSync(project, {recursive:true});
  fs.writeFileSync(path.join(project,"project.godot"), [
    "config_version=5","[application]",'config/name="Shipping comparison"','run/main_scene="res://main.tscn"',
    "[rendering]",'renderer/rendering_method="gl_compatibility"', "",
  ].join("\n"));
  fs.writeFileSync(path.join(project,"main.tscn"), [
    "[gd_scene load_steps=3 format=3]",'[ext_resource type="Script" path="res://driver.gd" id="1"]',
    '[ext_resource type="Script" path="res://ShippingCase.ts" id="2"]','[node name="Main" type="Node"]','script = ExtResource("1")',
    '[node name="BenchmarkScriptedNode" type="Node3D" parent="."]','script = ExtResource("2")',"",
  ].join("\n"));
  fs.writeFileSync(path.join(project,"driver.gd"), [
    "extends Node","func _ready() -> void:",'\tcall_deferred("_execute")',"func _execute() -> void:",
    '\tvar mode := OS.get_environment("GODOTTSX_SHIPPING_COMPARISON_MODE")','\tif mode not in ["admission", "formal"]:',
    '\t\tget_tree().quit(2)','\t\treturn','\tvar pre := _capture_windows_process_scheduling(true)',
    '\tif pre.is_empty():','\t\tget_tree().quit(5)','\t\treturn',
    '\tvar value = $BenchmarkScriptedNode.call("runCases", mode == "admission")',
    '\tvar result = JSON.parse_string(str(value))','\tif not result is Dictionary or not result.has("scenarios"):',
    '\t\tpush_error("Missing shipping business result")','\t\tget_tree().quit(3)','\t\treturn',
    '\tresult["processId"] = OS.get_process_id()','\tresult["mode"] = mode',
    '\tresult["processScheduling"] = {"pre": pre, "post": _capture_windows_process_scheduling(false)}',
    '\tvar output := FileAccess.open(OS.get_environment("GODOTTSX_SHIPPING_COMPARISON_RESULT"), FileAccess.WRITE)',
    '\tif output == null:','\t\tget_tree().quit(4)','\t\treturn',
    '\toutput.store_string(JSON.stringify(result))','\toutput.close()','\tget_tree().quit(0)',"",benchmarkSchedulingGdscript(),"",
  ].join("\n"));
  fs.writeFileSync(path.join(project,"ShippingCase.ts"), [
    "// @ts-nocheck", 'import { gdclass, GodotBehaviour, Node3D } from "godottsx/godot";',
    "const runWork = " + shippingScenarioEntrySource(),
    '@gdclass({name:"ShippingCase",base:"Node3D"})','export class ShippingCase extends GodotBehaviour<Node3D> {',
    "  runCases(admission: boolean): string { return JSON.stringify(runWork(this.getNativeNode<Node3D>(), admission)); }","}","",
  ].join("\n"));
  syncBinariesAndEditor(project, "speed");
}

function verifiedInputs() {
  const def = windowsV8RuntimeArtifactDefinition(root, {bindingProfile:"speed",shipping:true});
  const source = assertNativeRuntimeArtifactProvenance({root,...def,expectedBuild:def.build,
    buildInputPaths:windowsV8RuntimeBuildInputPaths(root,def.build)});
  const comparison = read(provenancePath);
  const versions = captureV8BuildVersions(read(source.provenancePath),comparison);
  assert.equal(versions.godottsx.version,versions.godotjs.version);
  assert.equal(hash(host),comparison.artifactSha256);
  return {baseDll:source.artifactSha256,baseFile:rel(def.artifactPath),provenanceSha256:hash(def.artifactPath+".provenance.json"),
    inputFingerprint:source.inputFingerprint,hostSha256:comparison.artifactSha256,versions};
}

function runPackage(dir, mode, file, launch) {
  const exe = path.join(dir, "ShippingCase.exe");
  assertNonGodotBaseName(exe, "shipping package executable");
  const policy = resolveWindowsSchedulingPolicy();
  const env = buildStartupEnvironment("godottsx", file, process.env, {
    GODOTTSX_SHIPPING_COMPARISON_MODE: mode,
    GODOTTSX_SHIPPING_COMPARISON_RESULT: file,
    GODOTTSX_BENCHMARK_AFFINITY_MASK: policy.processorAffinityMask,
    GODOTTSX_BENCHMARK_PRIORITY_CLASS: policy.priorityClass,
  });
  prepareStartupEnvironment(env, "godottsx");
  const options = { cwd: dir, windowsHide: true, encoding: "utf8", timeout: 600000, env };
  const run = launch
    ? observeDirectProcess(launch, path.dirname(file), exe, ["--headless"], options)
    : spawnSync(exe, ["--headless"], options);
  fs.writeFileSync(file+".log",(run.stdout||"")+(run.stderr||""),{flag:"wx"});
  assert.ifError(run.error);
  assert.equal(run.status,0,file+".log");
  assert.ok(fs.existsSync(file),file+".log");
  const sample = read(file);
  assert.equal(sample.mode,mode);
  assert.equal(sample.processId, run.pid);
  for (const observation of [sample.processScheduling.pre, sample.processScheduling.post]) {
    assert.equal(observation.processId, run.pid);
    assert.equal(observation.processorAffinityMask, policy.processorAffinityMask);
    assert.equal(observation.priorityClass, policy.priorityClass);
  }
  assert.doesNotMatch((run.stdout || "") + (run.stderr || ""), /SCRIPT ERROR:|^ERROR:/m);
  assert.deepEqual(sample.scenarios.map(s=>s.name),ALLOWED_SAMPLE_SCENARIOS);
  for (const s of sample.scenarios) {
    assert.ok(Number.isSafeInteger(s.observableResult) && Number.isSafeInteger(s.iterations) && s.iterations>0,s.name);
    if (mode === "admission") {
      assert.equal(Object.hasOwn(s,"samplesNs"),false);
    } else {
      for (const key of ["warmupResults","measuredResults","samplesNs"]) assert.equal(s[key].length,20,s.name+" "+key);
      assert.ok(s.samplesNs.every(ns=>Number.isFinite(ns)&&ns>0),s.name);
      assert.ok(s.measuredResults.every(x=>x===s.observableResult),s.name);
    }
  }
  return sample;
}

async function prepare() {
  const inputs = verifiedInputs();
  const stage = fs.mkdtempSync(path.join(base,"admission-"));
  const project = path.join(stage,"project"), game = path.join(stage,"game");
  createProject(project);
  const selected = resolveWindowsShippingDllPath(root,project,"speed");
  assert.equal(hash(selected),inputs.baseDll);
  const editorInfo = inspect("editor", defaultEditor()).commonHost;
  const stagedEditor = stageNonGodotHostExecutable(
    editorInfo.realPath,
    editorInfo.sha256,
    path.join(base, "hosts"),
    "official_editor_v462_win64.exe",
  );
  const dist = await runExportWindows(project,{profile:"speed",out:game,name:"ShippingCase",godot:stagedEditor.executablePath,
    template:host,"gdclass-aot":false,"write-report":true});
  verifyHostExecutableUnchanged(stagedEditor, "official-editor post-export");
  assert.equal(hash(selected),inputs.baseDll);
  assert.equal(dist.exeSha256,inputs.hostSha256);
  assert.equal(dist.protection.aotAuditSummary.promotedGdClassCount,0);
  assert.ok(dist.protection.v8BytecodeModuleCountInPak>0);
  const files = Object.fromEntries([dist.exeFile,dist.pckFile,dist.runtimeDllFile].map(name=>[name,hash(path.join(game,name))]));
  assert.equal(files[dist.runtimeDllFile],dist.runtimeDllSha256);
  assert.equal(files[dist.pckFile],dist.pckSha256);
  const smokeFile=path.join(stage,"admission-business.json");
  const smoke=runPackage(game,"admission",smokeFile);
  assert.equal(hash(path.join(game, "ShippingCase.exe")), inputs.hostSha256);
  const interleavedSmokeFile = path.join(stage, "admission-interleaved-protocol", "interleaved-business.json");
  const interleavedOutcome = runInterleavedE1GroupSync({
    groupIndex: 0,
    coordinationDir: path.join(stage, "admission-interleaved-protocol"),
    holdProfile: "shipping-untimed-admission",
    hostChecks: [
      {
        label: "shipping-package-exe",
        executablePath: path.join(game, "ShippingCase.exe"),
        expectedSha256: inputs.hostSha256,
      },
    ],
    arms: [
      {
        id: "shipping-godottsx",
        kind: "shipping-godottsx",
        gameDir: game,
        mode: "admission",
        resultSamplePath: interleavedSmokeFile,
        observeLaunch: true,
      },
    ],
  });
  const interleavedSample = read(interleavedSmokeFile);
  assert.equal(interleavedOutcome.totalStepGrants, 1000, "shipping untimed interleaved check must complete all 1000 steps");
  assert.ok(interleavedOutcome.maxObservedHoldMs >= 3000, "shipping untimed interleaved hold must reach >= 3000 ms");
  assert.equal(interleavedOutcome.arms["shipping-godottsx"].exitCode, 0);
  assert.deepEqual(interleavedSample.scenarios, smoke.scenarios, "shipping untimed interleaved business results mismatch");
  for (const s of interleavedSample.scenarios) {
    assert.equal(Object.hasOwn(s, "samplesNs"), false);
  }
  const interleavedProtocolCheck = {
    protocol: interleavedOutcome.protocol,
    passed: true,
    terminated: false,
    exitCode: interleavedOutcome.arms["shipping-godottsx"].exitCode,
    processId: interleavedOutcome.arms["shipping-godottsx"].processId,
    warmupRounds: interleavedOutcome.warmupRounds,
    untimedRounds: interleavedOutcome.measuredRounds,
    itemsPerRound: interleavedOutcome.itemsPerRound,
    totalStepGrants: interleavedOutcome.totalStepGrants,
    holdCount: interleavedOutcome.holdCount,
    totalObservedHoldMs: interleavedOutcome.totalObservedHoldMs,
    maxObservedHoldMs: interleavedOutcome.maxObservedHoldMs,
    elapsedMs: interleavedOutcome.elapsedMs,
    cpuBusyPercent: interleavedOutcome.cpuBusyPercent,
    resultFile: rel(interleavedSmokeFile),
    resultSha256: hash(interleavedSmokeFile),
    formalSamples: 0,
  };
  const receipt={title:"shipping 发版对比",inputs,gameDir:rel(game),files,exportReportSha256:hash(path.join(game,"distribution.json")),
    workloadSha256:hash(path.join(project,"ShippingCase.ts")),business:smoke.scenarios,smokeFile:rel(smokeFile),
    smokeSha256:hash(smokeFile),interleavedProtocolCheck,formalProcesses:0,formalSamples:0,observedRuntimeVersion:"未验证",
    nativeCounts:Object.fromEntries(missingCounts.map(k=>[k,"未验证"]))};
  const file=path.join(stage,"admission.json");
  write(file,receipt);
  console.log(JSON.stringify({receipt:rel(file),sha256:hash(file),...inputs,files,scenarios:smoke.scenarios.length,
    interleavedProtocolCheck,formalSamples:0},null,2));
}

function checkBusinessRounds(sample) {
  assert.deepEqual(sample.scenarios.map(s => s.name), ALLOWED_SAMPLE_SCENARIOS);
  for (const scenario of sample.scenarios) {
    assert.ok(Number.isSafeInteger(scenario.iterations) && scenario.iterations > 0, scenario.name);
    for (const key of ["warmupResults", "measuredResults"]) {
      assert.ok(Array.isArray(scenario[key]) && scenario[key].length === 20 && scenario[key].every(Number.isSafeInteger),
        scenario.name + " " + key + " requires 20 observed business results");
    }
  }
}

function compareBusiness(shipping, release) {
  checkBusinessRounds(shipping);
  checkBusinessRounds(release);
  for (const [i, s] of shipping.scenarios.entries()) {
    const r = release.scenarios[i];
    assert.equal(s.iterations, r.iterations, s.name);
    assert.equal(s.observableResult, r.observableResult, s.name);
    assert.deepEqual(s.warmupResults, r.warmupResults, s.name + " warmup");
    assert.deepEqual(s.measuredResults, r.measuredResults, s.name + " measured");
  }
}

function loadReleaseReferences(releaseRun, plan, admission, hostSha256) {
  const canonical = read(path.join(releaseRun, "canonical-mechanism-report.json"));
  validateCanonicalCommercialReport(canonical);
  assert.equal(canonical.comparisonQualification.passed, true);
  assert.ok(
    canonical.interleavedControl && typeof canonical.interleavedControl === "object",
    "release run canonical-mechanism-report.json is missing interleavedControl",
  );
  assert.equal(
    canonical.interleavedControl.valid,
    true,
    `release run interleaved control is invalid (b/a=${canonical.interleavedControl.overallGeomeanBOverA})`,
  );
  assert.equal(canonical.measurementValid, true, "release run measurementValid must be true");
  assert.equal(
    canonical.blockers.some(item => item.startsWith("interleaved-control:")),
    false,
    "release run carries an interleaved-control blocker",
  );
  const controlReportPath = path.resolve(root, canonical.interleavedControl.reportPath);
  assert.equal(
    fs.existsSync(controlReportPath),
    true,
    `release run interleaved control report not found: ${canonical.interleavedControl.reportPath}`,
  );
  const controlReport = read(controlReportPath);
  assert.equal(controlReport.valid, true, "release run interleaved-control-report.json is invalid");
  assert.equal(controlReport.overallGeomeanBOverA, canonical.interleavedControl.overallGeomeanBOverA);
  const runtime = canonical.artifacts.godottsxRuntime;
  assert.equal(runtime.bindingProfile, "speed");
  assert.equal(runtime.typedHostMode, "public-gdextension");
  assert.equal(runtime.testProbes, false);
  assert.equal(runtime.artifactSha256, admission.runtime.sha256);
  assert.equal(canonical.artifacts.commonHost.artifactSha256, hostSha256);
  return plan.slots.map(({processIndex}) => {
    const pair = canonical.processPairs.find(p => p.processIndex === processIndex);
    const paths = deriveBenchmarkArtifactPaths(path.join(releaseRun, "slot-" + processIndex, "godottsx", "sample.json"));
    // These slots have already finished. Bind their four retained files to that
    // run's report while verifying the recorded boundary and its actual inputs.
    const proof = validateBenchmarkProvenanceArtifact(paths.outputPath, "godottsx", processIndex, {
      requireCurrentWorktree: false,
    });
    for (const [kind, capture] of Object.entries(proof.captures)) {
      assert.equal(capture.sha256, pair.sourceEvidence.godottsx[kind].sha256, "release " + kind + " slot " + processIndex);
    }
    assert.equal(proof.details.executable.sha256, hostSha256);
    assert.equal(proof.details.runtimeArtifact.sha256, runtime.artifactSha256);
    const raw = proof.rawSample;
    assert.equal(raw.buildType, COMMON_HOST_BUILD_TYPE);
    checkBusinessRounds(raw);
    return {raw, sha256: proof.captures.rawSample.sha256, path: rel(paths.rawSamplePath)};
  });
}

function writeReport(runRoot, record) {
  const validityLine = record.interleavedControl
    ? `交替计时同库对照（GodotJS b/a）25 场景几何均值为 ${record.interleavedControl.overallGeomeanBOverA.toFixed(6)}，测量有效性：${record.interleavedControl.valid ? "有效" : "无效（超出 0.99–1.01）"}。`
    : "";
  const allowedWorktreeLine = Array.isArray(record.allowedWorktreeChanges)
    ? (record.allowedWorktreeChanges.length > 0
      ? `运行期间改动的豁免文档/工作流路径（${record.allowedWorktreeChanges.length} 项）：${record.allowedWorktreeChanges.join(", ")}。`
      : "运行期间改动的豁免文档/工作流路径：无。")
    : "";
  const lines = ["# shipping 发版对比", "",
    "5 组交替计时进程各完成 25 个场景（每组含 GodotJS a、GodotJS b 同库对照和 shipping 各 1 进程）。每组 20 轮预热和 20 轮采样的业务结果都已与同一 slot 的 speed release 核对。",
    ...(validityLine ? [validityLine] : []),
    ...(allowedWorktreeLine ? [allowedWorktreeLine] : []),
    "shipping 进程内的 V8 版本与九个原生计数均未验证。构建回执中的 V8 版本为 " + record.inputs.versions.godottsx.version + "。",
    "", "每个场景按一侧 5 个进程的 100 个原始样本汇总，单位为 ns/op，P50 和 P95 使用最近秩分位数。", "",
    "| 场景 | GodotJS P50 | GodotJS P95 | shipping P50 | shipping P95 |",
    "| --- | ---: | ---: | ---: | ---: |"];
  const byEngine = { godotjs: [], godottsx: [] };
  for (const p of record.processes) byEngine[p.engine].push(read(path.join(root, p.raw)));
  for (const name of ALLOWED_SAMPLE_SCENARIOS) {
    const row = [name];
    for (const samples of [byEngine.godotjs, byEngine.godottsx]) {
      const values = samples.flatMap(s => s.scenarios.find(scenario => scenario.name === name).samplesNs);
      assert.equal(values.length, 100, name);
      row.push(oneSidedQuantile(values, 0.5).toFixed(2), oneSidedQuantile(values, 0.95).toFixed(2));
    }
    lines.push("| " + row.join(" | ") + " |");
  }
  lines.push("", "包体、产物回执、实际 PID、逐轮业务值、原始耗时及对应的 release 样本均可从下列记录复核。", "",
    "[产物和进程记录](shipping-report.json)", "");
  for (const p of record.processes) {
    const local = path.relative(runRoot, path.resolve(root, p.raw)).split(path.sep).join("/");
    lines.push("- slot " + p.slot + " " + p.engine + " PID " + p.pid + "　[原始数据](" + local + ")");
  }
  write(path.join(runRoot, "shipping-report.json"), record);
  fs.writeFileSync(path.join(runRoot, "shipping-report.md"), lines.join("\n") + "\n", {flag:"wx"});
}

function verifyPackage(receipt, game) {
  assert.deepEqual(Object.keys(receipt.files).sort(), ["ShippingCase.exe", "ShippingCase.pck", "gd_native_core.dll"]);
  for (const [file, sha] of Object.entries(receipt.files)) assert.equal(hash(path.join(game, file)), sha, file);
  const distribution = path.join(game, "distribution.json");
  assert.equal(hash(distribution), receipt.exportReportSha256);
  const dist = read(distribution);
  assert.equal(receipt.files[dist.exeFile], receipt.inputs.hostSha256);
  assert.equal(receipt.files[dist.runtimeDllFile], dist.runtimeDllSha256);
  assert.equal(receipt.files[dist.pckFile], dist.pckSha256);
  const code = path.join(game, "../project/ShippingCase.ts");
  assert.equal(hash(code), receipt.workloadSha256);
  assert.ok(fs.readFileSync(code, "utf8").includes(shippingScenarioEntrySource()), "admitted workload source changed");
}

function checkAdmission(receiptFile) {
  const receipt = read(receiptFile);
  assert.deepEqual(receipt.inputs, verifiedInputs());
  assert.equal(receipt.formalProcesses, 0);
  assert.equal(receipt.formalSamples, 0);
  assert.equal(receipt.observedRuntimeVersion, "未验证");
  assert.deepEqual(receipt.nativeCounts, Object.fromEntries(missingCounts.map(key => [key, "未验证"])));
  const smokeFile = path.join(root, receipt.smokeFile);
  assert.equal(receipt.smokeSha256, hash(smokeFile));
  const smoke = read(smokeFile);
  assert.equal(smoke.mode, "admission");
  assert.deepEqual(receipt.business, smoke.scenarios);
  assert.deepEqual(smoke.scenarios.map(s => s.name), ALLOWED_SAMPLE_SCENARIOS);
  for (const s of smoke.scenarios) {
    assert.ok(Number.isSafeInteger(s.observableResult) && Number.isSafeInteger(s.iterations) && s.iterations > 0);
    assert.equal(Object.hasOwn(s, "samplesNs"), false);
  }
  if (receipt.interleavedProtocolCheck) {
    const ic = receipt.interleavedProtocolCheck;
    assert.equal(ic.passed, true);
    assert.equal(ic.terminated, false);
    assert.equal(ic.exitCode, 0);
    assert.equal(ic.formalSamples, 0);
    assert.equal(ic.totalStepGrants, 1000);
    assert.ok(ic.maxObservedHoldMs >= 3000);
    const icFile = path.join(root, ic.resultFile);
    assert.equal(ic.resultSha256, hash(icFile));
    const icSample = read(icFile);
    assert.deepEqual(icSample.scenarios, receipt.business);
    for (const s of icSample.scenarios) assert.equal(Object.hasOwn(s, "samplesNs"), false);
  }
  verifyPackage(receipt, path.resolve(root, receipt.gameDir));
  return receipt;
}

function withFailureRecord(runRoot, record, execute) {
  const progress = { active: null };
  try {
    return execute(progress);
  } catch (error) {
    write(path.join(runRoot, "failure.json"), { ...record, active: progress.active, error: String(error), completed: false });
    throw error;
  }
}

function validateShippingRunId(value) {
  assert.equal(typeof value, "string", "shipping runId must be a string");
  assert.match(value, /^(?!\.)(?!.*[. ]$)[A-Za-z0-9._-]{1,128}$/u, "shipping runId must be a safe directory name");
  assert.equal(/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(value), false, "shipping runId is reserved");
  return value;
}

function inspectReleaseRun(receipt, releaseRun, runIdOverride = null) {
  const releaseAdmission = inspectCanonicalAdmission({ bindingProfile: "speed", typedHostMode: "public-gdextension" });
  assert.equal(releaseAdmission.preSamplingVersionQualified, true);
  const runId = runIdOverride ? validateShippingRunId(runIdOverride) : ("formal-" + path.basename(releaseRun));
  const plan = createBenchmarkRunPlan({ outputRoot: base, runId });
  const releaseInputs = loadReleaseReferences(releaseRun, plan, releaseAdmission, receipt.inputs.hostSha256);
  return { plan, releaseInputs };
}

function pilot(receiptFile) {
  const receipt = checkAdmission(receiptFile);
  const pilotRoot = path.join(base, `pilot-${Date.now()}-${process.pid}`);
  fs.mkdirSync(pilotRoot, { recursive: false });
  const stagedHost = stageNonGodotHostExecutable(
    host,
    receipt.inputs.hostSha256,
    path.join(base, "..", "hosts"),
    "e1_common_host_v8136shared.exe",
  );
  const armPlans = Object.fromEntries(
    ["godotjs-a", "godotjs-b"].map((armId) => {
      const processDir = path.join(pilotRoot, "group-1", armId);
      const artifacts = deriveBenchmarkArtifactPaths(path.join(processDir, "sample.json"));
      fs.mkdirSync(processDir, { recursive: true });
      return [
        armId,
        {
          engine: "godotjs",
          processIndex: 1,
          slotIndex: 1,
          processDir,
          projectDir: path.join(processDir, "project", "benchmark"),
          ...artifacts,
        },
      ];
    }),
  );

  verifyHostExecutableUnchanged(stagedHost, "shipping-pilot common-host pre-group");
  const groupOutcome = runInterleavedE1GroupSync({
    groupIndex: 0,
    coordinationDir: path.join(pilotRoot, "group-1", "interleave-coordination"),
    hostChecks: [{ label: "e1-common-host", ...stagedHost }],
    arms: ["godotjs-a", "godotjs-b"].map((armId) => ({
      id: armId,
      kind: "godotjs",
      runnerOptions: {
        ...armPlans[armId],
        godotBin: stagedHost.executablePath,
        buildType: COMMON_HOST_BUILD_TYPE,
      },
    })),
  });
  verifyHostExecutableUnchanged(stagedHost, "shipping-pilot common-host post-group");

  const loaded = {};
  for (const armId of ["godotjs-a", "godotjs-b"]) {
    const proc = armPlans[armId];
    const proof = validateBenchmarkProvenanceArtifact(proc.outputPath, "godotjs", 1);
    assert.equal(proof.details.executable.sha256, receipt.inputs.hostSha256);
    const sample = read(proc.outputPath);
    assert.equal(normalizeV8VersionTag(sample.jsEngineVersion), receipt.inputs.versions.godotjs.version);
    loaded[armId] = sample;
  }

  const controlValidity = evaluateE1InterleavedControl([
    {
      processIndex: 1,
      cpuBusyPercent: groupOutcome.cpuBusyPercent,
      elapsedMs: groupOutcome.elapsedMs,
      maxConcurrentActiveSlots: groupOutcome.maxConcurrentActiveSlots,
      aSample: loaded["godotjs-a"],
      bSample: loaded["godotjs-b"],
      aPath: rel(armPlans["godotjs-a"].outputPath),
      bPath: rel(armPlans["godotjs-b"].outputPath),
    },
  ]);

  const pilotReport = {
    schema: "godottsx-windows-v8-e1-interleaved-pilot-v1",
    groupKind: "e1-shipping",
    generatedAt: new Date().toISOString(),
    admissionReceipt: rel(receiptFile),
    admissionSha256: hash(receiptFile),
    baselineEngine: "godotjs",
    otherEnginesIncluded: false,
    formalProcesses: 0,
    formalSamples: 0,
    hostExecutable: {
      stagedPath: rel(stagedHost.executablePath),
      sha256: stagedHost.expectedSha256,
      nonGodotNameVerified: true,
      preAndPostSha256Verified: true,
    },
    coordination: {
      protocol: groupOutcome.protocol,
      elapsedMs: groupOutcome.elapsedMs,
      cpuBusyPercent: groupOutcome.cpuBusyPercent,
      totalStepGrants: groupOutcome.totalStepGrants,
      maxConcurrentActiveSlots: groupOutcome.maxConcurrentActiveSlots,
    },
    controlValidity,
  };
  const reportFile = path.join(pilotRoot, "pilot-report.json");
  write(reportFile, pilotReport);
  console.log(
    JSON.stringify(
      {
        pilotReport: rel(reportFile),
        overallGeomeanBOverA: Number(controlValidity.overallGeomeanBOverA.toFixed(6)),
        valid: controlValidity.valid,
        flaggedScenarioCount: controlValidity.flaggedScenarioCount,
        cpuBusyPercent: groupOutcome.cpuBusyPercent,
        elapsedMs: groupOutcome.elapsedMs,
        formalSamples: 0,
      },
      null,
      2,
    ),
  );
  assert.equal(controlValidity.valid, true, `Shipping pilot b/a out of [0.99, 1.01]: ${controlValidity.overallGeomeanBOverA}`);
  return { reportFile, pilotReport };
}

function formal(receiptFile, releaseRun, runIdOverride = null) {
  const receipt = checkAdmission(receiptFile);
  const game = path.resolve(root, receipt.gameDir);
  const { plan, releaseInputs } = inspectReleaseRun(receipt, releaseRun, runIdOverride);
  fs.mkdirSync(plan.runRoot, { recursive: false });
  const preRunWorktree = collectWorktreeEvidence(root);
  const stagedHost = stageNonGodotHostExecutable(
    host,
    receipt.inputs.hostSha256,
    path.join(base, "..", "hosts"),
    "e1_common_host_v8136shared.exe",
  );
  const shippingExe = path.join(game, "ShippingCase.exe");
  assertNonGodotBaseName(shippingExe, "shipping package executable");
  const record = {
    title: "shipping 发版对比",
    admissionSha256: hash(receiptFile),
    releaseRun: rel(releaseRun),
    inputs: receipt.inputs,
    files: receipt.files,
    observedRuntimeVersion: receipt.observedRuntimeVersion,
    nativeCounts: receipt.nativeCounts,
    schedulingPolicy: resolveWindowsSchedulingPolicy(),
    interleavedProtocol: true,
    launchOrder: plan.slots.map(slot => slot.launchOrder),
    processes: [],
    controlProcesses: [],
    measurementValid: null,
    interleavedControl: null,
    allowedWorktreeChanges: [],
  };
  return withFailureRecord(plan.runRoot, record, progress => {
    const allowedChangedSet = new Set();
    const controlPairs = [];
    for (const slot of plan.slots) {
      const slotDir = path.join(plan.runRoot, `slot-${slot.processIndex}`);
      const procA = slot.engineProcesses.godotjs;
      const procShip = slot.engineProcesses.godottsx;
      const controlDir = path.join(slotDir, "godotjs-control");
      const controlArtifacts = deriveBenchmarkArtifactPaths(path.join(controlDir, "sample.json"));
      const procB = {
        engine: "godotjs",
        processIndex: slot.processIndex,
        slotIndex: slot.processIndex,
        launchOrder: [...slot.launchOrder],
        processDir: controlDir,
        projectDir: path.join(controlDir, "project", "benchmark"),
        ...controlArtifacts,
      };
      for (const dir of [procA.processDir, procB.processDir, procShip.processDir]) {
        fs.mkdirSync(dir, { recursive: true });
      }
      progress.active = { engine: "interleaved-group", slot: slot.processIndex, launch: {} };
      const groupOutcome = runInterleavedE1GroupSync({
        groupIndex: slot.processIndex - 1,
        coordinationDir: path.join(slotDir, "interleave-coordination"),
        hostChecks: [
          { label: "e1-common-host", ...stagedHost },
          { label: "shipping-package-exe", executablePath: shippingExe, expectedSha256: receipt.inputs.hostSha256 },
        ],
        arms: [
          {
            id: "godotjs-a",
            kind: "godotjs",
            runnerOptions: { ...procA, godotBin: stagedHost.executablePath, buildType: COMMON_HOST_BUILD_TYPE },
          },
          {
            id: "godotjs-b",
            kind: "godotjs",
            runnerOptions: { ...procB, godotBin: stagedHost.executablePath, buildType: COMMON_HOST_BUILD_TYPE },
          },
          {
            id: "shipping-godottsx",
            kind: "shipping-godottsx",
            gameDir: game,
            mode: "formal",
            resultSamplePath: procShip.rawSamplePath,
            observeLaunch: true,
          },
        ],
      });

      const proofA = validateBenchmarkProvenanceArtifact(procA.outputPath, "godotjs", slot.processIndex);
      assert.equal(proofA.details.executable.sha256, receipt.inputs.hostSha256);
      for (const p of proofA.allowedWorktreeChanges || []) allowedChangedSet.add(p);
      const sampleA = read(procA.outputPath);
      assert.equal(normalizeV8VersionTag(sampleA.jsEngineVersion), receipt.inputs.versions.godotjs.version);
      record.processes.push({
        engine: "godotjs",
        slot: slot.processIndex,
        raw: rel(procA.rawSamplePath),
        pid: sampleA.processId,
        sha256: hash(procA.rawSamplePath),
        observedV8: sampleA.jsEngineVersion,
        provenance: rel(procA.provenancePath),
      });

      const proofB = validateBenchmarkProvenanceArtifact(procB.outputPath, "godotjs", slot.processIndex);
      assert.equal(proofB.details.executable.sha256, receipt.inputs.hostSha256);
      for (const p of proofB.allowedWorktreeChanges || []) allowedChangedSet.add(p);
      const sampleB = read(procB.outputPath);
      assert.equal(normalizeV8VersionTag(sampleB.jsEngineVersion), receipt.inputs.versions.godotjs.version);
      record.controlProcesses.push({
        engine: "godotjs-control",
        slot: slot.processIndex,
        raw: rel(procB.rawSamplePath),
        pid: sampleB.processId,
        sha256: hash(procB.rawSamplePath),
        observedV8: sampleB.jsEngineVersion,
        provenance: rel(procB.provenancePath),
      });

      const sampleShip = read(procShip.rawSamplePath);
      const reference = releaseInputs[slot.processIndex - 1];
      compareBusiness(sampleShip, reference.raw);
      record.processes.push({
        engine: "godottsx",
        slot: slot.processIndex,
        raw: rel(procShip.rawSamplePath),
        launch: groupOutcome.arms["shipping-godottsx"].launch || {},
        pid: sampleShip.processId,
        sha256: hash(procShip.rawSamplePath),
        releaseRaw: reference.path,
        releaseRawSha256: reference.sha256,
      });

      controlPairs.push({
        processIndex: slot.processIndex,
        cpuBusyPercent: groupOutcome.cpuBusyPercent,
        elapsedMs: groupOutcome.elapsedMs,
        maxConcurrentActiveSlots: groupOutcome.maxConcurrentActiveSlots,
        aSample: sampleA,
        bSample: sampleB,
        aPath: rel(procA.outputPath),
        bPath: rel(procB.outputPath),
      });
    }
    const controlValidity = evaluateE1InterleavedControl(controlPairs);
    const controlReportPath = path.join(plan.runRoot, "interleaved-control-report.json");
    write(controlReportPath, controlValidity);
    record.measurementValid = controlValidity.valid;
    record.interleavedControl = {
      overallGeomeanBOverA: controlValidity.overallGeomeanBOverA,
      valid: controlValidity.valid,
      flaggedScenarioCount: controlValidity.flaggedScenarioCount,
      reportFile: "interleaved-control-report.json",
    };
    const postRunWorktree = collectWorktreeEvidence(root);
    const fullWorktreeCmp = compareBenchmarkWorktreeSnapshots(preRunWorktree, postRunWorktree);
    if (!fullWorktreeCmp.compatible) {
      throw new Error(`Immutable benchmark worktree changed during shipping run: ${fullWorktreeCmp.reason}`);
    }
    for (const p of fullWorktreeCmp.allowedChangedPaths) allowedChangedSet.add(p);
    record.allowedWorktreeChanges = [...allowedChangedSet].sort();
    verifyPackage(receipt, game);
    writeReport(plan.runRoot, record);
    if (!controlValidity.valid) {
      throw new Error(
        `shipping_interleaved_control_invalid:b_over_a=${controlValidity.overallGeomeanBOverA.toFixed(6)}`,
      );
    }
  });
}
async function main(args) {
  fs.mkdirSync(base,{recursive:true});
  if (args.length===1 && args[0]==="--admission") return prepare();
  if ((args.length === 2 || args.length === 3) && args[0] === "--check-admission") {
    const receipt = checkAdmission(path.resolve(args[1]));
    console.log("shipping admission verified: " + receipt.business.length + " business results, 0 formal samples");
    if (args[2]) {
      const { releaseInputs } = inspectReleaseRun(receipt, path.resolve(args[2]));
      console.log("verified " + releaseInputs.length + " retained release slots");
    }
    return;
  }
  if (args.length === 2 && args[0] === "--pilot") {
    return pilot(path.resolve(args[1]));
  }
  let formalRunIdOverride = null;
  if (args[0] === "--formal" && args.length === 4 && args[3].startsWith("--run-id=")) {
    formalRunIdOverride = args[3].slice("--run-id=".length);
  } else if (args[0] === "--formal" && args.length === 5 && args[3] === "--run-id") {
    formalRunIdOverride = args[4];
  } else {
    assert.ok(
      args.length === 3 && args[0] === "--formal",
      "Use --admission, --check-admission <receipt> [completed-release-run], --pilot <receipt> or --formal <receipt> <completed-release-run> [--run-id=<dir-name>]",
    );
  }
  return formal(path.resolve(args[1]), path.resolve(args[2]), formalRunIdOverride);
}
module.exports = { checkAdmission, compareBusiness, inspectReleaseRun, loadReleaseReferences, pilot, runPackage, withFailureRecord };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1; });
