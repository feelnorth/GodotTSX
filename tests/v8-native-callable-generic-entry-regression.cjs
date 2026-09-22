#!/usr/bin/env node
"use strict";

// The generated direct callback and the numeric-ID compatibility callback must
// receive the same native Variant payload.  This is a source contract only;
// it does not run Godot or collect timing.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
const kernel = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/core/jsbradge_native_method_kernel.cpp"),
  "utf8",
);

function body(text, signature) {
  const start = text.indexOf(signature);
  assert.ok(start >= 0, `missing function: ${signature}`);
  const open = text.indexOf("{", start + signature.length);
  let depth = 0;
  let quote = null;
  let comment = null;
  for (let index = open; index < text.length; ++index) {
    const current = text[index];
    const next = text[index + 1];
    if (comment === "line") {
      if (current === "\n") comment = null;
      continue;
    }
    if (comment === "block") {
      if (current === "*" && next === "/") {
        comment = null;
        ++index;
      }
      continue;
    }
    if (quote !== null) {
      if (current === "\\") ++index;
      else if (current === quote) quote = null;
      continue;
    }
    if (current === "/" && next === "/") {
      comment = "line";
      ++index;
      continue;
    }
    if (current === "/" && next === "*") {
      comment = "block";
      ++index;
      continue;
    }
    if (current === '"' || current === "'") {
      quote = current;
      continue;
    }
    if (current === "{") ++depth;
    if (current === "}" && --depth === 0) return text.slice(open, index + 1);
  }
  assert.fail(`unterminated function: ${signature}`);
}

const descriptor = body(source, "bool v8_value_to_typed_descriptor(");
const nativeBranch = descriptor.slice(descriptor.indexOf("if (native_variant_supplied)"));
assert.match(nativeBranch, /out_descriptor\.native_variant_view\.input/u);
assert.match(
  nativeBranch,
  /out_descriptor\.value\s*=\s*JsBradgeTypedValueCodec::encode_variant\(\s*\*out_descriptor\.native_variant_view\.input\s*\)/u,
  "numeric-ID frame conversion must carry the native Variant value, not only its view",
);
assert.match(nativeBranch, /return true;/u);

const numericEntry = body(kernel, "JsBradgeTypedCallResult jsbradge_invoke_native_method_frame(");
assert.match(numericEntry, /compact_from_typed_value\(frame\.data\(\)\[index\]/u);

console.log("V8 generic numeric Callable payload regression contract passed.");
