"use strict";
// 编译生产query函数原始控制流；Host/record为有界替身，只证明分支路由，不冒充真实GC并发。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict");
const {body}=require("../v8-native-plan-admission-regression.cjs");
module.exports=function runProjectionFixture(){
 const root=path.resolve(__dirname,"../.."),work=fs.mkdtempSync(path.join(root,".generated-checks/v8-node-state-projection/fixture-"));
 const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"),"utf8").replace(/^\uFEFF/,""));
 let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;++i)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true});assert.equal(setup.status,0,setup.stdout+setup.stderr);
 const env={...process.env};for(const line of setup.stdout.split(/\r?\n/)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const arena=fs.readFileSync(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"),"utf8"),header=fs.readFileSync(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h"),"utf8");
 const mark="bool V8TypedObjectArena::query_and_apply_js_owned_node_state_in_valid_context(",start=arena.indexOf(mark),open=arena.indexOf("{",start);
 assert.ok(start>=0&&open>start);const production=(arena.slice(start,open)+body(arena,mark)).replace("V8TypedObjectArena::","ProjectionFixtureArena::").replaceAll("V8TypedObjectRecord","ProjectionFixtureRecord");
 const enumMark="enum class V8TypedObjectOwnership",enumStart=header.indexOf(enumMark),enumOpen=header.indexOf("{",enumStart);assert.ok(enumStart>=0&&enumOpen>enumStart);
 const ownership=header.slice(enumStart,enumOpen)+body(header,enumMark)+";";
 const program=`
#include "native/jsbradge_runtime/core/jsbradge_engine_object_host_abi.h"
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
${ownership}
struct ProjectionFixtureRecord {
 bool active=true,finalization_complete=false,node_compatible=true,node_attached=false;
 std::atomic<bool> native_destroyed{false},engine_object_host_binding_active{true};
 V8TypedObjectOwnership ownership=V8TypedObjectOwnership::JS_OWNED_OBJECT;
 uintptr_t host_object_key=4096; uint64_t engine_object_host_binding_flags=JSBRADGE_OBJECT_BINDING_NODE;
 uint32_t engine_object_host_reference_count=0;
};
static uint32_t host_result=JSBRADGE_OBJECT_HOST_OK;
static uint64_t host_flags=JSBRADGE_OBJECT_BINDING_NODE;
static bool destroy_during_query=false;
static uint32_t query_calls=0,setter_calls=0;
static uint32_t query(JsBradgeObjectHostSessionV1,JsBradgeEngineObjectV1,JsBradgeObjectRecordV1 opaque,JsBradgeObjectBindingStateV1 *s) {
 ++query_calls; s->flags=host_flags; s->reference_count=0;
 if(destroy_during_query)static_cast<ProjectionFixtureRecord *>(opaque)->native_destroyed.store(true,std::memory_order_release);
 return host_result;
}
struct ProjectionFixtureArena {
 const JsBradgeObjectHostV1 *engine_object_host=nullptr;
 JsBradgeObjectHostSessionV1 engine_object_host_session=reinterpret_cast<JsBradgeObjectHostSessionV1>(uintptr_t(1));
 uint64_t node_state_query_count=0,node_state_query_failure_count=0;
 bool set_js_owned_node_attached_on_owner_thread(ProjectionFixtureRecord *r,bool attached) {
  ++setter_calls;if(r->native_destroyed.load(std::memory_order_acquire))return false;r->node_attached=attached;return true;
 }
 bool query_and_apply_js_owned_node_state_in_valid_context(ProjectionFixtureRecord *);
};
${production}
int main(){
 JsBradgeObjectHostV1 host{};host.query_binding_state=query;int checks=0;
 auto run=[&](const char *name,auto configure,bool expected,uint32_t queries,uint32_t setters){
  ProjectionFixtureRecord record;ProjectionFixtureArena arena;arena.engine_object_host=&host;
  query_calls=setter_calls=0;host_result=JSBRADGE_OBJECT_HOST_OK;host_flags=JSBRADGE_OBJECT_BINDING_NODE;destroy_during_query=false;
  configure(arena,record);const bool result=arena.query_and_apply_js_owned_node_state_in_valid_context(&record);
  ++checks;if(result!=expected||query_calls!=queries||setter_calls!=setters||arena.node_state_query_count!=queries){std::fprintf(stderr,"failed: %s\\n",name);std::exit(1);}
 };
 constexpr uint32_t unchanged_setters=JSBRADGE_NATIVE_CALL_SPEED?0:1;
 run("detached unchanged",[](auto&,auto&){},true,1,unchanged_setters);
 run("attached unchanged",[](auto&,auto&r){r.node_attached=true;host_flags|=JSBRADGE_OBJECT_BINDING_NODE_ATTACHED;r.engine_object_host_binding_flags=host_flags;},true,1,unchanged_setters);
 run("attach transition",[](auto&,auto&){host_flags|=JSBRADGE_OBJECT_BINDING_NODE_ATTACHED;},true,1,1);
 run("detach transition",[](auto&,auto&r){r.node_attached=true;},true,1,1);
 run("destroy during unchanged query",[](auto&,auto&){destroy_during_query=true;},false,1,1);
 run("destroy during transition query",[](auto&,auto&){destroy_during_query=true;host_flags|=JSBRADGE_OBJECT_BINDING_NODE_ATTACHED;},false,1,1);
 run("query failed",[](auto&,auto&){host_result=JSBRADGE_OBJECT_HOST_ERROR_INVALID_ARGUMENT;},false,1,0);
 run("missing Node flag",[](auto&,auto&){host_flags=0;},false,1,0);
 run("inactive",[](auto&,auto&r){r.active=false;},true,0,0);
 run("finalized",[](auto&,auto&r){r.finalization_complete=true;},true,0,0);
 run("native destroyed",[](auto&,auto&r){r.native_destroyed.store(true);},true,0,0);
 run("binding inactive",[](auto&,auto&r){r.engine_object_host_binding_active.store(false);},true,0,0);
 run("not Node",[](auto&,auto&r){r.node_compatible=false;},true,0,0);
 run("not JS-owned",[](auto&,auto&r){r.ownership=V8TypedObjectOwnership::REF_COUNTED_OBJECT;},true,0,0);
 run("missing Host",[](auto&a,auto&){a.engine_object_host=nullptr;},false,0,0);
 run("missing session",[](auto&a,auto&){a.engine_object_host_session=nullptr;},false,0,0);
 run("invalid key",[](auto&,auto&r){r.host_object_key=1;},false,0,0);
 std::printf("projection routing: %d compiled checks, speed=%d, no timing\\n",checks,JSBRADGE_NATIVE_CALL_SPEED);
}
`;
 const unit=path.join(work,"projection.cpp");fs.writeFileSync(unit,program,{flag:"wx"});
 for(const speed of [0,1]){const exe=path.join(work,"projection-"+speed+".exe");const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DJSBRADGE_NATIVE_CALL_SPEED="+speed,"/I"+root,unit,"/Fo:"+path.join(work,"projection-"+speed+".obj"),"/Fe:"+exe];
  const built=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:120000});fs.writeFileSync(path.join(work,"compile-"+speed+".json"),JSON.stringify({args,status:built.status,stdout:built.stdout,stderr:built.stderr},null,2));assert.equal(built.status,0,built.stdout+built.stderr);
  const ran=cp.spawnSync(exe,[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:30000});fs.writeFileSync(path.join(work,"run-"+speed+".json"),JSON.stringify({status:ran.status,stdout:ran.stdout,stderr:ran.stderr},null,2));assert.equal(ran.status,0,ran.stdout+ran.stderr);process.stdout.write(ran.stdout);
 }
 console.log("Projection fixture retained: "+work);
};
