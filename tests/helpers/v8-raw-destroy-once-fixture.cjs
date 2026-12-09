"use strict";
// 编译完整旧／新生产事务。外部V8／Host／回收为有界替身，不采集耗时。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function run(){
 const src=require("../v8-raw-destroy-once-regression.cjs"),{binding,arena,header}=src.run(),root=path.resolve(__dirname,"../..");
 const reference=fs.readFileSync(path.join(root,"tests/fixtures/v8-raw-destroy-reference.inc"),"utf8").replace(/\r/g,"");
 const sha=bytes=>crypto.createHash("sha256").update(bytes).digest("hex");
 const names=["dispose_validated_receiver","explicitly_destroy_validated_raw_engine_record_on_owner_thread","destroy_validated_raw_engine_record_on_owner_thread","tombstone_host_binding_before_release","clear_published_receiver_token"];
 const prelude=String.raw`
struct Scenario { int fault=0; bool gc=false; bool empty_global=false; bool pinned=false; };
`;
 const world=String.raw`
struct String { std::string v; String()=default; String(const char*s):v(s){} String(std::string s):v(std::move(s)){} static String num_int64(int64_t n){return std::to_string(n);} friend String operator+(const String&a,const String&b){return a.v+b.v;} };
struct ObjectID { uint64_t id=17; bool is_valid()const{return id!=0;} };
enum class V8TypedObjectOwnership { JS_OWNED_OBJECT, ENGINE_OWNED_OBJECT, REF_COUNTED_OBJECT, NAMESPACE_OBJECT };
enum class V8ImmediateDisposalResult { OBJECT_DISPOSED, REF_COUNTED, COMMIT_FAILED, COMMITTED, GENERATION_EXHAUSTED };
enum class GodotTSXTypedError { JSB_TYPE_MISMATCH };
struct GodotTSXTypedCallResult { GodotTSXTypedError error; String message; };
struct V8TypedObjectArena;
struct Object { void *_owner=reinterpret_cast<void*>(uintptr_t(0x9000)); };
struct FaultAtomic {
 bool value=false; mutable int reads=0; int die_on_read=0;
 bool load(std::memory_order=std::memory_order_seq_cst)const{++reads;return value||(die_on_read!=0&&reads>=die_on_read);}
 void store(bool v,std::memory_order=std::memory_order_seq_cst){value=v;}
};
namespace v8 {
 struct Isolate{}; struct Value{}; template<class T> struct FunctionCallbackInfo {};
 template<class T> struct Local { T*p=nullptr; bool IsEmpty()const{return p==nullptr;} T*operator->()const{return p;} };
 struct Object { void*token=nullptr; int fields=2,clears=0,restores=0; int InternalFieldCount()const{return fields;} void SetAlignedPointerInInternalField(int index,void*p){assert(index==0);token=p;if(p)++restores;else ++clears;} };
 struct HandleScope { explicit HandleScope(Isolate*){} };
}
struct Global { bool empty=false; v8::Object*object=nullptr; bool IsEmpty()const{return empty;} v8::Local<v8::Object> Get(v8::Isolate*)const{return {empty?nullptr:object};} void Reset(){empty=true;} };
struct Registry { int releases=0; void release_validated_object(uint64_t,Object*,bool){++releases;} };
using GodotTSXEngineObjectV1=void*;
using GodotTSXObjectRecordV1=void*;
constexpr int GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT=2;
constexpr uint32_t GODOTTSX_OBJECT_HOST_OK=0,GODOTTSX_OBJECT_HOST_ERROR_SESSION_NOT_OPEN=3;
constexpr int GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT=1,GODOTTSX_OBJECT_OWNERSHIP_JS=2;
struct V8TypedCallbackAddressProof {};
struct Opaque { V8TypedObjectArena*arena=nullptr; Registry*registry=nullptr; uint32_t runtime_id=9,generation=7; ObjectID object_id; Object*native_ptr=nullptr; void*engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x9000)); bool owns_handle=false,owns_native_object=true; uint64_t object_handle=0; };
struct V8TypedObjectRecord {
 Opaque opaque; Global js_object; FaultAtomic native_destroyed; std::atomic<bool> direct_native_release_confirmed{false},engine_object_host_binding_active{true}; std::atomic<uint32_t>host_binding_runtime_id{9},host_binding_generation{7};
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::JS_OWNED_OBJECT; uintptr_t host_object_key=0x9000;
 bool node_state_journal_queued=true; bool active=true,finalization_complete=false,disposal_in_progress=false,recycle_requested=false,node_compatible=true,node_attached=false,has_signal_connections=false,awaiting_gc_release=false,lazy_handle_bound=false,direct_ref_retained=false;
};
struct DirectNativeReleaseContext { V8TypedObjectArena*arena; V8TypedObjectRecord*record; uintptr_t owner_key; bool*identity_revoked; DirectNativeReleaseContext*previous; const v8::FunctionCallbackInfo<v8::Value>*scope=nullptr; };
struct Host { uint32_t destroy(void*,void*,V8TypedObjectRecord*,int); };
struct ObjectDB { static Object*get_instance(ObjectID); };
static V8TypedObjectArena*current=nullptr;
struct V8TypedObjectArena {
 enum class RawDestroyAdmission:uint8_t { FULL,EXPLICIT_RECEIVER };
 struct SignalDisconnectTransaction{};
 Scenario s; V8TypedObjectRecord r; v8::Object wrapper; v8::Isolate iso; Registry reg; Host host; Object object;
 v8::Isolate*isolate=&iso; Registry*registry=&reg; Host*engine_object_host=&host; void*engine_object_host_session=reinterpret_cast<void*>(uintptr_t(1));
 uint32_t arena_runtime_id=9; bool generation_exhausted=false,disposed=false,owner=true; DirectNativeReleaseContext*active_direct_native_release=nullptr;
 int explicit_dispose_count=0,active_record_count=1,direct_native_release_confirmation_miss_count=0,lazy_handle_release_count=0,direct_native_release_count=0,native_destroy_count=0,receiver_token_clear_count=0;
 std::vector<std::string> events;
 explicit V8TypedObjectArena(Scenario scenario):s(scenario){current=this;r.opaque.arena=this;r.opaque.registry=registry;r.js_object.object=&wrapper;wrapper.token=&r;r.js_object.empty=s.empty_global;
  switch(s.fault){
   case 1:owner=false;break;case 2:disposed=true;break;case 3:r.active=false;break;case 4:r.disposal_in_progress=true;break;case 5:r.native_destroyed.value=true;break;
   case 6:r.opaque.arena=nullptr;break;case 7:r.opaque.registry=nullptr;break;case 8:r.opaque.runtime_id=8;break;case 11:r.opaque.object_id.id=0;break;case 12:r.opaque.engine_object_ptr=nullptr;break;
   case 13:r.ownership=V8TypedObjectOwnership::REF_COUNTED_OBJECT;r.finalization_complete=true;break;case 14:r.ownership=V8TypedObjectOwnership::NAMESPACE_OBJECT;break;
   case 15:r.finalization_complete=true;break;case 16:r.host_object_key=0x9008;break;case 18:r.has_signal_connections=true;break;case 19:r.opaque.owns_handle=true;r.opaque.object_handle=4;break;
   case 20:r.native_destroyed.die_on_read=2;break;case 21:r.node_attached=true;break;case 22:engine_object_host=nullptr;break;case 23:engine_object_host_session=nullptr;break;
   case 28:r.ownership=V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;break;
  }
 }
 bool is_owner_thread()const{return owner;}
 bool encode_record_locator(V8TypedObjectRecord*p,void*&out){out=p;return true;}
 bool owns_record(V8TypedObjectRecord*p,V8TypedCallbackAddressProof* = nullptr)const{return p==&r&&s.fault!=10;}
 bool query_and_apply_js_owned_node_state(V8TypedObjectRecord*){events.push_back("query");return s.fault!=29;}
 Object*ensure_native_wrapper(V8TypedObjectRecord*p){events.push_back("wrapper");if(s.fault==18||s.fault==19)return nullptr;p->opaque.native_ptr=&object;return &object;}
 bool begin_signal_disconnect_transaction_for_record(V8TypedObjectRecord*,SignalDisconnectTransaction&){events.push_back("signal.prepare");if(s.fault==24)r.native_destroyed.value=true;return s.fault!=17;}
 bool rollback_signal_disconnect_transaction(SignalDisconnectTransaction&,GodotTSXTypedCallResult&e){events.push_back("signal.rollback:"+e.message.v);return true;}
 void link_js_owned_node_record(V8TypedObjectRecord*){events.push_back("node.link");}
 void unlink_js_owned_node_record(V8TypedObjectRecord*){events.push_back("node.unlink");}
 bool erase_engine_identity_record(V8TypedObjectRecord*,uintptr_t,uint32_t,uint32_t,bool){events.push_back("identity.erase");return true;}
 bool detach_engine_object_host_binding(V8TypedObjectRecord*,bool*revoked){events.push_back("binding.detach");if(s.fault==26)return false;*revoked=true;return true;}
 void clear_signal_connection_cache_for_record(V8TypedObjectRecord*){events.push_back("signal.clear");}
 void cancel_js_owned_node_state_journal(V8TypedObjectRecord*){events.push_back("journal.cancel");}
 void try_recycle_record_on_owner_thread(V8TypedObjectRecord*p,bool revoked,bool=false){events.push_back(revoked?"recycle.revoked":"recycle");if(!s.pinned){++p->opaque.generation;}}
 V8ImmediateDisposalResult dispose_validated_receiver(V8TypedObjectRecord*,uint32_t,uint32_t FREE_ARGS);
 bool explicitly_destroy_validated_raw_engine_record_on_owner_thread(V8TypedObjectRecord*,bool SCOPE_ARG);
 bool destroy_validated_raw_engine_record_on_owner_thread(V8TypedObjectRecord*,bool,bool EXTRA_DECL);
 void tombstone_host_binding_before_release(V8TypedObjectRecord* SCOPE_ARG EXTRA_BOOL);
 void clear_published_receiver_token(V8TypedObjectRecord* SCOPE_ARG EXTRA_BOOL EXTRA_BOOL);
 std::string observe()const{
  return std::to_string(r.active)+":"+std::to_string(r.native_destroyed.value)+":"+std::to_string(r.finalization_complete)+":"+std::to_string(r.disposal_in_progress)+":"+std::to_string(r.recycle_requested)+":"+std::to_string(r.opaque.generation)+":"+std::to_string(r.opaque.object_id.id)+":"+std::to_string(r.opaque.native_ptr!=nullptr)+":"+std::to_string(r.opaque.engine_object_ptr!=nullptr)+":"+std::to_string(wrapper.token!=nullptr)+":"+std::to_string(r.js_object.empty)+":"+std::to_string(active_record_count)+":"+std::to_string(direct_native_release_count)+":"+std::to_string(native_destroy_count)+":"+std::to_string(explicit_dispose_count)+":"+std::to_string(direct_native_release_confirmation_miss_count)+":"+std::to_string(r.native_destroyed.reads);
 }
};
Object*ObjectDB::get_instance(ObjectID){current->events.push_back("ObjectDB");return current->s.fault==22||current->s.fault==23||current->s.fault==27?&current->object:nullptr;}
uint32_t Host::destroy(void*,void*,V8TypedObjectRecord*record,int intent){
 auto*a=record->opaque.arena;a->events.push_back("Host:"+std::to_string(intent));
 assert(!record->active&&record->native_destroyed.value);
 if(!record->js_object.empty)assert(a->wrapper.token==nullptr&&a->wrapper.clears==1);
 if(a->s.fault==25){const auto nested=a->dispose_validated_receiver(record,9,7);assert(nested==V8ImmediateDisposalResult::OBJECT_DISPOSED);a->events.push_back("nested.reject");}
 if(a->s.fault!=27&&a->s.fault!=30){record->direct_native_release_confirmed.store(true);record->engine_object_host_binding_active.store(false);*a->active_direct_native_release->identity_revoked=true;a->events.push_back("native.confirm");}
 return a->s.fault==27?7:0;
}
struct Outcome { int result=0,clears=0,restores=0; std::string state; std::vector<std::string> events; };
Outcome execute(Scenario s){V8TypedObjectArena a(s);int result;
 if(s.gc)result=a.destroy_validated_raw_engine_record_on_owner_thread(&a.r,true,false)?int(V8ImmediateDisposalResult::COMMITTED):int(V8ImmediateDisposalResult::COMMIT_FAILED);
 else result=int(a.dispose_validated_receiver(&a.r,s.fault==9?8:9,s.fault==31?6:7));
 return {result,a.wrapper.clears,a.wrapper.restores,a.observe(),a.events};}
`;
 const fragments=[];
 function flow(name,text,speed,isNew){
  const selected=src.profile(text,speed).source,hasStage=speed&&isNew;
  const definitions=names.map(n=>{const body=src.take(selected,n);fragments.push({name,production:n,sha256:sha(body)});return body;}).join("\n");
  return "namespace "+name+" {\n"+world.replace("EXTRA_DECL",hasStage?", RawDestroyAdmission admission = RawDestroyAdmission::FULL SCOPE_ARG":"")
    .replace("FREE_ARGS",hasStage?", V8TypedCallbackAddressProof* = nullptr SCOPE_ARG":"")
    .replaceAll("SCOPE_ARG",hasStage?", const v8::FunctionCallbackInfo<v8::Value>* = nullptr":"")
    .replaceAll("EXTRA_BOOL",hasStage?", bool = false":"")+definitions+"\n}\n";
 }
 const main=String.raw`
int main(){int checks=0;
 for(int fault=0;fault<32;fault++)for(int gc=0;gc<2;gc++)for(int empty=0;empty<2;empty++)for(int pinned=0;pinned<2;pinned++){
  Scenario s{fault,bool(gc),bool(empty),bool(pinned)};
  auto compact_old=old_compact::execute(s);auto compact_new=new_compact::execute(s);
  auto speed_old=old_speed::execute(s);auto speed_new=new_speed::execute(s);
  auto equal=[&](const auto&a,const auto&b,bool speed){
   if(a.result!=b.result||a.state!=b.state||a.events!=b.events){std::fprintf(stderr,"mismatch fault=%d gc=%d empty=%d pinned=%d speed=%d old=%d/%s new=%d/%s\n",fault,gc,empty,pinned,speed,a.result,a.state.c_str(),b.result,b.state.c_str());std::abort();}
   assert(a.restores==b.restores);
   bool committed=a.result==3;
   assert(a.clears==b.clears+(speed&&committed&&!empty?1:0));
   if(committed&&!empty){assert(b.clears==(speed?1:2));assert(b.restores==0);}
   ++checks;
  };
  equal(compact_old,compact_new,false);equal(speed_old,speed_new,true);
 }
 assert(checks==512);std::printf("raw destroy: %d complete-production old/new comparisons; compact/speed, explicit/GC, 32 faults, empty Global and pin blocker; non-timing controlled world\n",checks);
}
`;
 const program="#include <atomic>\n#include <optional>\n#include <cassert>\n#include <cstdint>\n#include <cstdio>\n#include <cstdlib>\n#include <string>\n#include <vector>\n"+prelude+flow("old_compact",reference,false,false)+flow("new_compact",arena,false,true)+flow("old_speed",reference,true,false)+flow("new_speed",arena,true,true)+main;
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-raw-destroy-once-"));
 const where=path.join(process.env["ProgramFiles(x86)"],"Microsoft Visual Studio/Installer/vswhere.exe");
 const install=cp.execFileSync(where,["-latest","-products","*","-requires","Microsoft.VisualStudio.Component.VC.Tools.x86.x64","-property","installationPath"],{encoding:"utf8",windowsHide:true}).trim();
 assert.ok(install,"MSVC x64 compiler is required");
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env};for(const l of setup.stdout.split(/\r?\n/u)){const i=l.indexOf("=");if(i>0)env[l.slice(0,i)]=l.slice(i+1);}
 const file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe"),save=(name,value)=>fs.writeFileSync(path.join(work,name),JSON.stringify(value,null,2)+"\n",{flag:"wx"});fs.writeFileSync(file,program,{flag:"wx"});
 const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DGODOTTSX_ENABLE_TEST_PROBES=0",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
 const build=cp.spawnSync("cl.exe",args,{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:60000});save("compile.json",{args,status:build.status,error:build.error?.message||null,stdout:build.stdout,stderr:build.stderr});assert.equal(build.status,0,build.stdout+build.stderr);
 const result=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:10000});save("run.json",{status:result.status,error:result.error?.message||null,stdout:result.stdout,stderr:result.stderr});assert.equal(result.status,0,result.stdout+result.stderr);
 save("report.json",{passed:true,fragments,sourceSha256:{arena:sha(arena),header:sha(header),bindings:sha(binding)},programSha256:sha(program),checks:512,runtimeLaunched:false,timingCollected:false,limits:["完整生产准入、raw销毁、Host前token清空及取消／成功后缀参与差分；外部V8／Host／信号／回收为替身。","按第二次load注入native death只检验保留该窗口，不是实际std::atomic并发证明。","外层free的重复token差分由当前源码断言及真实两DLL门验证；此夹具不执行V8普通callback。"]});
 process.stdout.write(result.stdout);console.log("完整销毁差分证据: "+work);return {work,checks:512};
};
if(require.main===module)module.exports();
