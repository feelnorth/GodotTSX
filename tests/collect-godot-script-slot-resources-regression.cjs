#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const {
  collectGodotScriptSlotResources,
  installGodotScriptSlotResources,
} = require(path.join(root, "tools/collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs"));

const result = collectGodotScriptSlotResources({
  projectPath: path.join(root, "godot-js-bridge-demo"),
  scenePaths: ["res://scenes/native_script_slot/native_ts_script_slot_demo.tscn"],
});

assert.deepEqual(result.scripts.map((script) => script.resourcePath), [
  "res://scenes/native_script_slot/native_ts_script_slot_demo.ts",
  "res://scripts/ts/JSNativeScriptDemo.ts",
]);
const scriptByResourcePath = new Map(result.scripts.map((script) => [script.resourcePath, script]));
const editorCreatedScript = scriptByResourcePath.get("res://scenes/native_script_slot/native_ts_script_slot_demo.ts");
assert.ok(editorCreatedScript);
assert.equal(editorCreatedScript.metadata.className, "native_ts_script_slot_demo");
assert.equal(editorCreatedScript.metadata.bundleManifestPath, "res://../sample-game/editor-commercial-flow/jsbradge.bundle.json");
assert.equal(editorCreatedScript.metadata.owner, "typescript");
assert.equal(editorCreatedScript.metadata.autoProcess, true);
const nativeDemoScript = scriptByResourcePath.get("res://scripts/ts/JSNativeScriptDemo.ts");
assert.ok(nativeDemoScript);
assert.equal(nativeDemoScript.metadata.className, "JSNativeScriptDemo");
assert.equal(nativeDemoScript.metadata.bundleManifestPath, "res://../sample-game/puerts-basketball/jsbradge.bundle.json");
assert.equal(nativeDemoScript.metadata.autoProcess, true);
assert.equal(result.resources.includes("scenes/native_script_slot/native_ts_script_slot_demo.ts"), true);
assert.equal(result.resources.includes("scripts/ts/JSNativeScriptDemo.ts"), true);
assert.equal(result.resources.includes("../sample-game/editor-commercial-flow/jsbradge.bundle.json"), true);
assert.equal(result.resources.includes("../sample-game/editor-commercial-flow/entry.js"), true);
assert.equal(result.resources.includes("../sample-game/editor-commercial-flow/entry.js.map"), true);
assert.equal(result.resources.includes("../sample-game/puerts-basketball/jsbradge.bundle.json"), true);
assert.ok(result.packageResources.some(resource => resource.packagePath === "godot-script-slots/scenes/native_script_slot/native_ts_script_slot_demo.ts"));
assert.ok(result.packageResources.some(resource => resource.businessOwner === "typescript" && resource.className === "native_ts_script_slot_demo"));

const commercial = collectGodotScriptSlotResources({
  projectPath: path.join(root, "godot-js-bridge-demo"),
  scenePaths: ["res://scenes/native_script_slot/commercial_ts_authoring_demo.tscn"],
  commercialRequiredScripts: ["scripts/ts/CommercialAuthoringDemo.ts"],
});

assert.equal(commercial.scripts[0].metadata.owner, "typescript");
assert.equal(
  commercial.scripts[0].metadata.bundleManifestPath,
  "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
);
assert.ok(commercial.resources.includes("scripts/ts/CommercialAuthoringDemo.ts"));
assert.ok(commercial.resources.includes("../sample-game/commercial-ts-authoring/jsbradge.bundle.json"));
assert.ok(commercial.packageResources.some(resource => resource.businessOwner === "typescript"));
assert.ok(commercial.packageResources.some(resource => resource.packagePath === "godot-script-slots/scripts/ts/CommercialAuthoringDemo.ts"));

const editorCommercial = collectGodotScriptSlotResources({
  projectPath: path.join(root, "godot-js-bridge-demo"),
  scenePaths: ["res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn"],
  commercialRequiredScripts: ["scripts/ts/EditorCommercialRuntimeDemo.ts"],
});

assert.ok(editorCommercial.resources.includes("scripts/ts/EditorCommercialRuntimeDemo.ts"));
assert.ok(editorCommercial.resources.includes("../sample-game/editor-commercial-flow/jsbradge.bundle.json"));
assert.ok(editorCommercial.resources.includes("../sample-game/editor-commercial-flow/entry.js"));
assert.ok(editorCommercial.resources.includes("../sample-game/editor-commercial-flow/entry.js.map"));
assert.ok(editorCommercial.packageResources.some(resource => resource.packagePath === "godot-script-slots/_external/sample-game/editor-commercial-flow/entry.js.map"));

for (const relativePath of [
  "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  "tools/package-douyin-minigame/package-douyin-minigame.cjs",
]) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  assert.match(source, /installGodotScriptSlotResources\(\{[\s\S]*commercial:\s*true/, `${relativePath} should enforce commercial metadata while packaging.`);
  assert.match(source, /commercialRequiredScripts:\s*\[[\s\S]*CommercialAuthoringDemo\.ts/, `${relativePath} should name required commercial TS scripts.`);
}

const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-script-slots-"));
try {
  const installed = installGodotScriptSlotResources({
    projectPath: path.join(root, "godot-js-bridge-demo"),
    scenePaths: ["res://scenes/native_script_slot/native_ts_script_slot_demo.tscn"],
    outputDir,
  });
  assert.equal(installed.resources.length, 6);
  assert.ok(fs.existsSync(path.join(outputDir, "godot-script-slots/scenes/native_script_slot/native_ts_script_slot_demo.ts")));
  assert.ok(fs.existsSync(path.join(outputDir, "godot-script-slots/scripts/ts/JSNativeScriptDemo.ts")));
  assert.ok(fs.existsSync(path.join(outputDir, "godot-script-slots/_external/sample-game/editor-commercial-flow/jsbradge.bundle.json")));
  assert.ok(fs.existsSync(path.join(outputDir, "godot-script-slots/_external/sample-game/editor-commercial-flow/entry.js")));
  assert.ok(fs.existsSync(path.join(outputDir, "godot-script-slots/_external/sample-game/editor-commercial-flow/entry.js.map")));
  assert.ok(fs.existsSync(path.join(outputDir, "godot-script-slots/_external/sample-game/puerts-basketball/jsbradge.bundle.json")));
  const manifest = JSON.parse(fs.readFileSync(path.join(outputDir, "godot-script-slots.json"), "utf8"));
  assert.equal(manifest.embeddedJsEngineIncluded, false);
  assert.ok(manifest.scripts.some(script => script.className === "native_ts_script_slot_demo" && script.businessOwner === "typescript"));
  assert.ok(manifest.scripts.some(script => script.className === "JSNativeScriptDemo"));
  assert.ok(manifest.resources.some(resource => resource.resource === "../sample-game/editor-commercial-flow/jsbradge.bundle.json"));
  assert.ok(manifest.resources.some(resource => resource.resource === "../sample-game/editor-commercial-flow/entry.js"));
  assert.ok(manifest.resources.some(resource => resource.resource === "../sample-game/editor-commercial-flow/entry.js.map"));
  assert.ok(manifest.resources.some(resource => resource.resource === "../sample-game/puerts-basketball/jsbradge.bundle.json"));
} finally {
  fs.rmSync(outputDir, { recursive: true, force: true });
}

const editorOutputDir = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-editor-script-slots-"));
try {
  const installed = installGodotScriptSlotResources({
    projectPath: path.join(root, "godot-js-bridge-demo"),
    scenePaths: ["res://scenes/native_script_slot/editor_commercial_runtime_demo.tscn"],
    outputDir: editorOutputDir,
    commercialRequiredScripts: ["scripts/ts/EditorCommercialRuntimeDemo.ts"],
  });
  assert.ok(installed.resources.some(resource => resource.resource === "../sample-game/editor-commercial-flow/entry.js.map"));
  assert.ok(fs.existsSync(path.join(editorOutputDir, "godot-script-slots/_external/sample-game/editor-commercial-flow/entry.js.map")));
  const manifest = JSON.parse(fs.readFileSync(path.join(editorOutputDir, "godot-script-slots.json"), "utf8"));
  assert.ok(manifest.resources.some(resource => resource.resource === "../sample-game/editor-commercial-flow/entry.js.map"));
} finally {
  fs.rmSync(editorOutputDir, { recursive: true, force: true });
}

console.log("Godot script slot resource collection regression passed.");
