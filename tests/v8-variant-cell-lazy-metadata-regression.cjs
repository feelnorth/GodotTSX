#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);

const template = functionBody("make_v8_variant_cell_template");
assert.match(template, /SetNativeDataProperty\([\s\S]*?"handle"[\s\S]*?v8_variant_cell_handle/);
assert.match(template, /object_template->Set\([\s\S]*?"__godotType"[\s\S]*?v8_variant_cell_godot_type/);

const allocate = functionBody("make_v8_variant_cell_object_for_handle");
assert.doesNotMatch(allocate, /make_v8_variant_cell_handle_object/);
assert.doesNotMatch(allocate, /set_v8_godot_type/);
assert.doesNotMatch(allocate, /DefineOwnProperty/);

const handleGetter = functionBody("v8_variant_cell_handle");
assert.match(handleGetter, /v8_variant_cell_record\(info\.This\(\)\)/);
assert.match(handleGetter, /!record->active|record->registry == nullptr/);
assert.match(handleGetter, /make_v8_variant_cell_handle_object/);

console.log("V8 VariantCell lazy metadata regression passed.");

function functionBody(name) {
  const signature = new RegExp(`(?:void|v8::Local<[^>]+>)\\s+${name}\\s*\\([^;{]*\\)\\s*\\{`);
  const match = signature.exec(source);
  assert.ok(match, `Missing function: ${name}`);
  const open = source.indexOf("{", match.index + match[0].lastIndexOf("{"));
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, index + 1);
    }
  }
  assert.fail(`Unterminated function body: ${name}`);
}
