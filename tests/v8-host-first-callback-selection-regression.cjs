#!/usr/bin/env node
"use strict";

// Non-timing route proof for the Windows V8 commercial default.  The default
// speed profile uses the Engine Typed Host for generated signatures, while
// generated zero-argument scalar and required-Object specializations remain
// first because their executors already enter that same Host boundary without
// the generic frame admission.  The explicitly selected direct profile keeps
// its wrapper-thunk experiment isolated behind GODOTTSX_DIRECT_GDEXTENSION_CALL.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const bindings = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);

function functionBody(source, marker) {
  const start = source.lastIndexOf(marker);
  assert.ok(start >= 0, `missing function: ${marker}`);
  const open = source.indexOf("{", start);
  assert.ok(open >= 0, `missing opening brace: ${marker}`);
  let depth = 0;
  let quote = "";
  let comment = "";
  for (let index = open; index < source.length; index += 1) {
    const ch = source[index];
    const next = source[index + 1];
    if (comment === "line") {
      if (ch === "\n") comment = "";
      continue;
    }
    if (comment === "block") {
      if (ch === "*" && next === "/") {
        comment = "";
        index += 1;
      }
      continue;
    }
    if (quote) {
      if (ch === "\\") index += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "/" && next === "/") {
      comment = "line";
      index += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      comment = "block";
      index += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}" && --depth === 0) return source.slice(start, index + 1);
  }
  assert.fail(`unterminated function: ${marker}`);
}

const selection = functionBody(
  bindings,
  "v8::FunctionCallback v8_callback_for_generated_method(",
);
assert.match(selection, /#if !GODOTTSX_DIRECT_GDEXTENSION_CALL/u,
  "Host-first default must be isolated from the explicit direct profile");
const hostFirst = selection.slice(
  selection.indexOf("#if !GODOTTSX_DIRECT_GDEXTENSION_CALL"),
  selection.indexOf("#if !GODOTTSX_DIRECT_GDEXTENSION_CALL") +
    selection.slice(selection.indexOf("#if !GODOTTSX_DIRECT_GDEXTENSION_CALL")).indexOf("#endif") +
    "#endif".length,
);
assert.match(hostFirst, /generated_v8_native_method_callback/u);
assert.match(hostFirst, /info\.native_spec/u);
assert.match(
  hostFirst,
  /info\.direct_required_object_thunk[\s\S]*v8_direct_typed_method_call/u,
  "the default speed profile must select the Host-backed required-Object specialization before the generic callback",
);
assert.ok(
  selection.indexOf("generated_v8_zero_arg_scalar_method") <
    selection.indexOf("generated_v8_native_method_callback"),
  "the scalar specialization must stay ahead of the generic Host callback",
);
assert.ok(
  hostFirst.indexOf("info.direct_required_object_thunk") <
    hostFirst.indexOf("generated_v8_native_method_callback"),
  "the required-Object specialization must stay ahead of the generic Host callback",
);
assert.match(
  selection.slice(selection.indexOf("#if !GODOTTSX_DIRECT_GDEXTENSION_CALL")),
  /generated_v8_native_method_callback/u,
  "the non-direct speed profile must retain a generic Host callback for remaining signatures",
);
assert.match(selection, /#if GODOTTSX_DIRECT_GDEXTENSION_CALL/u,
  "the direct wrapper-thunk experiment must remain explicitly gated");

console.log("V8 Host-first callback selection route regression passed.");
