"use strict";
// 新载体先独立审查；恢复旧真实定义仅供继承静态门核对旧义务，不冒充新代码执行。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {take,normalize}=require("./helpers/v8-indexed-callback-source.cjs");
const {profile}=require("./helpers/v8-native-callback-data-source.cjs");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const bp="native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",ap="native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp",hp="native/godottsx_runtime/backends/v8/v8_typed_object_arena.h";
const sources=()=>Object.fromEntries([bp,ap,hp].map(p=>[p,read(p).replace(/\r/g, "")]));
function order(s,parts){let at=-1;for(const part of parts){at=s.indexOf(part,at+1);assert.ok(at>=0,part);}}
function verify(input=sources()){
 const b=input[bp],a=input[ap],h=input[hp];
 const factory=profile(take(b,"v8::MaybeLocal<v8::Value> make_v8_callback_data("),true).source;
 order(factory,["activate_callback_slot(identity, payload)","encode_callback_slot_data(slot, token)","consume_callback_data_object_failure_for_test()","v8::BigInt::NewFromUnsigned(isolate, token)"]);
 assert.doesNotMatch(factory,/callback_data_template\(|NewInstance\(|SetAlignedPointerInInternalField|encode_v8_typed_receiver_uint32/);
 assert.match(factory,/tombstone_callback_slot\(slot\)/);
 const decode=take(b,"void *decode_v8_indexed_callback_data(");
 order(decode,["arena == nullptr","value.IsEmpty()","!value->IsBigInt()","Uint64Value(&lossless)","lossless ? arena->resolve_indexed_callback_slot("]);
 assert.doesNotMatch(decode,/GetInternalField|GetAlignedPointer|reinterpret_cast|args\.This\(|thread_local/);
 const resolve=take(a,"void *V8TypedObjectArena::resolve_indexed_callback_slot(");
 order(resolve,["uint32_t(token >> 32)","uint32_t(token)","!callback_context_valid(captured_epoch)","index >= callback_slots.size()","callback_slots[index].get()","candidate->slot_index != index","resolve_callback_slot_fields(","candidate, expected_kind, expected_role, captured_epoch","*out_captured_epoch = captured_epoch"]);
 const encode=take(a,"bool V8TypedObjectArena::encode_callback_slot_data(");
 order(encode,["callback_context_valid(arena_runtime_id)","callback_slot_membership.find(candidate)","candidate->slot_index","callback_slots[index].get() != candidate","resolve_callback_slot_fields(","uint64_t(arena_runtime_id) << 32"]);
 const activate=take(a,"V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot_with_hash(");
 order(activate,["slot->identity == identity","callback_slots.size() >= std::numeric_limits<uint32_t>::max()","new (std::nothrow) V8StableCallbackSlot(","uint32_t(callback_slots.size())","callback_slots.push_back(","callback_slot_membership.insert(","callback_slots.pop_back()"]);
 assert.equal((a.match(/callback_slots\.(?:clear|erase|resize|swap|pop_back)\(/gu)||[]).length,1,"only unpublished failure may pop the existing vector");
 assert.match(h,/const uint32_t slot_index;/);
 const native=take(b,"bool snapshot_v8_native_method_entry(");
 order(native,["decode_v8_registered_direct_method_data(arena, args.Data(), &captured_epoch)","dispatch->method->native_plan == nullptr","out.runtime_epoch = captured_epoch"]);
 assert.doesNotMatch(native,/GetAlignedPointer|GetInternalField|As<v8::Object>/);
 const registeredData=take(b,"V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(");
 assert.match(registeredData,/V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,\s*V8CallbackSlotRole::METHOD,/);
 const registered=profile(take(b,"void *decode_v8_registered_callback_data("),true).source;
 assert.match(registered,/args\.Data\(\), expected_kind, expected_role/);
 assert.doesNotMatch(registered,/GetAlignedPointer|InternalFieldCount|args\.This/);
 const generic=take(b,"void *decode_v8_callback_data(");
 order(generic,["value->IsBigInt()","decode_v8_indexed_callback_data(","!value->IsObject()","GetAlignedPointerFromInternalField(0)","resolve_callback_slot("]);
 const snapshot=take(b,"bool snapshot_v8_direct_method_dispatch_impl(");
 order(snapshot,["if (trusted_data ||","decode_v8_indexed_callback_data(","V8CallbackSlotRole::METHOD","dispatch->method->native_plan == nullptr","out.class_id = dispatch->class_id","return true;","callback_data->GetAlignedPointerFromInternalField(0)"]);
 const property=take(b,"bool snapshot_trusted_v8_direct_property(");
 order(property,["data->IsBigInt()","decode_v8_indexed_callback_data(","V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH, role","dispatch->properties.size() != 1","!scalar_available && !flat_available && !native_variant_available && !thunk_available","out.property = property","return true;","callback_data->GetAlignedPointerFromInternalField(0)"]);
 // 保留完整旧 tuple 验证器。新索引只定位同一个 slot，不是代替存活／角色判断。
 const fields=take(a,"void *V8TypedObjectArena::resolve_callback_slot_fields(");
 for (const guard of ["candidate->owner != this","candidate->identity.kind != expected_kind","candidate->identity.role != expected_role","candidate->tombstone","captured_epoch != candidate->active_epoch","candidate->active_epoch != arena_runtime_id","candidate->payload == nullptr"]) assert.ok(fields.includes(guard),guard);
 return true;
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
  [bp,"decode_v8_registered_direct_method_data(arena, args.Data()","decode_v8_registered_direct_method_data(arena, args.This()"],
  [bp,"V8CallbackSlotRole::METHOD, out_captured_epoch","V8CallbackSlotRole::NONE, out_captured_epoch"],
  [hp,"const uint32_t slot_index;","uint32_t slot_index;"],
 ];
 for(const [p,from,to]of mutations){const changed=original[p].replaceAll(from,to);assert.notEqual(changed,original[p],from);assert.throws(()=>verify({...original,[p]:changed}),assert.AssertionError,from);}
 console.log("私有callback Data：五类消费者及11项破坏变异通过（非计时）。");
}
module.exports={verify,take,run};
if(require.main===module)run();
