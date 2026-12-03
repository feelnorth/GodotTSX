"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>require("./helpers/v8-native-call-transport-source.cjs").restore(fs.readFileSync(path.join(root,p),"utf8"),path.basename(p)).replace(/\r/g,"");
const source=read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),old=read("tests/fixtures/v8-primitive-retention-baseline.cpp");
function take(s){const m=s.match(/^V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call\([^]*?^\}/mu);assert.ok(m);return m[0];}
function expected(){let s=take(old);
 s=s.replace("  ValidatedV8TypedReceiver receiver;","  ValidatedV8TypedReceiver receiver;\n  V8TypedCallbackAddressProof address_proof;\n  bool receiver_turn_pinned = false;")
  .replace("          receiver)) {","          receiver, &address_proof, 0, &receiver_turn_pinned)) {");
 const begin=s.indexOf("  V8InvocationLease invocation_lease("),end=s.indexOf("\n  JsBradgeNativeValidatedCall validated;",begin);assert.ok(begin>=0&&end>begin);
 s=s.slice(0,begin)+String.raw`  // An already-published turn pin holds this same record across the whole
  // invocation, including reentry. Do not stack an identical lease on it.
  // No first-pin attempt/cleanup is introduced on the primitive route.
  std::optional<V8InvocationLease> invocation_lease;
  if (!receiver_turn_pinned) {
    invocation_lease.emplace(
        receiver_token.arena,
        receiver.record,
        receiver_token.runtime_epoch,
        receiver_token.generation,
        true);
    if (!invocation_lease->held()) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver could not acquire an invocation lease.");
      return V8NativePrimitiveFastCallResult::FAILED;
    }
  }
`+s.slice(end);
 return s.replace("          nullptr)) {","          nullptr,\n          receiver_turn_pinned, &address_proof)) {");
}
function verify(s){const f=take(s);assert.equal(f,expected(),"only reviewed canonical pin disposition / redundant lease / address-proof edits; defaults/errors/native/return unchanged");assert.doesNotMatch(f,/pin_record_for_js_turn|pin_receiver_for_js_turn/u,"no new pin allocation/cleanup side effect");}
verify(source);assert.throws(()=>verify(old),{code:"ERR_ASSERTION"},"old unconditional lease is not the fixed route");
const mutations=[
 ["receiver, &address_proof, 0, &receiver_turn_pinned)","receiver, &address_proof, 0, nullptr)"],
 ["bool receiver_turn_pinned = false;","bool receiver_turn_pinned = true;"],
 ["if (!receiver_turn_pinned)","if (false)"],
 ["if (!receiver_turn_pinned)","if (true)"],
 ["if (!invocation_lease->held())","if (false)"],
 ["receiver_token.generation,\n        true);","receiver_token.generation);"],
 ["dispatch_snapshot.class_id != receiver.class_id","false"],
 ["receiver_token.arena != method_entry.arena","false"],
 ["receiver_token.runtime_epoch != method_entry.runtime_epoch","false"],
 ["snapshot_v8_direct_primitive_arguments<ArgumentKinds...>","removed_primitive_snapshot<ArgumentKinds...>"],
 ["prepare_v8_direct_primitive_signature_arguments<ArgumentKinds...>","removed_default_prepare<ArgumentKinds...>"],
 ["receiver_turn_pinned, &address_proof))","true, &address_proof))"],
 ["refresh_v8_typed_node_tokens_after_native_call<true>","removed_post_call<true>"],
];
for(const[a,b]of mutations){const f=take(source),changed=f.replace(a,b);assert.notEqual(changed,f,a);assert.throws(()=>verify(source.replace(f,changed)),{code:"ERR_ASSERTION"},a);}
// Admission -> native entry cannot invoke a JS getter/default callback in this
// exact primitive family. Audit every generated primitive storage initializer,
// not a benchmark/API whitelist. Unexpected expressions require re-audit.
const plans=read("native/jsbradge_runtime/generated/godot_native_method_plans.cpp");
const defaults=[...plans.matchAll(/void initialize_native_default_(\d+)\(JsBradgeNativeValue &value\) \{\s*value.set_native\(JSBRADGE_ENGINE_TYPED_VALUE_(BOOL|INT|FLOAT), ([^\n]+)\);\s*\}/gu)];assert.equal(defaults.length,68);
for(const m of defaults){const[id,kind,expression]=m.slice(1);assert.match(expression,/^(?:true|false|int64_t\(-?\d+\)|double\(-?\d+(?:\.\d+)?\))$/u,"primitive default must be a literal construction");
 const d=plans.match(new RegExp("void initialize_native_storage_default_"+id+"\\(void \\*storage\\) \\{([^]*?)\\n\\}","u"));assert.ok(d);assert.equal(d[1].trim(),`::new (storage) decltype(${expression})(${expression});`,kind+" default cannot add a hook");}
const core=read("native/jsbradge_runtime/core/jsbradge_native_method_kernel.cpp"),nativeCall=core.match(/^bool jsbradge_invoke_prepared_native_method\([^]*?^\}/mu)[0];
assert.match(nativeCall,/jsbradge_call_engine_typed_raw_ptrcall\(\s*plan.engine_method, jsbradge_validated_engine_object\(validated.receiver\),/u);
assert.match(nativeCall,/error = JsBradgeTypedError::JSB_TYPE_MISMATCH;\s*return false;\s*\}\s*return true;\s*\}$/u,"no receiver/slot access is allowed after the reentrant native boundary");
const completed=take(source),afterNative=completed.slice(completed.indexOf("  if (!jsbradge_invoke_prepared_native_method("));
assert.ok(afterNative.indexOf("refresh_v8_typed_node_tokens_after_native_call<true>")<afterNative.indexOf("args.GetReturnValue()"));
const runtime=read("native/jsbradge_runtime/backends/v8/v8_runtime.cpp");assert.match(runtime,/void V8Runtime::dispose\(\) \{\s*if \(is_in_use\(\)\) \{[^]*?return;\s*\}/u,"entered isolate cannot release arena pages through dispose/reload");
console.log("Primitive保活共享路线：真实旧/新完整函数核对，原代码负控制及13项变异拒绝；无pin原lease保留，无新pin尝试（非计时）。");
console.log("68个primitive缺省初始化均为纯字面量构造；native返回后先核对captured token，再发布结果（非计时源码门）。");
if(require.main===module&&process.argv.includes("--compile"))require("./helpers/v8-call-single-admission-fixture.cjs")({scalar:true});
module.exports={take,verify};
