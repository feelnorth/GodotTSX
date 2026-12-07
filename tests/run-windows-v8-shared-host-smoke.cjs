"use strict";
// Non-timing integration test. Never imports or calls a benchmark runner.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const cp = require("node:child_process");
const builder = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
assert.ok(args.length === 0 || (args.length === 1 && args[0].startsWith("--host=")));
const host = fs.realpathSync(args.length ? path.resolve(args[0].slice(7)) : builder.artifactPath);
const runDir = fs.mkdtempSync(path.join(root, ".generated-checks/v8-shared-host-smoke-"));
const compiledDir = path.join(runDir, ".godot/GodotJS");
fs.mkdirSync(compiledDir, { recursive: true });
const userData = path.join(runDir, "user-home");
fs.mkdirSync(path.join(userData, "xdg-config"), { recursive: true });
const source = path.join(__dirname, "fixtures/windows-v8-shared-dependency/godotjs-smoke.js");
// The fixed reference's non-tools loader maps the exported .js resource back
// to a source .ts path even with use_typescript=no, before loading the module.
fs.copyFileSync(source, path.join(runDir, "shared_dependency_smoke.ts"));
fs.copyFileSync(source, path.join(compiledDir, "shared_dependency_smoke.js"));
fs.writeFileSync(path.join(runDir, "project.godot"), [
  "config_version=5", "[application]", 'config/name="Shared V8 non-timing validation"',
  'run/main_scene="res://main.tscn"', 'config/features=PackedStringArray("4.6")',
  "[rendering]", 'renderer/rendering_method="gl_compatibility"', "",
].join("\n"));
fs.writeFileSync(path.join(runDir, ".godot/global_script_class_cache.cfg"), "list=[]\n");
fs.writeFileSync(path.join(runDir, "main.tscn"), [
  "[gd_scene load_steps=2 format=3]", '[ext_resource type="Script" path="res://.godot/GodotJS/shared_dependency_smoke.js" id="1_smoke"]',
  '[node name="SharedDependencySmoke" type="Node"]', 'script = ExtResource("1_smoke")', "",
].join("\n"));
const child = cp.spawnSync(host, ["--headless", "--path", runDir], {
  cwd: root, env: { ...process.env, APPDATA: userData, XDG_CONFIG_HOME: path.join(userData, "xdg-config") },
  encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024,
});
const output = String(child.stdout || "") + String(child.stderr || "");
fs.writeFileSync(path.join(runDir, "output.log"), output);
const lines = output.split(/\r?\n/).filter(line => line.includes("shared_v8_godotjs_report:"));
const report = lines.length === 1 ? JSON.parse(lines[0].slice(lines[0].indexOf("shared_v8_godotjs_report:") + "shared_v8_godotjs_report:".length)) : null;
const hash = file => {
  const result = crypto.createHash("sha256"), buffer = Buffer.allocUnsafe(256 * 1024), fd = fs.openSync(file, "r");
  try { for (;;) { const count = fs.readSync(fd, buffer, 0, buffer.length, null); if (!count) break; result.update(buffer.subarray(0, count)); } }
  finally { fs.closeSync(fd); }
  return result.digest("hex");
};
const evidence = { schema: "godottsx-shared-v8-godotjs-smoke-v1", host, hostSha256: hash(host), fixtureSha256: hash(source),
  exitStatus: child.status, signal: child.signal, error: child.error ? String(child.error) : null,
  expectedV8Version: builder.VERSION, report, timingCollected: false };
fs.writeFileSync(path.join(runDir, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
assert.equal(child.status, 0, "GodotJS smoke failed; see " + runDir);
assert.equal(report?.ok, true, JSON.stringify(report));
assert.equal(report.checks.length, 9, "All fixed semantic checks must execute");
assert.equal(report.runtimeVersion, "v8-13.6.233.17", "Actual GodotJS V8 version must match the shared dependency; see " + runDir);
const { windowsV8RuntimeArtifactDefinition } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const versions = [];
for (const bindingProfile of ["compact", "speed"]) for (const testProbes of [false, true]) {
  const artifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes });
  const project = path.join(runDir, bindingProfile + (testProbes ? "-probes" : "-release"));
  fs.mkdirSync(path.join(project, ".godot"), { recursive: true });
  fs.mkdirSync(path.join(project, "user-home/xdg-config"), { recursive: true });
  fs.writeFileSync(path.join(project, "project.godot"), 'config_version=5\n[application]\nconfig/name="Shared V8 version check"\n');
  fs.writeFileSync(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
  fs.writeFileSync(path.join(project, ".godot/extension_list.cfg"), "res://runtime.gdextension\n");
  fs.writeFileSync(path.join(project, "runtime.gdextension"), [
    "[configuration]", 'entry_symbol="godottsx_runtime_library_init"', "compatibility_minimum=4.4", "[libraries]",
    'windows.debug.x86_64="res://godottsx_runtime.dll"', 'windows.release.x86_64="res://godottsx_runtime.dll"', "",
  ].join("\n"));
  const runtimeSha256 = hash(artifact.artifactPath);
  assert.equal(runtimeSha256, JSON.parse(fs.readFileSync(artifact.artifactPath + ".provenance.json", "utf8")).artifactSha256);
  fs.copyFileSync(artifact.artifactPath, path.join(project, "godottsx_runtime.dll"));
  assert.equal(hash(path.join(project, "godottsx_runtime.dll")), runtimeSha256);
  fs.copyFileSync(path.join(__dirname, "fixtures/windows-v8-shared-dependency/godottsx-version.gd"), path.join(project, "version.gd"));
  const processResult = cp.spawnSync(host, ["--headless", "--path", project, "--script", "res://version.gd"], {
    cwd: root, env: { ...process.env, APPDATA: path.join(project, "user-home"), XDG_CONFIG_HOME: path.join(project, "user-home/xdg-config"),
      GODOTTSX_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required" }, encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 4 * 1024 * 1024,
  });
  const processOutput = String(processResult.stdout || "") + String(processResult.stderr || "");
  fs.writeFileSync(path.join(project, "output.log"), processOutput);
  const found = /shared_v8_godottsx_report:(\{[^\r\n]+\})/.exec(processOutput);
  const versionReport = found ? JSON.parse(found[1]) : null;
  const value = { bindingProfile, testProbes, runtimeSha256, hostSha256: evidence.hostSha256, exitStatus: processResult.status,
    error: processResult.error ? String(processResult.error) : null, report: versionReport, timingCollected: false };
  fs.writeFileSync(path.join(project, "evidence.json"), JSON.stringify(value, null, 2) + "\n");
  assert.equal(processResult.status, 0, "Runtime version process failed: " + project);
  assert.equal(versionReport?.ok, true, JSON.stringify(value));
  assert.equal(versionReport.runtimeVersion, "v8 13.6.233.17");
  versions.push(value);
}
fs.writeFileSync(path.join(runDir, "versions.json"), JSON.stringify({ godotjs: report.runtimeVersion, godottsx: versions, timingCollected: false }, null, 2) + "\n");
console.log(JSON.stringify({ ok: true, ...evidence, godottsxVersions: versions, runDir }));
