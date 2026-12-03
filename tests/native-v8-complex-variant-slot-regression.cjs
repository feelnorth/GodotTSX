#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const v8 = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");

assert.match(v8, /#include <godot_cpp\/variant\/callable_custom\.hpp>/);
assert.match(v8, /class V8JsFunctionCallable/);
assert.match(v8, /Callable\(memnew\(V8JsFunctionCallable/);
assert.match(v8, /v8_value_to_variant_slow_path/);
assert.match(v8, /value->IsFunction\(\)/);
assert.match(v8, /value->IsArray\(\)/);
assert.match(v8, /__godotType/);
assert.match(v8, /JsBradgeTypedValueCodec::encode_variant/);

console.log("Native V8 complex Variant slot regression passed.");
