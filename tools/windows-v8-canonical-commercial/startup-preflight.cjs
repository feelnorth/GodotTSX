"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { APPLICATION_NAMES, buildStartupEnvironment, ensureWorkspaceDirectory, prepareStartupEnvironment,
  startupEnvironmentEvidence } = require("../windows-v8-benchmark-core/startup-environment.cjs");

const root = path.resolve(__dirname, "../..");
const fixturePath = path.join(__dirname, "startup-preflight.gd");
const sha256 = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const normalizedPath = value => path.resolve(value).replaceAll("\\", "/").toLowerCase();
const writeJson = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });

// A separate, non-timing gate. It neither creates the formal run directory nor
// calls a benchmark runner. Each planned process is checked once, with exactly
// the user-data identity its later runner command will use. Fail closed; no retry.
function runStartupPreflight(options) {
  try { return inspectStartupPreflight(options); }
  catch (error) {
    // Even failure to create the evidence directory happens before any sample.
    error.canonicalStage = "startup-preflight";
    throw error;
  }
}

function inspectStartupPreflight({ godotBin, expectedHostSha256, bindingProfile, runtimeSha256, plan,
  evidenceRoot = path.join(root, ".generated-checks/windows-v8-canonical-commercial/startup-preflight") }) {
  ensureWorkspaceDirectory(evidenceRoot);
  const evidenceDir = fs.mkdtempSync(path.join(evidenceRoot, "check-"));
  const receiptPath = path.join(evidenceDir, "receipt.json");
  const receipt = { schema: "jsbradge-windows-v8-startup-preflight-v1", generatedAt: new Date().toISOString(),
    qualified: false, runId: plan.runId, plannedRunRoot: plan.runRoot, bindingProfile, selectedRuntimeSha256: runtimeSha256,
    commonHost: { path: godotBin, sha256: expectedHostSha256 }, runtimeLoaded: false,
    timingStarted: false, formalProcessCount: { godotjs: 0, jsbradge: 0 }, rawSampleCount: 0,
    performanceConclusionAvailable: false, checks: [] };
  let failure;
  try {
    assert.equal(fs.existsSync(plan.runRoot), false, "Startup preflight refuses an existing formal run directory");
    assert.equal(sha256(godotBin), expectedHostSha256, "Startup preflight host SHA mismatch");
    receipt.tooling = [__filename, fixturePath,
      path.join(root, "tools/windows-v8-benchmark-core/startup-environment.cjs")]
      .map(file => ({ path: file, sha256: sha256(file) }));
    const fixture = fs.readFileSync(fixturePath, "utf8");
    const seenDirectories = new Set();
    for (const slot of plan.slots) {
      for (const engine of slot.launchOrder) {
        const planned = slot.engineProcesses[engine];
        const env = buildStartupEnvironment(engine, planned.outputPath);
        assert.equal(seenDirectories.has(env.APPDATA), false, "Startup user directories must be unique per process");
        seenDirectories.add(env.APPDATA);
        const checkDir = path.join(evidenceDir, "slot-" + slot.processIndex + "-" + engine);
        ensureWorkspaceDirectory(checkDir);
        const reportPath = path.join(checkDir, "startup.json");
        const check = { engine, processIndex: slot.processIndex, outputIdentity: planned.outputPath,
          environment: startupEnvironmentEvidence(env), reportPath, qualified: false };
        receipt.checks.push(check);
        const prepared = prepareStartupEnvironment(env, engine);
        check.expectedUserDataDir = prepared.userDataDir;
        fs.writeFileSync(path.join(checkDir, "project.godot"),
          '[application]\nconfig/name="' + APPLICATION_NAMES[engine] + '"\n', { flag: "wx" });
        fs.writeFileSync(path.join(checkDir, "startup.gd"), fixture, { flag: "wx" });
        // 此最小工程不执行 editor import，仍须提供 Godot 可加载的空脚本类缓存。
        const cacheDirectory = path.join(checkDir, ".godot");
        ensureWorkspaceDirectory(cacheDirectory);
        const cachePath = path.join(cacheDirectory, "global_script_class_cache.cfg");
        fs.writeFileSync(cachePath, "list=[]\n", { flag: "wx" });
        check.globalScriptClassCache = { path: cachePath, sha256: sha256(cachePath) };
        const args = ["--headless", "--path", checkDir, "--script", "res://startup.gd"];
        check.command = [godotBin, ...args];
        const result = childProcess.spawnSync(godotBin, args, { cwd: root,
          env: { ...env, JSBRADGE_STARTUP_REPORT: reportPath },
          windowsHide: true, encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
        check.processId = result.pid ?? null;
        check.exitCode = result.status ?? null;
        check.signal = result.signal ?? null;
        check.spawnError = result.error ? { code: result.error.code, message: result.error.message } : null;
        check.stdout = result.stdout || "";
        check.stderr = result.stderr || "";
        // Preserve whatever Godot managed to log before checking exit/report.
        // A retention problem must not hide the original process failure.
        const godotLog = path.join(prepared.userDataDir, "logs/godot.log");
        check.godotLog = null;
        try {
          if (fs.existsSync(godotLog)) {
            const info = fs.lstatSync(godotLog);
            assert.ok(info.isFile() && !info.isSymbolicLink(), "Godot log must be a regular file");
            const retainedLog = path.join(checkDir, "godot-startup.log");
            fs.copyFileSync(godotLog, retainedLog, fs.constants.COPYFILE_EXCL);
            check.godotLog = { path: retainedLog, sourcePath: godotLog, sha256: sha256(retainedLog) };
          }
        } catch (error) {
          check.logRetentionError = { name: error.name, message: error.message };
        }
        assert.equal(result.error, undefined, "Startup process launch/timeout failed");
        assert.equal(result.status, 0, "Startup process exited unsuccessfully");
        const retainedGodotLog = check.godotLog ? fs.readFileSync(check.godotLog.path, "utf8") : "";
        assert.doesNotMatch(check.stdout + "\n" + check.stderr + "\n" + retainedGodotLog,
          /ERROR:|SCRIPT ERROR:|FATAL|ObjectDB instances leaked|Leaked instance|Resources still in use/u,
          "退出 0 或成功 marker 不能代替无 ERROR/leak 的启动资格。");
        assert.match(check.stdout, /(?:^|\r?\n)JSBRADGE_STARTUP_OK(?:\r?\n|$)/);
        const probe = JSON.parse(fs.readFileSync(reportPath, "utf8").replace(/^\uFEFF/, ""));
        assert.equal(probe.schema, "jsbradge-startup-probe-v1");
        assert.equal(probe.processId, result.pid, "Startup report must belong to the launched process");
        assert.equal(probe.writeSucceeded, true);
        assert.equal(normalizedPath(probe.userDataDir), normalizedPath(prepared.userDataDir), "Godot user directory differs");
        assert.ok(check.godotLog, "Godot file logging must remain enabled, writable and retained");
        check.reportSha256 = sha256(reportPath);
        check.qualified = true;
      }
    }
    assert.equal(receipt.checks.length, 10, "Canonical startup preflight requires all five process pairs");
    assert.equal(sha256(godotBin), expectedHostSha256, "Startup host changed during preflight");
    for (const tool of receipt.tooling) assert.equal(sha256(tool.path), tool.sha256, "Startup tooling changed during preflight");
    receipt.qualified = true;
  } catch (error) {
    receipt.error = { name: error.name, message: error.message, stack: error.stack };
    failure = error;
  }
  receipt.startupProcessCount = receipt.checks.filter(check => Number.isInteger(check.processId) && check.processId > 0).length;
  writeJson(receiptPath, receipt);
  const evidence = { qualified: receipt.qualified, receiptPath, receiptSha256: sha256(receiptPath),
    startupProcessCount: receipt.startupProcessCount, timingStarted: false,
    formalProcessCount: receipt.formalProcessCount, rawSampleCount: 0, runtimeLoaded: false };
  if (failure) {
    failure.canonicalStage = "startup-preflight";
    failure.startupPreflight = evidence;
    throw failure;
  }
  return evidence;
}

module.exports = { runStartupPreflight };
