"use strict";
// 不计时；新形状不能在旧实现空通过，旧body／全部旧门断言保留。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const { definition: take } = require("./helpers/current-cpp-definition.cjs");
const captures={
 direct_v8_typed_method_to_native:"[&, isolate, context, argument_snapshots, argument_count, use_full_registry_dispatch, requires_original_args, original_args]",
 v8_typed_method_call:"[&, isolate, context, method_id, argument_count, original_args]",
 dispatch_v8_native_method_plan:"[&, isolate, context, registry, arguments, refresh_token_count]",
 v8_signature_native_method_call_impl:"[&, frame, receiver_turn_pinned, isolate, context, registry, spec]",
 try_v8_direct_required_object_method:"[&, raw_encoder, direct_validated, receiver_turn_pinned, argument_count, isolate]"
};
function verify(source) {
 const count = (source.match(/fused_scope != nullptr \? fused_scope->context\(\) : nullptr/g) || []).length;
 assert.equal(count, 7);
 for (const [name, capture] of Object.entries(captures)) {
   const definition = take(source, (name === "direct_v8_typed_method_to_native" ? "bool " : name === "try_v8_direct_required_object_method" ? "V8DirectRequiredObjectDispatchResult " : "void ") + name + "(");
   assert.equal(definition.split(capture + "(ScopedV8FusedPostCallContext *fused_scope)").length, 2, name);
   assert.match(definition, /fused_scope != nullptr \? fused_scope->context\(\) : nullptr/);
 }
 const signature = take(source, "void v8_signature_native_method_call_impl(");
 assert.ok(signature.includes("result.pointer(), uint32_t(sizeof...(ArgumentKinds)), false, error)"));
 assert.ok(source.includes("return body(body_context, &fused_scope);"));
}
function run(){
 const s=fs.readFileSync(path.resolve(__dirname,"../native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),"utf8").replace(/\r/g,"");
 verify(s);
 let rejected=0;
 for(const capture of Object.values(captures))for(const replacement of["[&]",capture.replace("[&, ","[=, ")]){
  const changed=s.replace(capture+"(ScopedV8FusedPostCallContext *fused_scope)",replacement+"(ScopedV8FusedPostCallContext *fused_scope)");assert.notEqual(changed,s);assert.throws(()=>verify(changed));rejected++;
 }
 for(const[a,b]of[
  ["requires_original_args, original_args]","requires_original_args, return_value, original_args]"],
  ["[&, frame, receiver_turn_pinned, isolate, context, registry, spec]","[&, frame, receiver_turn_pinned, isolate, context, registry, spec, address_proof]"],
  ["result.pointer(), uint32_t(sizeof...(ArgumentKinds)), false, error)","result.pointer(), 0, false, error)"],
  ["return body(body_context, &fused_scope);","return body(body_context, nullptr);"],
  ["fused_scope != nullptr ? fused_scope->context() : nullptr","nullptr"]
 ]){const changed=s.replace(a,b);assert.notEqual(changed,s,a);assert.throws(()=>verify(changed),a);rejected++;}
 console.log("共享调用快照：五个调用点的当前捕获及"+rejected+"项破坏反例通过；非计时。");
}
module.exports={run,verify,captures};if(require.main===module)run();
