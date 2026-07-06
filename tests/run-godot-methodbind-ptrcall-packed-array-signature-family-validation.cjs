#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const godot = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
].filter(Boolean).find((candidate) => fs.existsSync(candidate));
const project = path.join(root, "godot-js-bridge-demo");
const script = "res://tests/headless_methodbind_ptrcall_packed_array_signature_family_validation.gd";

if (!godot) {
  console.error("Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");
  process.exit(1);
}

const result = childProcess.spawnSync(
  godot,
  ["--headless", "--path", project, "--script", script, "--quit-after", "120"],
  { cwd: root, encoding: "utf8" },
);

process.stdout.write(result.stdout || "");
process.stderr.write(result.stderr || "");

if (result.error) {
  throw result.error;
}
if (result.status !== 0) {
  process.exit(result.status || 1);
}
if (!/methodbind_ptrcall_packed_array_signature_family_validation_passed/.test(result.stdout || "")) {
  console.error("PackedArray MethodBind ptrcall runtime validation marker missing.");
  process.exit(1);
}

console.log("Godot MethodBind ptrcall PackedArray signature-family runtime validation passed.");
