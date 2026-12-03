"use strict";
// 固定真实V8，完整生产metadata factory/decoder/snapshot与ab51对照；不运行Godot。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),cp=require("node:child_process");
module.exports=function run(){
const root=path.resolve(__dirname,"../.."),source=require("./v8-method-callback-payload-source.cjs"),{take}=source,after=source.loadNormalized(),p={after,before:Object.fromEntries(source.baseline.rows.map(r=>[r.key,source.restore(after[r.key],r.name)]))};
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const arenaMarkers=["bool V8CallbackIdentity::operator==(","uint64_t hash_v8_callback_identity(","V8StableCallbackSlot::V8StableCallbackSlot(","bool encode_v8_typed_receiver_uint32(","bool decode_v8_typed_receiver_uint32(","V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot(","V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot_with_hash(","void V8TypedObjectArena::tombstone_callback_slot(","bool V8TypedObjectArena::callback_context_valid(","void *V8TypedObjectArena::resolve_callback_slot(","void *V8TypedObjectArena::resolve_trusted_callback_slot(","void *V8TypedObjectArena::resolve_callback_slot_fields(","bool V8TypedObjectArena::encode_callback_slot_data(","void *V8TypedObjectArena::resolve_indexed_callback_slot(","v8::Local<v8::ObjectTemplate> V8TypedObjectArena::callback_data_template(","bool V8TypedObjectArena::consume_callback_data_object_failure_for_test(","bool V8TypedObjectArena::is_owner_thread() const","bool V8TypedObjectArena::add_direct_method_candidate("];
const bindingMarkers=["v8::MaybeLocal<v8::Value> make_v8_callback_data(","void *decode_v8_indexed_callback_data(","void *decode_v8_callback_data(","bool snapshot_v8_direct_method_dispatch_impl(","bool snapshot_v8_direct_method_dispatch(","bool snapshot_v8_trusted_direct_method_dispatch(","bool snapshot_v8_registered_direct_method_dispatch(","bool snapshot_v8_native_method_entry("];
const provenance=[];
function world(ns,s,newer){
 const types=["enum class V8CallbackTokenKind :","enum class V8CallbackSlotRole :","struct V8CallbackIdentity {","struct V8StableCallbackSlot {","struct V8DirectTypedMethodDispatchData {"].map(m=>take(s.h,m)+";").join("\n");
 const constants=s.h.slice(s.h.indexOf("inline constexpr uintptr_t kV8TypedReceiverTokenAlignment ="),s.h.indexOf("\nbool encode_v8_typed_receiver_uint32("));
 const af=arenaMarkers.map(m=>take(s.a,m)),bf=bindingMarkers.map(m=>take(s.b,m));
 if(newer){bf.splice(1,0,take(s.b,"v8::MaybeLocal<v8::Value> make_v8_registered_binding_callback_data("));bf.splice(3,0,take(s.b,"V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data("));}
 provenance.push({ns,arena:af.map(sha),bindings:bf.map(sha)});
 return `namespace ${ns} {\n`+String.raw`
class V8TypedObjectArena;
enum class JsBradgeTypedDisposalMode {NONE,DEFERRED_QUEUE_FREE};
struct V8DirectTypedMethodData {uint32_t declaring_class_id=42,method_id=7;void*thunk=reinterpret_cast<void*>(1);void*native_plan=reinterpret_cast<void*>(2);void*direct_required_object_thunk=nullptr;void*direct_destructive_thunk=nullptr;JsBradgeTypedDisposalMode disposal_mode=JsBradgeTypedDisposalMode::NONE;uint64_t packed_array_signature=0;int required_argument_count=0,argument_count=0;bool is_vararg=false,container_transaction=false;};
${types}
${constants}
constexpr int JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT=2;
struct String {std::string text;String(const char*s):text(s){}String(std::string s):text(std::move(s)){}friend String operator+(const String&a,const String&b){return String(a.text+b.text);}};
void throw_typed_error(v8::Isolate*i,const char*code,const String&message){const auto s=std::string(code)+":"+message.text;i->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8(i,s.c_str()).ToLocalChecked()));}
${take(s.b,"struct V8DirectMethodPlanView {")};
${take(s.b,"struct V8NativeMethodEntryView {")};
int generated_godot_typed_class_compatibility(uint32_t a,uint32_t b){return a==b?1:0;}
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
 V8StableCallbackSlot*activate_callback_slot(const V8CallbackIdentity&,void*);V8StableCallbackSlot*activate_callback_slot_with_hash(const V8CallbackIdentity&,uint64_t,void*);
 void tombstone_callback_slot(V8StableCallbackSlot*);
 private:bool callback_context_valid(uint32_t)const;
 public:
 ${newer?take(s.h,"bool registered_method_callback_epoch_valid("):""}
 void*resolve_callback_slot_fields(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 void*resolve_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 void*resolve_trusted_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 bool encode_callback_slot_data(V8StableCallbackSlot*,uint64_t&)const;void*resolve_indexed_callback_slot(uint64_t,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t* = nullptr)const;
 v8::Local<v8::ObjectTemplate>callback_data_template();bool consume_callback_data_object_failure_for_test();
 bool add_direct_method_candidate(V8DirectTypedMethodDispatchData*,V8DirectTypedMethodData*);
};
${af.join("\n")}
${bf.join("\n")}
v8::MaybeLocal<v8::Value> Publish(v8::Isolate*i,const V8CallbackIdentity&id,V8DirectTypedMethodDispatchData*d){return ${newer?"make_v8_registered_binding_callback_data":"make_v8_callback_data"}(i,id,d);}
struct ProtectedDispatch {void*page=nullptr;V8DirectTypedMethodDispatchData*value=nullptr;bool alive=true;ProtectedDispatch(){page=VirtualAlloc(nullptr,4096,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);check(page!=nullptr);value=new(page)V8DirectTypedMethodDispatchData;}void forbid(){check(alive);value->~V8DirectTypedMethodDispatchData();alive=false;DWORD old=0;check(VirtualProtect(page,4096,PAGE_NOACCESS,&old)!=0);}~ProtectedDispatch(){if(alive)value->~V8DirectTypedMethodDispatchData();check(VirtualFree(page,0,MEM_RELEASE)!=0);}};
V8TypedObjectArena*ga=nullptr;V8DirectTypedMethodDispatchData*gd=nullptr;V8DirectTypedMethodData*gm=nullptr;ProtectedDispatch*gp=nullptr;int action=0,host_calls=0;
V8CallbackIdentity Identity(){V8CallbackIdentity id;id.kind=V8CallbackTokenKind::DIRECT_METHOD_DISPATCH;id.role=V8CallbackSlotRole::METHOD;id.scope_id=42;id.member_id=7;id.member_name="method";return id;}
void allocation_failure(v8::Isolate*i,V8TypedObjectArena&a,V8DirectTypedMethodDispatchData*d){v8::TryCatch catcher(i);a.fail_next_callback_data_object=true;v8::Local<v8::Value>v;check(!Publish(i,Identity(),d).ToLocal(&v)&&catcher.HasCaught());v8::String::Utf8Value message(i,catcher.Exception());check(std::string(*message).find("JSB_CALLBACK_DATA_ALLOCATION_FAILED")!=std::string::npos);catcher.Reset();}
void Getter(v8::Local<v8::Name>,const v8::PropertyCallbackInfo<v8::Value>&info){
 auto*i=info.GetIsolate();if(action==1)++ga->arena_runtime_id;else if(action==2)ga->disposed=true;
 else if(action==3)allocation_failure(i,*ga,gd);else if(action==4)gd->method=nullptr;else if(action==5)++gd->class_id;
 else if(action==6){v8::Local<v8::Value>data;check(Publish(i,Identity(),gd).ToLocal(&data));}
 else if(action==7)ga->registry=nullptr;else if(action==8){ga->disposed=true;gp->forbid();}
 info.GetReturnValue().Set(1);
}
void Method(const v8::FunctionCallbackInfo<v8::Value>&args){
 V8DirectMethodPlanView before;int mask=0;
 if(snapshot_v8_registered_direct_method_dispatch(args,before)){
  bool accepted=true;
  if(args.Length()!=0){v8::Local<v8::Value>v;if(!args[0].As<v8::Object>()->Get(args.GetIsolate()->GetCurrentContext(),v8::String::NewFromUtf8Literal(args.GetIsolate(),"value")).ToLocal(&v))return;
   V8DirectMethodPlanView after;accepted=snapshot_v8_registered_direct_method_dispatch(args,after)&&after.plan==before.plan&&after.method==before.method&&after.class_id==before.class_id;
  }
  if(accepted){mask|=1;V8NativeMethodEntryView native;if(snapshot_v8_native_method_entry(args,native)){check(native.runtime_epoch==ga->runtime_id()&&native.arena==ga);mask|=2;}
   V8DirectMethodPlanView direct;if(snapshot_v8_trusted_direct_method_dispatch(args.GetIsolate(),args.Data(),direct))mask|=4;++host_calls;
  }
 }
 args.GetReturnValue().Set(mask);
}
int Invoke(v8::Local<v8::Context>c,v8::Local<v8::Function>f,bool getter=false){v8::Local<v8::Value>r;v8::Local<v8::Value>arg;if(getter){auto o=v8::Object::New(c->GetIsolate());check(o->SetNativeDataProperty(c,v8::String::NewFromUtf8Literal(c->GetIsolate(),"value"),Getter).FromMaybe(false));arg=o;}check(f->Call(c,v8::Undefined(c->GetIsolate()),getter?1:0,getter?&arg:nullptr).ToLocal(&r));return r->Int32Value(c).FromMaybe(-999);}
std::vector<int> Exercise(v8::Isolate*i,v8::Local<v8::Context>c,int scenario){
 v8::HandleScope scope(i);V8TypedObjectArena arena(i);ProtectedDispatch protected_d;auto&d=*protected_d.value;V8DirectTypedMethodData m;d.class_id=42;d.js_name="method";check(arena.add_direct_method_candidate(&d,&m));ga=&arena;gd=&d;gm=&m;gp=&protected_d;action=0;host_calls=0;
 if(scenario==12)arena.arena_runtime_id=UINT32_MAX;
 auto data=Publish(i,Identity(),&d).ToLocalChecked();auto f=v8::Function::New(c,Method,data).ToLocalChecked();std::vector<int>extra;
 switch(scenario){
 case 1:arena.registry=nullptr;break;case 2:arena.disposed=true;break;case 3:++arena.arena_runtime_id;break;case 4:arena.arena_runtime_id=0;break;case 5:arena.runtime_epoch_exhausted=true;break;case 6:arena.owner_thread_is_godot_main_thread=false;break;
 case 7:arena.owner_thread=std::thread::id();break;case 8:d.method=nullptr;break;case 9:m.thunk=nullptr;m.native_plan=nullptr;break;case 10:m.native_plan=nullptr;break;case 11:m.thunk=nullptr;break;
 case 13:i->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);break;
 case 14:for(int n=0;n<512;++n){V8CallbackIdentity other=Identity();other.member_id=100+n;other.member_name="other";check(arena.activate_callback_slot(other,&m)!=nullptr);}break;
 case 15:{auto fresh=Publish(i,Identity(),&d).ToLocalChecked();extra.push_back(Invoke(c,v8::Function::New(c,Method,fresh).ToLocalChecked()));break;}
 case 16:allocation_failure(i,arena,&d);break;
 case 17:{V8DirectTypedMethodDispatchData other=d;V8DirectTypedMethodData om=m;om.method_id=8;other.method=&om;other.js_name="other";V8CallbackIdentity id=Identity();id.member_id=8;id.member_name="other";v8::TryCatch catcher(i);arena.fail_next_callback_data_object=true;v8::Local<v8::Value>ignored;check(!Publish(i,id,&other).ToLocal(&ignored)&&catcher.HasCaught());catcher.Reset();break;}
 case 18:allocation_failure(i,arena,&d);check(arena.add_direct_method_candidate(&d,&m));break;
 case 19:action=1;break;case 20:action=2;break;case 21:action=3;break;case 22:action=4;break;case 23:action=5;break;case 24:action=6;break;case 25:action=7;break;case 26:action=8;break;
 case 27:arena.disposed=true;protected_d.forbid();break;case 28:++arena.arena_runtime_id;protected_d.forbid();break;
 case 29:arena.runtime_epoch_exhausted=true;protected_d.forbid();break;
 case 30:{d.~V8DirectTypedMethodDispatchData();new(&d)V8DirectTypedMethodDispatchData;d.class_id=42;d.js_name="method";d.method=&m;++arena.arena_runtime_id;auto fresh=Publish(i,Identity(),&d).ToLocalChecked();extra.push_back(Invoke(c,v8::Function::New(c,Method,fresh).ToLocalChecked()));break;}
 }
 const int mask=Invoke(c,f,scenario>=19&&scenario<=26);extra.insert(extra.begin(),mask);extra.push_back(host_calls);
 if(scenario==16||scenario==18||scenario==21){auto fresh=Publish(i,Identity(),&d).ToLocalChecked();extra.push_back(Invoke(c,f));extra.push_back(Invoke(c,v8::Function::New(c,Method,fresh).ToLocalChecked()));check(extra[0]==0&&extra[2]==7&&extra[3]==7);}
 return extra;
}
int BoundaryCases(v8::Isolate*i,v8::Local<v8::Context>c){
 v8::HandleScope scope(i);V8TypedObjectArena arena(i);V8DirectTypedMethodData m;V8DirectTypedMethodDispatchData d;d.class_id=42;d.js_name="method";d.method=&m;ga=&arena;
 auto id=Identity();auto data=Publish(i,id,&d).ToLocalChecked();
 check(data->IsObject()==${newer?"true":"false"});
 check(arena.callback_slots.size()==${newer?"0":"1"});
 V8DirectMethodPlanView public_out;check(snapshot_v8_direct_method_dispatch(i,data,public_out)==${newer?"false":"true"});
 if(${newer?"true":"false"})check(!decode_v8_callback_data(i,data,id.kind,id.role));
 auto fake_template=v8::ObjectTemplate::New(i);fake_template->SetInternalFieldCount(2);auto fake=fake_template->NewInstance(c).ToLocalChecked();void*epoch=nullptr;check(encode_v8_typed_receiver_uint32(arena.runtime_id(),epoch));fake->SetAlignedPointerInInternalField(0,reinterpret_cast<void*>(16));fake->SetAlignedPointerInInternalField(1,epoch);
 check(!decode_v8_callback_data(i,fake,id.kind,id.role));check(!snapshot_v8_direct_method_dispatch(i,fake,public_out));
 check(!snapshot_v8_direct_method_dispatch(i,v8::Object::New(i),public_out));
 // .call/.bind只能改变receiver/arguments，不能替换V8的registered Data。
 auto f=v8::Function::New(c,Method,data).ToLocalChecked();check(Invoke(c,f)==7);
 // 不同kind/role、销毁及identity不匹配仍是原slot表示。
 for(int n=0;n<4;n++){auto other=id;if(n==0)other.kind=V8CallbackTokenKind::DIRECT_SIGNAL;if(n==1)other.role=V8CallbackSlotRole::SIGNAL;if(n==2)m.disposal_mode=JsBradgeTypedDisposalMode::DEFERRED_QUEUE_FREE;if(n==3)other.member_id=99;auto v=Publish(i,other,&d).ToLocalChecked();check(v->IsBigInt());check(decode_v8_callback_data(i,v,other.kind,other.role)==&d);m.disposal_mode=JsBradgeTypedDisposalMode::NONE;}
 // 真实不同arena epoch拒绝旧Data；此处不伪造全局epoch重号。
 {V8TypedObjectArena other(i);other.arena_runtime_id=8;ga=&other;check(Invoke(c,f)==0);}i->SetData(0,&arena);ga=&arena;
 // 移除的slot分配不再被模拟；原slot failure依旧在保留的消费者触发。
 if(${newer?"true":"false"}){arena.fail_next_callback_slot_allocation=true;check(Publish(i,id,&d).ToLocalChecked()->IsObject());auto other=id;other.role=V8CallbackSlotRole::SIGNAL;other.member_id=1001;v8::TryCatch caught(i);v8::Local<v8::Value>v;check(!Publish(i,other,&d).ToLocal(&v)&&caught.HasCaught());caught.Reset();}
 return 1;
}
}
`;
}
const common=String.raw`#include <v8.h>
#include <libplatform/libplatform.h>
#include <windows.h>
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
static uint64_t checks=0;
#define check(test) do{++checks;if(!(test)){std::fprintf(stderr,"controlled assertion: %s at %d\n",#test,__LINE__);std::exit(41);}}while(false)
`;
const main=String.raw`
int main(int argc,char**argv){
 const bool jitless=argc==2&&std::strcmp(argv[1],"--jitless")==0;v8::V8::SetFlagsFromString(jitless?"--expose-gc --jitless --max-old-space-size=128":"--expose-gc --max-old-space-size=128");
 v8::V8::InitializeICUDefaultLocation(argv[0]);auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();auto allocator=std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());v8::Isolate::CreateParams p;p.array_buffer_allocator=allocator.get();auto*i=v8::Isolate::New(p);
 {v8::Isolate::Scope entered(i);v8::HandleScope scope(i);auto c=v8::Context::New(i);v8::Context::Scope context(c);
 const int expected[]={7,0,0,0,0,0,0,0,0,0,5,7,7,7,7,7,0,7,0,0,0,0,0,0,7,0,0,0,0,0,0};
 for(int s=0;s<31;s++){auto old=old_flow::Exercise(i,c,s),now=new_flow::Exercise(i,c,s);check(old==now);check(now[0]==expected[s]);}
 check(old_flow::BoundaryCases(i,c)==1&&new_flow::BoundaryCases(i,c)==1);
 std::printf("{\"v8\":\"%s\",\"jitless\":%s,\"scenarios\":31,\"checks\":%llu,\"oldDispatchBytes\":%zu,\"newDispatchBytes\":%zu,\"failures\":0,\"timingCollected\":false}\n",v8::V8::GetVersion(),jitless?"true":"false",(unsigned long long)checks,sizeof(old_flow::V8DirectTypedMethodDispatchData),sizeof(new_flow::V8DirectTypedMethodDispatchData));}
 i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();return 0;
}
`;
const program=common+world("old_flow",p.before,false)+world("new_flow",p.after,true)+main;
const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-method-callback-payload-")),file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});
const write=(name,v)=>fs.writeFileSync(path.join(work,name),JSON.stringify(v,null,2)+"\n",{flag:"wx"});
const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));
const sdk=path.join(root,".third_party_cache/puerts-backend-v8/v8_13.6.233.17"),lib=path.join(sdk,"Lib/Win64/wee8.lib");checkLibrary();
function checkLibrary(){assert.equal(sha(fs.readFileSync(lib)),"6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea");}
let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;n++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});assert.equal(setup.status,0,setup.stderr);
const env={...process.env,VSLANG:"1033"};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8","/Zc:__cplusplus","/DBUILDING_V8_SHARED","/DPLATFORM_WINDOWS","/DNOMINMAX","/D_ITERATOR_DEBUG_LEVEL=0","/DJSBRADGE_NATIVE_CALL_SPEED=1","/I"+path.join(sdk,"Inc"),file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe,"/link","/INCREMENTAL:NO",lib,"winmm.lib","dbghelp.lib","shlwapi.lib"];
function compile(args,name){const r=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});write(name,{args,status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});assert.equal(r.status,0,r.stdout+r.stderr);}
compile(args,"compile.json");const rows=[];
for(const mode of ["default","jitless"]){const r=cp.spawnSync(exe,mode==="jitless"?["--jitless"]:[],{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});write("run-"+mode+".json",{status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});assert.equal(r.error,undefined);assert.equal(r.status,0,r.stdout+r.stderr);assert.equal(r.stderr,"");const row=JSON.parse(r.stdout.trim());assert.ok(row.v8.startsWith("13.6.233.17"));assert.equal(row.scenarios,31);rows.push(row);console.log(JSON.stringify({mode,...row}));}
const mutants=[];
for(const [label,marker,from,to,accessViolation]of [
 ["active","V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(","!dispatch->method_callback_active","false",false],
 ["epoch","bool registered_method_callback_epoch_valid(","captured_epoch == arena_runtime_id","true",false],
 ["owner","bool registered_method_callback_epoch_valid(","return callback_context_valid(captured_epoch) &&","return true &&",false],
 ["failure-invalidates","v8::MaybeLocal<v8::Value> make_v8_registered_binding_callback_data(","dispatch->method_callback_active = false;","dispatch->method_callback_active = true;",false],
 ["early-pointer","V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(","  uint32_t captured_epoch = 0;","  auto *early = static_cast<V8DirectTypedMethodDispatchData *>(callback_data->GetAlignedPointerFromInternalField(0));\n  if (!early->method_callback_active) return nullptr;\n  uint32_t captured_epoch = 0;",true],
 ]){
 const begin=program.indexOf("namespace new_flow {"),prefix=program.slice(0,begin),tail=program.slice(begin),body=take(tail,marker);assert.equal(body.split(from).length,2);
 const mutated=prefix+tail.replace(body,body.replace(from,to)),mf=path.join(work,"mutant-"+label+".cpp"),me=path.join(work,"mutant-"+label+".exe");fs.writeFileSync(mf,mutated,{flag:"wx"});
 compile(args.map(a=>a===file?mf:a==="/Fo:"+path.join(work,"contract.obj")?"/Fo:"+path.join(work,"mutant-"+label+".obj"):a==="/Fe:"+exe?"/Fe:"+me:a),"compile-mutant-"+label+".json");
 const r=cp.spawnSync(me,[],{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});write("run-mutant-"+label+".json",{status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});assert.equal(r.error,undefined);assert.notEqual(r.status,0);if(!accessViolation){assert.equal(r.status,41);assert.match(r.stderr,/controlled assertion:/);}mutants.push({label,status:r.status,rejected:true});console.log(JSON.stringify(mutants.at(-1)));
}
const report={passed:true,work:path.relative(root,work).replaceAll("\\","/"),rows,mutants,provenance,programSha256:sha(program),productSourcesWritten:false,runtimeLaunched:false,newCaptures:0,formalBenchmark:false,timingCollected:false,performanceBenefitProved:false,limits:["完整生产metadata factory/slot/decoder/snapshot；arena owner、registry、错误格式化与method载荷为受控替身。","getter重入区间按原plan/method/class复核；不是完整Godot Host/GC并发和实际Runtime ABI证明，后续原14组门不可省略。","旧metadata的实际释放用PAGE_NOACCESS页；合法新arena用不同epoch，不伪造全局epoch重号。","默认及jitless仅固定Windows V8执行模式，不授予冻结平台资格；没有计时、CPU/V8采集或正式样本。"]};write("report.json",report);console.log(JSON.stringify({passed:true,work:report.work,checks:rows.map(r=>r.checks),mutants:mutants.length,productSourcesWritten:false}));

return report;
};
if(require.main===module)module.exports();
