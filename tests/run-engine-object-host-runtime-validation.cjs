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
  "engine-object-host-runs",
  `${process.pid}-${Date.now()}`,
);
const releaseProject = path.join(runRoot, "release-purity-project");
const probeProject = path.join(runRoot, "test-probe-project");
const evidenceDir = path.join(generatedChecks, "engine-object-host");
const releaseDll = path.join(
  root,
  "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll",
);
const testProbeDll = path.join(
  root,
  ".generated-checks", "native-runtime-test-probes", "windows", "release-v8-test-probes", "godottsx_runtime.dll",
);
const headlessSource = path.join(
  root,
  "godot-js-bridge-demo", "tests", "headless_engine_object_host_validation.gd",
);
const engineProvenancePath = path.join(
  generatedChecks,
  "engine-typed-host-build",
  "windows-editor.provenance.json",
);
const probeMethod = "run_engine_object_host_probe";
const buildInputs = windowsV8RuntimeBuildInputPaths(root);

assert.ok(fs.existsSync(headlessSource), "Godot Object Host headless fixture 不存在。");
assert.ok(fs.existsSync(engineProvenancePath), "自定义 Godot Engine Host provenance 不存在。");
const releaseFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: releaseDll,
  artifactLabel: "windows-release-v8",
  requireProvenance: true,
  expectedBuild: windowsV8Build(false),
  buildInputPaths: buildInputs,
});
const probeFreshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: testProbeDll,
  artifactLabel: "windows-release-v8-test-probes",
  requireProvenance: true,
  expectedBuild: windowsV8Build(true),
  buildInputPaths: buildInputs,
});
assert.notEqual(path.resolve(releaseDll), path.resolve(testProbeDll));
const releaseProvenance = JSON.parse(
  fs.readFileSync(releaseFreshness.provenance.provenancePath, "utf8"),
);
const testProbeProvenance = JSON.parse(
  fs.readFileSync(probeFreshness.provenance.provenancePath, "utf8"),
);

const godot = resolveCustomGodotExecutable();
const engineProvenance = JSON.parse(fs.readFileSync(engineProvenancePath, "utf8"));
assert.equal(engineProvenance.godotSourceHead, "001aa128b1cd80dc4e47e823c360bccf45ed6bad");
assert.equal(engineProvenance.artifactSha256, fileEvidence(godot).sha256);
assert.equal(
  engineProvenance.engineObjectHostAbiSha256,
  releaseProvenance.engineObjectHostAbiSha256,
);
assert.equal(
  releaseProvenance.engineObjectHostAbiSha256,
  testProbeProvenance.engineObjectHostAbiSha256,
);

resetDirectory(runRoot, generatedChecks);
fs.mkdirSync(evidenceDir, { recursive: true });
let releaseRun;
let probeRun;
let report;
let loadedReleaseDll;
let loadedProbeDll;

try {
  loadedReleaseDll = prepareProject(releaseProject, releaseDll);
  const purityScript = path.join(
    releaseProject,
    "tests",
    "headless_engine_object_host_release_purity.gd",
  );
  fs.mkdirSync(path.dirname(purityScript), { recursive: true });
  fs.writeFileSync(purityScript, releasePuritySource(), "utf8");
  releaseRun = runGodot(
    godot,
    releaseProject,
    "res://tests/headless_engine_object_host_release_purity.gd",
  );
  assert.equal(releaseRun.status, 0, releaseRun.output);
  const purity = parseMarker(releaseRun.output, "engine_object_host_release_purity:");
  assert.equal(purity.probeMethodVisible, false, "正式 DLL 暴露了 Object Host probe。");

  const releaseBinary = fs.readFileSync(releaseDll);
  const probeBinary = fs.readFileSync(testProbeDll);
  assert.equal(binaryContainsMarker(releaseBinary, probeMethod), false, "正式 DLL 含 Object Host probe 标记。");
  assert.equal(binaryContainsMarker(probeBinary, probeMethod), true, "test-probes DLL 缺少 Object Host probe 标记。");

  loadedProbeDll = prepareProject(probeProject, testProbeDll);
  const generatedHeadless = path.join(
    probeProject,
    "tests",
    "headless_engine_object_host_validation.gd",
  );
  fs.mkdirSync(path.dirname(generatedHeadless), { recursive: true });
  fs.copyFileSync(headlessSource, generatedHeadless);
  probeRun = runGodot(
    godot,
    probeProject,
    "res://tests/headless_engine_object_host_validation.gd",
  );
  assert.equal(probeRun.status, 0, probeRun.output);
  assert.doesNotMatch(
    probeRun.output,
    /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:|ERROR:/u,
    "真实 Object Host fixture 出现泄漏或引擎错误。",
  );
  assert.match(probeRun.output, /engine_object_host_validation_passed/u);
  report = parseMarker(probeRun.output, "engine_object_host_report:");
  assert.equal(report.ok, true);
  assert.deepEqual(report.failures, []);
  assert.equal((Number(report.capabilities) & 2047), 2047);
  assert.equal(report.externalNativeFreeCount, 0);
  assert.equal(report.externalCallbackRecordMatch, false);
  assert.equal((Number(report.externalBindingFlags) & 2), 2);
  assert.equal((Number(report.externalBindingFlags) & 4), 0);
  assert.equal(report.externalReferenceCount, 0);
  assert.equal((Number(report.refBindingFlags) & 1), 1);
  assert.equal(report.refInitialReferenceCount, 2);
  assert.equal(report.refRuntimeRetained, true);
  assert.equal(report.refReleaseResult, 0);

  const releaseDllEvidence = fileEvidence(releaseDll);
  const testProbeDllEvidence = fileEvidence(testProbeDll);
  assert.equal(fileEvidence(loadedReleaseDll).sha256, releaseDllEvidence.sha256);
  assert.equal(fileEvidence(loadedProbeDll).sha256, testProbeDllEvidence.sha256);
  const evidence = {
    kind: "godottsx-engine-object-host-validation-v1",
    status: "isolated-vertical-slice-correctness",
    formalRuntimePathSwitched: false,
    report,
    releaseDll: releaseDllEvidence,
    testProbeDll: testProbeDllEvidence,
    releaseProvenance,
    testProbeProvenance,
    engineExecutable: fileEvidence(godot),
    engineProvenance,
    headlessFixture: fileEvidence(headlessSource),
    runner: fileEvidence(__filename),
    releaseCommand: releaseRun.command,
    probeCommand: probeRun.command,
    releaseOutput: releaseRun.output,
    probeOutput: probeRun.output,
  };
  fs.writeFileSync(
    path.join(evidenceDir, "latest.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  console.log(`engine_object_host_release_v8_dll_sha256:${releaseDllEvidence.sha256}`);
  console.log(`engine_object_host_test_probe_dll_sha256:${testProbeDllEvidence.sha256}`);
  console.log(`engine_object_host_godot_sha256:${evidence.engineExecutable.sha256}`);
} finally {
  removeGeneratedDirectory(runRoot, generatedChecks);
}

console.log("Godot Windows Engine Object Host v1 validation completed.");

function windowsV8Build(testProbes) {
  return createWindowsV8BuildDescriptor({ testProbes });
}

function releasePuritySource() {
  return `extends SceneTree

func _init() -> void:
  call_deferred("_run")

func _run() -> void:
  var runtime := GodotTSXRuntime.new()
  root.add_child(runtime)
  var method_name := &"${probeMethod}"
  var probe_method_visible := runtime.has_method(method_name) or ClassDB.class_has_method(&"GodotTSXRuntime", method_name)
  print("engine_object_host_release_purity:%s" % JSON.stringify({"probeMethodVisible": probe_method_visible}))
  root.remove_child(runtime)
  runtime.free()
  quit(1 if probe_method_visible else 0)
`;
}

function prepareProject(projectDir, sourceDll) {
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, "project.godot"), minimalProjectFile(), "utf8");
  const extensionPath = path.join(
    projectDir,
    "addons", "godottsx_runtime", "godottsx_runtime.gdextension",
  );
  const loadedDll = path.join(
    projectDir,
    "addons", "godottsx_runtime", "bin", "windows", "release-v8", "godottsx_runtime.dll",
  );
  const extensionList = path.join(projectDir, ".godot", "extension_list.cfg");
  for (const filePath of [extensionPath, loadedDll, extensionList]) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  fs.writeFileSync(extensionPath, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(
    extensionList,
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );
  fs.copyFileSync(sourceDll, loadedDll);
  return loadedDll;
}

function runGodot(godot, projectDir, scriptPath) {
  const userHome = path.join(projectDir, "user-home");
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  const args = [
    "--headless",
    "--path", projectDir,
    "--script", scriptPath,
    "--quit-after", "600",
  ];
  const run = spawnSync(godot, args, {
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
  const output = `${run.stdout || ""}${run.stderr || ""}`;
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.error) throw run.error;
  return {
    status: run.status,
    output,
    command: {
      executable: normalizePath(godot),
      args: args.map(normalizePath),
    },
  };
}

function minimalProjectFile() {
  return 'config_version=5\n\n[application]\nconfig/name="Engine Object Host Validation"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n';
}

function minimalGdextensionFile() {
  return '[configuration]\nentry_symbol = "godottsx_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\nwindows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll"\n';
}

function resolveCustomGodotExecutable() {
  const candidates = [
    process.env.GODOTTSX_ENGINE_TYPED_HOST_GODOT_BIN,
    path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.editor.x86_64.exe"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(found, "Object Host 验证只接受已构建的 Windows 自定义 Godot Engine Host。");
  return path.resolve(found);
}

function parseMarker(output, marker) {
  const line = output.split(/\r?\n/u).find(entry => entry.startsWith(marker));
  assert.ok(line, `缺少运行时标记：${marker}`);
  return JSON.parse(line.slice(marker.length));
}

function binaryContainsMarker(binary, marker) {
  return binary.includes(Buffer.from(marker, "ascii")) ||
    binary.includes(Buffer.from(marker, "utf16le"));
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
