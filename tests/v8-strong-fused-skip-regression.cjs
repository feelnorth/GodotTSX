"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const arenaHeader = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const arenaSource = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");

assert.match(
  arenaHeader,
  /bool can_skip_strong_non_ref_post_call_state_query\(\s*\n\s*const V8TypedReceiverTokenSnapshot &token\) const noexcept/,
);
assert.match(arenaHeader, /!record->native_destroyed\.load\(std::memory_order_acquire\)/u);
assert.match(arenaHeader, /record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT/u);
assert.match(arenaHeader, /!record->direct_ref_retained && record->node_compatible/u);

const scope = /^class ScopedV8FusedPostCallContext final \{[^]*?^\};/mu.exec(bindings)?.[0];
assert.ok(scope, "fused scope body missing");
assert.match(scope, /skip_strong_non_ref_state_query/u);
assert.match(scope, /can_skip_strong_non_ref_post_call_state_query\(\s*tokens\[index\]\)/u);
assert.match(scope, /if \(all_strong_non_ref\) return;/u);

const targets = /^struct V8MethodPostCallTargets \{[^]*?^\};/mu.exec(bindings)?.[0];
assert.ok(targets, "post-call target view missing");
assert.match(targets, /bool skip_strong_non_ref_state_query = false;/u);
assert.match(bindings, /targets\.skip_strong_non_ref_state_query/u);
assert.match(
  arenaSource,
  /declaring_class_id == JSB_CLASS_NODE[\s\S]*\(method_id == 3003u \|\| method_id == 3004u\)/u,
);
assert.match(arenaSource, /signature->arguments\[0\]\.class_id == JSB_CLASS_NODE/u);

const requiredRoute = /return dispatch_v8_method_post_call_strategy\(\s*\n\s*receiver_token\.arena,\s*\n\s*\{direct_argument_tokens, nullptr, argument_count,\s*\n\s*method_data\.node_argument_post_call_state_projection\}/u;
assert.match(bindings, requiredRoute);
assert.match(bindings, /accept_strong_non_ref_object_after_native_call\(/u);
assert.match(bindings, /if \(!state_projected &&\s*\n\s*!refresh_v8_typed_node_tokens_after_native_call/u);

console.log("v8_strong_fused_skip_regression:ok; strong exact route skips only discarded fused state and keeps post-call fallback");
