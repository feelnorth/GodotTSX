"use strict";
module.exports=function runProjectionAdmissionFixture(){
// 编译实际旧/新canonical、pair及single-Object helper；不加载产品、不计时。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const root=path.resolve(__dirname,"../.."),dir=__dirname,sha=s=>crypto.createHash("sha256").update(s).digest("hex"),read=p=>require("./v8-object-token-index-source.cjs").restore(fs.readFileSync(p,"utf8"),path.basename(p)).replace(/\r/g,"");
const {profile}=require(path.join(root,"tests/helpers/v8-native-callback-data-source.cjs"));
function take(s,n){const re=new RegExp("^(?:_NO_INLINE_ )?(?:bool |void |V8DirectRequiredObjectDispatchResult )(?:V8TypedObjectArena::)?"+n+"\\(","mu"),m=s.match(re);assert.ok(m,n);const start=m.index,open=s.indexOf("{",start);let depth=0;for(let i=open;i<s.length;i++){if(s[i]==="{")++depth;else if(s[i]==="}"&&!--depth)return s.slice(start,i+1);}assert.fail(n);}
const type=(s,n,k="struct")=>{const m=s.match(new RegExp("^"+k+" "+n+"[^]*?^\\};","mu"));assert.ok(m,n);return m[0];};
const inputs=[];
function section(ns,isNew){
 const source=name=>{const s=read(path.join(root,"native/godottsx_runtime/backends/v8",name));return isNew?s:require("./v8-required-object-projection-source.cjs").restore(s,name);};
 const a=profile(source("v8_typed_object_arena.cpp"),true).source,h=profile(source("v8_typed_object_arena.h"),true).source,b=profile(source("v8_typed_bindings.cpp"),true).source;
 const names=["record_context_valid","owns_record_address","prove_callback_record_address","turn_pin_matches_admitted_record",...(isNew?["resolve_record_pointer_fields_to","resolve_record_pointer_pair_impl","resolve_record_pointer_pair","admit_record_pointer_pair"]:["resolve_record_pointer_fields","resolve_record_pointer_pair"]),"pin_record_for_js_turn"];
 const functions=names.map(n=>(n==="resolve_record_pointer_pair_impl"?"template <bool ProjectOutput>\n":"")+take(a,n).replaceAll("V8TypedObjectArena::",""));
 if(isNew){const m=h.match(/^  bool resolve_record_pointer_fields\([^]*?^  \}/mu);assert.ok(m);functions.push(m[0]);}
 const helpers=(isNew?"template <typename ReceiverOutput, typename Publish>\n":"template <typename Publish>\n")+take(b,"resolve_v8_single_required_object_inputs")+"\n"+take(b,"resolve_v8_single_required_object_call")+"\n"+take(b,"resolve_v8_single_required_object_raw_inputs");
 inputs.push({ns,arenaSha256:sha(a),headerSha256:sha(h),bindingsSha256:sha(b),functionsSha256:sha(functions.join("\n")),helpersSha256:sha(helpers)});
 return String.raw`
namespace ${ns}{
class Object;class V8TypedObjectArena;struct V8TypedObjectRecord;
using GodotTSXTypedBindingRegistry=Registry;using GodotTSXEngineObjectV1=void*;
constexpr uint32_t kV8TypedReceiverTokenMaxValue=UINT32_MAX;
constexpr size_t GODOTTSX_RECEIVER_TURN_PIN_MAX=64;
${type(h,"V8TypedReceiverTokenSnapshot")}
${type(h,"V8TypedPairContext","enum class")}
${type(h,"V8TypedResolveRole","enum class")}
${type(h,"ValidatedV8TypedReceiver")}
${type(h,"V8TypedCallbackAddressProof","class")}
${type(h,"V8TypedCallPinDisposition")}
enum class V8TypedObjectOwnership{NAMESPACE_OBJECT,ENGINE_OWNED_OBJECT};
struct V8TypedObjectRecord{
 struct{V8TypedObjectArena*arena=nullptr;Registry*registry=&globalRegistry;uint32_t runtime_id=3,generation=7,class_id=10;V8TypedObjectRecord*owner_record=nullptr;Object*native_ptr=nullptr;void*engine_object_ptr=nullptr;}opaque;
 bool active=true,finalization_complete=false,receiver_turn_pin_queued=false;
 std::atomic<bool>native_destroyed{false};uint32_t receiver_turn_pin_runtime_id=0,receiver_turn_pin_generation=0;
 V8TypedObjectRecord*receiver_turn_pin_previous=nullptr,*receiver_turn_pin_next=nullptr;
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;int id=0;
};
class V8TypedObjectArena{public:
 bool owner=true,disposed=false,runtime_epoch_exhausted=false,generation_exhausted=false;
 Registry*registry=&globalRegistry;uint32_t arena_runtime_id=3,js_turn_depth=1;
 enum class RecordValidationStage{FULL,CALLBACK_VALIDATED,TOKEN_VALIDATED};
 struct RecordAddressRange{uintptr_t start=0,end=0;size_t slot_count=0;};std::vector<RecordAddressRange>record_address_ranges;
 mutable uint64_t record_context_validation_count=0,callback_address_first_lookup_count=0,callback_address_reuse_count=0;
 mutable uint64_t receiver_resolve_count=0,object_argument_resolve_count=0,secondary_receiver_validate_count=0;
 uint64_t receiver_turn_pin_reuse_count=0,receiver_turn_pin_cleanup_scan_count=0,receiver_turn_pin_cleanup_visited_count=0,receiver_turn_pin_release_count=0,receiver_turn_pin_cleanup_skipped_count=0,receiver_turn_pin_fallback_count=0,receiver_turn_pin_acquire_count=0,receiver_turn_pin_peak_count=0;
 V8TypedObjectRecord*receiver_turn_pin_head=nullptr;size_t receiver_turn_pin_count=0;bool receiver_turn_pin_cleanup_needed=false;std::vector<int>recycled;
 bool is_owner_thread()const{return owner;}
 bool js_turn_journal_active()const{return !disposed&&js_turn_depth!=0&&owner;}
 void try_recycle_record_on_owner_thread(V8TypedObjectRecord*r){if(!r->active&&r->finalization_complete){++r->opaque.generation;recycled.push_back(r->id);}}
 ${functions.join("\n")}
};
struct GodotTSXValidatedObjectCall{Registry*registry=nullptr;ValidatedV8TypedReceiver receiver;ValidatedV8TypedReceiver arguments[16];};
ValidatedV8TypedReceiver make_validated_v8_object(const ValidatedV8TypedReceiver&v){return v;}
${helpers}
struct World{
 V8TypedObjectArena arena,foreign;std::array<V8TypedObjectRecord,128>r;V8TypedReceiverTokenSnapshot first,second;
 World(int kind,int pins,int capacity){
  for(int i=0;i<128;i++){r[i].id=i;r[i].opaque.arena=&arena;r[i].opaque.owner_record=&r[i];r[i].opaque.native_ptr=reinterpret_cast<Object*>(uintptr_t(0x2000+i*16));r[i].opaque.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x6000+i*16));}
  const auto begin=reinterpret_cast<uintptr_t>(r.data()),mid=reinterpret_cast<uintptr_t>(&r[2]);arena.record_address_ranges={{begin,mid,2},{mid,begin+sizeof(r),126}};
  first={&arena,&r[0],3,7};second={&arena,&r[80],3,7};
  auto pin=[&](int i){auto&v=r[i];if(v.receiver_turn_pin_queued)return;v.receiver_turn_pin_queued=true;v.receiver_turn_pin_runtime_id=3;v.receiver_turn_pin_generation=7;v.receiver_turn_pin_next=arena.receiver_turn_pin_head;if(arena.receiver_turn_pin_head)arena.receiver_turn_pin_head->receiver_turn_pin_previous=&v;arena.receiver_turn_pin_head=&v;++arena.receiver_turn_pin_count;};
  if(pins&1)pin(0);if(pins&2)pin(80);for(int i=1;arena.receiver_turn_pin_count<size_t(capacity)&&i<128;i++)pin(i);
  switch(kind){
   case 1:arena.owner=false;break;case 2:arena.disposed=true;break;case 3:arena.runtime_epoch_exhausted=true;break;case 4:arena.generation_exhausted=true;break;case 5:arena.registry=nullptr;break;
   case 6:first.runtime_epoch=0;break;case 7:++first.runtime_epoch;break;case 8:first.generation=0;break;case 9:++first.generation;break;
   case 10:second.runtime_epoch=4;break;case 11:second.generation=0;break;case 12:second.generation=8;break;case 13:first.candidate=nullptr;break;case 14:second.candidate=nullptr;break;
   case 15:second.candidate=reinterpret_cast<V8TypedObjectRecord*>(begin+1);break;case 16:second.candidate=reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(0x300));break;
   case 17:r[0].active=false;break;case 18:r[80].active=false;break;case 19:r[0].native_destroyed=true;break;case 20:r[80].native_destroyed=true;break;
   case 21:r[80].opaque.arena=&foreign;break;case 22:r[80].opaque.registry=nullptr;break;case 23:r[80].opaque.owner_record=&r[1];break;
   case 24:r[80].opaque.class_id=0;break;case 25:r[80].opaque.engine_object_ptr=nullptr;break;case 26:r[80].ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;break;
   case 27:r[80].ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;r[80].opaque.class_id=0;r[80].opaque.native_ptr=nullptr;r[80].opaque.engine_object_ptr=nullptr;break;
   case 28:r[80].receiver_turn_pin_generation=8;break;case 29:second=first;break;case 30:second.candidate=&r[1];break;
   case 31:second.arena=&foreign;break;case 32:arena.js_turn_depth=0;break;
   case 33:arena.receiver_turn_pin_cleanup_needed=true;r[2].active=false;r[2].finalization_complete=true;r[2].native_destroyed=true;break;
   case 34:r[0].finalization_complete=true;break;
  }
 }
};
struct Result{bool accepted=false,firstPin=false,secondPin=false;uint32_t mask=0,proof=0;std::array<uintptr_t,12>values{};std::vector<uint32_t>state;std::vector<int>recycled;uint64_t env=0,receiver=0,argument=0;};
Result run(int kind,int pins,int capacity,int ctx,bool alias,bool raw){
 World w(kind,pins,capacity);ValidatedV8TypedReceiver a,b;a.record=&w.r[1];b.record=&w.r[2];
 V8TypedCallbackAddressProof proof;V8TypedCallPinDisposition disposition;disposition.first=disposition.second=true;
 Result out;const auto context=static_cast<V8TypedPairContext>(ctx);
 if(raw){
  // The callback context is admitted before this production helper. Invalid
  // environments stop at that original birth gate, not at the no-output path.
  if(!w.arena.owner||w.arena.disposed||w.arena.registry==nullptr||w.arena.runtime_epoch_exhausted)return out;
  ${isNew?String.raw`out.accepted=resolve_v8_single_required_object_raw_inputs(w.first,w.second,out.firstPin,out.mask,proof);
  if(out.accepted){auto fill=[](auto*r,auto&v){v.record=r;v.native_ptr=r->opaque.native_ptr;v.engine_object_ptr=r->opaque.engine_object_ptr;v.native_ptr_slot=&r->opaque.native_ptr;v.registry=r->opaque.registry;v.class_id=r->opaque.class_id;};fill(w.first.candidate,a);fill(w.second.candidate,b);}`:String.raw`out.accepted=resolve_v8_single_required_object_raw_inputs(w.first,w.second,a,b,out.firstPin,out.mask,proof);`}
 }else{
  out.accepted=w.arena.resolve_record_pointer_pair(w.first.candidate,w.first.runtime_epoch,w.first.generation,V8TypedResolveRole::RECEIVER,a,w.second.candidate,w.second.runtime_epoch,w.second.generation,V8TypedResolveRole::OBJECT_ARGUMENT,alias?a:b,&proof,&disposition,context);
  out.firstPin=disposition.first;out.secondPin=disposition.second;
 }
 // Full-output public failures must still clear both outputs, including alias.
 if(!raw&&!out.accepted){assert(a.record==nullptr&&(alias||b.record==nullptr));assert(!disposition.first&&!disposition.second);}
 auto store=[&](const auto&v,size_t i){out.values[i]=v.record?uintptr_t(v.record->id+1):0;out.values[i+1]=reinterpret_cast<uintptr_t>(v.native_ptr);out.values[i+2]=reinterpret_cast<uintptr_t>(v.engine_object_ptr);out.values[i+3]=v.native_ptr_slot?reinterpret_cast<uintptr_t>(*v.native_ptr_slot):0;out.values[i+4]=v.registry==&globalRegistry;out.values[i+5]=v.class_id;};
 if(!raw||out.accepted){store(a,0);store(alias?a:b,6);}for(uint32_t i=0;i<32;i++)if(proof.has(i))out.proof|=uint32_t(1)<<i;
 for(auto&r:w.r){out.state.insert(out.state.end(),{r.active,r.finalization_complete,r.opaque.generation,r.receiver_turn_pin_queued,r.receiver_turn_pin_runtime_id,r.receiver_turn_pin_generation});}
 out.recycled=w.arena.recycled;out.env=w.arena.record_context_validation_count;out.receiver=w.arena.receiver_resolve_count;out.argument=w.arena.object_argument_resolve_count;return out;
}
${isNew?String.raw`Result admission_only(int kind,int pins,int capacity,int ctx){World w(kind,pins,capacity);V8TypedCallbackAddressProof proof;V8TypedCallPinDisposition disposition;disposition.first=disposition.second=true;Result out;out.accepted=w.arena.admit_record_pointer_pair(w.first.candidate,w.first.runtime_epoch,w.first.generation,V8TypedResolveRole::RECEIVER,w.second.candidate,w.second.runtime_epoch,w.second.generation,V8TypedResolveRole::OBJECT_ARGUMENT,&proof,&disposition,static_cast<V8TypedPairContext>(ctx));out.firstPin=disposition.first;out.secondPin=disposition.second;for(uint32_t i=0;i<32;i++)if(proof.has(i))out.proof|=uint32_t(1)<<i;out.env=w.arena.record_context_validation_count;out.receiver=w.arena.receiver_resolve_count;out.argument=w.arena.object_argument_resolve_count;return out;}`:""}
}
`;
}
const program=String.raw`
#include <algorithm>
#include <array>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <type_traits>
#include <vector>
#define GODOTTSX_NATIVE_CALL_SPEED 1
#define GODOTTSX_ENABLE_TEST_PROBES 1
struct Registry{};Registry globalRegistry;
${section("before",false)}
${section("after",true)}
template<class A,class B>void equal(const A&a,const B&b){assert(a.accepted==b.accepted&&a.firstPin==b.firstPin&&a.secondPin==b.secondPin&&a.mask==b.mask&&a.proof==b.proof&&a.values==b.values&&a.state==b.state&&a.recycled==b.recycled&&a.env==b.env&&a.receiver==b.receiver&&a.argument==b.argument);}
int main(){int full=0,raw=0,admission=0;
 for(int kind=0;kind<35;kind++)for(int pins=0;pins<4;pins++)for(int capacity:{0,2,64})for(int ctx:{0,1,255}){
  for(bool alias:{false,true}){equal(before::run(kind,pins,capacity,ctx,alias,false),after::run(kind,pins,capacity,ctx,alias,false));++full;}
  auto a=before::run(kind,pins,capacity,ctx,false,false);auto b=after::admission_only(kind,pins,capacity,ctx);assert(a.accepted==b.accepted&&a.firstPin==b.firstPin&&a.secondPin==b.secondPin&&a.proof==b.proof&&a.env==b.env&&a.receiver==b.receiver&&a.argument==b.argument);++admission;
  if(ctx==1){equal(before::run(kind,pins,capacity,ctx,false,true),after::run(kind,pins,capacity,ctx,false,true));++raw;}
 }
 std::printf("actual source: %d full-output/failure/alias cases, %d sinkless canonical/default/unknown-context cases, %d raw-helper/pin-cleanup cases; no timing\n",full,admission,raw);
 assert(full==2520&&admission==1260&&raw==420);
}
`;
const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-required-object-projection-admission-")),file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});
const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});assert.equal(setup.status,0,setup.stderr);const env={...process.env,VSLANG:"1033"};for(const line of setup.stdout.split(/\r?\n/)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
const compile=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:60000,maxBuffer:8*1048576});fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({status:compile.status,stdout:compile.stdout,stderr:compile.stderr,args},null,2)+"\n",{flag:"wx"});assert.equal(compile.status,0,compile.stdout+compile.stderr);
const run=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:1048576});fs.writeFileSync(path.join(work,"run.json"),JSON.stringify({status:run.status,stdout:run.stdout,stderr:run.stderr},null,2)+"\n",{flag:"wx"});assert.equal(run.status,0,run.stdout+run.stderr);
const report={passed:true,inputs,programSha256:sha(program),work,fullOutputCases:2520,noOutputCases:1260,rawPinCases:420,stdout:run.stdout,actualProductionFragments:true,externalWorldControlled:true,productLaunched:false,timing:false,newCaptures:0,newFormalRuns:0};fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify(report,null,2));


};
if(require.main===module)module.exports();
