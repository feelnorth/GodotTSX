#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const runtimeHeader = read("native/jsbradge_runtime/core/jsbradge_runtime.h");
const runtimeCpp = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const codecCpp = read("native/jsbradge_runtime/core/native_godot_variant_codec.cpp");

assert.match(runtimeHeader, /#include "jsbradge_generic_binding_registry\.h"/);
assert.match(runtimeHeader, /HashMap<uint64_t,\s*StringName>\s+typed_method_godot_names/);
assert.match(runtimeCpp, /visit_generated_godot_typed_methods/);
assert.match(runtimeCpp, /method_names->insert\(typed_binding_key/);
assert.match(runtimeCpp, /has_complex_typed_api_argument/);
assert.match(runtimeCpp, /dispatch_generic_typed_object_call/);
assert.match(runtimeCpp, /generic_binding_registry\.call_method/);
assert.match(runtimeCpp, /record_api_callable/);
assert.match(runtimeCpp, /_on_api_callable_0/);
assert.match(runtimeCpp, /_on_api_callable_4/);
assert.match(runtimeCpp, /callbackId/);
assert.match(runtimeCpp, /make_typed_callable_callback/);
assert.match(runtimeCpp, /decode_typed_api_argument/);
assert.match(codecCpp, /godot_type == "Callable"/);

console.log("Native Callable variant dispatch regression passed.");
