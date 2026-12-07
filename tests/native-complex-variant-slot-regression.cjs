#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const header = read("native/godottsx_runtime/core/godottsx_typed_value_codec.h");
const cpp = read("native/godottsx_runtime/core/godottsx_typed_value_codec.cpp");

assert.match(header, /GodotTSXTypedValueKind[\s\S]*VARIANT/, "Typed ABI must expose a complex Variant value kind.");
assert.match(header, /Variant\s+variant_value/, "Typed value must carry the original Godot Variant for complex arguments.");
assert.match(header, /encode_variant\(const Variant &value\)/, "Typed value codec must explicitly encode complex Variant arguments.");
assert.match(cpp, /GodotTSXTypedValueCodec::encode_variant\(const Variant &value\)/);
assert.match(cpp, /case GodotTSXTypedValueKind::VARIANT:/);
assert.match(cpp, /return value\.variant_value/);
assert.match(cpp, /out_value = encode_variant\(value\)/);

console.log("Native complex Variant slot regression passed.");
