#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const quickjsHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const editorManifest = JSON.parse(
  fs.readFileSync(path.join(root, "sample-game/editor-commercial-flow/jsbradge.bundle.json"), "utf8")
);
const editorSourceMap = JSON.parse(
  fs.readFileSync(path.join(root, "sample-game/editor-commercial-flow/entry.js.map"), "utf8")
);
const editorTsSource = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo/scripts/ts/EditorCommercialRuntimeDemo.ts"),
  "utf8"
);

assert.match(quickjsHeader, /register_source_map/);
assert.match(quickjsHeader, /clear_source_maps/);
assert.match(quickjsHeader, /apply_source_map/);
assert.match(quickjsHeader, /source_maps/);

assert.match(quickjsSource, /x_jsbradgeLineMappings/);
assert.match(quickjsSource, /decode_base64_vlq_value/);
assert.match(quickjsSource, /find_standard_source_map_mapping/);
assert.match(quickjsSource, /skip_source_map_segment_tail/);
assert.match(quickjsSource, /sourceMapResolved/);
assert.match(quickjsSource, /generatedSourcePath/);
assert.match(quickjsSource, /generatedLine/);
assert.match(quickjsSource, /generatedColumn/);
assert.match(quickjsSource, /register_source_map/);
assert.match(quickjsSource, /clear_source_maps/);
assert.match(quickjsSource, /apply_source_map\(location\)/);

assert.match(runtimeHeader, /load_source_maps_from_manifest/);
assert.match(runtimeSource, /load_source_maps_from_manifest/);
assert.match(runtimeSource, /sourceMaps/);
assert.match(runtimeSource, /runtime_backend\(\)\.clear_source_maps\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.register_source_map/);
assert.doesNotMatch(runtimeSource, /quickjs\.(clear_source_maps|register_source_map)/);

assert.equal(
  packageJson.scripts["test:native-source-map-resolution"],
  "node tests/native-source-map-resolution-regression.cjs"
);
assert.match(
  packageJson.scripts["test:godot-ts-editor-debugger-commercial"],
  /test:native-source-map-resolution/
);

assert.equal(editorManifest.sourceMap, true);
assert.deepEqual(editorManifest.sourceMaps, ["entry.js.map"]);
assert.ok(editorManifest.resources.includes("entry.js.map"));
assert.equal(editorSourceMap.file, "entry.js");
assert.equal(editorSourceMap.sources[0], "res://scripts/ts/EditorCommercialRuntimeDemo.ts");
assert.match(editorSourceMap.mappings, /[A-Za-z0-9+/]/);
assert.ok(Array.isArray(editorSourceMap.x_jsbradgeLineMappings));
assert.ok(editorSourceMap.x_jsbradgeLineMappings.length >= 5);
assert.match(editorTsSource, /throwDiagnosticsProbe\(context\)/);

console.log("Native source map resolution regression passed.");
