"use strict";
// 真实旧/新生产准入片段＋canonical resolver。Arena外部世界为受控替身，
// 不执行V8/Host/业务，不计时；绝不据此声称真实GC或并发证明。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function runSingleAdmissionFixture({scalar=false,pairContext=false}={}){
 const root=path.resolve(__dirname,"../.."),read=p=>{const s=fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,"");return /\/v8_typed_(?:object_arena\.(?:cpp|h)|bindings\.cpp)$/u.test(p)?require("./v8-required-object-projection-source.cjs").restore(s,path.basename(p)):s;},sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 const old=read("tests/fixtures/v8-call-admission-baseline.cpp"),arena=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),bindings=require("./v8-journal-strategy-source.cjs").restore(read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp")),header=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),registry=read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h");
 const pairAdapter=require("./v8-pair-context-source.cjs");
 const currentBindings=bindings.replace("          argument, &address_proof, &pins)) return false;",pairAdapter.call);
 const take=(s,name)=>{const m=s.match(new RegExp("^(?:_NO_INLINE_ )?(?:bool |void |GodotTSXValidatedObject |V8DirectRequiredObjectDispatchResult )(?:V8TypedObjectArena::)?"+name+"\\([^]*?^\\}","mu"));assert.ok(m,name);return m[0];};
 const type=(s,name,kind="struct")=>{const m=s.match(new RegExp("^"+kind+" "+name+"[^]*?^\\};","mu"));assert.ok(m,name);return m[0];};
 const capacity=read("native/godottsx_runtime/core/godottsx_typed_call_frame.h").match(/^static constexpr int GODOTTSX_TYPED_MAX_ARGS = \d+;/mu)[0];
 const names=["record_context_valid","owns_record_address","resolve_record_pointer_fields","resolve_record_pointer","resolve_record_pointer_pair","resolve_record_pointer_after_callback_validation","resolve_pinned_record_after_callback_validation","receiver_turn_pin_valid","pin_record_for_js_turn","prove_callback_record_address","resolve_pinned_receiver_after_callback_validation","pin_receiver_for_js_turn"];
 if(scalar)names.push("acquire_invocation_lease","acquire_invocation_lease_after_callback_validation","invocation_lease_valid","release_invocation_lease");
 const proof=type(header,"V8TypedCallbackAddressProof","class"),pinDisposition=type(header,"V8TypedCallPinDisposition");
 const fragments=[];
 function code(ns,a,b,isNew,rawEnabled=false){
  const leaseNames=["acquire_invocation_lease","acquire_invocation_lease_after_callback_validation","release_invocation_lease"];
  const functions=names.map(n=>{
   const input=!isNew&&n==="pin_receiver_for_js_turn"?read("tests/fixtures/v8-scalar-admission-baseline.cpp"):!isNew&&n.includes("invocation_lease")?read("tests/fixtures/v8-primitive-lease-baseline.cpp"):a;
   let f=take(input,n);
   if(pairContext&&n==="record_context_valid")f=f.replace("V8TypedObjectArena::record_context_valid(","V8TypedObjectArena::record_context_valid_impl(");
   if(pairContext&&n==="resolve_record_pointer_pair")f=f.replace(") const {",
       ") const {\n  pair_calls += 1;");
   return scalar&&leaseNames.includes(n)?f.replace("V8TypedObjectArena::"+n+"(","V8TypedObjectArena::"+n+"_impl("):f;
  });if(isNew)functions.push(take(a,"turn_pin_matches_admitted_record"));
  const declarations=functions.map(f=>f.slice(0,f.indexOf("{")).replace("V8TypedObjectArena::","").trim().replace("pin_record_for_js_turn(","pin_record_impl(")
    .replace(/V8TypedCallPinDisposition \*pin_disposition\b/u,"V8TypedCallPinDisposition *pin_disposition = nullptr")
    .replace(/V8TypedPairContext callback_context\b/u,"V8TypedPairContext callback_context = V8TypedPairContext::FULL")
    .replace(/bool \*out_turn_pinned\b/u,"bool *out_turn_pinned = nullptr")
    .replace(/V8TypedCallbackAddressProof \*address_proof,\s*uint32_t proof_index/u,"V8TypedCallbackAddressProof *address_proof = nullptr, uint32_t proof_index = 0")
    .replace(/V8TypedCallbackAddressProof \*address_proof\)/u,"V8TypedCallbackAddressProof *address_proof = nullptr)")+";").join("\n");
  const method=take(b,"try_v8_direct_required_object_method");
  const start=method.indexOf("  ValidatedV8TypedReceiver direct_receiver;"),end=method.indexOf("  ScopedV8FusedPostCallContext fused_scope(");assert.ok(start>=0&&end>start);
  const required=method.slice(start,end)+"\n#endif\n";
  const native=take(b,"v8_signature_native_method_call_impl"),prefix=native.slice(native.indexOf("  bool receiver_turn_pinned = false;"),native.indexOf("  std::tuple<V8NativeActualStorage"));
  const finalBegin=isNew?native.indexOf("  if (receiver_token.arena != method_entry.arena ||"):native.indexOf("  // Argument conversion above may re-enter JS.");
  const finalEnd=native.indexOf("  std::optional<V8InvocationLease> invocation_lease;");assert.ok(finalBegin>=0&&finalEnd>finalBegin);
  const fixed=native.slice(finalBegin,finalEnd);
  fragments.push({ns,required:sha(required),fixedPrefix:sha(prefix),fixedAdmission:sha(fixed),canonical:sha(functions.join("\n"))});
  const single=isNew?"template <typename Publish>\n"+take(b,"resolve_v8_single_required_object_inputs")+"\n"+
      take(b,"resolve_v8_single_required_object_call")+"\n"+
      take(b,"resolve_v8_single_required_object_raw_inputs"):"";
  return String.raw`
namespace ${ns} {
class Object; class GodotTSXTypedBindingRegistry {public: static bool is_typed_class_compatible(uint32_t a,uint32_t b){return a==b;}}; class V8TypedObjectArena; struct V8TypedObjectRecord;
using GodotTSXEngineObjectV1=void*;
static_assert(sizeof(void*)==8);
constexpr uint32_t kV8TypedReceiverTokenMaxValue=UINT32_MAX;
${capacity}
constexpr size_t GODOTTSX_RECEIVER_TURN_PIN_MAX=64;
${type(header,"V8TypedReceiverTokenSnapshot")}
${type(header,"V8TypedPairContext","enum class")}
${type(header,"ValidatedV8TypedReceiver")}
${type(header,"V8TypedResolveRole","enum class")}
${type(registry,"GodotTSXTypedMethodCallKind","enum class")}
${type(registry,"GodotTSXValidatedObject")}
${type(registry,"GodotTSXValidatedObjectCall")}
${proof}
${pinDisposition}
enum class V8TypedObjectOwnership { NAMESPACE_OBJECT,ENGINE_OWNED_OBJECT };
struct V8TypedObjectRecord {
 struct { V8TypedObjectArena *arena=nullptr; GodotTSXTypedBindingRegistry *registry=nullptr;
  uint32_t runtime_id=3,generation=7,class_id=10; V8TypedObjectRecord *owner_record=nullptr;
  Object *native_ptr=nullptr; void *engine_object_ptr=nullptr; } opaque;
 bool active=true,finalization_complete=false,receiver_turn_pin_queued=false;
 std::atomic<bool> native_destroyed{false};
 std::atomic<uint32_t> invocation_lease_count{0};
 uint32_t receiver_turn_pin_runtime_id=0,receiver_turn_pin_generation=0;
 V8TypedObjectRecord *receiver_turn_pin_previous=nullptr,*receiver_turn_pin_next=nullptr;
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
 int id=0;
};
struct PinEvent { int id; uint32_t epoch,generation; bool ok; int count; bool operator==(const PinEvent&) const=default; };
class V8TypedObjectArena {
public:
 bool owner=true,disposed=false,runtime_epoch_exhausted=false,generation_exhausted=false;
 uint32_t arena_runtime_id=3,js_turn_depth=1;
 GodotTSXTypedBindingRegistry *registry=reinterpret_cast<GodotTSXTypedBindingRegistry*>(uintptr_t(0x1000));
 enum class RecordValidationStage { FULL,CALLBACK_VALIDATED,TOKEN_VALIDATED };
 struct RecordAddressRange { uintptr_t start=0,end=0; size_t slot_count=0; };
 std::vector<RecordAddressRange> record_address_ranges;
 V8TypedObjectRecord *receiver_turn_pin_head=nullptr;
 size_t receiver_turn_pin_count=0; bool receiver_turn_pin_cleanup_needed=false;
 int lease_acquires=0,lease_releases=0;
 ${pairContext?"mutable int environment_admissions=0,pair_calls=0;":""}
 std::vector<PinEvent> pin_events; std::vector<int> recycled;
 bool is_owner_thread() const { return owner; }
 GodotTSXTypedBindingRegistry *binding_registry() const { return registry; }
 void note_node_token_validation_after_callback() const {}
 bool js_turn_journal_active() const { return owner&&!disposed&&js_turn_depth!=0; }
 void try_recycle_record_on_owner_thread(V8TypedObjectRecord *record) {
   // Controlled recycle effect, NOT Godot/V8/Host or a real native free.
   if(!record->active&&record->finalization_complete&&!record->receiver_turn_pin_queued&&record->invocation_lease_count.load()==0){
     ++record->opaque.generation;recycled.push_back(record->id);
   }
 }
 ${declarations}
 ${pairContext?String.raw`bool record_context_valid(uint32_t e,uint32_t g)const{++environment_admissions;return record_context_valid_impl(e,g);}`:""}
 ${scalar?String.raw`bool acquire_invocation_lease(V8TypedObjectRecord*r,uint32_t e,uint32_t g){++lease_acquires;return acquire_invocation_lease_impl(r,e,g);}
 bool acquire_invocation_lease_after_callback_validation(V8TypedObjectRecord*r,uint32_t e,uint32_t g){++lease_acquires;return acquire_invocation_lease_after_callback_validation_impl(r,e,g);}
 void release_invocation_lease(V8TypedObjectRecord*r)noexcept{++lease_releases;release_invocation_lease_impl(r);}`:""}
 bool pin_record_for_js_turn(const V8TypedReceiverTokenSnapshot &token,V8TypedObjectRecord *record,
     V8TypedResolveRole role,V8TypedCallbackAddressProof *proof=nullptr,uint32_t index=0){
   const auto generation=record?record->opaque.generation:0;
   bool ok=pin_record_impl(token,record,role,proof,index);
   pin_events.push_back({record?record->id:-1,token.runtime_epoch,generation,ok,int(receiver_turn_pin_count)});return ok;
 }
};
${functions.map(f=>f.replace("V8TypedObjectArena::pin_record_for_js_turn(","V8TypedObjectArena::pin_record_impl(")).join("\n")}
bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot &token,ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role=V8TypedResolveRole::RECEIVER){
 return token.arena&&token.arena->resolve_record_pointer(token.candidate,token.runtime_epoch,token.generation,out,role,nullptr,0);
}
${take(old,"make_validated_v8_object")}
${take(old,"resolve_v8_direct_object_tokens")}
${single}
enum class V8DirectRequiredObjectDispatchResult { NOT_APPLICABLE,DISPATCHED,TERMINAL };
struct Args { int count; int Length() const { return count; } };
struct World {
 V8TypedObjectArena arena,foreign;
 std::array<V8TypedObjectRecord,128> records;
 V8TypedReceiverTokenSnapshot receiver_token;
 std::array<V8TypedReceiverTokenSnapshot,16> argument_tokens;
 GodotTSXValidatedObjectCall output;
 int argument_count=1; uint32_t expected_class=10; std::string error;
 uint32_t generation_inside_native=0;bool replacement_observed=false;
 bool admitted=false,receiver_pinned=false,lease_needed=false;
 explicit World(const Scenario &s){
  arena.js_turn_depth=s.turn?1:0;arena.owner=!s.wrong_owner;arena.disposed=s.closed;
  arena.runtime_epoch_exhausted=s.epoch_exhausted;arena.generation_exhausted=s.gen_exhausted;
  for(int i=0;i<128;i++){auto&r=records[i];r.id=i;r.opaque.arena=&arena;r.opaque.registry=arena.registry;
   r.opaque.owner_record=&r;r.opaque.native_ptr=reinterpret_cast<Object*>(uintptr_t(0x2000+i*16));
   r.opaque.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x6000+i*16));}
  const auto begin=reinterpret_cast<uintptr_t>(records.data()),mid=reinterpret_cast<uintptr_t>(&records[2]);
  arena.record_address_ranges={{begin,mid,2},{mid,begin+sizeof(records),126}};
  argument_count=s.count;expected_class=s.wrong_class?11:10;
  receiver_token={&arena,&records[0],3,7};for(int i=0;i<16;i++)argument_tokens[i]={&arena,&records[s.same_page?1+i:80+i],3,7};
  auto add=[&](int id){auto&r=records[id];if(r.receiver_turn_pin_queued)return;r.receiver_turn_pin_queued=true;
   r.receiver_turn_pin_runtime_id=3;r.receiver_turn_pin_generation=7;r.receiver_turn_pin_next=arena.receiver_turn_pin_head;
   if(arena.receiver_turn_pin_head)arena.receiver_turn_pin_head->receiver_turn_pin_previous=&r;
   arena.receiver_turn_pin_head=&r;++arena.receiver_turn_pin_count;};
  if(s.receiver_pin)add(0);if(s.argument_pin)add(argument_tokens[0].candidate->id);
  for(int i=1;arena.receiver_turn_pin_count<size_t(s.capacity)&&i<128;i++)if(i!=argument_tokens[0].candidate->id)add(i);
  if(s.pin_tuple_mismatch){records[0].receiver_turn_pin_runtime_id=4;argument_tokens[0].candidate->receiver_turn_pin_generation=8;}
  if(s.dead_cleanup){auto&r=records[2];if(!r.receiver_turn_pin_queued){assert(arena.receiver_turn_pin_count<64);add(2);}
    r.active=false;r.finalization_complete=true;r.native_destroyed=true;arena.receiver_turn_pin_cleanup_needed=true;}
  if(s.bad_receiver_gen)++receiver_token.generation;
  if(s.bad_argument_gen)++argument_tokens[s.count-1].generation;
  if(s.bad_receiver_epoch)++receiver_token.runtime_epoch;
  if(s.dead_receiver)records[0].native_destroyed=true;
  if(s.dead_argument)argument_tokens[s.count-1].candidate->native_destroyed=true;
  if(s.foreign_argument)argument_tokens[s.count-1].arena=&foreign;
  if(s.foreign_record)argument_tokens[s.count-1].candidate->opaque.arena=&foreign;
  if(s.other_registry)argument_tokens[s.count-1].candidate->opaque.registry=reinterpret_cast<GodotTSXTypedBindingRegistry*>(uintptr_t(0x4000));
  if(s.namespace_receiver){records[0].ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;records[0].opaque.class_id=0;records[0].opaque.native_ptr=nullptr;records[0].opaque.engine_object_ptr=nullptr;}
  if(s.finalized_receiver)records[0].finalization_complete=true;
  if(s.null_argument)argument_tokens[0].candidate=nullptr;
  if(s.unaligned_argument)argument_tokens[0].candidate=reinterpret_cast<V8TypedObjectRecord*>(begin+1);
  if(s.outside_argument)argument_tokens[0].candidate=reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(0x300));
  if(s.alias_argument)argument_tokens[0]=receiver_token;
 }
 bool callback_admitted() const {return arena.owner&&!arena.disposed&&!arena.runtime_epoch_exhausted&&arena.registry!=nullptr;}
};
${pairContext&&isNew?String.raw`
bool public_pair(World &world,bool unknown){
 ValidatedV8TypedReceiver first,second;first.record=&world.records[0];second.record=&world.records[1];
 V8TypedCallbackAddressProof proof;V8TypedCallPinDisposition pins;pins.first=pins.second=true;
 const auto call=[&](auto...context){return world.arena.resolve_record_pointer_pair(
   &world.records[0],3,7,V8TypedResolveRole::RECEIVER,first,
   &world.records[1],3,7,V8TypedResolveRole::OBJECT_ARGUMENT,second,&proof,&pins,context...);};
 bool accepted;
 ${a.includes("V8TypedPairContext callback_context")?"if(unknown)accepted=call(static_cast<V8TypedPairContext>(255));else":"(void)unknown;"}
 accepted=call();
 if(!accepted)assert(first.record==nullptr&&second.record==nullptr&&!pins.first&&!pins.second);
 return accepted;
}
`:""}
static World *active=nullptr;
void throw_typed_error(void*,const char *code,const char*){active->error=code;}
${isNew?"template <bool NativeSingleObject>\n":""}V8DirectRequiredObjectDispatchResult required_impl(World &world){
 active=&world;if(!world.callback_admitted()){world.error="JSB_METHOD_NOT_BOUND";return V8DirectRequiredObjectDispatchResult::TERMINAL;}
 Args args{world.argument_count};const int argument_count=args.Length();const auto &receiver_token=world.receiver_token;
 const void *raw_encoder=${rawEnabled?"reinterpret_cast<const void*>(uintptr_t(1))":"nullptr"};
 auto *direct_argument_tokens=world.argument_tokens.data();void*isolate=nullptr;
 struct{uint32_t class_id;}dispatch_snapshot{world.expected_class};
${required}
 ${isNew?"if(use_native_transport){world.output.registry=direct_receiver.registry;world.output.receiver=make_validated_v8_object(direct_receiver);world.output.arguments[0]=make_validated_v8_object(raw_argument);}else world.output=*direct_validated;":"world.output=direct_validated;"}
 world.receiver_pinned=receiver_turn_pinned;world.admitted=true;
 return V8DirectRequiredObjectDispatchResult::DISPATCHED;
}
V8DirectRequiredObjectDispatchResult required(World &world){
 ${isNew?"if ("+rawEnabled+" && world.argument_count==1) return required_impl<true>(world); return required_impl<false>(world);":"return required_impl(world);"}
}
void fixed(World &world,int action){
 active=&world;if(!world.callback_admitted()){world.error="JSB_METHOD_NOT_BOUND";return;}
 const auto &receiver_token=world.receiver_token;void*isolate=nullptr;
 struct{V8TypedObjectArena*arena;uint32_t runtime_epoch;}method_entry{&world.arena,3};
${prefix}
 // Controlled conversion boundary. Slot/plan revalidation is separately
 // source-locked; no real getter, V8, reload, Host or worker executes here.
 if(action==1)world.records[0].native_destroyed=true;
 if(action==2)++world.records[0].opaque.generation;
 if(action==3)world.records[0].receiver_turn_pin_queued=false;
 if(action==4)world.records[0].receiver_turn_pin_generation=8;
 if(action==5){world.records[0].active=false;world.records[0].finalization_complete=true;}
 if(action!=0)address_proof=V8TypedCallbackAddressProof();
${fixed}
 world.output.registry=receiver.registry;world.output.receiver=make_validated_v8_object(receiver);
 world.receiver_pinned=receiver_turn_pinned;world.lease_needed=!receiver_turn_pinned;world.admitted=true;
}
${scalar?scalarPhases(isNew):""}
}
`;
 }
 function scalarPhases(isNew){
  const s=isNew?bindings:read("tests/fixtures/v8-scalar-admission-baseline.cpp");
  const scalarTake=name=>{const m=s.match(new RegExp("^(?:inline )?(?:bool |void )"+name+"\\([^]*?^\\}","mu"));assert.ok(m,name);return m[0];};
  const g=scalarTake("dispatch_v8_generated_zero_arg_scalar_callback_common"),shared=scalarTake("snapshot_v8_direct_scalar_call_admission");
  const gp=g.slice(g.indexOf("  ValidatedV8TypedReceiver generated_receiver;"),g.indexOf("  std::optional<V8InvocationLease> invocation_lease;"));
  const sp=shared.slice(shared.indexOf("  if (out.receiver_token.arena == nullptr ||"),shared.indexOf("  out.scalar = &scalar;"));
  const primitiveSource=isNew?bindings:read("tests/fixtures/v8-primitive-retention-baseline.cpp"),primitive=primitiveSource.match(/^V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call\([^]*?^\}/mu)[0];
  const pp=primitive.slice(primitive.indexOf("  ValidatedV8TypedReceiver receiver;"),primitive.indexOf("  GodotTSXNativeValidatedCall validated;"));
  const leaseClass=read("tests/fixtures/v8-primitive-lease-baseline.cpp").match(/^class V8InvocationLease final \{[^]*?^\};/mu)[0];
  const refresh=bindings.slice(bindings.indexOf("bool refresh_v8_typed_node_tokens_after_native_call("));
  const postBegin=refresh.indexOf("  if (argument_count == 0) {"),postEnd=refresh.indexOf("  V8TypedObjectArena *visited_arenas",postBegin);assert.ok(postBegin>=0&&postEnd>postBegin);
  const postWithGuardEnd=refresh.slice(postBegin,postEnd);assert.match(postWithGuardEnd,/\n#endif\s*$/u);
  const post=postWithGuardEnd.replace(/\n#endif\s*$/u,"\n");
  fragments.push({kind:"scalar",isNew,generatedAdmissionAndPin:sha(gp),sharedAdmission:sha(sp),zeroObjectCompletion:sha(post)});
  return String.raw`
enum class V8DirectScalarCallAdmissionError {NONE,RECEIVER_DISPOSED,SCALAR_METADATA_STALE};
${leaseClass}
enum V8NativePrimitiveFastCallResult {FAILED=0,COMPLETED=1};
bool primitive_retention(World&world,int action){active=&world;if(!world.callback_admitted()){world.error="JSB_METHOD_NOT_BOUND";return false;}
 auto *isolate=(void*)nullptr;const auto&receiver_token=world.receiver_token;struct{V8TypedObjectArena*arena;uint32_t runtime_epoch;}method_entry{&world.arena,3};struct{uint32_t class_id;}dispatch_snapshot{world.expected_class};
${pp}
 world.admitted=true;
 // Controlled native-return boundary, not a live JS/Host/worker.
 if(action){auto&r=world.records[0];r.active=false;r.finalization_complete=true;r.native_destroyed=true;world.arena.try_recycle_record_on_owner_thread(&r);
  if(action==2){world.arena.receiver_turn_pin_cleanup_needed=true;V8TypedReceiverTokenSnapshot other{&world.arena,&world.records[100],3,7};world.arena.pin_record_for_js_turn(other,&world.records[100],V8TypedResolveRole::RECEIVER,nullptr,0);
   world.generation_inside_native=r.opaque.generation;
   if(r.opaque.generation!=receiver_token.generation){
    // Controlled same-address/new-generation publication. This is not a live
    // allocator/native-free/GC test; it exercises the original completion guard.
    r.active=true;r.finalization_complete=false;r.native_destroyed=false;
    r.receiver_turn_pin_queued=true;r.receiver_turn_pin_runtime_id=3;r.receiver_turn_pin_generation=r.opaque.generation;world.replacement_observed=true;
   }
  }
 }
 const auto complete=[&](bool receiver_turn_pinned,bool receiver_lease_held){int argument_count=0;V8TypedCallbackAddressProof *address_proof=nullptr;
${post}
 return false;};
 const bool ok=complete(${isNew?"receiver_turn_pinned, !receiver_turn_pinned":"false, true"});if(!ok)world.error="JSB_OBJECT_DISPOSED";return ok;
}
bool scalar_generated(World&world){active=&world;auto *arena=&world.arena;void *isolate=nullptr;const auto&receiver_token=world.receiver_token;uint32_t declaring_class_id=world.expected_class;
${gp}
 world.output.registry=generated_receiver.registry;world.output.receiver=make_validated_v8_object(generated_receiver);world.receiver_pinned=receiver_turn_pinned;world.lease_needed=!receiver_turn_pinned;world.admitted=true;return true;
}
bool scalar_shared(World&world){active=&world;if(!world.callback_admitted()){world.error="JSB_METHOD_NOT_BOUND";return false;}
 struct{V8TypedReceiverTokenSnapshot receiver_token;ValidatedV8TypedReceiver receiver;V8TypedCallbackAddressProof address_proof;bool receiver_turn_pinned=false;struct{uint32_t class_id;}dispatch_snapshot;V8DirectScalarCallAdmissionError error=V8DirectScalarCallAdmissionError::NONE;}out{world.receiver_token};out.dispatch_snapshot.class_id=world.expected_class;
 const bool ok=[&]()->bool{
${sp}
 return true;}();
 if(!ok){world.error=out.error==V8DirectScalarCallAdmissionError::RECEIVER_DISPOSED?"JSB_OBJECT_DISPOSED":"JSB_METHOD_NOT_BOUND";return false;}
 world.output.registry=out.receiver.registry;world.output.receiver=make_validated_v8_object(out.receiver);world.receiver_pinned=out.receiver_turn_pinned;world.lease_needed=!out.receiver_turn_pinned;world.admitted=true;return true;
}
`;
 }
 const scenario=String.raw`
struct Scenario {
 int count=1,capacity=0;
 bool receiver_pin=false,argument_pin=false,turn=true,wrong_owner=false,closed=false,epoch_exhausted=false,gen_exhausted=false;
 bool same_page=false,wrong_class=false,pin_tuple_mismatch=false,dead_cleanup=false;
 bool bad_receiver_gen=false,bad_argument_gen=false,bad_receiver_epoch=false,dead_receiver=false,dead_argument=false;
 bool foreign_argument=false,foreign_record=false,other_registry=false,namespace_receiver=false,finalized_receiver=false;
 bool null_argument=false,unaligned_argument=false,outside_argument=false,alias_argument=false;
};
`;
 const main=String.raw`
static int required_checks=0,fixed_checks=0,cleanup_checks=0;
template<class A,class B>bool same_object(const A&a,const B&b){return a.native_ptr==reinterpret_cast<decltype(a.native_ptr)>(b.native_ptr)&&a.class_id==b.class_id&&a.resolved==b.resolved&&a.engine_object_ptr==b.engine_object_ptr&&(a.native_ptr_slot!=nullptr)==(b.native_ptr_slot!=nullptr)&&(!a.native_ptr_slot||*a.native_ptr_slot==reinterpret_cast<decltype(a.native_ptr)>(*b.native_ptr_slot));}
template<class World,class Run>static void compare_one(const Scenario&s,Run run){
 old_flow::World old(s);World now(s);auto a=old_flow::required(old);auto b=run(now);
 assert(int(a)==int(b));assert(old.error==now.error&&old.admitted==now.admitted&&old.receiver_pinned==now.receiver_pinned);
 assert(old.arena.pin_events.size()==now.arena.pin_events.size());
 for(size_t i=0;i<old.arena.pin_events.size();i++){const auto&a=old.arena.pin_events[i];const auto&b=now.arena.pin_events[i];assert(a.id==b.id&&a.epoch==b.epoch&&a.generation==b.generation&&a.ok==b.ok&&a.count==b.count);}
 assert(old.arena.recycled==now.arena.recycled&&old.arena.receiver_turn_pin_count==now.arena.receiver_turn_pin_count);
 for(int i=0;i<128;i++){const auto&a=old.records[i];const auto&b=now.records[i];assert(a.active==b.active&&a.finalization_complete==b.finalization_complete&&a.native_destroyed.load()==b.native_destroyed.load()&&a.opaque.generation==b.opaque.generation&&a.receiver_turn_pin_queued==b.receiver_turn_pin_queued&&a.receiver_turn_pin_runtime_id==b.receiver_turn_pin_runtime_id&&a.receiver_turn_pin_generation==b.receiver_turn_pin_generation);}
 if(now.admitted){assert(old.output.registry==reinterpret_cast<decltype(old.output.registry)>(now.output.registry));assert(int(old.output.method_call_kind)==int(now.output.method_call_kind));assert(same_object(old.output.receiver,now.output.receiver));for(int i=0;i<16;i++)assert(same_object(old.output.arguments[i],now.output.arguments[i]));}
 if(s.dead_cleanup)++cleanup_checks;++required_checks;
}
static void compare(const Scenario&s){
 compare_one<new_flow_legacy::World>(s,new_flow_legacy::required);
 compare_one<new_flow_raw::World>(s,new_flow_raw::required);
}
int main(){
 for(int rp=0;rp<2;rp++)for(int ap=0;ap<2;ap++)for(int capacity:{0,2,64})for(int same=0;same<2;same++){
  Scenario base;base.receiver_pin=rp;base.argument_pin=ap;base.capacity=capacity;base.same_page=same;compare(base);
  for(int kind=0;kind<22;kind++){auto s=base;switch(kind){
   case 0:s.wrong_class=true;break;case 1:s.pin_tuple_mismatch=true;break;
   case 2:s.bad_receiver_gen=true;break;case 3:s.bad_argument_gen=true;break;
   case 4:s.bad_receiver_epoch=true;break;case 5:s.dead_receiver=true;break;
   case 6:s.dead_argument=true;break;case 7:s.foreign_argument=true;break;
   case 8:s.foreign_record=true;break;case 9:s.other_registry=true;break;
   case 10:s.namespace_receiver=true;break;case 11:s.finalized_receiver=true;break;
   case 12:s.null_argument=true;break;case 13:s.unaligned_argument=true;break;
   case 14:s.outside_argument=true;break;case 15:s.alias_argument=true;break;
   case 16:s.turn=false;break;case 17:s.wrong_owner=true;break;
   case 18:s.closed=true;break;case 19:s.epoch_exhausted=true;break;
   case 20:s.gen_exhausted=true;break;case 21:s.dead_cleanup=true;s.capacity=64;s.same_page=false;break;
  }compare(s);}
 }
 // Retained multi-Object flow, including partial publication before a later
 // invalid argument. The old production body is the oracle, not a reconstruction.
 for(int count:{2,3,16})for(int rp=0;rp<2;rp++)for(int bad=0;bad<3;bad++){
  Scenario s;s.count=count;s.receiver_pin=rp;s.capacity=64;if(bad==1)s.bad_argument_gen=true;if(bad==2)s.other_registry=true;compare(s);
 }
 for(int rp=0;rp<2;rp++)for(int pinMismatch=0;pinMismatch<2;pinMismatch++)for(int action=0;action<6;action++){
  Scenario s;s.receiver_pin=rp;s.pin_tuple_mismatch=pinMismatch;old_flow::World a(s);new_flow_legacy::World b(s);new_flow_raw::World c(s);old_flow::fixed(a,action);new_flow_legacy::fixed(b,action);new_flow_raw::fixed(c,action);
  assert(a.error==b.error&&a.admitted==b.admitted&&a.receiver_pinned==b.receiver_pinned&&a.lease_needed==b.lease_needed);
  assert(a.error==c.error&&a.admitted==c.admitted&&a.receiver_pinned==c.receiver_pinned&&a.lease_needed==c.lease_needed);
  if(a.admitted){assert(same_object(a.output.receiver,b.output.receiver));assert(same_object(a.output.receiver,c.output.receiver));}fixed_checks+=2;
 }
 constexpr int shapes=2*2*3*2;
 assert(required_checks==2*(shapes*23+18));assert(fixed_checks==48);assert(cleanup_checks==2*shapes);
 std::printf("single admission: %d required-object differential cases (%d cleanup), %d fixed-signature boundaries; legacy+native transport, non-timing controlled world\n",required_checks,cleanup_checks,fixed_checks);
}
`;
 const scalarMain=String.raw`
 int scalar_checks=0;
 for(int kind=0;kind<14;kind++)for(int rp=0;rp<2;rp++)for(int capacity:{0,2,64})for(int shared=0;shared<2;shared++){
  Scenario s;s.receiver_pin=rp;s.capacity=capacity;
  switch(kind){case 1:s.bad_receiver_gen=true;break;case 2:s.bad_receiver_epoch=true;break;case 3:s.dead_receiver=true;break;case 4:s.other_registry=true;break;case 5:s.namespace_receiver=true;break;case 6:s.finalized_receiver=true;break;case 7:s.pin_tuple_mismatch=true;break;case 8:s.turn=false;break;case 9:s.closed=true;break;case 10:s.wrong_owner=true;break;case 11:s.gen_exhausted=true;break;case 12:s.wrong_class=true;break;case 13:s.dead_cleanup=true;s.capacity=64;break;}
  old_flow::World a(s);new_flow_legacy::World b(s);bool ao=shared?old_flow::scalar_shared(a):old_flow::scalar_generated(a),bo=shared?new_flow_legacy::scalar_shared(b):new_flow_legacy::scalar_generated(b);
  if(!(ao==bo&&a.admitted==b.admitted&&a.error==b.error&&a.receiver_pinned==b.receiver_pinned&&a.lease_needed==b.lease_needed))std::fprintf(stderr,"scalar mismatch kind=%d rp=%d capacity=%d shared=%d old=%d/%d/%s/%d/%d new=%d/%d/%s/%d/%d\n",kind,rp,capacity,shared,ao,a.admitted,a.error.c_str(),a.receiver_pinned,a.lease_needed,bo,b.admitted,b.error.c_str(),b.receiver_pinned,b.lease_needed);
  assert(ao==bo&&a.admitted==b.admitted&&a.error==b.error&&a.receiver_pinned==b.receiver_pinned&&a.lease_needed==b.lease_needed);
  assert(a.arena.receiver_turn_pin_count==b.arena.receiver_turn_pin_count&&a.arena.recycled==b.arena.recycled&&a.arena.pin_events.size()==b.arena.pin_events.size());
  for(size_t i=0;i<a.arena.pin_events.size();i++){const auto&x=a.arena.pin_events[i];const auto&y=b.arena.pin_events[i];assert(x.id==y.id&&x.epoch==y.epoch&&x.generation==y.generation&&x.ok==y.ok&&x.count==y.count);}
  if(ao)assert(same_object(a.output.receiver,b.output.receiver));++scalar_checks;
 }
 assert(scalar_checks==168);std::printf("scalar: %d actual old/new generated+shared admission/pin differential cases; non-timing\n",scalar_checks);
 int primitive_checks=0;
 for(int kind=0;kind<14;kind++)for(int rp=0;rp<2;rp++)for(int action=0;action<3;action++){
  Scenario s;s.receiver_pin=rp;
  switch(kind){case 1:s.bad_receiver_gen=true;break;case 2:s.bad_receiver_epoch=true;break;case 3:s.dead_receiver=true;break;case 4:s.namespace_receiver=true;break;case 5:s.finalized_receiver=true;break;case 6:s.pin_tuple_mismatch=true;break;case 7:s.turn=false;break;case 8:s.closed=true;break;case 9:s.wrong_owner=true;break;case 10:s.gen_exhausted=true;break;case 11:s.wrong_class=true;break;case 12:s.capacity=64;break;case 13:s.capacity=64;s.dead_cleanup=true;break;}
  if(action==2)s.capacity=64;
  old_flow::World a(s);new_flow_legacy::World b(s);bool ao=old_flow::primitive_retention(a,action),bo=new_flow_legacy::primitive_retention(b,action);
  assert(ao==bo&&a.admitted==b.admitted&&a.error==b.error);
  assert(a.records[0].invocation_lease_count.load()==0&&b.records[0].invocation_lease_count.load()==0);
  assert(a.records[0].opaque.generation==b.records[0].opaque.generation);
  if(action!=2)assert(a.arena.pin_events.empty()&&b.arena.pin_events.empty());
  assert(a.arena.lease_acquires==a.arena.lease_releases&&b.arena.lease_acquires==b.arena.lease_releases);
  if(a.admitted){assert(a.arena.lease_acquires==1);bool pinned=rp&&!s.pin_tuple_mismatch&&s.turn;assert(b.arena.lease_acquires==(pinned?0:1));
   if(action==2&&pinned){assert(a.generation_inside_native==7);if(!s.dead_cleanup){assert(b.generation_inside_native==8&&b.replacement_observed);}assert(!ao&&!bo&&a.error=="JSB_OBJECT_DISPOSED");}
  }
  ++primitive_checks;
 }
 assert(primitive_checks==84);std::printf("primitive: %d actual admission/lease/completion comparisons; invalid-pin cleanup and controlled same-address/new-generation reject included, non-timing\n",primitive_checks);
`;
 let mainCode=scalar?main.replace(" constexpr int shapes=",scalarMain+" constexpr int shapes="):main;
 let referenceCode="";
 if(pairContext){
  referenceCode=code("reference_legacy",pairAdapter.restoreArena(arena),bindings,true,false)+code("reference_raw",pairAdapter.restoreArena(arena),bindings,true,true);
  const original=main.match(/template<class World,class Run>static void compare_one\([^]*?\n\}/u)[0];
  const contextComparison=original.replace("template<class World,class Run>static void compare_one(const Scenario&s,Run run)","template<class Reference,class World,class PreviousRun,class Run>static void compare_pair_context(const Scenario&s,PreviousRun previous_run,Run run)")
    .replace("old_flow::World old(s);World now(s);auto a=old_flow::required(old);","Reference old(s);World now(s);auto a=previous_run(old);")
    .replace(" if(s.dead_cleanup)++cleanup_checks;++required_checks;",String.raw` assert(old.arena.pair_calls==now.arena.pair_calls);
 assert(old.arena.environment_admissions==now.arena.environment_admissions+(s.count==1?now.arena.pair_calls:0));
 ++pair_context_checks;`);
  mainCode=mainCode.replace("static void compare(const Scenario&s){","static int pair_context_checks=0;\n"+contextComparison+"\nstatic void compare(const Scenario&s){\n compare_pair_context<reference_legacy::World,new_flow_legacy::World>(s,reference_legacy::required,new_flow_legacy::required);\n compare_pair_context<reference_raw::World,new_flow_raw::World>(s,reference_raw::required,new_flow_raw::required);");
  const checks=String.raw`
 assert(pair_context_checks==1140);
 int public_checks=0;
 for(int bad=0;bad<5;bad++)for(int unknown=0;unknown<2;unknown++){
   Scenario s;s.wrong_owner=bad==1;s.closed=bad==2;s.epoch_exhausted=bad==3;
   reference_legacy::World a(s);new_flow_legacy::World b(s);if(bad==4){a.arena.registry=nullptr;b.arena.registry=nullptr;}
   bool expected=reference_legacy::public_pair(a,unknown),actual=new_flow_legacy::public_pair(b,unknown);
   assert(expected==actual&&actual==(bad==0));assert(a.arena.environment_admissions==1&&b.arena.environment_admissions==1);++public_checks;
 }
 assert(public_checks==10);std::printf("pair-context: %d current-before/current-after complete differential cases, %d default/unknown public-context cases; environment gate removed once only in the admitted single-Object interval\n",pair_context_checks,public_checks);
`;
  mainCode=mainCode.replace(" constexpr int shapes=",checks+" constexpr int shapes=");
 }
 const program="#include <algorithm>\n#include <array>\n#include <atomic>\n#include <cassert>\n#include <cstdint>\n#include <cstdio>\n#include <optional>\n#include <string>\n#include <type_traits>\n#include <vector>\n"+scenario+code("old_flow",old,old,false)+code("new_flow_legacy",arena,currentBindings,true,false)+code("new_flow_raw",arena,currentBindings,true,true)+referenceCode+mainCode;
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-call-single-admission-"));
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/u,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true,timeout:60000});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});
 const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DGODOTTSX_NATIVE_CALL_SPEED=1","/DGODOTTSX_ENABLE_TEST_PROBES=0",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
 const build=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:60000});fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({args,status:build.status,stdout:build.stdout,stderr:build.stderr},null,2));assert.equal(build.status,0,build.stdout+build.stderr);
 const run=cp.spawnSync(exe,[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:10000});fs.writeFileSync(path.join(work,"run.json"),JSON.stringify({status:run.status,stdout:run.stdout,stderr:run.stderr},null,2));assert.equal(run.status,0,run.stdout+run.stderr);
 const report={work,baselineSha256:sha(old),arenaSha256:sha(arena),bindingsSha256:sha(bindings),fragments,programSha256:sha(program),runtimeLaunched:false,timingCollected:false,run:{status:run.status,stdout:run.stdout},limitation:"Actual old/new required-object admission blocks, fixed receiver phase, canonical context/address/fields/pair and pin publication/cleanup bodies. Record world, callback birth gate, conversion and recycle effects are controlled substitutes; not live V8/Host/GC/reload/thread/native free or a throughput result. Full fixed callback suffix is source-locked separately."};
 fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n");process.stdout.write(run.stdout);console.log("Single-admission fixture retained: "+work);return report;
};
if(require.main===module)module.exports();
