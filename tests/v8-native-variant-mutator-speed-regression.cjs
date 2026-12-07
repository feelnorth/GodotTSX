#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(
    path.resolve(__dirname, ".."),
    "native",
    "godottsx_runtime",
    "backends",
    "v8",
    "v8_native_variant_container_methods.cpp",
  ),
  "utf8",
);

function functionBody(name, nextName) {
  const start = source.indexOf(name);
  const end = source.indexOf(nextName, start);
  assert.ok(start >= 0 && end > start, `${name} must exist`);
  return source.slice(start, end);
}

const arrayClear = functionBody("void array_clear_callback(", "void array_erase_callback(");
const packedClear = functionBody(
  "void packed_clear_callback(",
  "void get_callback(",
);
const erase = functionBody("void erase_callback(", "bool install_v8_native_variant_container_methods(");

for (const [name, body] of [["array.clear", arrayClear], ["packed.clear", packedClear], ["erase", erase]]) {
  assert.match(
    body,
    /require_mutating_receiver\(/u,
    `${name} must use the speed mutating-receiver admission path`,
  );
}

console.log("V8 native Variant mutator speed regression passed.");
