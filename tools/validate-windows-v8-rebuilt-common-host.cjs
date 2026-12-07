"use strict";

// 重建共同 Host 后的串行非计时验证；只执行既有语义夹具，绝不调用正式 runner。
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const cp = require("node:child_process");
const { inspectCurrentSpeedSharedHost } = require("../tests/helpers/v8-current-shared-host.cjs");
const root = fs.realpathSync.native(path.resolve(__dirname, ".."));
const relative = file => path.relative(root, file).replaceAll("\\", "/");
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
assert.equal(process.argv.length, 3, "需要一个已完成 Host rebuild report 路径");
const buildFile = fs.realpathSync.native(path.resolve(root, process.argv[2]));
assert.ok(relative(buildFile).startsWith("artifacts/windows-v8-host-rebuild/") && path.basename(buildFile) === "report.json");
const build = JSON.parse(fs.readFileSync(buildFile, "utf8"));
assert.equal(build.status, "passed");
assert.equal(build.implementationSourcesUnchanged, true);
assert.equal(build.existingRuntimeArtifactsUnchanged, true);
assert.equal(build.additionalFormalRuns, 0);
const admission = inspectCurrentSpeedSharedHost();
assert.equal(admission.runtime.sha256, build.preserved.find(item => /release-v8-speed\/godottsx_runtime\.dll$/u.test(item.path)).sha256);
assert.equal(admission.commonHost.sha256, build.outputs.find(item => item.path.endsWith("common-host-shared-v8.provenance.json")).artifactSha256);
const resultRoot = path.join(root, "artifacts/windows-v8-host-validation", Date.now() + "-" + process.pid);
fs.mkdirSync(resultRoot, { recursive: true });
const reportPath = path.join(resultRoot, "report.json");
const evidenceRoots = ["v8-fast-api-dispatch-runs", "v8-typed-return-carrier", "engine-object-host-arena-runs",
  "windows-v8-canonical-commercial/admission", "windows-v8-canonical-commercial/startup-preflight"];
function evidenceFiles() {
  const result = [];
  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) walk(file);
      else if (item.isFile() && /^(?:evidence|receipt|startup|versions)\.json$|^\d+-\d+\.json$|^(?:output|godot-startup)\.log$/u.test(item.name)) result.push(file);
    }
  }
  for (const local of evidenceRoots) walk(path.join(root, ".generated-checks", local));
  for (const item of fs.readdirSync(path.join(root, ".generated-checks"), { withFileTypes: true })) {
    if (item.isDirectory() && item.name.startsWith("v8-shared-host-smoke-")) walk(path.join(root, ".generated-checks", item.name));
  }
  return result;
}
const existing = new Set(evidenceFiles());
const formalDir = path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs");
const formalInventory = () => fs.existsSync(formalDir) ? fs.readdirSync(formalDir).sort() : [];
const formalBefore = formalInventory();
const sourceSnapshot = () => require("./native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs")
  .createNativeRuntimeSourceSnapshot(root, { platform: "windows", runtimeVariant: "v8" }).fingerprint;
const report = { schema: "godottsx-windows-rebuilt-host-non-timing-validation-v1", generatedAt: new Date().toISOString(),
  buildReport: relative(buildFile), buildReportSha256: sha(buildFile), hostSha256: admission.commonHost.sha256,
  sourceFingerprint: sourceSnapshot(), releaseSha256: admission.runtime.sha256, steps: [], retainedEvidence: [],
  status: "running", formalBenchmark: false, timingCollected: false, additionalFormalRuns: 0,
  currentDllPerformanceVerified: false, performanceGoalAchieved: false, longSessionVerified: false };
const save = () => fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
save(); console.log("host-validation-report:" + relative(reportPath));
async function step(label, args, sharedHost = true) {
  const log = path.join(resultRoot, label + ".log"), fd = fs.openSync(log, "wx");
  const env = { ...process.env };
  if (sharedHost) env.GODOTTSX_ENGINE_TYPED_HOST_GODOT_BIN = admission.commonHost.realPath;
  else delete env.GODOTTSX_ENGINE_TYPED_HOST_GODOT_BIN; // 原 arena 夹具绑定已核验 editor provenance。
  const entry = { label, executable: process.execPath, args, startedAt: new Date().toISOString(), log: relative(log),
    hostScope: sharedHost ? "rebuilt-shared-common-host" : "unchanged-editor-host" };
  report.steps.push(entry); save(); console.log("host-validation-step:" + label);
  const child = cp.spawn(process.execPath, args, { cwd: root, env, windowsHide: true });
  entry.pid = child.pid; save();
  const receive = data => { fs.writeSync(fd, data); process.stdout.write(data); };
  child.stdout.on("data", receive); child.stderr.on("data", receive);
  const result = await new Promise(resolve => {
    child.on("error", error => resolve({ status: null, error: String(error) }));
    child.on("close", (status, signal) => resolve({ status, signal }));
  });
  fs.closeSync(fd); Object.assign(entry, result, { finishedAt: new Date().toISOString(), logSha256: sha(log) }); save();
  assert.equal(result.status, 0, label + " failed; see " + relative(log));
}
(async () => {
  try {
    await step("startup-admission", ["tools/windows-v8-canonical-commercial/validate-admission.cjs", "--binding-profile=speed"]);
    await step("profile-static-regression", ["tests/v8-native-call-profile-regression.cjs"]);
    for (const mode of ["safety", "session", "binding-plan"]) for (const runtime of ["release", "test-probes"]) {
      await step(mode + "-" + runtime, ["tests/run-v8-fast-api-dispatch-diagnostic.cjs", "--mode=" + mode,
        "--runtime=" + runtime, "--binding-profile=speed"]);
    }
    await step("arena-existing-editor", ["tests/run-engine-object-host-arena-validation.cjs", "--binding-profile=speed"], false);
    for (const runtime of ["release", "test-probes"]) await step("typed-return-" + runtime,
      ["tests/run-v8-typed-return-carrier-validation.cjs", "--runtime=" + runtime]);
    // GodotJS 固定语义检查 + 四 DLL 的版本身份检查；不把旧 compact 认作当前来源验收。
    await step("shared-v8-version-smoke", ["tests/run-windows-v8-shared-host-smoke.cjs"]);
    assert.equal(sha(admission.commonHost.realPath), admission.commonHost.sha256);
    for (const item of build.preserved.filter(item => !item.hostMayBeRebuilt)) assert.equal(sha(path.join(root, item.path)), item.sha256);
    assert.equal(sourceSnapshot(), report.sourceFingerprint);
    assert.deepEqual(formalInventory(), formalBefore);
    report.status = "passed";
  } catch (error) { report.status = "failed"; report.error = String(error.stack || error); process.exitCode = 1; }
  finally {
    for (const file of evidenceFiles().filter(file => !existing.has(file))) {
      const retained = path.join(resultRoot, "evidence", relative(file).replace(/^\.generated-checks\//u, ""));
      fs.mkdirSync(path.dirname(retained), { recursive: true });
      fs.copyFileSync(file, retained, fs.constants.COPYFILE_EXCL);
      assert.equal(sha(retained), sha(file));
      report.retainedEvidence.push({ original: relative(file), retained: relative(retained), sha256: sha(retained) });
    }
    report.finishedAt = new Date().toISOString(); save();
    console.log(JSON.stringify({ report: relative(reportPath), status: report.status, sha256: sha(reportPath), additionalFormalRuns: 0 }));
  }
})();
