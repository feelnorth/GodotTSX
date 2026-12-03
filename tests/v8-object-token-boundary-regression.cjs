"use strict";
const assert=require("node:assert/strict"),s=require("./helpers/v8-object-token-boundary-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
function verify(sources=s.load()){
 for(const r of s.baseline.rows){const raw=sources[r.name],normal=raw.replace(/\r/g,"");assert.equal(s.sha(normal),r.newNormalizedSha256,"完整接线／失败分支及资格生产者："+r.name);assert.equal(s.sha(s.restore(raw,r.name)),r.oldFullSha256,"18.69严格逆向至6974完整原字节");assert.equal(s.sha(profile(normal,false).source),r.compactFullSha256,"compact整文件不变");}
 const h=profile(sources["v8_typed_object_arena.h"],true).source,a=profile(sources["v8_typed_object_arena.cpp"],true).source,b=profile(sources["v8_typed_bindings.cpp"],true).source;
 const token=s.take(h,"struct V8TypedReceiverTokenSnapshot final {");
 for(const field of ["V8TypedObjectArena *const arena","V8TypedObjectRecord *const candidate","const uint32_t runtime_epoch","const uint32_t generation"])assert.ok(token.includes(field),field);
 assert.ok(!h.includes("address_page"));assert.match(token,/private:[\s\S]*friend class V8TypedObjectArena;/);
 const capture=s.take(h,"bool V8TypedObjectArena::capture_record_locator(");
 assert.ok(capture.indexOf("!is_owner_thread()")<capture.indexOf("arena_runtime_id"),"拒绝外线程在任何可变session epoch读取之前");assert.ok(capture.indexOf("!is_owner_thread()")<capture.indexOf("pages[page_index]"));assert.ok(capture.indexOf("uint32_t(encoded >> 32) != arena_runtime_id")<capture.indexOf("pages[page_index]"));assert.ok(!capture.includes("opaque.generation"));assert.equal((capture.match(/Token::AddressOwned\{\}/g)||[]).length,3);
 const proof=s.take(h,"bool V8TypedObjectArena::prove_wrapper_token_address(");assert.ok(!proof.includes("page->")&&!proof.includes("% sizeof")&&!proof.includes("native_destroyed.load"));
 assert.equal((a.match(/V8TypedReceiverTokenSnapshot::AddressOwned\{\}/g)||[]).length,1,"除唯一捕获外仅已检查地址的arena自测可生产私有资格");
 assert.equal((b.match(/\(void\)arena->capture_record_locator\(locator, serial, out\)/g)||[]).length,1);
 for(const marker of ["bool V8TypedObjectArena::resolve_record_pointer_fields_to(","bool V8TypedObjectArena::record_context_valid("]){assert.equal(s.take(a,marker),s.take(s.baseline.oracle.a,marker),"canonical完整不减");}
 assert.equal(s.take(h,"struct V8TypedObjectRecord {"),s.take(s.baseline.oracle.h,"struct V8TypedObjectRecord {"),"record／identity不加缓存或字段");
 return true;
}
function negativeControls(){const initial=s.load();const cases=[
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
 ["v8_typed_object_arena.cpp","std::lock_guard<std::mutex> lock(engine_identity_mutex);","// lock removed"],
 ["v8_typed_object_arena.cpp","if (index > maximum)","if (false)"],
 ["v8_typed_bindings.cpp","prove_wrapper_token_address(argument_token, &address_proof, 1)","prove_wrapper_token_address(argument_token, &address_proof, 0)"],
 ["v8_typed_bindings.cpp","capture_record_locator(locator, serial, out)","capture_record_locator(locator, 1, out)"],
 ["v8_typed_bindings.cpp","argument_pin_attempt_mask |= uint32_t(1);","argument_pin_attempt_mask = 0;"],
 ["v8_typed_bindings.cpp","write_v8_typed_object_token(isolate, receiver, record, &address_proof)","write_v8_typed_object_token(isolate, receiver, record)"],
 ["v8_typed_bindings.cpp","receiver_token.generation, &address_proof)","receiver_token.generation)"],
 ];for(const[n,from,to]of cases){assert.ok(initial[n].includes(from),from);assert.throws(()=>verify({...initial,[n]:initial[n].replace(from,to)}),{name:"AssertionError"},from);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();const rejected=negativeControls();if(process.argv.includes("--compile"))require("./helpers/v8-object-token-boundary-fixture.cjs")();console.log("Object边界：完整3源／compact／canonical保留，"+rejected+"个破坏反例拒绝；非计时。");}
