"use strict";
// 真实map/发布代码的源码义务；--compile另执行旧/新生产控制流差分。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");
const baseline=JSON.parse(read("tests/fixtures/v8-receiver-transport-control.json"));
function take(s,name){const at=s.indexOf(name);assert.ok(at>=0,name);const begin=s.lastIndexOf("\n",at)+1,open=s.indexOf("{",at);let depth=1,end=open+1;for(;end<s.length&&depth;end++){if(s[end]==="{")depth++;if(s[end]==="}")depth--;}assert.equal(depth,0);return s.slice(begin,end);}
function preprocess(s,speed){const out=[],stack=[];let active=true;for(const line of s.split("\n")){
 if(line.startsWith("#if ")){const condition=line.slice(4);assert.ok(["GODOTTSX_NATIVE_CALL_SPEED","GODOTTSX_ENABLE_TEST_PROBES","GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED"].includes(condition),condition);const selected=condition.includes("GODOTTSX_NATIVE_CALL_SPEED")?speed:true;stack.push({active,selected});active=active&&selected;
 }else if(line==="#else"){const top=stack.at(-1);assert.ok(top);active=top.active&&!top.selected;
 }else if(line==="#endif"){assert.ok(stack.length);active=stack.pop().active;}else if(active)out.push(line);
 }assert.equal(stack.length,0);return out.join("\n");}
function verify(arena,header){
 const publish=take(arena,"bool V8TypedObjectArena::publish_engine_identity_record(");
 const compact=preprocess(publish,false);
 assert.match(compact,/engine_identity_records\.lookup\([^]*?previous\.generation == identity\.generation[^]*?old_record->opaque\.generation != previous\.generation[^]*?engine_identity_records\.replace_existing\([^]*?engine_identity_records\.insert_or_assign\(/);
 const speed=preprocess(publish,true),lock=speed.indexOf("std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex)");
 assert.ok(lock>=0&&speed.indexOf("engine_identity_records.publish_if(")>lock);
 assert.doesNotMatch(speed,/engine_identity_records\.(lookup|insert_or_assign|replace_existing)\(/u);
 for(const term of ["owns_record_address(old_record)","old_record->opaque.runtime_id == previous.runtime_id","old_record->opaque.generation == previous.generation","old_record->host_object_key == publication.object_key","old_record->native_destroyed.load(std::memory_order_acquire)","PutResult::UNCHANGED","identity_map_replaced_tombstone_count += 1;"]){assert.ok(speed.includes(term),term);}
 const body=take(arena,"V8TypedObjectArena::EngineIdentityMap::publish_if(");
 assert.equal((body.match(/probe_for_publication\(key\)/gu)||[]).length,2);
 assert.ok(body.indexOf("if (!ensure_insert_capacity()) return PutResult::FAILED;")<body.lastIndexOf("target = probe_for_publication(key);"));
 assert.ok(body.includes("!replacement_allowed(slot.value, context)"));
 assert.ok(body.indexOf("!replacement_allowed(slot.value, context)")<body.indexOf("slot.value = value;"));
 assert.match(body,/live_count >= capacity - capacity \/ 4/u);
 assert.match(body,/slots\[target.index\][^]*?live_count \+= 1;/u);
 assert.match(header,/std::vector<Slot> slots;/u);assert.match(header,/mutable V8ArenaFastMutex engine_identity_mutex;/u);
 assert.doesNotMatch(body,/engine_object_host->|js_object\./u);
 return {publish,body};
}
require("./v8-identity-delete-regression.cjs").verify();
const arena=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp").replace(/\r/g, ""),header=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
verify(arena,header);
const mutations=[
 ["publication.arena->owns_record_address(old_record)","true"],
 ["old_record->opaque.runtime_id == previous.runtime_id","true"],
 ["old_record->opaque.generation == previous.generation","true"],
 ["old_record->host_object_key == publication.object_key","true"],
 ["old_record->native_destroyed.load(std::memory_order_acquire)","true"],
 ["target = probe_for_publication(key);","target = {};"],
 ["!replacement_allowed(slot.value, context)","false"],
 ["live_count += 1;","// no accounting"],
 ["live_count >= capacity - capacity / 4","false"],
 ["std::lock_guard<V8ArenaFastMutex> lock(engine_identity_mutex);","// unlocked"],
];
for(const[from,to]of mutations){let current=arena;if(from.startsWith("publication.")||from.startsWith("old_record")||from.startsWith("std::lock_guard")){
 const fn=take(arena,"bool V8TypedObjectArena::publish_engine_identity_record(");assert.ok(fn.includes(from));current=arena.replace(fn,fn.replace(from,to));
 }else if(from==="target = probe_for_publication(key);" || from==="live_count += 1;"){
 const fn=take(arena,"V8TypedObjectArena::EngineIdentityMap::publish_if(");const at=fn.lastIndexOf(from);assert.ok(at>=0);current=arena.replace(fn,fn.slice(0,at)+to+fn.slice(at+from.length));
 }else{assert.ok(current.includes(from));current=current.replace(from,to);}
 assert.throws(()=>verify(current,header),{name:"AssertionError"},from);
}
if(process.argv.includes("--compile"))require("./helpers/v8-identity-publication-fixture.cjs")({take,preprocess,baseline,arena,header});
console.log(`identity发布：compact旧完整算法、speed同锁单次探测及${mutations.length}项破坏变异通过；非计时。`);
module.exports={take,preprocess,verify};
