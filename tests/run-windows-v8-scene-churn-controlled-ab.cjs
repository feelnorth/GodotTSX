#!/usr/bin/env node
"use strict";

// Isolated source-first diagnostic. This is not the canonical 25-scenario
// benchmark and never writes canonical evidence. It runs one identical
// scene_churn workload against an old JsBradge DLL, the current JsBradge DLL,
// and GodotJS under the same common Host/V8 and scheduling policy.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
assert.equal(process.platform, "win32", "This diagnostic is Windows-only");

const {
  buildMiniGameJsResources,
} = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const {
  createJsBradgeBenchmarkProject,
  buildJsBradgeRunnerCommand,
  benchmarkValidationSource,
} = require("../tools/windows-v8-benchmark-core/jsbradge-runner.cjs");
const {
  createGodotJsBenchmarkProject,
  buildGodotJsRunnerCommand,
} = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");
const {
  runWindowsScheduledProcessSync,
  resolveWindowsSchedulingPolicy,
  windowsNativeProcessEvidencePowerShellSource,
} = require("../tools/windows-v8-benchmark-core/windows-process-scheduling.cjs");
const {
  buildStartupEnvironment,
  prepareStartupEnvironment,
} = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const {
  createWindowsV8BuildDescriptor,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const host = path.join(root, ".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe");
const oldRuntime = process.env.JSBRADGE_SCENE_AB_OLD_RUNTIME || path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261111T045306Z-217124/slot-1/jsbradge/project/benchmark/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll");
const currentRuntime = process.env.JSBRADGE_SCENE_AB_CURRENT_RUNTIME || path.join(root, ".generated-checks/native-runtime-speed/windows/release-v8-speed/jsbradge_runtime.dll");
const oldLabel = process.env.JSBRADGE_SCENE_AB_OLD_LABEL || "d4a5";
const currentLabel = process.env.JSBRADGE_SCENE_AB_CURRENT_LABEL || "51a3";
const typedHostMode = "public-gdextension";
const bindingProfile = "speed";
const contract = Object.freeze({
  persistentNodes: 256,
  cycles: 40,
  createdAttachedDetachedDestroyedPerCycle: 512,
  signalConnectionsPerCycle: 64,
  warmupRounds: 20,
  sampleRounds: 20,
});
const policy = resolveWindowsSchedulingPolicy({});
const nativeEvidencePowerShell = windowsNativeProcessEvidencePowerShellSource({ includeAncestry: true, includeResources: true });
const runRoot = path.join(root, ".generated-checks/windows-v8-scene-churn-controlled-ab", `${Date.now()}-${process.pid}`);
const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

for (const file of [host, oldRuntime, currentRuntime]) assert.equal(fs.statSync(file).isFile(), true, `missing diagnostic input: ${file}`);
fs.mkdirSync(runRoot, { recursive: true });

const jsbradgeEntrySource = String.raw`(function install(root) {
  const {
    CallableVariant,
    Node3D,
    Time,
    createGlobalTypedBindingBridge,
    setGodotRuntimeBridge,
  } = require("jsbradge/godot");
  const C = ${JSON.stringify(contract)};
  const WARMUPS = ${contract.warmupRounds};
  const SAMPLES = ${contract.sampleRounds};

  function runScene(rootNode, callable, callbackState) {
    let checksum = 0;
    for (let index = 0; index < C.persistentNodes; index += 1) {
      if (rootNode.getParent() === null) throw new Error("scene_churn root detached");
      checksum = (checksum + 1) | 0;
    }
    for (let cycle = 0; cycle < C.cycles; cycle += 1) {
      for (let index = 0; index < C.createdAttachedDetachedDestroyedPerCycle; index += 1) {
        const node = new Node3D();
        rootNode.addChild(node);
        if (node.getParent() !== rootNode) throw new Error("scene_churn parent identity mismatch");
        checksum = (checksum + 1) | 0;
        if (index < C.signalConnectionsPerCycle) node.connect("tree_exited", callable);
        rootNode.removeChild(node);
        node.free();
        checksum = (checksum + 1) | 0;
      }
    }
    const expectedSignals = C.cycles * C.signalConnectionsPerCycle;
    if (callbackState.count !== callbackState.before + expectedSignals) throw new Error("scene_churn signal checksum mismatch");
    return (checksum + expectedSignals) | 0;
  }

  function operationCounts() {
    const transient = C.cycles * C.createdAttachedDetachedDestroyedPerCycle;
    return {
      timedRounds: C.sampleRounds,
      timedIterationsPerRound: C.cycles,
      persistentParentChecksPerRound: C.persistentNodes,
      transientNodeConstructorsPerRound: transient,
      addChildPerRound: transient,
      getParentPerRound: C.persistentNodes + transient,
      connectPerRound: C.cycles * C.signalConnectionsPerCycle,
      removeChildPerRound: transient,
      freePerRound: transient,
      signalCallbackInvocationsPerRound: C.cycles * C.signalConnectionsPerCycle,
      timedNativeMethodCallsPerRound: C.persistentNodes + transient * 4 + C.cycles * C.signalConnectionsPerCycle,
    };
  }

  class WindowsV8Benchmark {
    constructor() { this.completed = false; }
    start(_context) {}
    update(context) {
      if (!context || context.runBenchmark !== true || this.completed) return { event: "update", skipped: true };
      this.completed = true;
      const bridge = createGlobalTypedBindingBridge(root);
      setGodotRuntimeBridge(bridge);
      const owner = context.object;
      if (!owner || typeof owner.addChild !== "function") throw new Error("scene_churn owner wrapper missing");
      const churnRoot = new Node3D();
      owner.addChild(churnRoot);
      const callbackState = { count: 0, before: 0 };
      const callback = function () { callbackState.count += 1; };
      const callable = CallableVariant.create(callback);
      const samplesNs = [];
      let observableResult = null;
      for (let warmup = 0; warmup < WARMUPS; warmup += 1) {
        callbackState.before = callbackState.count;
        runScene(churnRoot, callable, callbackState);
      }
      for (let round = 0; round < SAMPLES; round += 1) {
        callbackState.before = callbackState.count;
        const startedUsec = Number(Time.getTicksUsec());
        const result = runScene(churnRoot, callable, callbackState);
        const elapsedUsec = Math.max(Number.EPSILON, Number(Time.getTicksUsec()) - startedUsec);
        if (observableResult === null) observableResult = result;
        if (observableResult !== result) throw new Error("scene_churn observable mismatch");
        samplesNs.push((elapsedUsec * 1000) / C.cycles);
      }
      const operations = operationCounts();
      const sample = {
        schemaVersion: 1,
        engine: "jsbradge",
        sampleSource: "controlled-scene-churn-ab",
        clockSource: "godot.Time.get_ticks_usec",
        timingBoundary: "scene_churn-run-only",
        measurementOrder: "fixed-scene-churn-v1",
        measurementProtocol: {
          name: "fixed-scene-churn-v1",
          warmupRounds: WARMUPS,
          sampleRounds: SAMPLES,
          iterations: C.cycles,
          cleanupBoundary: "process-exit-after-diagnostic",
        },
        coldStartMetrics: { protocol: "controlled-scene-churn-v1", className: "Node3D", elapsedNs: null, boundary: "not-measured" },
        scenarios: [{
          name: "scene_churn",
          iterations: C.cycles,
          sampleRounds: samplesNs.length,
          avgNs: samplesNs.reduce((sum, value) => sum + value, 0) / samplesNs.length,
          p50Ns: [...samplesNs].sort((a, b) => a - b)[Math.floor((samplesNs.length - 1) * 0.5)],
          p95Ns: [...samplesNs].sort((a, b) => a - b)[Math.floor((samplesNs.length - 1) * 0.95)],
          samplesNs,
          observableResult,
          commercialWorkload: true,
          contractStaticConstantsVerified: true,
          operationCounts: operations,
          signalCallbackInvocationCount: C.cycles * C.signalConnectionsPerCycle,
        }],
      };
      console.log("JSBRADGE_WINDOWS_V8_BENCHMARK_SAMPLE:" + JSON.stringify(sample));
      // The diagnostic process is deliberately short-lived. Leaving the
      // isolated churn root alive until process exit keeps Host counters free
      // of an unmeasured cleanup phase.
      return { event: "benchmark", scenarios: 1 };
    }
    dispose() {}
  }
  root.WindowsV8Benchmark = WindowsV8Benchmark;
})(globalThis);
`;

const godotJsEntrySource = String.raw`"use strict";
const {
  Callable,
  GArray,
  JsBradgeBenchmarkEvidence,
  Node,
  Node3D,
  OS,
  PackedStringArray,
  Time,
  Engine,
} = require("godot");
const C = ${JSON.stringify(contract)};
function captureWindowsProcessScheduling(applyPolicy) {
  const processId = Number(OS.get_process_id());
  const affinityMask = String(OS.get_environment("JSBRADGE_BENCHMARK_AFFINITY_MASK") || "");
  const priorityClass = String(OS.get_environment("JSBRADGE_BENCHMARK_PRIORITY_CLASS") || "");
  if (!/^0x[1-9a-f][0-9a-f]*$/.test(affinityMask)) throw new Error("GodotJS controlled affinity policy invalid");
  let script = "$ErrorActionPreference='Stop';$p=Get-Process -Id " + processId + ";";
  if (applyPolicy) {
    script += "$p.ProcessorAffinity=[IntPtr]([Convert]::ToInt64('" + affinityMask.slice(2) + "',16));";
    script += "$p.PriorityClass=[System.Diagnostics.ProcessPriorityClass]::" + priorityClass + ";$p.Refresh();";
  }
  script += ${JSON.stringify(nativeEvidencePowerShell)} + ";$value=[ordered]@{processId=[int]$p.Id;processorAffinityMask=('0x'+$p.ProcessorAffinity.ToInt64().ToString('x'));priorityClass=$p.PriorityClass.ToString();observedAt=[DateTime]::UtcNow.ToString('yyyy-MM-dd''T''HH:mm:ss.fff''Z'');source='windows-get-process';ancestorProcessIds=@($ancestorIds);resourceEvidence=$resourceEvidence};$value|ConvertTo-Json -Compress -Depth 8";
  const args = new PackedStringArray();
  for (const value of ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script]) args.push_back(value);
  const output = new GArray();
  const exitCode = Number(OS.execute("powershell.exe", args, output, true, false));
  if (exitCode !== 0) throw new Error("GodotJS controlled scheduling query failed: " + exitCode + ":" + Array.from(output).join("\n"));
  return JSON.parse(Array.from(output).join("\n").trim());
}
function runScene(rootNode, callable, callbackState) {
  let checksum = 0;
  for (let index = 0; index < C.persistentNodes; index += 1) {
    if (rootNode.get_parent() === null) throw new Error("scene_churn root detached");
    checksum = (checksum + 1) | 0;
  }
  for (let cycle = 0; cycle < C.cycles; cycle += 1) {
    for (let index = 0; index < C.createdAttachedDetachedDestroyedPerCycle; index += 1) {
      const node = new Node3D();
      rootNode.add_child(node);
      if (node.get_parent() !== rootNode) throw new Error("scene_churn parent identity mismatch");
      checksum = (checksum + 1) | 0;
      if (index < C.signalConnectionsPerCycle) node.connect("tree_exited", callable);
      rootNode.remove_child(node);
      node.free();
      checksum = (checksum + 1) | 0;
    }
  }
  const expectedSignals = C.cycles * C.signalConnectionsPerCycle;
  if (callbackState.count !== callbackState.before + expectedSignals) throw new Error("scene_churn signal checksum mismatch");
  return (checksum + expectedSignals) | 0;
}
function operationCounts() {
  const transient = C.cycles * C.createdAttachedDetachedDestroyedPerCycle;
  return {
    timedRounds: C.sampleRounds,
    timedIterationsPerRound: C.cycles,
    persistentParentChecksPerRound: C.persistentNodes,
    transientNodeConstructorsPerRound: transient,
    addChildPerRound: transient,
    getParentPerRound: C.persistentNodes + transient,
    connectPerRound: C.cycles * C.signalConnectionsPerCycle,
    removeChildPerRound: transient,
    freePerRound: transient,
    signalCallbackInvocationsPerRound: C.cycles * C.signalConnectionsPerCycle,
    timedNativeMethodCallsPerRound: C.persistentNodes + transient * 4 + C.cycles * C.signalConnectionsPerCycle,
  };
}
class GodotJsBenchmarkRunner extends Node {
  _ready() {
    try {
      const owner = this;
      const schedulingPre = captureWindowsProcessScheduling(true);
      const rootNode = new Node3D();
      owner.add_child(rootNode);
      const callbackState = { count: 0, before: 0 };
      const callback = function () { callbackState.count += 1; };
      const callable = Callable.create(callback);
      const samplesNs = [];
      let observableResult = null;
      for (let warmup = 0; warmup < C.warmupRounds; warmup += 1) {
        callbackState.before = callbackState.count;
        runScene(rootNode, callable, callbackState);
      }
      for (let round = 0; round < C.sampleRounds; round += 1) {
        callbackState.before = callbackState.count;
        const startedUsec = Number(Time.get_ticks_usec());
        const result = runScene(rootNode, callable, callbackState);
        const elapsedUsec = Math.max(Number.EPSILON, Number(Time.get_ticks_usec()) - startedUsec);
        if (observableResult === null) observableResult = result;
        if (observableResult !== result) throw new Error("scene_churn observable mismatch");
        samplesNs.push((elapsedUsec * 1000) / C.cycles);
      }
      const schedulingPost = captureWindowsProcessScheduling(false);
      const sorted = [...samplesNs].sort((a, b) => a - b);
      const sample = {
        schemaVersion: 1,
        engine: "godotjs",
        sampleSource: "controlled-scene-churn-ab",
        clockSource: "godot.Time.get_ticks_usec",
        timingBoundary: "scene_churn-run-only",
        measurementOrder: "fixed-scene-churn-v1",
        measurementProtocol: { name: "fixed-scene-churn-v1", warmupRounds: C.warmupRounds, sampleRounds: C.sampleRounds, iterations: C.cycles, cleanupBoundary: "process-exit-after-diagnostic" },
        processId: Number(OS.get_process_id()),
        processScheduling: { pre: schedulingPre, post: schedulingPost },
        platform: String(OS.get_name()),
        godotVersion: String(Engine.get_version_info().get("string") || ""),
        jsEngine: "v8",
        jsEngineVersion: String(require("godot-jsb").impl),
        buildType: OS.get_environment("JSBRADGE_GODOTJS_BENCHMARK_BUILD_TYPE") || "editor-headless",
        scenarios: [{ name: "scene_churn", iterations: C.cycles, sampleRounds: samplesNs.length, avgNs: samplesNs.reduce((sum, value) => sum + value, 0) / samplesNs.length, p50Ns: sorted[Math.floor((sorted.length - 1) * 0.5)], p95Ns: sorted[Math.floor((sorted.length - 1) * 0.95)], samplesNs, observableResult, commercialWorkload: true, contractStaticConstantsVerified: true, operationCounts: operationCounts(), signalCallbackInvocationCount: C.cycles * C.signalConnectionsPerCycle }],
      };
      const evidence = new JsBradgeBenchmarkEvidence();
      if (!evidence.publish_raw_sample(JSON.stringify(sample, null, 2))) throw new Error("controlled GodotJS raw sample publish failed");
      this.get_tree().quit(0);
    } catch (error) {
      console.error("controlled scene_churn failed: " + (error && error.stack ? error.stack : String(error)));
      this.get_tree().quit(1);
    }
  }
}
exports.default = GodotJsBenchmarkRunner;
`;

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function prepareJsBradgeProject(label, runtimePath) {
  const projectDir = path.join(runRoot, `${label}-jsbradge-project`);
  const runtimeSha = sha256(runtimePath);
  const build = createWindowsV8BuildDescriptor({ testProbes: false, bindingProfile, directEngineCalls: false });
  const project = createJsBradgeBenchmarkProject({
    projectDir,
    runtimeArtifactPath: runtimePath,
    expectedRuntimeArtifactSha256: runtimeSha,
    expectedTestProbes: false,
    bindingProfile,
    directEngineCalls: false,
    typedHostMode,
    runtimeArtifactValidation: "provenance-snapshot",
    runtimeArtifactEvidence: { sha256: runtimeSha, provenanceValidation: { artifactSha256: runtimeSha, build } },
  });
  const sampleDir = path.dirname(project.entryPath);
  fs.rmSync(sampleDir, { recursive: true, force: true });
  const sourceDir = path.join(runRoot, `${label}-bundle-source`);
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.writeFileSync(path.join(sourceDir, "entry.js"), jsbradgeEntrySource, "utf8");
  const buildResult = buildMiniGameJsResources({ root, sourceDir, outputDir: sampleDir, commercial: true, bindingProfile });
  writeJson(path.join(sampleDir, "jsbradge.bundle.json"), {
    name: "windows-v8-scene-churn-controlled-ab",
    entry: "entry.js",
    modules: buildResult.resources.slice().sort(),
    owner: "typescript",
    bindingProfile,
    requestedEngine: "v8",
    runtimePlatform: "windows",
    targetEvidenceClosed: true,
    runtimeBackend: { engine: "v8", runtimeKind: "embedded-js", dispatcherBackend: "native-typed-binding", targetEvidenceClosed: true },
    scripts: [{ className: "WindowsV8Benchmark", source: "res://scripts/ts/WindowsV8Benchmark.ts" }],
    platforms: ["editor", "windows"],
  });
  return { project, runtimeSha };
}

function prepareGodotJsProject() {
  const projectDir = path.join(runRoot, "godotjs-project");
  const project = createGodotJsBenchmarkProject({ projectDir, buildType: "template-release-headless" });
  const generatedRunner = fs.readFileSync(project.compiledRunnerScript, "utf8");
  const scheduleStart = generatedRunner.indexOf("function captureWindowsProcessScheduling");
  const scheduleEnd = generatedRunner.indexOf("\nfunction avg", scheduleStart);
  assert.ok(scheduleStart >= 0 && scheduleEnd > scheduleStart, "GodotJS scheduling helper was not generated");
  const generatedSchedulingHelper = generatedRunner.slice(scheduleStart, scheduleEnd);
  const customSource = godotJsEntrySource.replace(
    /function captureWindowsProcessScheduling[\s\S]*?\nfunction runScene/u,
    `${generatedSchedulingHelper}\nfunction runScene`,
  );
  assert.notEqual(customSource, godotJsEntrySource, "GodotJS scheduling helper replacement did not run");
  fs.writeFileSync(project.compiledRunnerScript, customSource, "utf8");
  return project;
}

function executeArm(engine, label, project, outputPath, runtimeSha = null) {
  const inherited = { ...process.env };
  const env = engine === "jsbradge"
    ? { JSBRADGE_ENGINE_TYPED_HOST_MODE: typedHostMode }
    : {};
  const command = engine === "jsbradge"
    ? buildJsBradgeRunnerCommand({ projectDir: project.projectDir, outputPath, godotBin: host, buildType: "template-release-headless", typedHostMode, env })
    : buildGodotJsRunnerCommand({ projectDir: project.projectDir, outputPath, godotBin: host, buildType: "template-release-headless", env });
  command.env = buildStartupEnvironment(engine, outputPath, inherited, command.env);
  prepareStartupEnvironment(command.env, engine);
  const result = runWindowsScheduledProcessSync({
    command: command.command,
    args: command.args,
    cwd: command.cwd,
    env: command.env,
    encoding: "utf8",
    timeoutMs: 180_000,
    windowsHide: true,
    rawSamplePath: outputPath,
    policy,
  });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  fs.writeFileSync(path.join(runRoot, `${label}.log`), output, "utf8");
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${label} failed\n${output}`);
  assert.equal(fs.existsSync(outputPath), true, `${label} did not publish raw sample`);
  const sample = JSON.parse(fs.readFileSync(outputPath, "utf8").replace(/^\uFEFF/u, ""));
  const scenario = sample.scenarios?.find(item => item.name === "scene_churn");
  assert.ok(scenario, `${label} scene_churn sample missing`);
  return {
    label,
    engine,
    runtimeSha,
    sample,
    scenario,
    scheduling: result.scheduling,
    hostSha256: sha256(host),
    rawSha256: sha256(outputPath),
  };
}

const report = {
  schema: "jsbradge-windows-v8-scene-churn-controlled-ab-v1",
  claim: "same-host sequential diagnostic; no canonical benchmark acceptance claim",
  createdAt: new Date().toISOString(),
  host: { path: path.relative(root, host).replaceAll("\\", "/"), sha256: sha256(host), v8: "13.6.233.17" },
  policy,
  contract,
  arms: [],
  complete: false,
};
const reportPath = path.join(runRoot, "report.json");
const save = () => writeJson(reportPath, report);
save();

try {
  const oldProject = prepareJsBradgeProject(oldLabel, oldRuntime);
  report.arms.push(executeArm("jsbradge", oldLabel, oldProject.project, path.join(runRoot, `${oldLabel}.raw.json`), sha256(oldRuntime)));
  save();
  const currentProject = prepareJsBradgeProject(currentLabel, currentRuntime);
  report.arms.push(executeArm("jsbradge", currentLabel, currentProject.project, path.join(runRoot, `${currentLabel}.raw.json`), sha256(currentRuntime)));
  save();
  const godotProject = prepareGodotJsProject();
  report.arms.push(executeArm("godotjs", "godotjs", godotProject, path.join(runRoot, "godotjs.raw.json")));
  report.complete = true;
  save();
  console.log(JSON.stringify({ reportPath, runRoot, arms: report.arms.map(item => ({ label: item.label, avgNs: item.scenario.avgNs, runtimeMetrics: item.sample.runtimeMetrics || null, rawSha256: item.rawSha256 })) }, null, 2));
} catch (error) {
  report.failure = String(error.stack || error);
  save();
  console.error(`controlled scene_churn diagnostic failed; evidence retained at ${reportPath}`);
  console.error(report.failure);
  process.exitCode = 1;
}
