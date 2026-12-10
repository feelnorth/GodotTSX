"use strict";

const assert = require("node:assert/strict");
const { read, ordered } = require("./helpers/current-v8-files.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const captures = require("./v8-method-post-call-capture-regression.cjs");

function strategy(source) {
  const begin = source.indexOf("struct V8MethodPostCallTargets {");
  const end = definition(source, "_FORCE_INLINE_ auto dispatch_v8_method_post_call_strategy(");
  assert.ok(begin >= 0 && source.indexOf(end) > begin);
  return source.slice(begin, source.indexOf(end) + end.length);
}

const journalGuards = [
  "targets.snapshots[index].has_object_token", "tokens = fused_tokens;",
  "arena, tokens, token_count, targets.skip_strong_non_ref_state_query", "return body(body_context, &fused_scope);",
  "targets.count == 0", "arena != nullptr && arena->js_turn_journal_active()", "return body(nullptr);", "if constexpr (std::is_void_v<Result>)"
];
const dispatchGuards = [
  "uint32_t argument_pin_attempt_mask = 0;", "if (!native_dispatched) {",
  "!refresh_v8_typed_node_tokens_after_native_call<false, true>(",
  "return V8DirectRequiredObjectDispatchResult::DISPATCHED;"
];
function verify(source) {
  captures.verify(source);
  assert.equal(source.split("return dispatch_v8_method_post_call_strategy(").length - 1, 5);
  assert.equal(source.split("ScopedV8FusedPostCallContext fused_scope(").length - 1, 1);
  const block = strategy(source);
  assert.doesNotMatch(block, /thread_local|malloc\(|static .*cache|JSB_CLASS_|method_id/);
  ordered(block, journalGuards);
  ordered(definition(source, "V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method("), dispatchGuards);
  assert.ok(source.includes("storage.initialize_default(spec.defaults[Index - 1].initialize_storage);"));
}
function run() {
  const source = read("v8_typed_bindings.cpp");
  verify(source);
  const controls = [...journalGuards, ...dispatchGuards, "storage.initialize_default(spec.defaults[Index - 1].initialize_storage);",
    "fused_scope != nullptr ? fused_scope->context() : nullptr"];
  for (const guard of controls) {
    const changed = source.replaceAll(guard, "/* removed journal guard */");
    assert.notEqual(changed, source, guard);
    assert.throws(() => verify(changed), assert.AssertionError, guard);
  }
  console.log("Journal completion and five native callers verified;", controls.length, "negative controls.");
  if (process.argv.includes("--compile")) {
    require("./helpers/v8-journal-strategy-fixture.cjs")();
  }
}
module.exports = { verify, run, strategy };
if (require.main === module) run();
