"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Module = require("node:module");
const { createBenchmarkRunPlan } = require("../tools/windows-v8-benchmark-core/run-windows-benchmark.cjs");
const { buildStartupEnvironment, prepareStartupEnvironment, APPLICATION_NAMES, USER_DATA_ROOT } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const root = path.resolve(__dirname, "..");
const fixture = fs.mkdtempSync(path.join(root, ".generated-checks/startup-preflight-test-"));
const host = path.join(fixture, "not-launched.exe");
fs.writeFileSync(host, "synthetic host", { flag: "wx" });
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const plans = [];
let mode = "pass";
let processCalls = 0;
function load(file, substitute) {
  const filename = path.join(root, file);
  const actualRequire = Module.createRequire(filename);
  const loaded = { exports: {} };
  const source = fs.readFileSync(filename, "utf8").replace(/^#![^\r\n]*(?:\r?\n)/, "");
  vm.runInThisContext(Module.wrap(source), { filename })(loaded.exports,
    id => substitute(id, actualRequire) ?? actualRequire(id), loaded, filename, path.dirname(filename));
  return loaded.exports;
}
const preflight = load("tools/windows-v8-canonical-commercial/startup-preflight.cjs", id => {
  if (id !== "node:child_process") return null;
  return { spawnSync(executable, args, options) {
    ++processCalls;
    assert.equal(executable, host);
    assert.deepEqual(args.slice(0, 2), ["--headless", "--path"]);
    assert.deepEqual(args.slice(3), ["--script", "res://startup.gd"]);
    assert.equal(options.windowsHide, true);
    const project = args[2];
    assert.deepEqual(fs.readdirSync(project).sort(), [".godot", "project.godot", "startup.gd"]);
    assert.equal(fs.readFileSync(path.join(project, ".godot/global_script_class_cache.cfg"), "utf8"), "list=[]\n",
      "最小预检项目也必须有可加载的空全局脚本类缓存。");
    const gdscript = fs.readFileSync(path.join(project, "startup.gd"), "utf8");
    assert.doesNotMatch(gdscript, /load\(|preload\(|Time\.|benchmark\.js|gdextension|jsbradge_runtime\.dll/);
    const config = fs.readFileSync(path.join(project, "project.godot"), "utf8");
    const appName = config.match(/config\/name="([^"]+)"/)[1];
    assert.ok(Object.values(APPLICATION_NAMES).includes(appName));
    const userDataDir = path.join(options.env.APPDATA, "Godot/app_userdata", appName);
    const report = { schema: "jsbradge-startup-probe-v1", processId: 4321, userDataDir,
      writeSucceeded: true, godotVersion: "synthetic" };
    if (mode === "wrong-userdir") report.userDataDir = fixture;
    if (mode === "wrong-pid") report.processId = 4322;
    fs.writeFileSync(options.env.JSBRADGE_STARTUP_REPORT, JSON.stringify(report), { flag: "wx" });
    fs.writeFileSync(path.join(userDataDir, "logs/godot.log"), mode === "file-log-error" ? "ERROR: synthetic file-log failure\n" : "synthetic Godot log\n");
    return { pid: 4321, status: mode === "bad-exit" ? 73 : 0,
      stdout: mode === "missing-marker" ? "no startup marker\n" : mode === "stdout-error" ? "JSBRADGE_STARTUP_OK\nERROR: synthetic stdout failure\n" : "JSBRADGE_STARTUP_OK\n",
      stderr: mode === "stderr-error" ? "ERROR: synthetic stderr failure\n" :
        mode === "script-error" ? "SCRIPT ERROR: synthetic script failure\n" :
        mode === "leaked-objects" ? "WARNING: ObjectDB instances leaked at exit\n" :
        mode === "leaked-resources" ? "ERROR: Resources still in use at exit\n" : "retained stderr sentinel\n" };
  } };
});
function optionsFor(label) {
  const plan = createBenchmarkRunPlan({ outputRoot: path.join(fixture, "uncreated-formal-runs"), runId: label });
  plans.push(plan);
  return { godotBin: host, expectedHostSha256: hash(host), bindingProfile: "speed", runtimeSha256: "a".repeat(64),
    plan, evidenceRoot: path.join(fixture, "evidence") };
}
try {
  const good = optionsFor("pass");
  const evidence = preflight.runStartupPreflight(good);
  assert.equal(evidence.qualified, true);
  assert.equal(evidence.startupProcessCount, 10);
  assert.equal(evidence.rawSampleCount, 0);
  assert.equal(evidence.timingStarted, false);
  assert.equal(evidence.runtimeLoaded, false);
  assert.equal(evidence.receiptSha256, hash(evidence.receiptPath));
  assert.equal(fs.existsSync(good.plan.runRoot), false, "Preflight must not create a formal run or sample");
  const receipt = JSON.parse(fs.readFileSync(evidence.receiptPath, "utf8"));
  for (const check of receipt.checks) {
    const planned = good.plan.slots[check.processIndex - 1].engineProcesses[check.engine];
    assert.equal(check.environment.APPDATA, buildStartupEnvironment(check.engine, planned.outputPath).APPDATA);
    assert.equal(check.stderr, "retained stderr sentinel\n");
    assert.equal(check.reportSha256, hash(check.reportPath));
  }
  for (mode of ["bad-exit", "missing-marker", "wrong-userdir", "wrong-pid", "stdout-error", "stderr-error",
    "script-error", "leaked-objects", "leaked-resources", "file-log-error"]) {
    const options = optionsFor(mode);
    const callsBefore = processCalls;
    let caught;
    try { preflight.runStartupPreflight(options); } catch (error) { caught = error; }
    assert.ok(caught, mode + " must be rejected");
    assert.equal(caught.canonicalStage, "startup-preflight");
    const failure = JSON.parse(fs.readFileSync(caught.startupPreflight.receiptPath, "utf8"));
    assert.equal(failure.qualified, false);
    assert.equal(failure.startupProcessCount, 1);
    assert.ok(failure.checks[0].stderr.length > 0);
    if (mode === "stderr-error") assert.match(failure.checks[0].stderr, /ERROR: synthetic stderr failure/);
    else if (mode === "script-error") assert.match(failure.checks[0].stderr, /SCRIPT ERROR:/);
    else if (mode === "leaked-objects") assert.match(failure.checks[0].stderr, /ObjectDB instances leaked/);
    else if (mode === "leaked-resources") assert.match(failure.checks[0].stderr, /Resources still in use/);
    else assert.equal(failure.checks[0].stderr, "retained stderr sentinel\n");
    assert.equal(failure.checks[0].exitCode, mode === "bad-exit" ? 73 : 0);
    assert.ok(failure.checks[0].godotLog, "Failure must retain the Godot file log as well as stdout/stderr");
    assert.equal(failure.checks[0].godotLog.sha256, hash(failure.checks[0].godotLog.path));
    assert.equal(processCalls - callsBefore, 1, "No retry or later startup after failure");
    assert.deepEqual(failure.formalProcessCount, { godotjs: 0, jsbradge: 0 });
    assert.equal(fs.existsSync(options.plan.runRoot), false);
  }
  const wrongHost = optionsFor("wrong-host");
  wrongHost.expectedHostSha256 = "0".repeat(64);
  const callsBefore = processCalls;
  assert.throws(() => preflight.runStartupPreflight(wrongHost), /host SHA mismatch/);
  assert.equal(processCalls, callsBefore);
  const badEvidence = optionsFor("bad-evidence-directory");
  badEvidence.evidenceRoot = host;
  assert.throws(() => preflight.runStartupPreflight(badEvidence), error => {
    assert.equal(error.canonicalStage, "startup-preflight", "Directory setup failures must also be classified before sampling");
    return /not a directory/.test(error.message);
  });
  assert.equal(processCalls, callsBefore);
  const linkedLeaf = optionsFor("linked-log");
  const first = linkedLeaf.plan.slots[0].engineProcesses.godotjs;
  const prepared = prepareStartupEnvironment(buildStartupEnvironment("godotjs", first.outputPath), "godotjs");
  const linkedLog = path.join(prepared.userDataDir, "logs/godot.log");
  fs.linkSync(host, linkedLog);
  try {
    assert.throws(() => preflight.runStartupPreflight(linkedLeaf), /hardlink|linked file/);
    assert.equal(processCalls, callsBefore, "Linked logs must be rejected before launching Godot");
    assert.equal(fs.readFileSync(host, "utf8"), "synthetic host");
  } finally { fs.unlinkSync(linkedLog); }

  let admissionVersionQualified = true;
  let admissionStartupFails = false;
  let admissionStartupCalls = 0;
  const admissionApi = load("tools/windows-v8-canonical-commercial/validate-admission.cjs", id => {
    if (id === "./run-common-host-mechanisms.cjs") return { inspectCanonicalAdmission() {
      return { artifactsValid: true, bindingProfile: "speed", preSamplingVersionQualified: admissionVersionQualified,
        blockers: admissionVersionQualified ? [] : ["comparison_not_qualified"], buildVersions: {},
        runtime: { realPath: "not-loaded.dll", sha256: "a".repeat(64), provenance: {} },
        commonHost: { realPath: host, sha256: hash(host) } };
    } };
    if (id === "./startup-preflight.cjs") return { runStartupPreflight() {
      ++admissionStartupCalls;
      if (admissionStartupFails) throw new Error("synthetic startup failure");
      return { qualified: true, timingStarted: false };
    } };
    return null;
  });
  assert.equal(admissionApi.validateAdmission().startupPreflightQualified, true);
  admissionStartupFails = true;
  const startupDenied = admissionApi.validateAdmission();
  assert.equal(startupDenied.artifactsValid, true, "Startup failure must not be misreported as artifact failure");
  assert.equal(startupDenied.preSamplingVersionQualified, true);
  assert.equal(startupDenied.startupPreflightQualified, false);
  assert.equal(startupDenied.failureStage, "startup-preflight");
  assert.deepEqual(startupDenied.blockers, ["startup_preflight_failed"]);
  admissionVersionQualified = false;
  const beforeVersionDenied = admissionStartupCalls;
  assert.equal(admissionApi.validateAdmission().startupPreflightQualified, false);
  assert.equal(admissionStartupCalls, beforeVersionDenied, "Version rejection must not launch preflight");
  console.log(JSON.stringify({ ok: true, realBenchmarkProcesses: 0, realStartupProcesses: 0, rawTimingSamples: 0,
    checked: ["all-ten-environments", "no-benchmark-load", "no-formal-output", "retained-failure-evidence",
      "nonzero-exit", "missing-marker", "wrong-userdir", "wrong-pid", "wrong-host", "admission-failure-classification",
      "directory-failure-stage", "linked-log-rejected-before-spawn", "empty-global-script-cache",
      "stdout-error-rejected", "stderr-error-rejected", "script-error-rejected", "object-leak-rejected",
      "resource-leak-rejected", "file-log-error-rejected"] }));
} finally {
  for (const plan of plans) for (const slot of plan.slots) for (const engine of slot.launchOrder) {
    const userDir = path.dirname(buildStartupEnvironment(engine, slot.engineProcesses[engine].outputPath).APPDATA);
    assert.equal(path.dirname(userDir), USER_DATA_ROOT);
    assert.match(path.basename(userDir), /^[a-f0-9]{64}$/);
    if (fs.existsSync(userDir)) fs.rmSync(userDir, { recursive: true });
  }
  assert.ok(fixture.startsWith(path.join(root, ".generated-checks") + path.sep));
  fs.rmSync(fixture, { recursive: true });
}
