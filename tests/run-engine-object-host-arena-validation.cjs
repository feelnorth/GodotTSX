#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const generatedChecks = path.join(root, ".generated-checks");
const runRoot = path.join(
  generatedChecks,
  "engine-object-host-arena-runs",
  `${process.pid}-${Date.now()}`,
);
const projectDir = path.join(runRoot, "project");
const evidenceDir = path.join(generatedChecks, "engine-object-host-arena");
const testProbeDll = path.join(
  generatedChecks,
  "native-runtime-test-probes",
  "windows",
  "release-v8-test-probes",
  "jsbradge_runtime.dll",
);
const releaseDll = path.join(
  root,
  "godot-js-bridge-demo",
  "addons",
  "jsbradge_runtime",
  "bin",
  "windows",
  "release-v8",
  "jsbradge_runtime.dll",
);
const engineProvenancePath = path.join(
  generatedChecks,
  "engine-typed-host-build",
  "windows-editor.provenance.json",
);
const sdkRoot = path.join(root, "godot-js-bridge-demo", "native-js", "basketball");
const sdkModules = [
  "jsbradge/godot-typed-api.js",
  "jsbradge/godot-runtime-context.js",
  "jsbradge/godot-typed-internal.js",
  "jsbradge/generated/godot.typed.ids.js",
];

assert.deepEqual(process.argv.slice(2), [], "正式 Object Host runner 不接受运行时切换参数。");
assert.ok(fs.existsSync(testProbeDll), "Object Host test-probes DLL 不存在，请先构建 Windows test-probes。");
assert.ok(fs.existsSync(releaseDll), "正式 Windows V8 release DLL 不存在，请先构建正式产物。");
assert.ok(fs.existsSync(engineProvenancePath), "自定义 Godot Engine Host provenance 不存在。");
for (const modulePath of sdkModules) {
  assert.ok(fs.existsSync(path.join(sdkRoot, modulePath)), `typed SDK 模块不存在：${modulePath}`);
}

const testProbeFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: testProbeDll,
  artifactLabel: "windows-release-v8-test-probes",
  requireProvenance: true,
  expectedBuild: createWindowsV8BuildDescriptor({ testProbes: true }),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
const releaseFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: releaseDll,
  artifactLabel: "windows-release-v8",
  requireProvenance: true,
  expectedBuild: createWindowsV8BuildDescriptor(),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
assert.equal(testProbeFreshness.fresh, true);
assert.equal(testProbeFreshness.provenanceValid, true);
assert.equal(releaseFreshness.fresh, true);
assert.equal(releaseFreshness.provenanceValid, true);

const testProbeProvenance = JSON.parse(
  fs.readFileSync(testProbeFreshness.provenance.provenancePath, "utf8"),
);
const releaseProvenance = JSON.parse(
  fs.readFileSync(releaseFreshness.provenance.provenancePath, "utf8"),
);
const engineProvenance = JSON.parse(fs.readFileSync(engineProvenancePath, "utf8"));
const godot = resolveCustomGodotExecutable();
assert.equal(engineProvenance.godotSourceHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
assert.equal(engineProvenance.artifactSha256, fileEvidence(godot).sha256);
assert.equal(
  engineProvenance.engineObjectHostAbiSha256,
  testProbeProvenance.engineObjectHostAbiSha256,
);
assert.equal(
  engineProvenance.engineObjectHostAbiSha256,
  releaseProvenance.engineObjectHostAbiSha256,
);
assert.equal(testProbeProvenance.build.lifetimeBackend, "engine-object-host-v1");
assert.equal(releaseProvenance.build.lifetimeBackend, "engine-object-host-v1");

resetDirectory(runRoot, generatedChecks);
fs.mkdirSync(evidenceDir, { recursive: true });
let loadedDll;
let run;
let report;
try {
  loadedDll = prepareProject(projectDir, testProbeDll);
  run = runGodot(
    godot,
    projectDir,
    "res://tests/headless_engine_object_host_arena.gd",
  );
  assert.equal(run.status, 0, run.output);
  assert.doesNotMatch(
    run.output,
    /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:|ERROR:/u,
    "正式 Object Host arena fixture 出现泄漏或引擎错误。",
  );
  report = parseMarker(run.output, "engine_object_host_arena_report:");
  assert.equal(report.ok, true);
  assert.deepEqual(report.failures, []);
  for (const phase of ["first", "second"]) {
    const value = report[phase];
    assert.equal(value.ok, true, `${phase}.ok`);
    assert.equal(value.errorCode, "", `${phase}.errorCode`);
    assert.equal(value.lifetimeBackend, "engine-object-host-v1");
    for (const key of [
      "targetIdentitySame",
      "targetLookupSame",
      "targetWrapperStrong",
      "crossSessionIdentityIsolated",
      "oneTargetWrapperCreated",
      "objectHostBackendActive",
      "hostLiveOncePerSession",
      "nativeFreeQueuedForBoth",
      "externalNativeFreeConverged",
      "jsOwnedDestroyedOnce",
      "explicitDestroyUsedHostCallback",
      "generatedReturnExplicitFreeCommitted",
      "noRefTransitionEscaped",
      "refcountedInitiallyWeak",
      "refcountedStrongAfterReference",
      "refcountedWeakAfterDereference",
      "refcountedFinalReleaseConfirmed",
      "refcountedExplicitFreeRejected",
      "nodeInitiallyWeak",
      "nodeStrongAfterAttach",
      "nodeAttachedGcPreservedIdentity",
      "nodeAttachedExplicitFreeCommitted",
      "nodeOwnershipStable",
      "nodeWeakAfterDetach",
      "nodeDetachedGcDestroyed",
      "nodeExternalAttachRefresh",
      "nodeParentNativeDestroyConverged",
    ]) {
      assert.equal(value[key], true, `${phase}.${key}`);
    }
    assert.equal(value.nodeDetachedGcEvidence.childConverged, true, `${phase}.nodeDetachedGcEvidence.childConverged`);
    assert.equal(value.nodeDetachedGcEvidence.parentConverged, true, `${phase}.nodeDetachedGcEvidence.parentConverged`);
    assert.equal(value.after.engineObjectHostSessionOpen, true, `${phase}.after.engineObjectHostSessionOpen`);
    assert.equal(value.after.engineObjectHostLiveBindingCount, 0, `${phase}.after.engineObjectHostLiveBindingCount`);
    assert.equal(value.after.engineObjectHostCallbacksInFlight, 0, `${phase}.after.engineObjectHostCallbacksInFlight`);
    assert.equal(value.after.rejectedRefTransitionCount, 0, `${phase}.after.rejectedRefTransitionCount`);
  }

  const evidence = {
    kind: "jsbradge-engine-object-host-arena-validation-v1",
    status: "raw-object-refcounted-node-state-machine-correctness",
    formalRuntimePathSwitched: true,
    report,
    testProbeDll: fileEvidence(testProbeDll),
    releaseDll: fileEvidence(releaseDll),
    loadedDll: fileEvidence(loadedDll),
    testProbeProvenance,
    releaseProvenance,
    engineExecutable: fileEvidence(godot),
    engineProvenance,
    runner: fileEvidence(__filename),
    command: run.command,
    output: run.output,
  };
  assert.equal(evidence.loadedDll.sha256, evidence.testProbeDll.sha256);
  fs.writeFileSync(
    path.join(evidenceDir, "latest.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  console.log(`engine_object_host_arena_test_probe_dll_sha256:${evidence.testProbeDll.sha256}`);
  console.log(`engine_object_host_arena_release_dll_sha256:${evidence.releaseDll.sha256}`);
  console.log(`engine_object_host_arena_godot_sha256:${evidence.engineExecutable.sha256}`);
} finally {
  removeGeneratedDirectory(runRoot, generatedChecks);
}

console.log("Godot Windows Engine Object Host arena validation completed.");

function prepareProject(target, sourceDll) {
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, "project.godot"), minimalProjectFile(), "utf8");
  const extensionPath = path.join(target, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension");
  const loadedDll = path.join(
    target,
    "addons",
    "jsbradge_runtime",
    "bin",
    "windows",
    "release-v8",
    "jsbradge_runtime.dll",
  );
  const extensionList = path.join(target, ".godot", "extension_list.cfg");
  const fixturePath = path.join(target, "tests", "headless_engine_object_host_arena.gd");
  for (const filePath of [extensionPath, loadedDll, extensionList, fixturePath]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(extensionList, "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n", "utf8");
  fs.writeFileSync(fixturePath, objectHostFixtureSource(), "utf8");
  fs.copyFileSync(sourceDll, loadedDll);
  prepareTypedSdkBundle(target);
  return loadedDll;
}

function prepareTypedSdkBundle(target) {
  const bundleDir = path.join(target, "bundle");
  for (const modulePath of sdkModules) {
    const destination = path.join(bundleDir, modulePath);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(path.join(sdkRoot, modulePath), destination);
  }
  const entry = [
    '"use strict";',
    'require("./jsbradge/godot-typed-api.js");',
    'globalThis.__jsbradgeObjectHostHealth = function() {',
    '  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "__jsbradgeNativeValuePrototypesV1");',
    '  return { ok: !!descriptor && !!descriptor.value && typeof descriptor.value.Vector3 === "object" };',
    '};',
    "",
  ].join("\n");
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.writeFileSync(path.join(bundleDir, "entry.js"), entry, "utf8");
  fs.writeFileSync(
    path.join(bundleDir, "jsbradge.bundle.json"),
    `${JSON.stringify({
      name: "engine-object-host-arena",
      entry: "entry.js",
      healthCheckFunction: "__jsbradgeObjectHostHealth",
      modules: ["entry.js", ...sdkModules],
      runtimeContract: "jsbradge-jsenv-v1",
      supportedBackends: ["v8"],
    }, null, 2)}\n`,
    "utf8",
  );
}

function objectHostFixtureSource() {
  return `extends SceneTree

var failures: Array[String] = []
const MANIFEST := "res://bundle/jsbradge.bundle.json"

func _init() -> void:
  call_deferred("_run")

func _run() -> void:
  var first := _start_runtime("first")
  var second := _start_runtime("second")
  if first == null or second == null:
    _finish(first, second, {}, {})
    return
  var first_report: Dictionary = first.run_v8_typed_object_arena_probe(second)
  var second_report: Dictionary = second.run_v8_typed_object_arena_probe(first)
  _validate_report(first_report, "first")
  _validate_report(second_report, "second")
  _finish(first, second, first_report, second_report)

func _start_runtime(label: String) -> JsBradgeRuntime:
  var runtime := JsBradgeRuntime.new()
  runtime.name = "EngineObjectHostArena_%s" % label
  root.add_child(runtime)
  runtime.initialize_runtime({
    "requestedEngine": "v8",
    "runtimePlatform": "windows",
    "dispatcherBackend": "native-typed-binding",
    "bundleName": "engine-object-host-arena-%s" % label,
  })
  var engine_health: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  if not bool(engine_health.get("initialized", false)) or String(engine_health.get("engine", "")) != "v8":
    failures.append("%s.initialize" % label)
    return null
  var loaded: Dictionary = runtime.load_bundle_manifest({
    "manifestPath": MANIFEST,
    "runtimePlatform": "windows",
    "requestedEngine": "v8",
    "dispatcherBackend": "native-typed-binding",
    "bundleName": "engine-object-host-arena-sdk-%s" % label,
  })
  if loaded.get("ok", false) != true or loaded.get("healthCheck", {}).get("ok", false) != true:
    failures.append("%s.bundle" % label)
    return null
  return runtime

func _validate_report(report: Dictionary, label: String) -> void:
  if report.get("ok", false) != true:
    failures.append("%s.ok" % label)
  if String(report.get("lifetimeBackend", "")) != "engine-object-host-v1":
    failures.append("%s.backend" % label)
  for key in [
    "targetIdentitySame",
    "targetLookupSame",
    "targetWrapperStrong",
    "crossSessionIdentityIsolated",
    "oneTargetWrapperCreated",
    "objectHostBackendActive",
    "hostLiveOncePerSession",
    "nativeFreeQueuedForBoth",
    "externalNativeFreeConverged",
    "jsOwnedDestroyedOnce",
    "explicitDestroyUsedHostCallback",
    "generatedReturnExplicitFreeCommitted",
    "noRefTransitionEscaped",
    "refcountedInitiallyWeak",
    "refcountedStrongAfterReference",
    "refcountedWeakAfterDereference",
    "refcountedFinalReleaseConfirmed",
    "refcountedExplicitFreeRejected",
    "nodeInitiallyWeak",
    "nodeStrongAfterAttach",
    "nodeAttachedGcPreservedIdentity",
    "nodeAttachedExplicitFreeCommitted",
    "nodeOwnershipStable",
    "nodeWeakAfterDetach",
    "nodeDetachedGcDestroyed",
    "nodeExternalAttachRefresh",
    "nodeParentNativeDestroyConverged",
  ]:
    if report.get(key, false) != true:
      failures.append("%s.%s" % [label, key])

func _finish(first: JsBradgeRuntime, second: JsBradgeRuntime, first_report: Dictionary, second_report: Dictionary) -> void:
  var result := {
    "ok": failures.is_empty(),
    "failures": failures,
    "first": first_report,
    "second": second_report,
  }
  if first != null:
    first.dispose_runtime()
    root.remove_child(first)
    first.free()
  if second != null:
    second.dispose_runtime()
    root.remove_child(second)
    second.free()
  print("engine_object_host_arena_report:%s" % JSON.stringify(result))
  quit(0 if failures.is_empty() else 1)
`;
}

function runGodot(executable, target, scriptPath) {
  const userHome = path.join(target, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const args = ["--headless", "--path", target, "--script", scriptPath, "--quit-after", "600"];
  const result = spawnSync(executable, args, {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    },
    encoding: "utf8",
    timeout: 600000,
    windowsHide: true,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  return {
    status: result.status,
    output,
    command: {
      executable: normalizePath(executable),
      args: args.map(normalizePath),
    },
  };
}

function resolveCustomGodotExecutable() {
  const candidates = [
    process.env.JSBRADGE_ENGINE_TYPED_HOST_GODOT_BIN,
    path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.editor.x86_64.exe"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(found, "正式 Object Host 验证只接受已构建的 Windows 自定义 Godot Engine Host。");
  return path.resolve(found);
}

function minimalProjectFile() {
  return 'config_version=5\n\n[application]\nconfig/name="Engine Object Host Arena"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n';
}

function minimalGdextensionFile() {
  return '[configuration]\nentry_symbol = "jsbradge_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\nwindows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\n';
}

function parseMarker(output, marker) {
  const line = output.split(/\r?\n/u).find(entry => entry.startsWith(marker));
  assert.ok(line, `缺少运行时标记：${marker}`);
  return JSON.parse(line.slice(marker.length));
}

function fileEvidence(filePath) {
  const absolutePath = path.resolve(filePath);
  const stat = fs.statSync(absolutePath);
  return {
    path: normalizePath(path.relative(root, absolutePath)),
    bytes: stat.size,
    sha256: crypto.createHash("sha256").update(fs.readFileSync(absolutePath)).digest("hex"),
    mtimeUtc: stat.mtime.toISOString(),
  };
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
  fs.rmSync(resolvedTarget, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 100,
  });
}

function normalizePath(value) {
  return String(value).replace(/\\/g, "/");
}
