"use strict";
// 连续callback区间的完整旧/新source证明；不计时，不采样。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict"),adapter=require("./helpers/v8-pair-context-source.cjs");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const files={a:"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp",h:"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h",b:"native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"};
const hashes={a:"41f07e79cacd78ef9e031a48176c7204455699c372fa63dc3f1fef7cdc97d09b",h:"a5fb5a14dacc6cf4057638e30b4f445fcb8db0370530729780255bad73df8b40",b:"324ea2cd2fcb911f575119fb48b8e5ef37c634987b455c3e6e336bdd3a81e55e"};
const source=()=>Object.fromEntries(Object.entries(files).map(([k,p])=>[k,require("./helpers/v8-required-object-projection-source.cjs").restore(read(p),path.basename(p))]));
function verify({a,h,b}=source()){
 assert.equal(sha(adapter.restoreArena(a)),hashes.a,"完整arena只允许本包环境门差分，保留所有动态字段/回收正文");
 assert.equal(sha(adapter.restoreHeader(h)),hashes.h,"没有record字段、新缓存、容量或其它声明变化");
 assert.equal(sha(adapter.restoreBindings(b)),hashes.b,"完整TU只有封闭single-required-Object调用选择变化");
 assert.equal((b.match(/V8TypedPairContext::CALLBACK_VALIDATED/gu)||[]).length,1,"只允许一个已审查共享caller");
 assert.match(h,/V8TypedPairContext callback_context = V8TypedPairContext::FULL/u);
 const body=b.slice(b.indexOf("bool resolve_v8_single_required_object_inputs("),b.indexOf("bool resolve_v8_single_required_object_call("));
 assert.match(body,/argument_token.arena != receiver_token.arena\) return false;/u);
 assert.ok(body.indexOf("resolve_record_pointer_pair(")<body.indexOf("publish(out_receiver, argument)"));
 // 这份完整TU哈希同时锁住：注册Data的mandatory slot/epoch准入、outer
 // receiver快照、所有参数内部字段读取，以及进入此helper前无getter/Host。
 const gate=a.match(/^bool V8TypedObjectArena::callback_context_valid\([^]*?^\}/mu)[0];
 assert.match(gate,/owner && !disposed && registry != nullptr && !runtime_epoch_exhausted/u);
 assert.match(a.match(/^void \*V8TypedObjectArena::resolve_callback_slot_fields\([^]*?^\}/mu)[0],/captured_epoch != candidate->active_epoch \|\|\s*candidate->active_epoch != arena_runtime_id/u);
 return true;
}
verify();
const initial=source(),mutations=[
 ["a","callback_context == V8TypedPairContext::CALLBACK_VALIDATED","callback_context != V8TypedPairContext::FULL"],
 ["a","? generation_exhausted || first_captured_epoch != arena_runtime_id ||","? false || first_captured_epoch != arena_runtime_id ||"],
 ["a","first_captured_generation == 0 ||","false ||"],
 ["a","first_captured_generation > kV8TypedReceiverTokenMaxValue","false"],
 ["a",": !record_context_valid(first_captured_epoch, first_captured_generation)",": false"],
 ["a","second_captured_epoch != first_captured_epoch","false"],
 ["a","record->opaque.generation != captured_generation","false"],
 ["a","record->native_destroyed.load(std::memory_order_acquire)","false"],
 ["a","candidate->active_epoch != arena_runtime_id","false"],
 ["h","V8TypedPairContext::FULL","V8TypedPairContext::CALLBACK_VALIDATED"],
 ["b","argument_token.arena != receiver_token.arena","false"],
 ["b",adapter.call,"          argument, &address_proof, &pins)) return false;"],
];
for(const[k,from,to]of mutations){const changed=initial[k].replace(from,to);assert.notEqual(changed,initial[k],from);assert.throws(()=>verify({...initial,[k]:changed}),{code:"ERR_ASSERTION"},from);}
console.log("Pair callback context: 三份完整源精确逆向、唯一caller与12个破坏反例通过；不是性能结论。");
if(process.argv.includes("--compile"))require("./helpers/v8-call-single-admission-fixture.cjs")({pairContext:true});
module.exports={verify,...adapter};
