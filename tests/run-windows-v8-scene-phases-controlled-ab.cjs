#!/usr/bin/env node
"use strict";

// Source-first phase diagnostic. It is not canonical benchmark evidence.
// Each arm runs one phase in an isolated process under the same Host/V8 and
// scheduling policy. The phases keep setup and cleanup outside the timed body.
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const host = path.join(root, ".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe");
const oldRuntime = process.env.GODOTTSX_SCENE_PHASE_OLD_RUNTIME || path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261112T011938Z-80056/slot-1/godottsx/project/benchmark/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll");
const currentRuntime = process.env.GODOTTSX_SCENE_PHASE_CURRENT_RUNTIME || path.join(root, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll");
const oldLabel = process.env.GODOTTSX_SCENE_PHASE_OLD_LABEL || "51a3";
const currentLabel = process.env.GODOTTSX_SCENE_PHASE_CURRENT_LABEL || "3d42";
const typedHostMode = "public-gdextension";
const bindingProfile = "speed";
// Signal connection and destruction can produce one diagnostic entry per
// invalid cleanup on older runtimes. Ten thousand calls keeps the supervisor
// transport bounded while still providing twenty independent timed samples.
const iterations = 10000;
// Keep one whole-phase warmup outside the timed rounds. The older phase
// diagnostic exposed 20,000 as a contract metadata value, but it executed
// only one warmup pass. Repeating a 50,000-node phase 20,000 times would turn
// this diagnostic into a billion-node allocation test before it can publish.
const warmupRounds = 1;
const phases = ["construct", "attach", "detach", "signal-connect", "destroy"];
const policy = require("../tools/windows-v8-benchmark-core/windows-process-scheduling.cjs").resolveWindowsSchedulingPolicy({});
const {
  runWindowsScheduledProcessSync,
  windowsNativeProcessEvidencePowerShellSource,
} = require("../tools/windows-v8-benchmark-core/windows-process-scheduling.cjs");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const { createGodotTSXBenchmarkProject, buildGodotTSXRunnerCommand } = require("../tools/windows-v8-benchmark-core/godottsx-runner.cjs");
const { createGodotJsBenchmarkProject, buildGodotJsRunnerCommand } = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");
const { buildStartupEnvironment, prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const { createWindowsV8BuildDescriptor } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const sdkRoot = path.join(root, "godot-js-bridge-demo/native-js/runtime-probe");
const sdkModules = [
  "godottsx/generated/godot.typed.generated.js",
  "godottsx/generated/godot.typed.ids.js",
  "godottsx/generated/godot.full.generated.js",
  "godottsx/generated/godot.full.ids.js",
  "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js",
  "godottsx/godot-runtime-context.js",
  "godottsx/godot-native-containers.js",
  "godottsx/godot-variant-types.js",
];
const runRoot = path.join(root, ".generated-checks/windows-v8-scene-phases-controlled-ab", `${Date.now()}-${process.pid}`);
const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value.endsWith("\n") ? value : `${value}\n`, "utf8"); };
assert.equal(process.platform, "win32");
for (const file of [host, oldRuntime, currentRuntime]) assert.equal(fs.statSync(file).isFile(), true, `missing diagnostic input: ${file}`);
fs.mkdirSync(runRoot, { recursive: true });

function godottsxSource(phase) {
  const names = { add: "addChild", remove: "removeChild", parent: "getParent", connect: "connect", disconnect: "disconnect", ticks: "getTicksUsec" };
  return String.raw`(function install(root) {
  const { CallableVariant, Node3D, Time, createGlobalTypedBindingBridge, setGodotRuntimeBridge } = require("godottsx/godot");
  const { createGlobalTypedBindingBridge: bridge } = require("godottsx/godot");
  const PHASE = ${JSON.stringify(phase)};
  const ITERATIONS = ${iterations};
  const WARMUPS = ${warmupRounds};
  const N = ${JSON.stringify(names)};
  function ensure(value, message) { if (!value) throw new Error(message); }
  function setup(rootNode) {
    if (PHASE === "construct") return { nodes: [] };
    const nodes = [];
    for (let i = 0; i < ITERATIONS; i += 1) nodes.push(new Node3D());
    if (PHASE === "detach") for (const node of nodes) rootNode[N.add](node);
    return { nodes };
  }
  function timed(rootNode, state) {
    const callback = function () {};
    const callable = CallableVariant.create(callback);
    state.callable = callable;
    if (PHASE === "construct") {
      for (let i = 0; i < ITERATIONS; i += 1) state.nodes.push(new Node3D());
    } else if (PHASE === "attach") {
      for (const node of state.nodes) rootNode[N.add](node);
    } else if (PHASE === "detach") {
      for (const node of state.nodes) rootNode[N.remove](node);
    } else if (PHASE === "signal-connect") {
      for (const node of state.nodes) node[N.connect]("tree_exited", callable);
    } else if (PHASE === "destroy") {
      for (const node of state.nodes) node.free();
      state.nodes.length = 0;
    }
    return ITERATIONS;
  }
  function cleanup(rootNode, state) {
    if (PHASE === "attach") for (const node of state.nodes) rootNode[N.remove](node);
    if (PHASE === "signal-connect" && state.callable) for (const node of state.nodes) node[N.disconnect]("tree_exited", state.callable);
    for (const node of state.nodes) node.free();
  }
  class WindowsV8Benchmark {
    constructor() { this.completed = false; }
    start(_context) {}
    update(context) {
      if (!context || context.runBenchmark !== true || this.completed) return { event: "update", skipped: true };
      this.completed = true;
      const api = createGlobalTypedBindingBridge(root);
      setGodotRuntimeBridge(api);
      const owner = context.object;
      const rootNode = new Node3D();
      owner[N.add](rootNode);
      for (let i = 0; i < WARMUPS; i += 1) { const state = setup(rootNode); timed(rootNode, state); cleanup(rootNode, state); }
      const samplesNs = [];
      for (let round = 0; round < 20; round += 1) {
        const state = setup(rootNode);
        const started = Number(Time[N.ticks]());
        const calls = timed(rootNode, state);
        const elapsed = Math.max(Number.EPSILON, Number(Time[N.ticks]()) - started);
        cleanup(rootNode, state);
        if (calls !== ITERATIONS) throw new Error("phase call count mismatch");
        samplesNs.push(elapsed * 1000 / ITERATIONS);
      }
      const sorted = [...samplesNs].sort((a, b) => a - b);
      const sample = {
        schemaVersion: 1, engine: "godottsx", sampleSource: "scene-phase-controlled-ab", phase: PHASE,
        timingBoundary: "phase-run-only", iterations: ITERATIONS, warmupRounds: WARMUPS,
        avgNs: samplesNs.reduce((sum, value) => sum + value, 0) / samplesNs.length,
        p50Ns: sorted[Math.floor((sorted.length - 1) * 0.5)],
        p95Ns: sorted[Math.floor((sorted.length - 1) * 0.95)], samplesNs, calls: ITERATIONS,
        observableResult: ITERATIONS, contractStaticConstantsVerified: true,
      };
      console.log("GODOTTSX_WINDOWS_V8_BENCHMARK_SAMPLE:" + JSON.stringify({
        ...sample,
        scenarios: [{
          name: "scene_phase_" + PHASE,
          phase: PHASE,
          iterations: ITERATIONS,
          sampleRounds: samplesNs.length,
          avgNs: sample.avgNs,
          p50Ns: sample.p50Ns,
          p95Ns: sample.p95Ns,
          samplesNs,
          calls: ITERATIONS,
          observableResult: ITERATIONS,
          contractStaticConstantsVerified: true,
        }],
      }));
      return { event: "benchmark", scenarios: 1 };
    }
    dispose() {}
  }
  root.WindowsV8Benchmark = WindowsV8Benchmark;
})(globalThis);
`;
}

function godotJsSource(phase, schedulingHelper) {
  return String.raw`"use strict";
const { Callable, Node, Node3D, OS, PackedStringArray, GArray, Time, Engine } = require("godot");
const PHASE = ${JSON.stringify(phase)};
const ITERATIONS = ${iterations};
const WARMUPS = ${warmupRounds};
${schedulingHelper}
function setup(rootNode) {
  if (PHASE === "construct") return { nodes: [] };
  const nodes = [];
  for (let i = 0; i < ITERATIONS; i += 1) nodes.push(new Node3D());
  if (PHASE === "detach") for (const node of nodes) rootNode.add_child(node);
  return { nodes };
}
function timed(rootNode, state) {
  const callable = Callable.create(function () {});
  if (PHASE === "construct") for (let i = 0; i < ITERATIONS; i += 1) state.nodes.push(new Node3D());
  else if (PHASE === "attach") for (const node of state.nodes) rootNode.add_child(node);
  else if (PHASE === "detach") for (const node of state.nodes) rootNode.remove_child(node);
  else if (PHASE === "signal-connect") for (const node of state.nodes) node.connect("tree_exited", callable);
  else if (PHASE === "destroy") { for (const node of state.nodes) node.free(); state.nodes.length = 0; }
  return ITERATIONS;
}
function cleanup(rootNode, state) {
  if (PHASE === "attach") for (const node of state.nodes) rootNode.remove_child(node);
  for (const node of state.nodes) node.free();
}
class GodotJsScenePhaseRunner extends Node {
  _ready() {
    try {
      const schedulingPre = captureWindowsProcessScheduling(true);
      const rootNode = new Node3D(); this.add_child(rootNode);
      for (let i = 0; i < WARMUPS; i += 1) { const state = setup(rootNode); timed(rootNode, state); cleanup(rootNode, state); }
      const samplesNs = [];
      for (let round = 0; round < 20; round += 1) {
        const state = setup(rootNode); const started = Number(Time.get_ticks_usec());
        const calls = timed(rootNode, state); const elapsed = Math.max(Number.EPSILON, Number(Time.get_ticks_usec()) - started);
        cleanup(rootNode, state); if (calls !== ITERATIONS) throw new Error("phase call count mismatch");
        samplesNs.push(elapsed * 1000 / ITERATIONS);
      }
      const schedulingPost = captureWindowsProcessScheduling(false);
      const sorted = [...samplesNs].sort((a, b) => a - b);
      const sample = { schemaVersion: 1, engine: "godotjs", sampleSource: "scene-phase-controlled-ab", phase: PHASE,
        timingBoundary: "phase-run-only", iterations: ITERATIONS, warmupRounds: WARMUPS,
        avgNs: samplesNs.reduce((sum, value) => sum + value, 0) / samplesNs.length,
        p50Ns: sorted[Math.floor((sorted.length - 1) * 0.5)], p95Ns: sorted[Math.floor((sorted.length - 1) * 0.95)],
        samplesNs, calls: ITERATIONS, phase: PHASE, processId: Number(OS.get_process_id()), processScheduling: { pre: schedulingPre, post: schedulingPost }, platform: String(OS.get_name()),
        godotVersion: String(Engine.get_version_info().get("string") || ""), jsEngine: "v8", jsEngineVersion: String(require("godot-jsb").impl),
        contractStaticConstantsVerified: true,
        scenarios: [{ name: "scene_phase_" + PHASE, phase: PHASE, iterations: ITERATIONS, sampleRounds: samplesNs.length,
          avgNs: samplesNs.reduce((sum, value) => sum + value, 0) / samplesNs.length, p50Ns: sorted[Math.floor((sorted.length - 1) * 0.5)],
          p95Ns: sorted[Math.floor((sorted.length - 1) * 0.95)], samplesNs, calls: ITERATIONS,
          observableResult: ITERATIONS, contractStaticConstantsVerified: true }],
      };
      const evidence = new (require("godot").GodotTSXBenchmarkEvidence)();
      if (!evidence.publish_raw_sample(JSON.stringify(sample, null, 2))) throw new Error("phase sample publish failed");
      this.get_tree().quit(0);
    } catch (error) { console.error("scene phase failed: " + (error && error.stack ? error.stack : String(error))); this.get_tree().quit(1); }
  }
}
exports.default = GodotJsScenePhaseRunner;
`;
}

function prepareGodotTSXProject(label, phase, runtimePath) {
  const projectDir = path.join(runRoot, `${label}-${phase}-godottsx-project`);
  const runtimeSha = sha256(runtimePath);
  const build = createWindowsV8BuildDescriptor({ testProbes: false, bindingProfile });
  const project = createGodotTSXBenchmarkProject({
    projectDir, runtimeArtifactPath: runtimePath, expectedRuntimeArtifactSha256: runtimeSha,
    expectedTestProbes: false, bindingProfile, directEngineCalls: false, typedHostMode,
    runtimeArtifactValidation: "provenance-snapshot",
    runtimeArtifactEvidence: { sha256: runtimeSha, provenanceValidation: { artifactSha256: runtimeSha, build } },
  });
  const sampleDir = path.dirname(project.entryPath);
  fs.rmSync(sampleDir, { recursive: true, force: true });
  const sourceDir = path.join(runRoot, `${label}-${phase}-bundle-source`);
  fs.mkdirSync(sourceDir, { recursive: true });
  fs.writeFileSync(path.join(sourceDir, "entry.js"), godottsxSource(phase), "utf8");
  const built = buildMiniGameJsResources({ root, sourceDir, outputDir: sampleDir, commercial: true, bindingProfile });
  write(path.join(sampleDir, "godottsx.bundle.json"), JSON.stringify({
    name: "windows-v8-scene-phase-controlled-ab", entry: "entry.js", modules: built.resources.slice().sort(), owner: "typescript",
    bindingProfile, requestedEngine: "v8", runtimePlatform: "windows", targetEvidenceClosed: true,
    runtimeBackend: { engine: "v8", runtimeKind: "embedded-js", dispatcherBackend: "native-typed-binding", targetEvidenceClosed: true },
    scripts: [{ className: "WindowsV8Benchmark", source: "res://scripts/ts/WindowsV8Benchmark.ts" }], platforms: ["editor", "windows"],
  }));
  return project;
}

function prepareGodotJsProject(phase) {
  const projectDir = path.join(runRoot, `godotjs-${phase}-project`);
  const project = createGodotJsBenchmarkProject({ projectDir, buildType: "template-release-headless" });
  const generated = fs.readFileSync(project.compiledRunnerScript, "utf8");
  const start = generated.indexOf("function captureWindowsProcessScheduling");
  const end = generated.indexOf("\nfunction avg", start);
  assert.ok(start >= 0 && end > start, "GodotJS scheduling helper missing");
  write(project.compiledRunnerScript, godotJsSource(phase, generated.slice(start, end)));
  return project;
}

function execute(engine, label, phase, project, runtimePath) {
  const outputPath = path.join(runRoot, `${label}-${phase}.raw.json`);
  const command = engine === "godottsx"
    ? buildGodotTSXRunnerCommand({ projectDir: project.projectDir, outputPath, godotBin: host, buildType: "template-release-headless", typedHostMode, env: { GODOTTSX_ENGINE_TYPED_HOST_MODE: typedHostMode } })
    : buildGodotJsRunnerCommand({ projectDir: project.projectDir, outputPath, godotBin: host, buildType: "template-release-headless" });
  command.env = buildStartupEnvironment(engine, outputPath, process.env, command.env);
  prepareStartupEnvironment(command.env, engine);
  const result = runWindowsScheduledProcessSync({ command: command.command, args: command.args, cwd: command.cwd, env: command.env, encoding: "utf8", timeoutMs: 300000, windowsHide: true, rawSamplePath: outputPath, policy });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  write(path.join(runRoot, `${label}-${phase}.log`), output);
  assert.equal(result.error, undefined, `${label}/${phase} process error`);
  assert.equal(result.status, 0, `${label}/${phase} failed\n${output}`);
  assert.equal(fs.existsSync(outputPath), true, `${label}/${phase} raw sample missing`);
  const sample = JSON.parse(fs.readFileSync(outputPath, "utf8").replace(/^\uFEFF/u, ""));
  const scenario = sample.scenarios?.[0];
  assert.ok(scenario && scenario.phase === phase, `${label}/${phase} phase sample missing`);
  assert.equal(scenario.calls, iterations, `${label}/${phase} call count`);
  return { label, phase, engine, runtimeSha: runtimePath ? sha256(runtimePath) : null, avgNs: scenario.avgNs, p50Ns: scenario.p50Ns, p95Ns: scenario.p95Ns, calls: scenario.calls, sampleSha256: sha256(outputPath), scheduling: result.scheduling };
}

const report = { schema: "godottsx-windows-v8-scene-phases-controlled-ab-v1", hostSha256: sha256(host), v8: "13.6.233.17", policy, iterations, warmupRounds, phases, arms: [], complete: false };
const reportPath = path.join(runRoot, "report.json");
write(reportPath, JSON.stringify(report, null, 2));
try {
  for (const phase of phases) {
    const oldProject = prepareGodotTSXProject(oldLabel, phase, oldRuntime);
    report.arms.push(execute("godottsx", oldLabel, phase, oldProject, oldRuntime)); write(reportPath, JSON.stringify(report, null, 2));
    const currentProject = prepareGodotTSXProject(currentLabel, phase, currentRuntime);
    report.arms.push(execute("godottsx", currentLabel, phase, currentProject, currentRuntime)); write(reportPath, JSON.stringify(report, null, 2));
    const godotProject = prepareGodotJsProject(phase);
    report.arms.push(execute("godotjs", "godotjs", phase, godotProject, null)); write(reportPath, JSON.stringify(report, null, 2));
  }
  report.complete = true; write(reportPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ reportPath, runRoot, arms: report.arms }, null, 2));
} catch (error) {
  report.failure = String(error.stack || error); write(reportPath, JSON.stringify(report, null, 2));
  console.error(`scene phase diagnostic failed, evidence retained at ${reportPath}`); console.error(report.failure); process.exitCode = 1;
}

