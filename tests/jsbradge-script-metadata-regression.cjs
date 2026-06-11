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
  "// @jsbradge class JSNativeScriptDemo",
  "// @jsbradge manifest res://../sample-game/puerts-basketball/jsbradge.bundle.json",
  "// @jsbradge runtime ../../JsBradgeRuntime",
  "// @jsbradge autoProcess false",
  "export function start() {}",
].join("\n");

assert.deepEqual(parseJsBradgeScriptMetadata(source), {
  className: "JSNativeScriptDemo",
  bundleManifestPath: "res://../sample-game/puerts-basketball/jsbradge.bundle.json",
  runtimePath: "../../JsBradgeRuntime",
  autoProcess: false,
  lifecycle: [],
  owner: "",
  exports: [],
});

assert.deepEqual(parseJsBradgeScriptMetadata("// @jsbradge class Player\n"), {
  className: "Player",
  bundleManifestPath: "",
  runtimePath: "",
  autoProcess: true,
  lifecycle: [],
  owner: "",
  exports: [],
});

assert.throws(() => parseJsBradgeScriptMetadata("// @jsbradge manifest res://game.json"), /jsbradge_class_missing/);
assert.throws(() => parseJsBradgeScriptMetadata("// @jsbradge class"), /jsbradge_class_missing/);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge autoProcess maybe\n// @jsbradge class Demo"),
  /jsbradge_auto_process_invalid/,
);

const commercialSource = [
  "// @jsbradge class PlayerController",
  "// @jsbradge manifest res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
  "// @jsbradge runtime ../../JsBradgeRuntime",
  "// @jsbradge lifecycle start,update,physics_update,input,dispose",
  "// @jsbradge owner typescript",
  "// @jsbradge exports speed:number,enabled:boolean",
  "export class PlayerController {}",
].join("\n");

assert.deepEqual(parseJsBradgeScriptMetadata(commercialSource, { commercial: true }), {
  className: "PlayerController",
  bundleManifestPath: "res://../sample-game/commercial-ts-authoring/jsbradge.bundle.json",
  runtimePath: "../../JsBradgeRuntime",
  autoProcess: true,
  lifecycle: ["start", "update", "physics_update", "input", "dispose"],
  owner: "typescript",
  exports: [
    { name: "speed", type: "number" },
    { name: "enabled", type: "boolean" },
  ],
});

assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class MissingManifest\n// @jsbradge owner typescript", { commercial: true }),
  /jsbradge_manifest_missing/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class BadOwner\n// @jsbradge manifest res://x.json\n// @jsbradge owner gdscript", { commercial: true }),
  /jsbradge_owner_invalid/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class BadLifecycle\n// @jsbradge manifest res://x.json\n// @jsbradge owner typescript\n// @jsbradge lifecycle start,tick", { commercial: true }),
  /jsbradge_lifecycle_invalid/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class BadLifecycle\n// @jsbradge lifecycle start,"),
  /jsbradge_lifecycle_invalid/,
);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge class BadExports\n// @jsbradge exports speed,"),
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
assert.match(nativeSource, /@jsbradge/);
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
