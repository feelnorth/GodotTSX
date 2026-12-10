"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const { definition } = require("./current-cpp-definition.cjs");
const compilerEnvironment = require("./msvc-fixture-environment.cjs");

const root = path.resolve(__dirname, "../..");
const native = path.join(root, "native/godottsx_runtime/backends/v8");
const read = name => fs.readFileSync(path.join(native, name), "utf8").replace(/\r/g, "");
function currentParts(bindings = read("v8_typed_bindings.cpp"), arena = read("v8_typed_object_arena.cpp")) {
  const lease = definition(bindings, "class V8InvocationLease final") + ";";
  return {
    callback: definition(bindings, "template <bool FrameMayBeSupplied, uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\n_NO_INLINE_ void v8_signature_native_method_call_impl("),
    completion: definition(bindings, "template <bool ValidatedReceiver = false, bool OwnedValueCompletion = false>\nbool refresh_v8_typed_node_tokens_after_native_call("),
    policy: definition(bindings, "constexpr bool v8_owned_native_value_completion("),
    acquire: definition(arena, "bool V8TypedObjectArena::acquire_invocation_lease_after_callback_validation("),
    lifetime: [lease, definition(arena, "bool V8TypedObjectArena::acquire_invocation_lease("),
      definition(arena,"bool V8TypedObjectArena::invocation_lease_valid("),
      definition(arena,"void V8TypedObjectArena::release_invocation_lease(")].join("\n")
  };
}
const controls = [
  ["lost-alias", "completion", "argument_tokens[index].candidate == receiver_token.candidate", "false"],
  ["lost-entry-veto", "callback", "if (!receiver.record->active || receiver.record->finalization_complete ||\n        receiver.record->native_destroyed.load(std::memory_order_acquire))", "if (false)"],
  ["lost-overflow", "acquire", "if (count == UINT32_MAX) return false;", ""],
  ["lost-borrowed-retention", "callback", "if (!receiver_turn_pinned) {", "if (!receiver_turn_pinned && ReturnOwnership != GodotTSXNativeReturnOwnership::BORROWED) {"],
  ["lost-session", "completion", "!receiver_token.arena->registered_method_callback_epoch_valid(\n             receiver_token.runtime_epoch)", "false"],
  ["lost-argument", "completion", "return complete_v8_object_token_after_native_call(\n        argument_tokens[0], false, 1, state);", "return true;"]
];
function mutate(parts, [name, key, from, to]) {
  assert.equal(parts[key].split(from).length, 2, name);
  return { ...parts, [key]: parts[key].replace(from, to) };
}
function run() {
  const env = compilerEnvironment();
  const checks = path.join(root, ".generated-checks");
  fs.mkdirSync(checks, { recursive: true });
  const work = fs.mkdtempSync(path.join(checks, "retention-"));
  const parts = currentParts();
  const fixture = path.join(root, "tests/fixtures/v8-independent-call-retention.cpp");
  for (const [name, source] of [["current", parts], ...controls.map(c => [c[0], mutate(parts, c)])]) {
    const code = [source.acquire, source.lifetime, source.policy, source.completion, source.callback].join("\n");
    fs.writeFileSync(path.join(work, "current-callback.inc"), code);
    const build = cp.spawnSync("cl.exe", ["/nologo", "/EHsc", "/std:c++20", "/Od", "/I" + work, fixture, "/Fe:callback.exe"], {
      cwd: work, env, encoding: "utf8", timeout: 120000, windowsHide: true
    });
    assert.equal(build.status, 0, String(build.error || build.stdout + build.stderr));
    const test = cp.spawnSync(path.join(work, "callback.exe"), [], { cwd: work, encoding: "utf8", timeout: 30000, windowsHide: true });
    const output = (test.stdout + test.stderr).trim();
    console.log(name, test.status, output);
    assert.equal(test.status, name === "current" ? 0 : 41, String(test.error || output));
    if (name !== "current") assert.match(output, /contract=/);
  }
}
module.exports = { currentParts, controls, mutate, run };
