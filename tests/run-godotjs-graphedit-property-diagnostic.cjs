#!/usr/bin/env node
"use strict";

// Non-canonical, source-aligned diagnostic.  It isolates the GraphEdit
// connections typed-array property path used by data_pipeline; it is not a
// formal benchmark run and is intentionally not consumed by the canonical
// report machinery.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  buildGodotJsRunnerCommand,
  resolveGodotJsExecutable,
} = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");
const { prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
const { stageBenchmarkEvidenceExtension } = require("../tools/windows-v8-benchmark-core/benchmark-evidence-extension.cjs");

const root = path.resolve(__dirname, "..");
const projectDir = path.join(root, ".generated-checks", "godotjs-graphedit-property-diagnostic", `${Date.now()}-${process.pid}`);
const runnerPath = path.join(projectDir, "benchmark_runner.ts");
const compiledRunnerPath = path.join(projectDir, ".godot", "GodotJS", "benchmark_runner.js");
const scenePath = path.join(projectDir, "main.tscn");
const projectPath = path.join(projectDir, "project.godot");
fs.mkdirSync(projectDir, { recursive: true });
fs.mkdirSync(path.join(projectDir, ".godot"), { recursive: true });
fs.writeFileSync(path.join(projectDir, ".godot", "global_script_class_cache.cfg"), "list=[]\n", "utf8");
stageBenchmarkEvidenceExtension(projectDir);
fs.writeFileSync(projectPath, [
  "config_version=5", "", "[application]", "",
  'config/name="GodotTSX GodotJS GraphEdit Diagnostic"',
  'run/main_scene="res://main.tscn"',
  'config/features=PackedStringArray("4.6")', "", "[rendering]",
  'renderer/rendering_method="gl_compatibility"', "",
].join("\n"), "utf8");
fs.mkdirSync(path.dirname(compiledRunnerPath), { recursive: true });
fs.writeFileSync(scenePath, [
  "[gd_scene load_steps=2 format=3]", "",
  '[ext_resource type="Script" path="res://.godot/GodotJS/benchmark_runner.js" id="1_diag"]', "",
  '[node name="GodotJsGraphEditDiagnostic" type="Node"]',
  'script = ExtResource("1_diag")', "",
].join("\n"), "utf8");

const runnerSource = String.raw`"use strict";
const {
  Color, FileAccess, GArray, GDictionary, GraphEdit, Node, PackedByteArray,
  PackedColorArray, PackedStringArray, PackedVector3Array, Time, Vector3,
} = require("godot");

function measure(name, rounds, operation) {
  let checksum = 0;
  for (let warmup = 0; warmup < 5; warmup += 1) checksum = (checksum + operation(warmup, false)) | 0;
  const samples = [];
  for (let sample = 0; sample < 10; sample += 1) {
    const start = Number(Time.get_ticks_usec());
    for (let round = 0; round < rounds; round += 1) checksum = (checksum + operation(round, true)) | 0;
    const elapsed = Math.max(Number.EPSILON, Number(Time.get_ticks_usec()) - start);
    samples.push(elapsed * 1000 / rounds);
  }
  return { name, rounds, samplesNs: samples, avgNs: samples.reduce((a, b) => a + b, 0) / samples.length, checksum };
}
function measurePropertyMode(name, operation) {
  const measured = measure(name, 1, operation);
  return { ...measured, iterations: 100000, samplesNs: measured.samplesNs.map((value) => value / 100000), avgNs: measured.avgNs / 100000 };
}

class Runner extends Node {
  _ready() {
    try {
      const arrays = Array.from({ length: 256 }, () => new GArray());
      const dictionaries = Array.from({ length: 256 }, () => new GDictionary());
      const packed = [];
      const packedKinds = [];
      for (let i = 0; i < 32; i += 1) { packed.push(new PackedByteArray()); packedKinds.push("byte"); }
      for (let i = 0; i < 32; i += 1) { packed.push(new PackedStringArray()); packedKinds.push("string"); }
      for (let i = 0; i < 32; i += 1) { packed.push(new PackedVector3Array()); packedKinds.push("vector3"); }
      for (let i = 0; i < 32; i += 1) { packed.push(new PackedColorArray()); packedKinds.push("color"); }
      const owner = new GraphEdit();
      const source = new GArray();
      const runArray = (round) => { let sum = 0; for (let i = 0; i < 256; i += 1) { const value = arrays[i]; value.clear(); value.push_back((round + i) & 255); value.set(0, Number(value.get(0)) + 1); sum += Number(value.get(0)); } return sum; };
      const runDictionary = (round) => { let sum = 0; for (let i = 0; i < 256; i += 1) { const value = dictionaries[i]; value.set("value", (round + i) & 255); value.set("value", Number(value.get("value")) + 1); sum += Number(value.get("value")); value.erase("value"); } return sum; };
      const runProperty = () => { let sum = 0; for (let i = 0; i < 128; i += 1) { owner.connections = source; const value = owner.connections; sum += Number(value.size()); } return sum + 128; };
      const runPropertyMode = (mode) => { let sum = 0; for (let i = 0; i < 100000; i += 1) { if (mode !== "getter") owner.connections = source; if (mode !== "setter") { const value = owner.connections; sum += Number(value.size()); } } return sum; };
      const runPacked = (round, wanted) => { let sum = 0; for (let i = 0; i < packed.length; i += 1) { const kind = packedKinds[i]; if (wanted && kind !== wanted) continue; const value = packed[i]; const base = (round + i) & 255; value.clear(); if (kind === "byte") { value.push_back(base); value.set(0, (Number(value.get(0)) + 1) & 255); sum += Number(value.get(0)); } else if (kind === "string") { value.push_back("p" + base); value.set(0, String(value.get(0)) + "x"); sum += String(value.get(0)).length; } else if (kind === "vector3") { value.push_back(new Vector3(base, base + 1, base + 2)); const item = value.get(0); value.set(0, new Vector3(Number(item.x) + 1, Number(item.y) + 1, Number(item.z) + 1)); sum += Math.round(Number(value.get(0).x)); } else { value.push_back(new Color(base / 255, 0.25, 0.5, 1)); const item = value.get(0); value.set(0, new Color(Number(item.r), Number(item.g), Number(item.b), 0.5)); const item2 = value.get(0); sum += Math.round(Number(item2.r) * 255) + Math.round(Number(item2.a) * 2); } } return sum; };
      const runFull = (round) => runArray(round) + runDictionary(round) + runProperty() + runPacked(round, null);
      const result = [
        measure("array", 600, (round) => runArray(round)),
        measure("dictionary", 600, (round) => runDictionary(round)),
        measure("property", 600, () => runProperty()),
        measure("packed-byte", 600, (round) => runPacked(round, "byte")),
        measure("packed-string", 600, (round) => runPacked(round, "string")),
        measure("packed-vector3", 600, (round) => runPacked(round, "vector3")),
        measure("packed-color", 600, (round) => runPacked(round, "color")),
        measure("full", 600, (round) => runFull(round)),
        measurePropertyMode("property-setter", () => runPropertyMode("setter")),
        measurePropertyMode("property-getter-length", () => runPropertyMode("getter")),
        measurePropertyMode("property-full", () => runPropertyMode("full")),
      ];
      for (const value of arrays) value.clear();
      for (const value of dictionaries) value.clear();
      for (const value of packed) value.clear();
      source.clear();
      owner.free();
      const output = FileAccess.open("res://diag.json", FileAccess.ModeFlags.WRITE);
      if (!output) throw new Error("diagnostic output open failed");
      output.store_string(JSON.stringify({ result }));
      output.close();
      this.get_tree().quit(0);
    } catch (error) {
      console.error("GODOTJS_GRAPHEDIT_DIAGNOSTIC_ERROR:" + String(error && error.stack || error));
      this.get_tree().quit(1);
    }
  }
}
exports.default = Runner;
`;
fs.writeFileSync(runnerPath, runnerSource, "utf8");
fs.writeFileSync(compiledRunnerPath, runnerSource, "utf8");

const command = buildGodotJsRunnerCommand({
  projectDir,
  godotBin: process.env.GODOTJS_BIN || path.join(root, ".tools", "godot-4.6.2-src", "bin", "godot.windows.template_release.x86_64.godotjs462typeddual.v8136shared.exe"),
  buildType: "template-release-headless",
  usePathOverride: false,
});
const rawOutputPath = path.join(projectDir, "diag.json");
prepareStartupEnvironment(command.env, "godotjs");
const result = spawnSync(command.command, command.args, {
  cwd: command.cwd,
  env: command.env,
  encoding: "utf8",
  windowsHide: true,
  timeout: 120000,
});
process.stdout.write(result.stdout || "");
process.stderr.write(result.stderr || "");
assert.equal(result.status, 0, `GodotJS diagnostic exited with ${result.status}`);
assert.ok(fs.existsSync(rawOutputPath), "GodotJS diagnostic output missing");
const parsed = JSON.parse(fs.readFileSync(rawOutputPath, "utf8"));
assert.ok(Array.isArray(parsed.result) && parsed.result.length === 11);
console.log(JSON.stringify({ projectDir, ...parsed }, null, 2));
