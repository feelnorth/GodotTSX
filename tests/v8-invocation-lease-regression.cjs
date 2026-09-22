"use strict";
// Static lease contract only. Runtime/GC behavior is covered by existing Windows fixtures.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const bindings = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8");
const arena = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"), "utf8");
const header = fs.readFileSync(path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h"), "utf8");
function body(source, marker) {
  const start = source.indexOf(marker); assert.ok(start >= 0, marker);
  const open = source.indexOf("{", start); let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  assert.fail(marker + " body");
}
assert.match(header, /#if JSBRADGE_NATIVE_CALL_SPEED[\s\S]*?invocation_lease_count/);
assert.match(arena, /acquire_invocation_lease[\s\S]*?UINT32_MAX/);
assert.match(arena, /release_invocation_lease[\s\S]*?compare_exchange_weak/);
assert.match(arena, /try_recycle_record_on_owner_thread[\s\S]*?invocation_lease_count\.load/);
const lease = body(bindings, "class V8InvocationLease final");
assert.match(lease, /acquire_invocation_lease/);
assert.match(lease, /release_invocation_lease/);
const callback = body(bindings, "void v8_signature_native_method_call(");
assert.ok(callback.indexOf("snapshot_v8_signature_arguments") < callback.indexOf("V8InvocationLease invocation_lease"));
assert.match(callback, /resolve_record_pointer_after_callback_validation[\s\S]*?V8InvocationLease invocation_lease/);
assert.match(callback, /jsbradge_invoke_prepared_native_method[\s\S]*?refresh_v8_typed_node_tokens_after_native_call<true>/);
assert.match(callback, /refresh_v8_typed_node_tokens_after_native_call<true>[\s\S]*?\btrue,\s*(?:fused_scope\.context\(\))?\s*\)\)/);
console.log("V8 invocation lease static contract passed; no timing.");
