"use strict";
// 完整旧/新固定回调 + 实际canonical/lease正文。V8/Host/回收外界受控；不计时。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function run({beforeSource,afterSource,out,badAlgorithm=null}={}){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),{take}=require("./v8-indexed-callback-source.cjs"),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 if(!beforeSource){const source=require("./v8-zero-argument-completion-source.cjs");beforeSource=source.baseline.before;afterSource=take(read(source.baseline.sourcePath),source.baseline.marker);}
 const binding=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),arena=require("./v8-native-callback-data-source.cjs").profile(read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),true).source;
 const names=["record_context_valid","resolve_record_pointer","resolve_record_pointer_fields_to","acquire_invocation_lease","acquire_invocation_lease_after_callback_validation","invocation_lease_valid","release_invocation_lease","receiver_turn_pin_valid"];
 const bodies=names.map(n=>take(arena,(n==="release_invocation_lease"?"void":"bool")+" V8TypedObjectArena::"+n+"("));
 const lease=take(binding,"class V8InvocationLease final")+";",wrapper=take(binding,"void v8_signature_native_method_call(");
 const fragments={before:sha(beforeSource),after:sha(afterSource),lease:sha(lease),wrapper:sha(wrapper),canonical:Object.fromEntries(names.map((n,i)=>[n,sha(bodies[i])]))};
 const prelude=String.raw`
#include <algorithm>
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <optional>
#include <span>
#include <stdexcept>
#include <string>
#include <tuple>
#include <type_traits>
#include <vector>
#define GODOTTSX_NATIVE_CALL_SPEED 1
#define GODOTTSX_ENABLE_TEST_PROBES 1
#define _NO_INLINE_
static int checks=0,caseAction=-1,casePinned=-1,caseFull=-1;
void check(bool v){++checks;if(!v){std::fprintf(stderr,"completion check failed: %d action=%d pinned=%d full=%d\n",checks,caseAction,casePinned,caseFull);std::exit(41);}}
struct Config{int action=0,argc=0;bool pinned=false,full=true,metadata=true,conversion=true,prepare=true,acceptArgc=true,host=true,beforeRetentionDeath=false;};
struct Result{std::string error;int hosts=0,materializations=0,returned=0,conversions=0,pinAttempts=0,leasePeak=0,leaseEnd=0,recycled=0,depth=0;bool threw=false;};
`;
 function world(ns,callback){
 const selectedBodies=[...bodies];
 if(ns==="after_flow"&&badAlgorithm==="lost-generation")selectedBodies[names.indexOf("resolve_record_pointer_fields_to")]=selectedBodies[names.indexOf("resolve_record_pointer_fields_to")].replace("record->opaque.generation != captured_generation ||","");
 if(ns==="after_flow"&&badAlgorithm==="lost-disposed")selectedBodies[names.indexOf("record_context_valid")]=selectedBodies[names.indexOf("record_context_valid")].replace("owner && !disposed && registry", "owner && registry");
 if(ns==="after_flow"&&badAlgorithm==="publish-dead")callback=callback.replace("if (!receiver_still_live)","if (false)");
 if(ns==="after_flow"&&badAlgorithm==="lost-entry-native-death")callback=callback.replace("receiver.record->native_destroyed.load(std::memory_order_acquire)","false");
 if(ns==="after_flow"&&badAlgorithm==="lost-supplied-retention")callback=callback.replaceAll("if constexpr (FrameMayBeSupplied) {\n  if (!receiver_turn_pinned", "if constexpr (false) {\n  if (!receiver_turn_pinned");
 const declarations=selectedBodies.map(f=>f.slice(0,f.indexOf("{")).replace("V8TypedObjectArena::","")+";").join("\n");
 return String.raw`
namespace ${ns}{
using String=std::string;
constexpr int GODOTTSX_TYPED_MAX_ARGS=16;
constexpr uint32_t kV8TypedReceiverTokenMaxValue=UINT32_MAX;
constexpr uint32_t GODOTTSX_ENGINE_TYPED_VALUE_VOID=0,GODOTTSX_ENGINE_TYPED_VALUE_OBJECT=4,GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE=9;
constexpr uint32_t GODOTTSX_TYPED_ARG_OUTPUT=2,GODOTTSX_TYPED_ARG_NATIVE_VARIANT=4;
enum class GodotTSXNativeReturnOwnership{VALUE,BORROWED_OBJECT,PTRCALL_REF_TRANSFER};
enum class GodotTSXTypedError{OK,JSB_TYPE_MISMATCH};
struct GodotTSXTypedHandleStore{static String error_message(GodotTSXTypedError){return "JSB_TYPE_MISMATCH";}};
struct Object{};struct GodotTSXTypedBindingRegistry{void note_v8_native_full_callback(){}};
class V8TypedObjectArena;
struct V8TypedObjectRecord{
 struct{V8TypedObjectArena*arena=nullptr;GodotTSXTypedBindingRegistry*registry=nullptr;uint32_t runtime_id=3,generation=7,class_id=10;Object*native_ptr=nullptr;void*engine_object_ptr=nullptr;V8TypedObjectRecord*owner_record=nullptr;}opaque;
 bool active=true,finalization_complete=false,receiver_turn_pin_queued=false;
 std::atomic<bool>native_destroyed{false};std::atomic<uint32_t>invocation_lease_count{0};
 uint32_t receiver_turn_pin_runtime_id=3,receiver_turn_pin_generation=7;
 enum class Ownership{NAMESPACE_OBJECT,ENGINE_OWNED_OBJECT}ownership=Ownership::ENGINE_OWNED_OBJECT;
};
using V8TypedObjectOwnership=V8TypedObjectRecord::Ownership;
struct V8TypedReceiverTokenSnapshot{V8TypedObjectArena*arena=nullptr;V8TypedObjectRecord*candidate=nullptr;uint32_t runtime_epoch=0,generation=0;};
struct ValidatedV8TypedReceiver{V8TypedObjectRecord*record=nullptr;Object*native_ptr=nullptr;void*engine_object_ptr=nullptr;Object**native_ptr_slot=nullptr;GodotTSXTypedBindingRegistry*registry=nullptr;uint32_t class_id=0;};
enum class V8TypedResolveRole{RECEIVER,OBJECT_ARGUMENT,SECONDARY_RECEIVER_VALIDATE};
struct V8TypedCallbackAddressProof{uint32_t mask=0;bool has(uint32_t i)const{return (mask&(1u<<i))!=0;}};
struct World;static World*w=nullptr;static bool injectBeforeRetentionDeath=false;
class V8TypedObjectArena{
public:
 bool owner=true,disposed=false,generation_exhausted=false,runtime_epoch_exhausted=false;uint32_t arena_runtime_id=3;
 GodotTSXTypedBindingRegistry*registry=nullptr;mutable int record_context_validation_count=0,receiver_resolve_count=0,object_argument_resolve_count=0,secondary_receiver_validate_count=0;
 struct RecordAddressRange{uintptr_t start,end;size_t slot_count;};std::vector<RecordAddressRange>record_address_ranges;
 enum class RecordValidationStage{FULL,CALLBACK_VALIDATED,TOKEN_VALIDATED};
 bool is_owner_thread()const{return owner;}
 bool js_turn_journal_active()const{return owner&&!disposed;}
 bool owns_record_address(V8TypedObjectRecord*r)const{return !record_address_ranges.empty()&&reinterpret_cast<uintptr_t>(r)==record_address_ranges[0].start;}
 bool prove_callback_record_address(V8TypedObjectRecord*r,V8TypedCallbackAddressProof*p,uint32_t i)const{if(p->has(i))return true;bool ok=owns_record_address(r);if(ok)p->mask|=1u<<i;return ok;}
 bool prove_wrapper_token_address(const V8TypedReceiverTokenSnapshot&t,V8TypedCallbackAddressProof*p,uint32_t i){if(t.arena!=this||!t.candidate)return false;p->mask|=1u<<i;return true;}
 void note_node_token_validation_after_callback(){}
 bool resolve_record_pointer_fields(V8TypedObjectRecord*r,uint32_t e,uint32_t g,ValidatedV8TypedReceiver&out,V8TypedResolveRole role,RecordValidationStage stage=RecordValidationStage::FULL)const{return resolve_record_pointer_fields_to(r,e,g,&out,role,stage);}
 bool resolve_record_pointer_after_callback_validation(V8TypedObjectRecord*r,uint32_t e,uint32_t g,ValidatedV8TypedReceiver&out,V8TypedCallbackAddressProof*p,uint32_t i,bool*pinned)const{
   if(!resolve_record_pointer(r,e,g,out,V8TypedResolveRole::RECEIVER,p,i))return false;
   *pinned=r->receiver_turn_pin_queued&&r->receiver_turn_pin_runtime_id==e&&r->receiver_turn_pin_generation==g;if(injectBeforeRetentionDeath){r->native_destroyed=true;r->active=false;}return true;
 }
 GodotTSXTypedBindingRegistry*binding_registry(){return registry;}
 bool pin_receiver_for_js_turn(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*,V8TypedCallbackAddressProof*);
 void try_recycle_record_on_owner_thread(V8TypedObjectRecord*);
 ${declarations}
};
namespace v8{
struct Context{};struct Isolate{Context context;Context*GetCurrentContext(){return &context;}};
struct Object{};struct Value{};
template<class T>struct Local{T*p=nullptr;T*operator->()const{return p;}};
struct ReturnValue{void Set(int)const;};
template<class T>struct FunctionCallbackInfo{Isolate*isolate;int count;Isolate*GetIsolate()const{return isolate;}Local<Object>This()const{return {};}int Length()const{return count;}ReturnValue GetReturnValue()const{return {};}};
}
struct V8FunctionCallbackHandleScope{explicit V8FunctionCallbackHandleScope(const v8::FunctionCallbackInfo<v8::Value>&){}};
struct Signature{struct{uint32_t class_id=10;}return_type;};struct Spec{Signature*signature;};struct GodotTSXBoundNativeMethodPlan{Spec*spec;};
struct Method{GodotTSXBoundNativeMethodPlan*native_plan;};struct V8DirectMethodPlanView{Method*method;void*plan;uint32_t class_id=10;};
struct V8NativeMethodEntryView{V8DirectMethodPlanView dispatch;V8TypedObjectArena*arena;uint32_t runtime_epoch;};
struct Descriptor{uint32_t flags=0;};struct Argument{bool has_object_token=false;V8TypedReceiverTokenSnapshot object_token;Descriptor descriptor;};
struct Objects{std::array<int,16>v{};std::span<const int>span(){return v;}int&operator[](int i){return v[i];}};
struct V8NativeSuppliedFrame{bool reentered=false;std::array<Argument,16>arguments;Objects validated_objects;std::array<V8TypedReceiverTokenSnapshot,16>refresh_tokens;int refresh_count=0;bool initialize(const v8::FunctionCallbackInfo<v8::Value>&){return true;}};
template<uint32_t K>struct GodotTSXNativeCodecType{using Type=int;};template<class T>struct V8NativeActualStorage{};
struct GodotTSXNativeArgumentObjects{GodotTSXTypedBindingRegistry*registry=nullptr;std::span<const int>arguments;};
struct ScopedV8FusedPostCallContext{void*context(){return nullptr;}};
struct V8MethodPostCallTargets{const V8TypedReceiverTokenSnapshot*tokens;void*snapshots;int count;};
enum class V8NativePrimitiveFastCallResult{NOT_ELIGIBLE,COMPLETED,FAILED};
template<uint32_t R,GodotTSXNativeReturnOwnership O,uint32_t...K>V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call(const v8::FunctionCallbackInfo<v8::Value>&){return V8NativePrimitiveFastCallResult::NOT_ELIGIBLE;}
template<uint32_t R,GodotTSXNativeReturnOwnership O>struct V8NativeActualReturn{int value=0;void*pointer(){return &value;}void*engine_object(){return reinterpret_cast<void*>(uintptr_t(value));}};
struct World{
 Config cfg;Result result;V8TypedObjectArena arena;V8TypedObjectRecord record;GodotTSXTypedBindingRegistry registry;Signature signature;Spec spec{&signature};GodotTSXBoundNativeMethodPlan native{&spec};Method method{&native};
 v8::Isolate isolate;bool nested=false;
 explicit World(Config c):cfg(c){arena.registry=&registry;record.opaque={&arena,&registry,3,7,10,nullptr,reinterpret_cast<void*>(99),&record};record.receiver_turn_pin_queued=c.pinned;arena.record_address_ranges.push_back({reinterpret_cast<uintptr_t>(&record),reinterpret_cast<uintptr_t>(&record)+sizeof(record),1});}
 void mutate(int n){switch(n){
 case 1:record.native_destroyed=true;record.active=false;break;
 case 2:record.native_destroyed=true;record.active=false;record.finalization_complete=true;arena.try_recycle_record_on_owner_thread(&record);if(record.invocation_lease_count==0&&!record.receiver_turn_pin_queued){record.opaque.generation++;record.active=true;record.finalization_complete=false;record.native_destroyed=false;record.opaque.engine_object_ptr=reinterpret_cast<void*>(101);}break;
 case 3:arena.disposed=true;break;
 case 4:arena.arena_runtime_id++;break;
 case 5:record.finalization_complete=true;break;
 case 6:record.opaque.registry=nullptr;break;
 case 7:record.opaque.class_id=0;break;
 case 8:record.opaque.owner_record=nullptr;break;
 case 9:arena.owner=false;break;
 case 10:throw std::runtime_error("native failure");
 case 11:record.opaque.engine_object_ptr=nullptr;break;
 case 12:arena.runtime_epoch_exhausted=true;break;
 case 13:arena.generation_exhausted=true;break;
 }}
};
void v8::ReturnValue::Set(int v)const{w->result.returned=v;}
void V8TypedObjectArena::try_recycle_record_on_owner_thread(V8TypedObjectRecord*r){if(r->finalization_complete&&r->invocation_lease_count==0&&!r->receiver_turn_pin_queued)++w->result.recycled;}
bool V8TypedObjectArena::pin_receiver_for_js_turn(const V8TypedReceiverTokenSnapshot&t,V8TypedObjectRecord*r,V8TypedCallbackAddressProof*){++w->result.pinAttempts;if(w->cfg.full)return false;r->receiver_turn_pin_queued=true;r->receiver_turn_pin_generation=t.generation;return true;}
${selectedBodies.join("\n")}
${lease}
void throw_typed_error(v8::Isolate*,const String&code,const String&message){w->result.error=code+":"+message;}
void throw_invalid_v8_typed_receiver(v8::Isolate*,v8::Local<v8::Object>,const String&){w->result.error="invalid receiver";}
bool snapshot_v8_typed_object_receiver(v8::Isolate*,v8::Local<v8::Object>,V8TypedReceiverTokenSnapshot&out){out={&w->arena,&w->record,3,7};return true;}
bool snapshot_v8_native_method_entry(const v8::FunctionCallbackInfo<v8::Value>&,V8NativeMethodEntryView&out){out={{&w->method,&w->method,10},&w->arena,w->arena.arena_runtime_id};return w->cfg.metadata;}
bool v8_direct_method_accepts_argument_count(const Method&,int){return w->cfg.acceptArgc;}
template<uint32_t...K,class S,class I>bool snapshot_v8_signature_arguments(const v8::FunctionCallbackInfo<v8::Value>&,GodotTSXTypedBindingRegistry*,V8NativeSuppliedFrame&,S&,I){++w->result.conversions;return w->cfg.conversion;}
bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot&,ValidatedV8TypedReceiver&,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t){return false;}
int make_validated_v8_object(const ValidatedV8TypedReceiver&){return 1;}
template<uint32_t...K,class S,class I>bool prepare_v8_signature_arguments(const Spec&,const GodotTSXNativeArgumentObjects&,int,V8NativeSuppliedFrame*,S&,const void**,GodotTSXTypedError&,I){return w->cfg.prepare;}
void invokeNested();
bool godottsx_invoke_prepared_native_method(const GodotTSXBoundNativeMethodPlan&,GodotTSXTypedBindingRegistry*,void*object,const void**,void*out,uint32_t,bool,GodotTSXTypedError&){check(object==reinterpret_cast<void*>(99));++w->result.hosts;w->result.leasePeak=std::max(w->result.leasePeak,int(w->record.invocation_lease_count.load()));if(w->cfg.action==14&&!w->nested){w->nested=true;invokeNested();w->nested=false;}else w->mutate(w->cfg.action);*static_cast<int*>(out)=123;return w->cfg.host;}
template<bool B>bool refresh_v8_typed_node_tokens_after_native_call(const V8TypedReceiverTokenSnapshot&t,const V8TypedReceiverTokenSnapshot*,int,V8TypedObjectRecord*r,bool,void*,bool pin,V8TypedCallbackAddressProof*){return pin?t.arena->receiver_turn_pin_valid(t,r):t.arena->invocation_lease_valid(r,t.runtime_epoch,t.generation);}
template<class Body>auto dispatch_v8_method_post_call_strategy(V8TypedObjectArena*,const V8MethodPostCallTargets&targets,Body&&body)->decltype(body(nullptr)){check(targets.count==0);return body(nullptr);}
int materialize_v8_engine_object(v8::Isolate*,v8::Context*,GodotTSXTypedBindingRegistry*,uint32_t,void*value){++w->result.materializations;return int(reinterpret_cast<uintptr_t>(value));}
template<class T>int native_actual_value_to_v8(v8::Isolate*,v8::Context*,GodotTSXTypedBindingRegistry*,const T&v){++w->result.materializations;return int(v);}
template<bool FrameMayBeSupplied,uint32_t ReturnKind,GodotTSXNativeReturnOwnership ReturnOwnership,uint32_t...ArgumentKinds>
${callback}
template<uint32_t ReturnKind,GodotTSXNativeReturnOwnership ReturnOwnership,uint32_t...ArgumentKinds>
${wrapper}
void invokeNested(){v8::FunctionCallbackInfo<v8::Value>info{&w->isolate,0};v8_signature_native_method_call<4,GodotTSXNativeReturnOwnership::BORROWED_OBJECT>(info);}
template<uint32_t R,GodotTSXNativeReturnOwnership O,bool Declared=false>Result Run(Config c){World state(c);w=&state;injectBeforeRetentionDeath=c.beforeRetentionDeath;v8::FunctionCallbackInfo<v8::Value>info{&state.isolate,c.argc};try{if constexpr(Declared)v8_signature_native_method_call<R,O,5>(info);else v8_signature_native_method_call<R,O>(info);}catch(const std::runtime_error&){state.result.threw=true;}state.result.leaseEnd=int(state.record.invocation_lease_count.load());return state.result;}
}
`;
 }
 const same=String.raw`
template<class A,class B>void compare(const A&a,const B&b){check(a.error==b.error);check(a.hosts==b.hosts);check(a.materializations==b.materializations);check(a.returned==b.returned);check(a.conversions==b.conversions);check(a.threw==b.threw);check(a.leaseEnd==0&&b.leaseEnd==0);}
template<uint32_t R,int O>void exercise(){for(int action=0;action<=14;++action)for(bool pinned:{false,true})for(bool full:{false,true}){
 Config c;c.action=action;c.pinned=pinned;c.full=full;caseAction=action;casePinned=pinned;caseFull=full;
 // Invalid registry/class/owner-record/native pointer and exhaustion are
 // fault injections, not an assumption that production legitimately mutates
 // admitted immutable fields. Old lease checks fewer shape fields; both must
 // fail closed in real death/ABA/close/finalization cases, not accept new ids.
 auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O)>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O)>(c);
 if((action<=5&&action!=4)||action==9||action==10||action==14)compare(a,b);
 if(action==0){check(b.materializations==1);check(b.hosts==1);check(b.pinAttempts==a.pinAttempts);check(b.leasePeak==0);}
 if(action==1||action==2||action==3||action==4||action==5||action==9){check(b.materializations==0);check(b.error.find("JSB_OBJECT_DISPOSED")!=std::string::npos);}
 if(!pinned&&full&&action>=6&&action!=9&&action!=10&&action!=14){check(b.materializations==0);}
 if(action==14){check(b.hosts==2);check(b.materializations==2);}
 if(!pinned&&action==0){check(a.leasePeak==1);check(a.pinAttempts==1);}
 }
 for(int kind=0;kind<6;++kind){Config c;c.argc=kind==0?1:0;if(kind==0)c.acceptArgc=false;if(kind==1)c.metadata=false;if(kind==2)c.prepare=false;if(kind==3)c.host=false;if(kind==4)c.conversion=false;if(kind==5){c.argc=1;c.conversion=false;}auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O)>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O)>(c);compare(a,b);}
 {Config c;c.beforeRetentionDeath=true;auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O)>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O)>(c);compare(a,b);check(b.hosts==0);check(b.materializations==0);}
 for(int action:{0,1,2,3,5,9,10})for(int argc:{0,1})for(bool pinned:{false,true})for(bool full:{false,true}){
 Config c;c.action=action;c.argc=argc;c.pinned=pinned;c.full=full;caseAction=action;casePinned=pinned;caseFull=full;
 auto a=before_flow::Run<R,static_cast<before_flow::GodotTSXNativeReturnOwnership>(O),true>(c),b=after_flow::Run<R,static_cast<after_flow::GodotTSXNativeReturnOwnership>(O),true>(c);compare(a,b);check(a.leasePeak==b.leasePeak);check(a.pinAttempts==b.pinAttempts);
 }
}
int main(){${[0,1,2,4,9,10].flatMap(r=>[0,1,2].map(o=>`exercise<${r},${o}>();`)).join("\n")}
std::printf("{\"passed\":true,\"checks\":%d,\"fullProductionCallbacks\":2,\"returnShapes\":18}\n",checks);}
`;
 const program=prelude+world("before_flow",beforeSource)+world("after_flow",afterSource)+same;
 const work=out||fs.mkdtempSync(path.join(root,".generated-checks/v8-zero-argument-completion-"));fs.mkdirSync(work,{recursive:true});
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/u,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;++i)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true,timeout:60000});assert.equal(setup.status,0,setup.stderr);const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const i=line.indexOf("=");if(i>0)env[line.slice(0,i)]=line.slice(i+1);}
 const file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
 const build=cp.spawnSync(settings.compilerExecutable,args,{env,cwd:work,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:8*1048576});fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({args,status:build.status,stdout:build.stdout,stderr:build.stderr},null,2)+"\n",{flag:"wx"});assert.equal(build.status,0,build.stdout+build.stderr);
 const result=cp.spawnSync(exe,[],{env,cwd:work,windowsHide:true,encoding:"utf8",timeout:15000,maxBuffer:2*1048576});fs.writeFileSync(path.join(work,"execution.json"),JSON.stringify({status:result.status,stdout:result.stdout,stderr:result.stderr},null,2)+"\n",{flag:"wx"});
 if(badAlgorithm){assert.equal(result.status,41,"坏算法必须被业务／安全反例拒绝，不把编译失败当检测成功");const rejected={passed:true,badAlgorithm,expectedExitCode:41,execution:result.stderr,work,runtimeLaunched:false,timingCollected:false};fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(rejected,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify(rejected));return rejected;}
 assert.equal(result.status,0,result.stdout+result.stderr);
 const report={...JSON.parse(result.stdout),fragments,programSha256:sha(program),work,externalWorldControlled:true,runtimeLaunched:false,timingCollected:false,newFormalRuns:0};fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify(report));return report;
};
