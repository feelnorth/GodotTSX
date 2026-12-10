#!/usr/bin/env node
"use strict";

// 只审查编译路线与安全边界；不执行 Godot，也不输出性能预测。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8").replace(/\r/g, "").replace(/^\uFEFF/, "");
const kernel = read("native/godottsx_runtime/core/godottsx_native_method_kernel.cpp");
const kernelHeader = read("native/godottsx_runtime/core/godottsx_native_method_kernel.h");
const codec = read("native/godottsx_runtime/core/godottsx_native_method_codec.h");
const registry = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp");
const registryHeader = read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");

function body(source, signature) {
  const start = source.lastIndexOf(signature);
  assert.ok(start >= 0, `缺少函数：${signature}`);
  const open = source.indexOf("{", start + signature.length);
  let depth = 0;
  let quote = null;
  let comment = null;
  for (let index = open; index < source.length; ++index) {
    const current = source[index], next = source[index + 1];
    if (comment === "line") { if (current === "\n") comment = null; continue; }
    if (comment === "block") { if (current === "*" && next === "/") { comment = null; ++index; } continue; }
    if (quote) { if (current === "\\") ++index; else if (current === quote) quote = null; continue; }
    if (current === "/" && next === "/") { comment = "line"; ++index; continue; }
    if (current === "/" && next === "*") { comment = "block"; ++index; continue; }
    if (current === '"' || current === "'") { quote = current; continue; }
    if (current === "{") ++depth;
    if (current === "}" && --depth === 0) return source.slice(open, index + 1);
  }
  assert.fail(`函数未闭合：${signature}`);
}
function inOrder(source, fragments) {
  let cursor = -1;
  for (const fragment of fragments) {
    const next = source.indexOf(fragment, cursor + 1);
    assert.ok(next >= 0, `执行顺序缺失：${fragment}`);
    cursor = next;
  }
}

const registration = body(registry, "void GodotTSXTypedBindingRegistry::register_native_method(");
const resolve = body(registry, "const GodotTSXBoundNativeMethodPlan *GodotTSXTypedBindingRegistry::resolve_native_method_plan(");
const ordinary = require("./helpers/current-cpp-definition.cjs").definition(bindings,"void dispatch_v8_direct_typed_method_entry_impl(");
const nativeCall = body(bindings, "void dispatch_v8_native_method_plan(");
const nativeReturn = body(bindings, "v8::Local<v8::Value> native_slot_return_to_v8(");
const invoke = body(kernel, "bool godottsx_invoke_native_method_plan(");
const validateCall = body(kernel, "bool godottsx_validate_native_method_call(");
const hostCall = body(kernel, "bool godottsx_invoke_prepared_native_method(");
const fullCallback = body(bindings, "void v8_signature_native_method_call_impl(");
const prepare = body(kernel, "bool prepare_argument(");
const numeric = body(kernel, "GodotTSXTypedCallResult godottsx_invoke_native_method_frame(");
const registryCall = body(registry, "GodotTSXTypedCallResult GodotTSXTypedBindingRegistry::call_typed_method_v2_validated_internal(");

assert.match(registration, /owned->spec = &spec/);
assert.doesNotMatch(registration, /godottsx_resolve_engine_typed_method_descriptor\(/);
assert.match(registration, /entry\.native_plan = plan;[\s\S]*?entry\.native_slot = true/);
assert.match(registryHeader, /union\s*\{\s*GodotTSXTypedMethodThunk thunk = nullptr;\s*GodotTSXBoundNativeMethodPlan \*native_plan;/);
assert.match(resolve, /!entry->native_slot/);
inOrder(resolve, ["!plan->resolution_attempted", "godottsx_engine_typed_host() == nullptr", "plan->resolution_attempted = true", "godottsx_resolve_engine_typed_method_descriptor"]);
assert.match(body(arena, "V8DirectTypedMethodData *V8TypedObjectArena::get_direct_method_data("), /resolve_native_method_plan\([\s\S]*?data->native_plan->spec != native_spec/);
inOrder(ordinary, ["method_data.native_plan != nullptr", "try_v8_direct_required_object_method<true>(", "try_v8_direct_required_object_method<false>(", "dispatch_v8_native_method_plan(", "return;", "dispatch_v8_legacy_method_plan("]);
assert.match(body(bindings, "void dispatch_v8_legacy_method_plan("), /V8TypedCallArgumentSnapshotBuffer argument_snapshots/);
assert.doesNotMatch(nativeCall, /GodotTSXTypedValue\b|GodotTSXTypedCallFrame\b|GodotTSXTypedCallResult\b|call_cached_typed_method|direct_required_object_thunk\(/);
assert.doesNotMatch(nativeReturn, /GodotTSXTypedValue\s+|GodotTSXTypedCallResult\s+|GodotTSXTypedReturnValue\s+|GodotTSXTypedValueCodec::/);
assert.doesNotMatch(body(bindings, "v8::Local<v8::Value> variant_to_v8_value("), /GodotTSXTypedValue\s+typed|GodotTSXTypedValueCodec::encode_/);

inOrder(nativeCall, ["snapshot_v8_native_call_argument(", "if (conversion_may_have_reentered)", "snapshot_v8_direct_method_dispatch(", "decode_v8_typed_object_receiver(receiver_token", "V8TypedResolveRole::OBJECT_ARGUMENT", "dispatch_snapshot.class_id != receiver.class_id", "!v8_direct_method_accepts_argument_count", "godottsx_invoke_native_method_plan(", "refresh_v8_typed_node_tokens_after_native_call(", "native_slot_return_to_v8("]);
for (const field of ["plan", "method", "class_id"]) assert.ok(nativeCall.includes(`revalidated_plan.${field} != dispatch_snapshot.${field}`));
assert.match(prepare, /godottsx_prepare_native_argument<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT>/);
assert.match(codec, /value\.prepared_kind == Kind \? value\.get_if<T>\(\) : nullptr/);
assert.match(codec, /value\.kind != GodotTSXTypedValueKind::OBJECT[\s\S]*?is_typed_class_compatible\(object\.class_id, class_id\)/);
assert.match(codec, /engine_object == nullptr\) return nullptr/);
inOrder(invoke, ["godottsx_validate_native_method_call(", "index < supplied_argument_count", "prepare_argument(", "uint32_t(supplied_argument_count)", "default_index = index - spec->required_argument_count", ".initialize(arguments[index])", "result.initialize(signature)", "godottsx_invoke_prepared_native_method("]);
inOrder(hostCall, ["note_native_slot_dispatch", "godottsx_call_engine_typed_raw_ptrcall("]);
assert.equal((hostCall.match(/godottsx_call_engine_typed_raw_ptrcall\(/g) || []).length, 1);
for (const speed of [false,true]) {
  const projected = require("./helpers/v8-native-callback-data-source.cjs").profile(kernel,speed).source;
  assert.equal((projected.match(/godottsx_call_engine_typed_raw_ptrcall\(/g) || []).length, 1);
}
for (const guard of ["spec == nullptr", "plan.engine_method == nullptr", "validated.registry == nullptr",
  "!validated.receiver.resolved", "GodotTSXTypedMethodCallKind::INSTANCE", "godottsx_validated_engine_object",
  "is_typed_class_compatible", "spec->required_argument_count", "signature.argument_count > GODOTTSX_TYPED_MAX_ARGS",
  "argument_capacity < signature.argument_count", "!has_argument_storage", "signature.arguments == nullptr"])
  assert.ok(validateCall.includes(guard), "shared boundary lost guard: " + guard);
inOrder(fullCallback, ["snapshot_v8_signature_arguments", "frame->reentered", "snapshot_v8_native_method_entry(args, revalidated_entry)",
  "resolve_record_pointer_after_callback_validation(", "V8TypedResolveRole::OBJECT_ARGUMENT", "dispatch_snapshot.class_id != receiver.class_id",
  "!v8_direct_method_accepts_argument_count", "prepare_v8_signature_arguments",
  "V8NativeActualReturn", "godottsx_invoke_prepared_native_method(", "refresh_v8_typed_node_tokens_after_native_call<true>(", "native_actual_value_to_v8"]);
assert.doesNotMatch(fullCallback, /dispatch_v8_native_method_plan\(|godottsx_invoke_native_method_plan\(|GodotTSXNativeCallResult|std::visit/);
require("./v8-native-plan-admission-regression.cjs").run();
require("./v8-post-call-fast-path-regression.cjs");
require("./v8-node-state-projection-regression.cjs");
assert.doesNotMatch(invoke, /call_cached|thunk\(|try_call_methodbind|resolve_method|\bnew\b/);

assert.match(kernel, /static_assert\(sizeof\(Ref<RefCounted>\) == sizeof\(void \*\)/);
assert.match(kernel, /static_assert\(alignof\(Ref<RefCounted>\) == alignof\(void \*\)/);
assert.match(kernelHeader, /~GodotTSXNativeCallResult\(\)/);
const destruction = body(kernel, "GodotTSXNativeCallResult::~GodotTSXNativeCallResult()");
assert.match(destruction, /if \(owns_ptrcall_ref\)[\s\S]*?gdextension_interface::ref_set_object\(&object_value, nullptr\)/);
assert.equal((destruction.match(/ref_set_object/g) || []).length, 1);
const initialize = body(kernel, "bool GodotTSXNativeCallResult::initialize(");
assert.match(initialize, /signature\.return_ownership == GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER/);
assert.doesNotMatch(initialize + destruction, /is_typed_object_ref_counted|Object::cast_to|dynamic_class|generated_godot_typed_class_compatibility/);
assert.match(body(kernel, "void *GodotTSXNativeCallResult::engine_object() const"), /owns_ptrcall_ref \? gdextension_interface::ref_get_object\(&object_value\) : object_value/);
assert.match(nativeReturn, /result\.engine_object\(\)/);

inOrder(registryCall, ["if (entry->native_slot)", "resolve_native_method_plan(", "godottsx_invoke_native_method_frame(", "!entry->container_transaction", "try_call_methodbind_ptrcall_method("]);
assert.match(numeric, /compact_from_typed_value\(frame\.data\(\)\[index\]/);
assert.match(numeric, /godottsx_invoke_native_method_plan\(plan, validated, arguments, frame\.size\(\), native_result, true\)/);
assert.doesNotMatch(numeric, /descriptor->flags[^\n]*GODOTTSX_TYPED_ARG_NATIVE_VARIANT/);
assert.match(body(registry, "GodotTSXTypedMethodThunk GodotTSXTypedBindingRegistry::resolve_typed_method_thunk("), /entry->native_slot \|\| entry->thunk == nullptr/);
assert.match(body(bindings, "bool direct_v8_typed_method_to_native("), /use_full_registry_dispatch = method_data\.container_transaction \|\|/);
for (const field of ["nativeSlotPlanCount", "nativeSlotResolvedPlanCount", "nativeSlotRejectedPlanCount", "nativeSlotDispatchCount", "nativeSlotNumericFrameDispatchCount", "nativeSlotSignatureDispatchCounts", "nativeSlotValueBytes", "nativeSlotReturnBytes", "nativeSlotBoundPlanLogicalBytes"]) {
  assert.ok(registry.includes(`report["${field}"]`), `缺少验收计数／布局：${field}`);
}
console.log(JSON.stringify({
  ok: true,
  evidenceKind: "static-source-contract",
  runtimeValidated: false,
  timingCollected: false,
  checked: ["registered-spec-only", "single-native-invoker", "deferred-signature-validation", "no-dense-ordinary-carrier", "declared-ref-return-raii", "numeric-id-shared-plan", "fixed-container-route", "coverage-and-layout-counters"],
}));
console.log("V8 native-slot 共享内核静态回归通过。");
