"use strict";
// 新载体先独立审查；恢复旧真实定义仅供继承静态门核对旧义务，不冒充新代码执行。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {take,normalize}=require("./helpers/v8-indexed-callback-source.cjs");
const {profile}=require("./helpers/v8-native-callback-data-source.cjs");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const fixtureBytes=fs.readFileSync(path.join(__dirname,"fixtures/v8-indexed-callback-data-baseline.json"));
assert.equal(sha(fixtureBytes),"cd34af19e3d9cb6738212205d8cfbc7401c7095bfe564a0068c30429a2bf4491");
const baseline=JSON.parse(fixtureBytes),bp="native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",ap="native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp",hp="native/godottsx_runtime/backends/v8/v8_typed_object_arena.h";
const sources=()=>Object.fromEntries(Object.keys(baseline.files).map(p=>[p,require("./helpers/v8-method-callback-payload-source.cjs").restore(read(p),path.basename(p))]));
function order(s,parts){let at=-1;for(const part of parts){at=s.indexOf(part,at+1);assert.ok(at>=0,part);}}
function legacyFile(p,s,fullFileCheck=true){
 const pairContext=require("./helpers/v8-pair-context-source.cjs");
 s=p===bp?pairContext.restoreBindings(s):p===ap?pairContext.restoreArena(s):pairContext.restoreHeader(s);
 const immediate=require("./helpers/v8-name-immediate-copy-source.cjs");
 s=(p===bp?immediate.restoreBindings(s):p===ap?immediate.restoreArena(s):immediate.restoreHeader(s)).replace(/\r/g,"");
 const info=baseline.files[p];
 if(p===hp){
  const current=take(s,"struct V8StableCallbackSlot {")+";";assert.equal(sha(current),info.newStructSha256);
  assert.ok(s.includes(info.newDeclarations));s=s.replace(current,info.oldStruct).replace(info.newDeclarations,"");
 }else{
  for(const [m,h]of Object.entries(info.newFunctionSha256)){const current=take(s,m);assert.equal(sha(current),h,m+" new complete body");s=s.replace(current,info.oldFunctions[m]);}
  const extra=Object.entries(info.addedFunctionSha256).map(([m,h])=>{const current=take(s,m);assert.equal(sha(current),h,m+" added complete body");return current;});
  const block="#if GODOTTSX_NATIVE_CALL_SPEED\n"+extra.join("\n\n")+"\n#endif";
  assert.ok(s.includes(block+"\n\n"),"bounded added block including its two newlines");s=s.replace(block+"\n\n","");
 }
 if(fullFileCheck)assert.equal(sha(normalize(s)),info.normalizedOldSha256,p+" only this package, all other source unchanged");return s;
}
function verify(input=sources()){
 const pairContext=require("./helpers/v8-pair-context-source.cjs");
 input={...input,[bp]:pairContext.restoreBindings(input[bp]),[ap]:pairContext.restoreArena(input[ap]),[hp]:pairContext.restoreHeader(input[hp])};
 input={...input,[bp]:require("./helpers/v8-journal-strategy-source.cjs").restore(input[bp])};
 const b=input[bp],a=input[ap],h=input[hp];
 const restored=Object.fromEntries(Object.entries(input).map(([p,s])=>[p,legacyFile(p,s)]));
 // compact 的整份生产源码／布局投影不变，不仅检查新片段里的一个 else。
 for(const p of Object.keys(input)){
  const compact=s=>profile(s,false).source.replace(/\s+/gu,"");
  assert.equal(compact(input[p]),compact(restored[p]),p+" compact full projection");
 }
 const factory=profile(take(b,"v8::MaybeLocal<v8::Value> make_v8_callback_data("),true).source;
 order(factory,["activate_callback_slot(identity, payload)","encode_callback_slot_data(slot, token)","consume_callback_data_object_failure_for_test()","v8::BigInt::NewFromUnsigned(isolate, token)"]);
 assert.doesNotMatch(factory,/callback_data_template\(|NewInstance\(|SetAlignedPointerInInternalField|encode_v8_typed_receiver_uint32/);
 assert.match(factory,/tombstone_callback_slot\(slot\)/);
 const decode=take(b,"void *decode_v8_indexed_callback_data(");
 order(decode,["arena == nullptr","value.IsEmpty()","!value->IsBigInt()","Uint64Value(&lossless)","lossless ? arena->resolve_indexed_callback_slot("]);
 assert.doesNotMatch(decode,/GetInternalField|GetAlignedPointer|reinterpret_cast|args\.This\(|thread_local/);
 const resolve=take(a,"void *V8TypedObjectArena::resolve_indexed_callback_slot(");
 order(resolve,["uint32_t(token >> 32)","uint32_t(token)","!callback_context_valid(captured_epoch)","index >= callback_slots.size()","callback_slots[index].get()","candidate->slot_index != index","resolve_callback_slot_fields(","*out_captured_epoch = captured_epoch"]);
 const encode=take(a,"bool V8TypedObjectArena::encode_callback_slot_data(");
 order(encode,["callback_context_valid(arena_runtime_id)","callback_slot_membership.find(candidate)","candidate->slot_index","callback_slots[index].get() != candidate","resolve_callback_slot_fields(","uint64_t(arena_runtime_id) << 32"]);
 const activate=take(a,"V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot_with_hash(");
 order(activate,["slot->identity == identity","callback_slots.size() >= std::numeric_limits<uint32_t>::max()","new (std::nothrow) V8StableCallbackSlot(","uint32_t(callback_slots.size())","callback_slots.push_back(","callback_slot_membership.insert(","callback_slots.pop_back()"]);
 assert.equal((a.match(/callback_slots\.(?:clear|erase|resize|swap|pop_back)\(/gu)||[]).length,1,"only unpublished failure may pop the existing vector");
 assert.match(h,/const uint32_t slot_index;/);
 const native=take(b,"bool snapshot_v8_native_method_entry(");
 order(native,["decode_v8_indexed_callback_data(arena, args.Data()","V8CallbackTokenKind::DIRECT_METHOD_DISPATCH","V8CallbackSlotRole::METHOD, &captured_epoch","dispatch->method->native_plan == nullptr","out.runtime_epoch = captured_epoch"]);
 assert.doesNotMatch(native,/GetAlignedPointer|GetInternalField|As<v8::Object>/);
 const registered=profile(take(b,"void *decode_v8_registered_callback_data("),true).source;
 assert.match(registered,/args\.Data\(\), expected_kind, expected_role/);
 assert.doesNotMatch(registered,/GetAlignedPointer|InternalFieldCount|args\.This/);
 const generic=take(b,"void *decode_v8_callback_data(");
 order(generic,["value->IsBigInt()","decode_v8_indexed_callback_data(","!value->IsObject()","GetAlignedPointerFromInternalField(0)","resolve_callback_slot("]);
 const snapshot=take(b,"bool snapshot_v8_direct_method_dispatch_impl(");
 order(snapshot,["if (trusted_data ||","decode_v8_indexed_callback_data(","V8CallbackSlotRole::METHOD","dispatch->method->native_plan == nullptr","out.class_id = dispatch->class_id","return true;","callback_data->GetAlignedPointerFromInternalField(0)"]);
 const property=take(b,"bool snapshot_trusted_v8_direct_property(");
 order(property,["data->IsBigInt()","decode_v8_indexed_callback_data(","V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH, role","dispatch->properties.size() != 1","!scalar_available && !native_variant_available","out.property = property","return true;","callback_data->GetAlignedPointerFromInternalField(0)"]);
 // 保留完整旧 tuple 验证器。新索引只定位同一个 slot，不是代替存活／角色判断。
 const oldFields=take(restored[ap],"void *V8TypedObjectArena::resolve_callback_slot_fields(");
 assert.equal(take(a,"void *V8TypedObjectArena::resolve_callback_slot_fields("),oldFields);
 return {restored,files:3,allOtherProductionSourceUnchanged:true};
}
let validated;
function checked(){if(!validated){require("./v8-name-immediate-copy-regression.cjs").run();validated=verify();}return validated;}
function restoreLegacyBindings(s){const v=checked();assert.equal(s.replace(/\r/g,""),read(bp));return v.restored[bp];}
function restoreLegacyArena(s){const v=checked();assert.equal(s.replace(/\r/g,""),read(ap));return v.restored[ap];}
// 继承门的负例必须仍由该门判定。这里只锁定并还原元数据差分，
// 不要求调用方刻意破坏的无关旧代码先等于整份当前生产文件。
function restoreLegacyBindingsForInheritedChecks(s){checked();return legacyFile(bp,s.replace(/\r/g,""),false);}
function restoreLegacyBindingsRaw(s){
 assert.equal(s,fs.readFileSync(path.join(root,bp),"utf8"),"raw restoration accepts only the actual unmodified source");
 const old=restoreLegacyBindings(s),endings=JSON.parse(fs.readFileSync(path.join(__dirname,"fixtures/v8-indexed-callback-data-line-endings.json"),"utf8"));
 assert.equal(endings.rawSha256,"476261b8b697f7471949a9ad2b00da4d2063788e6892bb7965f6eebba74dfd20");
 assert.equal(sha(old),endings.lfSha256,"exact old LF bytes, not only normalized nonblank lines");
 const lines=old.split("\n"),bits=Buffer.from(endings.crlfBitsBase64,"base64");assert.equal(lines.length-1,endings.newlineCount);
 const raw=lines.map((line,i)=>i<lines.length-1&&(bits[i>>3]&(1<<(i&7)))?line+"\r":line).join("\n");
 assert.equal(sha(raw),endings.rawSha256,"original raw whole-TU oracle retains its line endings");return raw;
}
function run(){
 const original=sources();verify(original);
 const mutations=[
  [ap,"candidate->slot_index != index","false"],
  [ap,"index >= callback_slots.size()","false"],
  [ap,"!callback_context_valid(captured_epoch) || index >= callback_slots.size()","index >= callback_slots.size()"],
  [ap,"const uint32_t captured_epoch = uint32_t(token >> 32)","const uint32_t captured_epoch = uint32_t(token)"],
  [ap,"candidate, expected_kind, expected_role, captured_epoch","candidate, expected_kind, expected_role, arena_runtime_id"],
  [ap,"callback_slots.size() >= std::numeric_limits<uint32_t>::max()","false"],
  [bp,"Uint64Value(&lossless)","Uint64Value(nullptr)"],
  [bp,"return lossless ? arena->resolve_indexed_callback_slot(","return true ? arena->resolve_indexed_callback_slot("],
  [bp,"decode_v8_indexed_callback_data(arena, args.Data()","decode_v8_indexed_callback_data(arena, args.This()"],
  [bp,"V8CallbackSlotRole::METHOD, &captured_epoch","V8CallbackSlotRole::NONE, &captured_epoch"],
  [hp,"const uint32_t slot_index;","uint32_t slot_index;"],
 ];
 for(const [p,from,to]of mutations){const changed=original[p].replace(from,to);assert.notEqual(changed,original[p],from);assert.throws(()=>verify({...original,[p]:changed}),from);}
 console.log("私有callback Data：三完整生产文件限定差分／compact原投影、五类消费者及11项破坏变异通过（非计时）。");
 if(process.argv.includes("--compile"))require("./helpers/v8-indexed-callback-data-fixture.cjs")();
}
module.exports={verify,restoreLegacyBindings,restoreLegacyArena,restoreLegacyBindingsForInheritedChecks,restoreLegacyBindingsRaw,baseline,take,run};
if(require.main===module)run();
