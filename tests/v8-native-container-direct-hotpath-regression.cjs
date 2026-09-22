#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const v8 = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const v8Methods = read("native/jsbradge_runtime/backends/v8/v8_native_variant_container_methods.cpp");
const v8Wrapper = read("native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const storeHeader = read("native/jsbradge_runtime/core/jsbradge_variant_cell_store.h");
const storeSource = read("native/jsbradge_runtime/core/jsbradge_variant_cell_store.cpp");
const runner = read("tools/windows-v8-benchmark-core/jsbradge-runner.cjs");
const types = read("js-core/godot-native-containers.ts");

const directCallbacks = [
  "length_callback",
  "get_callback",
  "set_callback",
  "push_callback",
  "clear_callback",
  "has_callback",
  "erase_callback",
  "entries_callback",
  "duplicate_callback",
  "snapshot_callback",
];

for (const callback of directCallbacks) {
  const body = functionBody(v8Methods, callback);
  assert.match(body, callback === "set_callback" ? /require_mutating_receiver\s*\(/ : /require_receiver\s*\(/,
    `${callback} must unwrap a direct native record.`);
  assert.match(body, /record->value/, `${callback} must operate on the direct Variant value.`);
  assert.doesNotMatch(body, /VariantCell|variant_cell|variant_cells\s*\(|release_queue/);
}
assert.doesNotMatch(`${v8}\n${v8Methods}\n${v8Wrapper}`, /VariantCell|variant_cell|variant_cells\s*\(|release_queue/);
assert.match(v8Wrapper, /SetAlignedPointerInInternalField\(0,\s*lease\)/);

assert.match(storeHeader, /JsBradgeVariantCellError dictionary_entries\s*\(/);
assert.match(types, /export class GodotArray[\s\S]*?clear\(\): void/);
assert.match(types, /export class GodotDictionary[\s\S]*?clear\(\): void/);
assert.match(types, /export type GodotArrayRef<T = GodotVariant> = GodotArray<T>/);
assert.match(types, /export type GodotDictionaryRef<K = GodotVariant, V = GodotVariant> = GodotDictionary<K, V>/);

for (const field of ["read_count", "write_count"]) {
  assert.match(storeHeader, new RegExp(`uint64_t ${field} = 0;`));
}
assert.match(functionBody(storeSource, "JsBradgeVariantCellStore::read"), /read_count \+= 1;/);
assert.match(functionBody(storeSource, "JsBradgeVariantCellStore::write"), /write_count \+= 1;/);
for (const field of ["directOperationCount", "readCount", "writeCount", "releaseQueueDrainCount"]) {
  assert.match(runner, new RegExp(`"${field}"`), `Canonical samples must expose ${field}.`);
}

const packedConverter = functionBody(v8Methods, "convert_packed_input");
assert.doesNotMatch(packedConverter, /variant_to_v8_value|v8_value_to_variant_slow_path/);
for (const reader of [
  "decode_v8_typed_vector2",
  "decode_v8_typed_vector3",
  "decode_v8_typed_vector4",
  "decode_v8_typed_color",
]) {
  assert.match(packedConverter, new RegExp(`${reader}\\s*\\(`));
}
const packedToValue = functionBody(v8Methods, "packed_get");
assert.doesNotMatch(packedToValue, /variant_to_v8_value/);
for (const type of ["PACKED_BYTE_ARRAY", "PACKED_INT32_ARRAY", "PACKED_FLOAT32_ARRAY", "PACKED_FLOAT64_ARRAY"]) {
  assert.match(packedToValue, new RegExp(`Variant::${type}`));
}
const packedPush = functionBody(v8Methods, "push_callback");
assert.doesNotMatch(packedPush, /variant_cells\s*\(|Variant::call\s*\(/);
assert.match(packedPush, /packed_push_all\s*\(/);

console.log("V8 Array/Dictionary direct-record hot-path regression passed.");

function functionBody(source, name) {
  const signature = new RegExp(`(?:bool|void|JsBradgeVariantCellError|v8::(?:Local|MaybeLocal)<[^>]+>)\\s+${name}\\s*\\([^;{]*\\)\\s*(?:const\\s*)?\\{`);
  const match = signature.exec(source);
  assert.ok(match, `Missing function: ${name}`);
  const open = source.indexOf("{", match.index + match[0].lastIndexOf("{"));
  assert.notEqual(open, -1, `Missing function body: ${name}`);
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

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
