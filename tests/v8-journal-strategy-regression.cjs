"use strict";
// 整TU逆向、完整compact投影、五个完整事务及破坏反例；非计时。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),h=require("./helpers/v8-journal-strategy-source.cjs");
const {profile}=require("./helpers/v8-native-callback-data-source.cjs"),root=path.resolve(__dirname,"..");
function verify(s){
 const old=h.restore(s);assert.equal(h.sha(old),h.baseline.sourceSha256,"限定五事务＋共享策略之外原完整TU字节保持");
 const clean=s=>s.replace(/\/\/[^\n]*/gu,"").replace(/\s+/gu,"");
 const compact=s=>clean(profile(s.replace(/^ +(?=#(?:if|else|endif))/gmu,""),false).source);
 assert.equal(h.sha(compact(s)),h.sha(compact(old)),"compact整TU完整投影保持");
 assert.equal((s.match(/ScopedV8FusedPostCallContext fused_scope\(/gu)||[]).length,1);
 assert.equal((s.match(/return dispatch_v8_method_post_call_strategy\(/gu)||[]).length,5);
 // 逆向不是替换不变断言：逐调用点锁住原完整准入、native和完成正文。
 for(const name of Object.keys(h.hashes)){
  const current=h.take(s,name),before=h.baseline.bodies[name];
  assert.ok(current.indexOf("return dispatch_v8_method_post_call_strategy(")>0,name);
  assert.equal((current.match(/fused_scope != nullptr \? fused_scope->context\(\) : nullptr/gu)||[]).length,1,name+" native后动态取context");
  assert.equal((before.match(/fused_scope.context\(\)/gu)||[]).length,1);
 }
 const b=h.strategy(s);assert.match(b,/_NO_INLINE_ uintptr_t dispatch_v8_fused_post_call_strategy/u);
 assert.match(b,/return body\(nullptr\);/u);assert.doesNotMatch(b,/thread_local|new |malloc\(|static .*cache|JSB_CLASS_|method_id/u);
 return old;
}
function run(){
 require("./v8-method-post-call-capture-regression.cjs").run();
 const s=require("./helpers/v8-zero-argument-completion-source.cjs").restore(fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),"utf8"),"v8_typed_bindings.cpp",true);verify(s);
 const mutations=[
 ["arena != nullptr && arena->js_turn_journal_active()","arena != nullptr"],
 ["return body(nullptr);","return body(reinterpret_cast<ScopedV8FusedPostCallContext *>(1));"],
 ["return body(body_context, &fused_scope);","return body(body_context, nullptr);"],
 ["targets.snapshots[index].has_object_token","true"],
 ["tokens = fused_tokens;","tokens = nullptr;"],
 ["ScopedV8FusedPostCallContext fused_scope(arena, tokens, token_count);","ScopedV8FusedPostCallContext fused_scope(arena, tokens, 0);"],
 ["if constexpr (std::is_void_v<Result>)","if constexpr (true)"],
 ["fused_scope != nullptr ? fused_scope->context() : nullptr","nullptr"],
 ["argument_pin_attempt_mask = 0;","argument_pin_attempt_mask = 1;"],
 ["if (!native_dispatched) {","if (false) {"],
 ["if (!refresh_v8_typed_node_tokens_after_native_call<true>(receiver_token,","if (false && !refresh_v8_typed_node_tokens_after_native_call<true>(receiver_token,"],
 ["storage.initialize_default(spec.defaults[Index - 1].initialize_storage);","storage.initialize_default(spec.defaults[0].initialize_storage);"],
 ["return V8DirectRequiredObjectDispatchResult::DISPATCHED;","return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;"],
 ];
 for(const[a,b]of mutations){const changed=s.replace(a,b);assert.notEqual(changed,s,a);assert.throws(()=>verify(changed),a);}
 console.log("journal策略分路：完整5事务／整TU精确逆向、compact投影及13项破坏反例通过；非计时。");
 if(process.argv.includes("--compile")){
  require("./helpers/v8-journal-strategy-fixture.cjs")();
  require("./helpers/v8-required-object-frontend-fixture.cjs")({journalStrategy:true});
 }
}
module.exports={verify,run};if(require.main===module)run();
