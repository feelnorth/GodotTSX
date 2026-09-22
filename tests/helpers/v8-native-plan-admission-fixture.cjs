"use strict";
// 编译生产冷准入函数的原始函数体和真实类型；不运行 V8／Host，不计时。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict");
const {body}=require("../v8-native-plan-admission-regression.cjs");
module.exports=function({root,work,env,compiler}){
 const source=fs.readFileSync(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"),"utf8"),mark="bool v8_native_method_metadata_matches(",start=source.indexOf(mark),open=source.indexOf("{",start);
 assert.ok(start>=0&&open>start);
 const actual=source.slice(start,open)+body(source,mark),unit=path.join(work,"plan-admission.cpp"),exe=path.join(work,"plan-admission.exe");
 fs.writeFileSync(unit,`
#include "native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h"
#include <cstdio>
#include <cstdlib>
namespace godot { ${actual} }
using namespace godot;
static int initializations=0, checks=0;
static void initialize(JsBradgeNativeValue &) { ++initializations; }
static void initialize_storage(void *) { ++initializations; }
int main() {
  JsBradgeNativeTypeSpec types[16]; uint32_t kinds[16]; JsBradgeNativeDefaultSpec defaults[16];
  JsBradgeNativeSignaturePlan signature;
  JsBradgeEngineTypedMethodDescriptorV1 descriptor;
  JsBradgeNativeMethodSpec spec;
  int required=0, total=0; uint32_t declaring=1001, method=3001;
  bool vararg=false, transaction=false; auto disposal=JsBradgeTypedDisposalMode::NONE;
  auto reset = [&](int argc=1,int req=0) {
    signature={}; descriptor={}; spec={}; required=req; total=argc;
    declaring=1001; method=3001; vararg=transaction=false; disposal=JsBradgeTypedDisposalMode::NONE;
    signature.argument_count=argc; signature.arguments=argc?types:nullptr;
    signature.return_type.kind=JSBRADGE_ENGINE_TYPED_VALUE_INT;
    descriptor.struct_size=sizeof(descriptor); descriptor.argument_count=argc;
    descriptor.argument_kinds=argc?kinds:nullptr; descriptor.return_kind=signature.return_type.kind;
    spec.declaring_class_id=declaring; spec.method_id=method; spec.signature=&signature;
    spec.engine_descriptor=&descriptor; spec.required_argument_count=req;
    spec.default_count=argc-req; spec.defaults=spec.default_count?defaults:nullptr;
    for(int i=0;i<16;++i){types[i]={JSBRADGE_ENGINE_TYPED_VALUE_BOOL,0}; kinds[i]=JSBRADGE_ENGINE_TYPED_VALUE_BOOL;
      defaults[i]={uint32_t(req+i),initialize,initialize_storage};}
  };
  auto admits = [&] { return v8_native_method_metadata_matches(spec,declaring,method,required,total,vararg,disposal,transaction); };
  auto check = [&](bool ok,const char *name) { ++checks; if(!ok){std::fprintf(stderr,"failed: %s\\n",name);std::exit(1);} };
  for(int argc : {0,1,2,16})for(int req : {0,argc}) { reset(argc,req); check(admits(),"valid fixed shape"); }
  reset(); check(initializations==0,"admission must not construct defaults");
  auto rejected = [&](auto change,const char *name) {reset();change();check(!admits(),name);};
  rejected([&]{declaring=0;},"zero declaring");
  rejected([&]{method=0;},"zero method");
  rejected([&]{++spec.declaring_class_id;},"declaring mismatch");
  rejected([&]{++spec.method_id;},"method mismatch");
  rejected([&]{spec.signature=nullptr;},"missing signature");
  rejected([&]{spec.engine_descriptor=nullptr;},"missing descriptor");
  rejected([&]{required=-1;},"negative required");
  rejected([&]{total=-1;},"negative total");
  rejected([&]{vararg=true;},"vararg");
  rejected([&]{disposal=JsBradgeTypedDisposalMode::IMMEDIATE_FREE;},"immediate free");
  rejected([&]{disposal=JsBradgeTypedDisposalMode::DEFERRED_QUEUE_FREE;},"deferred free");
  rejected([&]{transaction=true;},"container transaction");
  rejected([&]{signature.argument_count=17;},"capacity overflow");
  rejected([&]{spec.required_argument_count=2;},"invalid required bound");
  rejected([&]{required=1;},"required mismatch");
  rejected([&]{total=2;},"total mismatch");
  rejected([&]{++spec.default_count;},"default count mismatch");
  rejected([&]{signature.arguments=nullptr;},"missing types");
  rejected([&]{--descriptor.struct_size;},"short descriptor");
  rejected([&]{descriptor.is_static=1;},"static descriptor");
  rejected([&]{++descriptor.argument_count;},"descriptor arity mismatch");
  rejected([&]{descriptor.return_kind=JSBRADGE_ENGINE_TYPED_VALUE_BOOL;},"return kind mismatch");
  rejected([&]{descriptor.argument_kinds=nullptr;},"missing ABI kinds");
  rejected([&]{kinds[0]=JSBRADGE_ENGINE_TYPED_VALUE_INT;},"argument kind mismatch");
  rejected([&]{spec.defaults=nullptr;},"missing defaults");
  rejected([&]{++defaults[0].argument_index;},"default index mismatch");
  rejected([&]{defaults[0].initialize=nullptr;},"missing initializer");
  rejected([&]{defaults[0].initialize_storage=nullptr;},"missing actual initializer");
  reset(2,0); defaults[1].argument_index=0; check(!admits(),"duplicate trailing index");
  reset(2,0); defaults[1].initialize_storage=nullptr; check(!admits(),"check entire trailing table");
  check(initializations==0,"no positive or negative admission executes an initializer");
  std::printf("V8 native plan admission: %d compiled checks passed; initializer calls=%d; no timing.\\n",checks,initializations);
}
`,{flag:"wx"});
 const compiled=cp.spawnSync(compiler,["/nologo","/std:c++20","/Zc:__cplusplus","/EHsc","/utf-8","/O2","/MT","/DJSBRADGE_NATIVE_CALL_SPEED=1","/DJSBRADGE_ENABLE_TEST_PROBES=0","/I"+root,
  "/I"+path.join(root,".tools/godot-cpp/include"),"/I"+path.join(root,".tools/godot-cpp/gen/include"),"/I"+path.join(root,".tools/godot-cpp/gdextension"),unit,"/Fe:"+exe,"/Fo:"+path.join(work,"plan-admission.obj"),
  path.join(root,".tools/godot-cpp/bin/libgodot-cpp.windows.template_release.x86_64.lib")],{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:120000});
 assert.equal(compiled.status,0,compiled.stdout+compiled.stderr);
 const executed=cp.spawnSync(exe,[],{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:30000});
 assert.equal(executed.status,0,executed.stdout+executed.stderr);process.stdout.write(executed.stdout);
};
