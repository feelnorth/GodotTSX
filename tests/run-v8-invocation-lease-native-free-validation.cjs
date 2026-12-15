#!/usr/bin/env node
"use strict";
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process"), crypto = require("node:crypto"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const argv = process.argv.slice(2);
assert.ok(argv.every(value => value === "--test-probes" || value === "--binding-profile=speed" || value === "--native-destroy-boundary"));
const testProbes = argv.includes("--test-probes");
const nativeDestroyBoundary = argv.includes("--native-destroy-boundary");
const bindingProfile = "speed";
const defs = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const artifact = defs.windowsV8RuntimeArtifactDefinition(root, {bindingProfile, testProbes});
const fresh = defs.assertNativeRuntimeArtifactFresh({root, artifactPath: artifact.artifactPath, artifactLabel: artifact.artifactLabel, requireProvenance: true, expectedBuild: artifact.build, buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root)});
assert.equal(fresh.fresh, true);
const hash = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const hostAdmission = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
const host = hostAdmission.commonHost.path;
assert.equal(hash(host), hostAdmission.commonHost.sha256);
const out = path.join(root, ".generated-checks/v8-invocation-lease-native-free", Date.now() + "-" + (nativeDestroyBoundary ? "boundary-" : "") + (testProbes ? "probes" : "release"));
const project = path.join(out, "project");
const write = (file, content) => { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, content, {flag: "wx"}); };
const sdkRoot = path.join(root, "godot-js-bridge-demo/native-js/runtime-probe");
const modules = ["godottsx/godot.js", "godottsx/index.js", "godottsx/worker-runtime.js", "godottsx/async-module-loader.js", "godottsx/behaviour-runtime.js", "godottsx/generated/godot.typed.generated.js", "godottsx/generated/godot.typed.ids.js", "godottsx/generated/godot.full.generated.js", "godottsx/generated/godot.full.ids.js", "godottsx/generated/godot.full.public.js", "godottsx/godot-typed-api.js", "godottsx/godot-typed-internal.js", "godottsx/godot-runtime-context.js", "godottsx/godot-native-containers.js", "godottsx/godot-variant-types.js"];
for (const modulePath of modules) write(path.join(project, "bundle", modulePath), fs.readFileSync(path.join(sdkRoot, modulePath)));
write(path.join(project, "bundle/entry.js"), fs.readFileSync(path.join(__dirname, "fixtures", nativeDestroyBoundary ? "v8-native-destroy-boundary.cjs" : "v8-invocation-lease-native-free.cjs")));
write(path.join(project, "bundle/godottsx.bundle.json"), JSON.stringify({name: "invocation-lease-native-free", entry: "entry.js", healthCheckFunction: "__invocationLeaseHealth", modules: ["entry.js", ...modules], runtimeContract: "godottsx-jsenv-v1", supportedBackends: ["v8"]}));
write(path.join(project, "addons/runtime/runtime.dll"), fs.readFileSync(artifact.artifactPath));
write(path.join(project, "addons/runtime/runtime.gdextension"), "[configuration]\nentry_symbol=\"godottsx_runtime_library_init\"\ncompatibility_minimum=\"4.4\"\n[libraries]\nwindows.release.x86_64=\"res://addons/runtime/runtime.dll\"\nwindows.debug.x86_64=\"res://addons/runtime/runtime.dll\"\n");
write(path.join(project, ".godot/extension_list.cfg"), "res://addons/runtime/runtime.gdextension\n");
write(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
write(path.join(project, "project.godot"), "config_version=5\n[application]\nconfig/name=\"GodotTSX Invocation Lease\"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method=\"gl_compatibility\"\n");
write(path.join(project, "tests/ref_gc.gd"), `extends SceneTree
var checked_runtime
var captures: Array = []
func _capture(label: String) -> void:
  var arena: Dictionary = checked_runtime.get_runtime_health().get("quickjs", {}).get("typedObjectArena", {})
  var counts: Dictionary = {}
  for key in ["activeRecordCount", "recordAllocationCount", "recordReuseCount", "recordCapacity", "pageCount", "pendingNativeDestroyCount", "nativeDestroyDrainCount", "nodeStateJournalActiveTurnDepth", "receiverTurnPinCount", "engineObjectHostCallbacksInFlight"]:
    counts[key] = arena.get(key, -1)
  captures.append({"label":label,"counts":counts})
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime = ClassDB.instantiate("GodotTSXRuntime")
  checked_runtime = runtime
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var loaded = runtime.load_bundle_manifest({"manifestPath":"res://bundle/godottsx.bundle.json","requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  if not loaded.get("ok",false): print("lease_error:"+JSON.stringify(loaded)); quit(1); return
  var control
  if ${nativeDestroyBoundary ? "true" : "false"}:
    control = Node.new()
    control.name = "NativeDestroyBoundaryControl"
    control.add_user_signal("capture", [{"name":"label","type":TYPE_STRING}])
    control.connect("capture", _capture)
    root.add_child(control)
  var result = runtime.call_ts_instance("lease.check",{})
  var health = runtime.get_runtime_health()
  runtime.dispose_runtime()
  var teardown = runtime.get_runtime_health()
  print("lease_result:"+JSON.stringify({"result":result,"health":health,"captures":captures,"teardown":teardown}))
  if is_instance_valid(control): control.free()
  runtime.free()
  quit(0 if result.get("ok",false) and teardown.get("quickjs",{}).get("typedObjectArena",{}).get("activeRecordCount",-1) == 0 else 1)
`);
const {buildStartupEnvironment, prepareStartupEnvironment} = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const env = buildStartupEnvironment("godottsx", path.join(out, "identity"), process.env, {GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension"});
prepareStartupEnvironment(env, "godottsx");
const launch = require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({executable:host, args:["--headless","--path",project,"--script","res://tests/ref_gc.gd","--quit-after","600"], cwd:root});
const command = ["-NoProfile", "-NonInteractive", "-File", path.join(__dirname, "helpers/run-bounded-godot-diagnostic.ps1"), "-GodotExecutable", launch.executable, "-ProjectDirectory", project, "-OutputDirectory", out, ...(launch.packed?["-PackedValidation"]:[])];
const child = cp.spawnSync("powershell.exe", command, {env, cwd: root, encoding: "utf8", windowsHide: true, timeout: 80000, maxBuffer: 4 * 1024 * 1024});
const stdout = fs.existsSync(path.join(out, "stdout.log")) ? fs.readFileSync(path.join(out, "stdout.log"), "utf8") : "";
const stderr = fs.existsSync(path.join(out, "stderr.log")) ? fs.readFileSync(path.join(out, "stderr.log"), "utf8") : "";
const resultLine = stdout.match(/lease_result:([^\r\n]+)/)?.[1];
const report = resultLine ? JSON.parse(resultLine) : null;
const evidence = {bindingProfile, testProbes, nativeDestroyBoundary, dllSha256: hash(artifact.artifactPath), hostSha256: hash(host), hostProvenance:hostAdmission.commonHostProvenance, runtimeProvenance:fresh.provenance, controllerExitCode: child.status, report, stderr, formalBenchmark: false, timingCollected: false};
write(path.join(out, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log("invocation-lease-native-free-evidence: " + path.join(out, "evidence.json"));
assert.equal(child.status, 0, child.stderr || stderr);
const controller = JSON.parse(child.stdout.trim());
assert.equal(controller.exitCode, 0, resultLine || stderr);
assert.ok(report, stdout);
assert.equal(report.result.ok, true, JSON.stringify(report));
const diagnostic = stdout + stderr;
const reportedErrors = diagnostic.match(/^(?:ERROR:|SCRIPT ERROR:)[^\r\n]*/gmu) || [];
if (nativeDestroyBoundary) {
  assert.deepEqual(reportedErrors, []);
} else {
  // Official Godot reports synchronous deletion of the signal emitter here.
  assert.equal(reportedErrors.length, 1, reportedErrors.join("\n"));
  assert.match(reportedErrors[0], /^ERROR: Object '<Object#\d+>' was freed or unreferenced while a signal is being emitted from it\. Try connecting to the signal using 'CONNECT_DEFERRED' flag, or use queue_free\(\) to free the object \(if this object is a Node\) to avoid this error and potential crashes\.$/u);
}
assert.doesNotMatch(diagnostic, /ObjectDB instances leaked|Resources still in use/u);
const teardownArena = report.teardown.quickjs.typedObjectArena;
assert.equal(teardownArena.activeRecordCount, 0);
assert.equal(teardownArena.pendingNativeDestroyCount, 0);
assert.equal(teardownArena.pendingGcReleaseCount, 0);
assert.equal(teardownArena.pendingRefTransitionCount, 0);
assert.equal(teardownArena.engineObjectHostLiveBindingCount, 0);
// Speed teardown checks every record's invocation lease and all turn pins
// before it can close the session. Probes also expose the outstanding pins.
assert.equal(teardownArena.teardownCompleted, true);
assert.equal(teardownArena.sessionStarted, false);
if (testProbes) assert.equal(teardownArena.receiverTurnPinCount, 0);
if (nativeDestroyBoundary) {
  assert.equal(report.result.staleRejected, 1024);
  assert.equal(report.result.retainedRejected, 1152);
  assert.equal(report.result.freshWorks, true);
  assert.equal(report.result.cycles, 128);
  assert.equal(report.result.childrenPerCycle, 8);
  const completedCycles = [0, 1, 32, 64, 128, 128];
  assert.deepEqual(report.captures.map(capture => capture.label), [
    "before", "after-cycle-0", "after-cycle-31", "after-cycle-63", "after-cycle-127", "after",
  ]);
  const before = report.captures[0].counts;
  const slotsPerPage = before.recordCapacity / before.pageCount;
  assert.ok(Number.isSafeInteger(slotsPerPage) && slotsPerPage > 0);
  assert.equal(before.pendingNativeDestroyCount, 0);
  for (let index = 1; index < report.captures.length; ++index) {
    const { label, counts } = report.captures[index];
    const pending = counts.pendingNativeDestroyCount;
    const drained = counts.nativeDestroyDrainCount - before.nativeDestroyDrainCount;
    assert.equal(counts.nodeStateJournalActiveTurnDepth, 1, label);
    // A small dead tail may reach the safepoint. The retained wrappers above
    // must already reject calls, and at most one extra record page is needed.
    assert.ok(Number.isSafeInteger(pending) && pending >= 0 && pending < slotsPerPage, label);
    assert.equal(counts.activeRecordCount - before.activeRecordCount, pending, label);
    assert.equal(drained + pending, completedCycles[index] * report.result.childrenPerCycle, label);
    assert.ok(counts.recordCapacity <= before.recordCapacity + slotsPerPage, label);
    assert.ok(counts.recordAllocationCount <= counts.recordCapacity, label);
  }
  assert.equal(report.health.quickjs.typedObjectArena.nativeDestroyDrainCount - before.nativeDestroyDrainCount, 1024);
  assert.equal(report.health.quickjs.typedObjectArena.pendingNativeDestroyCount, 0);
  console.log(JSON.stringify({passed:true,bindingProfile,testProbes,nativeDestroyBoundary,out}));
  process.exit(0);
}
assert.equal(report.result.callbackCount, 1);
assert.equal(report.result.callbackError, "");
assert.equal(report.result.outerError, "");
assert.equal(report.result.accessErrorCode, "JSB_OBJECT_DISPOSED");
console.log(JSON.stringify({passed: true, bindingProfile, testProbes, out}));
