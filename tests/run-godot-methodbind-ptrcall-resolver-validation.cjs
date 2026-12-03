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
const sourceProject = path.join(root, "godot-js-bridge-demo");
const runtimeDll = path.join(
  sourceProject,
  "addons", "jsbradge_runtime", "bin", "windows", "release-v8",
  "jsbradge_runtime.dll",
);
const validationScript = path.join(
  sourceProject,
  "tests", "headless_methodbind_ptrcall_resolver_validation.gd",
);
const runRoot = path.join(
  root,
  ".generated-checks", "methodbind-ptrcall-resolver",
  `${process.pid}-${Date.now()}`,
);
const projectPath = path.join(runRoot, "project");
const stagedDll = path.join(
  projectPath,
  "addons", "jsbradge_runtime", "bin", "windows", "release-v8",
  "jsbradge_runtime.dll",
);
const stagedScript = path.join(
  projectPath,
  "tests", "headless_methodbind_ptrcall_resolver_validation.gd",
);

assert.ok(fs.existsSync(validationScript), "MethodBind ptrcall resolver validation script is missing.");
const freshness = assertNativeRuntimeArtifactFresh({
  root,
  artifactPath: runtimeDll,
  artifactLabel: "windows-release-v8",
  requireProvenance: true,
  expectedBuild: createWindowsV8BuildDescriptor(),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
});

const godot = resolveGodotExecutable();
let primaryError = null;
let cleanupError = null;
try {
  stageProject();
  const result = spawnSync(godot, [
    "--headless",
    "--path", projectPath,
    "--script", "res://tests/headless_methodbind_ptrcall_resolver_validation.gd",
    "--quit-after", "300",
  ], {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: path.join(runRoot, "user-home"),
      XDG_CONFIG_HOME: path.join(runRoot, "user-home", "xdg-config"),
    },
    encoding: "utf8",
    timeout: 300000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });

  const output = `${result.stdout || ""}${result.stderr || ""}`;
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, output);
  assert.match(output, /methodbind_ptrcall_resolver_validation_passed/);
  assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/);
  assert.equal(sha256(stagedDll), freshness.provenance.artifactSha256);
} catch (error) {
  primaryError = error;
} finally {
  try {
    removeGeneratedRun(runRoot);
  } catch (error) {
    cleanupError = error;
  }
}

if (primaryError && cleanupError) {
  throw new AggregateError([primaryError, cleanupError], "Resolver validation and cleanup both failed.");
}
if (primaryError) throw primaryError;
if (cleanupError) throw cleanupError;
console.log("Godot MethodBind ptrcall resolver runtime validation passed on the formal Windows V8 DLL.");

function stageProject() {
  fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
  fs.mkdirSync(path.dirname(stagedScript), { recursive: true });
  fs.mkdirSync(path.join(projectPath, ".godot"), { recursive: true });
  fs.mkdirSync(path.join(runRoot, "user-home", "xdg-config"), { recursive: true });
  fs.writeFileSync(
    path.join(projectPath, "project.godot"),
    'config_version=5\n\n[application]\nconfig/name="JsBradge MethodBind resolver validation"\n',
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectPath, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"),
    '[configuration]\nentry_symbol="jsbradge_runtime_library_init"\ncompatibility_minimum="4.3"\nreloadable=false\n\n[libraries]\nwindows.debug.x86_64="res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\nwindows.release.x86_64="res://addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll"\n',
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectPath, ".godot", "extension_list.cfg"),
    "res://addons/jsbradge_runtime/jsbradge_runtime.gdextension\n",
    "utf8",
  );
  fs.writeFileSync(path.join(projectPath, ".godot", ".gdignore"), "", "utf8");
  fs.copyFileSync(runtimeDll, stagedDll);
  fs.copyFileSync(validationScript, stagedScript);
  assert.equal(sha256(stagedDll), sha256(runtimeDll));
}

function resolveGodotExecutable() {
  const candidates = [
    process.env.JSBRADGE_ENGINE_TYPED_HOST_EDITOR,
    path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.editor.x86_64.exe"),
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(found, "Godot 4.6.2 executable is required for MethodBind resolver validation.");
  return path.resolve(found);
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function removeGeneratedRun(target) {
  const allowedParent = path.resolve(root, ".generated-checks", "methodbind-ptrcall-resolver");
  const resolvedTarget = path.resolve(target);
  assert.ok(resolvedTarget.startsWith(`${allowedParent}${path.sep}`));
  fs.rmSync(resolvedTarget, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
