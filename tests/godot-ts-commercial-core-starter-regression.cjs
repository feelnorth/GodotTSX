#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const json = (file) => JSON.parse(read(file));

const manifest = json("sample-game/commercial-core-starter/jsbradge.project.json");
assert.equal(manifest.name, "commercial-core-starter");
assert.equal(manifest.tsEntry, "src/main.ts");
assert.equal(manifest.targets.editor.runtime, "quickjs");
assert.equal(manifest.targets.windows.runtime, "v8");
assert.equal(manifest.targets.android.runtime, "v8");
assert.equal(manifest.targets.wechat.runtime, "host-jsvm");
assert.equal(manifest.targets.douyin.runtime, "host-jsvm");

const main = read("sample-game/commercial-core-starter/src/main.ts");
assert.match(main, /from\s+["']jsbradge\/godot["']/);
assert.match(main, /new Node3D\(\)/);
assert.match(main, /new RigidBody3D\(\)/);
assert.match(main, /ResourceLoader\.load/);
assert.match(main, /applyCentralImpulse/);
assert.doesNotMatch(main, /basketball|papi|BridgeRuntime|native gameplay/i);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-commercial-core-starter-"));
const scriptPath = path.join(tmp, "GeneratedController.ts");
const manifestFilePath = path.join(tmp, "jsbradge.bundle.json");
const scaffold = childProcess.spawnSync(
  process.execPath,
  [
    path.join(root, "tools/create-jsbradge-script/create-jsbradge-script.cjs"),
    "--class",
    "GeneratedController",
    "--script",
    scriptPath,
    "--resource-script",
    "res://scripts/ts/GeneratedController.ts",
    "--manifest",
    "res://../sample-game/generated/jsbradge.bundle.json",
    "--manifest-file",
    manifestFilePath,
  ],
  { cwd: root, encoding: "utf8" },
);
if (scaffold.stdout) process.stdout.write(scaffold.stdout);
if (scaffold.stderr) process.stderr.write(scaffold.stderr);
assert.equal(scaffold.status, 0);

const generatedScript = fs.readFileSync(scriptPath, "utf8");
assert.match(generatedScript, /from\s+["']jsbradge\/godot["']/);
assert.match(generatedScript, /start\(context\)/);
assert.match(generatedScript, /new Node3D\(\)/);
assert.doesNotMatch(generatedScript, /papi|BridgeRuntime|callApi/i);

const guide = read("docs/project/commercial-ts-authoring-guide.md");
assert.match(guide, /new Node3D\(\)/);
assert.match(guide, /ResourceLoader\.load/);
assert.match(guide, /微信|抖音|Windows|Android/);
assert.match(guide, /jsbradge\/godot/);
assert.doesNotMatch(guide, /默认使用 PAPI 主路径/);

console.log("Godot TS commercial core starter regression passed.");
