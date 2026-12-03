"use strict";

const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const crypto = require("node:crypto"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const host = require("../../tests/helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
assert.equal(host.validationHostKind, "official-gdextension");
const api = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const artifact = api.windowsV8RuntimeArtifactDefinition(root, {bindingProfile: "speed", testProbes: true});
const fresh = api.assertNativeRuntimeArtifactFresh({root, artifactPath: artifact.artifactPath,
  artifactLabel: artifact.artifactLabel, requireProvenance: true, expectedBuild: artifact.build,
  buildInputPaths: api.windowsV8RuntimeBuildInputPaths(root)});
assert.equal(fresh.fresh, true);
const out = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01", "object-api-" + Date.now());
const project = path.join(out, "project");
const write = (relative, text) => {const file = path.join(project, relative); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, text, {flag: "wx"});};
write("project.godot", 'config_version=5\n[application]\nconfig/name="Public GDExtension Object API"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n');
write("addons/runtime/runtime.gdextension", '[configuration]\nentry_symbol="jsbradge_runtime_library_init"\ncompatibility_minimum="4.6"\nreloadable=false\n[libraries]\nwindows.x86_64="res://addons/runtime/runtime.dll"\n');
write(".godot/extension_list.cfg", "res://addons/runtime/runtime.gdextension\n");
write(".godot/global_script_class_cache.cfg", "list=[]\n");
write("addons/runtime/runtime.dll", fs.readFileSync(artifact.artifactPath));
const fixture = path.join(root, "godot-js-bridge-demo/tests/headless_engine_object_host_validation.gd");
write("run.gd", fs.readFileSync(fixture));
const run = cp.spawnSync(host.commonHost.realPath, ["--headless", "--path", project, "--script", "res://run.gd"], {
  cwd: root, windowsHide: true, encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
  env: {...process.env, APPDATA: path.join(out, "user-home")},
});
const text = (run.stdout || "") + (run.stderr || "");
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
fs.writeFileSync(path.join(out, "output.log"), text);
const evidence = {status: run.status, signal: run.signal, error: run.error?.message || null,
  dllSha256: sha(artifact.artifactPath), host: host.commonHostProvenance,
  fixtureSha256: sha(fixture), originalFixtureUnchanged: true, formalBenchmark: false, timingCollected: false};
fs.writeFileSync(path.join(out, "execution.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log(out); console.log(text.slice(-8000));
assert.ifError(run.error); assert.equal(run.status, 0);
assert.match(text, /engine_object_host_validation_passed/);
assert.doesNotMatch(text, /ERROR:|Fatal error|ObjectDB instances leaked|Resources still in use/);
