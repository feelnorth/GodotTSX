#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const candidates = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
].filter(Boolean);
const godot = candidates.find((candidate) => fs.existsSync(candidate));
assert.ok(godot, "Godot executable is required for native container wrapper validation.");
const debugDir = path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "debug");
const debugDll = path.join(debugDir, "godottsx_runtime.dll");
const v8Dll = path.join(projectPath, "addons", "godottsx_runtime", "bin", "windows", "debug-v8", "godottsx_runtime.dll");
assert.ok(fs.existsSync(debugDll), "QuickJS debug runtime artifact is required.");
assert.ok(fs.existsSync(v8Dll), "V8 debug runtime artifact is required; strict V8 validation cannot skip.");
const backupDll = path.join(root, ".generated-checks", "native-container-wrapper-quickjs-backup.dll");
fs.mkdirSync(path.dirname(backupDll), { recursive: true });
fs.copyFileSync(debugDll, backupDll);

try {
  for (const engine of ["quickjs-ng", "v8"]) {
    if (engine === "v8") {
      fs.copyFileSync(v8Dll, debugDll);
    }
    const userHome = path.join(root, ".generated-checks", "godot-user-home", `native-container-wrapper-${engine}`);
    fs.rmSync(userHome, { recursive: true, force: true });
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const result = spawnSync(godot, [
      "--headless",
      "--path", projectPath,
      "--script", "res://tests/headless_native_container_wrapper_validation.gd",
      "--quit-after", "240",
      "--", engine,
    ], {
      cwd: root,
      env: { ...process.env, APPDATA: userHome, XDG_CONFIG_HOME: path.join(userHome, "xdg-config") },
      encoding: "utf8",
      timeout: 240000,
      windowsHide: true,
    });
    process.stdout.write(result.stdout || "");
    process.stderr.write(result.stderr || "");
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const output = result.stdout + result.stderr;
    assert.doesNotMatch(output, /native_container_wrapper_v8_dependency_missing/);
    assert.doesNotMatch(output, /ObjectDB instances leaked|Leaked instance:/);
    assert.match(output, new RegExp(`native_container_wrapper_validation_passed:${engine}`));
  }
} finally {
  restoreWithRetry(backupDll, debugDll);
  fs.rmSync(backupDll, { force: true });
}

console.log("Godot native container wrapper validation completed.");

function restoreWithRetry(source, destination) {
  let lastError;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      fs.copyFileSync(source, destination);
      return;
    } catch (error) {
      lastError = error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  throw lastError;
}
