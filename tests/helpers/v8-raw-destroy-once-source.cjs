"use strict";
// 对当前完整生产函数反向还原至固定a395源码，不以重建的伪算法作oracle。
const assert=require("node:assert/strict"),crypto=require("node:crypto");
const {profile}=require("./v8-native-callback-data-source.cjs");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const hashes={
 dispose_validated_receiver:"7e9e979b52d4779d8966305a9b123dda06184eaeecdef6354e846dfa8fa0270b",
 explicitly_destroy_validated_raw_engine_record_on_owner_thread:"c90441f73e41c9faf010337bdda246168cd9c131ac9681194f962e6dee6f9d72",
 destroy_validated_raw_engine_record_on_owner_thread:"33b8ac39995af3587fc261009406fc261fd57026938205a4692f71f18e604370",
 tombstone_host_binding_before_release:"a19a69fdf5c49afcffa4ffc054b68be33e8417c01fbf23eef66969c4d199d7bf",
 clear_published_receiver_token:"16a5e5deffc62ad4ee8d0ea75f3cfaa2caf9c924e21cd4b7dde362740a2285a9",
 v8_free_direct_typed_godot_object:"5308cdecfe2078e56c46cf5486701303304b15baa586f93eb248be6632bcb6cb",
 tombstone_v8_typed_object_token:"c50281ced657de9872f995f843e602ff2bb1c5c4b1e695cac58d522812294b48",
};
function take(s,name){
 const qualified=name.startsWith("v8_")||name.startsWith("tombstone_v8_")?name:"V8TypedObjectArena::"+name;
 let a=s.indexOf(qualified+"("),b;while(a>=0){b=s.indexOf("{",a);const e=s.indexOf(";",a);if(b>=0&&(e<0||e>b))break;a=s.indexOf(qualified+"(",a+1);}assert.ok(a>=0,name);
 const start=s.lastIndexOf("\n",a)+1;let depth=0;for(let i=b;i<s.length;i++){if(s[i]==="{")depth++;else if(s[i]==="}"&&--depth===0)return s.slice(start,i+1);}assert.fail(name);
}
const outer=String.raw`#if JSBRADGE_NATIVE_CALL_SPEED
  // Complete the raw-destroy admission before its private no-reentry handoff.
  // Keep this after the original ownership errors, especially RefCounted.
  if (record->finalization_complete ||
      record->host_object_key != reinterpret_cast<uintptr_t>(
          record->opaque.engine_object_ptr)) {
    return V8ImmediateDisposalResult::COMMIT_FAILED;
  }
#endif
`;
const explicitStage=String.raw`      true
#if JSBRADGE_NATIVE_CALL_SPEED
      , RawDestroyAdmission::EXPLICIT_RECEIVER
#endif
      );`;
const signature=String.raw`    bool explicit_destroy
#if JSBRADGE_NATIVE_CALL_SPEED
    , RawDestroyAdmission admission
#endif
    ) {`;
const preflightOpen=String.raw`#if JSBRADGE_NATIVE_CALL_SPEED
  if (admission != RawDestroyAdmission::EXPLICIT_RECEIVER) {
#endif
`;
const preflightClose=String.raw`#if JSBRADGE_NATIVE_CALL_SPEED
  } else if (!explicit_destroy ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    // Owner fields were admitted by dispose_validated_receiver, without JS,
    // Host, allocation or cleanup in between. Native death remains dynamic.
    return false;
  }
#endif
`;
const rawClear=String.raw`#if JSBRADGE_NATIVE_CALL_SPEED
  // The Host-before tombstone already revoked this exact wrapper. The only
  // restoring branch (cancel_free) returns false above, never this suffix.
#else
  clear_published_receiver_token(record);
#endif`;
const freeClear=String.raw`#if JSBRADGE_NATIVE_CALL_SPEED
  // COMMITTED includes the raw transaction's Host-before token tombstone.
  // Do not repeat wrapper invalidation after its Global has been reset.
#else
  tombstone_v8_typed_object_token(isolate, receiver);
#endif`;
function replaceOne(s,from,to){assert.equal(s.split(from).length,2,"限定差分必须恰好出现一次: "+from.slice(0,75));return s.replace(from,to);}
function restoreArena(source){source=require("./v8-object-token-index-source.cjs").restore(source,"v8_typed_object_arena.cpp");let s=source.replace(/\r/g,"");for(const[from,to]of [[outer,""],[explicitStage,"      true);"],[signature,"    bool explicit_destroy) {"],[preflightOpen,""],[preflightClose,""],[rawClear,"  clear_published_receiver_token(record);"]])s=replaceOne(s,from,to);return s;}
function restoreBindings(source){
 const block=source.includes(freeClear)?freeClear:freeClear.replace(/\n/g,"\r\n");
 return replaceOne(source,block,"  tombstone_v8_typed_object_token(isolate, receiver);");
}
function verify(bindings,arena,header){
 const b=restoreBindings(bindings).replace(/\r/g,""),a=restoreArena(arena);
 for(const[n,h]of Object.entries(hashes)){const s=n.startsWith("v8_")||n.startsWith("tombstone_v8_")?b:a;assert.equal(sha(take(s,n)),h,n+" 仅允许独立审查过的一次准入／失效差分");}
 assert.match(header,/private:[^]*?enum class RawDestroyAdmission : uint8_t \{ FULL, EXPLICIT_RECEIVER \};/u);
 assert.match(header,/, RawDestroyAdmission admission = RawDestroyAdmission::FULL/u);
 const stageAt=header.indexOf("enum class RawDestroyAdmission");
 assert.equal([...header.slice(0,stageAt).matchAll(/^\s*(private|public|protected):/gmu)].at(-1)?.[1],"private","资格必须处于实际private段");
 assert.equal((header.match(/\bRawDestroyAdmission\b/gu)||[]).length,3,"资格不进入record／arena常驻字段");
 assert.equal((arena.match(/\bRawDestroyAdmission\b/gu)||[]).length,3,"限定声明／唯一发布者／消费者闭包");
 const speed=profile(arena,true).source;
 assert.equal((speed.match(/RawDestroyAdmission::EXPLICIT_RECEIVER/gu)||[]).length,2,"仅一个生产发布者、一个消费者");
 assert.equal((speed.match(/explicitly_destroy_validated_raw_engine_record_on_owner_thread\(/gu)||[]).length,2,"只有显式receiver入口可使用该私有包装");
 assert.doesNotMatch(take(speed,"destroy_validated_raw_engine_record_on_owner_thread"),/clear_published_receiver_token\(record\)/u);
 assert.doesNotMatch(take(profile(bindings,true).source,"v8_free_direct_typed_godot_object"),/tombstone_v8_typed_object_token\(/u);
 // compact保留原义务；仅两个签名因条件参数留下的换行可归一。
 for(const n of Object.keys(hashes)){
  const binding=n.startsWith("v8_")||n.startsWith("tombstone_v8_");
  const actual=take(profile(binding?bindings:arena,false).source,n).replace("      true\n      );","      true);").replace("    bool explicit_destroy\n    ) {","    bool explicit_destroy) {");
  assert.equal(actual,take(profile(binding?b:a,false).source,n),n+" compact原完整算法");
 }
 return {bindings:b,arena:a};
}
module.exports={take,profile,sha,hashes,outer,explicitStage,signature,preflightOpen,preflightClose,rawClear,freeClear,restoreArena,restoreBindings,verify};
