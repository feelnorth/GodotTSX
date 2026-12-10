"use strict";
const assert = require("node:assert/strict");
const { currentParts, controls, mutate, run } = require("./helpers/v8-independent-call-retention-fixture.cjs");

function verify(parts = currentParts()) {
  assert.match(parts.callback, /reused_receiver = admitted_turn_pin \|\|[\s\S]*?receiver_turn_record_seen_before\(receiver.record\)/);
  assert.match(parts.callback, /receiver_turn_pinned = reused_receiver &&[\s\S]*?pin_receiver_for_js_turn/);
  assert.match(parts.callback, /if \(!receiver_turn_pinned\) \{\s*invocation_lease.emplace\(/);
  assert.match(parts.callback, /if \(!invocation_lease->held\(\)\)/);
  assert.match(parts.callback, /if \(!receiver.record->active \|\| receiver.record->finalization_complete \|\|\s*receiver.record->native_destroyed.load/);
  assert.match(parts.acquire, /if \(count == UINT32_MAX\) return false;/);
  assert.match(parts.completion, /argument_tokens\[index\].arena == receiver_token.arena &&\s*argument_tokens\[index\].candidate == receiver_token.candidate/);
  assert.match(parts.completion, /!receiver_token.arena->registered_method_callback_epoch_valid/);
  assert.match(parts.completion, /return complete_v8_object_token_after_native_call\(\s*argument_tokens\[0\], false, 1, state\)/);
  assert.match(parts.lifetime, /~V8InvocationLease\(\) \{\s*if \(held_\) arena_->release_invocation_lease\(record_\)/);
}
function negativeControls() {
  const parts = currentParts();
  for (const control of controls) assert.throws(() => verify(mutate(parts, control)), assert.AssertionError, control[0]);
  return controls.length;
}
module.exports = { verify, negativeControls };
if (require.main === module) {
  verify();
  console.log("Current receiver lease and pin contracts verified with", negativeControls(), "negative controls");
  if (process.argv.includes("--compile")) run();
}
