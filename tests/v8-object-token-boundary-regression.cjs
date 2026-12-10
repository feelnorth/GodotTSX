"use strict";
const assert=require("node:assert/strict"),{load}=require("./helpers/current-v8-files.cjs"),{take}=require("./helpers/v8-indexed-callback-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
function verify(sources=load("v8_typed_object_arena.h","v8_typed_bindings.cpp","v8_typed_object_arena.cpp")){
 const h=profile(sources["v8_typed_object_arena.h"],true).source,a=profile(sources["v8_typed_object_arena.cpp"],true).source,b=profile(sources["v8_typed_bindings.cpp"],true).source;
 const token=take(h,"struct V8TypedReceiverTokenSnapshot final {");
 for(const field of ["V8TypedObjectArena *const arena","V8TypedObjectRecord *const candidate","const uint32_t runtime_epoch","const uint32_t generation"])assert.ok(token.includes(field),field);
 assert.ok(!h.includes("address_page"));assert.match(token,/private:[\s\S]*friend class V8TypedObjectArena;/);
 const capture=take(h,"bool V8TypedObjectArena::capture_record_locator(");
 assert.ok(capture.indexOf("!is_owner_thread()")<capture.indexOf("arena_runtime_id"),"拒绝外线程在任何可变session epoch读取之前");assert.ok(capture.indexOf("!is_owner_thread()")<capture.indexOf("pages[page_index]"));assert.ok(capture.indexOf("uint32_t(encoded >> 32) != arena_runtime_id")<capture.indexOf("pages[page_index]"));assert.ok(!capture.includes("opaque.generation"));assert.equal((capture.match(/Token::AddressOwned\{\}/g)||[]).length,3);
 const proof=take(h,"bool V8TypedObjectArena::prove_wrapper_token_address(");assert.ok(!proof.includes("page->")&&!proof.includes("% sizeof")&&!proof.includes("native_destroyed.load"));
 const { ordered } = require("./helpers/current-v8-files.cjs");
 const permit = "V8TypedReceiverTokenSnapshot::AddressOwned{}";
 const selfTest = take(a, "Dictionary V8TypedObjectArena::trusted_call_boundary_self_test(");
 const constructor = take(a, "V8TypedObjectRecord *V8TypedObjectArena::construct_typed_object(");
 ordered(selfTest, ["!is_owner_thread()", "!owns_record_address(record)", "!record->active", "return report;", permit]);
 // The constructor owns this freshly reserved slot before any wrapper is published.
 ordered(constructor, ["!allocation_context_valid()", "data->arena != this", "record = allocate_in_valid_context(",
   "ENGINE_ATTACHED_CONSTRUCTOR_RESERVATION", "if (record == nullptr) return nullptr;", "result != GODOTTSX_OBJECT_HOST_OK",
   "if (state.object_id == 0)", "if (ancestry_deferred)", "token{this, record, arena_runtime_id", "record->opaque.generation, " + permit]);
 assert.equal(a.split(permit).length - 1, 2, "only the checked self-test and a new arena reservation produce address qualifications");
 assert.equal((b.match(/\(void\)arena->capture_record_locator\(locator, serial, out\)/g)||[]).length,1);
 require("./v8-object-token-index-regression.cjs").verify(sources);
 for(const check of ["std::destroy_at(this);", "std::construct_at(this, value)"]) assert.ok(token.includes(check));
 assert.ok(h.includes("owner->is_owner_thread() && owner->owns_record(record)"));
 for(const check of ["write_v8_typed_object_token(isolate, receiver, record, &address_proof)","receiver_token.generation, &address_proof, &args)"]) assert.ok(b.includes(check));
 return true;
}
function negativeControls(){const initial=load("v8_typed_object_arena.h","v8_typed_bindings.cpp","v8_typed_object_arena.cpp");const cases=[
 ["v8_typed_object_arena.h","*const arena = nullptr;","*arena = nullptr;"],
 ["v8_typed_object_arena.h","*const candidate = nullptr;","*candidate = nullptr;"],
 ["v8_typed_object_arena.h","const uint32_t generation = 0;","uint32_t generation = 0;"],
 ["v8_typed_object_arena.h","const uint32_t runtime_epoch = 0;","uint32_t runtime_epoch = 0;"],
 ["v8_typed_object_arena.h","std::destroy_at(this);","// lifetime ended incorrectly"],
 ["v8_typed_object_arena.h","uint32_t(encoded >> 32) != arena_runtime_id","false"],
 ["v8_typed_object_arena.h","page_index >= pages.size()","page_index > pages.size()"],
 ["v8_typed_object_arena.h","page->owner != this","false"],
 ["v8_typed_object_arena.h","page->ordinal != page_index","false"],
 ["v8_typed_object_arena.h","(encoded & alignment_mask) != 2","false"],
 ["v8_typed_object_arena.h","if (!owns_record_address(record)) return false;","if(false)return false;"],
 ["v8_typed_object_arena.h","owner->is_owner_thread() && owner->owns_record(record)","owner->is_owner_thread()"],
 ["v8_typed_object_arena.h","proof_index >= 32","proof_index > 32"],
 ["v8_typed_object_arena.cpp","record->native_destroyed.load(std::memory_order_acquire)","false"],
 ["v8_typed_object_arena.cpp","record->opaque.generation != captured_generation","false"],
 ["v8_typed_object_arena.cpp","lock(engine_identity_mutex)","// lock removed"],
 ["v8_typed_object_arena.cpp","if (index > maximum)","if (false)"],
 ["v8_typed_bindings.cpp","prove_wrapper_token_address(argument_token, &address_proof, 1)","prove_wrapper_token_address(argument_token, &address_proof, 0)"],
 ["v8_typed_bindings.cpp","capture_record_locator(locator, serial, out)","capture_record_locator(locator, 1, out)"],
 ["v8_typed_bindings.cpp","receiver_turn_pinned = false;","argument_pin_attempt_mask = 0;"],
 ["v8_typed_bindings.cpp","write_v8_typed_object_token(isolate, receiver, record, &address_proof)","write_v8_typed_object_token(isolate, receiver, record)"],
 ["v8_typed_bindings.cpp","receiver_token.generation, &address_proof, &args)","receiver_token.generation)"],
 ];for(const[n,from,to]of cases){assert.ok(initial[n].includes(from),from);assert.throws(()=>verify({...initial,[n]:initial[n].replaceAll(from,to)}),{name:"AssertionError"},from);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();const rejected=negativeControls();console.log("Object边界：当前不可变 token、地址与生命周期校验，"+rejected+"个破坏反例拒绝；非计时。");}
