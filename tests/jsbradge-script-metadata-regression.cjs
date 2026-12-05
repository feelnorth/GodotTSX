#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { parseJsBradgeScriptMetadata } = require(path.join(
  root,
  "tools/jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs",
));

const source = [
  '@gdclass({ name: "JSNativeScriptDemo", manifest: "res://../sample-game/basketball/jsbradge.bundle.json", runtime: "../../JsBradgeRuntime", autoProcess: false })',
  "export class JSNativeScriptDemo {}",
].join("\n");

const parsedSingle = parseJsBradgeScriptMetadata(source);
assert.equal(parsedSingle.className, "JSNativeScriptDemo");
assert.equal(parsedSingle.bundleManifestPath, "res://../sample-game/basketball/jsbradge.bundle.json");
assert.equal(parsedSingle.runtimePath, "../../JsBradgeRuntime");
assert.equal(parsedSingle.autoProcess, false);
assert.equal(parsedSingle.owner, "typescript");

const parsedMinimal = parseJsBradgeScriptMetadata("export class Player {}\n");
assert.equal(parsedMinimal.className, "Player");
assert.equal(parsedMinimal.bundleManifestPath, "");
assert.equal(parsedMinimal.runtimePath, "");
assert.equal(parsedMinimal.autoProcess, true);
assert.equal(parsedMinimal.owner, "typescript");

// Legacy comment directives are no longer supported (zero backwards-compatibility baggage)
assert.throws(() => parseJsBradgeScriptMetadata(`// ${"@js" + "bradge"} class LegacyOnly\n`), /jsbradge_class_missing/);
assert.throws(() => parseJsBradgeScriptMetadata('@gdclass({ manifest: "res://game.json" })'), /jsbradge_class_missing/);
assert.throws(() => parseJsBradgeScriptMetadata("@gdclass"), /jsbradge_class_missing/);
assert.throws(
  () => parseJsBradgeScriptMetadata('@gdclass({ name: "Demo", autoProcess: maybe })\nexport class Demo {}'),
  /jsbradge_auto_process_invalid/,
);

const commercialSource = [
  '@gdclass({ name: "PlayerController", base: "CharacterBody2D", manifest: "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json", runtime: "../../JsBradgeRuntime", lifecycle: ["start", "update", "physics_update", "input", "dispose"] })',
  "export class PlayerController {",
  '  @gdexport("number") speed = 4.5;',
  '  @gdexport("boolean") enabled = true;',
  "}",
].join("\n");

const parsedCommercial = parseJsBradgeScriptMetadata(commercialSource, { commercial: true });
assert.equal(parsedCommercial.className, "PlayerController");
assert.equal(parsedCommercial.baseType, "CharacterBody2D");
assert.equal(parsedCommercial.bundleManifestPath, "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json");
assert.equal(parsedCommercial.runtimePath, "../../JsBradgeRuntime");
assert.equal(parsedCommercial.autoProcess, true);
assert.deepEqual(parsedCommercial.lifecycle, ["start", "update", "physics_update", "input", "dispose"]);
assert.equal(parsedCommercial.owner, "typescript");
assert.equal(parsedCommercial.exports[0].name, "speed");
assert.equal(parsedCommercial.exports[0].type, "number");
assert.equal(parsedCommercial.exports[1].name, "enabled");
assert.equal(parsedCommercial.exports[1].type, "boolean");

assert.throws(
  () => parseJsBradgeScriptMetadata('@gdclass({ name: "MissingManifest", manifest: "" })\nexport class MissingManifest {}', { commercial: true }),
  /jsbradge_manifest_missing/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata('@gdclass({ name: "BadLifecycle", manifest: "res://x.json", lifecycle: ["start", "tick"] })\nexport class BadLifecycle {}', { commercial: true }),
  /jsbradge_lifecycle_invalid/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata('@gdclass({ name: "BadLifecycle", lifecycle: "start" })\nexport class BadLifecycle {}'),
  /jsbradge_lifecycle_invalid/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata('@gdclass("BadExports")\nexport class BadExports {\n  @gdexport()\n}\n'),
  /jsbradge_exports_invalid/,
);

const nativeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_metadata.h"), "utf8");
const nativeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/godot/jsbradge_script_metadata.cpp"), "utf8");
assert.match(nativeHeader, /struct JsBradgeScriptMetadata/);
assert.match(nativeHeader, /class_name/);
assert.match(nativeHeader, /bundle_manifest_path/);
assert.match(nativeHeader, /runtime_path/);
assert.match(nativeHeader, /auto_process/);
assert.match(nativeHeader, /lifecycle/);
assert.match(nativeHeader, /owner/);
assert.match(nativeHeader, /exports/);
assert.match(nativeHeader, /validate_jsbradge_commercial_script_metadata/);
assert.match(nativeSource, /@gdclass/);
assert.match(nativeSource, /@gdexport/);
assert.match(nativeSource, /jsbradge_class_missing/);
assert.match(nativeSource, /jsbradge_auto_process_invalid/);
assert.match(nativeSource, /jsbradge_manifest_missing/);
assert.match(nativeSource, /jsbradge_owner_invalid/);
assert.match(nativeSource, /jsbradge_lifecycle_invalid/);
assert.match(nativeSource, /jsbradge_exports_invalid/);
assert.match(nativeSource, /is_valid_export_name/);
assert.match(nativeSource, /validate_jsbradge_commercial_script_metadata/);
assert.match(nativeSource, /owner/);

console.log("JsBradge script metadata regression passed.");
