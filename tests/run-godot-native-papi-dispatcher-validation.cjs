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
  "godot",
  "godot4",
].filter(Boolean);

function existsOrCommand(candidate) {
  return candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate);
}

const godot = candidates.find(existsOrCommand);
assert.ok(godot, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--script",
  "res://tests/headless_native_godot_papi_dispatcher_validation.gd",
], {
  cwd: root,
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
assert.match(combinedOutput, /native_godot_papi_dispatcher_validation_passed/);
assert.match(combinedOutput, /dispatcherBackend=native-cpp/);
assert.doesNotMatch(combinedOutput, /\b(?:ERROR|SCRIPT ERROR):/);
console.log("Godot native PAPI dispatcher validation passed.");
