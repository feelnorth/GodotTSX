#!/usr/bin/env node
"use strict";
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process"), crypto = require("node:crypto"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const argv = process.argv.slice(2);
assert.ok(argv.every(value => value === "--test-probes" || value === "--binding-profile=speed"));
const testProbes = argv.includes("--test-probes");
const bindingProfile = "speed";
const defs = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const artifact = defs.windowsV8RuntimeArtifactDefinition(root, {bindingProfile, testProbes});
const fresh = defs.assertNativeRuntimeArtifactFresh({root, artifactPath: artifact.artifactPath, artifactLabel: artifact.artifactLabel, requireProvenance: true, expectedBuild: artifact.build, buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root)});
assert.equal(fresh.fresh, true);
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const host = path.join(root, ".tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe");
const out = path.join(root, ".generated-checks/v8-invocation-lease-native-free", Date.now() + "-" + (testProbes ? "probes" : "release"));
const project = path.join(out, "project");
const write = (file, content) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, content, {flag: "wx"}); };
const sdkRoot = path.join(root, "godot-js-bridge-demo/native-js/basketball");
const modules = ["jsbradge/godot.js", "jsbradge/index.js", "jsbradge/worker-runtime.js", "jsbradge/async-module-loader.js", "jsbradge/behaviour-runtime.js", "jsbradge/generated/godot.typed.generated.js", "jsbradge/generated/godot.typed.ids.js", "jsbradge/generated/godot.full.generated.js", "jsbradge/generated/godot.full.ids.js", "jsbradge/generated/godot.full.public.js", "jsbradge/godot-typed-api.js", "jsbradge/godot-typed-internal.js", "jsbradge/godot-runtime-context.js", "jsbradge/godot-native-containers.js", "jsbradge/godot-variant-types.js"];
for (const modulePath of modules) write(path.join(project, "bundle", modulePath), fs.readFileSync(path.join(sdkRoot, modulePath)));
write(path.join(project, "bundle/entry.js"), fs.readFileSync(path.join(__dirname, "fixtures/v8-invocation-lease-native-free.cjs")));
write(path.join(project, "bundle/jsbradge.bundle.json"), JSON.stringify({name: "invocation-lease-native-free", entry: "entry.js", healthCheckFunction: "__invocationLeaseHealth", modules: ["entry.js", ...modules], runtimeContract: "jsbradge-jsenv-v1", supportedBackends: ["v8"]}));
write(path.join(project, "addons/runtime/runtime.dll"), fs.readFileSync(artifact.artifactPath));
write(path.join(project, "addons/runtime/runtime.gdextension"), "[configuration]\nentry_symbol=\"jsbradge_runtime_library_init\"\ncompatibility_minimum=\"4.4\"\n[libraries]\nwindows.release.x86_64=\"res://addons/runtime/runtime.dll\"\n");
write(path.join(project, ".godot/extension_list.cfg"), "res://addons/runtime/runtime.gdextension\n");
write(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
write(path.join(project, "project.godot"), "config_version=5\n[application]\nconfig/name=\"JsBradge Invocation Lease\"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method=\"gl_compatibility\"\n");
write(path.join(project, "tests/ref_gc.gd"), `extends SceneTree
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime = ClassDB.instantiate("JsBradgeRuntime")
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var loaded = runtime.load_bundle_manifest({"manifestPath":"res://bundle/jsbradge.bundle.json","requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  if not loaded.get("ok",false): print("lease_error:"+JSON.stringify(loaded)); quit(1); return
  var result = runtime.call_ts_instance("lease.check",{})
  var health = runtime.get_runtime_health()
  runtime.dispose_runtime()
  print("lease_result:"+JSON.stringify({"result":result,"health":health}))
  runtime.free()
  quit(0 if result.get("ok",false) and health.get("quickjs",{}).get("typedObjectArena",{}).get("activeRecordCount",-1) == 0 else 1)
`);
const {buildStartupEnvironment, prepareStartupEnvironment} = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const env = buildStartupEnvironment("jsbradge", path.join(out, "identity"), process.env, {JSBRADGE_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required"});
prepareStartupEnvironment(env, "jsbradge");
const command = ["-NoProfile", "-NonInteractive", "-File", path.join(__dirname, "helpers/run-bounded-godot-diagnostic.ps1"), "-GodotExecutable", host, "-ProjectDirectory", project, "-OutputDirectory", out];
const child = cp.spawnSync("powershell.exe", command, {env, cwd: root, encoding: "utf8", windowsHide: true, timeout: 80000, maxBuffer: 4 * 1024 * 1024});
const stdout = fs.existsSync(path.join(out, "stdout.log")) ? fs.readFileSync(path.join(out, "stdout.log"), "utf8") : "";
const stderr = fs.existsSync(path.join(out, "stderr.log")) ? fs.readFileSync(path.join(out, "stderr.log"), "utf8") : "";
const resultLine = stdout.match(/lease_result:([^\r\n]+)/)?.[1];
const report = resultLine ? JSON.parse(resultLine) : null;
const evidence = {bindingProfile, testProbes, dllSha256: hash(artifact.artifactPath), hostSha256: hash(host), controllerExitCode: child.status, report, stderr, formalBenchmark: false, timingCollected: false};
write(path.join(out, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log("invocation-lease-native-free-evidence: " + path.join(out, "evidence.json"));
assert.equal(child.status, 0, child.stderr || stderr);
assert.ok(report, stdout);
assert.equal(report.result.ok, true, JSON.stringify(report));
assert.equal(report.result.callbackCount, 1);
assert.equal(report.result.callbackError, "");
assert.equal(report.result.disposedAfterCall, true);
console.log(JSON.stringify({passed: true, bindingProfile, testProbes, out}));
