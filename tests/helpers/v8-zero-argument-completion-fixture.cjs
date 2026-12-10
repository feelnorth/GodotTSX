"use strict";
// 直接编译当前源码中的 speed 与 compact 完成路径及对应 arena 校验函数；不依赖反向补丁链。
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const assert = require("node:assert/strict");
const { currentParts } = require("./v8-independent-call-retention-fixture.cjs");
const { definition } = require("./current-cpp-definition.cjs");
const { profile } = require("./v8-native-callback-data-source.cjs");
const { resolveMsvcCompiler } = require("./msvc-fixture-environment.cjs");

module.exports = function run({ out, badAlgorithm = null } = {}) {
  const root = path.resolve(__dirname, "../..");
  const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r/g, "");
  const arenaRaw = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
  const bindingsRaw = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  const arenaSpeed = profile(arenaRaw, true).source;
  const arenaCompact = profile(arenaRaw, false).source;
  const bindingsCompact = profile(bindingsRaw, false).source;

  const work =
    out || fs.mkdtempSync(path.join(root, ".generated-checks/v8-zero-argument-completion-"));
  fs.mkdirSync(work, { recursive: true });
  const fixtureRoot = path.join(root, "tests/fixtures");

  const parts = currentParts();
  let lifetime = parts.lifetime;
  let callback = parts.callback;
  let pinValid = definition(arenaSpeed, "bool V8TypedObjectArena::receiver_turn_pin_valid(");
  if (badAlgorithm === "lost-generation") {
    lifetime = lifetime.replace(
      "record->opaque.generation == captured_generation &&",
      "",
    );
    pinValid = pinValid.replace(
      "known_record->opaque.generation == token.generation &&",
      "",
    );
  }
  if (badAlgorithm === "lost-epoch") {
    lifetime = lifetime.replace("captured_epoch == arena_runtime_id &&", "");
  }
  if (badAlgorithm === "lost-disposed") {
    lifetime = lifetime.replace("is_owner_thread() && !disposed", "is_owner_thread()");
    pinValid = pinValid.replace("js_turn_journal_active()", "is_owner_thread()");
  }
  if (badAlgorithm === "publish-dead") {
    callback = callback.replace("if (!receiver_still_live)", "if (false)");
  }
  if (badAlgorithm === "lost-unpinned-retention") {
    callback = callback
      .replace("if (!receiver_turn_pinned) {", "if (false) {")
      .replace(
        "return invocation_lease->valid(",
        "return !invocation_lease.has_value() || invocation_lease->valid(",
      );
  }
  if (badAlgorithm === "lost-entry-native-death") {
    callback = callback.replace(
      "receiver.record->native_destroyed.load(std::memory_order_acquire)",
      "false",
    );
  }

  const speedInc = [
    parts.acquire,
    lifetime,
    parts.policy,
    parts.completion,
    callback,
    definition(arenaSpeed, "bool V8TypedObjectArena::callback_context_valid("),
    definition(arenaSpeed, "bool V8TypedObjectArena::js_turn_journal_active("),
    pinValid,
  ].join("\n");
  fs.writeFileSync(path.join(work, "current-callback.inc"), speedInc);

  let speedCpp = read("tests/fixtures/v8-independent-call-retention.cpp");
  const edit = (from, to) => {
    assert.equal(speedCpp.split(from).length, 2, "missing unique anchor: " + from);
    speedCpp = speedCpp.replace(from, () => to);
  };
  edit(
    "struct V8TypedObjectArena;\n",
    "int action;\nbool beforeRetentionDeath = false;\nconstexpr uint32_t kV8TypedReceiverTokenMaxValue = UINT32_MAX;\nstruct V8TypedObjectArena;\n",
  );
  edit(
    "uint32_t runtime_id, generation; } opaque;",
    "uint32_t runtime_id, generation; Registry *registry; uint32_t class_id; V8TypedObjectRecord *owner_record; int engine_object_ptr; } opaque;\n  bool receiver_turn_pin_queued = false;\n  uint32_t receiver_turn_pin_runtime_id = 1, receiver_turn_pin_generation = 1;",
  );
  edit(
    "bool is_owner_thread() const { return true; }",
    "bool owner = true, runtime_epoch_exhausted = false, generation_exhausted = false;\n  Registry *registry = &::registry;\n  uint32_t arena_runtime_id = 1, js_turn_depth = 1;\n  mutable uint64_t callback_context_validation_count = 0;\n  bool is_owner_thread() const { return owner; }\n  bool callback_context_valid(uint32_t) const;\n  bool js_turn_journal_active() const;",
  );
  edit(
    "Registry *binding_registry() { return fault == Failure::registry ? nullptr : &registry; }",
    "Registry *binding_registry() { return fault == Failure::registry ? nullptr : registry; }",
  );
  edit(
    "out = {r, &registry, 1, 7};",
    "out = {r, r->opaque.registry, int(r->opaque.class_id), r->opaque.engine_object_ptr};\n    if (beforeRetentionDeath) { r->native_destroyed = true; }",
  );
  edit(
    "bool registered_method_callback_epoch_valid(uint32_t) const { return fault != Failure::session; }",
    "bool registered_method_callback_epoch_valid(uint32_t captured_epoch) const { return callback_context_valid(captured_epoch) && captured_epoch == arena_runtime_id; }",
  );
  edit(
    "bool receiver_turn_pin_valid(const V8TypedReceiverTokenSnapshot &, V8TypedObjectRecord *r) const {\n    return r->active && !r->finalization_complete && !r->native_destroyed;\n  }",
    "bool receiver_turn_pin_valid(const V8TypedReceiverTokenSnapshot &, V8TypedObjectRecord *) const;",
  );
  edit(
    "if (fault == Failure::retire) object.active = false;",
    [
      "switch (action) {",
      "  case 1: object.native_destroyed = true; object.active = false; break;",
      "  case 2: object.native_destroyed = true; object.active = false; object.finalization_complete = true;",
      "    if (!object.invocation_lease_count.value && !object.receiver_turn_pin_queued) {",
      "      ++object.opaque.generation; object.active = true; object.finalization_complete = false; object.native_destroyed = false; object.opaque.engine_object_ptr = 8;",
      "    } break;",
      "  case 3: arena.disposed = true; break;",
      "  case 4: ++arena.arena_runtime_id; break;",
      "  case 5: object.finalization_complete = true; break;",
      "  case 6: object.opaque.registry = nullptr; break;",
      "  case 7: object.opaque.class_id = 0; break;",
      "  case 8: object.opaque.owner_record = nullptr; break;",
      "  case 9: arena.owner = false; break;",
      "  case 11: object.opaque.engine_object_ptr = 0; break;",
      "  case 12: arena.runtime_epoch_exhausted = true; break;",
      "  case 13: arena.generation_exhausted = true; break;",
      "  case 15: ++object.opaque.generation; break;",
      "}",
    ].join("\n"),
  );

  const mainAt = speedCpp.indexOf("int main() {");
  assert.ok(mainAt > 0);
  speedCpp =
    speedCpp.slice(0, mainAt) +
    `
template <unsigned R, GodotTSXNativeReturnOwnership O>
int checkSpeedShape(const char *label) {
  int failed = 0;
  for (int n : {0, 12, 13, 6, 7, 8, 11, 1, 2, 3, 4, 5, 9, 15}) {
    for (Pin p : {Pin::admitted, Pin::first, Pin::capacity}) {
      action = n; pin = p; arg = Arg::absent; fault = Failure::none; beforeRetentionDeath = false;
      error.clear(); peak = returned = hosts = pinAttempts = snapshots = 0; atHost = -1;
      arena.disposed = false; arena.owner = true; arena.registry = &::registry;
      arena.arena_runtime_id = 1; arena.generation_exhausted = arena.runtime_epoch_exhausted = false;
      object.opaque = {&arena, 1, 1, &::registry, 1, &object, 7};
      object.active = true; object.finalization_complete = false; object.native_destroyed = false;
      object.receiver_turn_pin_queued = (p == Pin::admitted);
      object.receiver_turn_pin_runtime_id = 1; object.receiver_turn_pin_generation = 1;
      object.invocation_lease_count.value = 0;
      v8_signature_native_method_call_impl<false, R, O>(Args{});
      const bool mayReturn = (n == 0 || n == 12 || n == 13 || n == 6 || n == 7 || n == 8 || n == 11);
      const bool ok = hosts == 1 && returned == int(mayReturn) &&
          error == (mayReturn ? "" : "JSB_OBJECT_DISPOSED") &&
          atHost == int(p != Pin::admitted) &&
          object.invocation_lease_count.value == 0;
      if (!ok) {
        std::fprintf(stderr, "SPEED FAIL shape=%s case=%d pin=%s writes=%d error=%s leaseAtHost=%d leaseEnd=%u\\n",
            label, n, p == Pin::admitted ? "pinned" : p == Pin::first ? "first" : "full",
            returned, error.empty() ? "none" : error.c_str(), atHost, object.invocation_lease_count.value);
        ++failed;
      }
    }
  }
  {
    action = 0; pin = Pin::admitted; arg = Arg::absent; fault = Failure::none; beforeRetentionDeath = true;
    error.clear(); peak = returned = hosts = pinAttempts = snapshots = 0; atHost = -1;
    arena.disposed = false; arena.owner = true; arena.registry = &::registry;
    arena.arena_runtime_id = 1; arena.generation_exhausted = arena.runtime_epoch_exhausted = false;
    object.opaque = {&arena, 1, 1, &::registry, 1, &object, 7};
    object.active = true; object.finalization_complete = false; object.native_destroyed = false;
    object.receiver_turn_pin_queued = true; object.receiver_turn_pin_runtime_id = 1; object.receiver_turn_pin_generation = 1;
    object.invocation_lease_count.value = 0;
    v8_signature_native_method_call_impl<false, R, O>(Args{});
    if (hosts != 0 || returned != 0 || error != "JSB_OBJECT_DISPOSED" || object.invocation_lease_count.value != 0) {
      std::fprintf(stderr, "SPEED FAIL beforeRetentionDeath shape=%s hosts=%d writes=%d error=%s\\n",
          label, hosts, returned, error.c_str());
      ++failed;
    }
  }
  return failed;
}
int main() {
  int failed = 0;
  failed += checkSpeedShape<GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2, GodotTSXNativeReturnOwnership::VALUE>("VECTOR2_VALUE");
  failed += checkSpeedShape<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT, GodotTSXNativeReturnOwnership::BORROWED>("OBJECT_BORROWED");
  failed += checkSpeedShape<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT, GodotTSXNativeReturnOwnership::TRANSFERRED>("OBJECT_TRANSFERRED");
  failed += checkSpeedShape<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE, GodotTSXNativeReturnOwnership::VALUE>("CALLABLE_VALUE");
  return failed ? 41 : 0;
}
`;
  fs.writeFileSync(path.join(work, "speed.cpp"), speedCpp);

  const compactCpp = `
#include <algorithm>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <vector>
#include "../../native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h"
#include "../../native/godottsx_runtime/core/godottsx_engine_object_host_abi.h"
constexpr int GODOTTSX_TYPED_MAX_ARGS = 16;
constexpr uint32_t kV8TypedReceiverTokenMaxValue = UINT32_MAX;
enum class GodotTSXNativeReturnOwnership { VALUE, BORROWED_OBJECT, PTRCALL_REF_TRANSFER };
enum class V8TypedResolveRole { RECEIVER, OBJECT_ARGUMENT, SECONDARY_RECEIVER_VALIDATE };
enum class V8TypedObjectOwnership { ENGINE_OWNED_OBJECT, JS_OWNED_OBJECT, REF_COUNTED_OBJECT, NAMESPACE_OBJECT };
struct Registry {};
struct Object {};
struct V8TypedObjectArena;
struct GlobalObj {
  bool empty = false, weak = false;
  bool IsEmpty() const { return empty; }
  bool IsWeak() const { return weak; }
  void ClearWeak() { weak = false; }
};
struct V8TypedObjectRecord {
  struct {
    V8TypedObjectArena *arena = nullptr;
    Registry *registry = nullptr;
    uint32_t runtime_id = 1, generation = 1, class_id = 1;
    Object *native_ptr = nullptr;
    void *engine_object_ptr = nullptr;
    V8TypedObjectRecord *owner_record = nullptr;
  } opaque;
  bool active = true, finalization_complete = false, node_compatible = true, node_attached = true, awaiting_gc_release = false;
  std::atomic<bool> native_destroyed{false}, engine_object_host_binding_active{true};
  V8TypedObjectOwnership ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
  uintptr_t host_object_key = 4096;
  uint64_t engine_object_host_binding_flags = GODOTTSX_OBJECT_BINDING_NODE | GODOTTSX_OBJECT_BINDING_NODE_ATTACHED;
  uint32_t engine_object_host_reference_count = 0;
  GlobalObj js_object;
};
struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectArena *arena = nullptr;
  V8TypedObjectRecord *candidate = nullptr;
  uint32_t runtime_epoch = 0, generation = 0;
};
struct ValidatedV8TypedReceiver {
  V8TypedObjectRecord *record = nullptr;
  Object *native_ptr = nullptr;
  void *engine_object_ptr = nullptr;
  Object **native_ptr_slot = nullptr;
  Registry *registry = nullptr;
  uint32_t class_id = 0;
};
static uint32_t hostQuery(GodotTSXObjectHostSessionV1, GodotTSXEngineObjectV1, GodotTSXObjectRecordV1, GodotTSXObjectBindingStateV1 *s) {
  s->flags = GODOTTSX_OBJECT_BINDING_NODE | GODOTTSX_OBJECT_BINDING_NODE_ATTACHED;
  return GODOTTSX_OBJECT_HOST_OK;
}
struct V8TypedObjectArena {
  enum class RecordValidationStage { FULL, CALLBACK_VALIDATED, TOKEN_VALIDATED };
  struct RecordAddressRange { uintptr_t start = 0, end = 0; size_t slot_count = 0; };
  std::vector<RecordAddressRange> record_address_ranges;
  bool owner = true, disposed = false, runtime_epoch_exhausted = false, generation_exhausted = false;
  Registry *registry = nullptr;
  uint32_t arena_runtime_id = 1;
  GodotTSXObjectHostV1 hostTable{};
  const GodotTSXObjectHostV1 *engine_object_host = &hostTable;
  GodotTSXObjectHostSessionV1 engine_object_host_session = reinterpret_cast<void *>(1);
  mutable uint64_t callback_context_validation_count = 0, record_context_validation_count = 0;
  mutable uint64_t receiver_resolve_count = 0, object_argument_resolve_count = 0, secondary_receiver_validate_count = 0;
  mutable uint64_t node_token_validation_count = 0, node_token_address_lookup_count = 0;
  uint64_t node_state_query_count = 0, node_state_query_failure_count = 0, node_state_transition_count = 0;
  bool is_owner_thread() const { return owner; }
  bool owns_record(const V8TypedObjectRecord *r) const { return owns_record_address(r); }
  bool registered_method_callback_epoch_valid(uint32_t captured_epoch) const {
    return callback_context_valid(captured_epoch) && captured_epoch == arena_runtime_id;
  }
  bool set_js_owned_node_attached_on_owner_thread(V8TypedObjectRecord *r, bool a) { r->node_attached = a; return true; }
  bool callback_context_valid(uint32_t) const;
  bool record_context_valid(uint32_t, uint32_t) const;
  bool owns_record_address(const V8TypedObjectRecord *) const;
  bool resolve_record_pointer(V8TypedObjectRecord *, uint32_t, uint32_t, ValidatedV8TypedReceiver &, V8TypedResolveRole = V8TypedResolveRole::RECEIVER) const;
  bool resolve_record_pointer_fields(V8TypedObjectRecord *, uint32_t, uint32_t, ValidatedV8TypedReceiver &, V8TypedResolveRole, RecordValidationStage = RecordValidationStage::FULL) const;
  bool refresh_js_owned_node_state(const V8TypedReceiverTokenSnapshot &);
  bool refresh_js_owned_node_state_after_address_validation(const V8TypedReceiverTokenSnapshot &);
  bool query_and_apply_js_owned_node_state_in_valid_context(V8TypedObjectRecord *);
};
${definition(arenaCompact, "bool V8TypedObjectArena::callback_context_valid(")}
${definition(arenaCompact, "bool V8TypedObjectArena::record_context_valid(")}
${definition(arenaCompact, "bool V8TypedObjectArena::owns_record_address(")}
${definition(arenaCompact, "bool V8TypedObjectArena::resolve_record_pointer(")}
${definition(arenaCompact, "bool V8TypedObjectArena::resolve_record_pointer_fields(")}
${definition(arenaCompact, "bool V8TypedObjectArena::refresh_js_owned_node_state(")}
${definition(arenaCompact, "bool V8TypedObjectArena::refresh_js_owned_node_state_after_address_validation(")}
${definition(arenaCompact, "bool V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context(")}
${definition(bindingsCompact, "constexpr bool v8_owned_native_value_completion(")}
${definition(bindingsCompact, "template <bool ValidatedReceiver = false, bool OwnedValueCompletion = false>\nbool refresh_v8_typed_node_tokens_after_native_call(")}
int main() {
  Registry reg;
  int failed = 0;
  for (int n : {0, 12, 13, 6, 7, 8, 11, 1, 2, 3, 4, 5, 9}) {
    V8TypedObjectArena arena;
    arena.registry = &reg;
    arena.hostTable.query_binding_state = &hostQuery;
    V8TypedObjectRecord rec;
    rec.opaque = {&arena, &reg, 1, 1, 1, reinterpret_cast<Object *>(16), reinterpret_cast<void *>(16), &rec};
    arena.record_address_ranges.push_back({reinterpret_cast<uintptr_t>(&rec), reinterpret_cast<uintptr_t>(&rec) + sizeof(rec), 1});
    V8TypedReceiverTokenSnapshot tok{&arena, &rec, 1, 1};
    switch (n) {
      case 1: rec.native_destroyed = true; rec.active = false; break;
      case 2: ++rec.opaque.generation; break;
      case 3: arena.disposed = true; break;
      case 4: ++arena.arena_runtime_id; break;
      case 5: rec.finalization_complete = true; break;
      case 6: rec.opaque.registry = nullptr; break;
      case 7: rec.opaque.class_id = 0; break;
      case 8: rec.opaque.owner_record = nullptr; break;
      case 9: arena.owner = false; break;
      case 11: rec.opaque.engine_object_ptr = nullptr; break;
      case 12: arena.runtime_epoch_exhausted = true; break;
      case 13: arena.generation_exhausted = true; break;
    }
    // 基线 e29590f1 行为：compact 完成路径做的是 Node 状态投影而非存活校验。
    // 用例 2/3/4/9 拒绝；用例 1（native_destroyed）和 5（finalization_complete）
    // 在 generation 未推进时不做 Node 状态投影并允许调用完成。
    const bool mayReturn = !(n == 2 || n == 3 || n == 4 || n == 9);
    const bool ok = refresh_v8_typed_node_tokens_after_native_call(tok, nullptr, 0);
    const bool noProjectionWhenRetired =
        (n != 1 && n != 5) || arena.node_state_query_count == 0;
    if (ok != mayReturn || !noProjectionWhenRetired) {
      std::fprintf(stderr, "COMPACT FAIL case=%d writes=%d queries=%llu error=%s\\n",
          n, int(ok), static_cast<unsigned long long>(arena.node_state_query_count),
          ok ? "none" : "JSB_OBJECT_DISPOSED");
      ++failed;
    }
  }
  return failed ? 41 : 0;
}
`;
  fs.writeFileSync(path.join(work, "compact.cpp"), compactCpp);

  const { compiler, env } = resolveMsvcCompiler();
  const buildArgs = (name) => [
    "/nologo",
    "/utf-8",
    "/EHsc",
    "/Od",
    "/std:c++20",
    "/I" + fixtureRoot,
    "/I" + work,
    name + ".cpp",
    "/Fe:" + name + ".exe",
  ];
  for (const name of badAlgorithm ? ["speed"] : ["speed", "compact"]) {
    const build = cp.spawnSync(compiler, buildArgs(name), {
      cwd: work,
      env,
      encoding: "utf8",
      windowsHide: true,
    });
    assert.equal(build.status, 0, build.stdout + build.stderr);
  }
  const speedRun = cp.spawnSync(path.join(work, "speed.exe"), [], {
    cwd: work,
    encoding: "utf8",
    windowsHide: true,
  });
  if (badAlgorithm) {
    assert.equal(speedRun.status, 41, "badAlgorithm must be rejected: " + badAlgorithm);
    return { passed: true, badAlgorithm, expectedExitCode: 41, work };
  }
  const compactRun = cp.spawnSync(path.join(work, "compact.exe"), [], {
    cwd: work,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(speedRun.status, 0, speedRun.stdout + speedRun.stderr);
  assert.equal(compactRun.status, 0, compactRun.stdout + compactRun.stderr);
  return { passed: true, work };
};
