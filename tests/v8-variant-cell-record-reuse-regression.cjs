#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);

assert.match(source, /struct V8OwnedVariantCell[\s\S]*?size_t slot_index = 0;/);
assert.match(source, /g_v8_reusable_owned_variant_cell_slots/);

const allocate = functionBody("make_v8_variant_cell_object_for_handle");
assert.match(allocate, /g_v8_reusable_owned_variant_cell_slots\.pop_back\(\)/);
assert.match(allocate, /g_v8_owned_variant_cells\[slot\]/);
assert.match(allocate, /if \(record == nullptr\)[\s\S]*?g_v8_owned_variant_cells\.push_back/);

const dispose = functionBody("v8_variant_cell_dispose");
assert.match(dispose, /SetAlignedPointerInInternalField\(0, nullptr\)/);
assert.match(dispose, /record->js_object\.Reset\(\)/);
assert.match(dispose, /recycle_v8_variant_cell_record_locked\(record\)/);

const weak = functionBody("v8_variant_cell_weak_callback");
assert.doesNotMatch(weak, /g_v8_owned_variant_cells\.erase|remove_if/);
assert.match(weak, /recycle_v8_variant_cell_record_locked\(record\)/);
assert.match(
  functionBody("recycle_v8_variant_cell_record_locked"),
  /g_v8_reusable_owned_variant_cell_slots\.push_back\(record->slot_index\)/,
);

console.log("V8 VariantCell record reuse regression passed.");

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
