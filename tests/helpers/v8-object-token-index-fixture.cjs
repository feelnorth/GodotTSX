"use strict";
module.exports=function runObjectTokenIndexFixture(){
"use strict";
// 固定真实V8和完整旧／提案生产函数；只做非计时协议差分，不运行Godot。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),cp=require("node:child_process");
const root=path.resolve(__dirname,"../.."),dir=__dirname,source=require("./v8-object-token-index-source.cjs"),take=source.take,page=source.baseline.pageTypes,proposal={before:source.baseline.oracle,after:source.loadNormalized()};
const sha=v=>crypto.createHash("sha256").update(v).digest("hex"),select=require(path.join(root,"tests/helpers/v8-native-callback-data-source.cjs")).profile;
const versions=Object.fromEntries(["before","after"].map(k=>[k,Object.fromEntries(Object.entries(proposal[k]).map(([n,s])=>[n,select(s,true).source]))]));
assert.equal(take(versions.before.h,"struct V8TypedObjectRecord {"),take(versions.after.h,"struct V8TypedObjectRecord {"),"record完整结构不改");
const common=String.raw`
#include <v8.h>
#include <libplatform/libplatform.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <limits>
#include <memory>
#include <new>
#include <thread>
#include <utility>
#include <vector>
#define JSBRADGE_ENABLE_TEST_PROBES 0
#define JSBRADGE_NATIVE_CALL_SPEED 1
static uint64_t checks=0;
static void check(bool ok){++checks;if(!ok){std::fprintf(stderr,"controlled assertion: %llu\n",checks);std::exit(41);}}
static thread_local int allocations_left=-1;
void*operator new(size_t n){if(allocations_left==0)throw std::bad_alloc();if(allocations_left>0)--allocations_left;void*p=std::malloc(n?n:1);if(!p)throw std::bad_alloc();return p;}
void operator delete(void*p)noexcept{std::free(p);}void operator delete(void*p,size_t)noexcept{std::free(p);}
struct Object{};struct JsBradgeTypedBindingRegistry{};using JsBradgeEngineObjectV1=void*;
struct ObjectID{uint64_t value=0;};
`;
const production=[];
function world(ns,s,newer){
 const typeMarkers=["enum class V8TypedObjectOwnership :","enum class V8TypedResolveRole :","struct V8TypedReceiverTokenSnapshot {","class V8TypedCallbackAddressProof {","enum class V8TypedPairContext :","struct V8TypedCallPinDisposition {","struct V8TypedGodotObjectOpaque {","struct V8TypedObjectRecord {","struct ValidatedV8TypedReceiver {"];
 const types=typeMarkers.map(m=>take(s.h,m)+";").join("\n");
 const constants=s.h.slice(s.h.indexOf("inline constexpr int JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT ="),s.h.indexOf("\nbool encode_v8_typed_receiver_uint32("));
 const stage=take(s.h,"enum class RecordValidationStage :")+";";
 const pageTypes=newer?select(page,true).source:"using RecordPage=std::unique_ptr<V8TypedObjectRecord[]>;";
 const methods=["bool V8TypedObjectArena::allocate_page()","bool V8TypedObjectArena::owns_record_address(","bool V8TypedObjectArena::prove_callback_record_address(","bool V8TypedObjectArena::record_context_valid(","bool V8TypedObjectArena::resolve_record_pointer(","bool V8TypedObjectArena::resolve_record_pointer_fields_to(","bool V8TypedObjectArena::is_owner_thread() const"].map(m=>take(s.a,m));
 if(newer){methods.push(take(s.a,"bool V8TypedObjectArena::encode_record_locator("));methods.push(...["bool V8TypedObjectArena::capture_record_locator(","bool V8TypedObjectArena::prove_wrapper_token_address("].map(m=>take(s.h,m)));}
 const pair=take(s.a,"bool V8TypedObjectArena::resolve_record_pointer_pair_impl(");
 const binding=["bool write_v8_typed_object_token(","void clear_v8_typed_object_token(","void tombstone_v8_typed_object_token(","bool snapshot_v8_typed_object_receiver("].map(m=>take(s.b,m));
 production.push({version:ns,methods:methods.map(sha),pair:sha(pair),bindings:binding.map(sha)});
 const instrument=s=>s.replace(/(  const auto upper = std::upper_bound\()/g,"  ++directory_searches;\n$1").replace("  if (candidate == nullptr) return false;\n  // A live arena record","  ++canonical_calls;\n  if (candidate == nullptr) return false;\n  // A live arena record");
 return `namespace ${ns}{\nclass V8TypedObjectArena;struct V8TypedObjectRecord;\n${types}\n${constants}\nstatic uint64_t directory_searches=0,canonical_calls=0;\n`+String.raw`
class V8TypedObjectArena {public:
 static constexpr size_t kRecordsPerPage=256;
 ${pageTypes}
 ${take(s.h,"struct RecordAddressRange {")};
 ${stage}
 std::vector<RecordPage>pages;std::vector<RecordAddressRange>record_address_ranges;std::vector<V8TypedObjectRecord*>free_list;
 bool disposed=false,runtime_epoch_exhausted=false,generation_exhausted=false,owner_thread_is_godot_main_thread=true;
 std::thread::id owner_thread=std::this_thread::get_id();JsBradgeTypedBindingRegistry backing_registry,*registry=&backing_registry;uint32_t arena_runtime_id=7;
 uint32_t runtime_id()const{return arena_runtime_id;}
 static V8TypedObjectArena*from_isolate(v8::Isolate*i){return i?static_cast<V8TypedObjectArena*>(i->GetData(0)):nullptr;}
 bool allocate_page();bool owns_record_address(const V8TypedObjectRecord*)const;
 bool prove_callback_record_address(const V8TypedObjectRecord*,V8TypedCallbackAddressProof*,uint32_t)const;
 bool record_context_valid(uint32_t,uint32_t)const;bool is_owner_thread()const;
 bool resolve_record_pointer(V8TypedObjectRecord*,uint32_t,uint32_t,ValidatedV8TypedReceiver&,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t)const;
 bool resolve_record_pointer_fields_to(V8TypedObjectRecord*,uint32_t,uint32_t,ValidatedV8TypedReceiver*,V8TypedResolveRole,RecordValidationStage)const;
 bool resolve_record_pointer_fields(V8TypedObjectRecord*r,uint32_t e,uint32_t g,ValidatedV8TypedReceiver&o,V8TypedResolveRole role,RecordValidationStage st)const{return resolve_record_pointer_fields_to(r,e,g,&o,role,st);}
 bool turn_pin_matches_admitted_record(V8TypedObjectRecord*,uint32_t,uint32_t)const{return false;}
 template<bool ProjectOutput>bool resolve_record_pointer_pair_impl(V8TypedObjectRecord*,uint32_t,uint32_t,V8TypedResolveRole,ValidatedV8TypedReceiver*,V8TypedObjectRecord*,uint32_t,uint32_t,V8TypedResolveRole,ValidatedV8TypedReceiver*,V8TypedCallbackAddressProof*,V8TypedCallPinDisposition*,V8TypedPairContext)const;
 ${newer?"bool encode_record_locator(const V8TypedObjectRecord*,void*&)const;bool capture_record_locator(void*,V8TypedReceiverTokenSnapshot&)const;bool prove_wrapper_token_address(const V8TypedReceiverTokenSnapshot&,V8TypedCallbackAddressProof*,uint32_t)const;":""}
 void initialize(V8TypedObjectRecord&r){r.opaque.arena=this;r.opaque.registry=registry;r.opaque.runtime_id=arena_runtime_id;r.opaque.generation=1;r.opaque.class_id=42;r.opaque.engine_object_ptr=reinterpret_cast<void*>(0x1000);r.opaque.owner_record=&r;r.active=true;r.ownership=V8TypedObjectOwnership::JS_OWNED_OBJECT;}
 V8TypedObjectRecord*at(size_t n){return &pages[n/256][n%256];}
 void import(const V8TypedReceiverTokenSnapshot&t,V8TypedCallbackAddressProof&p,uint32_t i){${newer?"(void)prove_wrapper_token_address(t,&p,i);":"(void)t;(void)p;(void)i;"}}
 void*payload(V8TypedObjectRecord*r){${newer?"void*p=nullptr;check(encode_record_locator(r,p));return p;":"return r;"}}
};
${methods.map(instrument).join("\n")}
template<bool ProjectOutput>
${instrument(pair)}
${binding.join("\n")}
static v8::Local<v8::Object>wrapper(v8::Isolate*i,V8TypedObjectArena&a,size_t index){i->SetData(0,&a);auto t=v8::ObjectTemplate::New(i);t->SetInternalFieldCount(2);auto o=t->NewInstance(i->GetCurrentContext()).ToLocalChecked();check(write_v8_typed_object_token(i,o,a.at(index)));return o;}
static int call(v8::Local<v8::Object>o,V8TypedObjectArena&a,bool metadata=true){V8TypedReceiverTokenSnapshot t;if(!snapshot_v8_typed_object_receiver(&a,o,t))return 1;if(!metadata)return 2;ValidatedV8TypedReceiver out;V8TypedCallbackAddressProof p;a.import(t,p,0);return a.resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,out,V8TypedResolveRole::RECEIVER,&p,0)?0:1;}
static std::vector<int>scenario(v8::Isolate*i,int mode){
 V8TypedObjectArena a,b;check(a.allocate_page()&&a.allocate_page()&&a.allocate_page()&&b.allocate_page());for(size_t n=0;n<768;n++)a.initialize(*a.at(n));b.initialize(*b.at(0));
 auto o=wrapper(i,a,300);auto*r=a.at(300);std::vector<int>out;
 switch(mode){
 case 1:r->active=false;break;case 2:r->native_destroyed.store(true);break;case 3:r->opaque.generation=2;break;
 case 4:r->opaque.runtime_id=8;break;case 5:r->opaque.arena=&b;break;case 6:r->opaque.registry=b.registry;break;
 case 7:r->opaque.owner_record=a.at(301);break;case 8:r->opaque.class_id=0;break;case 9:r->opaque.engine_object_ptr=nullptr;break;
 case 10:a.disposed=true;break;case 11:a.runtime_epoch_exhausted=true;break;case 12:a.generation_exhausted=true;break;
 case 13:a.registry=nullptr;break;case 14:a.owner_thread_is_godot_main_thread=false;break;case 15:a.arena_runtime_id=8;break;
 case 16:r->ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;break;
 case 17:r->ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;r->opaque.class_id=0;r->opaque.native_ptr=nullptr;r->opaque.engine_object_ptr=nullptr;break;
 case 18:o->SetInternalField(1,v8::Undefined(i));break;case 19:o->SetInternalField(1,v8::Number::New(i,0));break;
 case 20:o->SetInternalField(1,v8::Number::New(i,-1));break;case 21:o->SetInternalField(1,v8::Number::New(i,1.5));break;
 case 22:o->SetInternalField(1,v8::BigInt::NewFromUnsigned(i,1));break;case 23:o->SetInternalField(1,v8::External::New(i,r));break;
 case 24:o->SetInternalField(1,v8::Number::New(i,std::numeric_limits<double>::quiet_NaN()));break;
 case 25:o->SetAlignedPointerInInternalField(0,nullptr);break;
 case 26:o->SetAlignedPointerInInternalField(0,reinterpret_cast<void*>(UINTPTR_MAX&~uintptr_t(7)));break;
 case 27:{auto plain=v8::Object::New(i);o=plain;break;}
 case 28:r->opaque.generation=UINT32_MAX;o->SetInternalField(1,v8::Integer::NewFromUnsigned(i,UINT32_MAX));break;
 case 29:r->active=false;r->opaque.generation=2;a.initialize(*r);r->opaque.generation=2;break;
 case 30:tombstone_v8_typed_object_token(i,o);o->SetAlignedPointerInInternalField(0,a.payload(r));break;
 case 31:clear_v8_typed_object_token(i,o);break;
 case 32:i->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);break;
 }
 out.push_back(call(o,a,true));out.push_back(call(o,a,false));
 V8TypedReceiverTokenSnapshot t;if(snapshot_v8_typed_object_receiver(&a,o,t)){
  for(int mutation=0;mutation<8;mutation++){auto x=t;V8TypedCallbackAddressProof p;ValidatedV8TypedReceiver v;
   if(mutation==1)x.candidate=nullptr;if(mutation==2)x.candidate=reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(8));
   if(mutation==3)x.candidate=a.at(301);if(mutation==4)x.candidate=a.at(600);
   if(mutation==5)x.generation=0;if(mutation==6)x.runtime_epoch=0;if(mutation==7)x.arena=&b;
   auto*owner=x.arena;owner->import(x,p,0);out.push_back(owner->resolve_record_pointer(x.candidate,x.runtime_epoch,x.generation,v,V8TypedResolveRole::RECEIVER,&p,0));
  }
  for(int n=0;n<7;n++)check(a.allocate_page());V8TypedCallbackAddressProof p;ValidatedV8TypedReceiver v;a.import(t,p,0);out.push_back(a.resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,v,V8TypedResolveRole::RECEIVER,&p,0));
 }
 i->SetData(0,nullptr);return out;
}
static void all_slots(v8::Isolate*i){V8TypedObjectArena a;for(int p=0;p<4;p++)check(a.allocate_page());for(size_t n=0;n<1024;n++){a.initialize(*a.at(n));auto o=wrapper(i,a,n);check(call(o,a)==0);V8TypedReceiverTokenSnapshot t;check(snapshot_v8_typed_object_receiver(&a,o,t));check(t.candidate==a.at(n));V8TypedCallbackAddressProof proof;a.import(t,proof,0);ValidatedV8TypedReceiver out;check(a.resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,out,V8TypedResolveRole::RECEIVER,&proof,0));check(out.record==a.at(n));}i->SetData(0,nullptr);}
static std::vector<int>oom(){std::vector<int>result;for(int remaining=0;remaining<6;remaining++){V8TypedObjectArena a;allocations_left=remaining;bool ok=a.allocate_page();allocations_left=-1;result.push_back(ok);result.push_back(int(a.pages.size()));result.push_back(int(a.record_address_ranges.size()));result.push_back(int(a.free_list.size()));if(ok)check(a.owns_record_address(a.at(255)));}return result;}
static std::vector<int>pairs(v8::Isolate*i){V8TypedObjectArena a;check(a.allocate_page()&&a.allocate_page());for(size_t n=0;n<512;n++)a.initialize(*a.at(n));auto x=wrapper(i,a,0),y=wrapper(i,a,300);V8TypedReceiverTokenSnapshot t,u;check(snapshot_v8_typed_object_receiver(&a,x,t)&&snapshot_v8_typed_object_receiver(&a,y,u));std::vector<int>result;for(int mode=0;mode<10;mode++){auto*r=a.at(300);a.initialize(*r);auto second=u;if(mode==1)r->active=false;if(mode==2)r->native_destroyed.store(true);else r->native_destroyed.store(false);if(mode==3)r->opaque.generation=2;if(mode==4)second.generation=0;if(mode==5)second.runtime_epoch=8;if(mode==6)second.candidate=nullptr;if(mode==7)second.candidate=reinterpret_cast<V8TypedObjectRecord*>(uintptr_t(8));if(mode==8)second.candidate=a.at(200);if(mode==9)second.candidate=a.at(301);V8TypedCallbackAddressProof p;V8TypedCallPinDisposition pins;a.import(t,p,0);a.import(second,p,1);result.push_back(a.resolve_record_pointer_pair_impl<false>(t.candidate,t.runtime_epoch,t.generation,V8TypedResolveRole::RECEIVER,nullptr,second.candidate,second.runtime_epoch,second.generation,V8TypedResolveRole::OBJECT_ARGUMENT,nullptr,&p,&pins,V8TypedPairContext::CALLBACK_VALIDATED));}i->SetData(0,nullptr);return result;}
static bool cross_arena(v8::Isolate*i){V8TypedObjectArena a,b;check(a.allocate_page()&&b.allocate_page());a.initialize(*a.at(0));auto o=wrapper(i,a,0);V8TypedReceiverTokenSnapshot t;check(snapshot_v8_typed_object_receiver(&a,o,t));t.arena=&b;t.candidate->opaque.arena=&b;t.candidate->opaque.registry=b.registry;V8TypedCallbackAddressProof p;ValidatedV8TypedReceiver out;b.import(t,p,0);bool accepted=b.resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,out,V8TypedResolveRole::RECEIVER,&p,0);i->SetData(0,nullptr);return accepted;}
static int foreign_wrapper(v8::Isolate*i){V8TypedObjectArena a,b;b.arena_runtime_id=8;check(a.allocate_page()&&b.allocate_page());a.initialize(*a.at(0));b.initialize(*b.at(0));auto o=wrapper(i,a,0);i->SetData(0,&b);const int result=call(o,b);i->SetData(0,nullptr);return result;}
static void malformed_locator(){${newer?String.raw`
 V8TypedObjectArena a;check(a.allocate_page());a.initialize(*a.at(0));void*p=a.payload(a.at(0));
 for(uintptr_t low=0;low<8;low++){if(low==2)continue;V8TypedReceiverTokenSnapshot t;t.arena=&a;t.runtime_epoch=a.runtime_id();t.generation=1;
  void*bad=reinterpret_cast<void*>((reinterpret_cast<uintptr_t>(p)&~uintptr_t(7))|low);
  (void)a.capture_record_locator(bad,t);V8TypedCallbackAddressProof proof;ValidatedV8TypedReceiver out;a.import(t,proof,0);
  check(!a.resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,out,V8TypedResolveRole::RECEIVER,&proof,0));}
 V8TypedReceiverTokenSnapshot t;t.arena=&a;check(!a.capture_record_locator(nullptr,t));
 check(!a.capture_record_locator(reinterpret_cast<void*>((uintptr_t(a.runtime_id())<<32)|uintptr_t(UINT32_MAX&~7u)|2),t));
 auto copy=t;std::thread wrong([&]{check(!a.capture_record_locator(p,copy)&&copy.candidate==nullptr);});wrong.join();
 // Raw spill representation still has to prove arbitrary-address membership.
 auto*r=a.at(0);check(a.capture_record_locator(r,t)&&t.candidate==r);V8TypedCallbackAddressProof proof;
 check(!a.prove_wrapper_token_address(t,&proof,0));ValidatedV8TypedReceiver out;
 check(a.resolve_record_pointer(t.candidate,a.runtime_id(),1,out,V8TypedResolveRole::RECEIVER,&proof,0));
 `:""}}
static void epoch_roundtrip(v8::Isolate*i){${newer?String.raw`
 for(uint32_t epoch:{1u,7u,0xffffu,0x10000u,0x7fffffffu,0x80000000u,UINT32_MAX}){
  V8TypedObjectArena a;a.arena_runtime_id=epoch;check(a.allocate_page());a.initialize(*a.at(0));
  auto o=wrapper(i,a,0);check(call(o,a)==0);const uintptr_t payload=reinterpret_cast<uintptr_t>(o->GetAlignedPointerFromInternalField(0));
  check(uint32_t(payload>>32)==epoch&&uint32_t(payload)==10);i->SetData(0,nullptr);
 }
 `:""}}
static void spill_boundary(v8::Isolate*i){${newer?String.raw`
 // Sparse metadata is a bounded codec world, not a product allocation trace.
 V8TypedObjectArena a;const size_t last=(UINT32_MAX>>kV8TypedReceiverTokenAlignmentShift)/256;
 a.pages.resize(last+2);for(size_t ordinal:{last,last+1}){
  a.pages[ordinal]=V8TypedObjectArena::RecordPage(new V8TypedObjectArena::RecordPageStorage(&a,ordinal));
  auto*r=a.pages[ordinal].get();const uintptr_t start=reinterpret_cast<uintptr_t>(r);
  a.record_address_ranges.push_back({start,start+sizeof(V8TypedObjectRecord)*256,256,a.pages[ordinal].page_storage()});
 }
 std::sort(a.record_address_ranges.begin(),a.record_address_ranges.end(),[](const auto&x,const auto&y){return x.start<y.start;});
 for(const auto [ordinal,slot]:{std::pair<size_t,size_t>{last,254},{last,255},{last+1,0}}){
  auto*r=&a.pages[ordinal][slot];a.initialize(*r);void*payload=nullptr;check(a.encode_record_locator(r,payload));
  const bool spill=slot==255||ordinal>last;check(spill?(payload==r):(uint32_t(reinterpret_cast<uintptr_t>(payload))==0xfffffffa));
  V8TypedReceiverTokenSnapshot t;t.arena=&a;t.runtime_epoch=a.runtime_id();t.generation=1;
  check(a.capture_record_locator(payload,t)&&t.candidate==r);V8TypedCallbackAddressProof proof;
  check(a.prove_wrapper_token_address(t,&proof,0)==!spill);ValidatedV8TypedReceiver out;
  check(a.resolve_record_pointer(t.candidate,t.runtime_epoch,t.generation,out,V8TypedResolveRole::RECEIVER,&proof,0)&&out.record==r);
 }i->SetData(0,nullptr);
 `:""}}
static std::pair<uint64_t,uint64_t>boundary_steps(v8::Isolate*i){V8TypedObjectArena a;for(int p=0;p<4;p++)check(a.allocate_page());for(size_t n=0;n<1024;n++)a.initialize(*a.at(n));directory_searches=canonical_calls=0;for(size_t n=0;n<1024;n++){auto o=wrapper(i,a,n);for(int call_index=0;call_index<4;call_index++)check(call(o,a)==0);}i->SetData(0,nullptr);return {directory_searches,canonical_calls};}
static void nonmonotonic_pages(v8::Isolate*i){V8TypedObjectArena a;
 ${newer?"std::vector<V8TypedObjectArena::RecordPageStorage*>raw;for(size_t n=0;n<4;n++)raw.push_back(new V8TypedObjectArena::RecordPageStorage(&a,0));std::sort(raw.begin(),raw.end(),[](auto*x,auto*y){return reinterpret_cast<uintptr_t>(x->records)>reinterpret_cast<uintptr_t>(y->records);});for(size_t n=0;n<4;n++){auto*p=raw[n];p->~RecordPageStorage();p=::new(static_cast<void*>(p))V8TypedObjectArena::RecordPageStorage(&a,n);a.pages.emplace_back(p);}":"for(size_t n=0;n<4;n++)a.pages.emplace_back(new V8TypedObjectRecord[256]);std::sort(a.pages.begin(),a.pages.end(),[](const auto&x,const auto&y){return reinterpret_cast<uintptr_t>(x.get())>reinterpret_cast<uintptr_t>(y.get());});"}
 for(size_t n=0;n<4;n++){auto*records=a.pages[n].get();const uintptr_t start=reinterpret_cast<uintptr_t>(records);a.record_address_ranges.push_back({start,start+sizeof(V8TypedObjectRecord)*256,256${newer?",a.pages[n].page_storage()":""}});}
 std::sort(a.record_address_ranges.begin(),a.record_address_ranges.end(),[](const auto&x,const auto&y){return x.start<y.start;});
 check(reinterpret_cast<uintptr_t>(a.at(0))>reinterpret_cast<uintptr_t>(a.at(256)));
 for(size_t n=0;n<1024;n++){a.initialize(*a.at(n));auto o=wrapper(i,a,n);V8TypedReceiverTokenSnapshot t;check(snapshot_v8_typed_object_receiver(&a,o,t)&&t.candidate==a.at(n));check(call(o,a)==0);}i->SetData(0,nullptr);
}
}
`;
}
const main=String.raw`
int main(int argc,char**argv){
 check(old_flow::oom()==new_flow::oom());
 bool jitless=argc>1;v8::V8::SetFlagsFromString("--expose-gc");if(jitless)v8::V8::SetFlagsFromString("--jitless");
 auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();
 auto allocator=std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());v8::Isolate::CreateParams params;params.array_buffer_allocator=allocator.get();auto*i=v8::Isolate::New(params);
 {v8::Isolate::Scope is(i);v8::HandleScope hs(i);auto c=v8::Context::New(i);v8::Context::Scope cs(c);
  for(int scenario=0;scenario<=32;scenario++){auto a=old_flow::scenario(i,scenario),b=new_flow::scenario(i,scenario);check(a==b);}
  old_flow::all_slots(i);new_flow::all_slots(i);old_flow::nonmonotonic_pages(i);new_flow::nonmonotonic_pages(i);check(old_flow::pairs(i)==new_flow::pairs(i));check(!old_flow::cross_arena(i)&&!new_flow::cross_arena(i));new_flow::malformed_locator();
  check(old_flow::foreign_wrapper(i)==1);check(new_flow::foreign_wrapper(i)==1);
  new_flow::epoch_roundtrip(i);
  new_flow::spill_boundary(i);
  auto old_steps=old_flow::boundary_steps(i),new_steps=new_flow::boundary_steps(i);check(old_steps.second==4096&&new_steps.second==4096);check(old_steps.first==4096&&new_steps.first==1024);
  check(sizeof(old_flow::V8TypedObjectRecord)==sizeof(new_flow::V8TypedObjectRecord));
  std::printf("{\"checks\":%llu,\"v8\":\"%s\",\"jitless\":%s,\"snapshotOld\":%zu,\"snapshotNew\":%zu,\"record\":%zu,\"pageOldRecords\":%zu,\"pageNewStorage\":%zu,\"oldDirectory\":%llu,\"newDirectory\":%llu,\"oldCanonical\":%llu,\"newCanonical\":%llu}\n",checks,v8::V8::GetVersion(),jitless?"true":"false",sizeof(old_flow::V8TypedReceiverTokenSnapshot),sizeof(new_flow::V8TypedReceiverTokenSnapshot),sizeof(old_flow::V8TypedObjectRecord),sizeof(old_flow::V8TypedObjectRecord)*256,sizeof(new_flow::V8TypedObjectArena::RecordPageStorage),old_steps.first,new_steps.first,old_steps.second,new_steps.second);
 }
 i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();return 0;
}
`;
const program=common+world("old_flow",versions.before,false)+world("new_flow",versions.after,true)+main;
const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-object-token-index-")),file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");
fs.writeFileSync(file,program,{flag:"wx"});
const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));
const sdk=path.join(root,".third_party_cache/puerts-backend-v8/v8_13.6.233.17"),lib=path.join(sdk,"Lib/Win64/wee8.lib");
assert.equal(sha(fs.readFileSync(lib)),"6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea");
let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;n++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});assert.equal(setup.status,0,setup.stderr);
const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}env.VSLANG="1033";
const save=(name,o)=>fs.writeFileSync(path.join(work,name),JSON.stringify(o,null,2)+"\n",{flag:"wx"});
const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8","/Zc:__cplusplus","/DBUILDING_V8_SHARED","/DPLATFORM_WINDOWS","/DNOMINMAX","/D_ITERATOR_DEBUG_LEVEL=0","/I"+path.join(sdk,"Inc"),file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe,"/link","/INCREMENTAL:NO",lib,"winmm.lib","dbghelp.lib","shlwapi.lib"];
const built=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});save("compile.json",{status:built.status,error:built.error?.message||null,stdout:built.stdout,stderr:built.stderr,command:[settings.compilerExecutable,...args]});
save("attempt.json",{work,programSha256:sha(program),compileStatus:built.status});assert.equal(built.status,0,built.stdout+built.stderr);
const rows=[];for(const mode of ["default","jitless"]){const run=cp.spawnSync(exe,mode==="jitless"?["--jitless"]:[],{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});save("run-"+mode+".json",{status:run.status,error:run.error?.message||null,stdout:run.stdout,stderr:run.stderr});assert.equal(run.status,0,run.stdout+run.stderr);rows.push(JSON.parse(run.stdout.trim()));}
const mutants=[];
for(const [label,marker,from,to]of[
 ["generation","bool snapshot_v8_typed_object_receiver(","(void)arena->capture_record_locator(locator, out);","(void)arena->capture_record_locator(locator, out); if(out.candidate)out.generation=out.candidate->opaque.generation;"],
 ["bounds","bool V8TypedObjectArena::capture_record_locator(","if (page_index >= pages.size()) return false;","if (page_index >= pages.size()) {out.candidate=&pages[0][0];out.address_page=pages[0].page_storage();return true;}"],
 ["witness-owner","bool V8TypedObjectArena::prove_wrapper_token_address(","if (page->owner != this) return false;","if (false) return false;"],
 ["alignment","bool V8TypedObjectArena::capture_record_locator(","if ((encoded & alignment_mask) != 2 ||","if (false ||"],
 ["epoch","bool V8TypedObjectArena::capture_record_locator(","uint32_t(encoded >> 32) != arena_runtime_id","false"],
 ["raw-proof","bool V8TypedObjectArena::capture_record_locator(","out.candidate = static_cast<V8TypedObjectRecord *>(payload);","out.candidate = static_cast<V8TypedObjectRecord *>(payload);out.address_page=pages[0].page_storage();"],
 ["spill-truncate","bool V8TypedObjectArena::encode_record_locator(","constexpr uintptr_t maximum = UINT32_MAX >>","constexpr uintptr_t maximum = UINTPTR_MAX >>"]
]){
 const start=program.indexOf("namespace new_flow{"),prefix=program.slice(0,start),tail=program.slice(start),fn=take(tail,marker),changed=fn.replace(from,to);assert.notEqual(changed,fn,label);
 const mf=path.join(work,"bad-"+label+".cpp"),me=path.join(work,"bad-"+label+".exe");fs.writeFileSync(mf,prefix+tail.replace(fn,changed),{flag:"wx"});
 const ma=args.map(a=>a===file?mf:a==="/Fo:"+path.join(work,"contract.obj")?"/Fo:"+path.join(work,"bad-"+label+".obj"):a==="/Fe:"+exe?"/Fe:"+me:a);
 const builtBad=cp.spawnSync(settings.compilerExecutable,ma,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});save("compile-bad-"+label+".json",{status:builtBad.status,error:builtBad.error?.message||null,stdout:builtBad.stdout,stderr:builtBad.stderr});assert.equal(builtBad.status,0,builtBad.stdout+builtBad.stderr);
 const ran=cp.spawnSync(me,[],{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});save("run-bad-"+label+".json",{status:ran.status,error:ran.error?.message||null,stdout:ran.stdout,stderr:ran.stderr});assert.equal(ran.status,41,label+":"+ran.stdout+ran.stderr);assert.match(ran.stderr,/controlled assertion:/);mutants.push({label,exitCode:ran.status});
}
const report={passed:true,work,programSha256:sha(program),production,rows,mutants,compactFullProjectionUnchanged:true,recordSourceUnchanged:true,productChanged:false,newGodotProcesses:0,newCaptures:0,newFormalRuns:0,timingCollected:false,performanceBenefitProved:false,limits:["真实V8及完整生产页／token／地址／canonical控制流；registry、Host、pin disposition及外部回收为受控环境，不代替实际DLL完整验证。","目录次数只对应本受控1024对象×4准入，不是实际scene地址轨迹、指令数或纳秒；仍待完整共享callback接线及真实DLL验证。"]};
save("report.json",report);console.log(JSON.stringify({passed:true,work,rows,productChanged:false}));


};
