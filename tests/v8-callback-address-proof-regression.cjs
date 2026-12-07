"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");
const indexedData=require("./v8-indexed-callback-data-regression.cjs");
const b=indexedData.restoreLegacyBindings(read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp")),a=indexedData.restoreLegacyArena(read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp")),h=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),old=read("tests/fixtures/v8-callback-address-proof-baseline.cpp");
function take(s,name){const m=s.match(new RegExp("^(?:_NO_INLINE_ )?(?:bool |void \\*|void |V8DirectRequiredObjectDispatchResult )(?:V8TypedObjectArena::)?"+name+"\\([^]*?^\\}","mu"));assert.ok(m,name);return m[0];}
function verify(b,a,h){
 const proof=h.match(/^class V8TypedCallbackAddressProof \{[^]*?^\};/mu)?.[0];assert.ok(proof);
 assert.match(proof,/private:[^]*?friend class V8TypedObjectArena;[^]*?uint32_t mask = 0;/u);
 assert.match(proof,/index < 32 && \(mask & \(uint32_t\(1\) << index\)\) != 0/u);
 assert.doesNotMatch(proof,/V8TypedObjectRecord \*|V8TypedObjectArena \*|static |thread_local/u);
 assert.doesNotMatch(b,/address_proof\.(?:mask|receiver_page_)\w*\s*[|+]?=/u);
 assert.doesNotMatch(b,/(?:static|thread_local) V8TypedCallbackAddressProof/u);
 const helper=take(a,"prove_callback_record_address");
 assert.match(helper,/address_proof == nullptr \|\| proof_index >= 32 \|\| candidate == nullptr/u);
 assert.ok(helper.indexOf("std::upper_bound(")<helper.indexOf("address_proof->mask |="));
 assert.match(helper,/delta % sizeof\(V8TypedObjectRecord\) != 0 \|\|[^]*?delta \/ sizeof\(V8TypedObjectRecord\) >= range.slot_count/u);
 assert.match(helper,/receiver_page_start = range.start;[^]*?receiver_page_end = range.end;[^]*?receiver_page_slots = range.slot_count;/u);
 assert.doesNotMatch(helper,/candidate->|const RecordAddressRange \*/u);
 const pair=take(a,"resolve_record_pointer_pair");
 assert.match(pair,/saved_range = \{address_proof->receiver_page_start,[^]*?address_proof->receiver_page_end, address_proof->receiver_page_slots\}/u);
 assert.match(pair,/address_belongs_to_range\(second_address, \*first_range\)/u);
 for(const name of ["pin_record_for_js_turn","mark_js_owned_node_state_dirty_after_validated_call"]){const current=take(a,name),original=take(old,name),anchor="  V8TypedObjectRecord *record = known_record;";
  assert.equal(current.slice(current.indexOf(anchor)).replace(/\r/g,""),original.slice(original.indexOf(anchor)).replace(/\r/g,""),name+" retains complete dynamic/publication/cleanup flow");
  assert.match(current,/token.candidate != known_record/u);assert.match(current,/: owns_record_address\(known_record\)/u);
 }
 const fields=take(a,"resolve_record_pointer_fields");assert.match(fields,/opaque.generation != captured_generation/u);assert.match(fields,/native_destroyed.load\(std::memory_order_acquire\)/u);
 const registered=take(b,"decode_v8_registered_callback_data");assert.match(registered,/const v8::Local<v8::Value> value = args.Data\(\);/u);assert.match(registered,/#if GODOTTSX_NATIVE_CALL_SPEED[^]*?resolve_trusted_callback_slot\([^]*?#else[^]*?decode_v8_callback_data\(/u);
 assert.match(take(b,"decode_v8_callback_data"),/resolve_callback_slot\(/u);
 const ordinary=take(b,"try_v8_direct_required_object_method");
 assert.match(ordinary,/static_assert\(GODOTTSX_TYPED_MAX_ARGS \+ 1 <= 32\);/u);
 assert.match(ordinary,/^  V8TypedCallbackAddressProof address_proof;$/mu);
 assert.doesNotMatch(ordinary,/(?:static|thread_local) V8TypedCallbackAddressProof|direct_argument_tokens\[index\]\s*=/u);
 const qualifiedPhase=ordinary.slice(ordinary.indexOf("V8TypedCallbackAddressProof address_proof;"));
 assert.doesNotMatch(qualifiedPhase,/snapshot_v8_typed_object_receiver\(|direct_argument_tokens\[[^\]]+\](?:\.(?:candidate|runtime_epoch|generation|arena))?\s*=(?!=)/u);
 assert.match(ordinary,/argument.record,\s*V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, uint32_t\(index \+ 1\)/u);
 assert.equal((ordinary.match(/V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, uint32_t\(index \+ 1\)/gu)||[]).length,4);
 assert.match(ordinary,/if \(!receiver_turn_pinned\) argument_pin_attempt_mask = 0;/u);
 const native=take(b,"v8_signature_native_method_call_impl");
 assert.match(native,/method_entry = revalidated_entry;[^]*?address_proof = V8TypedCallbackAddressProof\(\);/u);
 assert.match(native,/snapshot.object_token.arena == receiver_token.arena \? &address_proof : nullptr/u);
 assert.match(native,/uint32_t\(frame->refresh_count \+ 1\)/u);
 assert.match(native,/resolve_record_pointer_after_callback_validation\([^]*?receiver, &address_proof, 0, &receiver_turn_pinned\)/u);
 const refresh=take(b,"refresh_v8_typed_node_tokens_after_native_call");
 assert.match(refresh,/address_proof != nullptr && address_proof->has\(proof_index\)/u);
 assert.match(refresh,/refresh_js_owned_node_state_after_validated_call\(token, token.candidate\)/u);
 assert.match(refresh,/else if \(!token.arena->refresh_js_owned_node_state\(token\)\)/u);
 assert.doesNotMatch(a,/pages\.(?:clear|erase|resize|pop_back)\(/u);
}
verify(b,a,h);
const mutations=[
 ["h","uint32_t mask = 0;","uint32_t mask = UINT32_MAX;"],
 ["h","index < 32 &&","true &&"],
 ["a","proof_index >= 32","false"],
 ["a","delta % sizeof(V8TypedObjectRecord) != 0 ||","false ||"],
 ["a","address_proof->receiver_page_start = range.start;","address_proof->receiver_page_start = 0;"],
 ["a","address_belongs_to_range(second_address, *first_range)","false"],
 ["a","record->opaque.generation != captured_generation","false"],
 ["a","record->native_destroyed.load(std::memory_order_acquire)","false"],
 ["b","V8TypedCallbackAddressProof address_proof;","static V8TypedCallbackAddressProof address_proof;"],
 ["b","static_assert(GODOTTSX_TYPED_MAX_ARGS + 1 <= 32);","static_assert(GODOTTSX_TYPED_MAX_ARGS + 1 <= 64);"],
 ["b","V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, uint32_t(index + 1)","V8TypedResolveRole::OBJECT_ARGUMENT, &address_proof, 0"],
 ["b","if (!receiver_turn_pinned) argument_pin_attempt_mask = 0;","if (receiver_turn_pinned) argument_pin_attempt_mask = 0;"],
 ["b","address_proof = V8TypedCallbackAddressProof();","// missing phase reset"],
 ["b","snapshot.object_token.arena == receiver_token.arena ? &address_proof : nullptr","&address_proof"],
 ["b","uint32_t(frame->refresh_count + 1)","uint32_t(0)"],
 ["b","address_proof != nullptr && address_proof->has(proof_index)","address_proof != nullptr"],
 ["b","else if (!token.arena->refresh_js_owned_node_state(token))","else if (false)"],
 ["b","V8TypedCallbackAddressProof address_proof;\n  // Only records", "V8TypedCallbackAddressProof address_proof;\n  direct_argument_tokens[0] = receiver_token;\n  // Only records"],
 ["b","V8TypedCallbackAddressProof address_proof;\n  // Only records", "V8TypedCallbackAddressProof address_proof;\n  direct_argument_tokens[0].generation = 1;\n  // Only records"],
];
for(const [file,from,to]of mutations){const original={b,a,h}[file];
 const fragment=file==="a"&&/record->/.test(from)?take(original,"resolve_record_pointer_fields"):original;
 const changed=original.replace(fragment,fragment.replace(from,to));assert.notEqual(changed,original,from);assert.throws(()=>verify(file==="b"?changed:b,file==="a"?changed:a,file==="h"?changed:h),from);}
if(process.argv.includes("--compile"))require("./helpers/v8-callback-address-proof-fixture.cjs")();
console.log("Callback-local address proof source obligations passed; 19/19 mutations rejected (non-timing).");
require("./v8-wrapper-publication-regression.cjs");
require("./v8-call-single-admission-regression.cjs");
