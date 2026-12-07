"use strict";
// 两profile抽取新旧真实decoder及实际arena slot/epoch控制流；外部V8/线程为替身。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const {profile,take}=require("./v8-native-callback-data-source.cjs");
module.exports=function run(){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 // 新Data由真实V8生产片段夹具另证；这里继续执行旧表示的原全部负例。
 const old=read("tests/fixtures/v8-registered-method-data-baseline.cpp"),current=require("../v8-indexed-callback-data-regression.cjs").restoreLegacyBindings(read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"));
 assert.equal(sha(old),"439565b0e3b8170a4f920045c955c8d1af5b2f41ecf11f323f2f7cbfa133fdfc");
 const arena=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp"),header=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
 const begin=header.indexOf("inline constexpr uintptr_t kV8TypedReceiverTokenAlignment ="),end=header.indexOf("\nbool encode_v8_typed_receiver_uint32(",begin);
 assert.ok(begin>=0&&end>begin);const constants=header.slice(begin,end);
 const functions=["encode_v8_typed_receiver_uint32","decode_v8_typed_receiver_uint32","V8TypedObjectArena::callback_context_valid","V8TypedObjectArena::resolve_callback_slot_fields","V8TypedObjectArena::resolve_callback_slot","V8TypedObjectArena::resolve_trusted_callback_slot"].map(n=>take(arena,n)).join("\n");
 function version(ns,body){return "namespace "+ns+" {\n"+String.raw`
struct Counts { int object=0,fields=0,reads=0; } counts;
namespace v8 {
struct Value { bool object=true;bool IsObject(){++counts.object;return object;} };
struct Object:Value { int fields=2;void *slots[2]={};int InternalFieldCount(){++counts.fields;return fields;}void *GetAlignedPointerFromInternalField(int n){++counts.reads;return slots[n];} };
template<class T>struct Local { T *p=nullptr;bool IsEmpty()const{return p==nullptr;}T *operator->()const{return p;}template<class U>Local<U> As()const{return {static_cast<U*>(p)};} };
struct Isolate { void *arena=nullptr; };
}
enum class V8CallbackTokenKind { CONSTRUCTOR=1,DIRECT_METHOD_DISPATCH=2 };
enum class V8CallbackSlotRole { NONE=0,METHOD=2 };
struct V8TypedObjectArena;
struct V8StableCallbackSlot {V8TypedObjectArena *owner=nullptr;v8::Isolate *isolate=nullptr;struct Identity{V8CallbackTokenKind kind=V8CallbackTokenKind::DIRECT_METHOD_DISPATCH;V8CallbackSlotRole role=V8CallbackSlotRole::METHOD;}identity;bool tombstone=false;uint32_t active_epoch=7;void *payload=nullptr;};
struct V8DirectTypedMethodData { void *thunk=reinterpret_cast<void*>(1);void *native_plan=reinterpret_cast<void*>(2); };
struct V8DirectTypedMethodDispatchData {uint32_t class_id=42;V8DirectTypedMethodData *method=nullptr;};
struct V8DirectMethodPlanView {uint32_t class_id=0;const V8DirectTypedMethodDispatchData *plan=nullptr;const V8DirectTypedMethodData *method=nullptr;void reset(){class_id=0;plan=nullptr;method=nullptr;}};
struct V8TypedObjectArena {
 bool owner_ok=true,disposed=false,runtime_epoch_exhausted=false;void *registry=reinterpret_cast<void*>(1);uint32_t arena_runtime_id=7;v8::Isolate *isolate=nullptr;
 std::unordered_set<V8StableCallbackSlot*>callback_slot_membership;
 bool is_owner_thread()const{return owner_ok;}
 static V8TypedObjectArena *from_isolate(v8::Isolate *i){return static_cast<V8TypedObjectArena*>(i->arena);}
 bool callback_context_valid(uint32_t)const;
 void *resolve_callback_slot_fields(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 void *resolve_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 void *resolve_trusted_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
};
constexpr int GODOTTSX_STABLE_CALLBACK_DATA_FIELD_COUNT=2;
`+constants+"\n"+functions+"\n"+body+String.raw`
struct Result {bool ok;uint32_t class_id;bool plan,method;Counts counts;};
Result exercise(bool trusted,int kind){
 counts={};v8::Isolate isolate,foreign_isolate;V8TypedObjectArena arena,foreign;isolate.arena=&arena;arena.isolate=&isolate;
 V8DirectTypedMethodData method;V8DirectTypedMethodDispatchData dispatch;dispatch.method=&method;
 V8StableCallbackSlot slot;slot.owner=&arena;slot.isolate=&isolate;slot.payload=&dispatch;arena.callback_slot_membership.insert(&slot);
 v8::Object object;object.slots[0]=&slot;assert(encode_v8_typed_receiver_uint32(7,object.slots[1]));
 v8::Local<v8::Value>data{&object};v8::Isolate *p=&isolate;
 switch(kind){
 case 1:p=nullptr;break;case 2:data={};break;case 3:object.object=false;break;case 4:object.fields=1;break;
 case 5:object.slots[0]=nullptr;break;case 6:object.slots[1]=nullptr;break;case 7:object.slots[1]=reinterpret_cast<void*>(1);break;
 case 8:object.slots[1]=reinterpret_cast<void*>((uint64_t(UINT32_MAX)+1)<<kV8TypedReceiverTokenAlignmentShift);break;
 case 9:isolate.arena=nullptr;break;case 10:arena.owner_ok=false;break;case 11:arena.disposed=true;break;case 12:arena.registry=nullptr;break;
 case 13:arena.runtime_epoch_exhausted=true;break;case 14:slot.owner=&foreign;break;case 15:slot.isolate=&foreign_isolate;break;
 case 16:slot.identity.kind=V8CallbackTokenKind::CONSTRUCTOR;break;case 17:slot.identity.role=V8CallbackSlotRole::NONE;break;
 case 18:slot.tombstone=true;break;case 19:slot.active_epoch=0;break;case 20:assert(encode_v8_typed_receiver_uint32(8,object.slots[1]));break;
 case 21:slot.active_epoch=8;break;case 22:slot.payload=nullptr;break;case 23:dispatch.method=nullptr;break;
 case 24:method.thunk=nullptr;method.native_plan=nullptr;break;case 25:method.thunk=nullptr;break;case 26:method.native_plan=nullptr;break;
 case 27:arena.callback_slot_membership.clear();break;case 28:arena.arena_runtime_id=8;break;case 29:dispatch.class_id=0;break;
 case 31:arena.arena_runtime_id=slot.active_epoch=kV8TypedReceiverTokenMaxValue;assert(encode_v8_typed_receiver_uint32(slot.active_epoch,object.slots[1]));break;
 }
 V8DirectMethodPlanView out{123,&dispatch,&method};
 const bool ok=snapshot_v8_direct_method_dispatch_impl(p,data,out,trusted);
 return {ok,out.class_id,out.plan!=nullptr,out.method!=nullptr,counts};
}
}
`;}
 const main=String.raw`
int main(){int cases=0;for(bool trusted:{false,true})for(int kind=0;kind<32;kind++){
 // 注册私有Data必须具有工厂已验证的格式；坏格式只在public域比较。
 if(trusted&&(kind==3||kind==4))continue;
 const auto a=old_flow::exercise(trusted,kind);
 const auto b=new_flow::exercise(trusted,kind);
 assert(std::tie(a.ok,a.class_id,a.plan,a.method,a.counts.reads)==std::tie(b.ok,b.class_id,b.plan,b.method,b.counts.reads));
 if(!b.ok){assert(b.class_id==0&&!b.plan&&!b.method);}
 #if GODOTTSX_NATIVE_CALL_SPEED
 if(trusted){assert(b.counts.object==0&&b.counts.fields==0);}
 else {assert(a.counts.object==b.counts.object&&a.counts.fields==b.counts.fields);}
 #else
 assert(a.counts.object==b.counts.object&&a.counts.fields==b.counts.fields);
 #endif
 ++cases;
}std::printf("registered method Data: %d controlled comparisons; no timing\n",cases);}
`;
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-registered-method-data-"));
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/,""));
 let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],
  {windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env};for(const line of setup.stdout.split(/\r?\n/)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 env.VSLANG="1033";
 const results=[];
 for(const speed of [0,1]){
  const code="#include <cassert>\n#include <cstdio>\n#include <cstdint>\n#include <tuple>\n#include <unordered_set>\n#define GODOTTSX_ENABLE_TEST_PROBES 0\n"+
    version("old_flow",take(old,"snapshot_v8_direct_method_dispatch_impl"))+
    version("new_flow",take(profile(current,!!speed).source,"snapshot_v8_direct_method_dispatch_impl"))+main;
  const file=path.join(work,"contract-"+speed+".cpp"),exe=path.join(work,"contract-"+speed+".exe");
  fs.writeFileSync(file,code,{flag:"wx"});
  const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DGODOTTSX_NATIVE_CALL_SPEED="+speed,file,"/Fo:"+path.join(work,"contract-"+speed+".obj"),"/Fe:"+exe];
  const built=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:60000});
  fs.writeFileSync(path.join(work,"compile-"+speed+".json"),JSON.stringify(built,null,2)+"\n");assert.equal(built.status,0,built.stdout+built.stderr);
  const ran=cp.spawnSync(exe,[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:10000});
  fs.writeFileSync(path.join(work,"run-"+speed+".json"),JSON.stringify(ran,null,2)+"\n");assert.equal(ran.status,0,ran.stdout+ran.stderr);
  results.push({speed,programSha256:sha(code),status:ran.status,stdout:ran.stdout});
 }
 const report={work,baselineSha256:sha(old),bindingSha256:sha(current),arenaSha256:sha(arena),casesPerProfile:62,results,
  timingCollected:false,runtimeLaunched:false,limits:"实际decoder/epoch/slot函数体的限定差分；V8格式及owner/registry为替身，不证明真实GC/线程/吞吐。"};
 fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify(report));return report;
};
if(require.main===module)module.exports();
