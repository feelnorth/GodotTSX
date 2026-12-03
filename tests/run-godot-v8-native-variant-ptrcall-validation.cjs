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
const runId = `${process.pid}-${Date.now()}`;
const runRoot = path.join(generatedChecks, "v8-native-variant-ptrcall-runs", runId);
const releaseProjectDir = path.join(runRoot, "release-purity-project");
const testProjectDir = path.join(runRoot, "test-probe-project");
const sourceDir = path.join(runRoot, "source");
const bundleDir = path.join(testProjectDir, "bundle");
const evidenceDir = path.join(generatedChecks, "v8-native-variant-ptrcall");
const releaseDll = path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "bin", "windows", "release-v8", "jsbradge_runtime.dll");
const testProbeDll = path.join(root, ".generated-checks", "native-runtime-test-probes", "windows", "release-v8-test-probes", "jsbradge_runtime.dll");
const headlessSource = path.join(root, "godot-js-bridge-demo", "tests", "headless_v8_native_variant_ptrcall_validation.gd");
const buildInputPaths = windowsV8RuntimeBuildInputPaths(root);
const releaseBuild = windowsV8Build(false);
const testProbeBuild = windowsV8Build(true);

assert.ok(fs.existsSync(headlessSource), "Task 6 headless validation fixture is missing.");
const releaseFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: releaseDll,
  artifactLabel: "windows-release-v8",
  requireProvenance: true,
  expectedBuild: releaseBuild,
  buildInputPaths,
});
const testProbeFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: testProbeDll,
  artifactLabel: "windows-release-v8-test-probes",
  requireProvenance: true,
  expectedBuild: testProbeBuild,
  buildInputPaths,
});
assert.notEqual(path.resolve(releaseDll), path.resolve(testProbeDll));

const buildConfigSource = fs.readFileSync(
  path.join(root, "native", "jsbradge_runtime", "core", "jsbradge_build_config.h"),
  "utf8",
);
assert.match(buildConfigSource, /#ifndef\s+JSBRADGE_ENABLE_TEST_PROBES[\s\S]*#define\s+JSBRADGE_ENABLE_TEST_PROBES\s+0/);

resetDirectory(runRoot, generatedChecks);
fs.mkdirSync(sourceDir, { recursive: true });
fs.mkdirSync(bundleDir, { recursive: true });
fs.mkdirSync(evidenceDir, { recursive: true });

const godot = resolveGodotExecutable();
let releaseProbePurity;
let report;
let releaseRun;
let testRun;
let loadedReleaseDll;
let loadedTestProbeDll;
try {
  loadedReleaseDll = prepareIsolatedProject(releaseProjectDir, releaseDll);
  const purityScriptPath = path.join(releaseProjectDir, "tests", "headless_release_probe_purity.gd");
  fs.mkdirSync(path.dirname(purityScriptPath), { recursive: true });
  fs.writeFileSync(purityScriptPath, releasePurityScript(), "utf8");
  releaseRun = runGodot(godot, releaseProjectDir, "res://tests/headless_release_probe_purity.gd", []);
  assert.equal(releaseRun.status, 0, releaseRun.output);
  assert.doesNotMatch(releaseRun.output, /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/);
  releaseProbePurity = parseMarker(releaseRun.output, "task6_release_probe_purity:");
  assert.equal(releaseProbePurity.probeMethodVisible, false);

  const forbiddenReleaseMarkers = [
    "run_v8_native_variant_cross_runtime_typed_call_probe",
    "run_native_variant_cross_runtime_typed_call_probe",
    "JSB_V8_CROSS_RUNTIME_PROBE_",
    ["JSBRADGE", "TASK6", "CROSS", "RUNTIME", "PROBE"].join("_"),
    "__jsbradgeTask6WrongRuntimeWrapper",
    "V8NativeVariantRecordRestorationGuard",
  ];
  const releaseBinary = fs.readFileSync(releaseDll);
  const testProbeBinary = fs.readFileSync(testProbeDll);
  const binaryForbiddenMarkersAbsent = forbiddenReleaseMarkers.every(marker =>
    !binaryContainsMarker(releaseBinary, marker),
  );
  assert.equal(binaryForbiddenMarkersAbsent, true, "Release V8 DLL contains a Task 6 test-probe marker.");
  assert.equal(
    binaryContainsMarker(testProbeBinary, "run_v8_native_variant_cross_runtime_typed_call_probe"),
    true,
    "Test-probe DLL does not expose the compile-time probe method.",
  );
  releaseProbePurity.binaryForbiddenMarkersAbsent = binaryForbiddenMarkersAbsent;
  releaseProbePurity.sourceConfigDefaultDisabled = true;
  releaseProbePurity.releaseBuildTestProbes = releaseFreshness.provenance.build.testProbes;
  assert.equal(releaseProbePurity.releaseBuildTestProbes, false);

  fs.writeFileSync(path.join(sourceDir, "entry.js"), entrySource(), "utf8");
  const resources = buildMiniGameJsResources({ root, sourceDir, outputDir: bundleDir }).resources;
  const manifestPath = path.join(bundleDir, "jsbradge.bundle.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify({
    name: "task6-v8-native-variant-ptrcall",
    entry: "entry.js",
    modules: resources,
    runtimeContract: "jsbradge-jsenv-v1",
  }, null, 2)}\n`, "utf8");

  loadedTestProbeDll = prepareIsolatedProject(testProjectDir, testProbeDll);
  const generatedHeadless = path.join(testProjectDir, "tests", "headless_v8_native_variant_ptrcall_validation.gd");
  fs.mkdirSync(path.dirname(generatedHeadless), { recursive: true });
  fs.copyFileSync(headlessSource, generatedHeadless);
  testRun = runGodot(
    godot,
    testProjectDir,
    "res://tests/headless_v8_native_variant_ptrcall_validation.gd",
    ["res://bundle/jsbradge.bundle.json"],
  );
  assert.equal(testRun.status, 0, testRun.output);
  assert.doesNotMatch(testRun.output, /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/);
  assert.match(testRun.output, /task6_v8_native_variant_ptrcall_validation_passed:v8/);
  report = parseMarker(testRun.output, "task6_v8_native_variant_ptrcall_report:");
  assert.equal(report.ok, true);
  assert.equal(report.runtimeIsolation, true);
  assert.equal(report.wrongRuntimeGuard, true);
  for (const phase of ["first", "second"]) {
    assert.equal(report[phase].variantCellStoreUnchanged, true, `${phase} VariantCellStore changed`);
    assert.ok(report[phase].methodPtrcallDispatchDelta > 0, `${phase} did not hit MethodBind ptrcall`);
    assert.ok(report[phase].generatedMethodDispatchDelta > 0, `${phase} did not hit generated typed decode`);
    for (const marker of [
      "realInoutMutation",
      "realInoutIdentity",
      "failedInoutUnchanged",
      "failedInoutIdentity",
    ]) {
      assert.equal(report[phase].result[marker], true, `${phase} ${marker} failed`);
    }
  }
  const wrongRuntimeProbe = report.wrongRuntimeProbe;
  assert.equal(wrongRuntimeProbe.attempted, true);
  assert.equal(wrongRuntimeProbe.rejected, true);
  assert.equal(wrongRuntimeProbe.errorCode, "JSB_RUNTIME_MISMATCH");
  assert.equal(wrongRuntimeProbe.errorMessage, "Native Variant record is not owned by this runtime.");
  assert.equal(wrongRuntimeProbe.sourceRecordInjected, true);
  assert.equal(wrongRuntimeProbe.sourceRuntimeId, report.first.runtimeId);
  assert.equal(wrongRuntimeProbe.targetRuntimeId, report.second.runtimeId);
  assert.notEqual(wrongRuntimeProbe.sourceRuntimeId, wrongRuntimeProbe.targetRuntimeId);
  assert.equal(wrongRuntimeProbe.sourceDispatchUnchanged, true);
  assert.equal(wrongRuntimeProbe.targetDispatchUnchanged, true);
  assert.equal(wrongRuntimeProbe.sourceArenaUnchanged, true);
  assert.equal(wrongRuntimeProbe.targetArenaUnchanged, true);
  assert.equal(wrongRuntimeProbe.sourceStoreUnchanged, true);
  assert.equal(wrongRuntimeProbe.targetStoreUnchanged, true);
  assert.equal(wrongRuntimeProbe.sourceIdentityPreserved, true);
  assert.equal(wrongRuntimeProbe.targetIdentityPreserved, true);
  assert.equal(wrongRuntimeProbe.aliasConflictRejected, true);
  assert.equal(wrongRuntimeProbe.aliasConflictUnchanged, true);
  assert.equal(wrongRuntimeProbe.noLeak, true);

  const releaseDllEvidence = fileEvidence(releaseDll);
  const testProbeDllEvidence = fileEvidence(testProbeDll);
  assert.equal(fileEvidence(loadedReleaseDll).sha256, releaseDllEvidence.sha256);
  assert.equal(fileEvidence(loadedTestProbeDll).sha256, testProbeDllEvidence.sha256);
  const evidence = {
    kind: "jsbradge-v8-native-variant-ptrcall-view-validation-v2",
    releaseProbePurity,
    report,
    releaseDll: releaseDllEvidence,
    testProbeDll: testProbeDllEvidence,
    loadedReleaseDll: fileEvidence(loadedReleaseDll),
    loadedTestProbeDll: fileEvidence(loadedTestProbeDll),
    releaseProvenance: releaseFreshness.provenance,
    testProbeProvenance: testProbeFreshness.provenance,
    headlessFixture: fileEvidence(headlessSource),
    runner: fileEvidence(__filename),
    godotExecutable: fileEvidence(godot),
    releaseCommand: releaseRun.command,
    testCommand: testRun.command,
    releaseExitCode: releaseRun.status,
    testExitCode: testRun.status,
  };
  fs.writeFileSync(path.join(evidenceDir, "latest.json"), `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  console.log(`task6_windows_release_v8_dll_sha256:${releaseDllEvidence.sha256}`);
  console.log(`task6_windows_test_probe_dll_sha256:${testProbeDllEvidence.sha256}`);
} finally {
  removeGeneratedDirectory(runRoot, generatedChecks);
}

console.log("Godot Windows V8 native Variant ptrcall view validation completed.");

function windowsV8Build(testProbes) {
  return createWindowsV8BuildDescriptor({ testProbes });
}

function entrySource() {
  return [
    '"use strict";',
    'const sdk = require("./jsbradge/index.js");',
    "new sdk.GodotTypedApi();",
    "const dictionaryPrototypeRegistration = new sdk.GodotDictionary();",
    "dictionaryPrototypeRegistration.dispose();",
    "const wrongRuntimeWrapper = new sdk.PackedVector2Array([",
    '  { __godotType: "Vector2", x: 0, y: 0 },',
    '  { __godotType: "Vector2", x: 2, y: 0 },',
    '  { __godotType: "Vector2", x: 0, y: 2 },',
    "]);",
    'Object.defineProperty(globalThis, "__jsbradgeTask6WrongRuntimeWrapper", {',
    "  value: wrongRuntimeWrapper, writable: false, configurable: false, enumerable: false,",
    "});",
    'Object.defineProperty(globalThis, "__jsbradgeTask6WrongRuntimeIdentity", {',
    "  value: wrongRuntimeWrapper, writable: false, configurable: false, enumerable: false,",
    "});",
    "class Task6NativeVariantPtrcall {",
    " update(context) {",
    "  try {",
    "  const host = context.object;",
    '  const ordinary = host.getMeta("task6_ordinary");',
    '  const nested = host.getMeta("task6_nested");',
    '  const cyclic = host.getMeta("task6_cyclic");',
    '  const points = host.getMeta("task6_points");',
    '  console.log("task6_ptrcall_boundary:" + JSON.stringify({',
    '    dispatchContextType: typeof context,',
    '    dispatchHostSupplied: context?.object === host,',
    '    hostType: typeof host,',
    '    hostConstructor: host?.constructor?.name ?? "",',
    '    hostHasGetMeta: typeof host?.getMeta === "function",',
    '    hostBackendMarker: host?.__jsbradgeBackendTypedObjectRef === true,',
    '    pointsType: typeof points,',
    '    pointsNullish: points == null,',
    '    pointsConstructor: points?.constructor?.name ?? "",',
    '    pointsPackedWrapper: points instanceof sdk.PackedVector2Array,',
    '    pointsHasSnapshot: typeof points?.snapshot === "function",',
    '  }));',
    "  const rpc = new sdk.JSONRPC();",
    "  const response = rpc.makeResponse(ordinary, ordinary);",
    '  const ordinaryInput = response && typeof response.snapshot === "function";',
    "  const returnContainer = response instanceof sdk.GodotDictionary;",
    "  const config = new sdk.ConfigFile();",
    '  const returnIdentity = config.getValue("missing", "ordinary", ordinary) === ordinary;',
    '  const packedReturnIdentity = config.getValue("missing", "points", points) === points;',
    '  const nestedIdentity = config.getValue("missing", "nested", nested) === nested;',
    '  const cyclicIdentity = config.getValue("missing", "cyclic", cyclic) === cyclic;',
    "  const outcome = sdk.Geometry2D.convexHull(sdk.inout(points));",
    "  const callOutcome = sdk.isCallOutcome(outcome) && outcome.mutationCount === 1;",
    "  const inoutIdentity = callOutcome && outcome.args[0] === points;",
    "  const aliasOutcome = sdk.Geometry2D.mergePolygons(sdk.inout(points), sdk.inout(points));",
    "  const sameContainerMultipleArgs = sdk.isCallOutcome(aliasOutcome) &&",
    "    aliasOutcome.mutationCount === 2 && aliasOutcome.args[0] === points && aliasOutcome.args[1] === points;",
    '  const output = new sdk.GodotArray(["task6-seed"]);',
    "  const outputBefore = output.snapshot();",
    '  const executeOutcome = sdk.OS.execute("cmd.exe", ["/d", "/c", "echo JSBRADGE_TASK6_REAL_INOUT"], sdk.inout(output), true, false);',
    "  const outputAfter = output.snapshot();",
    "  const realInoutIdentity = sdk.isCallOutcome(executeOutcome) && executeOutcome.args[2] === output;",
    '  const realInoutMutation = outputAfter.length > outputBefore.length && outputAfter.some(value => String(value).includes("JSBRADGE_TASK6_REAL_INOUT"));',
    '  const failedOutput = new sdk.GodotArray(["task6-failure-sentinel"]);',
    "  const failedIdentity = failedOutput;",
    "  const failedBefore = failedOutput.snapshot();",
    '  let failedError = "";',
    "  try {",
    '    sdk.OS.execute("cmd.exe", ["/d", "/c", "echo TASK6_FAILURE_MUST_NOT_RUN"], sdk.inout(failedOutput), "invalid-read-stderr", false);',
    "  } catch (error) {",
    "    failedError = String(error && error.message ? error.message : error);",
    "  }",
    "  const failedAfter = failedOutput.snapshot();",
    "  const failedInoutUnchanged = JSON.stringify(failedAfter) === JSON.stringify(failedBefore);",
    '  const failedInoutIdentity = failedOutput === failedIdentity && failedError.includes("JSB_TYPE_MISMATCH");',
    "  const result = { ordinaryInput, returnContainer, returnIdentity, packedReturnIdentity, inoutIdentity,",
    "    sameContainerMultipleArgs, nestedIdentity, cyclicIdentity, callOutcome, realInoutMutation,",
    "    realInoutIdentity, failedInoutUnchanged, failedInoutIdentity };",
    "  failedOutput.dispose();",
    "  output.dispose();",
    "  config.free();",
    "  rpc.free();",
    '  if (!Object.values(result).every(Boolean)) throw new Error("task6_behavior:" + JSON.stringify(result));',
    '  console.log("task6_ptrcall_result:" + JSON.stringify(result));',
    "  return result;",
    "  } catch (error) {",
    "  const detail = String(error && error.stack ? error.stack : error);",
    '  console.error("task6_ptrcall_entry_failed", detail);',
    "  throw error;",
    "  }",
    " }",
    "}",
    "globalThis.Task6NativeVariantPtrcall = Task6NativeVariantPtrcall;",
    "",
  ].join("\n");
}

function releasePurityScript() {
  return `extends SceneTree

func _init() -> void:
  call_deferred("_run")

func _run() -> void:
  var runtime := JsBradgeRuntime.new()
  root.add_child(runtime)
  var method_name := &"run_v8_native_variant_cross_runtime_typed_call_probe"
  var probe_method_visible := runtime.has_method(method_name) or ClassDB.class_has_method(&"JsBradgeRuntime", method_name)
  print("task6_release_probe_purity:%s" % JSON.stringify({"probeMethodVisible": probe_method_visible}))
  root.remove_child(runtime)
  runtime.free()
  quit(1 if probe_method_visible else 0)
`;
}

function prepareIsolatedProject(projectDir, sourceDll) {
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "project.godot"), minimalProjectFile(), "utf8");
  const extensionPath = path.join(projectDir, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension");
  const loadedDll = path.join(projectDir, "addons", "jsbradge_runtime", "bin", "windows", "release-v8", "jsbradge_runtime.dll");
  const extensionList = path.join(projectDir, ".godot", "extension_list.cfg");
  for (const file of [extensionPath, loadedDll, extensionList]) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(extensionList, "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n", "utf8");
  fs.copyFileSync(sourceDll, loadedDll);
  return loadedDll;
}

function runGodot(godot, projectDir, scriptPath, userArguments) {
  const userHome = path.join(projectDir, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const args = [
    "--headless",
    "--path", projectDir,
    "--script", scriptPath,
    "--quit-after", "900",
    ...(userArguments.length > 0 ? ["--", ...userArguments] : []),
  ];
  const run = spawnSync(godot, args, {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    },
    encoding: "utf8",
    timeout: 900000,
    windowsHide: true,
  });
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.error) throw run.error;
  return {
    status: run.status,
    output,
    command: { executable: normalizePath(godot), args: args.map(normalizePath) },
  };
}

function binaryContainsMarker(binary, marker) {
  return binary.includes(Buffer.from(marker, "ascii")) || binary.includes(Buffer.from(marker, "utf16le"));
}

function minimalProjectFile() {
  return `config_version=5\n\n[application]\nconfig/name="Task 6 V8 Native Variant Ptrcall View"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n`;
}

function minimalGdextensionFile() {
  return `[configuration]\nentry_symbol = "jsbradge_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\nwindows.release.x86_64 = "res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\n`;
}

function resolveGodotExecutable() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(found, "Godot 4.6.2 is required for Task 6 Windows V8 validation.");
  return path.resolve(found);
}

function parseMarker(output, marker) {
  const line = output.split(/\r?\n/).find(entry => entry.startsWith(marker));
  assert.ok(line, `Missing runtime marker: ${marker}`);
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
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`), `Refusing to reset path outside ${resolvedParent}`);
  fs.rmSync(resolvedTarget, { recursive: true, force: true });
  fs.mkdirSync(resolvedTarget, { recursive: true });
}

function removeGeneratedDirectory(target, allowedParent) {
  const resolvedTarget = path.resolve(target);
  const resolvedParent = path.resolve(allowedParent);
  assert.ok(resolvedTarget.startsWith(`${resolvedParent}${path.sep}`), `Refusing to remove path outside ${resolvedParent}`);
  fs.rmSync(resolvedTarget, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

function normalizePath(filePath) {
  return String(filePath).replaceAll("\\", "/");
}
