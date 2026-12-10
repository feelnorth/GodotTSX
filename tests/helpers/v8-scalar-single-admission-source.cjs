"use strict";
const assert = require("node:assert/strict");
const { definition } = require("./current-cpp-definition.cjs");

function take(s, name) {
  if (name === "dispatch_v8_generated_zero_arg_scalar_callback_common") {
    return definition(s, "bool dispatch_v8_generated_zero_arg_scalar_callback_common(");
  }
  if (name === "snapshot_v8_direct_scalar_call_admission") {
    return definition(s, "inline bool snapshot_v8_direct_scalar_call_admission(");
  }
  if (name === "v8_direct_typed_zero_arg_scalar_method_call") {
    return definition(s, "void v8_direct_typed_zero_arg_scalar_method_call(");
  }
  assert.fail(name);
}

const names = [
  "dispatch_v8_generated_zero_arg_scalar_callback_common",
  "snapshot_v8_direct_scalar_call_admission",
  "v8_direct_typed_zero_arg_scalar_method_call",
];

function verify(source) {
  const s = source.replace(/\r/g, "");
  const struct = s.match(/^struct V8DirectScalarCallAdmission \{[^]*?^\};/mu);
  assert.ok(struct);
  assert.match(
    struct[0],
    /ValidatedV8TypedReceiver receiver;\n  V8TypedCallbackAddressProof address_proof;/u,
  );

  const generated = take(s, names[0]);
  for (const part of [
    "static_assert(std::is_same_v<Result, bool> || std::is_same_v<Result, int64_t> ||",
    "V8TypedCallbackAddressProof address_proof;\n  if (receiver_token.arena != nullptr) {",
    "!arena->is_owner_thread() ||",
    "arena->binding_registry() == nullptr ||",
    "!arena->resolve_record_pointer_after_callback_validation(",
    "generated_receiver, &address_proof, 0, &receiver_turn_pinned)",
    "receiver_turn_pinned = receiver_turn_pinned && arena->js_turn_journal_active();",
    "pin_receiver_for_js_turn(\n        receiver_token, generated_receiver.record, &address_proof);",
    "invocation_lease.emplace(\n        arena,\n        generated_receiver.record,\n        receiver_token.runtime_epoch,\n        receiver_token.generation);",
    "if (!invocation_lease->held())",
    "refresh_v8_typed_node_tokens_after_native_call<true, true>(",
    "receiver_turn_pinned, &address_proof))",
  ]) {
    assert.ok(generated.includes(part), "generated scalar missing: " + part);
  }
  assert.doesNotMatch(generated, /resolve_pinned_receiver_after_callback_validation\(/u);
  assert.equal(
    (generated.match(/resolve_record_pointer_after_callback_validation\(/gu) || []).length,
    1,
  );

  const snapshot = take(s, names[1]);
  for (const part of [
    "snapshot_v8_typed_object_receiver(isolate, args.This(), out.receiver_token)",
    "snapshot_v8_trusted_direct_method_dispatch(\n          isolate, args.Data(), out.dispatch_snapshot)",
    "!out.receiver_token.arena->resolve_record_pointer_after_callback_validation(",
    "out.receiver, &out.address_proof, 0, &out.receiver_turn_pinned)",
    "if (out.dispatch_snapshot.class_id != out.receiver.class_id)",
    "out.error = V8DirectScalarCallAdmissionError::RECEIVER_DISPOSED;\n    return false;",
    "out.error = V8DirectScalarCallAdmissionError::SCALAR_METADATA_STALE;\n    return false;",
    "out.error = V8DirectScalarCallAdmissionError::NONE;\n  return true;",
  ]) {
    assert.ok(snapshot.includes(part), "scalar admission missing: " + part);
  }
  assert.equal((snapshot.match(/return false;/gu) || []).length, 6);
  assert.doesNotMatch(snapshot, /resolve_pinned_receiver_after_callback_validation\(/u);
  assert.equal(
    (snapshot.match(/resolve_record_pointer_after_callback_validation\(/gu) || []).length,
    1,
  );

  const callback = take(s, names[2]);
  for (const part of [
    "V8FunctionCallbackHandleScope handle_scope(args);",
    "if (args.Length() != 0)",
    "v8_direct_typed_method_call(args);",
    "snapshot_v8_direct_scalar_call_admission(args, admission)",
    "pin_receiver_for_js_turn(\n        receiver_token, receiver.record, &admission.address_proof);",
    "if (!invocation_lease->held())",
    "refresh_v8_typed_node_tokens_after_native_call<true, true>(",
    "receiver_turn_pinned, &admission.address_proof))",
  ]) {
    assert.ok(callback.includes(part), "scalar callback missing: " + part);
  }
}

module.exports = { take, verify, names };
