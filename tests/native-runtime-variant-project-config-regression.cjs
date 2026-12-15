#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const tool = path.join(root, "tools", "native-runtime-variant", "stage-native-runtime-variant.cjs");
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-native-staging-config-"));
const project = path.join(tmpRoot, "project");
const sourceDir = path.join(tmpRoot, "game-runtime");
const outputDir = path.join(tmpRoot, "staged");
const runtimeArtifact = path.join(
  project,
  "addons",
  "godottsx_runtime",
  "bin",
  "windows",
  "release",
  "godottsx_runtime.dll",
);

try {
  writeFixture();

  const result = childProcess.spawnSync(process.execPath, [
    tool,
    "--project", project,
    "--output-dir", outputDir,
    "--platform", "windows",
    "--engine", "quickjs-ng",
    "--configuration", "release",
    "--arch", "x64",
    "--native-target-smoke",
  ], { cwd: root, encoding: "utf8" });

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const stagedBundleDir = path.join(outputDir, "native-js", "project-runtime");
  assert.equal(fs.readFileSync(path.join(stagedBundleDir, "entry.js"), "utf8"), "module.exports = { ready: true };\n");
  const stagedManifest = JSON.parse(fs.readFileSync(path.join(stagedBundleDir, "godottsx.bundle.json"), "utf8"));
  assert.equal(stagedManifest.name, "fixture-runtime");
  assert.equal(stagedManifest.businessLogicOwner, "typescript");
  assert.deepEqual(stagedManifest.supportedBackends, ["quickjs-ng", "v8", "javascriptcore"]);
  assert.ok(stagedManifest.modules.includes("entry.js"));
  assert.ok(stagedManifest.modules.includes("godottsx/index.js"));
  const stagedScene = fs.readFileSync(path.join(outputDir, "scenes", "main.tscn"), "utf8");
  assert.match(stagedScene, /path="res:\/\/scripts\/smoke\/runtime_smoke\.gd"/);
  assert.match(stagedScene, /\[node name="RuntimeSmoke" type="Node" parent="RuntimeService"\]/);
  assert.match(stagedScene, /runtime_path = NodePath\("\.\.\/Runtime"\)/);
  assert.match(stagedScene, /manager_path = NodePath\("\."\)/);

  const stagedToolSource = fs.readFileSync(tool, "utf8");
  assert.doesNotMatch(stagedToolSource, /runtime[-_]probe/i);
  console.log("原生运行时 staging 项目配置驱动回归通过。");
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}

function writeFixture() {
  fs.mkdirSync(path.dirname(runtimeArtifact), { recursive: true });
  fs.mkdirSync(path.join(project, "addons", "godottsx_runtime"), { recursive: true });
  fs.mkdirSync(path.join(project, "scenes"), { recursive: true });
  fs.mkdirSync(path.join(project, "scripts", "game"), { recursive: true });
  fs.mkdirSync(path.join(project, "scripts", "smoke"), { recursive: true });
  fs.mkdirSync(sourceDir, { recursive: true });

  fs.writeFileSync(runtimeArtifact, "quickjs runtime\n");
  fs.writeFileSync(
    path.join(project, "addons", "godottsx_runtime", "godottsx_runtime.gdextension"),
    [
      "[configuration]",
      "entry_symbol = \"godottsx_runtime_library_init\"",
      "",
      "[libraries]",
      "windows.release.x86_64 = \"res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll\"",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(project, "project.godot"), "[application]\nconfig/name=\"Fixture\"\n");
  fs.writeFileSync(
    path.join(project, "godottsx.minigame.json"),
    `${JSON.stringify({
      schemaVersion: 1,
      projectName: "fixture-game",
      mainScene: "res://scenes/main.tscn",
      resourceSourceDir: "../game-runtime",
      scriptSlotScenes: ["res://scenes/main.tscn"],
      nativeTargetSmoke: {
        scene: "res://scenes/main.tscn",
        script: "res://scripts/smoke/runtime_smoke.gd",
        nodeName: "RuntimeSmoke",
        parent: "RuntimeService",
        runtimePath: "../Runtime",
        managerPath: ".",
      },
      platforms: {
        wechat: { appId: "fixture", outputDir: "build/wechatgame", orientation: "landscape" },
        douyin: { appId: "fixture", outputDir: "build/douyingame", orientation: "landscape" },
      },
    }, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(project, "scenes", "main.tscn"),
    [
      "[gd_scene load_steps=2 format=3]",
      "",
      "[ext_resource type=\"Script\" path=\"res://scripts/game/Controller.ts\" id=\"1_controller\"]",
      "",
      "[node name=\"Main\" type=\"Node\"]",
      "script = ExtResource(\"1_controller\")",
      "",
      "[node name=\"Runtime\" type=\"Node\" parent=\".\"]",
      "",
      "[node name=\"RuntimeService\" type=\"Node\" parent=\".\"]",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(project, "scripts", "smoke", "runtime_smoke.gd"), "extends Node\n");
  fs.writeFileSync(
    path.join(project, "scripts", "game", "Controller.ts"),
    [
      'import { gdclass } from "godottsx/godot";',
      '@gdclass({ name: "FixtureController", manifest: "res://native-js/project-runtime/godottsx.bundle.json" })',
      "export class FixtureController {}",
      "",
    ].join("\n"),
  );
  fs.writeFileSync(path.join(sourceDir, "entry.js"), "module.exports = { ready: true };\n");
  fs.writeFileSync(
    path.join(sourceDir, "godottsx.bundle.json"),
    `${JSON.stringify({
      schemaVersion: 1,
      name: "fixture-runtime",
      entry: "entry.js",
      supportedBackends: ["quickjs-ng"],
    }, null, 2)}\n`,
  );
}
