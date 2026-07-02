#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const quickjs = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp"), "utf8");

assert.match(quickjs, /#include <godot_cpp\/variant\/callable_custom\.hpp>/);
assert.match(quickjs, /class QuickJsFunctionCallable/);
assert.match(quickjs, /Callable\(memnew\(QuickJsFunctionCallable/);
assert.match(quickjs, /quickjs_value_to_variant_slow_path/);
assert.match(quickjs, /JS_IsFunction/);
assert.match(quickjs, /JS_IsArray/);
assert.match(quickjs, /__godotType/);
assert.match(quickjs, /JsBradgeTypedValueCodec::encode_variant/);

console.log("Native QuickJS complex Variant slot regression passed.");
