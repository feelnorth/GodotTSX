"use strict";
// 实际旧生成Host分支与当前生产encoder片段的受控ABI差分；不启动产品DLL或Godot。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),cp=require("node:child_process"),assert=require("node:assert/strict");
module.exports=function runRequiredObjectNativeTransportFixture(){
const root=path.resolve(__dirname,"../.."),full=p=>path.resolve(root,p),sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const read=p=>{const s=require("./v8-native-call-transport-source.cjs").restore(fs.readFileSync(full(p),"utf8"),path.basename(p)).replace(/\r/g,"");return p.endsWith("v8_typed_bindings.cpp")?require("./v8-required-object-projection-source.cjs").restoreBindings(s):s;};
const auditFile=full("tests/fixtures/v8-required-object-native-transport-baseline.json"),auditBytes=fs.readFileSync(auditFile);assert.equal(sha(auditBytes),"25c60172ee469b810ef65c1eab60f3f7e6092a0d76d84c624a879ab793e6fe14");
const audit=JSON.parse(auditBytes),methods=audit.methods;assert.equal(methods.length,57);
const checkedSources=["native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp","native/godottsx_runtime/backends/v8/v8_native_method_entry.h","native/godottsx_runtime/backends/v8/v8_typed_object_arena.h","native/godottsx_runtime/core/godottsx_native_method_codec.h","native/godottsx_runtime/generated/godot_native_method_plans.cpp","native/godottsx_runtime/generated/godot_v8_native_method_entries.inc"].map(path=>({path,sha256:sha(fs.readFileSync(full(path)))}));
const take=(s,re)=>{const m=s.match(re);assert.ok(m,String(re));return m[0];};
const registryHeader=read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h"),arenaHeader=read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h"),storageHeader=read("native/godottsx_runtime/backends/v8/v8_native_method_entry.h"),plans=read("native/godottsx_runtime/generated/godot_native_method_plans.cpp");
const definitions=[take(registryHeader,/^enum class GodotTSXTypedMethodCallKind[^]*?^\};/m),take(registryHeader,/^struct GodotTSXValidatedObject \{[^]*?^\};/m),take(registryHeader,/^struct GodotTSXValidatedObjectCall \{[^]*?^\};/m),take(arenaHeader,/^struct ValidatedV8TypedReceiver \{[^]*?^\};/m),take(storageHeader,/^template <typename T> class V8NativeActualStorage \{[^]*?^\};/m)].join("\n");
const decoder=take(read(methods[0].visitorFile),/^static bool decode_validated_engine_object\([^;{}]*\) \{[^]*?^\}/m);
const enginePointer=take(read("native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp"),/^GodotTSXEngineObjectV1 godottsx_validated_engine_object\([^;{}]*\) \{[^]*?^\}/m);
const classConstants=new Map(methods.map(m=>[m.signatureArguments[0].className,m.signatureArguments[0].classId]));
const defaultIds=[...new Set(methods.flatMap(m=>m.defaults.map(d=>d.defaultId)))].sort((a,b)=>a-b);
const initializers=defaultIds.map(id=>`void initialize_native_default_${id}(GodotTSXNativeValue &) {}\n`+take(plans,new RegExp("^void initialize_native_storage_default_"+id+"\\([^;{}]*\\) \\{[^]*?^\\}","m")).replace(" {\n"," {\n  model_default_calls.push_back("+id+");\n")).join("\n");
const signatures=[...new Set(methods.map(m=>m.signatureId))].map(id=>take(plans,new RegExp("^const GodotTSXNativeTypeSpec native_signature_"+id+"_arguments\\[\\] = \\{[^]*?^\\};","m"))+"\n"+take(plans,new RegExp("^const GodotTSXNativeSignaturePlan native_signature_"+id+" = \\{[^]*?^\\};","m")).replace(/#if GODOTTSX_NATIVE_CALL_SPEED\n[^]*?#endif/m,"#if GODOTTSX_NATIVE_CALL_SPEED\n  nullptr, // matches/prepare不在本传输夹具的调用闭包\n#endif")).join("\n");
const defaults=methods.filter(m=>m.defaults.length).map(m=>take(plans,new RegExp("^const GodotTSXNativeDefaultSpec "+m.currentSpec.defaults+"\\[\\] = \\{[^]*?^\\};","m"))).join("\n");
const oldThunks=methods.map(m=>{assert.equal(sha(m.currentThunkBody),m.currentThunkSha256);const at=m.currentThunkBody.indexOf("  Object *receiver_native = require_validated_receiver_native_ptr(validated);");assert.ok(at>0,m.thunk);return m.currentThunkBody.slice(0,at)+"  return false; // 原Host不可用的wrapper分支不属于本夹具范围\n}";}).join("\n");
const specRows=methods.map((m,i)=>`const GodotTSXNativeMethodSpec spec_${i}={${m.classId}u,${m.methodId}u,${m.currentSpec.methodHash}u,1u,${JSON.stringify(m.className)},${JSON.stringify(m.methodName)},${m.currentSpec.isConst},&native_signature_${m.signatureId},nullptr,${m.defaults.length}u,${m.currentSpec.defaults}};`).join("\n");
const initRows=methods.map((m,i)=>`methods.push_back(Method{${JSON.stringify(m.className)},${JSON.stringify(m.methodName)},${m.currentSpec.methodHash}u,&spec_${i},&${m.thunk},&invoke_v8_required_object_native_signature<${m.callbackTuple.split(", ").slice(2).join(", ")}>});`).join("\n");
const production=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),codec=read("native/godottsx_runtime/core/godottsx_native_method_codec.h");
const kinds=[...new Set(methods.flatMap(m=>m.signatureArguments.map(a=>a.kind.toUpperCase())))];
const traits="template <uint32_t Kind> struct GodotTSXNativeCodecType;\n"+kinds.map(kind=>{const original=take(codec,new RegExp("^template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_"+kind+"> \\{[^]*?^\\};","m"));const type=take(original,/^  using Type = [^;]+;/m);return "template <> struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_"+kind+"> { "+type.trim()+" };";}).join("\n");
const model=traits+"\n"+
 "template <size_t Index, uint32_t Kind>\n"+take(production,/^void prepare_v8_required_object_native_argument\([^;{}]*\) \{[^]*?^\}/m)+"\n"+
 "template <uint32_t... Kinds, size_t... Indices>\n"+take(production,/^bool invoke_v8_required_object_native_signature_impl\([^;{}]*\) \{[^]*?^\}/m)+"\n"+
 "template <uint32_t... Kinds>\n"+take(production,/^bool invoke_v8_required_object_native_signature\([^;{}]*\) \{[^]*?^\}/m);
const nodeEnum=take(read(".tools/godot-cpp/gen/include/godot_cpp/classes/node.hpp"),/^\tenum InternalMode \{[^]*?^\t\};/m);
const program=String.raw`
#include "native/godottsx_runtime/core/godottsx_native_method_plan.h"
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <new>
#include <string>
#include <tuple>
#include <type_traits>
#include <utility>
#include <vector>
namespace godot {
constexpr int GODOTTSX_TYPED_MAX_ARGS=16;
// Node整类头会注册engine callbacks。本纯传输夹具只需要其真实枚举；Object不实例化。
struct Node{${nodeEnum}};
struct Object{void *_owner=nullptr;};
struct V8TypedObjectRecord;
std::vector<std::pair<uint32_t,uint32_t>> class_checks;
std::vector<int> model_default_calls;
class GodotTSXTypedBindingRegistry {public: bool compatible=true;bool is_typed_class_compatible(uint32_t actual,uint32_t expected)const{class_checks.emplace_back(actual,expected);return compatible;}};
${definitions}
${[...classConstants].map(([n,v])=>`constexpr uint32_t JSB_CLASS_${n.toUpperCase()}=${v}u;`).join("\n")}
${enginePointer}
${decoder}
struct GodotTSXNativeValue;
const GodotTSXEngineTypedHostV1 *godottsx_engine_typed_host();
GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_method_descriptor(const char*,const char*,uint32_t,const GodotTSXEngineTypedMethodDescriptorV1&);
bool godottsx_call_engine_typed_raw_ptrcall(GodotTSXEngineMethodHandleV1,void*,const void**,void*);
${initializers}
${signatures}
${defaults}
${specRows}
${oldThunks}
${model}
using Old=bool(*)(const GodotTSXValidatedObjectCall&);
using New=bool(*)(const GodotTSXBoundNativeMethodPlan&,GodotTSXTypedBindingRegistry*,const ValidatedV8TypedReceiver&,const ValidatedV8TypedReceiver&);
struct Method{const char*cls;const char*name;uint32_t hash;const GodotTSXNativeMethodSpec*spec;Old old_call;New new_call;};
std::vector<Method> methods;
struct Event{size_t method;uintptr_t receiver;std::vector<std::vector<uint8_t>> args;bool operator==(const Event&)const=default;};
std::vector<Event> events;
std::function<void()> native_hook;
bool host_success=true;
size_t raw_size(uint32_t kind){switch(kind){case GODOTTSX_ENGINE_TYPED_VALUE_OBJECT:return sizeof(void*);case GODOTTSX_ENGINE_TYPED_VALUE_BOOL:return 1;case GODOTTSX_ENGINE_TYPED_VALUE_INT:return 8;case GODOTTSX_ENGINE_TYPED_VALUE_FLOAT:return 8;case GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I:return sizeof(Vector2i);case GODOTTSX_ENGINE_TYPED_VALUE_RECT2I:return sizeof(Rect2i);default:assert(false);return 0;}}
const GodotTSXEngineTypedHostV1 *godottsx_engine_typed_host(){static GodotTSXEngineTypedHostV1 host{};return &host;}
GodotTSXEngineMethodHandleV1 godottsx_resolve_engine_typed_method_descriptor(const char*cls,const char*name,uint32_t hash,const GodotTSXEngineTypedMethodDescriptorV1&d){
 for(auto&m:methods)if(std::strcmp(m.cls,cls)==0&&std::strcmp(m.name,name)==0){assert(m.hash==hash);const auto&s=*m.spec->signature;assert(d.return_kind==GODOTTSX_ENGINE_TYPED_VALUE_VOID&&d.argument_count==s.argument_count&&!d.is_static);for(uint32_t i=0;i<d.argument_count;i++)assert(d.argument_kinds[i]==s.arguments[i].kind);return &m;}assert(false);return nullptr;
}
bool godottsx_call_engine_typed_raw_ptrcall(GodotTSXEngineMethodHandleV1 handle,void*receiver,const void**args,void*out){
 assert(handle&&receiver&&!out);auto*m=static_cast<const Method*>(handle);assert(m>=methods.data()&&m<methods.data()+methods.size());
 if(native_hook){auto hook=std::move(native_hook);native_hook=nullptr;hook();}
 Event e{size_t(m-methods.data()),reinterpret_cast<uintptr_t>(receiver),{}};
 for(uint32_t i=0;i<m->spec->signature->argument_count;i++){const auto n=raw_size(m->spec->signature->arguments[i].kind);assert(args&&args[i]);std::vector<uint8_t>b(n);std::memcpy(b.data(),args[i],n);e.args.push_back(std::move(b));}events.push_back(std::move(e));return host_success;
}
struct Result{bool ok;std::vector<Event>events;std::vector<std::pair<uint32_t,uint32_t>>checks;};
int main_test(){
 static_assert(sizeof(bool)==1&&sizeof(int64_t)==8&&sizeof(double)==8);
 static_assert(sizeof(Vector2i)==8&&sizeof(Rect2i)==16);
 static_assert(std::is_trivially_copyable_v<Vector2i>&&std::is_trivially_copyable_v<Rect2i>);
 ${initRows}
 assert(methods.size()==57);int checks=0,default_checks=0,nested_checks=0;
 for(auto&m:methods)for(int scenario=0;scenario<10;scenario++){
  GodotTSXTypedBindingRegistry registry;registry.compatible=scenario!=1;
  ValidatedV8TypedReceiver receiver,argument;receiver.registry=&registry;receiver.class_id=3456;receiver.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x10000));
  argument.registry=&registry;argument.class_id=m.spec->signature->arguments[0].class_id;argument.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(scenario==3?0x10000:0x20000));
  if(scenario==1)argument.class_id=987654;if(scenario==4)receiver.engine_object_ptr=nullptr;if(scenario==5)argument.engine_object_ptr=nullptr;
  if(scenario==8)argument.engine_object_ptr=receiver.engine_object_ptr;if(scenario==9)argument.class_id+=100000;
  auto*rp=scenario==6?nullptr:&registry;
  GodotTSXValidatedObjectCall old_value;old_value.registry=rp;old_value.receiver={nullptr,receiver.class_id,true,receiver.engine_object_ptr,nullptr};old_value.arguments[0]={nullptr,argument.class_id,true,argument.engine_object_ptr,nullptr};
  GodotTSXBoundNativeMethodPlan plan{m.spec,&m,true};
  auto run=[&](bool newer){events.clear();class_checks.clear();model_default_calls.clear();host_success=scenario!=2;
   if(scenario>=7)native_hook=[&](){auto ir=receiver,ia=argument;ir.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x31000+scenario*16));ia.engine_object_ptr=reinterpret_cast<void*>(uintptr_t(0x42000+scenario*16));auto iv=old_value;iv.receiver.engine_object_ptr=ir.engine_object_ptr;iv.arguments[0].engine_object_ptr=ia.engine_object_ptr;if(newer)assert(m.new_call(plan,&registry,ir,ia));else assert(m.old_call(iv));};else native_hook=nullptr;
   bool ok=newer?m.new_call(plan,rp,receiver,argument):m.old_call(old_value);
   if(newer){const int count=ok?int(m.spec->default_count)*(scenario>=7?2:1):scenario==2?int(m.spec->default_count):0;assert(int(model_default_calls.size())==count);++default_checks;}
   return Result{ok,events,class_checks};};
  auto old=run(false),now=run(true);assert(old.ok==now.ok&&old.events==now.events&&old.checks==now.checks);
  const bool expected=scenario!=1&&scenario!=2&&scenario!=4&&scenario!=5&&scenario!=6;assert(now.ok==expected);if(scenario>=7)++nested_checks;++checks;
 }
 assert(checks==570&&default_checks==570&&nested_checks==171);
 std::printf("57 method Host-transport differential: %d value/class/Host-result cases, %d default-count checks, %d nested-local cases; no timing\n",checks,default_checks,nested_checks);return 0;
}
}
int main(){return godot::main_test();}
`;
const work=fs.mkdtempSync(full(".generated-checks/v8-required-object-native-transport-")),file=path.join(work,"contract.cpp"),exe=path.join(work,"contract.exe");fs.writeFileSync(file,program,{flag:"wx"});
const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json").replace(/^\uFEFF/,""));let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});assert.equal(setup.status,0,setup.stderr);
const env={...process.env};for(const line of setup.stdout.split(/\r?\n/)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
const args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DGODOTTSX_NATIVE_CALL_SPEED=1","/DGODOTTSX_DIRECT_GDEXTENSION_CALL=0","/I"+root,"/I"+full(".tools/godot-cpp/include"),"/I"+full(".tools/godot-cpp/gen/include"),"/I"+full(".tools/godot-cpp/gdextension"),file,"/Fo:"+path.join(work,"contract.obj"),"/Fe:"+exe];
const compile=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});fs.writeFileSync(path.join(work,"compile.json"),JSON.stringify({args,status:compile.status,error:compile.error?.message,stdout:compile.stdout,stderr:compile.stderr},null,2)+"\n",{flag:"wx"});assert.equal(compile.status,0,compile.stdout+compile.stderr);
const run=cp.spawnSync(exe,[],{cwd:work,windowsHide:true,encoding:"utf8",timeout:10000,maxBuffer:1048576});fs.writeFileSync(path.join(work,"run.json"),JSON.stringify({status:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr},null,2)+"\n",{flag:"wx"});assert.equal(run.status,0,run.stdout+run.stderr);
for(const s of checkedSources)assert.equal(sha(fs.readFileSync(full(s.path))),s.sha256,s.path);
const report={schema:"required-object-native-production-transport-differential-v1",passed:true,work:path.relative(root,work).replace(/\\/g,"/"),baselineFixtureSha256:sha(auditBytes),productionFunctionsSha256:sha(model),productionFunctionsCompiled:true,checkedSources,programSha256:sha(program),compiler:settings.compilerExecutable,methods:57,transportCases:570,defaultCountChecks:570,nestedLocalCases:171,run:{status:run.status,stdout:run.stdout},
 oldOracle:"当前57条真实生成thunk的Host前缀、实际decoder/engine-pointer helper；截去未选中的wrapper fallback。",
 actualHeaders:["Godot-cpp Vector2i/Rect2i完整头，Node实际InternalMode枚举","GodotTSXNativeMethodSpec/BoundNativeMethodPlan及Host ABI"],
 limits:["原Host、registry类图、native对象和重入均为受控替身；只核对ABI字节、类检查参数/顺序、默认槽、Host返回和局部存储。Object仅替身且不实例化，不声称真实Node ABI/生命周期验证。","signature的unused executor/descriptor和通用initializer用替身/空值，冷准入另由全源码审计，不称本夹具证明。","未覆盖token/epoch/ABA/pin/GC/真实V8或callback fallback完整等价；不能单独作为整体DLL准入。","未运行产品DLL、Godot、正式benchmark或CPU采集，未测性能或产品包体。"],
 newProductBuilds:0,newGodotProcesses:0,controlledFixtureProcesses:1,newCpuCaptures:0,newFormalRuns:0,fullFrontendEquivalent:false,netPerformanceVerified:false};
const out=path.join(work,"report.json");fs.writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify({passed:true,work:report.work,transportCases:570,defaultCountChecks:570,nestedLocalCases:171,stdout:run.stdout,sha256:sha(fs.readFileSync(out))},null,2));

};
if(require.main===module)module.exports();
