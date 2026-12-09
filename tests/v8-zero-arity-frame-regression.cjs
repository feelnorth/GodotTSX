"use strict";
// 零参共享框架接线门。机器码、实际 V8 与性能分别验证，不由正则代替。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {body}=require("./v8-native-plan-admission-regression.cjs");
const source=fs.readFileSync(path.join(__dirname,"../native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),"utf8").replace(/\r/g, "");
function validate(text){
  const entry=body(text,"void v8_signature_native_method_call(");
  assert.match(entry,/if constexpr \(sizeof\.\.\.\(ArgumentKinds\) == 0\)/u);
  assert.match(entry,/if \(args\.Length\(\) == 0\)\s*\{\s*v8_signature_native_method_call_impl<false, ReturnKind, ReturnOwnership, ArgumentKinds\.\.\.>\(args\);\s*return;/u);
  assert.match(entry,/\}\s*v8_signature_native_method_call_impl<true, ReturnKind, ReturnOwnership, ArgumentKinds\.\.\.>\(args, closed_value_inputs\);\s*\}/u);
  assert.doesNotMatch(entry,/method_id|class_id|V8NativeSuppliedFrame|throw_typed_error|\.Data\(|GetCurrentContext/u);
  assert.match(text,/_NO_INLINE_ void v8_signature_native_method_call_impl\(/u);
  const impl=body(text,"void v8_signature_native_method_call_impl(");
  assert.match(impl,/static_assert\(FrameMayBeSupplied \|\| sizeof\.\.\.\(ArgumentKinds\) == 0\);/u);
  assert.match(impl,/using SuppliedFrameStorage = std::conditional_t<FrameMayBeSupplied, ArrayFrame, uint8_t>;/u);
  assert.match(impl,/std::optional<SuppliedFrameStorage> frame_storage;\s*ArrayFrame \*frame = nullptr;/u);
  assert.doesNotMatch(impl,/std::optional<V8NativeSuppliedFrame>|\bnew\b.*V8NativeSuppliedFrame/u);
  assert.match(impl,/if constexpr \(FrameMayBeSupplied\)\s*\{\s*if \(args\.Length\(\) != 0\)\s*\{\s*frame = &frame_storage.emplace\(\);\s*if constexpr \(adaptive_frame\)\s*\{\s*if \(!frame->initialize\(args, closed_value_inputs\)\) return;\s*\} else \{\s*if \(!frame->initialize\(args\)\) return;\s*\}\s*if \(!snapshot_v8_signature_arguments<ArgumentKinds\.\.\.>/u);
  for(const guard of ["if (frame && frame->reentered)","receiver_token.runtime_epoch != method_entry.runtime_epoch",
    "std::optional<V8InvocationLease>","if (!invocation_lease->held())","!v8_direct_method_accepts_argument_count",
    "godottsx_invoke_prepared_native_method(","refresh_v8_typed_node_tokens_after_native_call<true>(",
    "materialize_v8_engine_object(","native_actual_value_to_v8("])
    assert.ok(impl.includes(guard),guard);
}
validate(source);
const cases=[
 ["sizeof...(ArgumentKinds) == 0) {","sizeof...(ArgumentKinds) >= 0) {"],
 ["if (args.Length() == 0) {","if (args.Length() >= 0) {"],
 ["v8_signature_native_method_call_impl<false, ReturnKind","v8_signature_native_method_call_impl<true, ReturnKind"],
 ["v8_signature_native_method_call_impl<true, ReturnKind","v8_signature_native_method_call_impl<false, ReturnKind"],
 ["_NO_INLINE_ void v8_signature_native_method_call_impl(","void v8_signature_native_method_call_impl("],
 ["static_assert(FrameMayBeSupplied || sizeof...(ArgumentKinds) == 0);","static_assert(true);"],
 ["std::conditional_t<FrameMayBeSupplied, ArrayFrame, uint8_t>","std::conditional_t<FrameMayBeSupplied, ArrayFrame, V8NativeSuppliedFrame>"],
 ["if constexpr (FrameMayBeSupplied)","if (FrameMayBeSupplied)"],
 ["frame = &frame_storage.emplace();","frame_storage.emplace();"],
];
for (const [index, [from, to]] of cases.entries()) {
  const marker = index < 4 ? "void v8_signature_native_method_call(" : "_NO_INLINE_ void v8_signature_native_method_call_impl(";
  const at = source.indexOf(marker);
  assert.ok(at >= 0, marker);
  const next = source.slice(0, at) + source.slice(at).replace(from, to);
  assert.notEqual(next, source, from);
  assert.throws(() => validate(next), from);
}
console.log(`V8 零参共享栈框架接线通过，${cases.length}/${cases.length} 破坏变异拒绝（非计时）。`);
module.exports={validate};
