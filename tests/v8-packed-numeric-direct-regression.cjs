#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const methods = read("native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp");
const wrapper = read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp");
const typed = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");

assert.match(methods, /#include <godot_cpp\/variant\/variant_internal\.hpp>/);

for (const symbol of ["packed_get", "packed_set", "packed_push_all"]) {
  const body = functionBody(methods, symbol);
  assert.match(body, symbol === "packed_get" ? /value\.get_type\(\)/ : /record->value/);
  assert.doesNotMatch(body, /VariantCell|variant_cells\s*\(|release_queue/);
}

for (const callback of ["get_callback", "set_callback", "push_callback"]) {
  const body = functionBody(methods, callback);
  assert.match(body, callback === "set_callback" ? /require_mutating_receiver\s*\(/ : /require_receiver\s*\(/);
  assert.match(body, /record->value/);
}

for (const type of [
  "PACKED_BYTE_ARRAY",
  "PACKED_INT32_ARRAY",
  "PACKED_INT64_ARRAY",
  "PACKED_FLOAT32_ARRAY",
  "PACKED_FLOAT64_ARRAY",
]) {
  assert.match(methods, new RegExp(`Variant::${type}`));
}

for (const getter of [
  "get_byte_array",
  "get_int32_array",
  "get_int64_array",
  "get_float32_array",
  "get_float64_array",
  "get_string_array",
  "get_vector2_array",
  "get_vector3_array",
  "get_vector4_array",
  "get_color_array",
]) {
  assert.match(methods, new RegExp(`VariantInternal::${getter}\\s*\\(`));
}

for (const symbol of ["packed_size", "packed_get", "packed_set", "packed_push_all", "packed_clear"]) {
  const body = functionBody(methods, symbol);
  assert.match(body, /VariantInternal::get_/);
  assert.doesNotMatch(
    body,
    /Packed(?:Byte|Int32|Int64|Float32|Float64|String|Vector2|Vector3|Vector4|Color)Array\s*\(\s*(?:record->)?value\s*\)/,
    `${symbol} must not create a temporary PackedArray owner on the hot path`,
  );
}

assert.match(methods, /numeric_limits\s*<\s*uint8_t\s*>/);
assert.match(methods, /numeric_limits\s*<\s*int32_t\s*>/);
assert.match(methods, /IsBigInt\s*\(/);
assert.match(methods, /GODOTTSX_MAX_SAFE_INTEGER/);
assert.match(wrapper, /GodotTSXNativeVariantRecord/);
assert.match(typed, /make_v8_native_variant_wrapper\s*\(/);
assert.doesNotMatch(`${methods}\n${wrapper}\n${typed}`, /V8OwnedVariantCell|variant_cells\s*\(|release_queue/);

console.log("V8 PackedArray numeric direct regression passed.");

function functionBody(source, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const candidates = source.matchAll(new RegExp(`\\b${escaped}\\s*\\(`, "g"));
  let open = -1;
  for (const candidate of candidates) {
    const argumentsOpen = source.indexOf("(", candidate.index);
    const argumentsClose = matchingDelimiter(source, argumentsOpen, "(", ")");
    let next = argumentsClose + 1;
    while (/\s/.test(source[next] ?? "")) next += 1;
    if (source[next] === "{") {
      open = next;
      break;
    }
  }
  assert.notEqual(open, -1, `Missing function: ${name}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(open, index + 1);
    }
  }
  assert.fail(`Unterminated function: ${name}`);
}

function matchingDelimiter(source, open, openCharacter, closeCharacter) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === openCharacter) depth += 1;
    if (source[index] === closeCharacter) depth -= 1;
    if (depth === 0) return index;
  }
  return -1;
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
