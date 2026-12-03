"use strict";
// 只允许固定callback的限定retention差分；无正式计时或Godot启动。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),s=require("./helpers/v8-independent-call-retention-source.cjs"),b=s.baseline;
function verify(source=s.load()){
 const text=source.replace(/\r/g,"");assert.equal(s.sha(text),b.afterNormalizedSha256);assert.equal(s.sha(s.restore(source,"v8_typed_bindings.cpp",true)),b.beforeRawSha256,"8c7e整源原字节严格逆出");
 assert.equal(s.sha(require("./helpers/v8-native-callback-data-source.cjs").profile(text,false).source),b.compactSha256,"compact整个生产投影不变");
 for(const f of b.protectedFiles)assert.equal(s.sha(require("./helpers/v8-callback-scope-completion-source.cjs").historicalBytes(f.path)),f.sha256,"Host/GC/record/codec/存储原协议保持："+f.path);
 assert.equal(s.sha(fs.readFileSync(path.join(__dirname,"helpers/v8-independent-call-retention-fixture.cjs"))),b.fixtureSha256,"独立差分oracle冻结");
 const f=s.take(text,b.marker);assert.equal(f,b.afterBody);const end=f.indexOf("  InvocationRetention invocation_lease{};");assert.equal(f.slice(0,end),b.beforeBody.slice(0,b.beforeBody.indexOf("  InvocationRetention invocation_lease{};")),"全部getter、metadata及canonical顺序不变");
 assert.match(f,/!v8_owned_native_value_completion\(ReturnKind, ReturnOwnership\)\) return true/u);assert.match(f,/argument.has_object_token &&\s*argument.object_token.arena == receiver_token.arena &&\s*argument.object_token.candidate == receiver_token.candidate\) return true/u);
 assert.equal((f.match(/receiver_retention_required && !receiver_turn_pinned/gu)||[]).length,2);assert.match(f,/invocation_lease_count.load\(std::memory_order_relaxed\) == UINT32_MAX/u);
 const old=s.restore(text,"v8_typed_bindings.cpp");for(const marker of["class V8InvocationLease final","bool refresh_v8_typed_node_tokens_after_native_call(","bool prepare_v8_signature_arguments(","void v8_signature_native_method_call(","v8::Local<v8::Value> materialize_v8_engine_object("])assert.equal(s.take(text,marker),s.take(old,marker),"实际lease/完成/codec/identity职责不复制："+marker);
 return true;
}
function negativeControls(){const source=s.load().replace(/\r/g,""),cases=[
 ["!v8_owned_native_value_completion(ReturnKind, ReturnOwnership)) return true;","false) return true;"],
 ["argument.object_token.candidate == receiver_token.candidate) return true;","argument.object_token.candidate == receiver_token.candidate) return false;"],
 ["receiver_retention_required && !receiver_turn_pinned","!receiver_turn_pinned"],
 ["!receiver.record->active || receiver.record->finalization_complete ||","false ||"],
 ["receiver.record->invocation_lease_count.load(std::memory_order_relaxed) == UINT32_MAX","false"],
 ["revalidated_entry.runtime_epoch != method_entry.runtime_epoch","false"],
 ["dispatch_snapshot.class_id != receiver.class_id","false"],
 ["if (!receiver_still_live)","if (false)"],
 ["frame ? frame->refresh_count : 0, receiver.record, receiver_retention_required,","0, receiver.record, false,"],
 ];for(const[a,z]of cases){const m=source.replace(a,z);assert.notEqual(m,source,a);assert.throws(()=>verify(m),{name:"AssertionError"},a);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();console.log(JSON.stringify({passed:true,negativeControls:negativeControls(),protectedProductionFiles:b.protectedFiles.length,compactUnchanged:true,publicContractChanged:false,runtimeLaunched:false,timingCollected:false}));if(process.argv.includes("--compile")){const run=require("./helpers/v8-independent-call-retention-fixture.cjs");run();for(const badAlgorithm of["restore-lease","lost-alias","lost-entry-veto","lost-overflow","lost-borrowed-retention","lost-session","lost-argument"])run({badAlgorithm});}}
