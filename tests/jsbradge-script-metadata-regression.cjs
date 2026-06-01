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
});

assert.deepEqual(parseJsBradgeScriptMetadata("// @jsbradge class Player\n"), {
  className: "Player",
  bundleManifestPath: "",
  runtimePath: "",
  autoProcess: true,
});

assert.throws(() => parseJsBradgeScriptMetadata("// @jsbradge manifest res://game.json"), /jsbradge_class_missing/);
assert.throws(() => parseJsBradgeScriptMetadata("// @jsbradge class"), /jsbradge_class_missing/);
assert.throws(
  () => parseJsBradgeScriptMetadata("// @jsbradge autoProcess maybe\n// @jsbradge class Demo"),
  /jsbradge_auto_process_invalid/,
);

const nativeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_metadata.h"), "utf8");
const nativeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/src/jsbradge_script_metadata.cpp"), "utf8");
assert.match(nativeHeader, /struct JsBradgeScriptMetadata/);
assert.match(nativeHeader, /class_name/);
assert.match(nativeHeader, /bundle_manifest_path/);
assert.match(nativeHeader, /runtime_path/);
assert.match(nativeHeader, /auto_process/);
assert.match(nativeSource, /@jsbradge/);
assert.match(nativeSource, /jsbradge_class_missing/);
assert.match(nativeSource, /jsbradge_auto_process_invalid/);

console.log("JsBradge script metadata regression passed.");
