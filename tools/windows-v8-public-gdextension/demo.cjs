"use strict";

// Validate the existing real .ts script-slot project using the new extension
// and an official editor. The prior package supplies only the build tooling.
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const root = path.resolve(__dirname, "../..");
const base = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01");
const project = path.join(base, "acceptance-project");
const host = require("../../tests/helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
assert.equal(host.validationHostKind, "official-gdextension");
const api = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const artifact = api.windowsV8RuntimeArtifactDefinition(root, {bindingProfile: "speed"});
const fresh = api.assertNativeRuntimeArtifactFresh({root, artifactPath: artifact.artifactPath,
  artifactLabel: artifact.artifactLabel, requireProvenance: true, expectedBuild: artifact.build,
  buildInputPaths: api.windowsV8RuntimeBuildInputPaths(root)});
assert.equal(fresh.fresh, true);
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const dll = path.join(project, "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll");
fs.copyFileSync(artifact.artifactPath, dll);
assert.equal(sha(dll), fresh.provenance.artifactSha256);
fs.copyFileSync(artifact.artifactPath + ".provenance.json", path.join(base, "demo-runtime.provenance.json"));
const log = path.join(base, "demo.log");
assert.ok(!fs.existsSync(log), "拒绝覆盖工程实跑证据。");
const importLog = path.join(base, "demo-editor-import.log");
assert.ok(!fs.existsSync(importLog), "拒绝覆盖官方编辑器导入证据。");
const imported = cp.spawnSync(host.commonHost.realPath,
  ["--headless", "--editor", "--path", project, "--import"], {cwd: project, windowsHide: true,
    encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024,
    env: {...process.env, APPDATA: path.join(base, "demo-user-home")}});
const importOutput = (imported.stdout || "") + (imported.stderr || "");
fs.writeFileSync(importLog, importOutput, {flag: "wx"});
fs.writeFileSync(path.join(base, "demo-editor-import.json"), JSON.stringify({status: imported.status,
  error: imported.error?.message || null, host: host.commonHostProvenance,
  dllSha256: sha(dll), logSha256: sha(importLog), engineBuilt: false}, null, 2) + "\n", {flag: "wx"});
assert.ifError(imported.error); assert.equal(imported.status, 0, importOutput.slice(-5000));
assert.doesNotMatch(importOutput, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
const args = ["--headless", "--path", project, "--", "--smoke"];
const run = cp.spawnSync(host.commonHost.realPath, args, {cwd: project, windowsHide: true,
  encoding: "utf8", timeout: 120000, maxBuffer: 16 * 1024 * 1024,
  env: {...process.env, APPDATA: path.join(base, "demo-user-home")}});
const output = (run.stdout || "") + (run.stderr || "");
fs.writeFileSync(log, output, {flag: "wx"});
const smoke = output.match(/^jsbradge_smoke:([^\r\n]+)/m)?.[1];
const report = smoke ? JSON.parse(smoke) : null;
const evidence = {status: run.status, error: run.error?.message || null, host: host.commonHostProvenance,
  dllSha256: sha(dll), report, sourceScript: "src/Player.ts", scene: "main.tscn",
  formalBenchmark: false, timingCollected: false, engineBuilt: false};
fs.writeFileSync(path.join(base, "demo.json"), JSON.stringify(evidence, null, 2) + "\n", {flag: "wx"});
assert.ifError(run.error); assert.equal(run.status, 0, output.slice(-5000));
assert.ok(report, output.slice(-5000));
assert.equal(report.label, "TypeScript on official Godot / GDExtension");
assert.equal(report.scriptCount, 1); assert.deepEqual(report.diagnostics, []);
assert.doesNotMatch(output, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Resources still in use/u);
console.log(JSON.stringify({passed: true, project, dllSha256: evidence.dllSha256, report}));
