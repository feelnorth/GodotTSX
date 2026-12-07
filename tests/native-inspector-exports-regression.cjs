#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const metadataHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_metadata.h"), "utf8");
const metadataSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_metadata.cpp"), "utf8");
const scriptSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script.cpp"), "utf8");
const instanceHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_instance.h"), "utf8");
const instanceSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_instance.cpp"), "utf8");

assert.match(metadataHeader, /GodotTSXScriptExportMetadata/);
assert.match(metadataHeader, /default_value/);
assert.match(metadataHeader, /property_hint/);
assert.match(metadataSource, /parse_export_default_value/);
assert.match(metadataSource, /speed:number=4\.5/);
assert.match(scriptSource, /_get_script_property_list/);
assert.match(scriptSource, /PROPERTY_USAGE_DEFAULT/);
assert.match(scriptSource, /exports_to_property_list/);
assert.match(instanceHeader, /exported_properties/);
assert.match(instanceSource, /get_property_list_func/);
assert.match(instanceSource, /set_exported_property/);
assert.match(instanceSource, /get_exported_property/);

console.log("Native Inspector exports regression passed.");
