"use strict";

const assert = require("node:assert/strict");
const { read, ordered } = require("./helpers/current-v8-files.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const input = {
  arena: read("v8_typed_object_arena.cpp"),
  header: read("v8_typed_object_arena.h"),
  bindings: read("v8_typed_bindings.cpp"),
};

function verify({ arena, header, bindings } = input) {
  const pair = definition(arena, "bool V8TypedObjectArena::resolve_record_pointer_pair_impl(");
  ordered(pair, ["callback_context == V8TypedPairContext::CALLBACK_VALIDATED",
    "? generation_exhausted || first_captured_epoch != arena_runtime_id ||",
    "first_captured_generation == 0 ||", "first_captured_generation > kV8TypedReceiverTokenMaxValue",
    ": !record_context_valid(first_captured_epoch, first_captured_generation)",
    "first_candidate == nullptr || second_candidate == nullptr", "second_captured_epoch != first_captured_epoch",
    "second_captured_generation == 0", "second_captured_generation > kV8TypedReceiverTokenMaxValue",
    "resolve_record_pointer_fields_to(", "resolve_record_pointer_fields("]);
  const fields = definition(arena, "bool V8TypedObjectArena::resolve_record_pointer_fields_to(");
  for (const guard of ["record->opaque.generation != captured_generation", "record->native_destroyed.load(std::memory_order_acquire)"]) {
    assert.ok(fields.includes(guard), guard);
  }
  assert.match(definition(arena, "bool V8TypedObjectArena::callback_context_valid("),
    /owner && !disposed && registry != nullptr && !runtime_epoch_exhausted/);
  assert.match(definition(arena, "void *V8TypedObjectArena::resolve_callback_slot_fields("),
    /captured_epoch != candidate->active_epoch \|\|\s*candidate->active_epoch != arena_runtime_id/);
  assert.match(header, /V8TypedPairContext callback_context = V8TypedPairContext::FULL/);
  const common = definition(bindings, "bool resolve_v8_single_required_object_inputs(");
  ordered(common, ["argument_token.arena != receiver_token.arena) return false;",
    "constexpr auto callback_context = V8TypedPairContext::CALLBACK_VALIDATED;",
    "admit_record_pointer_pair(", "&address_proof, nullptr, callback_context)) return false;",
    "resolve_record_pointer_pair(", "&address_proof, nullptr, callback_context)) return false;",
    "publish(out_receiver, argument);"]);
  const direct = definition(bindings, "void v8_required_object_native_method_call(");
  assert.equal(direct.split("V8TypedPairContext::CALLBACK_VALIDATED").length - 1, 2);
  assert.equal(bindings.split("V8TypedPairContext::CALLBACK_VALIDATED").length - 1, 3);
}

verify();
const controls = [
  ["arena","callback_context == V8TypedPairContext::CALLBACK_VALIDATED"],
  ["arena","generation_exhausted || first_captured_epoch != arena_runtime_id"],
  ["arena","first_captured_generation == 0"], ["arena","first_captured_generation > kV8TypedReceiverTokenMaxValue"],
  ["arena","!record_context_valid(first_captured_epoch, first_captured_generation)"],
  ["arena","second_captured_epoch != first_captured_epoch"], ["arena","record->opaque.generation != captured_generation"],
  ["arena","record->native_destroyed.load(std::memory_order_acquire)"], ["arena","candidate->active_epoch != arena_runtime_id"],
  ["header","V8TypedPairContext callback_context = V8TypedPairContext::FULL"],
  ["bindings","argument_token.arena != receiver_token.arena"], ["bindings","nullptr, callback_context)) return false;"],
];
for (const [name, guard] of controls) {
  const changed = input[name].replaceAll(guard, "false");
  assert.notEqual(changed, input[name], guard);
  assert.throws(() => verify({ ...input, [name]: changed }), assert.AssertionError, guard);
}
console.log("Current pair admission, epoch, generation and liveness guards verified with 12 negative controls.");
module.exports = { verify };
