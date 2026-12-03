"use strict";
// 不计时；新形状不能在旧实现空通过，旧body／全部旧门断言保留。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const h=require("./helpers/v8-method-post-call-capture-source.cjs");
const {profile}=require("./helpers/v8-native-callback-data-source.cjs");
function verify(s){
 const old=h.restore(s,{required:true}),clean=s=>s.replace(/\/\/[^\n]*/gu,"").replace(/\s+/gu,"");
 assert.equal(clean(profile(s.replace(/^ +(?=#(?:if|else|endif))/gmu,""),false).source),clean(profile(old.replace(/^ +(?=#(?:if|else|endif))/gmu,""),false).source),"compact完整投影不变");
 return old;
}
function run(){
 const s=require("./helpers/v8-owned-value-completion-source.cjs").historicalBytes(path.resolve(__dirname,"../native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp")).toString("utf8"),old=verify(s);
 assert.throws(()=>verify(old),{code:"ERR_ASSERTION"},"旧引用捕获实现不能通过新快照门");
 let rejected=0;
 for(const capture of Object.values(h.captures))for(const replacement of["[&]",capture.replace("[&, ","[=, ")]){
  const changed=s.replace(capture+"(ScopedV8FusedPostCallContext *fused_scope)",replacement+"(ScopedV8FusedPostCallContext *fused_scope)");assert.notEqual(changed,s);assert.throws(()=>verify(changed));rejected++;
 }
 for(const[a,b]of[
  ["requires_original_args, original_args]","requires_original_args, return_value, original_args]"],
  ["[&, frame, receiver_turn_pinned, isolate, context, registry, spec]","[&, frame, receiver_turn_pinned, isolate, context, registry, spec, address_proof]"],
  ["result.pointer(), uint32_t(sizeof...(ArgumentKinds)), false, error)","result.pointer(), 0, false, error)"],
  ["return body(body_context, &fused_scope);","return body(body_context, nullptr);"],
  ["fused_scope != nullptr ? fused_scope->context() : nullptr","nullptr"]
 ]){const changed=s.replace(a,b);assert.notEqual(changed,s,a);assert.throws(()=>verify(changed),a);rejected++;}
 console.log("共享调用快照：五个完整body／原完整TU精确逆向、compact完整投影及"+rejected+"项破坏反例通过；非计时。");
}
module.exports={run,verify};if(require.main===module)run();
