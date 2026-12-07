"use strict";
// 编译完整生产prepare/scope/策略与原raw TLS控制流。V8/Host/arena为
// 受控资源事件，不冒充真实GC、线程或吞吐；实际DLL另过原全部门。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict");
const h=require("./v8-journal-strategy-source.cjs");
module.exports=function(){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
 const b=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),header=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),client=read("native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp");
 const take=(s,re)=>{const m=re.exec(s);assert.ok(m,String(re));return m[0];};
 const token=take(header,/^struct V8TypedReceiverTokenSnapshot \{[^]*?^\};/mu);
 const ownership=take(header,/^enum class V8TypedObjectOwnership[^]*?^\};/mu);
 const payload=take(b,/^struct V8FusedPostCallContext \{[^]*?^\};/mu).replace("host_context = {};","++payloads; host_context = {};");
 const production=[payload,h.take(b,"v8_fused_post_call_target_is_alive"),h.take(b,"prepare_v8_fused_post_call_context"),take(b,/^class ScopedV8FusedPostCallContext final \{[^]*?^\};/mu)].join("\n");
 const raw=h.take(client,"godottsx_call_engine_typed_raw_ptrcall"),push=h.take(client,"godottsx_push_engine_typed_post_call_context"),pop=h.take(client,"godottsx_pop_engine_typed_post_call_context");
 const program=strategy=>String.raw`
#include "native/godottsx_runtime/core/godottsx_engine_typed_host_client.h"
#include <array>
#include <optional>
#include <atomic>
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <functional>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <vector>
#define _NO_INLINE_ __declspec(noinline)
#define _FORCE_INLINE_ __forceinline
#undef assert
#define assert(x) do { if(!(x)) { std::fprintf(stderr,"contract:%d: %s\n",__LINE__,#x); std::exit(41); } } while(0)
namespace godot {
constexpr int GODOTTSX_TYPED_MAX_ARGS=16;
${ownership}
class V8TypedObjectArena;
struct V8TypedObjectRecord;
${token}
struct V8TypedCallArgumentSnapshot {bool has_object_token=false;V8TypedReceiverTokenSnapshot object_token;};
struct V8TypedObjectRecord {
 bool active=true,finalization_complete=false,node_compatible=true;
 std::atomic<bool> native_destroyed{false},engine_object_host_binding_active{true};
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::JS_OWNED_OBJECT;
 uintptr_t host_object_key=4096;
};
static int payloads=0,capability_reads=0,host_reads=0,session_reads=0;
static bool capability=true;
static std::vector<std::string> events;
static GodotTSXEngineTypedPostCallContextV1 *g_post_call_context=nullptr;
static GodotTSXEngineTypedHostV1 typed_host{};
static std::function<void()> hook;
struct V8TypedObjectArena {
 bool journal=false,owned=true,owner=true;
 const GodotTSXObjectHostV1*host=nullptr;
 GodotTSXObjectHostSessionV1 session=reinterpret_cast<void*>(uintptr_t(1));
 bool js_turn_journal_active()const{return journal;}
 bool is_owner_thread()const{return owner;}
 bool owns_record(V8TypedObjectRecord*)const{return owned;}
 const GodotTSXObjectHostV1 *engine_object_host_for_fused_call()const{++host_reads;return host;}
 GodotTSXObjectHostSessionV1 engine_object_host_session_for_fused_call()const{++session_reads;return session;}
};
bool godottsx_engine_typed_host_supports_fused_post_call(){++capability_reads;return capability;}
const GodotTSXEngineTypedHostV1*godottsx_engine_typed_host(){return &typed_host;}
void note_engine_typed_host_call_result(bool ok){events.push_back(ok?"host.ok":"host.fail");}
${push}
${pop}
${raw}
${production}
${strategy}
template<class Body> auto old_strategy(V8TypedObjectArena*arena,const V8MethodPostCallTargets&targets,Body&&body)->decltype(body(nullptr)) {
 V8TypedReceiverTokenSnapshot tokens[16];int count=targets.count;const auto*input=targets.tokens;
 if(targets.snapshots){count=0;for(int i=0;i<targets.count;i++)if(targets.snapshots[i].has_object_token)tokens[count++]=targets.snapshots[i].object_token;input=tokens;}
 ScopedV8FusedPostCallContext scope(arena,input,count);return body(&scope);
}
}
using namespace godot;
static uint32_t query(GodotTSXObjectHostSessionV1,GodotTSXEngineObjectV1,GodotTSXObjectRecordV1,GodotTSXObjectBindingStateV1*){return 0;}
static uint8_t unfused(GodotTSXEngineMethodHandleV1,void*,const void**,void*){
 events.push_back("native.raw");if(hook){auto f=std::move(hook);hook=nullptr;f();}return 1;
}
static uint8_t fused(GodotTSXEngineMethodHandleV1,void*,const void**,void*,const GodotTSXEngineTypedPostCallTargetV1*,uint32_t count){
 assert(count>0&&g_post_call_context&&g_post_call_context->consumed);events.push_back("native.fused:"+std::to_string(count));
 if(hook){auto f=std::move(hook);hook=nullptr;f();}return 1;
}
enum class Outcome {NOT_APPLICABLE=0,DISPATCHED=1,TERMINAL=2};
struct Result {std::vector<std::string>events;int payloads,capability,host,session;};
int main(){
 typed_host.call_raw_ptrcall=unfused;typed_host.call_raw_ptrcall_with_binding_state=fused;
 GodotTSXObjectHostV1 host{};host.query_binding_state=query;int cases=0;
 for(int journal=0;journal<2;journal++)for(int source=0;source<2;source++)for(int count:{0,1,2,16})for(int kind=0;kind<9;kind++)for(int reentry=0;reentry<5;reentry++){
  auto run=[&](bool newer){
   events.clear();payloads=capability_reads=host_reads=session_reads=0;capability=kind!=1;g_post_call_context=nullptr;hook=nullptr;
   V8TypedObjectArena arena;arena.journal=journal!=0;arena.host=kind==2?nullptr:&host;if(kind==3)arena.session=nullptr;
   std::array<V8TypedObjectRecord,16> records;
   std::array<V8TypedReceiverTokenSnapshot,16> tokens{};std::array<V8TypedCallArgumentSnapshot,16> snapshots{};
   for(int i=0;i<16;i++){
    tokens[i]={&arena,&records[i],1,unsigned(i+1)};
    if(kind==4)tokens[i].candidate=&records[0];if(kind==5)tokens[i].generation=0;if(kind==6)records[i].native_destroyed.store(true);
    snapshots[i].has_object_token=kind!=7||i%2==0;snapshots[i].object_token=tokens[i];
   }
   if(kind==8)arena.owned=false;
   const V8MethodPostCallTargets targets=source?V8MethodPostCallTargets{nullptr,snapshots.data(),count}:V8MethodPostCallTargets{tokens.data(),nullptr,count};
   auto dispatch=[&](auto&&body){if(newer)return dispatch_v8_method_post_call_strategy(&arena,targets,body);return old_strategy(&arena,targets,body);};
   auto inner=[&](ScopedV8FusedPostCallContext*scope)->Outcome {
    events.push_back("body.enter");
    if(reentry==4)throw std::runtime_error("expected");
    hook=[&]{
     events.push_back("native.reentry");
     if(reentry==1)arena.journal=!arena.journal;
     if(reentry==2){records[0].native_destroyed.store(true);tokens[0].generation+=1;}
     if(reentry==3){const bool saved=arena.journal;arena.journal=true;
      auto nested=[&](ScopedV8FusedPostCallContext*s){events.push_back(s&&s->context()?"nested.completed":"nested.empty");assert(godottsx_call_engine_typed_raw_ptrcall(reinterpret_cast<void*>(1),reinterpret_cast<void*>(2),nullptr,nullptr));};
      if(newer)dispatch_v8_method_post_call_strategy(&arena,targets,nested);else old_strategy(&arena,targets,nested);arena.journal=saved;
     }
    };
    const bool ok=godottsx_call_engine_typed_raw_ptrcall(reinterpret_cast<void*>(1),reinterpret_cast<void*>(2),nullptr,nullptr);assert(ok);
    // Observe after native, including a mode change or a simulated invalidation.
    auto*context=scope?scope->context():nullptr;
    events.push_back(context?"post.fused":"post.unfused");events.push_back(arena.journal?"post.journal":"post.nojournal");
    events.push_back(records[0].native_destroyed.load()?"post.destroyed":"post.live");
    events.push_back("return.convert");return reentry==2?Outcome::TERMINAL:Outcome::DISPATCHED;
   };
   try{const auto r=dispatch(inner);assert(r==(reentry==2?Outcome::TERMINAL:Outcome::DISPATCHED));}catch(const std::runtime_error&){assert(reentry==4);events.push_back("exception");}
   assert(g_post_call_context==nullptr);
   if(newer&&journal){assert(payloads==0&&capability_reads==0&&host_reads==0&&session_reads==0);}
   // Other return contracts exercise the same erased cold adapter.
   assert(dispatch([&](ScopedV8FusedPostCallContext*)->bool{return true;}));
   dispatch([&](ScopedV8FusedPostCallContext*){events.push_back("void.return");});
   return Result{events,payloads,capability_reads,host_reads,session_reads};
  };
  const auto old=run(false),now=run(true);assert(old.events==now.events);assert(old.payloads==now.payloads);
  assert(now.capability<=old.capability&&now.host<=old.host&&now.session<=old.session);
  if(!journal&&reentry!=1&&reentry!=3){assert(old.capability==now.capability&&old.host==now.host&&old.session==now.session);}
  ++cases;
 }
 // Explicit unconsumed outer context: journal must not install/pop/consume it
 // itself. Only the unchanged raw client may consume it, as in the old route.
 V8TypedObjectArena arena;arena.host=&host;V8TypedObjectRecord record;V8TypedReceiverTokenSnapshot token{&arena,&record,1,1};
 {ScopedV8FusedPostCallContext outer(&arena,&token,1);auto*saved=g_post_call_context;assert(saved&&!saved->consumed);
  arena.journal=true;dispatch_v8_method_post_call_strategy(&arena,{&token,nullptr,1},[&](ScopedV8FusedPostCallContext*s){assert(!s&&g_post_call_context==saved&&!saved->consumed);assert(godottsx_call_engine_typed_raw_ptrcall(reinterpret_cast<void*>(1),reinterpret_cast<void*>(2),nullptr,nullptr));assert(g_post_call_context==saved&&saved->consumed&&saved->fused_completed);});
  assert(g_post_call_context==saved);
 }assert(!g_post_call_context);
 assert(cases==720);std::printf("journal strategy: %d old/new complete routing/resource-event comparisons, bool/enum/void, post-reentry and TLS lifetime; no timing\n",cases);
}
`;
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/,""));
 let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true,timeout:60000});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env,VSLANG:"1033"};for(const l of setup.stdout.split(/\r?\n/u)){const at=l.indexOf("=");if(at>0)env[l.slice(0,at)]=l.slice(at+1);}
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-journal-strategy-")),strategy=h.strategy(b);
 const variants=[{name:"production",source:strategy,expected:0},
  {name:"skip-journal",source:strategy.replace("arena != nullptr && arena->js_turn_journal_active()","false"),expected:41},
  {name:"lose-completion",source:strategy.replace("return body(body_context, &fused_scope);","return body(body_context, nullptr);"),expected:41},
  {name:"skip-targets",source:strategy.replace("tokens = fused_tokens;","tokens = nullptr;"),expected:41}];
 const results=[];
 for(const v of variants){assert.ok(v.name==="production"||v.source!==strategy);const unit=path.join(work,v.name+".cpp"),exe=path.join(work,v.name+".exe");fs.writeFileSync(unit,program(v.source),{flag:"wx"});
  const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/I"+root,unit,"/Fo:"+path.join(work,v.name+".obj"),"/Fe:"+exe];
  const c=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:60000,maxBuffer:8*1048576});fs.writeFileSync(path.join(work,v.name+"-compile.json"),JSON.stringify({status:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr,args},null,2));assert.equal(c.status,0,c.stdout+c.stderr);
  const r=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:30000});fs.writeFileSync(path.join(work,v.name+"-run.json"),JSON.stringify({status:r.status,error:r.error?.message,stdout:r.stdout,stderr:r.stderr},null,2));assert.equal(r.status,v.expected,r.stdout+r.stderr);results.push({name:v.name,status:r.status,expected:v.expected});process.stdout.write(r.stdout||"");
 }
 fs.writeFileSync(path.join(work,"report.json"),JSON.stringify({passed:true,sourceSha256:h.sha(b),actualProductionFunctionsCompiled:true,oldNewCases:720,negativeAlgorithms:3,results,limits:"真实ABI和完整生产策略／TLS控制流；受控Host／arena／record，不证明实际GC／并发或净性能。",formalBenchmark:false,timingCollected:false},null,2)+"\n",{flag:"wx"});
 console.log("journal策略生产编译及3个坏算法反例通过："+work);
};
