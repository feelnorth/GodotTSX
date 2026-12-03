"use strict";
// 固定真实 V8；完整新旧生产 factory / decoder / slot 控制流的受控差分。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),cp=require("node:child_process");
module.exports=function run(){
 const root=path.resolve(__dirname,"../.."),full=p=>path.resolve(root,p),read=p=>require("./v8-method-callback-payload-source.cjs").restore(fs.readFileSync(full(p),"utf8"),path.basename(p)).replace(/\r/g,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 const gate=require("../v8-indexed-callback-data-regression.cjs"),verified=gate.verify(),{take}=gate;
 const bp="native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",ap="native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp",hp="native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h";
 const current={b:read(bp),a:read(ap),h:read(hp)},old={b:verified.restored[bp],a:verified.restored[ap],h:verified.restored[hp]};
 const sharedArena=["bool V8CallbackIdentity::operator==(","uint64_t hash_v8_callback_identity(","V8StableCallbackSlot::V8StableCallbackSlot(","bool encode_v8_typed_receiver_uint32(","bool decode_v8_typed_receiver_uint32(","V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot(","V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot_with_hash(","void V8TypedObjectArena::tombstone_callback_slot(","void *V8TypedObjectArena::resolve_callback_slot(","void *V8TypedObjectArena::resolve_trusted_callback_slot(","bool V8TypedObjectArena::callback_context_valid(","void *V8TypedObjectArena::resolve_callback_slot_fields(","v8::Local<v8::ObjectTemplate> V8TypedObjectArena::callback_data_template(","bool V8TypedObjectArena::consume_callback_data_object_failure_for_test(","bool V8TypedObjectArena::is_owner_thread() const"];
 const sharedBindings=["v8::MaybeLocal<v8::Value> make_v8_callback_data(","void *decode_v8_callback_data(","void *decode_v8_registered_callback_data(","bool snapshot_v8_direct_method_dispatch_impl(","bool snapshot_v8_native_method_entry(","bool snapshot_trusted_v8_direct_property("];
 const production=[];
 function version(ns,s,newer){
  const structs=["enum class V8CallbackTokenKind :","enum class V8CallbackSlotRole :","struct V8CallbackIdentity {","struct V8StableCallbackSlot {"].map(m=>take(s.h,m)+";").join("\n");
  const constants=s.h.slice(s.h.indexOf("inline constexpr uintptr_t kV8TypedReceiverTokenAlignment ="),s.h.indexOf("\nbool encode_v8_typed_receiver_uint32("));
  const arenaFns=sharedArena.map(m=>take(s.a,m));
  if(newer)arenaFns.push(...["bool V8TypedObjectArena::encode_callback_slot_data(","void *V8TypedObjectArena::resolve_indexed_callback_slot("].map(m=>take(s.a,m)));
  const bindingFns=sharedBindings.map(m=>take(s.b,m));
  if(newer)bindingFns.unshift(take(s.b,"void *decode_v8_indexed_callback_data("));
  production.push({version:ns,arenaFunctions:arenaFns.map(sha),bindingFunctions:bindingFns.map(sha)});
  return `namespace ${ns} {\n`+String.raw`
class V8TypedObjectArena;
${structs}
${constants}
constexpr int JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT=2;
struct String {std::string text;String(const char*s):text(s){}String(std::string s):text(std::move(s)){}friend String operator+(const String&a,const String&b){return String(a.text+b.text);}};
void throw_typed_error(v8::Isolate*i,const char*code,const String&message){const auto s=std::string(code)+":"+message.text;i->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8(i,s.c_str()).ToLocalChecked()));}
struct V8DirectTypedMethodData {void*thunk=reinterpret_cast<void*>(1);void*native_plan=reinterpret_cast<void*>(2);};
struct V8DirectTypedMethodDispatchData {uint32_t class_id=42;std::string js_name;const V8DirectTypedMethodData*method=nullptr;uint64_t callback_key=0;};
${take(s.b,"struct V8DirectMethodPlanView {")};
${take(s.b,"struct V8NativeMethodEntryView {")};
enum class JsBradgeTypedScalarKind {NONE,BOOL};
struct V8DirectTypedPropertyData {JsBradgeTypedScalarKind scalar_kind=JsBradgeTypedScalarKind::BOOL;void*scalar_getter=reinterpret_cast<void*>(1);void*scalar_setter=nullptr;void*native_variant_getter=nullptr;void*native_variant_setter=nullptr;};
struct V8DirectTypedPropertyDispatchData {uint32_t class_id=42;std::vector<V8DirectTypedPropertyData*>properties;};
${take(s.b,"struct V8DirectPropertyFastSnapshot {")};
class V8TypedObjectArena {public:
 v8::Isolate*isolate;void*registry=reinterpret_cast<void*>(1);uint32_t arena_runtime_id=7;
 bool owner_thread_is_godot_main_thread=true,disposed=false,runtime_epoch_exhausted=false;
 std::thread::id owner_thread=std::this_thread::get_id();
 std::vector<std::unique_ptr<V8StableCallbackSlot>>callback_slots;std::unordered_set<V8StableCallbackSlot*>callback_slot_membership;
 v8::Global<v8::ObjectTemplate>stable_callback_data_template;
 bool fail_next_callback_slot_allocation=false,fail_next_callback_membership_insert=false,fail_next_callback_data_template=false,fail_next_callback_data_object=false;
 uint64_t fail_callback_data_ordinal=0,callback_data_attempt_count=0,callback_slot_reuse_count=0,callback_slot_hash_collision_count=0;
 mutable uint64_t callback_context_validation_count=0;
 explicit V8TypedObjectArena(v8::Isolate*i):isolate(i){i->SetData(0,this);}
 bool is_owner_thread()const;uint32_t runtime_id()const{return arena_runtime_id;}
 static V8TypedObjectArena*from_isolate(v8::Isolate*i){return i?static_cast<V8TypedObjectArena*>(i->GetData(0)):nullptr;}
 V8StableCallbackSlot*activate_callback_slot(const V8CallbackIdentity&,void*);
 V8StableCallbackSlot*activate_callback_slot_with_hash(const V8CallbackIdentity&,uint64_t,void*);
 void tombstone_callback_slot(V8StableCallbackSlot*);
 bool callback_context_valid(uint32_t)const;
 void*resolve_callback_slot_fields(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 void*resolve_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 void*resolve_trusted_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 v8::Local<v8::ObjectTemplate>callback_data_template();bool consume_callback_data_object_failure_for_test();
 ${newer?"bool encode_callback_slot_data(V8StableCallbackSlot*,uint64_t&)const;void*resolve_indexed_callback_slot(uint64_t,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t* = nullptr)const;":""}
};
${arenaFns.join("\n")}
${bindingFns.join("\n")}
int calls=0;
void Method(const v8::FunctionCallbackInfo<v8::Value>&args){
 ++calls;auto*i=args.GetIsolate();auto data=args.Data();
 const auto kind=V8CallbackTokenKind::DIRECT_METHOD_DISPATCH;const auto role=V8CallbackSlotRole::METHOD;
 int mask=decode_v8_callback_data(i,data,kind,role)?1:0;
 if(decode_v8_registered_callback_data(args,kind,role))mask|=2;
 V8DirectMethodPlanView view;const bool ok=snapshot_v8_direct_method_dispatch_impl(i,data,view,true);
 if(ok)mask|=4;else assert(view.class_id==0&&view.plan==nullptr&&view.method==nullptr);
 V8NativeMethodEntryView native;const bool native_ok=snapshot_v8_native_method_entry(args,native);
 if(native_ok)mask|=8;else assert(native.dispatch.class_id==0&&!native.dispatch.plan&&!native.arena&&native.runtime_epoch==0);
 args.GetReturnValue().Set(mask);
}
void Property(const v8::FunctionCallbackInfo<v8::Value>&args){
 V8DirectPropertyFastSnapshot out;
 const bool ok=snapshot_trusted_v8_direct_property(args.GetIsolate(),args.Data(),V8CallbackSlotRole::PROPERTY_NATIVE_GETTER,args.Length()!=0,out);
 if(!ok)assert(out.arena==nullptr&&out.class_id==0&&out.property==nullptr);
 args.GetReturnValue().Set(ok?int(out.class_id):-1);
}
int Invoke(v8::Local<v8::Context>c,v8::Local<v8::Function>f){v8::Local<v8::Value>r;if(!f->Call(c,v8::Undefined(c->GetIsolate()),0,nullptr).ToLocal(&r))std::abort();return r->Int32Value(c).FromMaybe(-999);}
struct Result {std::vector<int>values;bool data_object;size_t slots;};
Result Exercise(v8::Isolate*i,v8::Local<v8::Context>c,int scenario){
 v8::HandleScope scope(i);V8TypedObjectArena arena(i);V8DirectTypedMethodData method;
 V8DirectTypedMethodDispatchData dispatch;dispatch.method=&method;
 V8CallbackIdentity id;id.kind=V8CallbackTokenKind::DIRECT_METHOD_DISPATCH;id.role=V8CallbackSlotRole::METHOD;id.scope_id=42;id.member_id=7;id.member_name="method";
 if(scenario==3)id.kind=V8CallbackTokenKind::CONSTRUCTOR;
 if(scenario==25)arena.fail_next_callback_slot_allocation=true;
 if(scenario==26)arena.fail_next_callback_membership_insert=true;
 if(scenario==27)arena.fail_next_callback_data_template=true;
 if(scenario==28)arena.fail_next_callback_data_object=true;
 if(scenario==29)arena.fail_callback_data_ordinal=1;
 if(scenario==24)arena.arena_runtime_id=UINT32_MAX;
 v8::TryCatch catcher(i);v8::Local<v8::Value>data;
 if(!make_v8_callback_data(i,id,&dispatch).ToLocal(&data)){
  assert(scenario>=25&&scenario<=29&&catcher.HasCaught());
  for(auto&entry:arena.callback_slots)assert(entry->tombstone&&!entry->payload);
  const bool empty=arena.callback_slots.empty();catcher.Reset();
  return {{-100,empty?0:1},false,arena.callback_slots.size()};
 }
 assert(!catcher.HasCaught());auto f=v8::Function::New(c,Method,data).ToLocalChecked();auto*slot=arena.callback_slots[0].get();
 switch(scenario){
 case 1:slot->owner=nullptr;break;case 2:slot->isolate=nullptr;break;
 case 4:slot->tombstone=true;break;case 5:slot->active_epoch=0;break;case 6:slot->active_epoch=8;break;case 7:slot->payload=nullptr;break;
 case 8:arena.arena_runtime_id=8;break;case 9:arena.registry=nullptr;break;case 10:arena.disposed=true;break;case 11:arena.runtime_epoch_exhausted=true;break;
 case 12:dispatch.method=nullptr;break;case 13:method.thunk=nullptr;method.native_plan=nullptr;break;case 14:method.thunk=nullptr;break;case 15:method.native_plan=nullptr;break;
 case 16:dispatch.class_id=0;break;case 17:arena.owner_thread_is_godot_main_thread=false;break;
 case 18:arena.arena_runtime_id=slot->active_epoch=8;break;
 case 19:{auto*again=arena.activate_callback_slot(id,&dispatch);assert(again==slot);break;}
 case 20:{V8CallbackIdentity other=id;other.member_id=8;auto*collision=arena.activate_callback_slot_with_hash(other,slot->logical_hash,&dispatch);assert(collision&&collision!=slot&&arena.callback_slot_hash_collision_count==1);break;}
 case 21:for(int n=0;n<512;++n){V8CallbackIdentity other=id;other.member_id=100+n;other.member_name="grow";assert(arena.activate_callback_slot(other,&dispatch));}break;
 case 22:i->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);break;
 case 23:arena.arena_runtime_id=slot->active_epoch=8;slot->payload=&dispatch;break;
 }
 const int mask=Invoke(c,f);std::vector<int>values{mask};
 values.push_back(decode_v8_callback_data(i,data,V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,static_cast<V8CallbackSlotRole>(255))?1:0);
 values.push_back(decode_v8_callback_data(i,data,V8CallbackTokenKind::CONSTRUCTOR,V8CallbackSlotRole::METHOD)?1:0);
 if(scenario==18||scenario==23){auto d=make_v8_callback_data(i,id,&dispatch).ToLocalChecked();auto fresh=v8::Function::New(c,Method,d).ToLocalChecked();values.push_back(Invoke(c,fresh));assert(mask==0&&values.back()==15);}
 // Data 的实例是不同表示，语义与同一个 slot 的错误输出逐项比较。
 return {values,data->IsObject(),arena.callback_slots.size()};
}
std::vector<int> Properties(v8::Isolate*i,v8::Local<v8::Context>c){
 v8::HandleScope scope(i);V8TypedObjectArena arena(i);V8DirectTypedPropertyData p;V8DirectTypedPropertyDispatchData d;d.properties.push_back(&p);
 V8CallbackIdentity id;id.kind=V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH;id.role=V8CallbackSlotRole::PROPERTY_NATIVE_GETTER;id.scope_id=42;id.member_id=8;
 auto data=make_v8_callback_data(i,id,&d).ToLocalChecked();auto f=v8::Function::New(c,Property,data).ToLocalChecked();std::vector<int>out{Invoke(c,f)};
 p.scalar_getter=nullptr;out.push_back(Invoke(c,f));p.native_variant_getter=reinterpret_cast<void*>(1);out.push_back(Invoke(c,f));
 d.properties.push_back(&p);out.push_back(Invoke(c,f));d.properties.resize(1);d.properties[0]=nullptr;out.push_back(Invoke(c,f));return out;
}
int AllRoles(v8::Isolate*i,v8::Local<v8::Context>c){
 v8::HandleScope scope(i);V8TypedObjectArena arena(i);int payload=91,count=0;
 for(uint32_t kind=1;kind<=11;++kind)for(uint8_t role=1;role<=15;++role){
  V8CallbackIdentity id;id.kind=static_cast<V8CallbackTokenKind>(kind);id.role=static_cast<V8CallbackSlotRole>(role);id.scope_id=42;id.member_id=count+1;
  auto data=make_v8_callback_data(i,id,&payload).ToLocalChecked();assert(decode_v8_callback_data(i,data,id.kind,id.role)==&payload);
  assert(decode_v8_callback_data(i,data,id.kind,V8CallbackSlotRole::NONE)==nullptr);++count;
 }
 return count;
}
${newer?String.raw`
int InvalidTokens(v8::Isolate*i){
 v8::HandleScope scope(i);V8TypedObjectArena arena(i);int payload=1;V8CallbackIdentity id;id.kind=V8CallbackTokenKind::DIRECT_METHOD_DISPATCH;id.role=V8CallbackSlotRole::METHOD;
 auto data=make_v8_callback_data(i,id,&payload).ToLocalChecked();auto*s=arena.callback_slots[0].get();uint64_t token=0;assert(arena.encode_callback_slot_data(s,token));int n=0;
 for(uint64_t bad:{uint64_t(0),uint64_t(uint32_t(token)),(uint64_t(8)<<32),(uint64_t(7)<<32)|UINT32_MAX}){uint32_t e=19;assert(!arena.resolve_indexed_callback_slot(bad,id.kind,id.role,&e)&&e==0);++n;}
 auto negative=v8::BigInt::New(i,-1);assert(!decode_v8_callback_data(i,negative,id.kind,id.role));++n;
 uint64_t words[2]={token,1};auto overflow=v8::BigInt::NewFromWords(i->GetCurrentContext(),0,2,words).ToLocalChecked();assert(!decode_v8_callback_data(i,overflow,id.kind,id.role));++n;
 uint64_t ignored=1;assert(!arena.encode_callback_slot_data(reinterpret_cast<V8StableCallbackSlot*>(uintptr_t(16)),ignored)&&ignored==0);++n;
 bool rejected=false;std::thread wrong([&]{rejected=!arena.resolve_indexed_callback_slot(token,id.kind,id.role);});wrong.join();assert(rejected);++n;
 return n;
}
`:""}
}
`;
 }
 const head=String.raw`#include <v8.h>
#include <libplatform/libplatform.h>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <memory>
#include <new>
#include <string>
#include <thread>
#include <unordered_set>
#include <vector>
#include <utility>
#define JSBRADGE_ENABLE_TEST_PROBES 1
#undef assert
#define assert(test) do {if(!(test)){std::fprintf(stderr,"controlled assertion: %s at %d\n",#test,__LINE__);std::exit(41);}}while(false)
`;
 const main=String.raw`
int main(int argc,char**argv){
 const bool jitless=argc==2&&std::strcmp(argv[1],"--jitless")==0;
 v8::V8::SetFlagsFromString(jitless?"--expose-gc --jitless --max-old-space-size=128":"--expose-gc --max-old-space-size=128");
 v8::V8::InitializeICUDefaultLocation(argv[0]);auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();
 auto allocator=std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());v8::Isolate::CreateParams p;p.array_buffer_allocator=allocator.get();auto*i=v8::Isolate::New(p);
 int comparisons=0;
 {
  v8::Isolate::Scope entered(i);v8::HandleScope scope(i);auto c=v8::Context::New(i);v8::Context::Scope context(c);
  const int expected[]={15,0,0,0,0,0,0,0,0,0,0,0,3,3,15,7,15,0,0,15,15,15,15,0,15};
  for(int scenario=0;scenario<30;++scenario){auto a=old_flow::Exercise(i,c,scenario);auto b=new_flow::Exercise(i,c,scenario);assert(a.values==b.values&&a.slots==b.slots);if(scenario<25){assert(a.data_object&&!b.data_object);assert(a.values[0]==expected[scenario]);}else assert(a.values[0]==-100);++comparisons;}
  const std::vector<int> expectedProperties{42,-1,42,-1,-1};assert(old_flow::Properties(i,c)==expectedProperties&&new_flow::Properties(i,c)==expectedProperties);++comparisons;
  assert(old_flow::AllRoles(i,c)==165&&new_flow::AllRoles(i,c)==165);comparisons+=165;
  const int invalid=new_flow::InvalidTokens(i);assert(invalid==8);comparisons+=invalid;
  assert(sizeof(old_flow::V8StableCallbackSlot)==sizeof(new_flow::V8StableCallbackSlot));
  std::printf("{\"v8\":\"%s\",\"jitless\":%s,\"comparisons\":%d,\"oldSlotBytes\":%zu,\"newSlotBytes\":%zu,\"failures\":0,\"timingCollected\":false}\n",v8::V8::GetVersion(),jitless?"true":"false",comparisons,sizeof(old_flow::V8StableCallbackSlot),sizeof(new_flow::V8StableCallbackSlot));
 }
 i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();return 0;
}
`;
 const program=head+version("old_flow",old,false)+version("new_flow",current,true)+main;
 const work=fs.mkdtempSync(full(".generated-checks/v8-indexed-callback-data-")),file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json").replace(/^\uFEFF/u,""));
 const sdk=full(".third_party_cache/puerts-backend-v8/v8_13.6.233.17"),lib=path.join(sdk,"Lib/Win64/wee8.lib");assert.equal(sha(fs.readFileSync(lib)),"6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea");
 let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;++n)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 env.VSLANG="1033";
 const write=(p,v)=>fs.writeFileSync(path.join(work,p),JSON.stringify(v,null,2)+"\n",{flag:"wx"});
 const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8","/Zc:__cplusplus","/DBUILDING_V8_SHARED","/DPLATFORM_WINDOWS","/DNOMINMAX","/D_ITERATOR_DEBUG_LEVEL=0","/DJSBRADGE_NATIVE_CALL_SPEED=1","/I"+path.join(sdk,"Inc"),file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe,"/link","/INCREMENTAL:NO",lib,"winmm.lib","dbghelp.lib","shlwapi.lib"];
 const built=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});write("compile.json",{command:[settings.compilerExecutable,...args],status:built.status,error:built.error?.message||null,stdout:built.stdout,stderr:built.stderr});assert.equal(built.status,0,built.stdout+built.stderr);
 const rows=[];for(const mode of ["default","jitless"]){const argv=mode==="jitless"?["--jitless"]:[],ran=cp.spawnSync(exe,argv,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});write("run-"+mode+".json",{command:[exe,...argv],status:ran.status,error:ran.error?.message||null,stdout:ran.stdout,stderr:ran.stderr});assert.equal(ran.error,undefined);assert.equal(ran.status,0,ran.stdout+ran.stderr);assert.equal(ran.stderr,"");const result=JSON.parse(ran.stdout.trim());assert.ok(result.v8.startsWith("13.6.233.17"));assert.equal(result.jitless,mode==="jitless");assert.equal(result.comparisons,204);rows.push(result);}
 for(const[p,source]of [[bp,current.b],[ap,current.a],[hp,current.h]])assert.equal(read(p),source);
 const mutants=[];
 for(const [label,marker,from,to]of[
  ["epoch","void *V8TypedObjectArena::resolve_indexed_callback_slot(","candidate, expected_kind, expected_role, captured_epoch);","candidate, expected_kind, expected_role, arena_runtime_id);"],
  ["role","void *V8TypedObjectArena::resolve_callback_slot_fields(","candidate->identity.role != expected_role ||","false ||"],
  ["lossless","void *decode_v8_indexed_callback_data(","return lossless ? arena->resolve_indexed_callback_slot(","return true ? arena->resolve_indexed_callback_slot("],
 ]){
  const start=program.indexOf("namespace new_flow {"),prefix=program.slice(0,start),tail=program.slice(start),fn=take(tail,marker),changed=fn.replace(from,to);assert.notEqual(changed,fn);
  const mutated=prefix+tail.replace(fn,changed),mf=path.join(work,"mutant-"+label+".cpp"),me=path.join(work,"mutant-"+label+".exe");fs.writeFileSync(mf,mutated,{flag:"wx"});
  const ma=args.map(a=>a===file?mf:a==="/Fo:"+path.join(work,"contract.obj")?"/Fo:"+path.join(work,"mutant-"+label+".obj"):a==="/Fe:"+exe?"/Fe:"+me:a);
  const mb=cp.spawnSync(settings.compilerExecutable,ma,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});write("compile-mutant-"+label+".json",{status:mb.status,error:mb.error?.message||null,stdout:mb.stdout,stderr:mb.stderr});assert.equal(mb.status,0,mb.stdout+mb.stderr);
  const mr=cp.spawnSync(me,[],{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});write("run-mutant-"+label+".json",{status:mr.status,error:mr.error?.message||null,stdout:mr.stdout,stderr:mr.stderr});assert.equal(mr.error,undefined);assert.equal(mr.status,41);assert.match(mr.stderr,/controlled assertion:/);mutants.push({label,rejected:true,exitCode:mr.status});
 }
 const report={passed:true,work:path.relative(root,work).replaceAll("\\","/"),productionFunctions:production,programSha256:sha(program),rows,mutants,runtimeLaunched:false,formalBenchmark:false,timingCollected:false,performanceBenefitProved:false,limits:["完整生产factory/decoder/slot控制流与固定真实V8；registry、Thread owner环境、Method/Property载荷及错误格式化为受控替身，不代表真实Host/GC并发或产品完整ABI。","实际生产epoch分配器的全局唯一及vector不重排由三全文件源码门约束，模型不是任意伪造重复epoch的跨arena安全证明。","slot96字节布局只对当前MSVC与固定Windows头，不转移Android/小游戏资格。","未运行产品DLL或Godot，未计时、未采集CPU或重跑正式测试。"]};write("report.json",report);console.log(JSON.stringify({passed:true,work:report.work,comparisons:rows.reduce((n,r)=>n+r.comparisons,0),mutants,reportSha256:sha(fs.readFileSync(path.join(work,"report.json"))),performanceBenefitProved:false}));return report;
};
if(require.main===module)module.exports();
