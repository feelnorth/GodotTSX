#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const root = path.resolve(__dirname, "..");
const host = path.join(root, ".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe");
const {
  createGodotJsBenchmarkProject,
  buildGodotJsRunnerCommand,
} = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");
const {
  runWindowsScheduledProcessSync,
  resolveWindowsSchedulingPolicy,
} = require("../tools/windows-v8-benchmark-core/windows-process-scheduling.cjs");
const {
  buildStartupEnvironment,
  prepareStartupEnvironment,
} = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");

const policy = resolveWindowsSchedulingPolicy({});
const runRoot = path.join(root, ".generated-checks/windows-v8-scene-phase-godotjs", `${Date.now()}-${process.pid}`);
const phases = [
  ["explicit-free", "full"],
  ["lifecycle", "full"],
  ["parent-destroy", "full"],
  ["signal-baseline", "baseline"],
  ["signal-connect-free", "connect-free"],
  ["signal-full", "full"],
];
const iterations = 50000;
const warmupIterations = 20000;
const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
fs.mkdirSync(runRoot, { recursive: true });

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text.endsWith("\n") ? text : `${text}\n`, "utf8");
}

function sourceForPhase(phase, signalMode, schedulingHelper) {
  return String.raw`"use strict";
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
const PHASE = ${JSON.stringify(phase)};
const SIGNAL_MODE = ${JSON.stringify(signalMode)};
const ITERATIONS = ${iterations};
const WARMUP_ITERATIONS = ${warmupIterations};

${schedulingHelper}

function runPhase(rootNode, callback) {
  let calls = 0;
  if (PHASE === "explicit-free") {
    for (let index = 0; index < ITERATIONS; index += 1) {
      const node = new Node3D();
      node.free();
      calls += 1;
    }
  } else if (PHASE === "lifecycle") {
    for (let index = 0; index < ITERATIONS; index += 1) {
      const node = new Node3D();
      rootNode.add_child(node);
      if (node.get_parent() !== rootNode) throw new Error("lifecycle parent mismatch");
      rootNode.remove_child(node);
      node.free();
      calls += 1;
    }
  } else if (PHASE === "parent-destroy") {
    for (let index = 0; index < ITERATIONS; index += 1) {
      const owner = new Node3D();
      const child = new Node3D();
      owner.add_child(child);
      owner.free();
      calls += 1;
    }
  } else if (PHASE.startsWith("signal-")) {
    for (let index = 0; index < ITERATIONS; index += 1) {
      const node = new Node3D();
      if (SIGNAL_MODE !== "connect-free") rootNode.add_child(node);
      if (SIGNAL_MODE !== "baseline") node.connect("tree_exited", callback);
      if (SIGNAL_MODE !== "connect-free") rootNode.remove_child(node);
      node.free();
      calls += 1;
    }
  } else {
    throw new Error("unknown phase " + PHASE);
  }
  return calls;
}

class GodotJsScenePhaseRunner extends Node {
  _ready() {
    try {
      const schedulingPre = captureWindowsProcessScheduling(true);
      const rootNode = new Node3D();
      this.add_child(rootNode);
      const callback = function () {};
      const callable = callback;
      const warmupRoot = PHASE === "parent-destroy" ? rootNode : rootNode;
      runPhase(warmupRoot, callable);
      const startedUsec = Number(Time.get_ticks_usec());
      const calls = runPhase(rootNode, callable);
      const elapsedUsec = Math.max(Number.EPSILON, Number(Time.get_ticks_usec()) - startedUsec);
      const schedulingPost = captureWindowsProcessScheduling(false);
      const sample = {
        schemaVersion: 1,
        engine: "godotjs",
        sampleSource: "scene-phase-diagnostic",
        phase: PHASE,
        signalMode: SIGNAL_MODE,
        timingBoundary: "phase-run-only",
        iterations: ITERATIONS,
        warmupIterations: WARMUP_ITERATIONS,
        elapsedUsec,
        avgNs: elapsedUsec * 1000 / ITERATIONS,
        calls,
        processId: Number(OS.get_process_id()),
        processScheduling: { pre: schedulingPre, post: schedulingPost },
        platform: String(OS.get_name()),
        godotVersion: String(Engine.get_version_info().get("string") || ""),
        jsEngine: "v8",
        jsEngineVersion: String(require("godot-jsb").impl),
        buildType: OS.get_environment("JSBRADGE_GODOTJS_BENCHMARK_BUILD_TYPE") || "template-release-headless",
      };
      const evidence = new JsBradgeBenchmarkEvidence();
      if (!evidence.publish_raw_sample(JSON.stringify(sample, null, 2))) throw new Error("GodotJS phase sample publication failed");
      this.get_tree().quit(0);
    } catch (error) {
      console.error("GodotJS scene phase failed: " + (error && error.stack ? error.stack : String(error)));
      this.get_tree().quit(1);
    }
  }
}
exports.default = GodotJsScenePhaseRunner;
`;
}

function executePhase(phase, signalMode) {
  const phaseDir = path.join(runRoot, `${phase}-${signalMode}`);
  const projectDir = path.join(phaseDir, "project");
  const outputPath = path.join(phaseDir, "sample.json");
  const project = createGodotJsBenchmarkProject({ projectDir, buildType: "template-release-headless" });
  const generatedRunner = fs.readFileSync(project.compiledRunnerScript, "utf8");
  const scheduleStart = generatedRunner.indexOf("function captureWindowsProcessScheduling");
  const scheduleEnd = generatedRunner.indexOf("\nfunction avg", scheduleStart);
  assert.ok(scheduleStart >= 0 && scheduleEnd > scheduleStart, "GodotJS scheduling helper missing");
  const schedulingHelper = generatedRunner.slice(scheduleStart, scheduleEnd);
  write(project.compiledRunnerScript, sourceForPhase(phase, signalMode, schedulingHelper));
  const command = buildGodotJsRunnerCommand({
    projectDir,
    outputPath,
    godotBin: host,
    buildType: "template-release-headless",
  });
  command.env = buildStartupEnvironment("godotjs", outputPath, process.env, command.env);
  prepareStartupEnvironment(command.env, "godotjs");
  const result = runWindowsScheduledProcessSync({
    command: command.command,
    args: command.args,
    cwd: command.cwd,
    env: command.env,
    encoding: "utf8",
    timeoutMs: 180000,
    windowsHide: true,
    rawSamplePath: outputPath,
    policy,
  });
  const log = `${result.stdout || ""}\n${result.stderr || ""}`;
  write(path.join(phaseDir, "run.log"), log);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${phase} failed\n${log}`);
  const sample = JSON.parse(fs.readFileSync(outputPath, "utf8"));
  return {
    phase,
    signalMode,
    avgNs: sample.avgNs,
    elapsedUsec: sample.elapsedUsec,
    calls: sample.calls,
    samplePath: outputPath,
    sampleSha256: sha256(outputPath),
    scheduling: result.scheduling,
  };
}

const report = {
  schema: "jsbradge-windows-v8-scene-phase-godotjs-v1",
  hostSha256: sha256(host),
  v8: "13.6.233.17",
  policy,
  iterations,
  warmupIterations,
  phases: [],
};
for (const [phase, signalMode] of phases) report.phases.push(executePhase(phase, signalMode));
write(path.join(runRoot, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ runRoot, reportPath: path.join(runRoot, "report.json"), phases: report.phases.map(item => ({ phase: item.phase, avgNs: item.avgNs, calls: item.calls })) }, null, 2));
