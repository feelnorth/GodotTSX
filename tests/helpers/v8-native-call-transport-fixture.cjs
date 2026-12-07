"use strict";
// 完整生产prepared kernel／codec／prepare的受控差分；不执行Godot或计时。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict"),cp=require("node:child_process");
module.exports=function(){
const s=require("./v8-native-call-transport-source.cjs"),p={old:s.loadLegacyNormalized(),next:s.loadNormalized()}, {take}=s,root=path.resolve(__dirname,"../.."),sha=s.sha;
const out=fs.mkdtempSync(path.join(root,".generated-checks/v8-native-call-transport-"));
const prelude=String.raw`
#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <optional>
#include <span>
#include <tuple>
#include <variant>
#include <vector>
#include <type_traits>
#define GODOTTSX_NATIVE_CALL_SPEED 1
#define GODOTTSX_ENABLE_TEST_PROBES 1
enum Kind:uint32_t{GODOTTSX_ENGINE_TYPED_VALUE_VOID=0,GODOTTSX_ENGINE_TYPED_VALUE_BOOL=1,GODOTTSX_ENGINE_TYPED_VALUE_INT=2,GODOTTSX_ENGINE_TYPED_VALUE_FLOAT=3,GODOTTSX_ENGINE_TYPED_VALUE_OBJECT=4,GODOTTSX_ENGINE_TYPED_VALUE_STRING=5,GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME=6,GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH=7,GODOTTSX_ENGINE_TYPED_VALUE_RID=8,GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE=9,GODOTTSX_ENGINE_TYPED_VALUE_VARIANT=10,GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2=11,GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2I=12,GODOTTSX_ENGINE_TYPED_VALUE_RECT2=13,GODOTTSX_ENGINE_TYPED_VALUE_RECT2I=14,GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3=15,GODOTTSX_ENGINE_TYPED_VALUE_VECTOR3I=16,GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM2D=17,GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4=18,GODOTTSX_ENGINE_TYPED_VALUE_VECTOR4I=19,GODOTTSX_ENGINE_TYPED_VALUE_PLANE=20,GODOTTSX_ENGINE_TYPED_VALUE_QUATERNION=21,GODOTTSX_ENGINE_TYPED_VALUE_AABB=22,GODOTTSX_ENGINE_TYPED_VALUE_BASIS=23,GODOTTSX_ENGINE_TYPED_VALUE_TRANSFORM3D=24,GODOTTSX_ENGINE_TYPED_VALUE_PROJECTION=25,GODOTTSX_ENGINE_TYPED_VALUE_COLOR=26};
enum class GodotTSXTypedValueKind{NIL,BOOL,INT,FLOAT,OBJECT,STRING,RID,VARIANT,VECTOR2,VECTOR2I,VECTOR3,VECTOR3I,VECTOR4,VECTOR4I,RECT2,RECT2I,TRANSFORM2D,PLANE,QUATERNION,AABB,BASIS,TRANSFORM3D,PROJECTION,COLOR};
enum class GodotTSXTypedError{OK,JSB_TYPE_MISMATCH};
enum class GodotTSXTypedMethodCallKind{INSTANCE,STATIC};
using GodotTSXEngineObjectV1=void*;
struct Object{void*_owner=nullptr;};
template<int N>struct Scalar{int payload=37;Scalar()=default;explicit Scalar(int n):payload(n){}template<int M>explicit Scalar(const Scalar<M>&v):payload(v.payload){}};
using String=Scalar<1>;using StringName=Scalar<2>;using NodePath=Scalar<3>;using Vector2=Scalar<4>;using Vector2i=Scalar<5>;using Vector3=Scalar<6>;using Vector3i=Scalar<7>;using Vector4=Scalar<8>;using Vector4i=Scalar<9>;using Rect2=Scalar<10>;using Rect2i=Scalar<11>;using Transform2D=Scalar<12>;using Plane=Scalar<13>;using Quaternion=Scalar<14>;using AABB=Scalar<15>;using Basis=Scalar<16>;using Transform3D=Scalar<17>;using Projection=Scalar<18>;using Color=Scalar<19>;
struct Variant{enum Type{NIL,RID,CALLABLE};Type type=NIL;int payload=37;Variant()=default;Variant(Type t,int n=37):type(t),payload(n){}Type get_type()const{return type;}};
struct RID:Scalar<20>{RID()=default;explicit RID(int n):Scalar(n){}explicit RID(const Variant&v):Scalar(v.payload){}};
struct Callable:Scalar<21>{Callable()=default;explicit Callable(int n):Scalar(n){}explicit Callable(const Variant&v):Scalar(v.payload){}};
struct Result{bool ok=false;int error=0,payload=0;bool prepared=false;uint32_t kind=0;std::vector<int>events;friend bool operator==(const Result&,const Result&)=default;};
static int checks=0;
void check(bool value){++checks;if(!value){std::fprintf(stderr,"transport check failed %d\n",checks);std::exit(41);}}
`;
const sourceKinds={BOOL:"bool",INT:"int64_t",FLOAT:"double",STRING:"String",RID:"RID",VARIANT:"Variant",VECTOR2:"Vector2",VECTOR2I:"Vector2i",VECTOR3:"Vector3",VECTOR3I:"Vector3i",VECTOR4:"Vector4",VECTOR4I:"Vector4i",RECT2:"Rect2",RECT2I:"Rect2i",TRANSFORM2D:"Transform2D",PLANE:"Plane",QUATERNION:"Quaternion",AABB:"AABB",BASIS:"Basis",TRANSFORM3D:"Transform3D",PROJECTION:"Projection",COLOR:"Color",OBJECT:"void *"};
function world(ns,s,newer){
const codec=take(s.c,"void *godottsx_prepare_native_argument("),prepare=take(s.b,"bool prepare_v8_signature_argument("),kernelStart=s.k.indexOf("#if GODOTTSX_NATIVE_CALL_SPEED\nbool godottsx_invoke_prepared_native_method("),oldKernel=take(s.k,"bool godottsx_invoke_prepared_native_method(");
const kernel=newer?s.k.slice(kernelStart,s.k.indexOf("\nnamespace {",kernelStart)):oldKernel;
assert.ok(!newer||kernelStart>=0);
const validated=take(s.h,"struct GodotTSXNativeValidatedCall {")+";";
const registry=String.raw`
struct GodotTSXTypedBindingRegistry{std::vector<int>events;bool allowed=true;void note_generated_method_dispatch(){events.push_back(1);}void note_v8_method_plan_dispatch(){events.push_back(2);}void note_native_slot_dispatch(uint32_t s,bool numeric,uint32_t slots){events.push_back(3);events.push_back(int(s));events.push_back(numeric?1:0);events.push_back(int(slots));}void note_v8_native_host_ptrcall(){events.push_back(4);}bool is_typed_class_compatible(uint32_t a,uint32_t b)const{return allowed&&(a==b||b==1);}};
struct GodotTSXValidatedObject{Object*native_ptr=nullptr;uint32_t class_id=0;bool resolved=false;GodotTSXEngineObjectV1 engine_object_ptr=nullptr;Object**native_ptr_slot=nullptr;};
struct GodotTSXValidatedObjectCall{GodotTSXTypedBindingRegistry*registry=nullptr;GodotTSXValidatedObject receiver;GodotTSXValidatedObject arguments[16];GodotTSXTypedMethodCallKind method_call_kind=GodotTSXTypedMethodCallKind::INSTANCE;};
struct GodotTSXNativeValue{using Storage=std::variant<std::monostate,bool,int64_t,double,String,StringName,NodePath,RID,Callable,Variant,Vector2,Vector2i,Vector3,Vector3i,Vector4,Vector4i,Rect2,Rect2i,Transform2D,Plane,Quaternion,AABB,Basis,Transform3D,Projection,Color,void*>;Storage storage;GodotTSXTypedValueKind kind=GodotTSXTypedValueKind::NIL;bool prepared=false;uint32_t prepared_kind=0;template<class T>T*get_if(){return std::get_if<T>(&storage);}template<class T>const T*get_if()const{return std::get_if<T>(&storage);}template<class T>void set_native(uint32_t k,T v){storage=std::move(v);prepared=true;prepared_kind=k;}template<class T>void source(GodotTSXTypedValueKind k,T v){kind=k;storage=std::move(v);}};
template<uint32_t Kind>struct GodotTSXNativeCodecType;
`;
const codecs=Object.entries(sourceKinds).map(([kind,T])=>`template<>struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_${kind}>{using Type=${T};static constexpr bool input=true;static constexpr auto source_kind=GodotTSXTypedValueKind::${kind};};`).join("\n")+String.raw`
template<>struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME>{using Type=StringName;static constexpr bool input=true;};
template<>struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH>{using Type=NodePath;static constexpr bool input=true;};
template<>struct GodotTSXNativeCodecType<GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE>{using Type=Callable;static constexpr bool input=true;};
struct GodotTSXNativeSignaturePlan{uint32_t signature_id=91,argument_count=0;struct{uint32_t class_id=42;}arguments[4];};
struct Default{void(*initialize_storage)(void*)=nullptr;};
struct GodotTSXNativeMethodSpec{const GodotTSXNativeSignaturePlan*signature=nullptr;uint32_t required_argument_count=0;Default defaults[4];};
struct GodotTSXBoundNativeMethodPlan{const GodotTSXNativeMethodSpec*spec=nullptr;void*engine_method=nullptr;};
struct Host{GodotTSXTypedBindingRegistry*registry=nullptr;bool accept=true,nested=false;int calls=0;void*expected=nullptr;};
static Host*active=nullptr;
bool godottsx_call_engine_typed_raw_ptrcall(void*method,void*object,const void**arguments,void*result){auto*h=active;h->registry->events.push_back(5);++h->calls;check(method==reinterpret_cast<void*>(77));check(object==h->expected);if(arguments)h->registry->events.push_back(*static_cast<const int*>(arguments[0]));if(result)*static_cast<int*>(result)=123;return h->accept;}
`;
const engineObject=take(fs.readFileSync(path.join(root,"native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp"),"utf8").replace(/\r/g,""),"GodotTSXEngineObjectV1 godottsx_validated_engine_object(");
const storage=take(fs.readFileSync(path.join(root,"native/godottsx_runtime/backends/v8/v8_native_method_entry.h"),"utf8").replace(/\r/g,""),"class V8NativeActualStorage {");
const fixed=String.raw`
struct Argument{std::optional<GodotTSXNativeValue>compatibility;bool direct=false;};struct V8NativeSuppliedFrame{std::array<Argument,4>arguments;};
template<uint32_t K>void init(void*p){using T=typename GodotTSXNativeCodecType<K>::Type;new(p)T();}
template<uint32_t K>Result Prepare(int scenario){using T=typename GodotTSXNativeCodecType<K>::Type;GodotTSXTypedBindingRegistry registry;GodotTSXNativeSignaturePlan sig;GodotTSXNativeMethodSpec spec;spec.signature=&sig;spec.defaults[0].initialize_storage=&init<K>;spec.required_argument_count=0;
 ${newer?"GodotTSXNativeArgumentObjects":"GodotTSXNativeValidatedCall"} ctx;ctx.registry=&registry;std::array<GodotTSXValidatedObject,1>objects;ctx.arguments=objects;objects[0].resolved=true;objects[0].class_id=42;objects[0].engine_object_ptr=reinterpret_cast<void*>(99);
 V8NativeActualStorage<T>actual;V8NativeSuppliedFrame frame;auto&v=frame.arguments[0].compatibility.emplace();
 if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_STRING_NAME||K==GODOTTSX_ENGINE_TYPED_VALUE_NODE_PATH)v.template source<String>(GodotTSXTypedValueKind::STRING,String(37));
 else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_CALLABLE)v.template source<Variant>(GodotTSXTypedValueKind::VARIANT,Variant(Variant::CALLABLE,37));
 else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_OBJECT)v.template source<void*>(GodotTSXTypedValueKind::OBJECT,nullptr);
 else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_BOOL)v.template source<bool>(GodotTSXTypedValueKind::BOOL,true);
 else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_INT)v.template source<int64_t>(GodotTSXTypedValueKind::INT,37);
 else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_FLOAT)v.template source<double>(GodotTSXTypedValueKind::FLOAT,37.0);
 else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_VARIANT)v.template source<Variant>(GodotTSXTypedValueKind::VARIANT,Variant(Variant::NIL,37));
 else v.template source<T>(GodotTSXNativeCodecType<K>::source_kind,T(37));
 if(scenario==1)v.kind=GodotTSXTypedValueKind::NIL;
 if(scenario==2){v.prepared=true;v.prepared_kind=999;}
 if(scenario==3){ctx.registry=nullptr;objects[0].resolved=false;}
 if(scenario==4)registry.allowed=false;
 if(scenario==5)ctx.arguments={};
 if(scenario==6){frame.arguments[0].direct=true;actual.emplace(T());}
 GodotTSXTypedError error=GodotTSXTypedError::OK;const void*argv[4]={};Result r;r.ok=prepare_v8_signature_argument<0,K>(spec,ctx,scenario==7?0:1,&frame,actual,argv,error);r.error=int(error);r.prepared=v.prepared;r.kind=v.prepared_kind;
 if(r.ok){const T*x=static_cast<const T*>(argv[0]);if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_BOOL)r.payload=*x;else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_INT||K==GODOTTSX_ENGINE_TYPED_VALUE_FLOAT)r.payload=int(*x);else if constexpr(K==GODOTTSX_ENGINE_TYPED_VALUE_OBJECT)r.payload=int(reinterpret_cast<uintptr_t>(*x));else r.payload=x->payload;}
 return r;}
Result Invoke(int scenario){GodotTSXTypedBindingRegistry registry;GodotTSXNativeSignaturePlan sig;sig.argument_count=scenario%2;GodotTSXNativeMethodSpec spec;spec.signature=&sig;GodotTSXBoundNativeMethodPlan plan{&spec,reinterpret_cast<void*>(77)};
 Object native{reinterpret_cast<void*>(99)};Object*slot=&native;GodotTSXNativeValidatedCall ctx;ctx.registry=&registry;ctx.receiver.resolved=true;ctx.receiver.class_id=42;ctx.receiver.engine_object_ptr=reinterpret_cast<void*>(99);ctx.receiver.native_ptr=&native;ctx.receiver.native_ptr_slot=&slot;
 Host host{&registry,scenario<4,false,0,reinterpret_cast<void*>(99)};active=&host;const int input=37;const void*argv[]={&input};int output=0;GodotTSXTypedError error=GodotTSXTypedError::OK;
 if(scenario==2)ctx.receiver.engine_object_ptr=nullptr;if(scenario==3){ctx.receiver.engine_object_ptr=nullptr;ctx.receiver.native_ptr=nullptr;}
 Result r;
 ${newer?String.raw`if(scenario<2||scenario>=4)r.ok=godottsx_invoke_prepared_native_method(plan,registry.events.empty()?&registry:nullptr,ctx.receiver.engine_object_ptr,argv,&output,3,scenario%2,error);else r.ok=godottsx_invoke_prepared_native_method(plan,ctx,argv,&output,3,scenario%2,error);`:String.raw`r.ok=godottsx_invoke_prepared_native_method(plan,ctx,argv,&output,3,scenario%2,error);`}
 r.error=int(error);r.payload=output;r.kind=host.calls;r.events=registry.events;return r;}
`;
return `namespace ${ns}{\n`+registry+validated+"\n"+(newer?take(s.h,"struct GodotTSXNativeArgumentObjects {")+";\n":"")+codecs+"\n"+engineObject+"\ntemplate<typename T>\n"+storage+";\n"+(newer?"template<uint32_t Kind,typename ValidatedObjects>\n":"template<uint32_t Kind>\n")+codec+"\n"+kernel+"\nstruct Argument;struct V8NativeSuppliedFrame;\n"+fixed.slice(0,fixed.indexOf("template<uint32_t K>void init"))+"\ntemplate<size_t Index,uint32_t Kind,typename Storage>\n"+prepare+"\n"+fixed.slice(fixed.indexOf("template<uint32_t K>void init"))+"\n}\n";
}
const body=world("before",p.old,false)+world("after",p.next,true);
const kinds=Object.keys(sourceKinds).concat(["STRING_NAME","NODE_PATH","CALLABLE"]);
const main=String.raw`
int main(){${kinds.map(k=>`for(int n=0;n<8;++n){check(before::Prepare<GODOTTSX_ENGINE_TYPED_VALUE_${k}>(n)==after::Prepare<GODOTTSX_ENGINE_TYPED_VALUE_${k}>(n));}`).join("\n")}
for(int n=0;n<8;++n){auto a=before::Invoke(n),b=after::Invoke(n);check(a==b);check(a.kind==1);check(a.events.size()>=7);}
std::printf("{\"passed\":true,\"checks\":%d,\"types\":${kinds.length},\"oldCarrierBytes\":%zu,\"argumentViewBytes\":%zu}\n",checks,sizeof(before::GodotTSXNativeValidatedCall),sizeof(after::GodotTSXNativeArgumentObjects));}
`;
const source=prelude+body+main;fs.writeFileSync(path.join(out,"transport.cpp"),source,{flag:"wx"});
const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,""));let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;n++)install=path.dirname(install);
const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000});assert.equal(setup.status,0,setup.stderr);const env={...process.env};for(const l of setup.stdout.split(/\r?\n/u)){const at=l.indexOf("=");if(at>0)env[l.slice(0,at)]=l.slice(at+1);}
const exe=path.join(out,"transport.exe"),args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8",path.join(out,"transport.cpp"),"/Fo:"+path.join(out,"transport.obj"),"/Fe:"+exe];
const build=cp.spawnSync(settings.compilerExecutable,args,{env,cwd:out,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:8*1048576});fs.writeFileSync(path.join(out,"compile.json"),JSON.stringify({args,status:build.status,stdout:build.stdout,stderr:build.stderr},null,2)+"\n",{flag:"wx"});assert.equal(build.status,0,build.stdout+build.stderr);
const run=cp.spawnSync(exe,[],{cwd:out,env,windowsHide:true,encoding:"utf8",timeout:15000});fs.writeFileSync(path.join(out,"execution.json"),JSON.stringify({status:run.status,signal:run.signal,stdout:run.stdout,stderr:run.stderr},null,2)+"\n",{flag:"wx"});assert.equal(run.status,0,run.stdout+run.stderr);const result=JSON.parse(run.stdout);assert.equal(result.passed,true);
const raw=take(p.next.k,"bool godottsx_invoke_prepared_native_method("),codec=take(p.next.c,"void *godottsx_prepare_native_argument(");
const mutations=[
 {name:"wrong-engine-pointer",key:"k",from:raw,to:raw.replace("plan.engine_method, engine_object,","plan.engine_method, reinterpret_cast<void*>(98),")},
 {name:"lost-dispatch-count",key:"k",from:raw,to:raw.replace("  registry->note_generated_method_dispatch();","  // deliberately omitted")},
 {name:"lost-host-error",key:"k",from:raw,to:raw.replace("    error = GodotTSXTypedError::JSB_TYPE_MISMATCH;","    // deliberately omitted")},
 {name:"lost-object-class",key:"c",from:codec,to:codec.replace("!validated.registry->is_typed_class_compatible(object.class_id, class_id)","false")},
];
const negatives=[];
for(const m of mutations){assert.notEqual(m.from,m.to,m.name);const changed={...p.next,[m.key]:p.next[m.key].replace(m.from,m.to)},text=prelude+world("before",p.old,false)+world("after",changed,true)+main,file=path.join(out,m.name+".cpp"),target=path.join(out,m.name+".exe");fs.writeFileSync(file,text,{flag:"wx"});const a=[...args];a[a.indexOf(path.join(out,"transport.cpp"))]=file;a[a.indexOf("/Fo:"+path.join(out,"transport.obj"))]="/Fo:"+path.join(out,m.name+".obj");a[a.indexOf("/Fe:"+exe)]="/Fe:"+target;const b=cp.spawnSync(settings.compilerExecutable,a,{env,cwd:out,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:8*1048576});fs.writeFileSync(path.join(out,m.name+"-compile.json"),JSON.stringify({status:b.status,stdout:b.stdout,stderr:b.stderr},null,2)+"\n",{flag:"wx"});assert.equal(b.status,0,m.name+":"+b.stdout+b.stderr);const r=cp.spawnSync(target,[],{env,cwd:out,windowsHide:true,encoding:"utf8",timeout:15000});fs.writeFileSync(path.join(out,m.name+"-execution.json"),JSON.stringify({status:r.status,stdout:r.stdout,stderr:r.stderr},null,2)+"\n",{flag:"wx"});assert.equal(r.status,41,m.name);negatives.push({name:m.name,rejected:true,status:r.status});}
for(const member of["receiver","method_call_kind"]){const file=path.join(out,"forbidden-"+member+".cpp"),text=source+"\nvoid forbidden(){after::GodotTSXNativeArgumentObjects value; (void)value."+member+";}\n";fs.writeFileSync(file,text,{flag:"wx"});const a=[...args];a[a.indexOf(path.join(out,"transport.cpp"))]=file;a[a.indexOf("/Fo:"+path.join(out,"transport.obj"))]="/Fo:"+path.join(out,"forbidden-"+member+".obj");a[a.indexOf("/Fe:"+exe)]="/Fe:"+path.join(out,"forbidden-"+member+".exe");const r=cp.spawnSync(settings.compilerExecutable,a,{env,cwd:out,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:8*1048576});fs.writeFileSync(path.join(out,"forbidden-"+member+"-compile.json"),JSON.stringify({status:r.status,stdout:r.stdout,stderr:r.stderr},null,2)+"\n",{flag:"wx"});assert.notEqual(r.status,0,member);assert.ok((r.stdout||"").includes("C2039"),member);negatives.push({name:"forbidden-"+member,rejected:true,compileStatus:r.status});}
fs.writeFileSync(path.join(out,"report.json"),JSON.stringify({...result,negativeAlgorithms:mutations.length,forbiddenMemberCompilations:2,negatives,sourceSha256:sha(source),oldSources:Object.fromEntries(Object.entries(p.old).map(([k,s])=>[k,sha(s)])),newSources:Object.fromEntries(Object.entries(p.next).map(([k,s])=>[k,sha(s)])),productChanged:false,actualProductSources:true,runtimeLaunched:false,timingCollected:false,newFormalRuns:0,limits:["类型资源和外部世界为受控替身；不是实际V8／Host／GC或性能证据。","完整kernel、codec及参数prepare来自生产；固定callback其余安全正文另作完整差分锁定，实际两DLL仍须原14门和完整非计时。"]},null,2)+"\n",{flag:"wx"});console.log(JSON.stringify({...result,negativeAlgorithms:mutations.length,forbiddenMemberCompilations:2}));

return {out,passed:true};
};
