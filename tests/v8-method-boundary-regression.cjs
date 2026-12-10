"use strict";
// 只验证限定的步骤减法和必要 guards；动态行为由原 Windows 用例证明。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g, "");
require("./v8-indexed-callback-data-regression.cjs").run();
const bindingSource=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const arenaSource=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
function body(source,marker){
 const start=source.indexOf(marker);assert.ok(start>=0,"缺少 method-boundary 函数："+marker);
 const open=source.indexOf("{",start);let depth=0,quote="",comment="";
 for(let i=open;i<source.length;i++){const ch=source[i],next=source[i+1];
  if(comment==="line"){if(ch==="\n")comment="";continue;}
  if(comment==="block"){if(ch==="*"&&next==="/"){comment="";i++;}continue;}
  if(quote){if(ch==="\\")i++;else if(ch===quote)quote="";continue;}
  if(ch==="/"&&next==="/"){comment="line";i++;continue;}
  if(ch==="/"&&next==="*"){comment="block";i++;continue;}
  if(ch==='"'||ch==="'"){quote=ch;continue;}
  if(ch==="{")depth++;if(ch==="}"&&--depth===0)return source.slice(open,i+1);
 }
 assert.fail("未闭合函数："+marker);
}
function ordered(source,parts){let at=-1;for(const p of parts){at=source.indexOf(p,at+1);assert.ok(at>=0,"缺少／错序："+p);}}
function validate(bindings,arena){
 const native=body(bindings,"void v8_signature_native_method_call_impl(");
 ordered(native,["snapshot_v8_typed_object_receiver(","V8NativeMethodEntryView method_entry", "snapshot_v8_native_method_entry(","frame->initialize(args", "if (frame && frame->reentered)","snapshot_v8_native_method_entry(","resolve_record_pointer_after_callback_validation(","godottsx_invoke_prepared_native_method(","refresh_v8_typed_node_tokens_after_native_call<true>("]);
 for(const p of ["revalidated_entry.dispatch.plan != dispatch_snapshot.plan","revalidated_entry.dispatch.method != dispatch_snapshot.method","revalidated_entry.dispatch.class_id != dispatch_snapshot.class_id","revalidated_entry.arena != method_entry.arena","revalidated_entry.runtime_epoch != method_entry.runtime_epoch","receiver_token.arena != method_entry.arena","receiver_token.runtime_epoch != method_entry.runtime_epoch"])assert.ok(native.includes(p),p);
 assert.doesNotMatch(native,/snapshot_v8_direct_method_dispatch\(/);
 assert.match(native,/decode_v8_typed_object_receiver\(snapshot\.object_token/);
 const snapshot=body(bindings,"bool snapshot_v8_native_method_entry(");
 ordered(snapshot,["V8TypedObjectArena::from_isolate(isolate)","decode_v8_registered_direct_method_data(arena, args.Data(), &captured_epoch)","dispatch->method->native_plan == nullptr"]);
 for(const p of ["out.runtime_epoch = captured_epoch","out.arena = arena"])assert.ok(snapshot.includes(p),p);
 assert.doesNotMatch(snapshot,/resolve_callback_slot\(|callback_slot_membership/);
 const registeredDecoder=body(bindings,"V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(");
 ordered(registeredDecoder,["decode_v8_indexed_callback_data(","V8CallbackTokenKind::DIRECT_METHOD_DISPATCH","V8CallbackSlotRole::METHOD","GetAlignedPointerFromInternalField(1)","registered_method_callback_epoch_valid(captured_epoch)","GetAlignedPointerFromInternalField(0)"]);
 assert.doesNotMatch(registeredDecoder,/resolve_callback_slot\(|callback_slot_membership/);
 const region=bindings.slice(bindings.indexOf("struct V8NativeMethodEntryView"),bindings.indexOf("#include \"../../generated/godot_v8_native_method_entries.inc\""));
 assert.ok(region.includes("bool snapshot_v8_native_method_entry("));
 assert.ok(bindings.lastIndexOf("#if GODOTTSX_NATIVE_CALL_SPEED",bindings.indexOf("struct V8NativeMethodEntryView"))>=0);
 const receiver=body(arena,"V8TypedObjectArena::resolve_record_pointer_after_callback_validation(");
 ordered(receiver,["generation_exhausted","captured_epoch != arena_runtime_id","captured_generation == 0","captured_generation > kV8TypedReceiverTokenMaxValue","owns_record_address(candidate)","resolve_record_pointer_fields(","RecordValidationStage::TOKEN_VALIDATED"]);
 assert.doesNotMatch(receiver,/candidate->|is_owner_thread\(|record_context_valid\(/);
 ordered(body(arena,"V8TypedObjectArena::resolve_record_pointer("),["record_context_valid(","std::upper_bound(","resolve_record_pointer_fields("]);
 ordered(body(arena,"V8TypedObjectArena::resolve_callback_slot("),["callback_context_valid(","callback_slot_membership.find(","resolve_callback_slot_fields("]);
 const setter=body(bindings,"V8TypedObjectArena::set_js_owned_node_attached_on_owner_thread(");
 ordered(setter,["#if !GODOTTSX_NATIVE_CALL_SPEED","is_owner_thread()","owns_record(record)","#endif","!record->active","record->finalization_complete","V8TypedObjectOwnership::JS_OWNED_OBJECT","!record->node_compatible","record->native_destroyed.load(","record->node_attached == attached"]);
 const query=body(arena,"V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context(");
 ordered(query,["native_destroyed.load(","engine_object_host->query_binding_state(","result != GODOTTSX_OBJECT_HOST_OK","set_js_owned_node_attached_on_owner_thread("]);
 for(const [marker, expectedCount] of [
   ["V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context(", 2],
   ["V8TypedObjectArena::retire_attached_node_journal_entries_on_pressure(", 1],
   ["V8TypedObjectArena::project_js_owned_node_state_from_native_after_validated_call(", 1],
   ["V8TypedObjectArena::apply_js_owned_node_state_after_fused_query(", 1],
   ["V8TypedObjectArena::refresh_js_owned_node_states_at_safepoint()", 2],
 ])
   assert.equal((body(arena,marker).match(/set_js_owned_node_attached_on_owner_thread\s*\(/g)||[]).length,expectedCount,marker);
 assert.equal((body(arena,"V8TypedObjectArena::validation_phase_self_test(").match(/set_js_owned_node_attached_on_owner_thread\s*\(/g)||[]).length,6);
 assert.equal((arena.match(/set_js_owned_node_attached_on_owner_thread\s*\(/g)||[]).length,13,"只允许既有生产调用点与六个 probes guard 单测。");
 const nonProbePrefix=arena.slice(0,arena.indexOf("Dictionary V8TypedObjectArena::validation_phase_self_test"));
 assert.doesNotMatch(nonProbePrefix,/set_js_owned_node_attached_on_owner_thread\s*\(/);
 const host=read("native/godottsx_engine_typed_host/engine_object_host.cpp");
 const hostQuery=body(host,"uint32_t query_binding_state(");
 assert.match(hostQuery,/object->get_instance_binding\(session, nullptr\)/);
 assert.match(hostQuery,/return write_binding_state\(object, binding_state\)/);
 assert.doesNotMatch(hostQuery,/ScriptInstance|emit_signal|run_gc|drain|memdelete|free_instance_binding/);
}
validate(bindingSource,arenaSource);
let rejected=0;
for(const [which,marker,before,after] of [
 ["bindings","V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(","registered_method_callback_epoch_valid(captured_epoch)","resolve_callback_slot(captured_epoch)"],
 ["bindings","void v8_signature_native_method_call_impl(","receiver_token.runtime_epoch != method_entry.runtime_epoch","false"],
 ["bindings","void v8_signature_native_method_call_impl(","revalidated_entry.arena != method_entry.arena","false"],
 ["arena","V8TypedObjectArena::resolve_record_pointer_after_callback_validation(","owns_record_address(candidate)","true"],
 ["arena","V8TypedObjectArena::resolve_record_pointer_after_callback_validation(","captured_generation > kV8TypedReceiverTokenMaxValue","false"],
 ["bindings","V8TypedObjectArena::set_js_owned_node_attached_on_owner_thread(","record->native_destroyed.load(std::memory_order_acquire)","false"],
 ["arena","V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context(","engine_object_host->query_binding_state(","disabled_query("],
 ]){
 const source=which==="bindings"?bindingSource:arenaSource,original=body(source,marker),changed=original.replace(before,after);
 assert.notEqual(changed,original,marker);const mutated=source.replace(original,changed);
 assert.throws(()=>validate(which==="bindings"?mutated:bindingSource,which==="arena"?mutated:arenaSource),marker);rejected++;
}
console.log("V8 speed method-boundary 结构减法与安全接线通过，"+rejected+"/7 破坏变异拒绝（非计时，不证明追平）。");
require("./v8-trusted-call-boundary-regression.cjs");
