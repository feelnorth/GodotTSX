"use strict";
// 只允许五个不可变控制快照的捕获差分；完整正文和compact原算法不放宽。
const assert=require("node:assert/strict"),crypto=require("node:crypto");
const {take}=require("./engine-typed-host-vararg-source.cjs");
const sha=s=>crypto.createHash("sha256").update(s.replace(/\r/gu,"")).digest("hex");
const originalSha256="ccbfbcefe51d08ac5b487724cf75cf3c5eced82d380e83c128905a65aadba42a";
const captures={
 direct_v8_typed_method_to_native:"[&, isolate, context, argument_snapshots, argument_count, use_full_registry_dispatch, requires_original_args, original_args]",
 v8_typed_method_call:"[&, isolate, context, method_id, argument_count, original_args]",
 dispatch_v8_native_method_plan:"[&, isolate, context, registry, arguments, refresh_token_count]",
 v8_signature_native_method_call_impl:"[&, frame, receiver_turn_pinned, isolate, context, registry, spec]",
 try_v8_direct_required_object_method:"[&, raw_encoder, direct_validated, receiver_turn_pinned, argument_count, isolate]"
};
function restore(s,{required=false}={}){
 s=require("./v8-pair-context-source.cjs").restoreBindings(s);
 const selected=Object.values(captures).filter(c=>s.includes(c+"(ScopedV8FusedPostCallContext *fused_scope)"));
 if(selected.length===0&&!required)return s;
 assert.equal(selected.length,5,"五个快照边界必须完整出现，不能混合旧捕获");
 for(const[name,capture]of Object.entries(captures)){
  const body=take(s,name),needle=capture+"(ScopedV8FusedPostCallContext *fused_scope)";
  assert.equal(body.split(needle).length,2,name+" 唯一捕获边界");
  s=s.replace(body,body.replace(needle,"[&](ScopedV8FusedPostCallContext *fused_scope)"));
 }
 assert.equal(sha(s),originalSha256,"仅五捕获差分，原完整生产TU／错误／回收正文保持");
 return s;
}
module.exports={captures,originalSha256,sha,restore};
