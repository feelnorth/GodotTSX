#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { parseGodotTSXScriptMetadata } = require(path.join(
  root,
  "tools/godottsx-script-metadata/parse-godottsx-script-metadata.cjs",
));

const source = [
  '@gdclass({ name: "JSNativeScriptDemo", manifest: "res://../sample-game/runtime-probe/godottsx.bundle.json", runtime: "../../GodotTSXRuntime", autoProcess: false })',
  "export class JSNativeScriptDemo {}",
].join("\n");

const parsedSingle = parseGodotTSXScriptMetadata(source);
assert.equal(parsedSingle.className, "JSNativeScriptDemo");
assert.equal(parsedSingle.bundleManifestPath, "res://../sample-game/runtime-probe/godottsx.bundle.json");
assert.equal(parsedSingle.runtimePath, "../../GodotTSXRuntime");
assert.equal(parsedSingle.autoProcess, false);
assert.equal(parsedSingle.owner, "typescript");

const parsedMinimal = parseGodotTSXScriptMetadata("export class Player {}\n");
assert.equal(parsedMinimal.className, "Player");
assert.equal(parsedMinimal.bundleManifestPath, "");
assert.equal(parsedMinimal.runtimePath, "");
assert.equal(parsedMinimal.autoProcess, true);
assert.equal(parsedMinimal.owner, "typescript");

const { projectAuthoringMetadata } = require("../tools/godottsx-script-metadata/project-typescript.cjs");
const inheritance = projectAuthoringMetadata({
  ts: require("typescript"), repoRoot: root, projectDir: __dirname, lifecycleOnly: true,
  allTsFiles: [
    { relPath: "FrameBase.ts", sourceText: 'export class FrameBase { protected _process(dt: number) {} }' },
    { relPath: "Player.ts", sourceText: 'import { FrameBase } from "./FrameBase";\n@gdclass("Player")\nexport class Player extends FrameBase {}' },
  ],
}, undefined, true).get("res://Player.ts");
assert.deepEqual(inheritance.lifecycle, ["update"]);
assert.deepEqual(inheritance.lifecycleSources.map(file => path.basename(file)).sort(), ["FrameBase.ts", "Player.ts"]);

for (const [body, expected] of [
  ["protected override _process(dt: number) {}", ["update"]],
  ["_physics_process = (dt: number) => {};", ["physics_update"]],
  ["_input(e: unknown) {}", ["input"]],
  ["start() {}\n update() {}\n physicsUpdate() {}\n input() {}\n dispose() {}\n FixedUpdate() {}", []],
  ["work() {\n _process(1);\n }", []],
  ["static _process() {}\n // _input(event) {}\n declare _physics_process: (n: number) => void;", []],
]) {
  const text = `@gdclass({name:"Component"})\nexport class Component {\n${body}\n}\n`;
  const meta = parseGodotTSXScriptMetadata(text);
  assert.deepEqual(meta.lifecycle, expected, body);
  assert.equal(meta.hasProcessHook, expected.includes("update"), body);
  assert.equal(meta.hasPhysicsProcessHook, expected.includes("physics_update"), body);
  assert.equal(meta.hasInputHook, expected.includes("input"), body);
}

// Legacy comment directives are no longer supported (zero backwards-compatibility baggage)
assert.throws(() => parseGodotTSXScriptMetadata(`// ${"@js" + "bradge"} class LegacyOnly\n`), /godottsx_class_missing/);
assert.throws(() => parseGodotTSXScriptMetadata('@gdclass({ manifest: "res://game.json" })'), /godottsx_class_missing/);
assert.throws(() => parseGodotTSXScriptMetadata("@gdclass"), /godottsx_class_missing/);
assert.throws(
  () => parseGodotTSXScriptMetadata('@gdclass({ name: "Demo", autoProcess: maybe })\nexport class Demo {}'),
  /godottsx_auto_process_invalid/,
);

const commercialSource = [
  '@gdclass({ name: "PlayerController", base: "CharacterBody2D", manifest: "res://../sample-game/commercial-ts-authoring/godottsx.bundle.json", runtime: "../../GodotTSXRuntime", lifecycle: ["start", "update", "physics_update", "input", "dispose"] })',
  "export class PlayerController {",
  '  @gdexport("number") speed = 4.5;',
  '  @gdexport("boolean") enabled = true;',
  "}",
].join("\n");

const parsedCommercial = parseGodotTSXScriptMetadata(commercialSource, { commercial: true });
assert.equal(parsedCommercial.className, "PlayerController");
assert.equal(parsedCommercial.baseType, "CharacterBody2D");
assert.equal(parsedCommercial.bundleManifestPath, "res://../sample-game/commercial-ts-authoring/godottsx.bundle.json");
assert.equal(parsedCommercial.runtimePath, "../../GodotTSXRuntime");
assert.equal(parsedCommercial.autoProcess, true);
assert.deepEqual(parsedCommercial.lifecycle, ["start", "update", "physics_update", "input", "dispose"]);
assert.equal(parsedCommercial.owner, "typescript");
assert.equal(parsedCommercial.exports[0].name, "speed");
assert.equal(parsedCommercial.exports[0].type, "number");
assert.equal(parsedCommercial.exports[1].name, "enabled");
assert.equal(parsedCommercial.exports[1].type, "boolean");

assert.throws(
  () => parseGodotTSXScriptMetadata('@gdclass({ name: "MissingManifest", manifest: "" })\nexport class MissingManifest {}', { commercial: true }),
  /godottsx_manifest_missing/,
);
assert.throws(
  () => parseGodotTSXScriptMetadata('@gdclass({ name: "BadLifecycle", manifest: "res://x.json", lifecycle: ["start", "tick"] })\nexport class BadLifecycle {}', { commercial: true }),
  /godottsx_lifecycle_invalid/,
);
assert.throws(
  () => parseGodotTSXScriptMetadata('@gdclass({ name: "BadLifecycle", lifecycle: "start" })\nexport class BadLifecycle {}'),
  /godottsx_lifecycle_invalid/,
);
assert.throws(
  () => parseGodotTSXScriptMetadata('@gdclass("BadExports")\nexport class BadExports {\n  @gdexport()\n}\n'),
  /godottsx_exports_invalid/,
);

const nativeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_metadata.h"), "utf8");
const nativeSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_metadata.cpp"), "utf8");
assert.match(nativeHeader, /struct GodotTSXScriptMetadata/);
assert.match(nativeHeader, /class_name/);
assert.match(nativeHeader, /bundle_manifest_path/);
assert.match(nativeHeader, /runtime_path/);
assert.match(nativeHeader, /auto_process/);
assert.match(nativeHeader, /lifecycle/);
assert.match(nativeHeader, /owner/);
assert.match(nativeHeader, /exports/);
assert.match(nativeHeader, /validate_godottsx_commercial_script_metadata/);
assert.match(nativeSource, /@gdclass/);
assert.match(nativeSource, /@gdexport/);
assert.match(nativeSource, /godottsx_class_missing/);
assert.match(nativeSource, /godottsx_auto_process_invalid/);
assert.match(nativeSource, /godottsx_manifest_missing/);
assert.match(nativeSource, /godottsx_owner_invalid/);
assert.match(nativeSource, /godottsx_lifecycle_invalid/);
assert.match(nativeSource, /godottsx_exports_invalid/);
assert.match(nativeSource, /is_valid_export_name/);
assert.match(nativeSource, /validate_godottsx_commercial_script_metadata/);
assert.match(nativeSource, /owner/);

console.log("GodotTSX script metadata regression passed.");
