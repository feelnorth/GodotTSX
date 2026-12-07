#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = require("./helpers/v8-owned-value-completion-source.cjs").historicalBytes(path.join(__dirname, "..", "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp")).toString("utf8");

function definition(name) {
  const match = new RegExp(`\\b${name}\\s*\\([^;{}]*\\)\\s*\\{`, "u").exec(source);
  assert.ok(match, `missing definition: ${name}`);
  const open = source.indexOf("{", match.index);
  let depth = 1;
  for (let index = open + 1; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}" && --depth === 0) return source.slice(match.index, index + 1);
  }
  assert.fail(`unclosed definition: ${name}`);
}

const admission = definition("snapshot_v8_direct_scalar_call_admission");
for (const required of [
  "snapshot_v8_typed_object_receiver",
  "snapshot_v8_trusted_direct_method_dispatch",
  "resolve_record_pointer_after_callback_validation",
  "direct_zero_arg_scalar",
  "class_id",
]) {
  assert.ok(admission.includes(required), `admission missing ${required}`);
}

const callback = definition("v8_direct_typed_zero_arg_scalar_method_call");
assert.ok(callback.indexOf("snapshot_v8_direct_scalar_call_admission") >= 0);
assert.ok(callback.indexOf("snapshot_v8_direct_scalar_call_admission") < callback.indexOf("V8InvocationLease"));
for (const required of [
  "args.Length() != 0",
  "v8_direct_typed_method_call(args)",
  "refresh_v8_typed_node_tokens_after_native_call<true>",
  "make_v8_int64_value",
]) {
  assert.ok(callback.includes(required), `callback missing ${required}`);
}
assert.ok(
  callback.includes("receiver_turn_pinned") && callback.includes("receiver_turn_pin_valid(") &&
    callback.includes("invocation_lease->valid("),
  "scalar callback must retain pin validation and lease fallback validation",
);

console.log("V8 direct scalar admission regression passed.");
