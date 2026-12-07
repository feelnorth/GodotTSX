#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const bindings = fs.readFileSync(
  path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  "utf8",
);
const lifecycle = bindings.slice(
  bindings.indexOf("struct V8FunctionCallableState"),
  bindings.indexOf("bool v8_object_has_internal_typed_object"),
);

assert.match(
  lifecycle,
  /std::atomic<\s*uint32_t\s*>\s+active_wrapper_count/u,
  "A cached function state must count live CallableCustom wrappers independently of shared_ptr references",
);
assert.match(
  lifecycle,
  /retain_v8_function_callable_wrapper/u,
  "Cache hits must retain a wrapper before publishing the shared state",
);
assert.match(
  lifecycle,
  /release_v8_function_callable_wrapper/u,
  "Wrapper destruction must release only its own wrapper reference",
);
assert.match(
  lifecycle,
  /g_v8_function_callable_state_cache/u,
  "Function identity must resolve through a weak state cache",
);
assert.match(
  lifecycle,
  /std::weak_ptr<V8FunctionCallableState>/u,
  "The state cache must not strongly retain a V8 Function",
);
assert.match(
  lifecycle,
  /signal_owner != nullptr[\s\S]*?state/u,
  "Typed signal owners must remain per connection while execution state may be shared",
);
assert.match(
  lifecycle,
  /active_wrapper_count[\s\S]*?invalidate_on_owner_thread/u,
  "The shared state may invalidate only after the last Callable wrapper is released",
);
assert.match(
  lifecycle,
  /g_v8_function_callable_state_cache[\s\S]*?registry/u,
  "Cache entries must be scoped to the owning registry",
);

console.log("V8 function callable state-cache contract regression passed.");
