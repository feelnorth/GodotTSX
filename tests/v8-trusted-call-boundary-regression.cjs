"use strict";
// 静态证明接线与源码变异，不把它当作真实 GC／并发或性能测试。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const read=p=>fs.readFileSync(path.join(__dirname,"..",p),"utf8").replace(/\r/g, "");
const bindings=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),arena=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
function body(s,mark){const start=s.indexOf(mark);assert.ok(start>=0,mark);let at=s.indexOf("{",start),depth=0,quote="",comment="";
 for(let i=at;i<s.length;++i){const c=s[i],n=s[i+1];if(comment==="line"){if(c==="\n")comment="";continue;}if(comment==="block"){if(c==="*"&&n==="/"){comment="";++i;}continue;}if(quote){if(c==="\\")++i;else if(c===quote)quote="";continue;}if(c==="/"&&n==="/"){comment="line";++i;continue;}if(c==="/"&&n==="*"){comment="block";++i;continue;}if(c==='"'||c==="'"){quote=c;continue;}if(c==="{")++depth;else if(c==="}"&&--depth===0)return s.slice(at,i+1);}assert.fail(mark+" body");}
function order(s,parts){let p=-1;for(const part of parts){p=s.indexOf(part,p+1);assert.ok(p>=0,part);}}
function verify(b,a){
 const entry=body(b,"bool snapshot_v8_native_method_entry(");
 assert.doesNotMatch(entry,/InternalFieldCount\(|->IsObject\(/);
 order(entry,["V8TypedObjectArena::from_isolate(isolate)","decode_v8_registered_direct_method_data(arena, args.Data(), &captured_epoch)"]);
 const decoder=body(b,"V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(");
 order(decoder,["decode_v8_indexed_callback_data(","GetAlignedPointerFromInternalField(1)","registered_method_callback_epoch_valid(captured_epoch)","GetAlignedPointerFromInternalField(0)"]);
 order(body(b,"v8::MaybeLocal<v8::Value> make_v8_callback_data("),["NewInstance(context)","InternalFieldCount()","SetAlignedPointerInInternalField(0","SetAlignedPointerInInternalField(1"]);
 order(body(b,"void *decode_v8_callback_data("),["!value->IsObject()","InternalFieldCount()","resolve_callback_slot("]);
 const native=body(b,"void v8_signature_native_method_call_impl(");
 order(native,["resolve_record_pointer_after_callback_validation(","decode_v8_typed_object_receiver(snapshot.object_token","godottsx_invoke_prepared_native_method(","refresh_v8_typed_node_tokens_after_native_call<true>(","receiver.record"]);
 const refresh=body(b,"bool refresh_v8_typed_node_tokens_after_native_call(");
 assert.match(refresh,/resolve_record_pointer_after_callback_validation\(/);
 assert.match(refresh,/complete_v8_object_token_after_native_call\(/);
 const completeOne=body(b,"bool complete_v8_object_token_after_native_call(");
 assert.match(completeOne,/if \(receiver\)/);
 assert.match(completeOne,/refresh_js_owned_node_state\(token\)/);
 assert.doesNotMatch(completeOne,/refresh_js_owned_node_state_after_validated_call\(token, known_receiver\)/);
 const known=body(a,"V8TypedObjectArena::refresh_js_owned_node_state_after_validated_call(");
 assert.doesNotMatch(known,/owns_record_address\(/);
 order(known,["is_owner_thread()","disposed","token.arena != this","token.candidate == nullptr","token.candidate != known_record","token.runtime_epoch != arena_runtime_id","refresh_js_owned_node_state_after_address_validation("]);
 assert.match(body(a,"V8TypedObjectArena::refresh_js_owned_node_state("),/owns_record_address\(token.candidate\)/);
 const fields=body(a,"V8TypedObjectArena::refresh_js_owned_node_state_after_address_validation(");
 order(fields,["opaque.runtime_id != token.runtime_epoch","opaque.generation != token.generation","query_and_apply_js_owned_node_state_in_valid_context("]);
 const identity=body(a,"V8TypedObjectArena::lookup_engine_identity_record(");
 assert.match(identity,/#if !GODOTTSX_NATIVE_CALL_SPEED[\s\S]*?owns_record_address\(record\)[\s\S]*?#else/);
 for(const guard of ["!record->active","record->finalization_complete","record->disposal_in_progress","record->opaque.generation != identity.generation","record->native_destroyed.load(std::memory_order_acquire)","record->opaque.engine_object_ptr != object"])
  assert.ok(identity.includes(guard),guard);
 assert.match(body(a,"V8TypedObjectArena::publish_engine_identity_record("),/!\([\s\S]*?owns_record_address\(record\)\)/);
 assert.match(body(a,"V8TypedObjectArena::resolve_record_pointer_after_callback_validation("),/address_proof != nullptr[^]*?prove_callback_record_address\(candidate, address_proof, proof_index\)[^]*?: owns_record_address\(candidate\)/);
 assert.match(body(a,"V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context("),/engine_object_host->query_binding_state\(/);
 assert.doesNotMatch(a,/pages\.(?:clear|erase|resize|pop_back)\(/);
 const runtime=read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");
 order(body(runtime,"void V8Runtime::dispose()"),["is_in_use()","v8_isolate->Dispose()","destroy_v8_typed_object_arena("]);
}
verify(bindings,arena);
const mutations=[
 ["a","V8TypedObjectArena::refresh_js_owned_node_state_after_validated_call(","token.candidate != known_record","false"],
 ["a","V8TypedObjectArena::refresh_js_owned_node_state_after_validated_call(","token.runtime_epoch != arena_runtime_id","false"],
 ["a","V8TypedObjectArena::refresh_js_owned_node_state_after_address_validation(","opaque.generation != token.generation","opaque.generation != 0"],
 ["a","V8TypedObjectArena::lookup_engine_identity_record(","record->native_destroyed.load(std::memory_order_acquire)","false"],
 ["a","V8TypedObjectArena::lookup_engine_identity_record(","record->opaque.engine_object_ptr != object","false"],
 ["a","V8TypedObjectArena::publish_engine_identity_record(","owns_record_address(record)","true"],
 ["b","v8::MaybeLocal<v8::Value> make_v8_callback_data(","InternalFieldCount()","DisabledFieldCount()"],
 ["b","bool complete_v8_object_token_after_native_call(","if (receiver)","if (false)"]
];
for(const [file,mark,from,to] of mutations){const source=file==="a"?arena:bindings,old=body(source,mark),mutated=old.replace(from,to);assert.notEqual(old,mutated);const next=source.replace(old,mutated);assert.throws(()=>verify(file==="b"?next:bindings,file==="a"?next:arena));}
console.log("V8 受信元数据／已知地址静态接线通过，8/8 源码破坏变异拒绝（非计时）。");
require("./v8-registered-method-data-regression.cjs");
