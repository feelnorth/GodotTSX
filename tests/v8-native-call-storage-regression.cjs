#!/usr/bin/env node
"use strict";
// 静态接线门；动态构造/析构与异常测试由 native kernel probe 承担。
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const root = path.resolve(__dirname, "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8").replace(/\r/g, "");
function validate({ bindings, storage, kernel, registry }) {
// 限定到被保护函数；旧 slice 跨越其它合法 callback 的 carrier，误报原有代码。
const native = require("./v8-native-plan-admission-regression.cjs").body(bindings, "void dispatch_v8_native_method_plan(");
assert.doesNotMatch(native, /GodotTSXNativeValue arguments\[GODOTTSX_TYPED_MAX_ARGS\]/,
  "native-slot 仍按 MAX_ARGS 构造/析构实际用不到的 NativeValue");
assert.doesNotMatch(native, /GodotTSXValidatedObjectCall validated;/,
  "native-slot 不应构造旧 16 槽校验 carrier");
const classifier = bindings.slice(bindings.indexOf("typename Encoder::Value v8_value_to_encoded_value("),
  bindings.indexOf("\nGodotTSXTypedValue v8_value_to_typed_value("));
for (const transition of [
  /encode_vector3\([\s\S]*?HasPendingException\(\)[\s\S]*?v8::Local<v8::Value> r_value/,
  /encode_color\([\s\S]*?HasPendingException\(\)[\s\S]*?if \(object->Get\(context, cached_v8_name_x/,
  /encode_vector2\([\s\S]*?HasPendingException\(\)[\s\S]*?Variant variant_value/,
  /else if \(isolate->HasPendingException\(\)\)/,
]) assert.match(classifier, transition, "异常发生后不得继续尝试另一形状");
const ordinary = require("./helpers/current-cpp-definition.cjs").definition(
  bindings, "void dispatch_v8_direct_typed_method_entry_impl(");
assert.match(bindings, /void v8_direct_typed_method_call\(const v8::FunctionCallbackInfo<v8::Value> &args\)\s*\{\s*dispatch_v8_direct_typed_method_entry\(args, nullptr\);\s*\}/);
assert.match(bindings, /_NO_INLINE_ void dispatch_v8_legacy_method_plan\(/);
assert.match(ordinary, /dispatch_v8_native_method_plan\([\s\S]*?return;[\s\S]*?dispatch_v8_legacy_method_plan\(/);
assert.doesNotMatch(ordinary, /V8TypedCallArgumentSnapshotBuffer|GodotTSXTypedCallFrame|GodotTSXTypedCallResult/,
  "旧事务栈帧不能留在轻量 callback");
assert.match(storage, /alignas\(T\)/);
assert.match(storage, /::new\s*\(static_cast<void \*>\(storage\)\)\s*T\[requested_count\]/);
assert.match(storage, /requested_count < 0/);
assert.match(storage, /requested_count > Capacity/);
assert.match(storage, /while \(count > 0\)[\s\S]*?values\[--count\]\.~T\(\)/);
assert.match(storage, /std::span<T>/);
assert.equal((storage.match(/= delete;/g) || []).length, 4, "调用期存储必须禁止复制/移动");
assert.doesNotMatch(storage, /std::vector|malloc\(|memalloc\(/);
assert.match(kernel, /argument_capacity < signature\.argument_count/);
assert.match(kernel, /godottsx_validate_native_method_call\(plan, validated, supplied_argument_count,\s*arguments\.size\(\), arguments\.data\(\) != nullptr, result\.error\)/);
const fixed = require("./v8-native-plan-admission-regression.cjs").body(bindings, "void v8_signature_native_method_call_impl(");
assert.doesNotMatch(fixed, /godottsx_validate_native_method_call\(/);
assert.match(fixed, /!v8_direct_method_accepts_argument_count/);
assert.match(fixed, /std::array<const void \*, sizeof\.\.\.\(ArgumentKinds\)> native_arguments/);
// Cold schema/default checks and the real template matcher replace only fixed
// metadata validation; the generic span-capacity guards above remain mandatory.
assert.match(kernel, /nativeCallStorageSelfTest/);
assert.match(registry, /nativeSlotArgumentStorageCount/);
}
const sources = {
  bindings: read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),
  storage: read("native/godottsx_runtime/core/godottsx_call_local_array.h"),
  kernel: read("native/godottsx_runtime/core/godottsx_native_method_kernel.cpp"),
  registry: read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp"),
};
validate(sources);
// 无关 callback 的合法载体不能污染 native dispatcher 门；原七项破坏变异仍须拒绝。
validate({ ...sources, bindings: sources.bindings + "\nvoid unrelated_callback() { GodotTSXValidatedObjectCall validated; }\n" });
let rejected = 0;
for (const [field, before, after] of [
  ["bindings", "_NO_INLINE_ void dispatch_v8_legacy_method_plan(", "void dispatch_v8_legacy_method_plan("],
  ["bindings", "GodotTSXNativeValidatedCall validated;", "GodotTSXValidatedObjectCall validated;"],
  ["storage", "requested_count > Capacity", "false"],
  ["storage", "alignas(T)", ""],
  ["storage", "while (count > 0) values[--count].~T();", ""],
  ["storage", "GodotTSXCallLocalArray(const GodotTSXCallLocalArray &) = delete;", ""],
  ["kernel", "argument_capacity < signature.argument_count", "false"],
]) {
  const start = before === "GodotTSXNativeValidatedCall validated;" ? sources[field].indexOf("void dispatch_v8_native_method_plan(") : 0;
  const mutated = sources[field].slice(0, start) + sources[field].slice(start).replace(before, after);
  assert.notEqual(mutated, sources[field], "变异锚点不存在");
  assert.throws(() => validate({ ...sources, [field]: mutated }), field + ": " + before);
  ++rejected;
}
console.log("V8 native 调用按需存储／冷栈帧隔离静态回归通过；内存中破坏变异 " + rejected + "/7 拒绝（不计时）。");
require("./v8-zero-arity-frame-regression.cjs");
require("./v8-native-value-ownership-regression.cjs").run();
