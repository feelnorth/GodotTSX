#!/usr/bin/env node
"use strict";
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const crypto = require("node:crypto"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const runId = process.argv[2];
const current = runId === "--current";
if (!current) assert.match(runId || "", /^windows-v8-canonical-mechanisms-\d{8}T\d{6}Z-\d+$/);
assert.equal(process.argv.length, 3);
const out = path.join(root, ".generated-checks/v8-method-route-reachability", `${Date.now()}-${process.pid}`);
const write = (file, value) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, value, {flag: "wx"}); };
const project = path.join(out, "project");
const archiveSlot = path.join(root, ".generated-checks/windows-v8-canonical-commercial/mechanism-runs", runId, "slot-1/godottsx");
const provenancePath = current ? path.join(out, "current-inputs.json") : path.join(archiveSlot, "sample.json.provenance.json");
const projectInputs = current ? path.join(out, "inputs") : path.join(archiveSlot, "project");
const bundleRelative = current ? "bundle/" : "sample-game/windows-v8-benchmark/";
const runtimeRelative = "benchmark/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll";
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
if (current) {
  const {stageBundle} = require("./helpers/v8-public-nontiming.cjs");
  const {copyRequiredProjectFiles} = require("../tools/windows-v8-benchmark-core/godottsx-runner.cjs");
  // Compact publishes the SDK facade prototype instrumented by the control.
  const staged = copyRequiredProjectFiles(path.join(projectInputs, "benchmark"), {
    bindingProfile: "compact", expectedTestProbes: false, typedHostMode: "public-gdextension",
  });
  stageBundle(projectInputs, "compact");
  const manifestPath = bundleRelative + "godottsx.bundle.json";
  const manifest = JSON.parse(fs.readFileSync(path.join(projectInputs, manifestPath), "utf8"));
  const files = [manifestPath, runtimeRelative, ...manifest.modules.map(name => bundleRelative + name)].map(file => ({
    path: file, sha256: hash(fs.readFileSync(path.join(projectInputs, file))),
  }));
  assert.equal(files.find(file => file.path === runtimeRelative).sha256, staged.source.provenance.artifactSha256);
  write(provenancePath, JSON.stringify({kind: "current-nontiming-inputs", generatedInputs: {files}}, null, 2) + "\n");
}
const provenance = JSON.parse(fs.readFileSync(provenancePath, "utf8"));
const inputs = new Map(provenance.generatedInputs.files.map(file => [file.path, file]));
const copiedInputs = [];
function readSealed(relative) {
  const record = inputs.get(relative);
  assert.ok(record, `Missing provenance for ${relative}`);
  const bytes = fs.readFileSync(path.join(projectInputs, relative));
  assert.equal(hash(bytes), record.sha256, `Sealed input changed: ${relative}`);
  copiedInputs.push({path: relative, sha256: record.sha256});
  return bytes;
}
const manifest = JSON.parse(readSealed(bundleRelative + "godottsx.bundle.json"));
const entry = readSealed(bundleRelative + "entry.js").toString("utf8");
const method = entry.match(/function runMethodCall\(state, iterations\) \{[\s\S]*?\n  \}/)?.[0];
assert.ok(method && method.includes("state.methodProbeNode.getChildCount()"));
const modules = manifest.modules.filter(file => file.startsWith("godottsx/") || file.startsWith("node_modules/godottsx/"));
for (const file of modules) {
  assert.ok(!file.split(/[\\/]/).includes(".."));
  write(path.join(project, "bundle", file), readSealed(bundleRelative + file));
}
const fixturePath = path.join(__dirname, "fixtures/v8-method-route-reachability.cjs");
write(path.join(project, "bundle/entry.js"), fs.readFileSync(fixturePath, "utf8").replace("/* SEALED_RUN_METHOD_CALL */", method));
write(path.join(project, "bundle/godottsx.bundle.json"), JSON.stringify({name: "method-route-reachability", entry: "entry.js", healthCheckFunction: "__methodRouteHealth", modules: ["entry.js", ...modules], runtimeContract: "godottsx-jsenv-v1", supportedBackends: ["v8"]}));
write(path.join(project, "addons/runtime/runtime.dll"), readSealed(runtimeRelative));
write(path.join(project, "addons/runtime/runtime.gdextension"), '[configuration]\nentry_symbol="godottsx_runtime_library_init"\ncompatibility_minimum="4.4"\n[libraries]\nwindows.release.x86_64="res://addons/runtime/runtime.dll"\nwindows.debug.x86_64="res://addons/runtime/runtime.dll"\n');
write(path.join(project, ".godot/extension_list.cfg"), "res://addons/runtime/runtime.gdextension\n");
write(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
write(path.join(project, "project.godot"), 'config_version=5\n[application]\nconfig/name="GodotTSX Route Proof"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n');
write(path.join(project, "tests/ref_gc.gd"), `extends SceneTree
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime = ClassDB.instantiate("GodotTSXRuntime")
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var loaded = runtime.load_bundle_manifest({"manifestPath":"res://bundle/godottsx.bundle.json","requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var result = runtime.call_ts_instance("route.inspect",{}) if loaded.get("ok",false) else loaded
  runtime.dispose_runtime()
  var health = runtime.get_runtime_health()
  print("method_route_result:"+JSON.stringify({"result":result,"health":health}))
  runtime.free()
  quit(0 if result.get("ok",false) else 1)
`);
const admission = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
const host = admission.commonHost.realPath;
const { buildStartupEnvironment, prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const env = buildStartupEnvironment("godottsx", path.join(out, "identity"), process.env, {GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension"});
prepareStartupEnvironment(env, "godottsx");
const command = ["-NoProfile", "-NonInteractive", "-File", path.join(__dirname, "helpers/run-bounded-godot-diagnostic.ps1"), "-GodotExecutable", host, "-ProjectDirectory", project, "-OutputDirectory", out];
const child = cp.spawnSync("powershell.exe", command, {env, cwd: root, encoding: "utf8", windowsHide: true, timeout: 80000, maxBuffer: 4 * 1024 * 1024});
const stdout = fs.existsSync(path.join(out, "stdout.log")) ? fs.readFileSync(path.join(out, "stdout.log"), "utf8") : "";
const stderr = fs.existsSync(path.join(out, "stderr.log")) ? fs.readFileSync(path.join(out, "stderr.log"), "utf8") : "";
const reportText = stdout.match(/method_route_result:([^\r\n]+)/)?.[1];
const report = reportText ? JSON.parse(reportText) : null;
const controller = child.stdout?.trim() ? JSON.parse(child.stdout.trim()) : null;
const evidence = {inputKind: current ? "current-nontiming" : "archived-run", sourceRunId: current ? null : runId, sealedProvenanceSha256: hash(fs.readFileSync(provenancePath)), fixtureSha256: hash(fs.readFileSync(fixturePath)), runnerSha256: hash(fs.readFileSync(__filename)), copiedInputs, hostSha256: admission.commonHost.sha256, command, controllerStatus: child.status, controller, report, error: child.error?.message || null, formalBenchmark: false, timingCollected: false, rawTimingSamples: 0, scope: "Eight functional calls using the sealed runMethodCall body; not a performance replay"};
write(path.join(out, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify({out, controllerStatus: child.status, controller, result: report?.result}, null, 2));
assert.equal(child.status, 0, child.stderr || stdout);
assert.equal(controller?.exitCode, 0);
assert.equal(report?.result?.ok, true, stdout + stderr);
