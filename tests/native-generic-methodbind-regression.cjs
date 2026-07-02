#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const registryHeader = read("native/jsbradge_runtime/core/jsbradge_generic_binding_registry.h");
assert.match(registryHeader, /JsBradgeGenericBindingRegistry/);
assert.match(registryHeader, /call_method/);
assert.match(registryHeader, /get_property/);
assert.match(registryHeader, /set_property/);
assert.match(registryHeader, /connect_signal/);

const codecHeader = read("native/jsbradge_runtime/core/jsbradge_generic_variant_codec.h");
assert.match(codecHeader, /JsBradgeGenericVariantCodec/);
assert.match(codecHeader, /decode_argument/);
assert.match(codecHeader, /encode_return/);

const generated = read("native/jsbradge_runtime/generated/godot_generic_bindings.cpp");
assert.match(generated, /MethodBind/);
assert.match(generated, /ClassDB/);
assert.doesNotMatch(generated, /Basketball/);
assert.match(generated, /\(void\)registry;/);
assert.doesNotMatch(generated, /void\(registry\);/);

console.log("Native generic MethodBind regression passed.");
