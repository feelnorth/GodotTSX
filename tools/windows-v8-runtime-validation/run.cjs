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

const root = path.resolve(__dirname, "..", "..");
const sourceProjectDir = path.join(root, "godot-js-bridge-demo");
const sourceSampleGameDir = path.join(root, "sample-game");
const runtimeArtifactPath = path.join(
  sourceProjectDir,
  "addons",
  "godottsx_runtime",
  "bin",
  "windows",
  "release-v8",
  "godottsx_runtime.dll",
);
const runtimeProvenancePath = `${runtimeArtifactPath}.provenance.json`;
const editorPath = path.join(
  root,
  ".tools",
  "godot-4.6.2-src",
  "bin",
  "godot.windows.editor.x86_64.exe",
);
const editorProvenancePath = path.join(
  root,
  ".generated-checks",
  "engine-typed-host-build",
  "windows-editor.provenance.json",
);

function parseArgs(argv) {
  const options = { mode: "stability" };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--mode") {
      options.mode = String(argv[++index] || "").trim();
      continue;
    }
    throw new Error(`unknown_argument:${argument}`);
  }
  assert.ok(
    options.mode === "stability" || options.mode === "soak",
    "--mode 只允许 stability 或 soak。",
  );
  return options;
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function git(command) {
  const result = spawnSync("git", command, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

// 长会话/稳定性验证只需要可运行的 Godot 场景、TS 资源和当前 Windows Runtime。
// 工程内历史生成物、导出模板和其他平台二进制不属于本次进程的输入；复制它们会把
// 无关的旧证据带入新 run，既拖慢采集，也会污染独立进程的 provenance 边界。
const PROJECT_COPY_EXCLUDED_DIRECTORIES = [
  ".godot",
  ".generated-checks",
  "build",
  "export_templates",
  "addons/godottsx_runtime/bin",
];

function shouldExcludeProjectCopyPath(relativePath) {
  const normalized = String(relativePath || "").split(path.sep).join("/");
  return PROJECT_COPY_EXCLUDED_DIRECTORIES.some(
    (directory) => normalized === directory || normalized.startsWith(`${directory}/`),
  );
}

function copyProject(source, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, {
    recursive: true,
    filter(sourcePath) {
      const relative = path.relative(source, sourcePath);
      return !shouldExcludeProjectCopyPath(relative);
    },
  });
}

function stageV8Runtime(projectDir, runtimeInput = {}) {
  const sourceArtifactPath = path.resolve(runtimeInput.artifactPath || runtimeArtifactPath);
  const sourceProvenancePath = `${sourceArtifactPath}.provenance.json`;
  assert.ok(fs.existsSync(sourceArtifactPath), `缺少 Windows V8 Runtime artifact：${sourceArtifactPath}`);
  assert.ok(fs.existsSync(sourceProvenancePath), `缺少 Windows V8 Runtime provenance：${sourceProvenancePath}`);
  const staged = [];
  for (const configuration of ["release", "debug"]) {
    const targetDir = path.join(
      projectDir,
      "addons",
      "godottsx_runtime",
      "bin",
      "windows",
      configuration,
    );
    fs.mkdirSync(targetDir, { recursive: true });
    const targetArtifact = path.join(targetDir, "godottsx_runtime.dll");
    fs.copyFileSync(sourceArtifactPath, targetArtifact);
    fs.copyFileSync(sourceProvenancePath, `${targetArtifact}.provenance.json`);
    const targetSha256 = sha256(targetArtifact);
    assert.equal(targetSha256, sha256(sourceArtifactPath));
    staged.push({ configuration, path: path.relative(root, targetArtifact), sha256: targetSha256 });
  }

  writeJson(
    path.join(projectDir, "addons", "godottsx_runtime", "native-runtime-selection.json"),
    {
      engine: "v8",
      platform: "windows",
      commercialSelectable: true,
      dependencyStatus: "closed",
      typedHostMode: runtimeInput.typedHostMode || "engine-typed-host-required",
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
  fs.writeFileSync(path.join(godotDir, "global_script_class_cache.cfg"), "list=[]\n", "utf8");
  return staged;
}

function parseMetrics(mode, output) {
  if (mode === "stability") {
    const match = output.match(
      /runtime_stability_validation_passed\s+dispatcherBackend=native-typed-binding\s+engine=([A-Za-z0-9_-]+)/u,
    );
    assert.ok(match, "V8 stability 输出缺少通过标记和 engine。" );
    assert.equal(match[1], "v8", "V8 stability 实际运行引擎不为 v8。" );
    return { dispatcherBackend: "native-typed-binding", engine: match[1] };
  }
  const match = output.match(
    /runtime_soak_validation_passed\s+samples=(\d+)\s+dispatch=(\d+)\s+avgDispatchMs=([0-9]+(?:\.[0-9]+)?)\s+peakMemory=(\d+)\s+firstMemory=(\d+)\s+lastMemory=(\d+)\s+memoryDelta=(-?\d+)\s+dispatcherBackend=([A-Za-z0-9_-]+)\s+engine=([A-Za-z0-9_-]+)/u,
  );
  assert.ok(match, "V8 soak 输出缺少完整通过指标。" );
  assert.equal(match[8], "native-typed-binding");
  assert.equal(match[9], "v8", "V8 soak 实际运行引擎不为 v8。" );
  return {
    sampleCount: Number(match[1]),
    dispatchCount: Number(match[2]),
    avgDispatchMs: Number(match[3]),
    peakMemory: Number(match[4]),
    firstMemory: Number(match[5]),
    lastMemory: Number(match[6]),
    memoryDelta: Number(match[7]),
    dispatcherBackend: match[8],
    engine: match[9],
  };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  assert.ok(fs.existsSync(editorPath), `缺少 Engine Typed Host editor：${editorPath}`);
  assert.ok(fs.existsSync(editorProvenancePath), "缺少 Engine Typed Host editor provenance。" );
  assert.ok(fs.existsSync(runtimeProvenancePath), "缺少 Windows V8 Runtime provenance。" );

  const runtimeEvidence = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: runtimeArtifactPath,
    artifactLabel: `windows-v8-runtime-${options.mode}`,
    requireProvenance: true,
    expectedBuild: createWindowsV8BuildDescriptor(),
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root, { target: "template_release" }),
  });
  const runtimeProvenance = runtimeEvidence.provenance;
  const editorProvenance = JSON.parse(fs.readFileSync(editorProvenancePath, "utf8"));
  assert.equal(sha256(editorPath), editorProvenance.artifactSha256);

  const runId = `${Date.now()}-${process.pid}`;
  const runRoot = path.join(
    root,
    ".generated-checks",
    `windows-v8-runtime-${options.mode}`,
    runId,
  );
  const projectDir = path.join(runRoot, "project", "godot-js-bridge-demo");
  copyProject(sourceProjectDir, projectDir);
  copyProject(
    sourceSampleGameDir,
    path.join(runRoot, "project", "sample-game"),
  );
  const stagedArtifacts = stageV8Runtime(projectDir);

  const script = options.mode === "stability"
    ? "res://tests/headless_native_runtime_stability_validation.gd"
    : "res://tests/headless_native_runtime_soak_validation.gd";
  const args = ["--headless", "--path", projectDir, "--script", script];
  const env = {
    ...process.env,
    GODOTTSX_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required",
    GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
  };
  delete env.GODOTTSX_NATIVE_TRACE;
  if (process.env.GODOTTSX_V8_RUNTIME_TRACE === "1") {
    env.GODOTTSX_NATIVE_TRACE = "1";
  }
  if (options.mode === "soak") {
    env.GODOTTSX_SOAK_DISPATCH_COUNT =
      process.env.GODOTTSX_V8_SOAK_DISPATCH_COUNT || "50000";
    env.GODOTTSX_SOAK_SAMPLE_INTERVAL =
      process.env.GODOTTSX_V8_SOAK_SAMPLE_INTERVAL || "500";
    env.GODOTTSX_SOAK_MIN_SAMPLES = String(
      Math.floor(
        Number(env.GODOTTSX_SOAK_DISPATCH_COUNT) /
        Number(env.GODOTTSX_SOAK_SAMPLE_INTERVAL),
      ),
    );
    env.GODOTTSX_SOAK_MAX_AVG_DISPATCH_MS =
      process.env.GODOTTSX_V8_SOAK_MAX_AVG_DISPATCH_MS || "2";
    env.GODOTTSX_SOAK_MAX_PEAK_MEMORY_BYTES =
      process.env.GODOTTSX_V8_SOAK_MAX_PEAK_MEMORY_BYTES || "67108864";
    env.GODOTTSX_SOAK_MAX_MEMORY_DELTA_BYTES =
      process.env.GODOTTSX_V8_SOAK_MAX_MEMORY_DELTA_BYTES || "4194304";
  }

  const startedAt = new Date().toISOString();
  const started = Date.now();
  const result = spawnSync(editorPath, args, {
    cwd: root,
    encoding: "utf8",
    env,
    timeout: options.mode === "soak" ? 600000 : 180000,
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  const logPath = path.join(runRoot, "process.log");
  fs.writeFileSync(logPath, output, "utf8");
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;

  const metrics = result.status === 0 ? parseMetrics(options.mode, output) : {};
  const worktreeStatus = git(["status", "--porcelain=v1", "-z"]);
  const report = {
    schema: "godottsx-windows-v8-runtime-validation-v1",
    mode: options.mode,
    startedAt,
    completedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    sourceCommit: git(["rev-parse", "HEAD"]).trim(),
    worktreeDirty: worktreeStatus.length > 0,
    worktreeStatusSha256: crypto.createHash("sha256").update(worktreeStatus).digest("hex"),
    runtime: {
      artifactPath: path.relative(root, runtimeArtifactPath),
      sha256: runtimeProvenance.artifactSha256,
      inputFingerprint: runtimeProvenance.inputFingerprint,
      runtimeVariant: "v8",
      lifetimeBackend: runtimeProvenance.build.lifetimeBackend,
      testProbes: false,
    },
    editor: {
      artifactPath: path.relative(root, editorPath),
      sha256: editorProvenance.artifactSha256,
      inputFingerprint: editorProvenance.inputFingerprint,
    },
    stagedArtifacts,
    command: { executable: editorPath, args, timeoutMs: options.mode === "soak" ? 600000 : 180000 },
    environment: {
      GODOTTSX_ENGINE_TYPED_HOST_MODE: env.GODOTTSX_ENGINE_TYPED_HOST_MODE,
      GODOTTSX_EXPECTED_RUNTIME_ENGINE: env.GODOTTSX_EXPECTED_RUNTIME_ENGINE,
      GODOTTSX_NATIVE_TRACE: env.GODOTTSX_NATIVE_TRACE || null,
      GODOTTSX_SOAK_DISPATCH_COUNT: env.GODOTTSX_SOAK_DISPATCH_COUNT || null,
      GODOTTSX_SOAK_SAMPLE_INTERVAL: env.GODOTTSX_SOAK_SAMPLE_INTERVAL || null,
      GODOTTSX_SOAK_MIN_SAMPLES: env.GODOTTSX_SOAK_MIN_SAMPLES || null,
      GODOTTSX_SOAK_MAX_AVG_DISPATCH_MS: env.GODOTTSX_SOAK_MAX_AVG_DISPATCH_MS || null,
      GODOTTSX_SOAK_MAX_PEAK_MEMORY_BYTES: env.GODOTTSX_SOAK_MAX_PEAK_MEMORY_BYTES || null,
      GODOTTSX_SOAK_MAX_MEMORY_DELTA_BYTES: env.GODOTTSX_SOAK_MAX_MEMORY_DELTA_BYTES || null,
    },
    exitCode: result.status,
    metrics,
    rawLogPath: path.relative(root, logPath),
    rawLogSha256: sha256(logPath),
    passed: result.status === 0,
    finalCommercialClaimAllowed: false,
  };
  const reportPath = path.join(runRoot, "report.json");
  writeJson(reportPath, report);
  writeJson(
    path.join(root, ".generated-checks", `windows-v8-runtime-${options.mode}`, "latest.json"),
    report,
  );

  assert.equal(result.status, 0, output);
  assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/u);
  console.log(
    `Windows V8 ${options.mode} 验证通过：${path.relative(root, reportPath)}；runtime=${runtimeProvenance.artifactSha256}`,
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  copyProject,
  editorPath,
  editorProvenancePath,
  git,
  root,
  runtimeArtifactPath,
  runtimeProvenancePath,
  sha256,
  shouldExcludeProjectCopyPath,
  sourceProjectDir,
  sourceSampleGameDir,
  stageV8Runtime,
  writeJson,
};
