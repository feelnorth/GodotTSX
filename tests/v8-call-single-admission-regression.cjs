"use strict";
// 18.41共享准入源码义务；受控差分另由--compile执行，不读取业务时钟。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");
const files={b:"native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",a:"native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp",h:"native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"};
const old=read("tests/fixtures/v8-call-admission-baseline.cpp");
function take(s,name){const m=s.match(new RegExp("^(?:_NO_INLINE_ )?(?:bool |void |V8DirectRequiredObjectDispatchResult )(?:V8TypedObjectArena::)?"+name+"\\([^]*?^\\}","mu"));assert.ok(m,name);return m[0];}
function verify(b,a,h){
  const pairContext=require("./helpers/v8-pair-context-source.cjs");
  b=pairContext.restoreBindings(b);a=pairContext.restoreArena(a);h=pairContext.restoreHeader(h);
  b=require("./helpers/v8-journal-strategy-source.cjs").restore(b);
  const fields=take(a,"resolve_record_pointer_fields");assert.equal(fields,take(old,"resolve_record_pointer_fields"),"canonical tuple/atomic/namespace acceptance stays original");
  for(const name of ["pin_record_for_js_turn","receiver_turn_pin_valid","resolve_pinned_record_after_callback_validation"])
    assert.equal(take(a,name),take(old,name),name+" keeps original public/publish/cleanup protocol");
  const record=h.match(/^struct V8TypedObjectRecord \{[^]*?^\};/mu);assert.ok(record);
  const originalRecord=old.match(/^struct V8TypedObjectRecord \{[^]*?^\};/mu)[0];
  const unusedNameGlobal="  v8::Global<v8::String> cached_node_name;\n";
  assert.equal(originalRecord.split(unusedNameGlobal).length,2);
  // 18.50 deletes only this unused payload. Keep every other field verbatim;
  // this is not permission to add state or discard a lifecycle obligation.
  assert.equal(record[0],originalRecord.replace(unusedNameGlobal,""),"no persistent state change except the reviewed unused cache deletion");
  const pin=take(a,"turn_pin_matches_admitted_record");
  assert.match(pin,/return js_turn_depth != 0 && !record->finalization_complete &&\s+record->receiver_turn_pin_queued &&\s+record->receiver_turn_pin_runtime_id == captured_epoch &&\s+record->receiver_turn_pin_generation == captured_generation;/u);
  assert.doesNotMatch(pin,/is_owner_thread\(|receiver_turn_pin_valid\(|resolve_|pin_record_for_js_turn\(|\.store\(|\.fetch_|compare_exchange|new |static |thread_local/u);
  const privatePart=h.slice(h.indexOf("private:",h.indexOf("class V8TypedObjectArena {")));
  assert.match(privatePart,/bool turn_pin_matches_admitted_record\(/u,"pin-only helper must be private");
  assert.match(h,/struct V8TypedCallPinDisposition \{\s+bool first = false;\s+bool second = false;\s*\};/u);
  const receiver=take(a,"resolve_record_pointer_after_callback_validation");
  assert.match(receiver,/if \(out_turn_pinned != nullptr\) \*out_turn_pinned = false;/u);
  assert.match(receiver,/if \(!resolve_record_pointer_fields\([^]*?RecordValidationStage::TOKEN_VALIDATED\)\) return false;\s+if \(out_turn_pinned != nullptr\) \{\s+\*out_turn_pinned = turn_pin_matches_admitted_record\(/u);
  assert.match(receiver,/generation_exhausted \|\|[^]*?captured_epoch != arena_runtime_id[^]*?captured_generation > kV8TypedReceiverTokenMaxValue[^]*?owns_record_address\(candidate\)/u);
  const pair=take(a,"resolve_record_pointer_pair"),oldPair=take(old,"resolve_record_pointer_pair");
  const core=s=>s.slice(s.indexOf("  if (!record_context_valid("),s.indexOf("  out_first = first;"));
  assert.equal(core(pair),core(oldPair),"pair context/address/same-page/field order remains verbatim");
  assert.match(pair,/if \(pin_disposition != nullptr\) \*pin_disposition = V8TypedCallPinDisposition\(\);/u);
  assert.match(pair,/out_first = first;\s+out_second = second;[^]*?pin_disposition->first = turn_pin_matches_admitted_record\(\s*first_candidate, first_captured_epoch, first_captured_generation\);\s+pin_disposition->second = turn_pin_matches_admitted_record\(\s*second_candidate, second_captured_epoch, second_captured_generation\);/u);
  const native=take(b,"v8_signature_native_method_call_impl"),oldNative=take(old,"v8_signature_native_method_call_impl");
  assert.doesNotMatch(native,/resolve_pinned_receiver_after_callback_validation\(|receiver_turn_pin_valid\(/u,"no speculative admission before or repeated pin validation after conversion");
  assert.equal((native.match(/resolve_record_pointer_after_callback_validation\(/gu)||[]).length,1);
  assert.match(native,/receiver, &address_proof, 0, &receiver_turn_pinned\)\) \{/u);
  assert.ok(native.indexOf("snapshot_v8_signature_arguments<")<native.indexOf("resolve_record_pointer_after_callback_validation("));
  assert.match(native,/if \(frame && frame->reentered\) \{[^]*?snapshot_v8_native_method_entry\(args, revalidated_entry\)[^]*?revalidated_entry.runtime_epoch != method_entry.runtime_epoch[^]*?address_proof = V8TypedCallbackAddressProof\(\);/u);
  const suffix="  std::optional<V8InvocationLease> invocation_lease;";
  assert.equal(native.slice(native.indexOf(suffix)),oldNative.slice(oldNative.indexOf(suffix)),"lease/argument admission/class/default/native/post/return suffix remains original");
  const single=take(b,"resolve_v8_single_required_object_call"),inputs=take(b,"resolve_v8_single_required_object_inputs");
  assert.match(inputs,/argument_token.arena != receiver_token.arena/u);
  assert.match(inputs,/if \(!receiver_token.arena->resolve_record_pointer_pair\([^]*?argument, &address_proof, &pins\)\) return false;/u);
  assert.match(single,/out_validated.arguments\[0\] = make_validated_v8_object\(argument\);/u);
  assert.match(inputs,/publish\(out_receiver, argument\);\s+receiver_turn_pinned = pins.first;\s+if \(receiver_turn_pinned && !pins.second\) \{[^]*?pin_record_for_js_turn\(\s*argument_token, argument.record, V8TypedResolveRole::OBJECT_ARGUMENT,\s*&address_proof, 1\);\s+argument_pin_attempt_mask \|= uint32_t\(1\);/u);
  for(const part of [single,inputs])assert.doesNotMatch(part,/resolve_pinned_|receiver_turn_pin_valid\(|class_id !=|ScopedV8Fused|refresh_|static |thread_local/u);
  // Only normalize the callback's immutable argc spelling for historical tail comparisons.
  const ordinary=take(b,"try_v8_direct_required_object_method").replace(/\bargument_count\b/g,"args.Length()"),oldOrdinary=take(old,"try_v8_direct_required_object_method");
  assert.match(ordinary,/bool single_object_admitted = false;\s+if \(args.Length\(\) == 1\) \{\s+single_object_admitted = use_native_transport\s+\? resolve_v8_single_required_object_raw_inputs\([^]*?: resolve_v8_single_required_object_call\(/u);
  assert.match(ordinary,/if \(!single_object_admitted\) \{\s+throw_typed_error\([^]*?return V8DirectRequiredObjectDispatchResult::TERMINAL;/u);
  assert.match(ordinary,/if \(!single_object_admitted\) \{\s*#endif\s+if \(!receiver_turn_pinned && !resolve_v8_direct_object_tokens\(/u);
  const legacyMarker="  // The ordinary generated callback is the hot path";
  const oldLegacy=oldOrdinary.slice(oldOrdinary.indexOf(legacyMarker),oldOrdinary.indexOf("  // Partial pin admission"));
  const newLegacy=ordinary.slice(ordinary.indexOf(legacyMarker),ordinary.indexOf("  // Partial pin admission"));
  assert.equal((newLegacy.match(/direct_validated->/gu)||[]).length,3);
  assert.equal(newLegacy.replace(/\bdirect_validated->(?=registry\b|receiver\b|arguments\b)/gu,"direct_validated."),oldLegacy+"  }\n","multi-Object partial-pin block only changes access to the same locally initialized legacy carrier");
  const tail="  if (dispatch_snapshot.class_id != direct_receiver.class_id)";
  assert.equal(ordinary.slice(ordinary.indexOf(tail),ordinary.indexOf("  bool native_dispatched;")),oldOrdinary.slice(oldOrdinary.indexOf(tail),oldOrdinary.indexOf("  if (!method_data.direct_required_object_thunk(")),"class check/tail pins/fused preparation stay original");
  const completion="  if (!refresh_v8_typed_node_tokens_after_native_call(";
  assert.equal(ordinary.slice(ordinary.indexOf(completion)),oldOrdinary.slice(oldOrdinary.indexOf(completion)),"receiver/argument completion, errors, counters and return stay original");
}
const initial=Object.fromEntries(Object.entries(files).map(([key,file])=>[key,read(file)]));
initial.b=require("./helpers/v8-pair-context-source.cjs").restoreBindings(initial.b);
verify(initial.b,initial.a,initial.h);
const mutations=[
  ["a","return js_turn_depth != 0 && !record->finalization_complete &&","return true &&"],
  ["a","record->receiver_turn_pin_runtime_id == captured_epoch &&","true &&"],
  ["a","record->receiver_turn_pin_generation == captured_generation;","true;"],
  ["a","if (out_turn_pinned != nullptr) *out_turn_pinned = false;","// missing failed-output reset"],
  ["a","RecordValidationStage::TOKEN_VALIDATED)) return false;","RecordValidationStage::TOKEN_VALIDATED)) return true;"],
  ["a","pin_disposition->first = turn_pin_matches_admitted_record(","pin_disposition->second = turn_pin_matches_admitted_record("],
  ["b","receiver, &address_proof, 0, &receiver_turn_pinned)","receiver, &address_proof, 0, nullptr)"],
  ["b","if (frame && frame->reentered)","if (false)"],
  ["b","if (argument_count == 1) {\n    single_object_admitted","if (argument_count <= 1) {\n    single_object_admitted"],
  ["b","if (!single_object_admitted) {\n      throw_typed_error(","if (false) {\n      throw_typed_error("],
  ["b","argument, &address_proof, &pins)) return false;","argument, &address_proof, &pins)) return true;"],
  ["b","if (receiver_turn_pinned && !pins.second)","if (receiver_turn_pinned)"],
  ["b","argument_pin_attempt_mask |= uint32_t(1);","// missing completed-attempt bit"],
  ["b","&address_proof, 1);","&address_proof, 0);"],
  ["h","  v8::Global<v8::Object> js_object;","  v8::Global<v8::Object> js_object;\n  v8::Global<v8::String> cached_node_name;"],
  ["h","  bool recycle_requested = false;",""],
];
for(const[key,from,to]of mutations){
  // A generated scalar's "generated_receiver" now ends in the same text.
  // Mutate the originally reviewed fixed callback, not a different caller.
  const fragment=key==="b"&&from==="receiver, &address_proof, 0, &receiver_turn_pinned)"?take(initial.b,"v8_signature_native_method_call_impl"):initial[key];
  const changed=initial[key].replace(fragment,fragment.replace(from,to));assert.notEqual(changed,initial[key],from);assert.throws(()=>verify(key==="b"?changed:initial.b,key==="a"?changed:initial.a,key==="h"?changed:initial.h),from);
}
if(process.argv.includes("--compile"))require("./helpers/v8-call-single-admission-fixture.cjs")();
console.log("共享对象一次准入：源码义务通过，原14项及2项record布局破坏变异拒绝；不计时。");
