"use strict";
// Static lease contract only. Runtime/GC behavior is covered by existing Windows fixtures.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const bindings = require("./helpers/v8-journal-strategy-source.cjs").restore(fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"), "utf8"));
const arena = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"), "utf8");
const header = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"), "utf8");
function body(source, marker) {
  const start = source.indexOf(marker); assert.ok(start >= 0, marker);
  const open = source.indexOf("{", start); let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  assert.fail(marker + " body");
}
assert.match(header, /#if GODOTTSX_NATIVE_CALL_SPEED[\s\S]*?invocation_lease_count/);
assert.match(arena, /acquire_invocation_lease[\s\S]*?UINT32_MAX/);
assert.match(arena, /release_invocation_lease[\s\S]*?compare_exchange_weak/);
assert.match(arena, /try_recycle_record_on_owner_thread[\s\S]*?invocation_lease_count\.load/);
const lease = body(bindings, "class V8InvocationLease final");
assert.match(lease, /acquire_invocation_lease/);
assert.match(lease, /release_invocation_lease/);
const callback = body(bindings, "void v8_signature_native_method_call_impl(");
// The common callback now reuses a checked turn pin or owns an optional lease;
// the old mandatory local-variable spelling no longer describes its safety gate.
function validateCallback(text) {
  assert.ok(text.indexOf("snapshot_v8_signature_arguments") >= 0);
  assert.ok(text.indexOf("snapshot_v8_signature_arguments") < text.indexOf("std::optional<V8InvocationLease> invocation_lease"));
  assert.match(text, /!method_entry.arena->resolve_record_pointer_after_callback_validation\([\s\S]*?receiver, &address_proof, 0, &receiver_turn_pinned\)\) \{[\s\S]*?return;[\s\S]*?std::optional<V8InvocationLease> invocation_lease/);
  assert.doesNotMatch(text, /!receiver_turn_pinned &&\s*!method_entry.arena->resolve_record_pointer_after_callback_validation/,
    "18.41 must perform canonical receiver admission even when retaining an old pin");
  for (const marker of ["if (!receiver_turn_pinned)", "if (!receiver_turn_pinned && !invocation_lease.has_value())"]) {
    assert.match(body(text, marker), /invocation_lease.emplace\([\s\S]*?if \(!invocation_lease->held\(\)\)[\s\S]*?return;/);
  }
  assert.match(text, /godottsx_invoke_prepared_native_method[\s\S]*?refresh_v8_typed_node_tokens_after_native_call<true>/);
  assert.match(text, /refresh_v8_typed_node_tokens_after_native_call<true>[\s\S]*?\btrue,\s*fused_scope.context\(\),\s*receiver_turn_pinned,\s*&address_proof\)\)/);
}
validateCallback(callback);
for (const [before,after] of [
  ["receiver, &address_proof, 0, &receiver_turn_pinned)","receiver, &address_proof, 0, nullptr)"],
  ["resolve_record_pointer_after_callback_validation(","removed_receiver_validation("],
  ["std::optional<V8InvocationLease>","std::optional<RemovedLease>"],
  ["if (!invocation_lease->held())", "if (false)"],
  ["if (!receiver_turn_pinned && !invocation_lease.has_value())", "if (false)"],
  ["          receiver_turn_pinned, &address_proof))", "          true, &address_proof))"],
]) {
  const modified = callback.replace(before,after);
  assert.notEqual(modified,callback);
  assert.throws(() => validateCallback(modified), before + " removal must be rejected");
}
function validateCallbackLocalLeaseSelection(bindingSource, arenaSource) {
  const fixed = body(bindingSource, "void v8_signature_native_method_call_impl(");
  const first = body(fixed, "if (!receiver_turn_pinned)");
  assert.match(first, /invocation_lease\.emplace\(\s*receiver_token\.arena,\s*receiver\.record,\s*receiver_token\.runtime_epoch,\s*receiver_token\.generation,\s*true\);/u,
    "only the initial fully admitted fixed receiver selects the known-context helper");
  const admission = fixed.indexOf("!method_entry.arena->resolve_record_pointer_after_callback_validation(");
  const leaseBegin = fixed.indexOf("std::optional<V8InvocationLease> invocation_lease");
  assert.ok(admission >= 0 && admission < leaseBegin);
  const rare = body(fixed, "if (!receiver_turn_pinned && !invocation_lease.has_value())");
  assert.match(rare, /invocation_lease\.emplace\(\s*receiver_token\.arena,\s*receiver\.record,\s*receiver_token\.runtime_epoch,\s*receiver_token\.generation\);/u,
    "the post-prepare rare lease keeps the original untrusted entry");
  const prepare = fixed.indexOf("prepare_v8_signature_arguments<ArgumentKinds...>");
  assert.ok(prepare > leaseBegin && prepare < fixed.indexOf("if (!receiver_turn_pinned && !invocation_lease.has_value())"));
  const known = body(arenaSource,
    "bool V8TypedObjectArena::acquire_invocation_lease_after_callback_validation(");
  assert.match(known, /if \(!is_owner_thread\(\) \|\| disposed \|\| record == nullptr\) return false;/u);
  const increment = known.indexOf("invocation_lease_count.compare_exchange_weak(");
  assert.ok(increment >= 0);
  assert.match(known.slice(0, increment), /if \(count == UINT32_MAX\) return false;/u);
  const postIncrement = known.slice(increment);
  assert.match(postIncrement, /record->opaque\.arena != this[\s\S]*?record->opaque\.runtime_id != captured_epoch[\s\S]*?record->opaque\.generation != captured_generation[\s\S]*?!record->active[\s\S]*?record->finalization_complete[\s\S]*?record->native_destroyed\.load\(std::memory_order_acquire\)/u);
  assert.match(postIncrement, /release_invocation_lease\(record\);\s*return false;/u);
}
validateCallbackLocalLeaseSelection(bindings, arena);
const fixedFirstLease = body(callback, "if (!receiver_turn_pinned)");
const fixedRareLease = body(callback, "if (!receiver_turn_pinned && !invocation_lease.has_value())");
const knownLease = body(arena,
  "bool V8TypedObjectArena::acquire_invocation_lease_after_callback_validation(");
const localLeaseMutations = [
  ["lost known-context selection", bindings.replace(fixedFirstLease, fixedFirstLease.replace(/,\s*true\);/u, ");")), arena],
  ["unaudited post-prepare selection", bindings.replace(fixedRareLease, fixedRareLease.replace("receiver_token.generation);", "receiver_token.generation, true);")), arena],
  ["lease before receiver admission", bindings.replace(callback, callback.replace("std::optional<V8InvocationLease> invocation_lease;", "// removed here").replace("  if (receiver_token.arena != method_entry.arena ||", "  std::optional<V8InvocationLease> invocation_lease;\n  if (receiver_token.arena != method_entry.arena ||")), arena],
  ["missing owner gate", bindings, arena.replace(knownLease, knownLease.replace("!is_owner_thread() || disposed || record == nullptr", "disposed || record == nullptr"))],
  ["lost lease overflow gate", bindings, arena.replace(knownLease, knownLease.replace("if (count == UINT32_MAX) return false;", "// removed count bound"))],
  ["lost post-increment generation gate", bindings, arena.replace(knownLease, knownLease.replace("record->opaque.generation != captured_generation ||", ""))],
  ["lost post-increment native invalidation", bindings, arena.replace(knownLease, knownLease.replace("record->native_destroyed.load(std::memory_order_acquire)", "false"))],
  ["leaked failed lease", bindings, arena.replace(knownLease, knownLease.replace("release_invocation_lease(record);", "// removed failure unwind"))],
];
for (const [name, changedBindings, changedArena] of localLeaseMutations) {
  assert.ok(changedBindings !== bindings || changedArena !== arena, name + " mutation must alter source");
  assert.throws(() => validateCallbackLocalLeaseSelection(changedBindings, changedArena), name + " must be rejected");
}
// The fixed CALLABLE hint changes an owned value representation, not the
// envelope observation order, native-wrapper authority or output policy.
const failedModeGetGuard = /if \(!object->Get\(context, make_v8_ascii_string\(isolate, "mode"\)\)\.ToLocal\(&mode\)\) \{\s*return false;\s*\}/u;
function validateFixedCallableSnapshotContract(text) {
  const compatibility = body(text, "bool snapshot_v8_native_compatibility_argument(");
  assert.match(text, /bool snapshot_v8_native_compatibility_argument\([\s\S]*?V8NativeSuppliedArgument &argument,\s*bool callable_slot = false\)\s*\{/u,
    "undeclared or excess compatibility inputs keep the original default");
  assert.match(compatibility, /snapshot_v8_native_call_argument\([\s\S]*?argument\.reentered,\s*argument\.descriptor,\s*callable_slot\);/u);
  const single = body(text, "bool snapshot_v8_signature_argument(");
  assert.match(single, /snapshot_v8_native_compatibility_argument\(args, index, registry, argument,\s*Kind == GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE\);/u,
    "only the immutable generated CALLABLE kind selects the hint");
  const all = body(text, "bool snapshot_v8_signature_arguments(");
  assert.match(all, /for \(int index = int\(sizeof\.\.\.\(Kinds\)\); index < args\.Length\(\); \+\+index\)\s*\{\s*if \(!snapshot_v8_native_compatibility_argument\(args, index, registry, frame\.arguments\[index\]\)\) return false;/u,
    "extra argc cannot inherit a hint from a declared slot");
  assert.match(all, /frame\.reentered \|= frame\.arguments\[index\]\.reentered/u);
  const snapshot = body(text, "bool snapshot_v8_native_call_argument(");
  assert.match(snapshot, /conversion_may_have_reentered = value->IsObject\(\);/u);
  const envelope = snapshot.indexOf("read_v8_typed_argument_envelope(");
  const callable = snapshot.indexOf("if (callable_slot &&");
  assert.ok(envelope >= 0 && callable > envelope);
  assert.match(snapshot, /if \(callable_slot &&\s*out_descriptor\.native_variant_view\.input->get_type\(\) == Variant::CALLABLE\)\s*\{[\s\S]*?out_value\.set_source<Callable>\(\s*GodotTSXTypedValueKind::VARIANT,\s*Callable\(\*out_descriptor\.native_variant_view\.input\)\);/u,
    "declared and actual type checks precede the exact owned Callable copy");
  assert.match(snapshot, /else \{\s*out_value\.set_source<Variant>\(\s*GodotTSXTypedValueKind::VARIANT,\s*\*out_descriptor\.native_variant_view\.input\);/u);
  const native = body(snapshot, "if (native_variant_supplied)");
  assert.doesNotMatch(native, /out_descriptor\.(?:flags|native_variant_record|native_variant_view)\s*=/u,
    "the hint does not replace native descriptor lifetime authority");
  const envelopeBody = body(text, "bool read_v8_typed_argument_envelope(");
  const failedModeGet = envelopeBody.match(failedModeGetGuard);
  assert.ok(failedModeGet,
    "failed mode Get must return false, not become a normal non-inout descriptor");
  const failureEnd = failedModeGet.index + failedModeGet[0].length;
  for (const marker of ["mode->IsString()", '"value"', "require_v8_native_variant("]) {
    assert.ok(envelopeBody.indexOf(marker) >= failureEnd,
      "mode failure must propagate before " + marker);
  }
  assert.ok(envelopeBody.indexOf('"mode"') < envelopeBody.indexOf('"value"') &&
    envelopeBody.indexOf('"value"') < envelopeBody.indexOf("require_v8_native_variant("));
  assert.match(envelopeBody, /native_variant_record = record;/u);
  assert.match(envelopeBody, /GODOTTSX_TYPED_ARG_INPUT \| GODOTTSX_TYPED_ARG_NATIVE_VARIANT/u);
  assert.match(envelopeBody, /GODOTTSX_TYPED_ARG_INOUT \| GODOTTSX_TYPED_ARG_NATIVE_VARIANT/u);
  const fixed = body(text, "void v8_signature_native_method_call_impl(");
  assert.match(fixed, /\(flags & GODOTTSX_TYPED_ARG_OUTPUT\) != 0 \|\|\s*\(native_variant && !callable_slot\)/u);
}
validateFixedCallableSnapshotContract(bindings);
const compatibilityBody = body(bindings, "bool snapshot_v8_native_compatibility_argument(");
const signatureBody = body(bindings, "bool snapshot_v8_signature_argument(");
const signatureAllBody = body(bindings, "bool snapshot_v8_signature_arguments(");
const scalarSnapshotBody = body(bindings, "bool snapshot_v8_native_call_argument(");
const argumentEnvelopeBody = body(bindings, "bool read_v8_typed_argument_envelope(");
const compatibilityStart = bindings.indexOf("bool snapshot_v8_native_compatibility_argument(");
const callableMutations = [
  ["hint defaults true", bindings.slice(0, compatibilityStart) + bindings.slice(compatibilityStart).replace("bool callable_slot = false) {", "bool callable_slot = true) {")],
  ["hint not forwarded", bindings.replace(compatibilityBody, compatibilityBody.replace(/argument\.descriptor,\s*callable_slot\);/u, "argument.descriptor);"))],
  ["fixed hint discarded", bindings.replace(signatureBody, signatureBody.replace("Kind == GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE", "false"))],
  ["every kind hinted", bindings.replace(signatureBody, signatureBody.replace("Kind == GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE", "true"))],
  ["extra argc hinted", bindings.replace(signatureAllBody, signatureAllBody.replace("registry, frame.arguments[index]))", "registry, frame.arguments[index], true))"))],
  ["lost reentry ledger", bindings.replace(signatureAllBody, signatureAllBody.replace("frame.reentered |= frame.arguments[index].reentered", "frame.reentered = false"))],
  ["lost actual type check", bindings.replace(scalarSnapshotBody, scalarSnapshotBody.replace("out_descriptor.native_variant_view.input->get_type() == Variant::CALLABLE", "true"))],
  ["lost Callable representation", bindings.replace(scalarSnapshotBody, scalarSnapshotBody.replace("out_value.set_source<Callable>(", "out_value.set_source<Variant>("))],
  ["native flags suppressed", bindings.replace(scalarSnapshotBody, scalarSnapshotBody.replace("if (native_variant_supplied) {", "if (native_variant_supplied) {\n    out_descriptor.flags = GODOTTSX_TYPED_ARG_INPUT;"))],
  ["output admitted", bindings.replace(callback, callback.replace("(flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0", "false"))],
  ["mode failure return removed", bindings.replace(argumentEnvelopeBody,
    argumentEnvelopeBody.replace(failedModeGetGuard, guard => guard.replace("return false;", "// removed mode exception propagation")))],
  ["mode failure treated as ordinary condition", bindings.replace(argumentEnvelopeBody,
    argumentEnvelopeBody.replace(failedModeGetGuard, "").replace(
      'if (mode->IsString() && v8_value_to_godot(isolate, mode) == "inout")',
      'if (object->Get(context, make_v8_ascii_string(isolate, "mode")).ToLocal(&mode) && mode->IsString() && v8_value_to_godot(isolate, mode) == "inout")'))],
];
for (const [name, changed] of callableMutations) {
  assert.ok(changed !== bindings, name + " mutation must alter source");
  assert.throws(() => validateFixedCallableSnapshotContract(changed), name + " must be rejected");
}
console.log("V8 invocation lease static contract passed; original 6/6, local-lease 8/8 and fixed-Callable 12/12 mutations rejected (including 2 shared-mode exception controls); no timing.");
