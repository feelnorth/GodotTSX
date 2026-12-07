#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "..", "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);

assert.match(source, /bool snapshot_v8_direct_method_dispatch_impl\([\s\S]*?bool trusted_data\)/u);
assert.match(
  source,
  /trusted_data\s*\?[\s\S]*?resolve_trusted_callback_slot\([\s\S]*?:\s*arena->resolve_callback_slot\(/u,
  "trusted snapshot must preserve the ordinary resolver as its false branch",
);
assert.match(
  source,
  /#if GODOTTSX_NATIVE_CALL_SPEED\s+bool snapshot_v8_trusted_direct_method_dispatch[\s\S]*?#endif/u,
  "trusted direct snapshot must remain speed-only",
);
assert.match(
  source,
  /bool snapshot_v8_direct_scalar_call_admission[\s\S]*?snapshot_v8_trusted_direct_method_dispatch\(/u,
  "the scalar admission helper must use trusted direct dispatch",
);
assert.match(
  source,
  /void v8_direct_typed_zero_arg_scalar_method_call[\s\S]*?snapshot_v8_direct_scalar_call_admission\(/u,
  "the zero-argument scalar callback must use the scalar admission helper",
);
console.log("V8 trusted direct scalar regression passed.");
