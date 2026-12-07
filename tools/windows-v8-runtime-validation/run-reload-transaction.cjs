#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { copyProject: copyValidationProject } = require("./run.cjs");
const { parseSelectionArgument, resolveValidationInputs } = require("./validation-inputs.cjs");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..", "..");
const cliArguments = process.argv.slice(2);
const sourceProjectDir = path.join(root, "godot-js-bridge-demo");
const sourceSampleGameDir = path.join(root, "sample-game");
const releaseDll = path.join(
  sourceProjectDir,
  "addons", "godottsx_runtime", "bin", "windows", "release-v8",
  "godottsx_runtime.dll",
);
const probeDll = path.join(
  root,
  ".generated-checks", "native-runtime-test-probes", "windows",
  "release-v8-test-probes", "godottsx_runtime.dll",
);
const editorPath = path.join(
  root,
  ".tools", "godot-4.6.2-src", "bin",
  "godot.windows.editor.x86_64.exe",
);
const editorProvenancePath = path.join(
  root,
  ".generated-checks", "engine-typed-host-build",
  "windows-editor.provenance.json",
);
const fixturePath = path.join(
  sourceProjectDir,
  "tests", "headless_windows_v8_reload_transaction_validation.gd",
);
const probeMethod = "run_reload_transaction_failure_probe";

function parseArgs(argv) {
  const options = { bindingProfile: "compact", commonHost: false, outputRoot: null };
  for (let i = 0; i < argv.length; i += 1) {
    if (parseSelectionArgument(argv[i], options)) continue;
    if (argv[i] === "--output-root") {
      assert.ok(argv[i + 1], "--output-root不能为空。");
      options.outputRoot = path.resolve(root, argv[++i]); continue;
    }
    throw new Error(`unknown_argument:${argv[i]}`);
  }
  return options;
}

if (require.main === module) main();

function main() {
  const options = parseArgs(cliArguments);
  const selection = resolveValidationInputs(root, options, { includeProbes: true });
  const releaseDll = selection.releasePath;
  const runtimeUnderTest = selection.probePath;
  const editorPath = selection.hostPath;
  const editorProvenancePath = selection.hostProvenancePath;
  const requiredInputs = [
    runtimeUnderTest,
    `${runtimeUnderTest}.provenance.json`,
    editorPath,
    editorProvenancePath,
    fixturePath,
  ];
  requiredInputs.push(releaseDll, `${releaseDll}.provenance.json`);
  for (const required of requiredInputs) {
    assert.ok(fs.existsSync(required), `缺少 reload transaction 输入：${required}`);
  }

  const releaseEvidence = { provenance: selection.releaseProvenance };
  const runtimeEvidence = { provenance: selection.probeProvenance };
  const editorProvenance = JSON.parse(
    fs.readFileSync(editorProvenancePath, "utf8"),
  );
  assert.equal(sha256(editorPath), editorProvenance.artifactSha256);

  const runtimeBinary = fs.readFileSync(runtimeUnderTest);
  const forbiddenMarkers = [
    probeMethod,
    "runtime_reload_probe_candidate_bundle_load_failed",
    "runtime_reload_probe_object_rebind_failed",
    "runtime_reload_probe_instance_restore_failed",
    "runtime_reload_probe_rollback_load_failed",
    "runtime_reload_probe_object_release_failed",
    "candidate-object-rebind",
    "candidate-instance-restore",
    "preflight-object-disposed",
  ];
  const releaseBinary = fs.readFileSync(releaseDll);
  const binaryForbiddenMarkersAbsent = forbiddenMarkers.every(
    (marker) => !binaryContains(releaseBinary, marker),
  );
  assert.equal(
    binaryForbiddenMarkersAbsent,
    true,
    "正式 Windows V8 DLL 含 reload transaction probe 标记。",
  );
  assert.equal(binaryContains(runtimeBinary, probeMethod), true);

  const runId = `${Date.now()}-${process.pid}`;
  const evidenceRootName = "windows-v8-runtime-reload-transaction";
  const runRoot = path.join(options.outputRoot || path.join(root, ".generated-checks", evidenceRootName), runId);
  const purityProject = path.join(runRoot, "release-purity-project");
  const probeProject = path.join(
    runRoot,
    "probe-project", "godot-js-bridge-demo",
  );
  fs.mkdirSync(runRoot, { recursive: true });

  prepareMinimalProject(purityProject, releaseDll, options.typedHostMode);
  const purityScript = path.join(
    purityProject,
    "tests", "headless_reload_transaction_release_purity.gd",
  );
  writeText(purityScript, releasePuritySource());
  const purityRun = runGodot(
    purityProject,
    "res://tests/headless_reload_transaction_release_purity.gd",
    180000,
    editorPath,
    options.typedHostMode,
  );
  writeText(path.join(runRoot, "release-purity.log"), purityRun.output);
  assert.equal(purityRun.status, 0, purityRun.output);
  const purity = parseMarker(
    purityRun.output,
    "windows_v8_reload_transaction_release_purity:",
  );
  assert.equal(purity.probeMethodVisible, false);

  copyProject(sourceProjectDir, probeProject);
  copyProject(
    sourceSampleGameDir,
    path.join(runRoot, "probe-project", "sample-game"),
  );
  const stagedProbeArtifacts = stageRuntime(probeProject, runtimeUnderTest, options.typedHostMode);
  const transactionRun = runGodot(
    probeProject,
    "res://tests/headless_windows_v8_reload_transaction_validation.gd",
    300000,
    editorPath,
    options.typedHostMode,
  );
  const transactionLog = path.join(runRoot, "transaction.log");
  writeText(transactionLog, transactionRun.output);
  if (transactionRun.stdout) process.stdout.write(transactionRun.stdout);
  if (transactionRun.stderr) process.stderr.write(transactionRun.stderr);
  assert.equal(transactionRun.status, 0, transactionRun.output);
  assert.doesNotMatch(
    transactionRun.output,
    /ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:|SCRIPT ERROR:/u,
  );
  assert.match(
    transactionRun.output,
    /windows_v8_reload_transaction_validation_passed/u,
  );
  const transactionReport = parseMarker(
    transactionRun.output,
    "windows_v8_reload_transaction_report:",
  );
  assert.equal(transactionReport.ok, true);
  assert.equal(transactionReport.initialInstanceCount, 3);
  assert.equal(transactionReport.rollbackCaseCount, 8);
  assert.equal(transactionReport.manifestPreflightAtomic, true);
  assert.equal(transactionReport.cachedSourceRollback, true);
  assert.equal(transactionReport.recoveryClosed, true);
  assert.equal(transactionReport.disposedPreflightAtomic, true);
  assert.equal(transactionReport.staleRecordRemoved, true);
  assert.equal(transactionReport.payloadHandleRemoved, true);
  assert.equal(transactionReport.exitTreeIdentityPreserved, true);
  assert.equal(transactionReport.dispatcherBackend, "native-typed-binding");
  assert.equal(transactionReport.engine, "v8");
  const teardown = transactionReport.lastBackendSessionTeardown;
  assert.equal(teardown.ok, true);
  assert.equal(teardown.allBackendsDisposed, true);
  assert.equal(teardown.nativeVariantSafepointError, 0);
  assert.equal(teardown.nativeVariantTeardownError, 0);
  const arena = teardown.typedObjectArenaAfter;
  for (const [key, expected] of Object.entries({
    disposed: true,
    teardownCompleted: true,
    engineObjectHostSessionOpen: false,
    activeRecordCount: 0,
    engineObjectHostLiveBindingCount: 0,
    engineObjectHostCallbacksInFlight: 0,
    pendingGcReleaseCount: 0,
    pendingNativeDestroyCount: 0,
    pendingRefTransitionCount: 0,
    jsOwnedNodeCount: 0,
    rejectedRefTransitionCount: 0,
  })) {
    assert.equal(arena[key], expected, `typedObjectArenaAfter.${key}`);
  }

  const worktreeStatus = git(["status", "--porcelain=v1", "-z"]);
  const report = {
    schema: "godottsx-windows-v8-reload-transaction-validation-v1",
    validationMode: "engine-object-host-v1-release-and-test-probes",
    bindingProfile: selection.bindingProfile,
    completedAt: new Date().toISOString(),
    sourceCommit: git(["rev-parse", "HEAD"]).trim(),
    worktreeDirty: worktreeStatus.length > 0,
    worktreeStatusSha256: crypto
      .createHash("sha256")
      .update(worktreeStatus)
      .digest("hex"),
    releaseRuntime: artifactSummary(releaseEvidence.provenance, releaseDll),
    runtimeUnderTest: artifactSummary(
      runtimeEvidence.provenance,
      runtimeUnderTest,
    ),
    testProbeRuntime: artifactSummary(runtimeEvidence.provenance, runtimeUnderTest),
    editor: {
      path: path.relative(root, editorPath),
      sha256: editorProvenance.artifactSha256,
      inputFingerprint: editorProvenance.inputFingerprint,
      commonHost: selection.commonHost,
    },
    releasePurity: purity,
    binaryForbiddenMarkersAbsent,
    transaction: transactionReport,
    stagedProbeArtifacts,
    fixture: fileEvidence(fixturePath),
    runner: fileEvidence(__filename),
    releasePurityCommand: purityRun.command,
    transactionCommand: transactionRun.command,
    releasePurityLog: fileEvidence(path.join(runRoot, "release-purity.log")),
    transactionLog: fileEvidence(transactionLog),
    passed: true,
    finalCommercialClaimAllowed: false,
  };
  const reportPath = path.join(runRoot, "report.json");
  writeJson(reportPath, report);
  if (options.outputRoot === null) writeJson(
    path.join(
      root,
      ".generated-checks", evidenceRootName,
      "latest.json",
    ),
    report,
  );
  console.log(
    `Windows V8 reload transaction 验证通过（${report.validationMode}）：${path.relative(root, reportPath)}`,
  );
}

function windowsBuild(testProbes) {
  return createWindowsV8BuildDescriptor({ testProbes });
}

function artifactSummary(provenance, artifactPath) {
  return {
    path: path.relative(root, artifactPath),
    sha256: provenance.artifactSha256,
    inputFingerprint: provenance.inputFingerprint,
    runtimeVariant: provenance.build.runtimeVariant,
    lifetimeBackend: provenance.build.lifetimeBackend,
    testProbes: provenance.build.testProbes,
  };
}

function prepareMinimalProject(projectDir, runtimeDll, typedHostMode) {
  fs.mkdirSync(projectDir, { recursive: true });
  writeText(
    path.join(projectDir, "project.godot"),
    "[application]\nconfig/name=\"GodotTSX reload transaction release purity\"\n",
  );
  const addonDir = path.join(projectDir, "addons", "godottsx_runtime");
  fs.mkdirSync(addonDir, { recursive: true });
  fs.copyFileSync(
    path.join(
      sourceProjectDir,
      "addons", "godottsx_runtime", "godottsx_runtime.gdextension",
    ),
    path.join(addonDir, "godottsx_runtime.gdextension"),
  );
  stageRuntime(projectDir, runtimeDll, typedHostMode);
}

function copyProject(source, target) {
  copyValidationProject(source, target);
}

function stageRuntime(projectDir, runtimeDll, typedHostMode) {
  const staged = [];
  for (const configuration of ["release", "debug"]) {
    const target = path.join(
      projectDir,
      "addons", "godottsx_runtime", "bin", "windows", configuration,
      "godottsx_runtime.dll",
    );
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(runtimeDll, target);
    const sourceProvenance = `${runtimeDll}.provenance.json`;
    if (fs.existsSync(sourceProvenance)) {
      fs.copyFileSync(sourceProvenance, `${target}.provenance.json`);
    }
    assert.equal(sha256(target), sha256(runtimeDll));
    staged.push({
      configuration,
      path: path.relative(root, target),
      sha256: sha256(target),
    });
  }
  writeJson(
    path.join(
      projectDir,
      "addons", "godottsx_runtime", "native-runtime-selection.json",
    ),
    {
      engine: "v8",
      platform: "windows",
      commercialSelectable: true,
      dependencyStatus: "closed",
      typedHostMode: typedHostMode || "engine-typed-host-required",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
        dispatcherBackend: "native-typed-binding",
      },
    },
  );
  const godotDir = path.join(projectDir, ".godot");
  fs.mkdirSync(godotDir, { recursive: true });
  writeText(
    path.join(godotDir, "extension_list.cfg"),
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
  );
  writeText(path.join(godotDir, ".gdignore"), "");
  writeText(path.join(godotDir, "global_script_class_cache.cfg"), "list=[]\n");
  return staged;
}

function runGodot(projectDir, script, timeout, editorPath, typedHostMode) {
  const args = ["--headless", "--path", projectDir, "--script", script];
  const env = {
    ...process.env,
    GODOTTSX_ENGINE_TYPED_HOST_MODE: typedHostMode || "engine-typed-host-required",
    GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
  };
  delete env.GODOTTSX_NATIVE_TRACE;
  const result = spawnSync(editorPath, args, {
    cwd: root,
    encoding: "utf8",
    env,
    timeout,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    output: `${result.stdout || ""}${result.stderr || ""}`,
    command: { executable: editorPath, args, timeoutMs: timeout },
  };
}

function releasePuritySource() {
  return `extends SceneTree

func _init() -> void:
  var runtime := GodotTSXRuntime.new()
  root.add_child(runtime)
  var method_name := &"${probeMethod}"
  var visible := runtime.has_method(method_name) or ClassDB.class_has_method(&"GodotTSXRuntime", method_name)
  print("windows_v8_reload_transaction_release_purity:%s" % JSON.stringify({"probeMethodVisible": visible}))
  root.remove_child(runtime)
  runtime.free()
  quit(1 if visible else 0)
`;
}

function parseMarker(output, marker) {
  const line = String(output).split(/\r?\n/u).find(
    (item) => item.startsWith(marker),
  );
  assert.ok(line, `输出缺少 ${marker}`);
  return JSON.parse(line.slice(marker.length));
}

function binaryContains(buffer, marker) {
  return buffer.indexOf(Buffer.from(marker, "utf8")) >= 0 ||
    buffer.indexOf(Buffer.from(marker, "utf16le")) >= 0;
}

function fileEvidence(filePath) {
  const stats = fs.statSync(filePath);
  return {
    path: path.relative(root, filePath),
    size: stats.size,
    sha256: sha256(filePath),
  };
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function writeText(filePath, text) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, text, "utf8");
}

function writeJson(filePath, value) {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function git(args) {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

module.exports = { parseArgs };
