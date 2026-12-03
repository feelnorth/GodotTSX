"use strict";
// 只锁住完整调用族减法和全部原安全边界；不采集性能或加载Godot。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),s=require("./helpers/v8-zero-argument-completion-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
const root=path.resolve(__dirname,".."),b=s.baseline;
function verify(source=s.load()){
 const text=source.replace(/\r/g,"");assert.equal(s.sha(text),b.newNormalizedSha256,"只有完整固定回调三段改变，其它生产正文逐字保持");assert.equal(s.sha(s.restore(source,"v8_typed_bindings.cpp",true)),b.rawOldSha256,"bb57原字节严格逆向");assert.equal(s.sha(profile(text,false).source),b.compactSha256,"compact整个生产投影不变");
 for(const f of b.protectedFiles)assert.equal(s.sha(require("./helpers/v8-owned-value-completion-source.cjs").historicalBytes(f.path)),f.sha256,"原record／Host边界／回收及entered-isolate合同保持："+f.path);
 const f=s.take(text,b.marker);assert.equal(f,b.after);assert.match(f,/using InvocationRetention = std::conditional_t<FrameMayBeSupplied,\s*std::optional<V8InvocationLease>, std::nullptr_t>/u);
 const completion=f.slice(f.indexOf("const bool receiver_still_live"));assert.match(completion,/resolve_record_pointer\(\s*receiver_token.candidate, receiver_token.runtime_epoch,\s*receiver_token.generation, completed_receiver/u);assert.match(completion,/!completed_receiver.record->finalization_complete/u);
 const wrapper=s.take(text,"void v8_signature_native_method_call(");assert.match(wrapper,/if constexpr \(sizeof\.\.\.\(ArgumentKinds\) == 0\) \{\s*if \(args.Length\(\) == 0\) \{\s*v8_signature_native_method_call_impl<false/u);
 assert.match(wrapper,/v8_signature_native_method_call_impl<true/u);return true;
}
function negativeControls(){const original=s.load().replace(/\r/g,""),cases=[
 ["std::optional<V8InvocationLease>, std::nullptr_t>","std::optional<V8InvocationLease>, std::optional<V8InvocationLease>>"],
 ["if constexpr (FrameMayBeSupplied) {\n  if (!receiver_turn_pinned)","if constexpr (false) {\n  if (!receiver_turn_pinned)"],
 ["receiver.record->finalization_complete ||\n       receiver.record->native_destroyed.load(std::memory_order_acquire)","false"],
 ["receiver_token.candidate, receiver_token.runtime_epoch,\n          receiver_token.generation, completed_receiver","receiver_token.candidate, receiver_token.runtime_epoch,\n          receiver_token.candidate->opaque.generation, completed_receiver"],
 ["!completed_receiver.record->finalization_complete","true"],
 ["if (!receiver_still_live)","if (false)"],
 ["return receiver_token.arena->resolve_record_pointer(","return receiver_token.arena->resolve_trusted_record_pointer("],
 ["if constexpr (!FrameMayBeSupplied)","if constexpr (true)"],
 ["if constexpr (sizeof...(ArgumentKinds) == 0)","if constexpr (true)"],
 ["if (args.Length() == 0) {\n      v8_signature_native_method_call_impl<false","if (true) {\n      v8_signature_native_method_call_impl<false"],
 ["receiver.registry,\n          receiver.engine_object_ptr, native_arguments.data()","receiver.registry,\n          nullptr, native_arguments.data()"],
 ["revalidated_entry.runtime_epoch != method_entry.runtime_epoch","false"],
 ["dispatch_snapshot.class_id != receiver.class_id","false"],
 ];for(const[a,z]of cases){const modified=original.replace(a,z);assert.notEqual(modified,original,a);assert.throws(()=>verify(modified),{name:"AssertionError"},a);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();console.log(JSON.stringify({passed:true,negativeControls:negativeControls(),compactUnchanged:true,protectedProductionFiles:7,runtimeLaunched:false,timingCollected:false}));if(process.argv.includes("--compile")){const run=require("./helpers/v8-zero-argument-completion-fixture.cjs"),beforeSource=b.before,afterSource=s.take(s.load().replace(/\r/g,""),b.marker);run({beforeSource,afterSource});for(const badAlgorithm of["lost-generation","lost-disposed","publish-dead","lost-supplied-retention","lost-entry-native-death"])run({badAlgorithm,beforeSource,afterSource});}}
