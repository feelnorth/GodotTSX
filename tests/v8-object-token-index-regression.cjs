"use strict";
const assert=require("node:assert/strict"),s=require("./helpers/v8-object-token-index-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
function verify(sources=s.load()){
 for(const r of s.baseline.rows){const raw=sources[r.name],normal=raw.replace(/\r/g,"");assert.equal(s.sha(normal),r.newNormalizedSha256,"完整产品源码仅允许已审查页定位／接线："+r.name);assert.equal(s.sha(s.restore(raw,r.name)),r.oldFullSha256,"还原原字节及全部旧义务");assert.equal(s.sha(profile(normal,false).source),r.compactFullSha256,"compact完整原算法不变");}
 const h=profile(sources["v8_typed_object_arena.h"],true).source,b=profile(sources["v8_typed_bindings.cpp"],true).source;
 const old=s.baseline.oracle.h;
 assert.equal(s.take(h,"struct V8TypedObjectRecord {"),s.take(old,"struct V8TypedObjectRecord {"),"record全文不变，不新增identity缓存");
 const capture=s.take(h,"bool V8TypedObjectArena::capture_record_locator("),proof=s.take(h,"bool V8TypedObjectArena::prove_wrapper_token_address(");
 assert.ok(capture.indexOf("!is_owner_thread()")<capture.indexOf("pages[page_index]"));
 assert.ok(capture.indexOf("uint32_t(encoded >> 32) != arena_runtime_id")<capture.indexOf("pages[page_index]"));
 assert.ok(!capture.includes("opaque.generation"));
 assert.match(proof,/page->owner != this/);
 assert.ok(!proof.includes("native_destroyed"),"页资格不冒充生命状态，仍由原canonical读取");
 assert.equal((b.match(/\(void\)arena->capture_record_locator\(locator, out\)/gu)||[]).length,1,"唯一V8输入生产者");
 return true;
}
function negativeControls(){const initial=s.load();const cases=[
 ["v8_typed_object_arena.h","uint32_t(encoded >> 32) != arena_runtime_id","false"],
 ["v8_typed_object_arena.h","page_index >= pages.size()","page_index > pages.size()"],
 ["v8_typed_object_arena.h","page->owner != this","false"],
 ["v8_typed_object_arena.h","(encoded & alignment_mask) != 2","false"],
 ["v8_typed_object_arena.h","proof_index >= 32","proof_index > 32"],
 ["v8_typed_object_arena.h","const void *address_page = nullptr;","public: const void *address_page = nullptr;"],
 ["v8_typed_object_arena.cpp","record->native_destroyed.load(std::memory_order_acquire)","false"],
 ["v8_typed_object_arena.cpp","record->opaque.generation != captured_generation","false"],
 ["v8_typed_object_arena.cpp","std::lock_guard<std::mutex> lock(engine_identity_mutex);","// lock removed"],
 ["v8_typed_object_arena.cpp","if (index > maximum)","if (false)"],
 ["v8_typed_object_arena.cpp","callback_index_address_proof_count = 0;","callback_index_address_proof_count += 1;"],
 ["v8_typed_bindings.cpp","prove_wrapper_token_address(argument_token, &address_proof, 1)","prove_wrapper_token_address(argument_token, &address_proof, 0)"],
 ["v8_typed_bindings.cpp","out.generation = generation.As<v8::Uint32>()->Value();","out.generation = 1;"],
 ["v8_typed_bindings.cpp","argument_pin_attempt_mask |= uint32_t(1);","argument_pin_attempt_mask = 0;"],
 ["v8_typed_bindings.cpp","wrapper->SetAlignedPointerInInternalField(0, original_record);","wrapper->SetAlignedPointerInInternalField(0, nullptr);"],
 ];for(const[name,from,to]of cases){assert.ok(initial[name].includes(from),from);assert.throws(()=>verify({...initial,[name]:initial[name].replace(from,to)}),{name:"AssertionError"},from);}return cases.length;}
module.exports={verify,negativeControls};
if(require.main===module){verify();const rejected=negativeControls();if(process.argv.includes("--compile"))require("./helpers/v8-object-token-index-fixture.cjs")();console.log("私有Object token：完整接线／canonical／compact不减，"+rejected+"个破坏反例拒绝；不是计时或并发证明。");}
