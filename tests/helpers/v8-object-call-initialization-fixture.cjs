"use strict";
// Compile the real carrier declarations and resolver body. The arena is a
// controlled substitute, so this proves output contracts rather than GC/threads.
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
module.exports=function runObjectCallInitializationFixture(){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8"),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 const bindings=read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp"),header=read("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"),arenaHeader=read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
 const take=(s,re)=>{const m=s.match(re);assert.ok(m,String(re));return m[0];};
 const capacity=take(read("native/jsbradge_runtime/core/jsbradge_typed_call_frame.h"),/^static constexpr int JSBRADGE_TYPED_MAX_ARGS = \d+;/mu);
 const kind=take(header,/^enum class JsBradgeTypedMethodCallKind[^]*?^\};/mu),object=take(header,/^struct JsBradgeValidatedObject \{[^]*?^\};/mu),carrier=take(header,/^struct JsBradgeValidatedObjectCall \{[^]*?^\};/mu);
 const receiver=take(arenaHeader,/^struct ValidatedV8TypedReceiver \{[^]*?^\};/mu),token=take(arenaHeader,/^struct V8TypedReceiverTokenSnapshot \{[^]*?^\};/mu),role=take(arenaHeader,/^enum class V8TypedResolveRole[^]*?^\};/mu);
 const resolver=take(bindings,/^bool resolve_v8_direct_object_tokens\([^]*?^\}/mu),make=take(bindings,/^JsBradgeValidatedObject make_validated_v8_object\([^]*?^\}/mu);
 const baseline=resolver.replace(/#if !JSBRADGE_NATIVE_CALL_SPEED[^]*?#endif/u,"  out_validated = JsBradgeValidatedObjectCall();").replace("bool resolve_v8_direct_object_tokens(","bool baseline_resolve(");
 assert.notEqual(baseline,resolver);
 const program=String.raw`
#include "native/jsbradge_runtime/core/jsbradge_engine_object_host_abi.h"
#include <cassert>
#include <array>
#include <cstdint>
#include <cstdio>
#include <type_traits>
namespace godot {
class Object;
class JsBradgeTypedBindingRegistry;
class V8TypedObjectArena;
class V8TypedCallbackAddressProof {};
struct V8TypedObjectRecord;
static int constructions=0;
${capacity}
${kind}
${object}
${carrier.replace("struct JsBradgeValidatedObjectCall {","struct JsBradgeValidatedObjectCall {\n  JsBradgeValidatedObjectCall() { ++constructions; }")}
${receiver}
${token}
${role}
static_assert(std::is_trivially_copyable_v<JsBradgeValidatedObjectCall>);
static_assert(std::is_trivially_destructible_v<JsBradgeValidatedObjectCall>);
struct V8TypedObjectRecord { bool active=true; uint32_t epoch=3,generation=7,class_id=10; Object *native_ptr=nullptr; JsBradgeTypedBindingRegistry *registry=nullptr; };
class V8TypedObjectArena {
 public:
 bool valid=true;
 bool resolve_record_pointer_pair(V8TypedObjectRecord*,uint32_t,uint32_t,V8TypedResolveRole,ValidatedV8TypedReceiver&,V8TypedObjectRecord*,uint32_t,uint32_t,V8TypedResolveRole,ValidatedV8TypedReceiver&,...);
 bool resolve_record_pointer(V8TypedObjectRecord*,uint32_t,uint32_t,ValidatedV8TypedReceiver&,V8TypedResolveRole,...);
};
bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot &t,ValidatedV8TypedReceiver &out,V8TypedResolveRole role=V8TypedResolveRole::RECEIVER) {
 (void)role;out={};if(!t.arena||!t.arena->valid||!t.candidate||!t.candidate->active||t.runtime_epoch!=t.candidate->epoch||t.generation!=t.candidate->generation)return false;
 auto *r=t.candidate;out.record=r;out.native_ptr=r->native_ptr;out.engine_object_ptr=r;out.native_ptr_slot=&r->native_ptr;out.registry=r->registry;out.class_id=r->class_id;return true;
}
bool V8TypedObjectArena::resolve_record_pointer_pair(V8TypedObjectRecord*a,uint32_t ae,uint32_t ag,V8TypedResolveRole ar,ValidatedV8TypedReceiver&ao,V8TypedObjectRecord*b,uint32_t be,uint32_t bg,V8TypedResolveRole br,ValidatedV8TypedReceiver&bo,...) {
 return decode_v8_typed_object_receiver({this,a,ae,ag},ao,ar)&&decode_v8_typed_object_receiver({this,b,be,bg},bo,br)&&ao.registry==bo.registry;
}
bool V8TypedObjectArena::resolve_record_pointer(V8TypedObjectRecord*r,uint32_t e,uint32_t g,ValidatedV8TypedReceiver&out,V8TypedResolveRole role,...) { return decode_v8_typed_object_receiver({this,r,e,g},out,role); }
${make}
${baseline}
${resolver}
}
using namespace godot;
static int checks=0;
static bool same(const JsBradgeValidatedObject&a,const JsBradgeValidatedObject&b){return a.native_ptr==b.native_ptr&&a.class_id==b.class_id&&a.resolved==b.resolved&&a.engine_object_ptr==b.engine_object_ptr&&a.native_ptr_slot==b.native_ptr_slot;}
static void equal(const JsBradgeValidatedObjectCall&a,const JsBradgeValidatedObjectCall&b){assert(a.registry==b.registry&&a.method_call_kind==b.method_call_kind&&same(a.receiver,b.receiver));for(int i=0;i<JSBRADGE_TYPED_MAX_ARGS;i++)assert(same(a.arguments[i],b.arguments[i]));}
int main(){
 V8TypedObjectArena arena,foreign;std::array<V8TypedObjectRecord,17> records;
 auto *registry=reinterpret_cast<JsBradgeTypedBindingRegistry*>(uintptr_t(0x1000));
 for(int i=0;i<17;i++){records[i].registry=registry;records[i].class_id=10+i;records[i].native_ptr=reinterpret_cast<Object*>(uintptr_t(0x2000+i*16));}
 V8TypedReceiverTokenSnapshot receiver{&arena,&records[0],3,7};std::array<V8TypedReceiverTokenSnapshot,16> args;
 for(int i=0;i<16;i++)args[i]={&arena,&records[i+1],3,7};
 auto exercise=[&](int count,int partial,bool expected,const V8TypedReceiverTokenSnapshot*input){
  JsBradgeValidatedObjectCall oldValue,newValue;
  if(partial>0){oldValue.registry=newValue.registry=registry;oldValue.receiver=newValue.receiver={records[0].native_ptr,99,true,&records[0],&records[0].native_ptr};for(int i=0;i<partial;i++)oldValue.arguments[i]=newValue.arguments[i]={records[0].native_ptr,77,true,&records[0],&records[0].native_ptr};}
  ValidatedV8TypedReceiver oldReceiver,newReceiver;
  int before=constructions;bool oldOk=baseline_resolve(receiver,input,count,oldReceiver,oldValue);assert(constructions-before==1);
  before=constructions;bool newOk=resolve_v8_direct_object_tokens(receiver,input,count,newReceiver,newValue);assert(constructions-before==(JSBRADGE_NATIVE_CALL_SPEED?0:1));
  assert(oldOk==newOk&&newOk==expected);
  int consumerCalls=0;if(newOk){equal(oldValue,newValue);assert(newValue.method_call_kind==JsBradgeTypedMethodCallKind::INSTANCE);for(int i=count;i<16;i++)assert(same(newValue.arguments[i],JsBradgeValidatedObject{}));++consumerCalls;}
  assert(consumerCalls==(expected?1:0));++checks;
 };
 for(int count=1;count<=16;count++){exercise(count,0,true,args.data());exercise(count,count,true,args.data());}
 for(int count:{0,-1,17})exercise(count,0,false,args.data());exercise(1,0,false,nullptr);
 auto saved=args[0];args[0].arena=&foreign;exercise(1,1,false,args.data());args[0]=saved;
 receiver.arena=nullptr;exercise(1,0,false,args.data());receiver.arena=&arena;
 arena.valid=false;exercise(1,1,false,args.data());arena.valid=true;
 for(int count:{1,2,16}){
  auto &bad=args[count-1];auto original=bad;bad.generation++;exercise(count,count,false,args.data());bad=original;
  bad.runtime_epoch++;exercise(count,count,false,args.data());bad=original;
  bad.candidate=nullptr;exercise(count,count,false,args.data());bad=original;
  records[count].active=false;exercise(count,count,false,args.data());records[count].active=true;
  records[count].registry=reinterpret_cast<JsBradgeTypedBindingRegistry*>(uintptr_t(0x4000));exercise(count,count,false,args.data());records[count].registry=registry;
 }
 // A nested successful resolver owns its own initialized carrier; the outer
 // output stays intact across successful and failed nested resolutions.
 JsBradgeValidatedObjectCall outer;ValidatedV8TypedReceiver resolved;
 assert(resolve_v8_direct_object_tokens(receiver,args.data(),16,resolved,outer));auto savedOuter=outer;
 exercise(2,1,true,args.data());equal(outer,savedOuter);args[0].generation++;
 exercise(1,1,false,args.data());equal(outer,savedOuter);args[0].generation--;++checks;
 std::printf("object-call initialization: %d differential checks, speed=%d, carrier=%zu, no timing\n",checks,JSBRADGE_NATIVE_CALL_SPEED,sizeof(JsBradgeValidatedObjectCall));
}
`;
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-object-call-initialization-"));
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json").replace(/^\uFEFF/,""));
 let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true});assert.equal(setup.status,0);
 const env={...process.env};for(const line of setup.stdout.split(/\r?\n/)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const file=path.join(work,"contract.cpp");fs.writeFileSync(file,program,{flag:"wx"});const runs=[];
 for(const speed of [0,1]){const exe=path.join(work,`contract-${speed}.exe`),args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DJSBRADGE_NATIVE_CALL_SPEED="+speed,"/I"+root,file,"/Fo:"+path.join(work,`contract-${speed}.obj`),"/Fe:"+exe];const build=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:60000});fs.writeFileSync(path.join(work,`compile-${speed}.json`),JSON.stringify({args,status:build.status,stdout:build.stdout,stderr:build.stderr},null,2));assert.equal(build.status,0,build.stdout+build.stderr);
  const run=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:10000});fs.writeFileSync(path.join(work,`run-${speed}.json`),JSON.stringify({status:run.status,stdout:run.stdout,stderr:run.stderr},null,2));assert.equal(run.status,0,run.stdout+run.stderr);runs.push({speed,status:run.status,stdout:run.stdout});process.stdout.write(run.stdout);
 }
 const report={sourceSha256:sha(bindings),resolverSha256:sha(resolver),baselineResolverSha256:sha(baseline.replace("bool baseline_resolve(","bool resolve_v8_direct_object_tokens(")),runtimeLaunched:false,timingCollected:false,runs,work,limitation:"Actual production carrier declarations, defaults and resolver, with constructor-count instrumentation and controlled resolver/arena substitutes. Not live GC/threads or native-to-JS reentry."};fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n");console.log("Object-call fixture retained: "+work);
};
