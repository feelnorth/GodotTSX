"use strict";
// 抽取真实初始化段／helper；Data、receiver验证为受控替身，不冒充V8/GC。
const fs=require("node:fs"),path=require("node:path"),cp=require("node:child_process"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const {take,prefix}=require("./v8-native-callback-data-source.cjs");
module.exports=function runFixture(){
 const root=path.resolve(__dirname,"../.."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g,""),sha=s=>crypto.createHash("sha256").update(s).digest("hex");
 const old=read("tests/fixtures/v8-native-callback-data-baseline.cpp"),container=read("native/jsbradge_runtime/backends/v8/v8_native_variant_container_methods.cpp"),wrapper=read("native/jsbradge_runtime/backends/v8/v8_native_variant_wrapper.cpp");
 assert.equal(sha(old),"f41fb431e23d073e3c5acade0df8a2052a42a5aad5bfc9f96d4711e184fed503");
 const names=["array_get_callback","get_callback","entries_callback","duplicate_callback","snapshot_callback","v8_native_container_factory_callback","v8_native_variant_dispose_callback"];
 function version(ns,isNew){
  const c=isNew?container:old,w=isNew?wrapper:old;
  const helpers=["callback_state","callback_registry","is_packed_type","is_container_type","require_receiver","require_typed_receiver"].map(n=>take(c,n)).join("\n");
  const entries=names.map((n,i)=>prefix(i<5?c:w,n,!isNew)+(i<5?"  observed = {state != nullptr, registry != nullptr, record != nullptr, record ? int(record->value.get_type()) : -1};\n":i===5?"  observed = {binding != nullptr, binding && binding->state, binding && binding->state && binding->state->registry, binding ? int(binding->type) : -1};\n":"  observed = {state != nullptr, state && state->registry, false, -1};\n")+"}\n").join("\n");
  return `namespace ${ns} {\n`+String.raw`
struct Counts { int data=0,external=0,value=0,receiver=0; } counts;
struct Observation { bool state=false,registry=false,record=false;int type=-1; } observed;
std::string error;
namespace v8 {
struct Context {};
template<class T> struct Local { T *p; T *operator->()const{return p;} template<class U> Local<U> As()const{return {static_cast<U*>(p)};} };
struct Value { bool external=false; bool IsExternal(){++counts.external;return external;} };
struct External : Value { void *pointer=nullptr; void *Value(){++counts.value;return pointer;} };
struct Object { bool shape=true;void *record=nullptr; };
struct Isolate { Context context; Local<Context> GetCurrentContext(){return {&context};} };
template<class T> struct FunctionCallbackInfo {
 Isolate *isolate;Local<v8::Value> data;Local<Object> receiver;
 Isolate *GetIsolate()const{return isolate;} Local<v8::Value> Data()const{++counts.data;return data;} Local<Object> This()const{return receiver;}
};
}
struct Variant { enum Type { NIL,ARRAY,DICTIONARY,PACKED_BYTE_ARRAY,PACKED_INT32_ARRAY,PACKED_INT64_ARRAY,PACKED_FLOAT32_ARRAY,PACKED_FLOAT64_ARRAY,PACKED_STRING_ARRAY,PACKED_VECTOR2_ARRAY,PACKED_VECTOR3_ARRAY,PACKED_VECTOR4_ARRAY,PACKED_COLOR_ARRAY,OBJECT,VARIANT_MAX };Type type=ARRAY;Type get_type()const{return type;} };
constexpr Variant::Type V8_NATIVE_VARIANT_ANY_TYPE=Variant::VARIANT_MAX;
struct JsBradgeTypedBindingRegistry { int id=1; };
struct V8NativeVariantWrapperState { JsBradgeTypedBindingRegistry *registry=nullptr; };
struct V8NativeContainerFactoryBinding { V8NativeVariantWrapperState *state=nullptr;Variant::Type type=Variant::ARRAY; };
struct JsBradgeNativeVariantRecord { Variant value;JsBradgeTypedBindingRegistry *registry=nullptr;int runtime_id=1;bool active=true; };
void throw_container_error(v8::Isolate*,const char *code,const char*){if(error.empty())error=code;}
JsBradgeTypedBindingRegistry *get_v8_native_variant_wrapper_registry(V8NativeVariantWrapperState *s){return s?s->registry:nullptr;}
JsBradgeNativeVariantRecord *require_v8_native_variant_callback(v8::Isolate *i,JsBradgeTypedBindingRegistry *registry,v8::Local<v8::Object> receiver,Variant::Type type){
 ++counts.receiver;auto *r=static_cast<JsBradgeNativeVariantRecord*>(receiver->record);
 const char *failure=!receiver->shape||!r?"JSB_TYPE_MISMATCH":r->registry!=registry||r->runtime_id!=registry->id?"JSB_RUNTIME_MISMATCH":!r->active?"JSB_OBJECT_DISPOSED":type!=V8_NATIVE_VARIANT_ANY_TYPE&&r->value.get_type()!=type?"JSB_TYPE_MISMATCH":nullptr;
 if(failure){throw_container_error(i,failure,"");return nullptr;}return r;
}
${helpers}
${entries}
struct Result { Observation observation;Counts count;std::string error; };
Result exercise(int entry,int kind){
 counts={};observed={};error.clear();v8::Isolate isolate;JsBradgeTypedBindingRegistry registry,foreign;foreign.id=2;
 V8NativeVariantWrapperState state{&registry};V8NativeContainerFactoryBinding binding{&state,Variant::ARRAY};
 JsBradgeNativeVariantRecord record;record.registry=&registry;v8::Object receiver;receiver.record=&record;
 v8::External data;data.external=true;data.pointer=entry==5?static_cast<void*>(&binding):static_cast<void*>(&state);
 if(kind==1||kind==12)data.external=false;
 if(kind==2)data.pointer=nullptr;
 if(kind==3)state.registry=nullptr;
 if(kind==4)receiver.shape=false;
 if(kind==5)record.registry=&foreign;
 if(kind==6)record.runtime_id=2;
 if(kind==7)record.active=false;
 if(kind==8)record.value.type=Variant::OBJECT;
 if(kind==9||kind==13)record.value.type=Variant::DICTIONARY;
 if(kind==10)receiver.record=nullptr;
 if(kind==11){data.external=false;error="original exception";}
 if(kind==14)record.value.type=Variant::PACKED_VECTOR3_ARRAY;
 v8::FunctionCallbackInfo<v8::Value> args{&isolate,{&data},{&receiver}};
 switch(entry){case 0:array_get_callback(args);break;case 1:get_callback(args);break;case 2:entries_callback(args);break;case 3:duplicate_callback(args);break;case 4:snapshot_callback(args);break;case 5:v8_native_container_factory_callback(args);break;case 6:v8_native_variant_dispose_callback(args);break;
 case 7: {auto *r=require_receiver(&isolate,args.Data(),args.This());observed.record=r!=nullptr;break;}
 case 8: {auto *r=require_typed_receiver(&isolate,args.Data(),args.This(),Variant::ARRAY);observed.record=r!=nullptr;break;}
 case 9: {auto *r=callback_registry(&isolate,args.Data());observed.registry=r!=nullptr;break;}
 }
 return {observed,counts,error};
}
}
`; }
 const code="#include <cassert>\n#include <cstdio>\n#include <string>\n#include <tuple>\n"+version("old_flow",false)+version("new_flow",true)+String.raw`
int main(){int cases=0;for(int entry=0;entry<10;++entry)for(int kind=0;kind<16;++kind){
 auto a=old_flow::exercise(entry,kind);auto b=new_flow::exercise(entry,kind);
 assert(std::tie(a.observation.state,a.observation.registry,a.observation.record,a.observation.type,a.error,a.count.receiver)==std::tie(b.observation.state,b.observation.registry,b.observation.record,b.observation.type,b.error,b.count.receiver));
#if JSBRADGE_NATIVE_CALL_SPEED
 const int reads=entry<5?1:entry<7?(kind==1||kind==11||kind==12?0:1):0;
 assert(a.count.data-b.count.data==reads);
 assert(a.count.external-b.count.external==(entry<5?1:0));
 assert(a.count.value-b.count.value==(entry<5&&kind!=1&&kind!=11&&kind!=12?1:0));
#else
 assert(std::tie(a.count.data,a.count.external,a.count.value)==std::tie(b.count.data,b.count.external,b.count.value));
#endif
 if(entry<5&&(kind==1||kind==2||kind==3||kind==11||kind==12)){assert(b.count.receiver==0);assert(b.error==(kind==11?"original exception":"JSB_RUNTIME_MISMATCH"));}
 ++cases;
}std::printf("callback metadata: %d controlled comparisons; no timing\n",cases);}
`;
 const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-native-callback-data-"));
 const settings=JSON.parse(read(".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json").replace(/^\uFEFF/u,""));
 let install=path.dirname(settings.compilerExecutable);for(let i=0;i<7;i++)install=path.dirname(install);
 const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",`call "${path.join(install,"Common7/Tools/VsDevCmd.bat")}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],{encoding:"utf8",windowsHide:true,windowsVerbatimArguments:true,timeout:60000});assert.equal(setup.status,0,setup.stderr);
 const env={...process.env};for(const line of setup.stdout.split(/\r?\n/u)){const at=line.indexOf("=");if(at>0)env[line.slice(0,at)]=line.slice(at+1);}
 const file=path.join(work,"contract.cpp");fs.writeFileSync(file,code,{flag:"wx"});const results=[];
 for(const speed of [0,1]){
  const exe=path.join(work,"contract-"+speed+".exe"),args=["/nologo","/std:c++20","/EHsc","/utf-8","/O2","/MT","/DJSBRADGE_NATIVE_CALL_SPEED="+speed,file,"/Fo:"+path.join(work,"contract-"+speed+".obj"),"/Fe:"+exe];
  const build=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,encoding:"utf8",windowsHide:true,timeout:60000});fs.writeFileSync(path.join(work,"compile-"+speed+".json"),JSON.stringify(build,null,2)+"\n");assert.equal(build.status,0,build.stdout+build.stderr);
  const run=cp.spawnSync(exe,[],{cwd:work,encoding:"utf8",windowsHide:true,timeout:10000});fs.writeFileSync(path.join(work,"run-"+speed+".json"),JSON.stringify(run,null,2)+"\n");assert.equal(run.status,0,run.stdout+run.stderr);results.push({speed,status:run.status,stdout:run.stdout});
 }
 const report={work,baselineSha256:sha(old),containerSha256:sha(container),wrapperSha256:sha(wrapper),programSha256:sha(code),casesPerProfile:160,results,timingCollected:false,runtimeLaunched:false,limitations:"Production initialization segments/helpers only; fake V8 Data, state/registry and public receiver checks. No live GC, reentry, concurrent disposal or throughput proof; complete bodies/guards and actual DLL correctness checked separately."};
 fs.writeFileSync(path.join(work,"report.json"),JSON.stringify(report,null,2)+"\n");console.log(JSON.stringify(report));return report;
};
if(require.main===module)module.exports();
