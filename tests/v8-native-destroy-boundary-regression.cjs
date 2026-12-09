"use strict";
// Source contract + negative mutations, no Runtime or timing.
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, "..");
const bindingSource = fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),"utf8").replace(/\r/g, "");
const arenaSource = fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),"utf8").replace(/\r/g, "");
function body(source, marker) {
  let start = source.indexOf(marker), open;
  while (start >= 0) {
    open = source.indexOf("{",start + marker.length);
    const semi = source.indexOf(";",start + marker.length);
    if (open >= 0 && (semi < 0 || open < semi)) break;
    start = source.indexOf(marker,start + marker.length);
  }
  assert.ok(start >= 0,marker);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(start,i + 1);
  }
  assert.fail(marker + " missing body");
}
function validate(binding, arena) {
  const free = body(binding,"void v8_free_direct_typed_godot_object(");
  const boundedDrain = "arena->drain_native_destroy_queue_if_threshold_reached()";
  assert.equal(free.split(boundedDrain).length - 1, 1);
  assert.match(free, /if \(disposal_result != V8ImmediateDisposalResult::COMMITTED\) \{[^]*?return;\s*\}\s*#if GODOTTSX_NATIVE_CALL_SPEED[^]*?#else\s*tombstone_v8_typed_object_token\(isolate, receiver\);\s*#endif\s*#if GODOTTSX_NATIVE_CALL_SPEED[^]*?\(void\)arena->drain_native_destroy_queue_if_threshold_reached\(\);\s*#endif/u);
  const threshold = body(arena, "bool V8TypedObjectArena::drain_native_destroy_queue_if_threshold_reached()");
  assert.match(threshold, /if \(!is_owner_thread\(\) \|\| disposed\) return false;[^]*?pending_native_destroy_count\.load\([^]*?if \(pending < kRecordsPerPage\)[^]*?return true;\s*\}\s*return drain_native_destroy_queue_at_safepoint\(\);/u);
  assert.doesNotMatch(free,/drain_gc_queue|drain_ref_transition|PerformMicrotask|enqueue_gc/u);
  const drain = body(arena,"bool V8TypedObjectArena::drain_native_destroy_queue_at_safepoint()");
  assert.match(drain,/if \(!is_owner_thread\(\) \|\| disposed\) return false;\s*#if GODOTTSX_NATIVE_CALL_SPEED\s*(?:\/\/[^\n]*\n\s*)*if \(pending_native_destroy_head.load\(std::memory_order_acquire\) == nullptr\) return true;\s*#endif\s*V8TypedObjectRecord \*record =\s*pending_native_destroy_head.exchange\(nullptr, std::memory_order_acquire\)/u);
  assert.match(drain,/owns_record_address\(record\)[\s\S]*?record->opaque.runtime_id == arena_runtime_id[\s\S]*?record->opaque.generation ==[\s\S]*?host_binding_generation.load\(std::memory_order_acquire\)[\s\S]*?native_destroyed.load\(std::memory_order_acquire\)[\s\S]*?invalidate_external_object_on_owner_thread\(record\)/u);
  assert.match(body(arena,"void V8TypedObjectArena::try_recycle_record_on_owner_thread("),/invocation_lease_count.load[\s\S]*?node_state_journal_queued[\s\S]*?node_state_journal_pinned[\s\S]*?receiver_turn_pin_queued[\s\S]*?queued_for_gc_release.load[\s\S]*?queued_for_native_destroy.load[\s\S]*?queued_for_ref_transition.load/u);
  const producer = body(arena,"void V8TypedObjectArena::accept_engine_object_host_native_free(");
  const owner = body(producer, "if (is_owner_thread())");
  const synchronous = body(owner, "if (active_direct_native_release != nullptr &&");
  assert.match(synchronous, /active_direct_native_release->arena == this &&\s*active_direct_native_release->callback_scope != nullptr &&\s*!record->js_object\.IsEmpty\(\) &&\s*record->invocation_lease_count\.load\(std::memory_order_acquire\) == 0 &&\s*!record->has_signal_connections &&\s*!record->opaque\.owns_handle &&\s*!record->direct_ref_retained\) \{\s*clear_published_receiver_token\(\s*record, active_direct_native_release->callback_scope\);\s*record->js_object\.Reset\(\);\s*\}/u);
  assert.doesNotMatch(producer.replace(synchronous, ""), /js_object|clear_published_receiver_token/u);
  assert.doesNotMatch(producer, /drain_native_destroy|drain_gc_queue|v8::HandleScope/u);
  assert.match(producer,/erase_engine_identity_record[^]*?if \(!first_native_free\) return;[^]*?queued_for_native_destroy\.compare_exchange_strong[^]*?enqueue_native_destroy\(record\)/u);
  const weak = body(binding,"void v8_typed_object_weak_callback(");
  assert.doesNotMatch(weak,/drain_native_destroy|drain_gc_queue|free_object|destroy\(/u);
}
validate(bindingSource,arenaSource);
const call = "(void)arena->drain_native_destroy_queue_if_threshold_reached();";
const tombstone = "tombstone_v8_typed_object_token(isolate, receiver);";
const originalDrain = body(arenaSource,"bool V8TypedObjectArena::drain_native_destroy_queue_at_safepoint()");
const producer = body(arenaSource, "void V8TypedObjectArena::accept_engine_object_host_native_free(");
const recycle = body(arenaSource, "void V8TypedObjectArena::try_recycle_record_on_owner_thread(");
const mutations = [
  [bindingSource.replace(call,"/* removed */"),arenaSource],
  [bindingSource.replace(tombstone,tombstone + "\n" + call).replace("#if GODOTTSX_NATIVE_CALL_SPEED\n  // Consume", "#if REMOVED\n  // Consume"),arenaSource],
  [bindingSource.replace("if (disposal_result != V8ImmediateDisposalResult::COMMITTED)",call + "\n  if (disposal_result != V8ImmediateDisposalResult::COMMITTED)"),arenaSource],
  [bindingSource.replace(call,"(void)arena->drain_gc_queue_at_safepoint();"),arenaSource],
  [bindingSource,arenaSource.replace("if (pending_native_destroy_head.load(std::memory_order_acquire) == nullptr) return true;","/* removed empty guard */")],
  [bindingSource,arenaSource.replace(originalDrain,originalDrain.replace("if (!is_owner_thread() || disposed) return false;", "if (disposed) return false;"))],
  [bindingSource,arenaSource.replace(recycle, recycle.replace("record->invocation_lease_count.load(std::memory_order_acquire) != 0 ||\n      record->node_state_journal_queued", "record->node_state_journal_queued"))],
  [bindingSource,arenaSource.replace(recycle, recycle.replace("record->receiver_turn_pin_queued ||\n#endif\n      record->queued_for_gc_release", "false ||\n#endif\n      record->queued_for_gc_release"))],
  ...["is_owner_thread()", "active_direct_native_release->arena == this", "active_direct_native_release->callback_scope != nullptr",
    "record->invocation_lease_count.load(std::memory_order_acquire) == 0", "!record->has_signal_connections",
    "!record->opaque.owns_handle", "!record->direct_ref_retained"].map(guard =>
    [bindingSource, arenaSource.replace(producer, producer.replace(guard, "true"))]),
];
for (const [index,[binding,arena]] of mutations.entries()) {
  assert.ok(binding !== bindingSource || arena !== arenaSource,"mutation must actually edit source");
  assert.throws(() => validate(binding,arena), `mutation ${index + 1} must be rejected`);
}
console.log(`V8 native-destroy return-boundary source contract passed, ${mutations.length} negative mutations rejected; no timing.`);
require("./v8-raw-destroy-once-regression.cjs").run();
