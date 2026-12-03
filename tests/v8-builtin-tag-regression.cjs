#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function renderVsDevCmdEnvironmentCommand(vsDevCmdPath) {
  assert.doesNotMatch(vsDevCmdPath, /["\r\n]/u, "VsDevCmd path contains characters unsafe for cmd.exe.");
  return `call "${vsDevCmdPath}" -no_logo -arch=x64 -host_arch=x64 >nul && set`;
}

assert.equal(
  renderVsDevCmdEnvironmentCommand("C:\\Program Files\\Microsoft Visual Studio\\Common7\\Tools\\VsDevCmd.bat"),
  'call "C:\\Program Files\\Microsoft Visual Studio\\Common7\\Tools\\VsDevCmd.bat" -no_logo -arch=x64 -host_arch=x64 >nul && set',
  "VsDevCmd launcher must quote a default installation path containing spaces.",
);

const root = path.resolve(__dirname, "..");
const header = path.join(root, "native/jsbradge_runtime/core/jsbradge_builtin_tag.h");
const fixture = path.join(__dirname, "fixtures/v8-builtin-tag/v8-builtin-tag.cpp");

assert.equal(process.platform, "win32", "The builtin-tag classifier regression currently requires Windows/MSVC.");
assert.ok(fs.existsSync(fixture), "Missing real C++ builtin-tag classifier fixture: " + fixture);
assert.ok(fs.existsSync(header),
  "Missing implementation: native/jsbradge_runtime/core/jsbradge_builtin_tag.h");

const settingsPath = path.join(
  root,
  ".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json",
);
assert.ok(fs.existsSync(settingsPath),
  "MSVC discovery unavailable: missing exported Windows compiler settings (this is an environment failure, not classifier RED).");
const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8").replace(/^\uFEFF/u, ""));
const compiler = settings.compilerExecutable;
assert.ok(path.isAbsolute(compiler) && fs.existsSync(compiler),
  "MSVC discovery unavailable: exported compiler does not exist (this is an environment failure, not classifier RED).");

let installRoot = path.dirname(compiler);
for (let index = 0; index < 7; index += 1) installRoot = path.dirname(installRoot);
const vsDevCmd = path.join(installRoot, "Common7/Tools/VsDevCmd.bat");
assert.ok(fs.existsSync(vsDevCmd),
  "MSVC environment unavailable: VsDevCmd.bat not found (this is an environment failure, not classifier RED).");

const runDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-v8-builtin-tag-"));
const executable = path.join(runDir, "v8-builtin-tag.exe");
const environmentCommand = renderVsDevCmdEnvironmentCommand(vsDevCmd);
const environmentResult = cp.spawnSync(
  process.env.ComSpec || "cmd.exe",
  ["/d", "/c", environmentCommand],
  { cwd: root, encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true },
);
assert.equal(environmentResult.error, undefined,
  "Failed to launch MSVC environment setup: " + environmentResult.error);
assert.equal(environmentResult.status, 0,
  "MSVC environment setup failed (this is an environment failure, not classifier RED):\n" +
    environmentResult.stdout + environmentResult.stderr);
const compilerEnvironment = { ...process.env };
for (const line of environmentResult.stdout.split(/\r?\n/u)) {
  const separator = line.indexOf("=");
  if (separator > 0) compilerEnvironment[line.slice(0, separator)] = line.slice(separator + 1);
}
const compileArguments = [
  "/nologo", "/std:c++20", "/EHsc", "/W4", "/WX", `/I${root}`,
  fixture, `/Fe:${executable}`, `/Fo:${path.join(runDir, "v8-builtin-tag.obj")}`,
];
const compiled = cp.spawnSync(compiler, compileArguments, {
  cwd: root,
  env: compilerEnvironment,
  encoding: "utf8",
  windowsHide: true,
});
assert.equal(compiled.error, undefined, "Failed to launch actual C++ compiler: " + compiled.error);
assert.equal(compiled.status, 0,
  "Builtin-tag C++ fixture did not compile with " + compiler + ":\n" + compiled.stdout + compiled.stderr);

const executed = cp.spawnSync(executable, [], { cwd: runDir, encoding: "utf8", windowsHide: true });
assert.equal(executed.error, undefined, "Failed to run builtin-tag C++ fixture: " + executed.error);
assert.equal(executed.status, 0,
  "Builtin-tag C++ fixture failed:\n" + executed.stdout + executed.stderr);
assert.match(executed.stdout, /v8-builtin-tag: 23 tags, boundaries, native-codec set, zero allocations passed/u);

console.log(JSON.stringify({
  ok: true,
  evidenceKind: "compiled-cpp-behavior",
  compiler,
  runtimeValidated: false,
  timingCollected: false,
}));
console.log(executed.stdout.trim());
