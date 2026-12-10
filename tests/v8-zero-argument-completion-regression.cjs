"use strict";
// 当前源码零实参完成与全调用族安全边界核验；不依赖反向补丁链或整文件哈希锁。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");

const root = path.resolve(__dirname, "..");
const load = () =>
  fs
    .readFileSync(
      path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
      "utf8",
    )
    .replace(/\r/g, "");

const loadArena = () =>
  fs
    .readFileSync(
      path.join(root, "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),
      "utf8",
    )
    .replace(/\r/g, "");

function verify(source = load(), arenaSource = loadArena()) {
  const text = source.replace(/\r/g, "");
  const compact = profile(text, false).source;
  assert.doesNotMatch(compact, /v8_signature_native_method_call_impl/u);

  const leaseValid = definition(
    arenaSource,
    "bool V8TypedObjectArena::invocation_lease_valid(",
  );
  assert.match(
    leaseValid,
    /captured_epoch == arena_runtime_id/u,
    "invocation_lease_valid must check captured_epoch == arena_runtime_id",
  );
  const teardown = definition(arenaSource, "bool V8TypedObjectArena::teardown()");
  assert.match(
    teardown,
    /record\.invocation_lease_count\.store\(0,\s*std::memory_order_release\);[\s\S]*?record\.finalization_complete = true;/u,
    "teardown must clear invocation_lease_count and set finalization_complete on active records",
  );

  const f = definition(
    text,
    "template <bool FrameMayBeSupplied, uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\n_NO_INLINE_ void v8_signature_native_method_call_impl(",
  );
  assert.match(
    f,
    /using SuppliedFrameStorage = std::conditional_t<FrameMayBeSupplied,/u,
  );
  assert.match(
    f,
    /if \(!receiver_turn_pinned\) \{\s*invocation_lease\.emplace\(/u,
  );
  assert.match(
    f,
    /if \(!receiver\.record->active \|\| receiver\.record->finalization_complete \|\|\s*receiver\.record->native_destroyed\.load\(std::memory_order_acquire\)\)/u,
  );
  assert.match(f, /revalidated_entry\.runtime_epoch != method_entry\.runtime_epoch/u);
  assert.match(f, /dispatch_snapshot\.class_id != receiver\.class_id/u);
  assert.match(
    f,
    /receiver\.registry,\s*receiver\.engine_object_ptr, native_arguments\.data\(\)/u,
  );
  const completion = f.slice(f.indexOf("const bool receiver_still_live"));
  assert.match(completion, /else if constexpr \(!FrameMayBeSupplied\)/u);
  assert.match(
    completion,
    /if \(receiver_turn_pinned\) \{\s*return receiver_token\.arena->receiver_turn_pin_valid\(\s*receiver_token, receiver_token\.candidate\);\s*\}\s*return invocation_lease->valid\(\s*receiver_token\.runtime_epoch, receiver_token\.generation\);/u,
  );
  assert.match(completion, /if \(!receiver_still_live\)/u);

  const wrapper = definition(
    text,
    "template <uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\nvoid v8_signature_native_method_call(",
  );
  assert.match(
    wrapper,
    /if constexpr \(sizeof\.\.\.\(ArgumentKinds\) == 0\) \{\s*if \(args\.Length\(\) == 0\) \{\s*v8_signature_native_method_call_impl<false/u,
  );
  assert.match(wrapper, /v8_signature_native_method_call_impl<true/u);
  return true;
}

function negativeControls() {
  const original = load();
  const impl = definition(
    original,
    "template <bool FrameMayBeSupplied, uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\n_NO_INLINE_ void v8_signature_native_method_call_impl(",
  );
  const wrapper = definition(
    original,
    "template <uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\nvoid v8_signature_native_method_call(",
  );
  const cases = [
    [impl, "if (!receiver_turn_pinned) {\n      invocation_lease.emplace(", "if (false) {\n      invocation_lease.emplace("],
    [
      impl,
      "receiver.record->finalization_complete ||\n        receiver.record->native_destroyed.load(std::memory_order_acquire)",
      "false",
    ],
    [impl, "if (!receiver_still_live)", "if (false)"],
    [impl, "else if constexpr (!FrameMayBeSupplied)", "else if constexpr (true)"],
    [
      impl,
      "invocation_lease->valid(\n            receiver_token.runtime_epoch, receiver_token.generation)",
      "true",
    ],
    [
      impl,
      "receiver_token.arena->receiver_turn_pin_valid(\n              receiver_token, receiver_token.candidate)",
      "true",
    ],
    [
      impl,
      "receiver.registry,\n            receiver.engine_object_ptr, native_arguments.data()",
      "receiver.registry,\n            nullptr, native_arguments.data()",
    ],
    [impl, "revalidated_entry.runtime_epoch != method_entry.runtime_epoch", "false"],
    [impl, "dispatch_snapshot.class_id != receiver.class_id", "false"],
    [wrapper, "if constexpr (sizeof...(ArgumentKinds) == 0)", "if constexpr (true)"],
    [
      wrapper,
      "if (args.Length() == 0) {\n      v8_signature_native_method_call_impl<false",
      "if (true) {\n      v8_signature_native_method_call_impl<false",
    ],
  ];
  for (const [scope, a, z] of cases) {
    const nextScope = scope.replace(a, z);
    assert.notEqual(nextScope, scope, a);
    const modified = original.replace(scope, nextScope);
    assert.throws(() => verify(modified), { name: "AssertionError" }, a);
  }
  return cases.length;
}

module.exports = { verify, negativeControls };
if (require.main === module) {
  verify();
  console.log(
    JSON.stringify({
      passed: true,
      negativeControls: negativeControls(),
      compactUnchanged: true,
      runtimeLaunched: false,
      timingCollected: false,
    }),
  );
  if (process.argv.includes("--compile")) {
    const run = require("./helpers/v8-zero-argument-completion-fixture.cjs");
    run();
    for (const badAlgorithm of [
      "lost-generation",
      "lost-epoch",
      "lost-disposed",
      "publish-dead",
      "lost-unpinned-retention",
      "lost-entry-native-death",
    ]) {
      run({ badAlgorithm });
    }
  }
}
