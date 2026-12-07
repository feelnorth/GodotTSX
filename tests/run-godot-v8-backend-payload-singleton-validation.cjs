#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const generatedChecks = path.join(root, ".generated-checks");
const runRoot = path.join(
  generatedChecks,
  "v8-backend-payload-singleton-runs",
  `${process.pid}-${Date.now()}`,
);
const projectDir = path.join(runRoot, "project");
const sourceDir = path.join(runRoot, "source");
const bundleDir = path.join(projectDir, "bundle");
const releaseDll = path.join(
  root,
  "godot-js-bridge-demo",
  "addons",
  "godottsx_runtime",
  "bin",
  "windows",
  "release-v8",
  "godottsx_runtime.dll",
);
const engineProvenancePath = path.join(
  generatedChecks,
  "engine-typed-host-build",
  "windows-editor.provenance.json",
);

const releaseFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: releaseDll,
  artifactLabel: "windows-release-v8",
  requireProvenance: true,
  expectedBuild: createWindowsV8BuildDescriptor(),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
assert.ok(fs.existsSync(engineProvenancePath), "缺少 Windows Engine Object Host 来源证明。");
const engineProvenance = JSON.parse(fs.readFileSync(engineProvenancePath, "utf8"));
const releaseProvenance = JSON.parse(
  fs.readFileSync(releaseFreshness.provenance.provenancePath, "utf8"),
);
const godot = resolveCustomGodotExecutable();
assert.equal(engineProvenance.godotSourceHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
assert.equal(engineProvenance.customModule, "native/godottsx_engine_typed_host");
assert.equal(engineProvenance.artifactSha256, sha256(godot));
assert.equal(
  engineProvenance.engineObjectHostAbiSha256,
  releaseProvenance.engineObjectHostAbiSha256,
);

resetDirectory(runRoot, generatedChecks);
fs.mkdirSync(sourceDir, { recursive: true });
fs.mkdirSync(bundleDir, { recursive: true });

try {
  fs.writeFileSync(path.join(sourceDir, "entry.js"), entrySource(), "utf8");
  const resources = buildMiniGameJsResources({ root, sourceDir, outputDir: bundleDir }).resources;
  fs.writeFileSync(path.join(bundleDir, "godottsx.bundle.json"), `${JSON.stringify({
    name: "task7-v8-backend-payload-singleton",
    entry: "entry.js",
    modules: resources,
    runtimeContract: "godottsx-jsenv-v1",
  }, null, 2)}\n`, "utf8");

  prepareProject(projectDir, releaseDll);
  const headlessPath = path.join(projectDir, "tests", "headless_v8_backend_payload_singleton_validation.gd");
  fs.mkdirSync(path.dirname(headlessPath), { recursive: true });
  fs.writeFileSync(headlessPath, headlessSource(), "utf8");

  const run = runGodot(godot, projectDir, "res://tests/headless_v8_backend_payload_singleton_validation.gd", [
    "res://bundle/godottsx.bundle.json",
  ]);
  assert.equal(run.status, 0, run.output);
  assert.doesNotMatch(run.output, /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/);
  const report = parseMarker(run.output, "task7_backend_payload_singleton_report:");
  assert.equal(report.ok, true);
  assert.equal(report.events.length, 3);
  for (const [index, event] of report.events.entries()) {
    assert.equal(event.dispatchIndex, index + 1);
    assert.equal(event.hostHasGetMeta, true);
    assert.equal(event.sameHostIdentity, true);
    assert.equal(event.seed, 41);
    assert.ok(event.ticksUsec > 0);
  }
  assert.ok(report.events[1].ticksUsec >= report.events[0].ticksUsec);
  assert.equal(report.events[2].ticksUsec >= report.events[1].ticksUsec, true);
  assert.equal(report.transportHandlesAreDistinct, true);
  assert.equal(report.handleStatsAfterRegistration.activeHandleCount, 3);
  assert.equal(report.handleStatsAfterRegistration.totalHandleLeaseCount, 3);
  assert.equal(report.handleStatsAfterRegistration.handleAllocationExhausted, false);
  assert.equal(report.handleLeaseSnapshots.length, 3);
  for (const snapshot of report.handleLeaseSnapshots) {
    assert.equal(snapshot.activeHandleCount, 3);
    assert.equal(snapshot.totalHandleLeaseCount, 5);
  }
  assert.equal(report.handleStatsAfterDispose.activeHandleCount, 0);
  assert.equal(report.handleStatsAfterDispose.totalHandleLeaseCount, 0);
  assert.equal(report.refCountBaselineRestored, true);
  assert.ok(report.arenaAfter.runtimeId > 0);
  assert.equal(report.arenaAfter.lifetimeBackend, "engine-object-host-v1");
  assert.equal(report.teardown.activeRecordCount, 0);
  assert.equal(report.teardown.pendingGcReleaseCount, 0);
  console.log("Godot Windows V8 backend payload singleton validation completed.");
} finally {
  removeGeneratedDirectory(runRoot, generatedChecks);
}

function entrySource() {
  return [
    '"use strict";',
    'const sdk = require("./godottsx/index.js");',
    "new sdk.GodotTypedApi();",
    "class Task7BackendPayloadSingleton {",
    " constructor() {",
    "  this.dispatchCount = 0;",
    "  this.firstHost = undefined;",
    " }",
    " update(context) {",
    "  const host = context.object;",
    "  this.dispatchCount += 1;",
    "  const sameHostIdentity = this.firstHost === undefined || this.firstHost === host;",
    "  if (this.firstHost === undefined) this.firstHost = host;",
    '  const seed = Number(host.getMeta("task7_singleton_seed"));',
    "  const ticksUsec = Number(sdk.Time.getTicksUsec());",
    "  const event = {",
    "   dispatchIndex: this.dispatchCount,",
    '   hostHasGetMeta: typeof host?.getMeta === "function",',
    "   sameHostIdentity,",
    "   seed,",
    "   ticksUsec,",
    "  };",
    "  this.firstHost = undefined;",
    '  console.log("task7_backend_payload_singleton_event:" + JSON.stringify(event));',
    "  return event;",
    " }",
    "}",
    "globalThis.Task7BackendPayloadSingleton = Task7BackendPayloadSingleton;",
    "",
  ].join("\n");
}

function headlessSource() {
  return `extends SceneTree

var _failures: Array[String] = []


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var args := OS.get_cmdline_user_args()
	if args.size() < 1:
		_fail("manifest_argument_missing", args)
		_finish({}, null, null)
		return

	var runtime := GodotTSXRuntime.new()
	root.add_child(runtime)
	runtime.initialize_runtime({
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "task7-v8-backend-payload-singleton",
	})
	var host := Node.new()
	host.name = "Task7BackendPayloadSingletonHost"
	host.set_meta("task7_singleton_seed", 41)
	root.add_child(host)
	var retained_resource := Resource.new()
	var resource_reference_baseline := retained_resource.get_reference_count()

	var registration: Dictionary = runtime.register_external_object("task7_singleton_host", host, "Node")
	var host_ref: Dictionary = registration.get("value", {})
	if registration.get("ok", false) != true or host_ref.get("__godottsxBackendTypedObjectRef", false) != true:
		_fail("external_object_registration", registration)
	var resource_registration: Dictionary = runtime.register_external_object("task7_singleton_resource", retained_resource, "Resource")
	var resource_ref: Dictionary = resource_registration.get("value", {})
	if resource_registration.get("ok", false) != true or resource_ref.get("__godottsxBackendTypedObjectRef", false) != true:
		_fail("resource_registration", resource_registration)
	var repeated_resource_registration: Dictionary = runtime.register_external_object("task7_singleton_resource_again", retained_resource, "Resource")
	var repeated_resource_ref: Dictionary = repeated_resource_registration.get("value", {})
	var transport_handles_are_distinct := (
		int(resource_ref.get("typedObjectHandle", 0)) > 0 and
		int(repeated_resource_ref.get("typedObjectHandle", 0)) > 0 and
		int(resource_ref.get("typedObjectHandle", 0)) != int(repeated_resource_ref.get("typedObjectHandle", -1))
	)
	if not transport_handles_are_distinct:
		_fail("typed_handle_transport_reused", [resource_ref, repeated_resource_ref])
	var handle_stats_after_registration: Dictionary = _handle_stats(runtime)

	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": String(args[0]),
		"runtimePlatform": "windows",
		"requestedEngine": "v8",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "task7-v8-backend-payload-singleton",
	})
	if load_result.get("ok", false) != true:
		_fail("bundle_load", load_result)

	var payload := {
		"handle": "task7_backend_payload_singleton",
		"className": "Task7BackendPayloadSingleton",
		"sourcePath": "res://bundle/entry.js",
		"nodePath": String(host.get_path()),
		"object": host_ref,
		"resource": resource_ref,
	}
	var register_result: Dictionary = runtime.register_ts_instance(payload)
	if register_result.get("ok", false) != true:
		_fail("instance_register", register_result)

	var handle_lease_snapshots: Array = []
	for dispatch_index in range(3):
		var dispatch_result: Dictionary = runtime.call_ts_instance("godot.behaviour.update", payload)
		if dispatch_result.get("ok", false) != true:
			_fail("dispatch_%d" % [dispatch_index + 1], dispatch_result)
		runtime.run_runtime_gc()
		runtime.run_runtime_gc()
		runtime.run_runtime_gc()
		handle_lease_snapshots.push_back(_handle_stats(runtime))

	var events: Array = []
	for raw_entry in runtime.get_recent_console_entries():
		var message := String(raw_entry.get("message", ""))
		if message.begins_with("task7_backend_payload_singleton_event:"):
			var parsed = JSON.parse_string(message.trim_prefix("task7_backend_payload_singleton_event:"))
			if typeof(parsed) == TYPE_DICTIONARY:
				events.push_back(parsed)
	if events.size() != 3:
		_fail("event_count", runtime.get_recent_console_entries())

	var arena_after: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("typedObjectArena", {})
	runtime.dispose_runtime()
	var handle_stats_after_dispose: Dictionary = _handle_stats(runtime)
	var ref_count_baseline_restored := retained_resource.get_reference_count() == resource_reference_baseline
	if not ref_count_baseline_restored:
		_fail("resource_reference_baseline", [resource_reference_baseline, retained_resource.get_reference_count()])
	var teardown: Dictionary = runtime.get_runtime_health().get("lastBackendSessionTeardown", {}).get("typedObjectArenaAfter", {})
	_finish({
		"ok": _failures.is_empty(),
		"events": events,
		"transportHandlesAreDistinct": transport_handles_are_distinct,
		"handleStatsAfterRegistration": handle_stats_after_registration,
		"handleLeaseSnapshots": handle_lease_snapshots,
		"handleStatsAfterDispose": handle_stats_after_dispose,
		"refCountBaselineRestored": ref_count_baseline_restored,
		"arenaAfter": arena_after,
		"teardown": teardown,
		"failures": _failures,
	}, runtime, host)


func _handle_stats(runtime: GodotTSXRuntime) -> Dictionary:
	var report: Dictionary = runtime.get_methodbind_ptrcall_report()
	return {
		"activeHandleCount": int(report.get("activeHandleCount", -1)),
		"totalHandleLeaseCount": int(report.get("totalHandleLeaseCount", -1)),
		"handleAllocationExhausted": bool(report.get("handleAllocationExhausted", true)),
	}


func _fail(code: String, detail: Variant) -> void:
	_failures.push_back("%s:%s" % [code, JSON.stringify(detail)])


func _finish(report: Dictionary, runtime: GodotTSXRuntime, host: Node) -> void:
	print("task7_backend_payload_singleton_report:%s" % JSON.stringify(report))
	if runtime != null:
		root.remove_child(runtime)
		runtime.free()
	if host != null:
		root.remove_child(host)
		host.free()
	quit(0 if _failures.is_empty() and bool(report.get("ok", false)) else 1)
`;
}

function prepareProject(targetDir, sourceDll) {
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(
    path.join(targetDir, "project.godot"),
    'config_version=5\n\n[application]\nconfig/name="Task 7 Backend Payload Singleton"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n',
    "utf8",
  );
  const extensionPath = path.join(targetDir, "addons", "godottsx_runtime", "godottsx_runtime.gdextension");
  const loadedDll = path.join(targetDir, "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll");
  const extensionList = path.join(targetDir, ".godot", "extension_list.cfg");
  for (const filePath of [extensionPath, loadedDll, extensionList]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  fs.writeFileSync(
    extensionPath,
    '[configuration]\nentry_symbol = "godottsx_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\nwindows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\n',
    "utf8",
  );
  fs.writeFileSync(extensionList, "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n", "utf8");
  fs.copyFileSync(sourceDll, loadedDll);
}

function runGodot(executable, targetDir, scriptPath, userArgs) {
  const userHome = path.join(targetDir, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const args = ["--headless", "--path", targetDir, "--script", scriptPath, "--quit-after", "300", "--", ...userArgs];
  const run = spawnSync(executable, args, {
    cwd: root,
    env: { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") },
    encoding: "utf8",
    timeout: 300000,
    windowsHide: true,
  });
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.error) throw run.error;
  return { status: run.status, output };
}

function resolveCustomGodotExecutable() {
  const candidates = [
    process.env.GODOTTSX_ENGINE_TYPED_HOST_GODOT_BIN,
    path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.editor.x86_64.exe"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(found, "Windows V8 lifecycle 验证只接受已构建的自定义 Engine Object Host。");
  return path.resolve(found);
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function parseMarker(output, marker) {
  const line = output.split(/\r?\n/).find(entry => entry.startsWith(marker));
  assert.ok(line, `Missing runtime marker: ${marker}`);
  return JSON.parse(line.slice(marker.length));
}

function resetDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`));
  fs.rmSync(resolvedTarget, { recursive: true, force: true });
  fs.mkdirSync(resolvedTarget, { recursive: true });
}

function removeGeneratedDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`));
  fs.rmSync(resolvedTarget, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
