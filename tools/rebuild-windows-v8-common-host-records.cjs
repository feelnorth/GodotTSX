"use strict";

// 恢复被清理的既有 Windows 构建来源，不改源码、不启动 Runtime/性能负载。
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const assert = require("node:assert/strict"), cp = require("node:child_process");
const root = fs.realpathSync.native(path.resolve(__dirname, ".."));
const relative = file => path.relative(root, file).replaceAll("\\", "/");
const dir = path.join(root, "artifacts/windows-v8-host-rebuild", Date.now() + "-" + process.pid);
fs.mkdirSync(dir, { recursive: true });
const digest = data => crypto.createHash("sha256").update(data).digest("hex");
function sha(file) {
  const h = crypto.createHash("sha256"), buf = Buffer.allocUnsafe(256 * 1024);
  const fd = fs.openSync(file, "r");
  try { for (;;) { const n = fs.readSync(fd, buf, 0, buf.length, null); if (!n) break; h.update(buf.subarray(0, n)); } }
  finally { fs.closeSync(fd); }
  return h.digest("hex");
}
const git = (args, cwd = root) => cp.execFileSync("git", args, { cwd, encoding: "utf8", windowsHide: true }).trim();
const godot = path.join(root, ".tools/godot-4.6.2-src"), godotJs = path.join(root, ".tools/godotjs-source");
function invariants() {
  return {
    branch: git(["branch", "--show-current"]), head: git(["rev-parse", "HEAD"]), main: git(["rev-parse", "main"]),
    nativeDiff: digest(git(["diff", "--binary", "HEAD", "--", "native", "js-core", "tools/generate-godot-typed-bindings"])),
    godotHead: git(["rev-parse", "HEAD"], godot), godotDiff: digest(git(["diff", "--binary", "HEAD"], godot)),
    godotJsHead: git(["rev-parse", "HEAD"], godotJs), godotJsStatus: git(["status", "--porcelain", "--untracked-files=all"], godotJs),
    junction: fs.realpathSync.native(path.join(godot, "modules/GodotJS")),
  };
}
const initial = invariants();
assert.equal(initial.branch, "codex/full-commercial-framework");
assert.equal(initial.head, "1d2f048ff467ba9083f463497573c0c7469a3657");
assert.equal(initial.main, "c17d284652206d48a49c8a8095776f5898c6d383");
assert.equal(initial.godotHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
assert.equal(initial.godotJsHead, "b1d8b3f4d4688d216657364ddc53db0813444411");
assert.equal(initial.godotJsStatus, "");
cp.execFileSync("git", ["apply", "--reverse", "--check", path.join(root, "third_party/godot-engine-patches/0002-gdextension-methodbind-release-argument-types.patch")], { cwd: godot, windowsHide: true });
const freshness = require("./native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const sources = freshness.createNativeRuntimeSourceSnapshot(root, { platform: "windows", runtimeVariant: "v8" });
const preserved = [];
for (const options of [{ bindingProfile: "compact" }, { bindingProfile: "speed" }, { bindingProfile: "speed", testProbes: true }]) {
  const a = freshness.windowsV8RuntimeArtifactDefinition(root, options);
  for (const file of [a.artifactPath, a.artifactPath + ".provenance.json"]) preserved.push({ path: relative(file), sha256: sha(file) });
}
for (const name of ["godotjs462typeddual", "godotjs462typeddual.v8136shared"]) {
  for (const suffix of [".exe", ".console.exe"]) {
    const file = path.join(godot, "bin/godot.windows.template_release.x86_64." + name + suffix);
    const saved = path.join(dir, "before", path.basename(file));
    fs.mkdirSync(path.dirname(saved), { recursive: true });
    fs.copyFileSync(file, saved, fs.constants.COPYFILE_EXCL);
    assert.equal(sha(saved), sha(file));
    preserved.push({ path: relative(file), sha256: sha(file), backupPath: relative(saved), hostMayBeRebuilt: true });
  }
}
const probe = freshness.windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "compact", testProbes: true });
const needProbe = !fs.existsSync(probe.artifactPath) && !fs.existsSync(probe.artifactPath + ".provenance.json");
assert.ok(needProbe || (fs.existsSync(probe.artifactPath) && fs.existsSync(probe.artifactPath + ".provenance.json")), "Refuse to overwrite partial compact probe artifact");
const report = { schema: "jsbradge-windows-existing-common-host-rebuild-v1", generatedAt: new Date().toISOString(),
  authorization: "用户授权重建现有共同 Host；允许补建缺失构建依赖，不修改实现或正式采样", initial,
  runtimeSourceFingerprint: sources.fingerprint, preserved, compactProbeDependencyMissing: needProbe,
  steps: [], status: "running", runtimeExecuted: false, timingCollected: false, additionalFormalRuns: 0,
  currentDllPerformanceVerified: false, performanceGoalAchieved: false, longSessionVerified: false };
const reportPath = path.join(dir, "report.json");
function save() { fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n"); }
save();
console.log("host-rebuild-report:" + relative(reportPath));
const env = { ...process.env, CL: "/cgthreads1", _CL_: "" };
async function step(label, args) {
  const logPath = path.join(dir, label + ".log"), fd = fs.openSync(logPath, "wx");
  const entry = { label, executable: process.execPath, args, startedAt: new Date().toISOString(), log: relative(logPath) };
  report.steps.push(entry); save(); console.log("host-rebuild-step:" + label);
  const child = cp.spawn(process.execPath, args, { cwd: root, env, windowsHide: true });
  entry.pid = child.pid; save();
  const receive = data => {
    fs.writeSync(fd, data);
    for (const line of data.toString().split(/\r?\n/)) if (line.length < 260 && /error|Error|失败|通过|scons: done|host_sha256|host_input_sha256|artifact_sha256|Linking Program/.test(line)) console.log(line);
  };
  child.stdout.on("data", receive); child.stderr.on("data", receive);
  const result = await new Promise(resolve => { child.on("error", error => resolve({ error: String(error), status: null })); child.on("close", (status, signal) => resolve({ status, signal })); });
  fs.closeSync(fd); Object.assign(entry, result, { finishedAt: new Date().toISOString(), logSha256: sha(logPath) }); save();
  assert.equal(result.status, 0, `Build/check failed: ${label}; see ${relative(logPath)}`);
}
(async () => {
  try {
    await step("legacy-host-build", ["tools/windows-v8-canonical-commercial/build-common-host.cjs", "--jobs=1"]);
    await step("legacy-host-check", ["tools/windows-v8-canonical-commercial/build-common-host.cjs", "--check"]);
    if (needProbe) await step("missing-compact-probe-dependency", ["tools/native-runtime-build-toolchain/build-windows-v8.cjs", "--binding-profile=compact", "--test-probes", "--jobs=1"]);
    await step("shared-host-build", ["tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs", "--jobs=1"]);
    await step("shared-host-check", ["tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs", "--check"]);
    await step("source-content-regression", ["tests/windows-v8-shared-dependency-host-regression.cjs"]);
    assert.deepEqual(invariants(), initial);
    assert.equal(freshness.createNativeRuntimeSourceSnapshot(root, { platform: "windows", runtimeVariant: "v8" }).fingerprint, sources.fingerprint);
    for (const item of preserved.filter(x => !x.hostMayBeRebuilt)) assert.equal(sha(path.join(root, item.path)), item.sha256, item.path);
    report.outputs = ["common-host.provenance.json", "common-host-shared-v8.provenance.json"].map(name => {
      const file = path.join(root, ".generated-checks/windows-v8-canonical-commercial", name);
      const p = JSON.parse(fs.readFileSync(file, "utf8"));
      assert.equal(sha(path.join(root, p.artifact)), p.artifactSha256);
      const saved = path.join(dir, name); fs.copyFileSync(file, saved, fs.constants.COPYFILE_EXCL);
      return { path: relative(file), retainedPath: relative(saved), sha256: sha(file), artifactSha256: p.artifactSha256, inputFingerprint: p.inputFingerprint };
    });
    const manifest = path.join(root, ".generated-checks/godotjs-shared-v8-module/source-manifest.json");
    fs.copyFileSync(manifest, path.join(dir, "shared-source-manifest.json"), fs.constants.COPYFILE_EXCL);
    report.implementationSourcesUnchanged = true; report.existingRuntimeArtifactsUnchanged = true;
    report.status = "passed";
  } catch (error) {
    report.status = "failed"; report.error = String(error.stack || error); process.exitCode = 1;
  } finally {
    report.finishedAt = new Date().toISOString(); save();
    console.log(JSON.stringify({ report: relative(reportPath), status: report.status, sha256: sha(reportPath), additionalFormalRuns: 0 }));
  }
})();
