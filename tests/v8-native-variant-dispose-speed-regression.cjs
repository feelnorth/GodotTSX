#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(
    root,
    "native",
    "jsbradge_runtime",
    "backends",
    "v8",
    "v8_native_variant_wrapper.cpp",
  ),
  "utf8",
);

const start = source.indexOf("void v8_native_variant_dispose_callback(");
const end = source.indexOf("\n}\n", start);
assert.ok(start >= 0 && end > start, "dispose callback body must exist");
const body = source.slice(start, end + 3);

assert.match(body, /#if JSBRADGE_NATIVE_CALL_SPEED/u);
assert.match(body, /is_v8_native_variant_wrapper\(args\.This\(\)\)/u);
assert.match(body, /require_trusted_v8_native_variant_callback\(/u);
assert.match(body, /#else/u);
assert.match(body, /require_v8_native_variant\(/u);
assert.match(
  body,
  /V8_NATIVE_VARIANT_ANY_TYPE/u,
  "dispose must retain the any-container type contract",
);

console.log("V8 native Variant dispose speed-route regression passed.");
