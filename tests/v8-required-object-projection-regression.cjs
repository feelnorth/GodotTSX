"use strict";
// 新路径自身的严格source/guard证明；旧门另经精确逆向保持，不互相代替。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),adapter=require("./helpers/v8-required-object-projection-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
require("./v8-identity-delete-regression.cjs").verify();
const root=path.resolve(__dirname,".."),read=p=>{const s=require("./helpers/v8-object-token-index-source.cjs").restore(fs.readFileSync(path.join(root,p),"utf8"),path.basename(p));return p.endsWith("v8_typed_object_arena.cpp")?require("./helpers/v8-identity-delete-source.cjs").restoreArena(s):s;},norm=s=>s.replace(/\r/g,"");
const load=()=>Object.fromEntries(adapter.baseline.rows.map(r=>[r.name,read(r.path)]));
function take(s,n){const m=s.match(new RegExp("^(?:_NO_INLINE_ )?(?:bool |void |V8DirectRequiredObjectDispatchResult )(?:V8TypedObjectArena::)?"+n+"\\([^]*?^\\}","mu"));assert.ok(m,n);return m[0];}
function verify(sources=load()){
 const old={};for(const row of adapter.baseline.rows){const s=sources[row.name];assert.equal(adapter.sha(norm(s)),row.afterNormalizedSha256,"完整新源只允许已审查差分："+row.name);old[row.name]=adapter.restore(s,row.name);assert.equal(adapter.sha(norm(old[row.name])),row.beforeNormalizedSha256,"逆向必须恢复原完整源码");
  if(s.includes("\r"))assert.equal(adapter.sha(old[row.name]),row.beforeRawSha256,"原混合换行也须逐字节恢复");
  const tokens=s=>profile(s,false).source.replace(/\/\*[^]*?\*\//gu,"").replace(/\/\/[^\n]*/gu,"").replace(/\s+/gu,"");assert.equal(tokens(s),tokens(old[row.name]),"compact完整三文件不变");}
 const a=profile(sources["v8_typed_object_arena.cpp"],true).source,b=profile(sources["v8_typed_bindings.cpp"],true).source,oa=profile(old["v8_typed_object_arena.cpp"],true).source;
 const before=take(oa,"resolve_record_pointer_fields"),after=take(a,"resolve_record_pointer_fields_to");
 const guard=s=>s.slice(s.indexOf("#if JSBRADGE_ENABLE_TEST_PROBES"),s.indexOf("  out.record = record;")).replace(/  if \(out_destination == nullptr\) return true;\n  ValidatedV8TypedReceiver &out = \*out_destination;\n/u,"");
 assert.equal(guard(after),guard(before),"canonical全部角色／阶段／动态字段／namespace谓词逐字相同");
 const oldPair=take(oa,"resolve_record_pointer_pair"),newPair=take(a,"resolve_record_pointer_pair_impl"),address=s=>s.slice(s.indexOf("  // Private callback Data"),s.indexOf("  ValidatedV8TypedReceiver first;"));
 const newAddress=address(newPair);assert.equal(newAddress.slice(0,newAddress.indexOf("  if constexpr (!ProjectOutput)")),address(oldPair),"完整context／两地址／页槽和proof顺序不变");
 assert.match(newPair,/if constexpr \(!ProjectOutput\) \{\s*if \(!resolve_record_pointer_fields_to\(/u);
 assert.equal((newPair.match(/nullptr, (first|second)_role, RecordValidationStage::TOKEN_VALIDATED/gu)||[]).length,2);
 const required=take(b,"try_v8_direct_required_object_method"),native=take(b,"invoke_v8_required_object_native_signature_impl");
 assert.match(required,/std::conditional_t<NativeSingleObject, std::nullptr_t,\s*ValidatedV8TypedReceiver>/u);
 assert.ok(!required.includes("ValidatedV8TypedReceiver raw_argument"));
 assert.ok(required.indexOf("auto *const dispatch_registry")<required.indexOf("raw_encoder(*method_data.native_plan"),"registry调用前捕获");
 assert.ok(!required.slice(required.indexOf("if (!native_dispatched)")).includes("candidate->opaque"),"native后不得从可能复用record补读");
 assert.match(native,/return jsbradge_call_engine_typed_raw_ptrcall\(\s*plan.engine_method, receiver->opaque.engine_object_ptr, native_arguments.data\(\), nullptr\);\n\}$/u,"原生调用后没有record读取／资源重排");
 assert.equal((b.match(/->admit_record_pointer_pair\(/gu)||[]).length,1,"只有已审查single-required-Object消费者");
 assert.equal((b.match(/V8TypedPairContext::CALLBACK_VALIDATED/gu)||[]).length,1,"没有扩大callback环境特权");
 return true;
}
function negativeControls(initial=load()){
 const cases=[
  ["v8_typed_object_arena.cpp","record->native_destroyed.load(std::memory_order_acquire)","false"],
  ["v8_typed_object_arena.cpp","record->opaque.owner_record != record","false"],
  ["v8_typed_object_arena.cpp","record->opaque.generation != captured_generation","false"],
  ["v8_typed_object_arena.cpp","callback_context == V8TypedPairContext::CALLBACK_VALIDATED","callback_context != V8TypedPairContext::FULL"],
  ["v8_typed_object_arena.cpp","second_captured_epoch != first_captured_epoch","false"],
  ["v8_typed_object_arena.cpp","*out_second = second;","*out_second = first;"],
  ["v8_typed_object_arena.cpp","nullptr, second_role, RecordValidationStage::TOKEN_VALIDATED","nullptr, second_role, RecordValidationStage::CALLBACK_VALIDATED"],
  ["v8_typed_object_arena.cpp","if (out_destination == nullptr) return true;","if (out_destination != nullptr) return true;"],
  ["v8_typed_object_arena.h","V8TypedPairContext callback_context = V8TypedPairContext::FULL","V8TypedPairContext callback_context = V8TypedPairContext::CALLBACK_VALIDATED"],
  ["v8_typed_bindings.cpp","argument_pin_attempt_mask |= uint32_t(1);","argument_pin_attempt_mask = 0;"],
  ["v8_typed_bindings.cpp","argument_token.arena != receiver_token.arena","false"],
  ["v8_typed_bindings.cpp","if constexpr (!NativeSingleObject)","if constexpr (true)"],
  ["v8_typed_bindings.cpp","argument->opaque.class_id, plan.spec->signature->arguments[0].class_id","argument->opaque.class_id, argument->opaque.class_id"],
  ["v8_typed_bindings.cpp","dispatch_registry->note_generated_method_dispatch();","receiver_token.candidate->opaque.registry->note_generated_method_dispatch();"],
 ];
 for(const[name,from,to]of cases){const changed=norm(initial[name]).replace(from,to);assert.notEqual(changed,norm(initial[name]),from);assert.throws(()=>verify({...initial,[name]:changed}),{code:"ERR_ASSERTION"},from);}
 return cases.length;
}
module.exports={verify,negativeControls,load,take};
if(require.main===module){verify();console.log("required-Object投影层：完整三源／compact／同一canonical谓词及"+negativeControls()+"个破坏反例通过；不是净性能结论。");if(process.argv.includes("--compile")){require("./helpers/v8-required-object-projection-fixture.cjs")();require("./helpers/v8-required-object-projection-transport-fixture.cjs")();}}
