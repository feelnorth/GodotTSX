#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const GODOT_BASE_SHA = "001aa128b1cd80dc4e47e823c360bccf45ed6bad";
const COMPILER_RESOURCE_OPTIONS = "/cgthreads1";
const checkOnly = process.argv.includes("--check");
const unknownArguments = process.argv.slice(2).filter((argument) => argument !== "--check");
if (unknownArguments.length > 0) {
  throw new Error(`未知参数：${unknownArguments.join(", ")}`);
}
if (process.platform !== "win32") {
  throw new Error("Engine Typed Host Windows release template 只能在 Windows 上构建。");
}

const godotSourceDir = path.join(root, ".tools", "godot-4.6.2-src");
const moduleDir = path.join(root, "native", "godottsx_engine_typed_host");
const artifactPath = path.join(
  godotSourceDir,
  "bin",
  "godot.windows.template_release.x86_64.exe",
);
const projectRelativeArtifact = "export_templates/windows_engine_typed_host_release.exe";
const stagedArtifactPath = path.join(root, "godot-js-bridge-demo", ...projectRelativeArtifact.split("/"));
const stagedProvenancePath = `${stagedArtifactPath}.provenance.json`;
const provenancePath = path.join(
  root,
  ".generated-checks/engine-typed-host-build/windows-template-release.provenance.json",
);
const buildEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !["cl", "_cl_"].includes(name.toLowerCase()),
  ),
);
buildEnvironment.CL = COMPILER_RESOURCE_OPTIONS;
const buildArguments = [
  "-m",
  "SCons",
  "-C",
  godotSourceDir,
  "-j1",
  "platform=windows",
  "target=template_release",
  "arch=x86_64",
  "d3d12=no",
  "module_GodotJS_enabled=no",
  `custom_modules=${moduleDir.replace(/\\/g, "/")}`,
];

const godotSourceHead = verifyGodotCoreBaseline();

if (!checkOnly) {
  const result = childProcess.spawnSync(resolvePython(), buildArguments, {
    cwd: root,
    env: buildEnvironment,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  stageArtifact();
  const evidence = buildEvidence();
  writeJson(provenancePath, evidence);
  writeJson(stagedProvenancePath, evidence);
  console.log(`engine_typed_host_windows_template_release:${relative(artifactPath)}`);
  console.log(`engine_typed_host_windows_template_release_staged:${relative(stagedArtifactPath)}`);
  console.log(`engine_typed_host_windows_template_release_sha256:${evidence.artifactSha256}`);
  console.log(`engine_typed_host_windows_template_release_input_sha256:${evidence.inputFingerprint}`);
} else {
  const expected = readJson(provenancePath, "Windows Engine Typed Host release template 新鲜度证据");
  const stagedExpected = readJson(stagedProvenancePath, "项目内 Windows Engine Typed Host release template 来源证据");
  const actual = buildEvidence();
  if (JSON.stringify(expected) !== JSON.stringify(actual) || JSON.stringify(stagedExpected) !== JSON.stringify(actual)) {
    throw new Error(
      `engine_typed_host_windows_template_release_stale:expected=${expected.inputFingerprint || "missing"};actual=${actual.inputFingerprint}`,
    );
  }
  console.log("Windows Engine Typed Host release template 产物与项目 staging 新鲜度校验通过。");
}

function stageArtifact() {
  requireFile(artifactPath, "Windows Engine Typed Host release template 构建产物");
  fs.mkdirSync(path.dirname(stagedArtifactPath), { recursive: true });
  const temporaryPath = `${stagedArtifactPath}.tmp-${process.pid}`;
  fs.rmSync(temporaryPath, { force: true });
  fs.copyFileSync(artifactPath, temporaryPath);
  fs.rmSync(stagedArtifactPath, { force: true });
  fs.renameSync(temporaryPath, stagedArtifactPath);
}

function buildEvidence() {
  requireFile(artifactPath, "Windows Engine Typed Host release template 构建产物");
  requireFile(stagedArtifactPath, "项目内 Windows Engine Typed Host release template");
  const artifactSha256 = sha256(artifactPath);
  const stagedArtifactSha256 = sha256(stagedArtifactPath);
  if (artifactSha256 !== stagedArtifactSha256) {
    throw new Error(
      `engine_typed_host_windows_template_stage_mismatch:source=${artifactSha256};staged=${stagedArtifactSha256}`,
    );
  }
  const inputs = collectInputFiles().map((filePath) => ({
    path: relative(filePath),
    bytes: fs.statSync(filePath).size,
    sha256: sha256(filePath),
  }));
  const inputFingerprint = crypto
    .createHash("sha256")
    .update(inputs.map((input) => `${input.path}\0${input.sha256}\n`).join(""))
    .digest("hex");
  const engineTypedHostAbi = inputs.find(
    (input) => input.path === "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h",
  );
  const engineObjectHostAbi = inputs.find(
    (input) => input.path === "native/godottsx_runtime/core/godottsx_engine_object_host_abi.h",
  );
  if (!engineTypedHostAbi) {
    throw new Error("engine_typed_host_windows_template_abi_input_missing");
  }
  if (!engineObjectHostAbi) {
    throw new Error("engine_object_host_windows_template_abi_input_missing");
  }
  return {
    schemaVersion: 1,
    platform: "windows",
    target: "template_release",
    arch: "x86_64",
    d3d12: false,
    godotJsModule: false,
    compilerEnvironment: {
      CL: COMPILER_RESOURCE_OPTIONS,
      _CL_: null,
    },
    godotSourceHead,
    customModule: relative(moduleDir),
    artifact: relative(artifactPath),
    artifactBytes: fs.statSync(artifactPath).size,
    artifactSha256,
    projectArtifact: projectRelativeArtifact,
    stagedArtifact: relative(stagedArtifactPath),
    stagedArtifactBytes: fs.statSync(stagedArtifactPath).size,
    stagedArtifactSha256,
    engineTypedHostAbiSha256: engineTypedHostAbi.sha256,
    engineObjectHostAbiSha256: engineObjectHostAbi.sha256,
    inputFingerprint,
    inputs,
    command: [relative(resolvePython()), ...buildArguments.map(normalizeArgument)],
  };
}

function collectInputFiles() {
  const moduleFiles = [
    "SCsub",
    "config.py",
    "register_types.cpp",
    "register_types.h",
    "engine_typed_host.cpp",
    "engine_typed_host.h",
    "engine_object_host.cpp",
    "engine_object_host.h",
  ].map((name) => path.join(moduleDir, name));
  return [
    __filename,
    ...moduleFiles,
    path.join(root, "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h"),
    path.join(root, "native/godottsx_runtime/core/godottsx_engine_object_host_abi.h"),
    path.join(godotSourceDir, "version.py"),
    path.join(godotSourceDir, "SConstruct"),
    path.join(godotSourceDir, "core/object/object.h"),
    path.join(godotSourceDir, "core/object/object.cpp"),
    path.join(godotSourceDir, "core/object/method_bind.h"),
    path.join(godotSourceDir, "core/extension/gdextension.h"),
  ].sort((left, right) => relative(left).localeCompare(relative(right)));
}

function verifyGodotCoreBaseline() {
  const headResult = childProcess.spawnSync(
    "git",
    ["-C", godotSourceDir, "rev-parse", "HEAD"],
    { cwd: root, encoding: "utf8", windowsHide: true },
  );
  if (headResult.error) throw headResult.error;
  if (headResult.status !== 0) {
    throw new Error("无法核对 Godot Engine 源码 HEAD。");
  }
  const head = String(headResult.stdout || "").trim();
  if (head !== GODOT_BASE_SHA) {
    throw new Error(`Godot Engine 源码 HEAD 不匹配：expected=${GODOT_BASE_SHA};actual=${head}`);
  }
  const diffResult = childProcess.spawnSync(
    "git",
    ["-C", godotSourceDir, "diff", "--quiet", "--", "core/object/object.h", "core/object/object.cpp"],
    { cwd: root, encoding: "utf8", windowsHide: true },
  );
  if (diffResult.error) throw diffResult.error;
  if (diffResult.status !== 0) {
    throw new Error("Godot ObjectDB core 仍含本地修改，拒绝构建正式 Engine Object Host release template。");
  }
  return head;
}

function resolvePython() {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", "python.exe"),
    "python.exe",
    "python",
  ].filter(Boolean);
  const selected = candidates.find(
    (candidate) => !path.isAbsolute(candidate) || fs.existsSync(candidate),
  );
  if (!selected) throw new Error("未找到可运行 SCons 的 Python。");
  return selected;
}

function requireFile(filePath, label) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new Error(`${label}不存在：${filePath}`);
  }
}

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取${label}“${filePath}”：${message}`);
  }
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function normalizeArgument(value) {
  return String(value).replace(/\\/g, "/");
}
