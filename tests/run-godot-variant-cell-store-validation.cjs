#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const project = path.join(root, "godot-js-bridge-demo");
const script = path.join(project, "tests", "headless_variant_cell_store_validation.gd");
const godot = resolveGodotExecutable();
const result = childProcess.spawnSync(godot, [
  "--headless",
  "--path", project,
  "--script", script,
  "--quit-after", "1000",
], {
  cwd: root,
  encoding: "utf8",
  timeout: 60000,
  windowsHide: true,
});

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
const output = `${result.stdout || ""}${result.stderr || ""}`;
assert.equal(result.status, 0, output);
assert.match(output, /variant_cell_store_validation_passed/);

function resolveGodotExecutable() {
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
  const found = candidates.find(candidate => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
  assert.ok(found, "未找到 Godot 可执行文件。请设置 GODOT_BIN 或 GODOT4_BIN。");
  return found;
}
