"use strict";
// 编译当前完整入口，核对可观察到的准入、调用、错误与回退次序。
module.exports=function runStaticEntryFixture({newEntry,out}) {
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),dir=out;
const sha=s=>require("node:crypto").createHash("sha256").update(s).digest("hex");
const model=String.raw`
struct Config {int argc=1,kind=0,shape=0,result=0;bool raw=true;};
static Config cfg;static std::vector<std::string>*events;
static void event(const std::string&s){events->push_back(s);}
namespace v8 {
struct Value{};struct Object:Value{};struct Isolate{};
template<class T>struct Local{T*p=nullptr;};
template<class T>struct FunctionCallbackInfo{Isolate*i;Local<Object>o;int count=0;Isolate*GetIsolate()const{return i;}Local<Object>This()const{return o;}int Length()const{return count;}};
}
struct V8FunctionCallbackHandleScope{explicit V8FunctionCallbackHandleScope(const v8::FunctionCallbackInfo<v8::Value>&){}};
constexpr int GODOTTSX_TYPED_MAX_ARGS=16;
struct GodotTSXBoundNativeMethodPlan{};struct GodotTSXTypedBindingRegistry{};struct V8TypedObjectRecord{};
using V8RawRequiredObjectInvoker=bool(*)(const GodotTSXBoundNativeMethodPlan&,GodotTSXTypedBindingRegistry*,V8TypedObjectRecord*,V8TypedObjectRecord*);
template<int Shape>bool encoder(const GodotTSXBoundNativeMethodPlan&,GodotTSXTypedBindingRegistry*,V8TypedObjectRecord*,V8TypedObjectRecord*){event("encoder:"+std::to_string(Shape));return true;}
static V8RawRequiredObjectInvoker encoders[]={&encoder<0>,&encoder<1>,&encoder<2>,&encoder<3>,&encoder<4>,&encoder<5>,&encoder<6>};
struct V8TypedObjectArena{GodotTSXTypedBindingRegistry registry;GodotTSXTypedBindingRegistry*binding_registry(){event("registry");return cfg.kind==3?nullptr:&registry;}};
struct V8TypedReceiverTokenSnapshot{V8TypedObjectArena*arena=nullptr;};
struct V8DirectTypedMethodData{const GodotTSXBoundNativeMethodPlan*native_plan=nullptr;void(*direct_required_object_thunk)()=nullptr;};
struct V8DirectMethodPlanView{const V8DirectTypedMethodData*method=nullptr;};
static V8TypedObjectArena arena;static GodotTSXBoundNativeMethodPlan plan;static V8DirectTypedMethodData method;
bool snapshot_v8_typed_object_receiver(v8::Isolate*,v8::Local<v8::Object>,V8TypedReceiverTokenSnapshot&t){event("snapshot");t.arena=&arena;return cfg.kind!=1;}
bool snapshot_v8_registered_direct_method_dispatch(const v8::FunctionCallbackInfo<v8::Value>&,V8DirectMethodPlanView&d){event("data");d.method=&method;return cfg.kind!=2;}
void throw_invalid_v8_typed_receiver(v8::Isolate*,v8::Local<v8::Object>,const char*s){event(std::string("invalid:")+s);}
void throw_typed_error(v8::Isolate*,const char*c,const char*m){event(std::string(c)+":"+m);}
void dispatch_v8_native_method_plan(const v8::FunctionCallbackInfo<v8::Value>&,const V8TypedReceiverTokenSnapshot&,const V8DirectMethodPlanView&){event("fallback.native");}
void dispatch_v8_legacy_method_plan(const v8::FunctionCallbackInfo<v8::Value>&,const V8TypedReceiverTokenSnapshot&,const V8DirectMethodPlanView&,GodotTSXTypedBindingRegistry*){event("fallback.legacy");}
enum class V8DirectRequiredObjectDispatchResult{NOT_APPLICABLE,DISPATCHED,TERMINAL};
template<bool Single,V8RawRequiredObjectInvoker Static=nullptr>V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(const v8::FunctionCallbackInfo<v8::Value>&a,const V8TypedReceiverTokenSnapshot&,const V8DirectMethodPlanView&,V8RawRequiredObjectInvoker e){
 event("required:"+std::to_string(Single));assert(Single==(e!=nullptr&&a.Length()==1));
 assert(Static==nullptr||Static==e);if(Static!=nullptr)assert(Single);
 if(e)e(plan,&arena.registry,nullptr,nullptr);return V8DirectRequiredObjectDispatchResult(cfg.result);
}
`;
function program(entry){return String.raw`
#include <array>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
#define _NO_INLINE_ __declspec(noinline)
#define _FORCE_INLINE_ __forceinline
${model}
// Independent specification of observable effects. Covers both generated
// static encoders and the nullable ordinary thunk, including early failures.
static std::vector<std::string> expected(const Config &c) {
 std::vector<std::string> e{"snapshot"};
 if (c.kind==1) { e.push_back("invalid:method call"); return e; }
 e.push_back("data");
 if (c.kind==2) { e.push_back("JSB_METHOD_NOT_BOUND:Typed Godot direct method data is missing."); return e; }
 e.push_back("registry");
 if (c.kind==3 || c.argc>16) { e.push_back("JSB_TYPE_MISMATCH:Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS."); return e; }
 if (c.kind==4) { e.push_back("fallback.legacy"); return e; }
 if (c.raw || c.kind!=5) {
  e.push_back(std::string("required:")+(c.raw && c.argc==1 ? "1" : "0"));
  if (c.raw) e.push_back("encoder:"+std::to_string(c.shape));
  if (c.result!=0) return e;
 }
 e.push_back("fallback.native");
 return e;
}
namespace new_version{
template<V8RawRequiredObjectInvoker StaticRawEncoder=nullptr>
${entry}
}
template<int Shape>static void exerciseStatic(const v8::FunctionCallbackInfo<v8::Value>&a){new_version::dispatch_v8_direct_typed_method_entry_impl<&encoder<Shape>>(a,&encoder<Shape>);}
using Entry=void(*)(const v8::FunctionCallbackInfo<v8::Value>&);
static Entry statics[]={&exerciseStatic<0>,&exerciseStatic<1>,&exerciseStatic<2>,&exerciseStatic<3>,&exerciseStatic<4>,&exerciseStatic<5>,&exerciseStatic<6>};
static void thunk(){}
int main(){_set_error_mode(_OUT_TO_STDERR);_set_abort_behavior(0,_WRITE_ABORT_MSG|_CALL_REPORTFAULT);int n=0;v8::Isolate isolate;v8::Object object;
 for(int shape=0;shape<7;shape++)for(int argc:{0,1,2,16,17})for(int kind=0;kind<6;kind++)for(int raw=0;raw<2;raw++)for(int result=0;result<3;result++){
 cfg={argc,kind,shape,result,raw!=0};method.native_plan=kind==4?nullptr:&plan;method.direct_required_object_thunk=kind==5?nullptr:&thunk;
 v8::FunctionCallbackInfo<v8::Value>a{&isolate,{&object},argc};std::vector<std::string>x,y;
 x=expected(cfg);
 events=&y;if(raw)statics[shape](a);else new_version::dispatch_v8_direct_typed_method_entry_impl<>(a,nullptr);
 if(x!=y)return 7;++n;
 }assert(n==1260);std::printf("current entry: %d failure/fallback/target/order partitions; no timing\n",n);
}
`;}
const env=require("./msvc-fixture-environment.cjs")();
const variants=[{name:"production",entry:newEntry,negative:false},...[['lost-argc','direct_result = args.Length() == 1','direct_result = true'],['lost-fallback','if (direct_result != V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE)','if (true)'],['wrong-encoder','args, receiver_token, dispatch_snapshot, StaticRawEncoder);','args, receiver_token, dispatch_snapshot, nullptr);']].map(([name,a,b])=>{assert.equal(newEntry.split(a).length,2);return{name,entry:newEntry.replace(a,b),negative:true};})],results=[];
for(const v of variants){const work=path.join(dir,"proof-"+v.name);fs.mkdirSync(work);const cpp=program(v.entry),file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,cpp,{flag:"wx"});const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT",file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];const c=cp.spawnSync("cl.exe",args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({args,status:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr},null,2)+"\n",{flag:"wx"});assert.equal(c.status,0,c.stdout+c.stderr);const r=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:1048576});fs.writeFileSync(path.join(work,"run.json"),JSON.stringify({status:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr},null,2)+"\n",{flag:"wx"});if(v.negative)assert.notEqual(r.status,0);else assert.equal(r.status,0,r.stdout+r.stderr);results.push({name:v.name,compiled:true,status:r.status,negative:v.negative,programSha256:sha(cpp)});}
const report={passed:true,results,cases:1260,shapes:7};
fs.writeFileSync(path.join(dir,"proposal-proof.json"),JSON.stringify(report,null,2));console.log(JSON.stringify(report));return report;
};
