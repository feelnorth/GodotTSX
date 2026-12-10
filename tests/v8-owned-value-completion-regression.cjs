"use strict";

const assert = require("node:assert/strict");
const { read, ordered } = require("./helpers/current-v8-files.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");

function completion(source, speed) {
  const selected = profile(source, speed).source;
  return definition(selected, "template <bool ValidatedReceiver = false, bool OwnedValueCompletion = false>\nbool refresh_v8_typed_node_tokens_after_native_call(");
}
const shared = [
  "argument_count < 0 || argument_count > GODOTTSX_TYPED_MAX_ARGS", "if constexpr (OwnedValueCompletion)",
  "argument_tokens[index].arena == receiver_token.arena", "argument_tokens[index].candidate == receiver_token.candidate",
  "require_receiver_completion = true;", "!receiver_token.arena->registered_method_callback_epoch_valid("
];
const compactOnly = [
  "if (!require_receiver_completion && !refresh_once(receiver_token, true, 0))",
  "!receiver_token.arena->registered_method_callback_epoch_valid(", "receiver_token.arena->resolve_record_pointer(",
  "receiver_token.generation, live_receiver", "if (!refresh_once(argument_tokens[index], false, uint32_t(index + 1))) return false;"
];
function verify(source = read("v8_typed_bindings.cpp")) {
  const policy = definition(source,"constexpr bool v8_owned_native_value_completion(");
  ordered(policy, ["ownership == GodotTSXNativeReturnOwnership::VALUE &&", ...["VOID","BOOL","INT","FLOAT"].map(k => "kind == GODOTTSX_ENGINE_TYPED_VALUE_"+k)]);
  assert.equal((policy.match(/kind ==/g) || []).length, 4);
  ordered(completion(source,false), [...shared, ...compactOnly]);
  ordered(completion(source,true), [...shared, "if (!require_receiver_completion && argument_count == 0) return true;",
    "return complete_v8_object_token_after_native_call(", "argument_tokens[0], false, 1, state);"]);
  const callback = definition(source,"_NO_INLINE_ void v8_signature_native_method_call_impl(");
  ordered(callback, ["if (!receiver_turn_pinned)", "if (!invocation_lease->held())", "receiver.record->finalization_complete ||",
    "godottsx_invoke_prepared_native_method(", "v8_owned_native_value_completion(ReturnKind, ReturnOwnership)",
    "refresh_v8_typed_node_tokens_after_native_call<true, true>", "if (!receiver_still_live)", "materialize_v8_engine_object("]);
}
function negativeControls() {
  const source = read("v8_typed_bindings.cpp");
  const guards = ["ownership == GodotTSXNativeReturnOwnership::VALUE &&","kind == GODOTTSX_ENGINE_TYPED_VALUE_VOID",
    ...shared.slice(1, 4), ...compactOnly, "if (!receiver_turn_pinned)", "receiver.record->finalization_complete ||", "if (!receiver_still_live)"];
  for (const guard of guards) {
    const changed = source.replaceAll(guard, "/* removed completion guard */");
    assert.notEqual(changed, source, guard);
    assert.throws(() => verify(changed), assert.AssertionError, guard);
  }
  return guards.length;
}
module.exports = { verify, negativeControls, completion };
if (require.main === module) {
  verify();
  console.log("Owned return completion on speed and compact;", negativeControls(), "negative controls.");
  if (process.argv.includes("--compile")) require("./helpers/v8-independent-call-retention-fixture.cjs").run();
  if (process.argv.includes("--compact-host-errors") || process.argv.includes("--compile")) {
    require("./helpers/v8-owned-value-completion-fixture.cjs")();
  }
}
