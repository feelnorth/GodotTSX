"use strict";

// Static contract for the signature-level primitive-argument fast route.
// This test intentionally does not run the Runtime or any benchmark.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8"
);

function body(marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `missing function: ${marker}`);
  const open = source.indexOf("{", start);
  assert.ok(open >= 0, `missing opening brace: ${marker}`);
  let depth = 0;
  let quote = "";
  let comment = "";
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1];
    if (comment === "line") {
      if (ch === "\n") comment = "";
      continue;
    }
    if (comment === "block") {
      if (ch === "*" && next === "/") {
        comment = "";
        i += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "/" && next === "/") {
      comment = "line";
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      comment = "block";
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  assert.fail(`unterminated function: ${marker}`);
}

const helper = body("try_v8_native_direct_primitive_method_call(");
assert.match(
  helper,
  /V8NativePrimitiveFastCallResult/,
  "primitive route must have an explicit eligibility/result state"
);
assert.match(
  helper,
  /args\.Length\(\)/,
  "primitive route must validate supplied arity"
);
assert.match(
  helper,
  /snapshot_v8_direct_primitive_arguments/,
  "primitive route must admit only direct primitive conversions"
);
const conversionHelper = body("snapshot_v8_direct_primitive_argument(");
assert.match(
  conversionHelper,
  /snapshot_v8_checked_native_number|IsBoolean/,
  "primitive conversion helper must inspect V8 primitive values directly"
);
assert.doesNotMatch(
  helper,
  /snapshot_v8_native_call_argument|V8NativeSuppliedFrame/,
  "eligible primitive calls must not construct the compatibility frame"
);

const callStart = source.indexOf("V8NativePrimitiveFastCallResult primitive_result =");
const frameStart = source.indexOf("std::optional<SuppliedFrameStorage> frame_storage;");
assert.ok(callStart >= 0, "native signature callback must invoke primitive route");
assert.ok(frameStart >= 0, "generic compatibility frame must remain available");
assert.ok(
  callStart < frameStart,
  "primitive route must be attempted before the fixed-capacity compatibility frame"
);

require("./v8-primitive-pin-retention-regression.cjs");
console.log("V8 native primitive-argument route regression contract passed.");
