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

const godot = candidates.find((candidate) => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
assert.ok(godot, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--script",
  "res://tests/headless_utility_packed_rid_validation.gd",
  "--quit-after",
  "120",
], {
  cwd: root,
  encoding: "utf8",
  timeout: 120000,
  windowsHide: true,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;

assert.equal(result.status, 0, result.stderr || result.stdout);
const output = result.stdout + result.stderr;
assert.match(output, /utility_packed_rid_validation_passed/);
assert.doesNotMatch(output, /\b(?:ERROR|SCRIPT ERROR):/);
assert.doesNotMatch(output, /\b[a-z0-9_]+_(?:failed|type|size|value|godot_type|id|valid):/i);
console.log("Godot utility Packed/RID runtime validation passed.");
