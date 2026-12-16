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
  path.join(root, ".tools", "godot-standard-4.6.2", "Godot_v4.6.2-stable_win64.exe"),
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  "godot",
  "godot4",
].filter(Boolean);

function existsOrCommand(candidate) {
  return candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate);
}

const godot = candidates.find(existsOrCommand);
assert.ok(godot, "未找到 Godot 可执行文件。请设置 GODOT_BIN 或 GODOT4_BIN。");

const bundleResult = spawnSync(process.execPath, [
  path.join(root, "tools", "godottsx-cli", "godottsx-cli.cjs"),
  "bundle",
  "--project",
  projectPath,
], {
  cwd: root,
  encoding: "utf8",
  timeout: 120000,
  windowsHide: true,
});
if (bundleResult.error) {
  throw bundleResult.error;
}
assert.equal(bundleResult.status, 0, bundleResult.stderr || bundleResult.stdout);

const godotUserHome = path.join(root, ".generated-checks", "godot-user-home", "native-ts-script-slot-validation");
fs.rmSync(godotUserHome, { recursive: true, force: true });
fs.mkdirSync(path.join(godotUserHome, "xdg-config"), { recursive: true });

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--script",
  "res://tests/headless_native_ts_script_slot_validation.gd",
], {
  cwd: root,
  env: {
    ...process.env,
    APPDATA: godotUserHome,
    XDG_CONFIG_HOME: path.join(godotUserHome, "xdg-config"),
  },
  encoding: "utf8",
  timeout: 120000,
  windowsHide: true,
});

if (result.stdout) {
  process.stdout.write(result.stdout);
}
if (result.stderr) {
  process.stderr.write(result.stderr);
}
if (result.error) {
  throw result.error;
}

assert.equal(result.status, 0, result.stderr || result.stdout);
const combinedOutput = result.stdout + result.stderr;
assert.match(combinedOutput, /native_ts_script_slot_validation_passed/);
assert.doesNotMatch(combinedOutput, /\b(?:ERROR|SCRIPT ERROR):/);
console.log("Godot native TS script slot validation passed.");
