"use strict";

// Static non-timing contract for the scalar callback's validated-record lease
// acquisition. It proves the duplicate pre-CAS admission checks are not
// replaced by an unprotected counter increment.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const bindings = require("./helpers/v8-owned-value-completion-source.cjs").historicalBytes(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp")).toString("utf8");
const arenaHeader = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h"),
  "utf8",
);
const arenaSource = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"),
  "utf8",
);

function body(source, marker) {
  const start = source.indexOf(marker);
  assert.ok(start >= 0, marker);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    else if (source[index] === "}" && --depth === 0) {
      return source.slice(open, index + 1);
    }
  }
  assert.fail(`${marker} body`);
}

assert.match(
  arenaHeader,
  /acquire_invocation_lease_after_callback_validation/u,
);
const fastLease = body(
  arenaSource,
  "bool V8TypedObjectArena::acquire_invocation_lease_after_callback_validation(",
);
assert.match(fastLease, /is_owner_thread\(\)[\s\S]*?disposed/u);
assert.match(fastLease, /invocation_lease_count\.load\(std::memory_order_relaxed\)/u);
assert.match(fastLease, /compare_exchange_weak/u);
assert.match(fastLease, /opaque\.runtime_id[\s\S]*?opaque\.generation/u);
assert.match(fastLease, /finalization_complete/u);
assert.match(fastLease, /native_destroyed\.load\(std::memory_order_acquire\)/u);
assert.match(fastLease, /release_invocation_lease\(record\)/u);

const callback = body(
  bindings,
  "void v8_direct_typed_zero_arg_scalar_method_call(",
);
const admission = callback.indexOf("snapshot_v8_direct_scalar_call_admission");
const lease = callback.indexOf("std::optional<V8InvocationLease> invocation_lease");
assert.ok(admission >= 0 && admission < lease);
assert.match(
  callback.slice(lease),
  /receiver_token\.generation,\s*true\)/u,
);
assert.match(callback, /receiver_turn_pinned\s*\?/u);
assert.match(callback, /receiver_turn_pin_valid\([\s\S]*?receiver\.record\)/u);
assert.match(callback, /invocation_lease->valid\([\s\S]*?receiver_token\.generation\)/u);
assert.match(
  callback,
  /refresh_v8_typed_node_tokens_after_native_call<true>/u,
);

console.log("V8 validated lease admission regression passed; no timing/concurrency claim.");
