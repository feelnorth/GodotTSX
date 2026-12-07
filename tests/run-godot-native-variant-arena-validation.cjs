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
const canonicalProject = path.join(root, "godot-js-bridge-demo");
const releaseDll = path.join(
  canonicalProject,
  "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll",
);
const canonicalDll = path.join(
  canonicalProject,
  "addons", "godottsx_runtime", "bin", "windows", "debug", "godottsx_runtime.dll",
);
const sourceDll = path.join(
  root,
  ".generated-checks", "native-runtime-test-probes", "windows",
  "release-v8-test-probes", "godottsx_runtime.dll",
);
const headlessSource = path.join(
  canonicalProject,
  "tests", "headless_native_variant_arena_validation.gd",
);
const godot = resolveGodotExecutable();
const releaseArtifactFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: releaseDll,
  artifactLabel: "windows-release-v8",
  requireProvenance: true,
  expectedBuild: windowsV8Build(false),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
const sourceArtifactFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: sourceDll,
  artifactLabel: "windows-release-v8-test-probes",
  requireProvenance: true,
  expectedBuild: windowsV8Build(true),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});
assert.ok(fs.existsSync(canonicalDll), "Canonical QuickJS debug runtime artifact is missing.");
assert.ok(fs.existsSync(headlessSource), "Native Variant arena headless validation is missing.");
const sourceDllStat = fs.statSync(sourceDll);

const runId = `${process.pid}-${Date.now()}`;
const generatedRoot = path.join(root, ".generated-checks", "native-variant-arena-projects", runId);
const releaseProject = path.join(generatedRoot, "release-purity-project");
const releaseLoadedDll = path.join(
  releaseProject,
  "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll",
);
const releaseExtension = path.join(
  releaseProject,
  "addons", "godottsx_runtime", "godottsx_runtime.gdextension",
);
const releaseExtensionList = path.join(releaseProject, ".godot", "extension_list.cfg");
const releasePurityScript = path.join(releaseProject, "tests", "headless_release_purity.gd");
const generatedProject = path.join(generatedRoot, "project");
const generatedLoadedDll = path.join(
  generatedProject,
  "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll",
);
const generatedExtension = path.join(
  generatedProject,
  "addons", "godottsx_runtime", "godottsx_runtime.gdextension",
);
const generatedHeadless = path.join(
  generatedProject,
  "tests", "headless_native_variant_arena_validation.gd",
);
const generatedExtensionList = path.join(generatedProject, ".godot", "extension_list.cfg");
const userHome = path.join(generatedRoot, "user-home");
const provenanceDirectory = path.join(root, ".generated-checks", "native-variant-arena-provenance");
const provenancePath = path.join(provenanceDirectory, `${runId}.json`);

const releaseSha256 = sha256(releaseDll);
const sourceSha256 = sha256(sourceDll);
const canonicalSha256Before = sha256(canonicalDll);
let releaseLoadedSha256 = "";
let releaseLoadedSha256After = "";
let releaseProbePurity = null;
let generatedSha256 = "";
let canonicalSha256After = canonicalSha256Before;
let generatedSha256After = "";
let validationPassed = false;
let primaryError = null;
let finalizationError = null;
let cleanupError = null;
try {
  fs.mkdirSync(path.dirname(releaseLoadedDll), { recursive: true });
  fs.mkdirSync(path.dirname(releaseExtensionList), { recursive: true });
  fs.mkdirSync(path.dirname(releasePurityScript), { recursive: true });
  fs.writeFileSync(path.join(releaseProject, "project.godot"), minimalProjectFile(), "utf8");
  fs.writeFileSync(releaseExtension, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(
    releaseExtensionList,
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );
  fs.writeFileSync(releasePurityScript, releasePurityScriptSource(), "utf8");
  fs.copyFileSync(releaseDll, releaseLoadedDll);
  releaseLoadedSha256 = sha256(releaseLoadedDll);
  assert.equal(releaseLoadedSha256, releaseSha256, "Generated release-purity DLL differs from the formal release V8 output.");

  const releaseResult = runGodot(
    godot,
    releaseProject,
    "res://tests/headless_release_purity.gd",
    [],
  );
  assert.equal(releaseResult.status, 0, releaseResult.output);
  assert.doesNotMatch(releaseResult.output, /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/);
  releaseProbePurity = parseMarker(releaseResult.output, "native_variant_arena_release_purity:");
  assert.equal(releaseProbePurity.probeMethodVisible, false);
  const releaseBinary = fs.readFileSync(releaseDll);
  releaseProbePurity.binaryForbiddenMarkersAbsent = !binaryContainsMarker(
    releaseBinary,
    "run_native_variant_arena_self_test",
  );
  releaseProbePurity.releaseBuildTestProbes = releaseArtifactFreshness.provenance.build.testProbes;
  assert.equal(releaseProbePurity.binaryForbiddenMarkersAbsent, true);
  assert.equal(releaseProbePurity.releaseBuildTestProbes, false);
  releaseLoadedSha256After = sha256(releaseLoadedDll);
  assert.equal(releaseLoadedSha256After, releaseSha256, "Godot loaded or mutated an unexpected release-purity DLL.");

  fs.mkdirSync(path.dirname(generatedLoadedDll), { recursive: true });
  fs.mkdirSync(path.dirname(generatedHeadless), { recursive: true });
  fs.mkdirSync(path.dirname(generatedExtensionList), { recursive: true });
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  fs.mkdirSync(provenanceDirectory, { recursive: true });
  fs.writeFileSync(path.join(generatedProject, "project.godot"), minimalProjectFile(), "utf8");
  fs.writeFileSync(generatedExtension, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(
    generatedExtensionList,
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );
  fs.copyFileSync(headlessSource, generatedHeadless);
  fs.copyFileSync(sourceDll, generatedLoadedDll);

  generatedSha256 = sha256(generatedLoadedDll);
  assert.equal(generatedSha256, sourceSha256, "Generated validation DLL differs from the release V8 test-probe output.");
  assert.equal(sha256(canonicalDll), canonicalSha256Before, "Canonical DLL changed while generating validation project.");

  const result = runGodot(
    godot,
    generatedProject,
    "res://tests/headless_native_variant_arena_validation.gd",
    ["v8"],
    userHome,
  );
  const output = result.output;
  assert.equal(result.status, 0, output);
  assert.doesNotMatch(output, /v8_runtime_dependency_missing|v8_backend_selected/);
  assert.doesNotMatch(output, /ObjectDB instances leaked|Leaked instance:/);
  assert.match(output, /native_variant_arena_validation_passed:v8/);
  generatedSha256After = sha256(generatedLoadedDll);
  assert.equal(generatedSha256After, sourceSha256, "Godot loaded or mutated an unexpected generated DLL.");
  validationPassed = true;
} catch (error) {
  primaryError = error;
} finally {
  try {
    canonicalSha256After = sha256(canonicalDll);
    assert.equal(canonicalSha256After, canonicalSha256Before, "Canonical QuickJS DLL changed during V8 validation.");
    const provenance = {
      kind: "godottsx-native-variant-arena-validation-provenance-v2",
      runId,
      validationPassed,
      releaseProbePurity,
      releaseDll: normalizePath(path.relative(root, releaseDll)),
      releaseLoadedDll: normalizePath(path.relative(root, releaseLoadedDll)),
      releaseSha256,
      releaseLoadedSha256,
      releaseLoadedSha256After,
      releaseFreshnessBasis: releaseArtifactFreshness.freshnessBasis,
      sourceDll: normalizePath(path.relative(root, sourceDll)),
      generatedDll: normalizePath(path.relative(root, generatedLoadedDll)),
      canonicalDll: normalizePath(path.relative(root, canonicalDll)),
      sourceSha256,
      generatedSha256,
      generatedSha256After,
      canonicalSha256After,
      canonicalSha256Before,
      sourceDllMtimeUtc: sourceDllStat.mtime.toISOString(),
      freshnessBasis: sourceArtifactFreshness.freshnessBasis,
      sourceNewestMtimeUtc: new Date(sourceArtifactFreshness.sourceNewestMtimeMs).toISOString(),
      sourceCount: sourceArtifactFreshness.sourceCount,
    };
    fs.writeFileSync(provenancePath, `${JSON.stringify(provenance, null, 2)}\n`, "utf8");
    console.log(`native_variant_arena_dll_provenance:${JSON.stringify(provenance)}`);
  } catch (error) {
    finalizationError = error;
  }
  try {
    removeGeneratedProject(generatedRoot);
  } catch (error) {
    cleanupError = error;
  }
  const errors = [primaryError, finalizationError, cleanupError].filter(Boolean);
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(errors, "Native Variant arena validation and cleanup reported multiple failures.");
  }
}

console.log("Godot Windows V8 native Variant arena validation completed.");

function minimalProjectFile() {
  return `; Generated Task 2 validation project.\nconfig_version=5\n\n[application]\nconfig/name="GodotTSX Native Variant Arena Validation"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n`;
}

function minimalGdextensionFile() {
  return `[configuration]\nentry_symbol = "godottsx_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\nwindows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\n`;
}

function releasePurityScriptSource() {
  return `extends SceneTree

func _init() -> void:
  call_deferred("_run")

func _run() -> void:
  var runtime := GodotTSXRuntime.new()
  root.add_child(runtime)
  var method_name := &"run_native_variant_arena_self_test"
  var probe_method_visible := runtime.has_method(method_name) or ClassDB.class_has_method(&"GodotTSXRuntime", method_name)
  print("native_variant_arena_release_purity:%s" % JSON.stringify({"probeMethodVisible": probe_method_visible}))
  root.remove_child(runtime)
  runtime.free()
  quit(1 if probe_method_visible else 0)
`;
}

function windowsV8Build(testProbes) {
  return createWindowsV8BuildDescriptor({ testProbes });
}

function runGodot(godotExecutable, projectPath, scriptPath, userArguments, explicitUserHome = null) {
  const isolatedUserHome = explicitUserHome || path.join(projectPath, "user-home");
  fs.mkdirSync(path.join(isolatedUserHome, "xdg-config"), { recursive: true });
  const args = [
    "--headless",
    "--path", projectPath,
    "--script", scriptPath,
    "--quit-after", "300",
    ...(userArguments.length > 0 ? ["--", ...userArguments] : []),
  ];
  const result = spawnSync(godotExecutable, args, {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: isolatedUserHome,
      XDG_CONFIG_HOME: path.join(isolatedUserHome, "xdg-config"),
    },
    encoding: "utf8",
    timeout: 300000,
    windowsHide: true,
  });
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  if (result.error) throw result.error;
  return {
    status: result.status,
    output: `${result.stdout || ""}${result.stderr || ""}`,
  };
}

function parseMarker(output, prefix) {
  const line = String(output).split(/\r?\n/u).find(candidate => candidate.startsWith(prefix));
  assert.ok(line, `Missing runtime evidence marker: ${prefix}`);
  return JSON.parse(line.slice(prefix.length));
}

function binaryContainsMarker(binary, marker) {
  return binary.includes(Buffer.from(marker, "ascii")) || binary.includes(Buffer.from(marker, "utf16le"));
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
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(found, "Godot 4.6.2 executable is required for native Variant arena validation.");
  return found;
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function normalizePath(filePath) {
  return filePath.replaceAll("\\", "/");
}

function removeGeneratedProject(target) {
  const generatedChecksRoot = path.resolve(root, ".generated-checks");
  const resolvedTarget = path.resolve(target);
  assert.ok(
    resolvedTarget.startsWith(`${generatedChecksRoot}${path.sep}`),
    "Generated validation cleanup escaped .generated-checks.",
  );
  fs.rmSync(resolvedTarget, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
