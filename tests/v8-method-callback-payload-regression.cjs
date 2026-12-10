"use strict";
// 普通方法移除通用slot：新算法独立证明；旧slot的错误输入和旧hash不改。
const assert=require("node:assert/strict"),{load,read}=require("./helpers/current-v8-files.cjs"),{take}=require("./helpers/v8-indexed-callback-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
function order(text,parts){let at=-1;for(const p of parts){at=text.indexOf(p,at+1);assert.ok(at>=0,p);}}
function verify(sources=load("v8_typed_bindings.cpp","v8_typed_object_arena.cpp","v8_typed_object_arena.h")){
 const b=sources["v8_typed_bindings.cpp"].replace(/\r/g,""),h=sources["v8_typed_object_arena.h"].replace(/\r/g,"");
 const factory=take(b,"v8::MaybeLocal<v8::Value> make_v8_registered_binding_callback_data(");
 order(factory,["identity.kind != V8CallbackTokenKind::DIRECT_METHOD_DISPATCH","identity.role != V8CallbackSlotRole::METHOD","!arena->is_owner_thread()","registered_method_callback_epoch_valid(arena->runtime_id())","dispatch->method->disposal_mode != GodotTSXTypedDisposalMode::NONE","identity.scope_id != dispatch->class_id","identity.member_id != dispatch->method->method_id","identity.member_name != dispatch->js_name","dispatch->method_callback_active = true;","dispatch->method_callback_active = false;","callback_data_template()","consume_callback_data_object_failure_for_test()","SetAlignedPointerInInternalField(0, dispatch)"]);
 const decode=take(b,"V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(");
 order(decode,["V8TypedObjectArena *arena","*out_captured_epoch = 0","data->IsBigInt()","decode_v8_indexed_callback_data(","data->IsObject()","InternalFieldCount()","GetAlignedPointerFromInternalField(1)","!arena->registered_method_callback_epoch_valid(captured_epoch)","GetAlignedPointerFromInternalField(0)","!dispatch->method_callback_active","*out_captured_epoch = captured_epoch"]);
 const admission=take(h,"bool registered_method_callback_epoch_valid(");assert.match(admission,/return callback_context_valid\(captured_epoch\) && captured_epoch == arena_runtime_id;/);
 assert.equal((b.match(/make_v8_registered_binding_callback_data\(/gu)||[]).length,4,"三个注册路径和定义");
 assert.equal((b.match(/decode_v8_registered_direct_method_data\(/gu)||[]).length,6,"注册的 method data 消费者和唯一定义");
 const generic=take(b,"void *decode_v8_callback_data(");assert.doesNotMatch(generic,/decode_v8_registered_direct_method_data/);assert.match(generic,/resolve_callback_slot\(/);
 const snapshot=take(b,"bool snapshot_v8_direct_method_dispatch_impl(");assert.match(snapshot,/trusted_data\s*\? decode_v8_registered_direct_method_data/);
 const native=take(b,"bool snapshot_v8_native_method_entry(");assert.ok(native.includes("out.runtime_epoch = captured_epoch;"));assert.match(native,/decode_v8_registered_direct_method_data\(arena, args\.Data\(\), &captured_epoch\)/);assert.equal((native.match(/from_isolate\(/g)||[]).length,1);
 assert.match(h,/#if GODOTTSX_NATIVE_CALL_SPEED\n  \/\/ Callback publication validity, not Object liveness or an identity cache\.\n  bool method_callback_active = false;\n#endif/);
 const a=sources["v8_typed_object_arena.cpp"];
 assert.ok(take(a,"void *V8TypedObjectArena::resolve_callback_slot_fields(").includes("candidate->active_epoch != arena_runtime_id"));
 assert.ok(require("./helpers/current-cpp-definition.cjs").definition(a,"bool V8TypedObjectArena::resolve_record_pointer_fields_to(").includes("record->native_destroyed.load(std::memory_order_acquire)"));
 for(const guard of ["if (!snapshot_v8_registered_direct_method_dispatch(args, revalidated_plan) ||","revalidated_plan.method != dispatch_snapshot.method","revalidated_plan.class_id != dispatch_snapshot.class_id"]) assert.ok(b.includes(guard),guard);
 return true;
}
function negativeControls(){const initial=load("v8_typed_bindings.cpp","v8_typed_object_arena.cpp","v8_typed_object_arena.h"),n="v8_typed_bindings.cpp",cases=[
 ["v8_typed_object_arena.h","captured_epoch == arena_runtime_id;","true;"],
 ["v8_typed_object_arena.h","return callback_context_valid(captured_epoch) &&","return true &&"],
 [n,"!dispatch->method_callback_active","false"],
 [n,"dispatch->method_callback_active = false;","dispatch->method_callback_active = true;"],
 [n,"identity.kind != V8CallbackTokenKind::DIRECT_METHOD_DISPATCH ||","false ||"],
 [n,"identity.role != V8CallbackSlotRole::METHOD || payload == nullptr","payload == nullptr"],
 [n,"dispatch->method->disposal_mode != GodotTSXTypedDisposalMode::NONE ||","false ||"],
 [n,"identity.scope_id != dispatch->class_id ||","false ||"],
 [n,"identity.member_id != dispatch->method->method_id ||","false ||"],
 [n,"identity.member_name != dispatch->js_name","false"],
 [n,"decode_v8_registered_direct_method_data(arena, args.Data(), &captured_epoch)","decode_v8_registered_direct_method_data(arena, args.This(), &captured_epoch)"],
 [n,"if (!snapshot_v8_registered_direct_method_dispatch(args, revalidated_plan) ||","if (false ||"],
 [n,"revalidated_plan.method != dispatch_snapshot.method","false"],
 [n,"revalidated_plan.class_id != dispatch_snapshot.class_id","false"],
 [n,"out.runtime_epoch = captured_epoch;","out.runtime_epoch = arena->runtime_id();"],
 ["v8_typed_object_arena.h","bool method_callback_active = false;","bool method_callback_active = true;"],
 ["v8_typed_object_arena.cpp","candidate->active_epoch != arena_runtime_id","false"],
 ["v8_typed_object_arena.cpp","record->native_destroyed.load(std::memory_order_acquire)","false"],
 ];for(const [name,from,to]of cases){assert.ok(initial[name].includes(from),from);assert.throws(()=>verify({...initial,[name]:initial[name].replaceAll(from,to)}),{name:"AssertionError"},from);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();const rejected=negativeControls();console.log("方法callback Data：完整3源、compact／旧oracle保留及"+rejected+"个破坏反例通过；非计时。");}
