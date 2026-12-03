"use strict";
// 原/新完整try与outer entry的受控差分；V8/arena/Host外界为替身，
// 真实canonical/pin另由原1140/48/48差分锁住，不冒充真实GC或并发。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function runFrontendFixture({journalStrategy=false}={}){
 const root=path.resolve(__dirname,"../.."),full=p=>path.resolve(root,p),sha=b=>crypto.createHash("sha256").update(b).digest("hex");
 const frontend=require("../v8-required-object-frontend-regression.cjs"),{body,profile,read}=frontend;
 const strategySource=require("./v8-journal-strategy-source.cjs");
 const actual=read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),restored=strategySource.restore(actual);
 const oracle=journalStrategy?restored:frontend.oracle,production=journalStrategy?actual:restored,fragments=[];
 const {scopeDefinition}=require("../v8-callback-handle-scope-regression.cjs");
 const model=String.raw`
struct Config {
 int argc=1,required=1,kind=0; bool raw=true,receiverPin=false,argumentPin=false,full=false,journal=true;
};
struct Trace {std::vector<std::string> events;int tokenCtors=0,carrierCtors=0;};
static Trace* trace=nullptr;
static void event(const std::string& s){trace->events.push_back(s);}
namespace v8 {
struct Value {bool object=true;int id=0;bool IsObject() const {event("arg.is_object:"+std::to_string(id));return object;}};
struct Object:Value{};
template<class T>struct Local {T* p=nullptr;T*operator->()const{return p;}template<class U>Local<U>As()const{return {static_cast<U*>(p)};}};
struct Isolate{};
struct HandleScope {explicit HandleScope(Isolate*){event("scope.enter");}~HandleScope(){event("scope.exit");}};
struct ReturnValue {template<class T>void Set(T)const{event("return.undefined");}};
template<class T>struct FunctionCallbackInfo {
 Isolate*isolate=nullptr;Local<Object>receiver;std::array<Local<Value>,20>values;int length=0;
 Isolate*GetIsolate()const{return isolate;}Local<Object>This()const{return receiver;}
 int Length()const{return length;}Local<Value>operator[](int i)const{assert(i>=0&&i<length);return values[i];}
 ReturnValue GetReturnValue()const{return {};}
};
inline int Undefined(Isolate*){return 0;}
}
`;
 function section(ns,s,isNew,speed){
  const selected=profile(s,speed).source,required=body(selected,"try_v8_direct_required_object_method"),entry=body(selected,speed?"dispatch_v8_direct_typed_method_entry":"v8_direct_typed_method_call");
  fragments.push({namespace:ns,speed,isNew,requiredSha256:sha(required),entrySha256:sha(entry)});
  return String.raw`
namespace ${ns} {
${isNew||journalStrategy?"#define JSBRADGE_NATIVE_CALL_SPEED "+(speed?"1":"0")+"\n"+scopeDefinition(production):""}
constexpr int JSBRADGE_TYPED_MAX_ARGS=16;
struct V8TypedObjectArena;struct JsBradgeTypedBindingRegistry;struct V8TypedObjectRecord {int id=0;};
enum class V8TypedResolveRole {RECEIVER,OBJECT_ARGUMENT};
struct V8TypedCallbackAddressProof{};
struct V8TypedReceiverTokenSnapshot {
 V8TypedObjectArena*arena=nullptr;V8TypedObjectRecord*candidate=nullptr;uint32_t runtime_epoch=0,generation=0;
 V8TypedReceiverTokenSnapshot(){++trace->tokenCtors;}
};
struct V8TypedCallArgumentSnapshot {bool has_object_token=false;V8TypedReceiverTokenSnapshot object_token;};
struct ValidatedV8TypedReceiver {
 V8TypedObjectRecord*record=nullptr;void*native_ptr=nullptr;void*engine_object_ptr=nullptr;void**native_ptr_slot=nullptr;
 JsBradgeTypedBindingRegistry*registry=nullptr;uint32_t class_id=0;
};
struct JsBradgeValidatedObject {int id=-1;};
struct JsBradgeValidatedObjectCall {
 JsBradgeTypedBindingRegistry*registry=nullptr;JsBradgeValidatedObject receiver,arguments[16];
 JsBradgeValidatedObjectCall(){++trace->carrierCtors;}
};
struct JsBradgeBoundNativeMethodPlan{};
using V8RawRequiredObjectInvoker=bool(*)(const JsBradgeBoundNativeMethodPlan&,JsBradgeTypedBindingRegistry*,const ValidatedV8TypedReceiver&,const ValidatedV8TypedReceiver&);
struct V8DirectTypedMethodData {bool(*direct_required_object_thunk)(const JsBradgeValidatedObjectCall&)=nullptr;int required_argument_count=1;const JsBradgeBoundNativeMethodPlan*native_plan=nullptr;};
struct V8DirectMethodPlanView {V8DirectTypedMethodData*method=nullptr;uint32_t class_id=10;};
enum class V8DirectRequiredObjectDispatchResult {NOT_APPLICABLE,DISPATCHED,TERMINAL};
struct World;static World* world=nullptr;
struct JsBradgeTypedBindingRegistry {
 void note_v8_direct_required_object_dispatch(){event("counter.required");}
 void note_generated_method_dispatch(){event("counter.generated");}
 void note_v8_method_plan_dispatch(){event("counter.plan");}
};
struct V8TypedObjectArena {
 JsBradgeTypedBindingRegistry registry;
 JsBradgeTypedBindingRegistry*binding_registry();
 bool js_turn_journal_active() const;
 bool resolve_pinned_receiver_after_callback_validation(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*,ValidatedV8TypedReceiver&,V8TypedCallbackAddressProof*);
 bool resolve_pinned_record_after_callback_validation(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*,ValidatedV8TypedReceiver&,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t);
 bool resolve_record_pointer(V8TypedObjectRecord*,uint32_t,uint32_t,ValidatedV8TypedReceiver&,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t);
 bool pin_record_for_js_turn(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t);
};
struct World {
 Config config;Trace trace;V8TypedObjectArena arena,foreign;std::array<V8TypedObjectRecord,20> records;
 v8::Isolate isolate;v8::Object receiver;std::array<v8::Object,20> values;
 JsBradgeBoundNativeMethodPlan plan;V8DirectTypedMethodData method;
 explicit World(const Config&c):config(c){for(int i=0;i<20;i++){records[i].id=i;values[i].id=i+1;}receiver.id=0;}
};
static void fill(V8TypedObjectRecord*r,ValidatedV8TypedReceiver&out){out.record=r;out.registry=&world->arena.registry;out.class_id=10;out.native_ptr=reinterpret_cast<void*>(uintptr_t(0x1000+r->id*16));out.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x8000+r->id*16));}
JsBradgeTypedBindingRegistry*V8TypedObjectArena::binding_registry(){event("registry");return world->config.kind==3?nullptr:&registry;}
bool V8TypedObjectArena::js_turn_journal_active() const{return world->config.journal;}
bool V8TypedObjectArena::resolve_pinned_receiver_after_callback_validation(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*r,ValidatedV8TypedReceiver&out,V8TypedCallbackAddressProof*){event("admit.receiver.pin");if(!world->config.receiverPin)return false;fill(r,out);return true;}
bool V8TypedObjectArena::resolve_pinned_record_after_callback_validation(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*r,ValidatedV8TypedReceiver&out,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t i){event("admit.arg.pin:"+std::to_string(i));if(!world->config.argumentPin)return false;fill(r,out);return true;}
bool V8TypedObjectArena::resolve_record_pointer(V8TypedObjectRecord*r,uint32_t,uint32_t,ValidatedV8TypedReceiver&out,V8TypedResolveRole,V8TypedCallbackAddressProof*,uint32_t i){event("admit.arg.full:"+std::to_string(i));if(world->config.kind==7)return false;fill(r,out);return true;}
bool V8TypedObjectArena::pin_record_for_js_turn(const V8TypedReceiverTokenSnapshot&,V8TypedObjectRecord*r,V8TypedResolveRole role,V8TypedCallbackAddressProof*,uint32_t i){event("pin:"+std::to_string(r->id)+":"+std::to_string(int(role))+":"+std::to_string(i));return !world->config.full;}
JsBradgeValidatedObject make_validated_v8_object(const ValidatedV8TypedReceiver&v){return {v.record->id};}
bool snapshot_v8_typed_object_receiver(v8::Isolate*,v8::Local<v8::Object>v,V8TypedReceiverTokenSnapshot&out){event("snapshot:"+std::to_string(v->id));if(v->id==0&&(world->config.kind==1||world->config.kind==16))return false;if(v->id!=0&&world->config.kind==6)return false;if(world->config.kind==15&&v->id==2)return false;out.arena=world->config.kind==8&&v->id!=0?&world->foreign:&world->arena;out.candidate=&world->records[v->id];out.runtime_epoch=3;out.generation=7;return true;}
bool snapshot_v8_registered_direct_method_dispatch(const v8::FunctionCallbackInfo<v8::Value>&,V8DirectMethodPlanView&out){event("method.data");if(world->config.kind==2||world->config.kind==16)return false;out.method=&world->method;out.class_id=world->config.kind==9?11:10;return true;}
void throw_invalid_v8_typed_receiver(v8::Isolate*,v8::Local<v8::Object>,const char*s){event(std::string("error.invalid:")+s);}
void throw_typed_error(v8::Isolate*,const char*code,const char*message){event(std::string("error:")+code+":"+message);}
bool resolve_v8_single_required_object_raw_inputs(const V8TypedReceiverTokenSnapshot&r,const V8TypedReceiverTokenSnapshot&a,ValidatedV8TypedReceiver&out,ValidatedV8TypedReceiver&argument,bool&rp,uint32_t&mask,V8TypedCallbackAddressProof&proof){event("admit.pair");if(a.arena!=r.arena||world->config.kind==7)return false;fill(r.candidate,out);fill(a.candidate,argument);rp=world->config.receiverPin;if(rp&&!world->config.argumentPin){r.arena->pin_record_for_js_turn(a,argument.record,V8TypedResolveRole::OBJECT_ARGUMENT,&proof,1);mask|=uint32_t(1);}return true;}
bool resolve_v8_single_required_object_call(const V8TypedReceiverTokenSnapshot&r,const V8TypedReceiverTokenSnapshot&a,ValidatedV8TypedReceiver&out,JsBradgeValidatedObjectCall&v,bool&rp,uint32_t&mask,V8TypedCallbackAddressProof&proof){ValidatedV8TypedReceiver arg;if(!resolve_v8_single_required_object_raw_inputs(r,a,out,arg,rp,mask,proof))return false;v.registry=out.registry;v.receiver=make_validated_v8_object(out);v.arguments[0]=make_validated_v8_object(arg);return true;}
template<class...Tail>bool resolve_v8_direct_object_tokens(const V8TypedReceiverTokenSnapshot&r,const V8TypedReceiverTokenSnapshot*a,int n,ValidatedV8TypedReceiver&out,JsBradgeValidatedObjectCall&v,Tail&&...){event("admit.full:"+std::to_string(n));if(world->config.kind==7)return false;for(int i=0;i<n;i++)if(a[i].arena!=r.arena)return false;fill(r.candidate,out);v.registry=out.registry;v.receiver=make_validated_v8_object(out);for(int i=0;i<n;i++)v.arguments[i]={a[i].candidate->id};return true;}
struct ScopedV8FusedPostCallContext {ScopedV8FusedPostCallContext(V8TypedObjectArena*,const V8TypedReceiverTokenSnapshot*,int n){event("fused.enter:"+std::to_string(n));}~ScopedV8FusedPostCallContext(){event("fused.exit");}void*context(){return nullptr;}};
template<class...Tail>bool refresh_v8_typed_node_tokens_after_native_call(const V8TypedReceiverTokenSnapshot&,const V8TypedReceiverTokenSnapshot*,int n,Tail&&...){event("post:"+std::to_string(n));return world->config.kind!=12;}
bool directThunk(const JsBradgeValidatedObjectCall&){event("host.legacy");return world->config.kind!=11;}
bool rawEncoder(const JsBradgeBoundNativeMethodPlan&,JsBradgeTypedBindingRegistry*,const ValidatedV8TypedReceiver&,const ValidatedV8TypedReceiver&){event("host.raw");return world->config.kind!=11;}
void dispatch_v8_native_method_plan(const v8::FunctionCallbackInfo<v8::Value>&,const V8TypedReceiverTokenSnapshot&,const V8DirectMethodPlanView&){event("fallback.native");if(world->config.kind==13)event("getter.original");}
void dispatch_v8_legacy_method_plan(const v8::FunctionCallbackInfo<v8::Value>&,const V8TypedReceiverTokenSnapshot&,const V8DirectMethodPlanView&,JsBradgeTypedBindingRegistry*){event("fallback.legacy");if(world->config.kind==13)event("getter.original");}
${journalStrategy&&isNew&&speed?strategySource.strategy(actual):""}
${(isNew||journalStrategy)&&speed?"template <bool NativeSingleObject = false>\n":""}${required}
${entry}
Trace exercise(const Config&c){World w(c);world=&w;trace=&w.trace;w.method.required_argument_count=c.required;w.method.direct_required_object_thunk=c.kind==4?nullptr:&directThunk;w.method.native_plan=c.kind==10?nullptr:&w.plan;
 v8::FunctionCallbackInfo<v8::Value>a;a.isolate=&w.isolate;a.receiver={&w.receiver};a.length=c.argc;for(int i=0;i<c.argc;i++){if(c.kind==14&&i==0)w.values[i].id=0;w.values[i].object=!(c.kind==5&&i==0)||c.kind==13;if(c.kind==13)w.values[i].object=false;a.values[i]={&w.values[i]};}
 ${speed?"dispatch_v8_direct_typed_method_entry(a,c.raw?&rawEncoder:nullptr);":"v8_direct_typed_method_call(a);"}
 world=nullptr;trace=nullptr;return w.trace;
}
${isNew||journalStrategy?"#undef JSBRADGE_NATIVE_CALL_SPEED":""}
}
`;
 }
 const program=String.raw`
#include <array>
#include <cassert>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <optional>
#include <string>
#include <type_traits>
#include <vector>
#define JSBRADGE_ENABLE_TEST_PROBES 1
#define _NO_INLINE_ __declspec(noinline)
#define _FORCE_INLINE_ __forceinline
${model}
${section("old_compact",oracle,false,false)}
${section("new_compact",production,true,false)}
${section("old_speed",oracle,false,true)}
${section("new_speed",production,true,true)}
static std::vector<std::string> non_scope_events(const Trace&t){std::vector<std::string> out;for(const auto&e:t.events)if(e!="scope.enter"&&e!="scope.exit"${journalStrategy?'&&e.rfind("fused.",0)!=0':""})out.push_back(e);return out;}
static int scope_events(const Trace&t,const char*name){int n=0;for(const auto&e:t.events)if(e==name)++n;return n;}
int main(){int cases=0,workspaceDeletionCases=0,compactCases=0,rawCases=0,multiCases=0;
 for(int journal:{${journalStrategy?"0,1":"1"}})for(int argc:{0,1,2,16,17})for(int required:{0,1,2,16})for(int raw=0;raw<2;raw++)for(int kind=0;kind<17;kind++)for(int pin=0;pin<4;pin++)for(int full=0;full<2;full++){
  Config c;c.journal=journal!=0;c.argc=argc;c.required=required;c.raw=raw!=0;c.kind=kind;c.receiverPin=(pin&1)!=0;c.argumentPin=(pin&2)!=0;c.full=full!=0;
  auto oc=old_compact::exercise(c),nc=new_compact::exercise(c),os=old_speed::exercise(c),ns=new_speed::exercise(c);
  assert(oc.events==nc.events&&oc.tokenCtors==nc.tokenCtors&&oc.carrierCtors==nc.carrierCtors);
  assert(non_scope_events(os)==non_scope_events(ns)&&os.carrierCtors==ns.carrierCtors);
  assert(scope_events(os,"scope.enter")==${journalStrategy?0:1}&&scope_events(os,"scope.exit")==${journalStrategy?0:1});
  assert(scope_events(ns,"scope.enter")==0&&scope_events(ns,"scope.exit")==0);
  bool arrayReached=false;for(const auto&e:os.events)if(e.rfind("arg.is_object:",0)==0)arrayReached=true;
  const int expectedDeleted=${journalStrategy?'(!journal&&scope_events(ns,"fused.exit")!=0)?-16:0':'raw&&argc==1&&arrayReached?15:0'};
  assert(os.tokenCtors-ns.tokenCtors==expectedDeleted);
  ${journalStrategy?'if(journal)assert(scope_events(ns,"fused.exit")==0);else assert(os.events==ns.events);':""}
  if(expectedDeleted)++workspaceDeletionCases;if(raw&&argc==1)++rawCases;if(argc>1&&argc<=16)++multiCases;++compactCases;cases+=2;
 }
 assert(cases==${journalStrategy?21760:10880}&&compactCases==${journalStrategy?10880:5440}&&workspaceDeletionCases>0&&multiCases>0&&rawCases>0);
 std::printf("whole-frontend differential: %d compact/speed cases; %d ${journalStrategy?'cold-strategy workspace':'native-workspace deletion'} cases; %d compact, %d multi, %d raw-shape cases; no timing\n",cases,workspaceDeletionCases,compactCases,multiCases,rawCases);
}
`;
 const work=fs.mkdtempSync(full(".generated-checks/v8-required-object-frontend-")),file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json").replace(/^\uFEFF/,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env,VSLANG:"1033"};for(const line of setup.stdout.split(/\r?\n/)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
 const compile=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:60000,maxBuffer:8*1048576});
 fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({status:compile.status,error:compile.error?.message,stdout:compile.stdout,stderr:compile.stderr,args},null,2)+"\n",{flag:"wx"});assert.equal(compile.status,0,compile.stdout+compile.stderr);
 const run=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});
 fs.writeFileSync(path.join(work,"run.json"),JSON.stringify({status:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr},null,2)+"\n",{flag:"wx"});assert.equal(run.status,0,run.stdout+run.stderr);
 const report={schema:"required-object-whole-frontend-differential-v1",journalStrategy,passed:true,work:path.relative(root,work).replace(/\\/g,"/"),baselineSha256:sha(oracle),productionSourceSha256:sha(production),programSha256:sha(program),fragments,cases:journalStrategy?21760:10880,compactCases:journalStrategy?10880:5440,run:{status:run.status,stdout:run.stdout},
  actualProductionFunctionsCompiled:true,productionCallbackScopeCompiled:true,allNonScopeEventsIdentical:!journalStrategy,allNonStrategyEventsIdentical:true,fusedScopeOmittedOnlyInJournal:journalStrategy,explicitScopeBoundaryCountsVerified:true,externalWorldControlled:true,productLaunched:false,timingCollected:false,newFormalRuns:0,newCpuCaptures:0,
  limits:["完整try及外层entry来自实际生产新旧源码；V8格式、slot、pair/Host、pin清理及fallback函数在本夹具是受控替身，不单独证明其内部语义。","原canonical/ABA/pin另由既有1140/48/48实际片段差分及真实DLL套件覆盖；此夹具不冒充真实GC/线程/吞吐。","token构造计数只锁住表示容量，不按该次数预测周期、正式倍率或完整性能缺口。"]};
 fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify({passed:true,work:report.work,cases:report.cases,stdout:run.stdout,sha256:sha(fs.readFileSync(path.join(work,"report.json")))},null,2));
};
if(require.main===module)module.exports();
