#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  ensureRegisteredGodotPatch,
} = require("./registered-godot-patch.cjs");

const root = path.resolve(__dirname, "..", "..");
const GODOT_BASE_SHA = "001aa128b1cd80dc4e47e823c360bccf45ed6bad";
const GODOT_EDITOR_TRANSLATION_PATCH_ID = "split-editor-translation-sources";
const COMPILER_RESOURCE_OPTIONS = "/cgthreads1";
const checkOnly = process.argv.includes("--check");
const unknownArguments = process.argv.slice(2).filter((arg) => arg !== "--check");
if (unknownArguments.length > 0) {
  throw new Error(`未知参数：${unknownArguments.join(", ")}`);
}
if (process.platform !== "win32") {
  throw new Error("Engine Typed Host Windows editor 只能在 Windows 上构建。");
}

const godotSourceDir = path.join(root, ".tools", "godot-4.6.2-src");
const moduleDir = path.join(root, "native", "jsbradge_engine_typed_host");
const artifactPath = path.join(
  godotSourceDir,
  "bin",
  "godot.windows.editor.x86_64.exe",
);
const consoleArtifactPath = path.join(
  godotSourceDir,
  "bin",
  "godot.windows.editor.x86_64.console.exe",
);
const provenancePath = path.join(
  root,
  ".generated-checks/engine-typed-host-build/windows-editor.provenance.json",
);
const msgfmtDirectory = path.join(
  root,
  "tools",
  "engine-typed-host-build",
  "gettext",
);
const msgfmtScriptPath = path.join(msgfmtDirectory, "msgfmt.cjs");
const msgfmtCommandPath = path.join(msgfmtDirectory, "msgfmt.cmd");
const translationCompilerStampPath = path.join(
  root,
  ".generated-checks/engine-typed-host-build/windows-editor-msgfmt-input.json",
);
const godotPatchRegistryPath = path.join(
  root,
  "third_party",
  "godot-engine-patches",
  "registry.json",
);
const registeredPatchHelperPath = path.join(
  root,
  "tools",
  "engine-typed-host-build",
  "registered-godot-patch.cjs",
);
const inheritedPath = Object.entries(process.env)
  .find(([name]) => name.toLowerCase() === "path")?.[1] || "";
const buildEnvironment = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !["path", "cl", "_cl_"].includes(name.toLowerCase()),
  ),
);
buildEnvironment.PATH = `${msgfmtDirectory}${path.delimiter}${inheritedPath}`;
buildEnvironment.CL = COMPILER_RESOURCE_OPTIONS;
const buildArguments = [
  "-m",
  "SCons",
  "-C",
  godotSourceDir,
  "-j1",
  "platform=windows",
  "target=editor",
  "arch=x86_64",
  "d3d12=no",
  "module_GodotJS_enabled=no",
  `custom_modules=${moduleDir.replace(/\\/g, "/")}`,
];

const godotSourceHead = verifyGodotCoreBaseline();
const editorTranslationPatch = ensureRegisteredGodotPatch({
  root,
  godotSourceDir,
  registryPath: godotPatchRegistryPath,
  patchId: GODOT_EDITOR_TRANSLATION_PATCH_ID,
  apply: !checkOnly,
});

if (!checkOnly) {
  prepareTranslationCompilerInputs();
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
  writeTranslationCompilerStamp();
  const evidence = buildEvidence();
  fs.mkdirSync(path.dirname(provenancePath), { recursive: true });
  fs.writeFileSync(provenancePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
  console.log(`engine_typed_host_windows_editor:${relative(artifactPath)}`);
  console.log(`engine_typed_host_windows_editor_sha256:${evidence.artifactSha256}`);
  console.log(`engine_typed_host_windows_input_sha256:${evidence.inputFingerprint}`);
} else {
  const expected = readJson(provenancePath, "Windows Engine Typed Host 新鲜度证据");
  const actual = buildEvidence();
  if (JSON.stringify(expected) !== JSON.stringify(actual)) {
    throw new Error(
      `engine_typed_host_windows_editor_stale:expected=${expected.inputFingerprint || "missing"};actual=${actual.inputFingerprint}`,
    );
  }
  console.log("Windows Engine Typed Host editor 产物新鲜度校验通过。");
}

function buildEvidence() {
  for (const filePath of [artifactPath, consoleArtifactPath]) {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error(`Windows Engine Typed Host editor 产物不存在：${filePath}`);
    }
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
    (input) => input.path === "native/jsbradge_runtime/core/jsbradge_engine_typed_host_abi.h",
  );
  const engineObjectHostAbi = inputs.find(
    (input) => input.path === "native/jsbradge_runtime/core/jsbradge_engine_object_host_abi.h",
  );
  if (!engineTypedHostAbi || !engineObjectHostAbi) {
    throw new Error("engine_host_windows_editor_abi_input_missing");
  }
  return {
    schemaVersion: 1,
    platform: "windows",
    target: "editor",
    arch: "x86_64",
    d3d12: false,
    godotJsModule: false,
    compilerEnvironment: {
      CL: COMPILER_RESOURCE_OPTIONS,
      _CL_: null,
    },
    translationCompiler: {
      command: relative(msgfmtCommandPath),
      commandSha256: sha256(msgfmtCommandPath),
      implementation: relative(msgfmtScriptPath),
      implementationSha256: sha256(msgfmtScriptPath),
    },
    godotEnginePatch: editorTranslationPatch,
    godotSourceHead,
    customModule: relative(moduleDir),
    artifact: relative(artifactPath),
    artifactBytes: fs.statSync(artifactPath).size,
    artifactSha256: sha256(artifactPath),
    consoleArtifact: relative(consoleArtifactPath),
    consoleArtifactBytes: fs.statSync(consoleArtifactPath).size,
    consoleArtifactSha256: sha256(consoleArtifactPath),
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
    registeredPatchHelperPath,
    godotPatchRegistryPath,
    path.join(
      root,
      "third_party/godot-engine-patches/0001-split-editor-translation-sources.patch",
    ),
    msgfmtCommandPath,
    msgfmtScriptPath,
    ...moduleFiles,
    path.join(
      root,
      "native/jsbradge_runtime/core/jsbradge_engine_typed_host_abi.h",
    ),
    path.join(
      root,
      "native/jsbradge_runtime/core/jsbradge_engine_object_host_abi.h",
    ),
    path.join(godotSourceDir, "version.py"),
    path.join(godotSourceDir, "SConstruct"),
    path.join(godotSourceDir, "editor/SCsub"),
    path.join(godotSourceDir, "editor/editor_builders.py"),
    path.join(godotSourceDir, "core/object/object.h"),
    path.join(godotSourceDir, "core/object/object.cpp"),
    path.join(godotSourceDir, "core/object/method_bind.h"),
    path.join(godotSourceDir, "core/extension/gdextension.h"),
  ].sort((left, right) => relative(left).localeCompare(relative(right)));
}

function translationCompilerFingerprint() {
  return crypto
    .createHash("sha256")
    .update(`${sha256(msgfmtCommandPath)}\n${sha256(msgfmtScriptPath)}\n`)
    .digest("hex");
}

function prepareTranslationCompilerInputs() {
  for (const filePath of [msgfmtCommandPath, msgfmtScriptPath]) {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      throw new Error(`Windows editor 翻译编译器输入不存在：${filePath}`);
    }
  }
  let previousFingerprint = null;
  try {
    previousFingerprint = readJson(
      translationCompilerStampPath,
      "Windows editor msgfmt 输入戳",
    ).fingerprint;
  } catch {
    previousFingerprint = null;
  }
  const fingerprint = translationCompilerFingerprint();
  if (previousFingerprint === fingerprint) return;
  for (const category of ["doc", "editor", "extractable", "property"]) {
    for (const extension of ["cpp", "h"]) {
      fs.rmSync(
        path.join(
          godotSourceDir,
          "editor",
          "translations",
          `${category}_translations.gen.${extension}`,
        ),
        { force: true },
      );
    }
  }
}

function writeTranslationCompilerStamp() {
  fs.mkdirSync(path.dirname(translationCompilerStampPath), { recursive: true });
  fs.writeFileSync(
    translationCompilerStampPath,
    `${JSON.stringify({ fingerprint: translationCompilerFingerprint() }, null, 2)}\n`,
    "utf8",
  );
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
    throw new Error("Godot ObjectDB core 仍含本地修改，拒绝构建正式 Engine Object Host。");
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

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取${label}“${filePath}”：${message}`);
  }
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
