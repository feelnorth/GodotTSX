"use strict";

// The arena must normalize a record before returning it to free_list.  This
// keeps allocation a parameter-initialization path instead of repeating the
// full lifetime-reset block on every object reuse.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const arena = fs.readFileSync(
  path.join(root, "native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"),
  "utf8",
);

function functionBody(signature) {
  const start = arena.indexOf(signature);
  assert.notEqual(start, -1, `${signature} missing`);
  const open = arena.indexOf("{", start);
  assert.notEqual(open, -1, `${signature} body missing`);
  let depth = 0;
  for (let index = open; index < arena.length; index += 1) {
    if (arena[index] === "{") depth += 1;
    if (arena[index] === "}") {
      depth -= 1;
      if (depth === 0) return arena.slice(open + 1, index);
    }
  }
  assert.fail(`${signature} body is not closed`);
}

const reset = functionBody("V8TypedObjectArena::reset_record_for_free_list");
for (const field of [
  "opaque.arena",
  "opaque.registry",
  "opaque.runtime_id",
  "opaque.class_id",
  "opaque.object_handle",
  "opaque.native_ptr",
  "opaque.engine_object_ptr",
  "opaque.owner_record",
  "opaque.owns_handle",
  "opaque.owns_native_object",
  "pending_gc_next",
  "pending_native_destroy_next",
  "queued_for_gc_release",
  "queued_for_native_destroy",
  "native_destroyed",
  "engine_object_host_binding_active",
  "pending_ref_transition_next",
  "queued_for_ref_transition",
  "ref_transition_published",
  "js_owned_node_previous",
  "js_owned_node_next",
  "host_binding_runtime_id",
  "host_binding_generation",
  "direct_native_release_confirmed",
  "host_object_key",
  "js_created",
  "node_compatible",
  "has_signal_connections",
  "direct_ref_retained",
  "lazy_handle_bound",
  "active",
  "awaiting_gc_release",
  "disposal_in_progress",
  "finalization_complete",
  "recycle_requested",
]) {
  assert.match(reset, new RegExp(`record->${field.replaceAll(".", "\\.")}`),
    `free-list reset must normalize ${field}`);
}

const recycle = functionBody("V8TypedObjectArena::recycle_record_on_owner_thread");
assert.match(recycle, /reset_record_for_free_list\(record,/,
  "recycle must normalize before publishing to free_list");
assert.ok(recycle.indexOf("advance_generation") <
  recycle.indexOf("reset_record_for_free_list(record,"),
  "generation must advance before the normalized record is reused");
assert.ok(recycle.indexOf("reset_record_for_free_list(record,") <
  recycle.indexOf("free_list.push_back(record)"),
  "only normalized records may enter free_list");

const teardown = functionBody("V8TypedObjectArena::teardown");
assert.match(teardown, /reset_record_for_free_list\(&record,/,
  "teardown must use the same free-list invariant");

const allocate = functionBody("V8TypedObjectArena::allocate_in_valid_context");
for (const duplicate of [
  "pending_gc_next.store",
  "pending_native_destroy_next.store",
  "engine_object_host_binding_active.store",
  "pending_ref_transition_next.store",
  "queued_for_ref_transition.store",
  "js_owned_node_previous",
  "js_owned_node_next",
  "node_state_journal_previous",
  "receiver_turn_pin_previous",
]) {
  assert.doesNotMatch(allocate, new RegExp(`record->${duplicate.replaceAll(".", "\\.")}`),
    `allocation must not repeat reusable reset field ${duplicate}`);
}

console.log("V8 record reuse reset regression passed.");
