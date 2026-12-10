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
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const generatedChecks = path.join(root, ".generated-checks");
const profileArguments = process.argv.slice(2);
assert.ok(profileArguments.length <= 2 && new Set(profileArguments).size === profileArguments.length &&
  profileArguments.every(value => /^--binding-profile=(?:compact|speed)$/.test(value) || value === "--common-host"),
  "Object Host runner 只允许选择已编译 binding profile 与经来源验证的共同 Host，不接受运行时后端切换。");
assert.ok(profileArguments.filter(value => value.startsWith("--binding-profile=")).length <= 1);
const bindingProfile = profileArguments.find(value => value.startsWith("--binding-profile="))?.slice("--binding-profile=".length) || "compact";
const commonHostRequested = profileArguments.includes("--common-host");
const defaultOfficialGodotPath = path.join(
  root,
  ".tools",
  "godot-standard-4.6.2",
  "Godot_v4.6.2-stable_win64.exe",
);
const selectedOfficialGodotBin = process.env.GODOTTSX_OFFICIAL_GODOT_BIN
  ? path.resolve(root, process.env.GODOTTSX_OFFICIAL_GODOT_BIN)
  : !commonHostRequested && fs.existsSync(defaultOfficialGodotPath)
  ? defaultOfficialGodotPath
  : null;
const officialHostRequested = Boolean(selectedOfficialGodotBin);
const expectedLifetimeBackend = officialHostRequested ? "public-gdextension-v1" : "engine-object-host-v1";
assert.ok(!commonHostRequested || bindingProfile === "speed", "共同 Host arena 验证当前只接受活动 speed 产物。");
const testProbeArtifact = windowsV8RuntimeArtifactDefinition(root, { testProbes: true, bindingProfile });
const releaseArtifact = windowsV8RuntimeArtifactDefinition(root, { bindingProfile });
const runRoot = path.join(
  generatedChecks,
  "engine-object-host-arena-runs",
  `${process.pid}-${Date.now()}`,
);
const projectDir = path.join(runRoot, "project");
const evidenceDir = path.join(generatedChecks, "engine-object-host-arena", ...(bindingProfile === "speed" ? ["speed"] : []));
const testProbeDll = testProbeArtifact.artifactPath;
const releaseDll = releaseArtifact.artifactPath;
const engineProvenancePath = path.join(
  generatedChecks,
  "engine-typed-host-build",
  "windows-editor.provenance.json",
);
const sdkRoot = path.join(root, "godot-js-bridge-demo", "native-js", "basketball");
const sdkModules = [
  "godottsx/godot-typed-api.js",
  "godottsx/godot-runtime-context.js",
  "godottsx/godot-typed-internal.js",
  "godottsx/generated/godot.typed.ids.js",
];

assert.ok(fs.existsSync(testProbeDll), "Object Host test-probes DLL 不存在，请先构建 Windows test-probes。");
assert.ok(fs.existsSync(releaseDll), "正式 Windows V8 release DLL 不存在，请先构建正式产物。");
assert.ok(officialHostRequested || commonHostRequested || fs.existsSync(engineProvenancePath), "自定义 Godot Engine Host provenance 不存在。");
for (const modulePath of sdkModules) {
  assert.ok(fs.existsSync(path.join(sdkRoot, modulePath)), `typed SDK 模块不存在：${modulePath}`);
}

const testProbeFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: testProbeDll,
  artifactLabel: testProbeArtifact.artifactLabel,
  requireProvenance: true,
  expectedBuild: testProbeArtifact.build,
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
const releaseFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: releaseDll,
  artifactLabel: releaseArtifact.artifactLabel,
  requireProvenance: true,
  expectedBuild: releaseArtifact.build,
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
const commonHostAdmission = officialHostRequested
  ? require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost(selectedOfficialGodotBin)
  : commonHostRequested
  ? require("./helpers/v8-current-shared-host.cjs").inspectCurrentSpeedSharedHost()
  : null;
const engineProvenance = commonHostAdmission?.commonHostProvenance || JSON.parse(fs.readFileSync(engineProvenancePath, "utf8"));
const godot = commonHostAdmission?.commonHost.realPath || resolveCustomGodotExecutable();
assert.equal(engineProvenance.artifactSha256, fileEvidence(godot).sha256);
if (!officialHostRequested) {
assert.equal(engineProvenance.godotSourceHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
assert.equal(
  engineProvenance.engineObjectHostAbiSha256,
  testProbeProvenance.engineObjectHostAbiSha256,
);
assert.equal(
  engineProvenance.engineObjectHostAbiSha256,
  releaseProvenance.engineObjectHostAbiSha256,
);
}
assert.equal(testProbeProvenance.engineObjectHostAbiSha256, releaseProvenance.engineObjectHostAbiSha256);
assert.equal(testProbeProvenance.build.lifetimeBackend, expectedLifetimeBackend);
assert.equal(releaseProvenance.build.lifetimeBackend, expectedLifetimeBackend);

assert.ok(!fs.existsSync(runRoot), "拒绝覆盖已经存在的 Object Host arena 证据目录。");
fs.mkdirSync(runRoot, { recursive: true });
fs.mkdirSync(evidenceDir, { recursive: true });
let loadedDll;
let run;
let report;
let validationSucceeded = false;
try {
  loadedDll = prepareProject(projectDir, testProbeDll);
  run = runGodot(
    godot,
    projectDir,
    "res://tests/headless_engine_object_host_arena.gd",
  );
  // 先保存本次进程与产物身份，再判定。崩溃、缺标记和断言失败都不能丢现场。
  persistRunEvidence("observed");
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
    assert.equal(value.lifetimeBackend, expectedLifetimeBackend);
    for (const key of [
      "targetIdentitySame",
      "targetLookupSame",
      "targetWrapperStrong",
      "crossSessionIdentityIsolated",
      "stringNameCacheSameHandleHit",
      "stringNameCacheHashCollisionSafe",
      "stringNameCacheLruBounded",
      "stringNameCacheClearZeroResidual",
      "oneTargetWrapperCreated",
      "objectHostBackendActive",
      "hostLiveOncePerSession",
      "nativeFreeQueuedForBoth",
      "nativeFreeIdentityErasedBeforeDrain",
      "identityPublicationFailureTransactional",
      "nativeRefReturnFailureReleased",
      "externalNativeFreeConverged",
      "jsOwnedDestroyedOnce",
      "explicitDestroyUsedHostCallback",
      "generatedReturnExplicitFreeCommitted",
      "noRefTransitionEscaped",
      "refcountedInitiallyWeak",
      "refcountedStrongBeforeDrain",
      "refcountedBookkeepingDeferred",
      "refcountedDemotionDeferred",
      "refGcBeforeLateReference",
      "refLateReferenceReleasedOnce",
      "refLateReferenceColdIdentity",
      "refLateReferenceFinalRelease",
      "refRetirementCasesPassed",
      "refNoticeReorderingObserved",
      "refNoticeGcPreserved",
      "refNoticeStateReconciled",
      "refNoticeFinalRelease",
      "refNoticeBoundaryCasesPassed",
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
      "callableFactoryInstalled",
      "callableFactoryReturnsNativeCallable",
      "callableFactoryCallableCopiesPreserved",
      "callableFactoryWrapperDisposesSafely",
    ]) {
      assert.equal(value[key], true, `${phase}.${key}`);
    }
    assert.equal(value.callableFactoryBoundary.ok, true, `${phase}.callableFactoryBoundary`);
    assert.equal(value.callableFactoryBoundary.checks, 8);
    assert.deepEqual(value.callableFactoryBoundary.failures, []);
    assert.equal(value.callableFactoryBoundary.timingCollected, false);
    assert.equal(value.callableFactoryBoundary.generationCaseIsGuardMutation, true);
    assert.equal(value.nodeDetachedGcEvidence.childConverged, true, `${phase}.nodeDetachedGcEvidence.childConverged`);
    assert.equal(value.nodeDetachedGcEvidence.parentConverged, true, `${phase}.nodeDetachedGcEvidence.parentConverged`);
    assert.equal(value.after.engineObjectHostSessionOpen, true, `${phase}.after.engineObjectHostSessionOpen`);
    assert.equal(value.after.engineObjectHostLiveBindingCount, 0, `${phase}.after.engineObjectHostLiveBindingCount`);
    assert.equal(value.after.engineObjectHostCallbacksInFlight, 0, `${phase}.after.engineObjectHostCallbacksInFlight`);
    assert.equal(value.after.rejectedRefTransitionCount, 0, `${phase}.after.rejectedRefTransitionCount`);
    assert.equal(value.nativeKernelSelfTest.ok, true, `${phase}.nativeKernelSelfTest.ok`);
    assert.deepEqual(value.nativeKernelSelfTest.failures, []);
    assert.equal(value.nativeKernelSelfTest.returnKindsChecked, 41);
    assert.equal(value.nativeKernelSelfTest.inputKindsChecked, 25);
    assert.equal(value.nativeKernelSelfTest.nativePtrcallExecuted, false);
    assert.equal(value.nativeKernelSelfTest.timingCollected, false);
    assert.equal(value.validationPhaseSelfTest.ok, true);
    assert.equal(value.trustedCallBoundarySelfTest.available, bindingProfile === "speed");
    assert.equal(value.trustedCallBoundarySelfTest.ok, true);
    if (bindingProfile === "speed") {
      assert.equal(value.trustedCallBoundarySelfTest.checks, 23);
      assert.equal(value.trustedCallBoundarySelfTest.addressProofBytes, 32);
      assert.deepEqual(value.trustedCallBoundarySelfTest.failures, []);
      assert.equal(value.trustedCallBoundarySelfTest.pageGrowthExecuted, true);
      assert.equal(value.trustedCallBoundarySelfTest.generationCaseIsGuardMutation, true);
      assert.equal(value.trustedCallBoundarySelfTest.timingCollected, false);
    }
    assert.equal(value.stringInputSelfTest.ok, true);
    assert.deepEqual(value.stringInputSelfTest.failures, []);
    assert.equal(value.stringInputSelfTest.cases, 33);
    assert.equal(value.stringInputSelfTest.eligibleCases, 18);
    assert.equal(value.stringInputSelfTest.coercionCases, 2);
    assert.equal(value.stringInputSelfTest.directInputs, bindingProfile === "speed" ? 72 : 0);
    assert.equal(value.stringInputSelfTest.legacyInputs, bindingProfile === "speed" ? 60 : 132);
    assert.equal(value.stringInputSelfTest.timingCollected, false);
    assert.deepEqual(value.validationPhaseSelfTest.failures, []);
    // Original 40 speed checks plus seven indexed-Data checks; compact unchanged.
    assert.equal(value.validationPhaseSelfTest.checks, bindingProfile === "speed" ? 47 : 22);
    assert.equal(value.methodEntryViewSizeBytes, bindingProfile === "speed" ? 40 : 0);
    assert.equal(value.validationPhaseSelfTest.timingCollected, false);
    const storage = value.nativeKernelSelfTest.nativeCallStorageSelfTest;
    assert.equal(value.nativeKernelSelfTest.nativeCallProfile, bindingProfile, phase + ".nativeCallProfile");
    assert.equal(value.nativeKernelSelfTest.nativeSpeedMappingValid, true, phase + ".nativeSpeedMappingValid");
    const nativeManifest = JSON.parse(fs.readFileSync(path.join(root, "native/godottsx_runtime/generated/godot-native-method-routes.manifest.json"), "utf8"));
    assert.equal(value.nativeKernelSelfTest.nativeSpeedSignatureCount,
      bindingProfile === "speed" ? nativeManifest.signatureCount : 0, phase + ".nativeSpeedSignatureCount");
    assert.ok(storage, phase + ".nativeCallStorageSelfTest 必须由真实 DLL 返回。");
    assert.equal(storage.ok, true, phase + ".nativeCallStorageSelfTest.ok");
    assert.deepEqual(storage.constructedCounts, [0, 1, 3, 16]);
    assert.equal(storage.alignment, 64);
    assert.equal(storage.partialConstructionRollback, true);
  }

  const evidence = persistRunEvidence("passed");
  assert.equal(evidence.loadedDll.sha256, evidence.testProbeDll.sha256);
  fs.writeFileSync(
    path.join(evidenceDir, "latest.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  console.log(`engine_object_host_arena_test_probe_dll_sha256:${evidence.testProbeDll.sha256}`);
  console.log(`engine_object_host_arena_release_dll_sha256:${evidence.releaseDll.sha256}`);
  console.log(`engine_object_host_arena_godot_sha256:${evidence.engineExecutable.sha256}`);
  validationSucceeded = true;
} catch (error) {
  try {
    persistRunEvidence("failed", error);
  } catch (evidenceError) {
    throw new AggregateError([error, evidenceError], "Object Host arena 验收失败，且失败证据写入未完成。");
  }
  throw error;
} finally {
  if (validationSucceeded) removeGeneratedDirectory(runRoot, generatedChecks);
}

console.log("Godot Windows Engine Object Host arena validation completed.");

function persistRunEvidence(validationStatus, error = null) {
  fs.mkdirSync(runRoot, { recursive: true });
  const evidence = {
    kind: "godottsx-engine-object-host-arena-validation-v1",
    status: "raw-object-refcounted-node-state-machine-correctness",
    validationStatus,
    timingClaim: null,
    formalRuntimePathSwitched: true,
    runRoot: normalizePath(path.relative(root, runRoot)),
    report: report || null,
    testProbeDll: fileEvidence(testProbeDll),
    releaseDll: fileEvidence(releaseDll),
    loadedDll: loadedDll && fs.existsSync(loadedDll) ? fileEvidence(loadedDll) : null,
    testProbeProvenance,
    releaseProvenance,
    engineExecutable: fileEvidence(godot),
    engineProvenance,
    commonHostSourceVerified: commonHostRequested && !officialHostRequested,
    officialGodotReleaseVerified: officialHostRequested,
    runner: fileEvidence(__filename),
    command: run?.command || null,
    exitStatus: run?.status ?? null,
    spawnError: run?.error || null,
    validationError: error ? { name: error.name, message: error.message, stack: error.stack } : null,
    output: run?.output || "",
  };
  fs.writeFileSync(path.join(runRoot, "stdout.log"), run?.stdout || "", "utf8");
  fs.writeFileSync(path.join(runRoot, "stderr.log"), run?.stderr || "", "utf8");
  fs.writeFileSync(path.join(runRoot, "output.log"), evidence.output, "utf8");
  const serialized = `${JSON.stringify(evidence, null, 2)}\n`;
  fs.writeFileSync(path.join(runRoot, "evidence.json"), serialized, "utf8");
  if (validationStatus === "failed") {
    fs.writeFileSync(path.join(runRoot, "failure-manifest.json"), serialized, "utf8");
    console.error(`Object Host arena 失败现场保留：${normalizePath(path.relative(root, runRoot))}`);
  }
  return evidence;
}

function prepareProject(target, sourceDll) {
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, "project.godot"), minimalProjectFile(), "utf8");
  const extensionPath = path.join(target, "addons", "godottsx_runtime", "godottsx_runtime.gdextension");
  const loadedDll = path.join(
    target,
    "addons",
    "godottsx_runtime",
    "bin",
    "windows",
    "release-v8",
    "godottsx_runtime.dll",
  );
  const extensionList = path.join(target, ".godot", "extension_list.cfg");
  const fixturePath = path.join(target, "tests", "headless_engine_object_host_arena.gd");
  for (const filePath of [extensionPath, loadedDll, extensionList, fixturePath]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(extensionList, "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n", "utf8");
  // A template Host cannot regenerate editor cache. This minimal fixture has
  // no global script classes; prepare its required empty cache, as canonical
  // projects do, rather than weakening the existing ERROR/leak gate.
  fs.writeFileSync(path.join(target, ".godot", "global_script_class_cache.cfg"), "list=[]\n", "utf8");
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
    'require("./godottsx/godot-typed-api.js");',
    'globalThis.__godottsxObjectHostHealth = function() {',
    '  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeValuePrototypesV1");',
    '  return { ok: !!descriptor && !!descriptor.value && typeof descriptor.value.Vector3 === "object" };',
    '};',
    "",
  ].join("\n");
  fs.mkdirSync(bundleDir, { recursive: true });
  fs.writeFileSync(path.join(bundleDir, "entry.js"), entry, "utf8");
  fs.writeFileSync(
    path.join(bundleDir, "godottsx.bundle.json"),
    `${JSON.stringify({
      name: "engine-object-host-arena",
      entry: "entry.js",
      healthCheckFunction: "__godottsxObjectHostHealth",
      modules: ["entry.js", ...sdkModules],
      runtimeContract: "godottsx-jsenv-v1",
      supportedBackends: ["v8"],
    }, null, 2)}\n`,
    "utf8",
  );
}

function objectHostFixtureSource() {
  return `extends SceneTree

var failures: Array[String] = []
const MANIFEST := "res://bundle/godottsx.bundle.json"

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

func _start_runtime(label: String) -> GodotTSXRuntime:
  var runtime := GodotTSXRuntime.new()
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
  if String(report.get("lifetimeBackend", "")) != "${expectedLifetimeBackend}":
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
    "refcountedStrongBeforeDrain",
    "refcountedBookkeepingDeferred",
    "refcountedDemotionDeferred",
    "refGcBeforeLateReference",
    "refLateReferenceReleasedOnce",
    "refLateReferenceColdIdentity",
      "refLateReferenceFinalRelease",
    "refRetirementCasesPassed",
    "refNoticeReorderingObserved",
    "refNoticeGcPreserved",
    "refNoticeStateReconciled",
    "refNoticeFinalRelease",
    "refNoticeBoundaryCasesPassed",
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

func _finish(first: GodotTSXRuntime, second: GodotTSXRuntime, first_report: Dictionary, second_report: Dictionary) -> void:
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
  const launch = require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({
    executable, args: ["--headless", "--path", target, "--script", scriptPath, "--quit-after", "600"], cwd: root});
  executable = launch.executable;
  const args = launch.args;
  const result = spawnSync(executable, args, {
    cwd: launch.cwd,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    },
    encoding: "utf8",
    timeout: commonHostRequested || officialHostRequested ? 60000 : 600000,
    windowsHide: true,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return {
    status: result.status,
    error: result.error ? { code: result.error.code, message: result.error.message } : null,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    output,
    command: {
      executable: normalizePath(executable),
      args: args.map(normalizePath),
      launchReceipt: launch.receipt || null,
    },
  };
}

function resolveCustomGodotExecutable() {
  const candidates = [
    process.env.GODOTTSX_ENGINE_TYPED_HOST_GODOT_BIN,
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
  return '[configuration]\nentry_symbol = "godottsx_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\nwindows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\n';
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
