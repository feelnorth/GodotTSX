"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..");
const planHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_native_method_plan.h"), "utf8");
const generator = fs.readFileSync(path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"), "utf8");
const bindings = require("./helpers/v8-owned-value-completion-source.cjs").historicalBytes(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp")).toString("utf8");
const arena = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"), "utf8");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(/struct JsBradgeNativeMethodSpec[\s\S]*?bool is_const\s*=\s*false/.test(planHeader),
  "native method spec must carry an explicit const-method bit");
assert(/method\.isConst\s*===\s*true/.test(generator),
  "typed binding generator must emit MethodBind isConst metadata");
const helper = bindings.slice(bindings.indexOf("bool refresh_v8_typed_node_tokens_after_native_call("),
  bindings.indexOf("bool refresh_v8_typed_node_snapshots_after_native_call("));
assert(helper.length > 0, "post-call helper must be located");
assert(!/receiver_const_method|is_const/.test(helper),
  "const metadata alone cannot bypass post-call state convergence (Node.duplicate can call script getters)");
assert(!/spec->is_const/.test(bindings),
  "descriptive const metadata must not authorize a callback synchronization bypass");
assert(/resolve_record_pointer_after_callback_validation\(/.test(helper),
  "speed must retain validated-address post-call liveness convergence");
assert(/query_and_apply_js_owned_node_state_in_valid_context\([\s\S]*?query_binding_state/.test(arena),
  "ownership state query must remain implemented for GC/free/safepoint boundaries");
assert(!/query_and_apply_js_owned_node_state/.test(helper),
  "speed ordinary post-call helper must not query ownership state");
assert(/refresh_js_owned_node_state\(token\)/.test(bindings),
  "argument and non-const refresh path must remain available");

const plans = fs.readFileSync(path.join(root, "native/jsbradge_runtime/generated/godot_native_method_plans.cpp"), "utf8");
assert(/"Node", "duplicate", true,/.test(plans),
  "generated const metadata includes a callback-capable method; it is not an effect proof");

console.log("Const method refresh contract passed.");
