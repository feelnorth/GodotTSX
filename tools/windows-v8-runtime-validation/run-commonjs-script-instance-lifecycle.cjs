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
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const {
  buildMiniGameJsResources,
} = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..", "..");
const sourceProject = path.join(root, "godot-js-bridge-demo");
const runtimeDll = path.join(
  sourceProject,
  "addons", "godottsx_runtime", "bin", "windows", "release-v8",
  "godottsx_runtime.dll",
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
const fixtureRelative = path.join(
  "tests",
  "headless_windows_v8_commonjs_script_instance_lifecycle_validation.gd",
);
const fixturePath = path.join(sourceProject, fixtureRelative);

main();

function main() {
  for (const required of [
    runtimeDll,
    `${runtimeDll}.provenance.json`,
    editorPath,
    editorProvenancePath,
    fixturePath,
  ]) {
    assert.ok(fs.existsSync(required), `缺少 CommonJS ScriptInstance 生命周期输入：${required}`);
  }

  const runtimeEvidence = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: runtimeDll,
    artifactLabel: "windows-v8-commonjs-script-instance-lifecycle",
    requireProvenance: true,
    expectedBuild: createWindowsV8BuildDescriptor(),
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root, {
      target: "template_release",
    }),
  });
  const editorProvenance = readJson(editorProvenancePath);
  assert.equal(sha256(editorPath), editorProvenance.artifactSha256);

  const runId = `${Date.now()}-${process.pid}`;
  const runRoot = path.join(
    root,
    ".generated-checks", "windows-v8-commonjs-script-instance-lifecycle",
    runId,
  );
  const projectDir = path.join(runRoot, "project", "godot-js-bridge-demo");
  copyProject(sourceProject, projectDir);
  const stagedNativeJsResources = stageNativeJsResources(projectDir);
  const stagedArtifacts = stageRuntime(projectDir);

  const importExecution = importProject(projectDir);
  fs.mkdirSync(runRoot, { recursive: true });
  fs.writeFileSync(
    path.join(runRoot, "import.log"),
    importExecution.output,
    "utf8",
  );
  assert.equal(importExecution.status, 0, importExecution.output);
  assert.doesNotMatch(
    importExecution.output,
    /SCRIPT ERROR:|Fatal error|Check failed:/u,
  );

  const execution = runGodot(projectDir);
  fs.writeFileSync(
    path.join(runRoot, "runtime.log"),
    execution.output,
    "utf8",
  );
  if (execution.stdout) process.stdout.write(execution.stdout);
  if (execution.stderr) process.stderr.write(execution.stderr);
  assert.equal(execution.status, 0, execution.output);
  assert.doesNotMatch(
    execution.output,
    /SCRIPT ERROR:|ObjectDB instances leaked|Leaked instance:|Fatal error|Check failed:/u,
  );
  assert.match(
    execution.output,
    /windows_v8_commonjs_script_instance_lifecycle_validation_passed/u,
  );
  const lifecycle = parseMarker(
    execution.output,
    "windows_v8_commonjs_script_instance_lifecycle_report:",
  );
  assert.equal(lifecycle.ok, true);
  assert.equal(lifecycle.engine, "v8");
  assert.equal(lifecycle.typedHostMode, "engine-typed-host-required");
  assert.equal(lifecycle.detachedIdentityPreserved, true);
  assert.equal(lifecycle.reentryIdentityPreserved, true);
  assert.equal(lifecycle.managerDestroyHookObserved, true);
  assert.equal(lifecycle.finalRecordCount, 0);
  assert.equal(lifecycle.finalActiveCount, 0);
  assert.equal(lifecycle.releasedPayloadStoreCount, 2);
  assert.equal(
    lifecycle.finalPayloadStoreTotal,
    lifecycle.initialPayloadStoreTotal - lifecycle.releasedPayloadStoreCount,
  );

  const worktreeStatus = git(["status", "--porcelain=v1", "-z"]);
  const report = {
    schema: "godottsx-windows-v8-commonjs-script-instance-lifecycle-v1",
    completedAt: new Date().toISOString(),
    sourceCommit: git(["rev-parse", "HEAD"]).trim(),
    worktreeDirty: worktreeStatus.length > 0,
    worktreeStatusSha256: crypto
      .createHash("sha256")
      .update(worktreeStatus)
      .digest("hex"),
    runtime: {
      path: path.relative(root, runtimeDll),
      sha256: runtimeEvidence.provenance.artifactSha256,
      sourceFingerprint: runtimeEvidence.provenance.sourceFingerprint,
      inputFingerprint: runtimeEvidence.provenance.inputFingerprint,
      build: runtimeEvidence.provenance.build,
    },
    editor: {
      path: path.relative(root, editorPath),
      sha256: editorProvenance.artifactSha256,
      inputFingerprint: editorProvenance.inputFingerprint,
    },
    fixture: fileEvidence(fixturePath),
    runner: fileEvidence(__filename),
    stagedNativeJsResources,
    stagedArtifacts,
    importCommand: importExecution.command,
    importLog: fileEvidence(path.join(runRoot, "import.log")),
    command: execution.command,
    lifecycle,
    log: fileEvidence(path.join(runRoot, "runtime.log")),
    passed: true,
    finalCommercialClaimAllowed: false,
  };
  const reportPath = path.join(runRoot, "report.json");
  writeJson(reportPath, report);
  writeJson(
    path.join(
      root,
      ".generated-checks", "windows-v8-commonjs-script-instance-lifecycle",
      "latest.json",
    ),
    report,
  );
  console.log(
    `Windows V8 CommonJS ScriptInstance 生命周期验证通过：${path.relative(root, reportPath)}`,
  );
}

function stageNativeJsResources(projectDir) {
  const sourceDir = path.join(root, "sample-game", "basketball");
  const outputDir = path.join(projectDir, "native-js", "basketball");
  const result = buildMiniGameJsResources({
    root,
    sourceDir,
    outputDir,
    commercial: true,
  });
  const packageGodotModule = path.join(
    outputDir,
    "node_modules", "godottsx", "godot.js",
  );
  assert.ok(
    result.resources.includes("node_modules/godottsx/godot.js"),
    "CommonJS ScriptInstance fixture 缺少 GodotTSX package Godot 模块声明。",
  );
  assert.ok(
    fs.existsSync(packageGodotModule),
    "CommonJS ScriptInstance fixture 缺少 GodotTSX package Godot 模块文件。",
  );
  return {
    mode: result.mode,
    commercial: result.commercial,
    resourceCount: result.resources.length,
    resourcesSha256: crypto
      .createHash("sha256")
      .update(`${result.resources.join("\n")}\n`)
      .digest("hex"),
    packageGodotModule: fileEvidence(packageGodotModule),
  };
}

function copyProject(source, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, {
    recursive: true,
    filter(sourcePath) {
      const relative = path.relative(source, sourcePath);
      if (!relative) return true;
      const first = relative.split(path.sep)[0];
      return ![".godot", "build"].includes(first);
    },
  });
}

function stageRuntime(projectDir) {
  const staged = [];
  for (const configuration of ["release-v8", "release", "debug"]) {
    const target = path.join(
      projectDir,
      "addons", "godottsx_runtime", "bin", "windows", configuration,
      "godottsx_runtime.dll",
    );
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(runtimeDll, target);
    fs.copyFileSync(`${runtimeDll}.provenance.json`, `${target}.provenance.json`);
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
      schemaVersion: 2,
      engine: "v8",
      platform: "windows",
      commercialSelectable: false,
      dependencyStatus: "present",
      targetEvidenceRequired: true,
      targetEvidenceClosed: false,
      typedHostMode: "engine-typed-host-required",
      runtimeBackend: {
        engine: "v8",
        runtimeKind: "embedded-js",
        dispatcherBackend: "native-typed-binding",
      },
    },
  );
  const godotDir = path.join(projectDir, ".godot");
  fs.mkdirSync(godotDir, { recursive: true });
  fs.writeFileSync(
    path.join(godotDir, "extension_list.cfg"),
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );
  fs.writeFileSync(path.join(godotDir, ".gdignore"), "", "utf8");
  return staged;
}

function importProject(projectDir) {
  return runGodotProcess(projectDir, [
    "--headless",
    "--path", projectDir,
    "--recovery-mode",
    "--import",
  ]);
}

function runGodot(projectDir) {
  const args = [
    "--headless",
    "--path", projectDir,
    "--script", `res://${fixtureRelative.replace(/\\/gu, "/")}`,
    "--quit-after", "600",
  ];
  return runGodotProcess(projectDir, args);
}

function runGodotProcess(projectDir, args) {
  const userHome = path.join(path.dirname(projectDir), "godot-user-home");
  const env = {
    ...process.env,
    APPDATA: userHome,
    XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    GODOTTSX_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required",
    GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
  };
  delete env.GODOTTSX_NATIVE_TRACE;
  fs.mkdirSync(env.XDG_CONFIG_HOME, { recursive: true });
  const result = spawnSync(editorPath, args, {
    cwd: root,
    env,
    encoding: "utf8",
    timeout: 600000,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    output: `${result.stdout || ""}${result.stderr || ""}`,
    command: {
      executable: path.relative(root, editorPath),
      args,
      timeoutMs: 600000,
    },
  };
}

function parseMarker(output, marker) {
  const line = String(output).split(/\r?\n/gu).find(
    (item) => item.startsWith(marker),
  );
  assert.ok(line, `输出缺少 ${marker}`);
  return JSON.parse(line.slice(marker.length));
}

function fileEvidence(filePath) {
  const stat = fs.statSync(filePath);
  return {
    path: path.relative(root, filePath),
    size: stat.size,
    sha256: sha256(filePath),
  };
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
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
