"use strict";
// 当前源码 required-Object 投影层验证；不依赖反向补丁链或整文件哈希锁。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
require("./v8-identity-delete-regression.cjs").verify();

const root = path.resolve(__dirname, "..");
const tracked = [
  ["v8_typed_object_arena.h", "native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"],
  ["v8_typed_object_arena.cpp", "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"],
  ["v8_typed_bindings.cpp", "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"],
];
const norm = (s) => s.replace(/\r/g, "");
const load = () =>
  Object.fromEntries(
    tracked.map(([name, rel]) => [name, norm(fs.readFileSync(path.join(root, rel), "utf8"))]),
  );

function take(s, n) {
  const m = s.match(
    new RegExp(
      "^(?:_(?:NO|FORCE)_INLINE_ )?(?:bool |void |V8DirectRequiredObjectDispatchResult )(?:V8TypedObjectArena::)?" +
        n +
        "\\([^]*?^\\}",
      "mu",
    ),
  );
  assert.ok(m, n);
  return m[0];
}

function verify(sources = load()) {
  const h = sources["v8_typed_object_arena.h"];
  const a = profile(sources["v8_typed_object_arena.cpp"], true).source;
  const b = profile(sources["v8_typed_bindings.cpp"], true).source;
  const compactArena = profile(sources["v8_typed_object_arena.cpp"], false).source;
  assert.doesNotMatch(compactArena, /resolve_record_pointer_fields_to|admit_record_pointer_pair/u);

  assert.ok(
    (h.match(/V8TypedPairContext callback_context = V8TypedPairContext::FULL/gu) || []).length >= 2,
    "default pair context remains FULL",
  );
  assert.doesNotMatch(h, /callback_context = V8TypedPairContext::CALLBACK_VALIDATED/u);
  const after = take(a, "resolve_record_pointer_fields_to");
  for (const part of [
    "record->opaque.generation != captured_generation",
    "record->native_destroyed.load(std::memory_order_acquire)",
    "record->opaque.owner_record != record",
    "if (out_destination == nullptr) return true;",
  ]) {
    assert.ok(after.includes(part), "resolve_record_pointer_fields_to missing: " + part);
  }
  assert.ok(
    after.indexOf("record->native_destroyed.load(std::memory_order_acquire)") <
      after.indexOf("if (out_destination == nullptr) return true;"),
    "sinkless early return must follow full canonical validation",
  );

  const newPair = take(a, "resolve_record_pointer_pair_impl");
  for (const part of [
    "callback_context == V8TypedPairContext::CALLBACK_VALIDATED",
    "second_captured_epoch != first_captured_epoch",
    "*out_second = second;",
  ]) {
    assert.ok(newPair.includes(part), "resolve_record_pointer_pair_impl missing: " + part);
  }
  assert.match(newPair, /if constexpr \(!ProjectOutput\) \{\s*if \(!resolve_record_pointer_fields_to\(/u);
  assert.equal(
    (
      newPair.match(/nullptr, (first|second)_role, RecordValidationStage::TOKEN_VALIDATED/gu) ||
      []
    ).length,
    2,
  );

  const singleInputs = take(b, "resolve_v8_single_required_object_inputs");
  assert.match(singleInputs, /argument_token\.arena != receiver_token\.arena/u);
  assert.match(singleInputs, /admit_record_pointer_pair\(/u);

  const required = take(b, "try_v8_direct_required_object_method");
  const native = take(b, "invoke_v8_required_object_native_signature_impl");
  assert.match(
    required,
    /std::conditional_t<NativeSingleObject, std::nullptr_t,\s*ValidatedV8TypedReceiver>/u,
  );
  assert.equal((required.match(/if constexpr \(!NativeSingleObject\)/gu) || []).length, 2);
  assert.ok(!required.includes("ValidatedV8TypedReceiver raw_argument"));
  assert.ok(
    required.indexOf("auto *const dispatch_registry") <
      required.indexOf("raw_encoder(*method_data.native_plan"),
    "registry调用前捕获",
  );
  assert.equal((b.match(/dispatch_registry->note_generated_method_dispatch\(\);/gu) || []).length, 3);
  assert.doesNotMatch(b, /candidate->opaque\.registry->note_generated_method_dispatch\(\)/u);
  assert.ok(
    !required.slice(required.indexOf("if (!native_dispatched)")).includes("candidate->opaque"),
    "native后不得从可能复用record补读",
  );
  assert.match(
    native,
    /const uint32_t argument_class_id = argument->opaque\.class_id;\s*const uint32_t expected_class_id = plan\.spec->signature->arguments\[0\]\.class_id;/u,
  );
  assert.match(
    native,
    /return godottsx_call_engine_typed_raw_ptrcall\(\s*plan\.engine_method, receiver->opaque\.engine_object_ptr, native_arguments\.data\(\), nullptr\);\s*\}\n\}$/u,
    "原生调用后没有record读取／资源重排",
  );
  assert.equal(
    (b.match(/->admit_record_pointer_pair\(/gu) || []).length,
    3,
    "只有已审查 single-required-Object 消费者",
  );
  assert.equal(
    (b.match(/V8TypedPairContext::CALLBACK_VALIDATED/gu) || []).length,
    3,
    "没有扩大 callback 环境特权",
  );
  return true;
}

function negativeControls(initial = load()) {
  const cases = [
    ["v8_typed_object_arena.cpp", "record->native_destroyed.load(std::memory_order_acquire)", "false"],
    ["v8_typed_object_arena.cpp", "record->opaque.owner_record != record", "false"],
    ["v8_typed_object_arena.cpp", "record->opaque.generation != captured_generation", "false"],
    [
      "v8_typed_object_arena.cpp",
      "callback_context == V8TypedPairContext::CALLBACK_VALIDATED",
      "callback_context != V8TypedPairContext::FULL",
    ],
    ["v8_typed_object_arena.cpp", "second_captured_epoch != first_captured_epoch", "false"],
    ["v8_typed_object_arena.cpp", "*out_second = second;", "*out_second = first;"],
    [
      "v8_typed_object_arena.cpp",
      "nullptr, second_role, RecordValidationStage::TOKEN_VALIDATED",
      "nullptr, second_role, RecordValidationStage::CALLBACK_VALIDATED",
    ],
    [
      "v8_typed_object_arena.cpp",
      "if (out_destination == nullptr) return true;",
      "if (out_destination != nullptr) return true;",
    ],
    [
      "v8_typed_object_arena.h",
      "V8TypedPairContext callback_context = V8TypedPairContext::FULL",
      "V8TypedPairContext callback_context = V8TypedPairContext::CALLBACK_VALIDATED",
    ],
    ["v8_typed_bindings.cpp", "argument_token.arena != receiver_token.arena", "false"],
    ["v8_typed_bindings.cpp", "if constexpr (!NativeSingleObject)", "if constexpr (true)"],
    [
      "v8_typed_bindings.cpp",
      "const uint32_t expected_class_id = plan.spec->signature->arguments[0].class_id;",
      "const uint32_t expected_class_id = argument->opaque.class_id;",
    ],
    [
      "v8_typed_bindings.cpp",
      "dispatch_registry->note_generated_method_dispatch();",
      "receiver_token.candidate->opaque.registry->note_generated_method_dispatch();",
    ],
  ];
  for (const [name, from, to] of cases) {
    const src = norm(initial[name]);
    const fragment =
      name === "v8_typed_object_arena.cpp" && from.startsWith("record->")
        ? definition(src, "bool V8TypedObjectArena::resolve_record_pointer_fields_to(")
        : null;
    const changed = fragment
      ? src.replace(fragment, fragment.replace(from, to))
      : src.replace(from, to);
    assert.notEqual(changed, src, from);
    assert.throws(() => verify({ ...initial, [name]: changed }), { code: "ERR_ASSERTION" }, from);
  }
  return cases.length;
}

module.exports = { verify, negativeControls, load, take };
if (require.main === module) {
  verify();
  console.log(
    "required-Object投影层：当前三源／compact／同一canonical谓词及" +
      negativeControls() +
      "个破坏反例通过；不是净性能结论。",
  );
}
