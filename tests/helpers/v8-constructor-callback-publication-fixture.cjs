"use strict";
// 固定真实V8；完整9a74/18.74构造注册流程与失败oracle，不启动Godot、不采集、不计时。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),cp=require("node:child_process");
module.exports=function run(){
const root=path.resolve(__dirname,"../.."),source=require("./v8-constructor-callback-publication-source.cjs"),{take}=source;
const sha=x=>crypto.createHash("sha256").update(x).digest("hex"),read=p=>fs.readFileSync(p,"utf8").replace(/\r/g,"");
// 文本提取器不解析条件编译；先精确选择本次实际speed分支，避免双分支的两个if共享一右括号。
function speedProjection(source){const stack=[],out=[];let active=true;for(const line of source.split("\n")){const m=line.match(/^\s*#\s*(if|ifdef|ifndef|else|elif|endif)\b(.*)$/);if(!m){if(active)out.push(line);continue;}const op=m[1],expr=m[2].trim();if(op==="if"||op==="ifdef"||op==="ifndef"){const known=op==="if"&&/JSBRADGE_NATIVE_CALL_SPEED/.test(expr),choice=!/^!JSBRADGE_NATIVE_CALL_SPEED$/.test(expr);stack.push({parent:active,known,choice});if(known)active=active&&choice;else if(active)out.push(line);}else if(op==="else"){const frame=stack.at(-1);assert.ok(frame);if(frame.known)active=frame.parent&&!frame.choice;else if(active)out.push(line);}else if(op==="endif"){const frame=stack.pop();assert.ok(frame);if(!frame.known&&active)out.push(line);active=frame.parent;}else{assert.fail("未支持的#elif："+line);}}assert.equal(stack.length,0);return out.join("\n");}
const after=source.load().replace(/\r/g,""),before=source.restore(after,"v8_typed_bindings.cpp");
const h=read(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h")),a=read(path.join(root,"native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp"));
const work=fs.mkdtempSync(path.join(root,".generated-checks/v8-constructor-callback-publication-")),provenance=[];
function write(name,data){fs.writeFileSync(path.join(work,name),typeof data==="string"?data:JSON.stringify(data,null,2)+"\n",{flag:"wx"});}
const afMarkers=["bool V8CallbackIdentity::operator==(","uint64_t hash_v8_callback_identity(","V8StableCallbackSlot::V8StableCallbackSlot(","bool encode_v8_typed_receiver_uint32(","bool decode_v8_typed_receiver_uint32(","V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot(","V8StableCallbackSlot *V8TypedObjectArena::activate_callback_slot_with_hash(","void V8TypedObjectArena::tombstone_callback_slot(","bool V8TypedObjectArena::callback_context_valid(","void *V8TypedObjectArena::resolve_callback_slot(","void *V8TypedObjectArena::resolve_trusted_callback_slot(","void *V8TypedObjectArena::resolve_callback_slot_fields(","bool V8TypedObjectArena::encode_callback_slot_data(","void *V8TypedObjectArena::resolve_indexed_callback_slot(","v8::Local<v8::ObjectTemplate> V8TypedObjectArena::callback_data_template(","bool V8TypedObjectArena::consume_callback_data_object_failure_for_test(","bool V8TypedObjectArena::is_owner_thread() const"];
const bfMarkers=["V8CallbackIdentity make_v8_callback_identity(","v8::MaybeLocal<v8::Value> make_v8_callback_data(","v8::MaybeLocal<v8::Value> make_v8_registered_binding_callback_data(","void *decode_v8_indexed_callback_data(","V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(","void *decode_v8_callback_data(","void *decode_v8_registered_callback_data(","V8TypedConstructorData *own_v8_constructor_data(","bool ensure_v8_typed_constructor_prototype(","bool v8_construct_typed_godot_object_for_class(","void v8_construct_typed_godot_object(","struct V8GeneratedClassRegistrationContext {","void register_v8_generated_class_constructor("];
function world(ns,s,newer){
 const rawSource=s;s=speedProjection(s);
 const types=["enum class V8CallbackTokenKind :","enum class V8CallbackSlotRole :","struct V8CallbackIdentity {","struct V8StableCallbackSlot {","struct V8TypedConstructorData {"].map(m=>take(h,m)+";").join("\n");
 const constants=h.slice(h.indexOf("inline constexpr uintptr_t kV8TypedReceiverTokenAlignment ="),h.indexOf("\nbool encode_v8_typed_receiver_uint32("));
 const af=afMarkers.map(m=>take(a,m)),bf=bfMarkers.map(m=>take(s,m)+(m.startsWith("struct ")?";":""));
 const idx=bfMarkers.indexOf("void v8_construct_typed_godot_object(");if(newer)bf.splice(idx,0,take(s,"v8::MaybeLocal<v8::Value> make_v8_generated_constructor_callback_data("),take(s,"V8TypedConstructorData *decode_v8_generated_constructor_callback_data("));
 // 完整原函数保留，仅在单独边界注入变体接管两个直接V8失败返回。正常变体fault_mode为0。
 const reg=bf.at(-1),getFrom="tpl->GetFunction(context->context)",getTo="FaultGetFunction(tpl, context->context)";
 const protoFrom='constructor\n           ->Get(context->context, make_v8_ascii_string(context->isolate, "prototype"))',protoTo='FaultPrototypeGet(constructor, context->context, make_v8_ascii_string(context->isolate, "prototype"))';
 assert.equal(reg.split(getFrom).length,2);assert.equal(reg.split(protoFrom).length,2);
 bf[bf.length-1]=reg.replace(getFrom,getTo).replace(protoFrom,protoTo);
 provenance.push({ns,sourceSha256:sha(rawSource),speedProjectionSha256:sha(s),arena:afMarkers.map((marker,i)=>({marker,sha256:sha(af[i])})),bindings:bfMarkers.map(marker=>({marker,sha256:sha(take(s,marker))})),privateFactory:newer?sha(take(s,"v8::MaybeLocal<v8::Value> make_v8_generated_constructor_callback_data(")):null,privateDecoder:newer?sha(take(s,"V8TypedConstructorData *decode_v8_generated_constructor_callback_data(")):null,registrationBoundaryAdapter:[{from:getFrom,to:getTo},{from:protoFrom,to:protoTo}]});
 return `namespace ${ns} {\n`+String.raw`
class V8TypedObjectArena;
struct JsBradgeTypedBindingRegistry{};
using JsBradgeEngineClassV1=const void*;using JsBradgeGeneratedDirectConstructor=void*(*)();
enum class JsBradgeTypedDisposalMode{NONE,DEFERRED_QUEUE_FREE};
struct V8DirectTypedMethodData{uint32_t method_id=7;JsBradgeTypedDisposalMode disposal_mode=JsBradgeTypedDisposalMode::NONE;};
struct V8DirectTypedMethodDispatchData{uint32_t class_id=42;std::string js_name="method";V8DirectTypedMethodData*method=nullptr;bool method_callback_active=false;};
${types}
${constants}
constexpr int JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT=2,JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT=2;
struct String{std::string text;String(const char*s):text(s){}String(std::string s):text(std::move(s)){}friend String operator+(const String&a,const String&b){return String(a.text+b.text);}};
void throw_typed_error(v8::Isolate*i,const char*code,const String&m){auto s=std::string(code)+":"+m.text;i->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8(i,s.c_str()).ToLocalChecked()));}
v8::Local<v8::String>make_v8_ascii_string(v8::Isolate*i,const char*s){return v8::String::NewFromUtf8(i,s).ToLocalChecked();}
v8::Local<v8::String>make_v8_string(v8::Isolate*i,const char*s){return make_v8_ascii_string(i,s);}
class V8FunctionCallbackHandleScope:private v8::HandleScope{public:explicit V8FunctionCallbackHandleScope(const v8::FunctionCallbackInfo<v8::Value>&args):v8::HandleScope(args.GetIsolate()){};};
struct MetadataPage{void*page=nullptr;V8TypedConstructorData*value=nullptr;bool alive=false;MetadataPage(){page=VirtualAlloc(nullptr,4096,MEM_RESERVE|MEM_COMMIT,PAGE_READWRITE);check(page);revive();}void forbid(){check(alive);value->~V8TypedConstructorData();alive=false;DWORD old=0;check(VirtualProtect(page,4096,PAGE_NOACCESS,&old)!=0);}void revive(){DWORD old=0;check(VirtualProtect(page,4096,PAGE_READWRITE,&old)!=0);value=new(page)V8TypedConstructorData;alive=true;}~MetadataPage(){if(alive)value->~V8TypedConstructorData();check(VirtualFree(page,0,MEM_RELEASE)!=0);}};
struct V8TypedObjectRecord{uint32_t class_id=0;};
class V8TypedObjectArena{public:
 v8::Isolate*isolate;JsBradgeTypedBindingRegistry*registry=nullptr;uint32_t arena_runtime_id=7;bool owner_thread_is_godot_main_thread=true,disposed=false,runtime_epoch_exhausted=false;
 std::thread::id owner_thread=std::this_thread::get_id();std::vector<std::unique_ptr<V8StableCallbackSlot>>callback_slots;std::unordered_set<V8StableCallbackSlot*>callback_slot_membership;v8::Global<v8::ObjectTemplate>stable_callback_data_template;
 bool fail_next_callback_slot_allocation=false,fail_next_callback_membership_insert=false,fail_next_callback_data_template=false,fail_next_callback_data_object=false;uint64_t fail_callback_data_ordinal=0,callback_data_attempt_count=0,callback_slot_reuse_count=0,callback_slot_hash_collision_count=0;mutable uint64_t callback_context_validation_count=0;
 std::vector<std::unique_ptr<MetadataPage>>pages;unsigned own_calls=0,host_calls=0;bool fail_own=false,fail_host=false;V8TypedObjectRecord record;
 explicit V8TypedObjectArena(v8::Isolate*i,JsBradgeTypedBindingRegistry*r):isolate(i),registry(r){i->SetData(0,this);}~V8TypedObjectArena(){stable_callback_data_template.Reset();if(isolate->GetData(0)==this)isolate->SetData(0,nullptr);}
 bool is_owner_thread()const;uint32_t runtime_id()const{return arena_runtime_id;}JsBradgeTypedBindingRegistry*binding_registry()const{return registry;}
 static V8TypedObjectArena*from_isolate(v8::Isolate*i){return i?static_cast<V8TypedObjectArena*>(i->GetData(0)):nullptr;}
 V8StableCallbackSlot*activate_callback_slot(const V8CallbackIdentity&,void*);V8StableCallbackSlot*activate_callback_slot_with_hash(const V8CallbackIdentity&,uint64_t,void*);void tombstone_callback_slot(V8StableCallbackSlot*);
 private:bool callback_context_valid(uint32_t)const;
 public:${take(h,"bool registered_method_callback_epoch_valid(")}
 void*resolve_callback_slot_fields(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;void*resolve_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;void*resolve_trusted_callback_slot(V8StableCallbackSlot*,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t)const;
 bool encode_callback_slot_data(V8StableCallbackSlot*,uint64_t&)const;void*resolve_indexed_callback_slot(uint64_t,V8CallbackTokenKind,V8CallbackSlotRole,uint32_t*=nullptr)const;
 v8::Local<v8::ObjectTemplate>callback_data_template();bool consume_callback_data_object_failure_for_test();
 V8TypedConstructorData*own_constructor_data(uint32_t id,const char*,JsBradgeGeneratedDirectConstructor direct){++own_calls;if(fail_own)return nullptr;pages.push_back(std::make_unique<MetadataPage>());auto*d=pages.back()->value;d->registry=registry;d->arena=this;d->class_id=id;d->engine_class=reinterpret_cast<const void*>(1);d->direct_constructor=direct;return d;}
 V8TypedObjectRecord*construct_typed_object(V8TypedConstructorData*d){++host_calls;record.class_id=d->class_id;return fail_host?nullptr:&record;}
 void close(){disposed=true;for(auto&p:pages)if(p->alive)p->forbid();}
};
${af.join("\n")}
static bool prototype_ok=true;static int fault_mode=0;static v8::Global<v8::Function>escaped;static V8TypedObjectArena*active_arena=nullptr;static bool reenter_setter=false;static unsigned setter_calls=0;
bool configure_v8_typed_constructor_prototype(v8::Isolate*,v8::Local<v8::Context>,v8::Local<v8::Object>,uint32_t){return prototype_ok;}
bool bind_v8_typed_object_receiver(v8::Isolate*i,v8::Local<v8::Object>receiver,V8TypedObjectRecord*r){return receiver->Set(i->GetCurrentContext(),make_v8_ascii_string(i,"observedClassId"),v8::Integer::NewFromUnsigned(i,r->class_id)).FromMaybe(false);}
struct JsBradgeGeneratedTypedClassInfo{uint32_t class_id;const char*name;bool constructible;JsBradgeGeneratedDirectConstructor direct_constructor=nullptr;};
v8::MaybeLocal<v8::Function>FaultGetFunction(v8::Local<v8::FunctionTemplate>tpl,v8::Local<v8::Context>c){auto actual=tpl->GetFunction(c);if(fault_mode==1){v8::Local<v8::Function>f;check(actual.ToLocal(&f));escaped.Reset(c->GetIsolate(),f);return {};}return actual;}
v8::MaybeLocal<v8::Value>FaultPrototypeGet(v8::Local<v8::Function>f,v8::Local<v8::Context>c,v8::Local<v8::String>key){if(fault_mode==2){escaped.Reset(c->GetIsolate(),f);return v8::Integer::New(c->GetIsolate(),0);}return f->Get(c,key);}
${bf.join("\n")}
v8::MaybeLocal<v8::Value>Publish(v8::Isolate*i,V8TypedConstructorData*d){return ${newer?"make_v8_generated_constructor_callback_data(i,d)":"make_v8_callback_data(i,make_v8_callback_identity(V8CallbackTokenKind::CONSTRUCTOR,V8CallbackSlotRole::CONSTRUCTOR,d->class_id,d->class_id,\"fixture\"),d)"};}
std::string Invoke(v8::Isolate*i,v8::Local<v8::Context>c,v8::Local<v8::Function>f,bool construct=true){v8::TryCatch tc(i);v8::Local<v8::Value>v;if(construct){v8::Local<v8::Object>o;if(f->NewInstance(c).ToLocal(&o))v=o;}else f->Call(c,v8::Undefined(i),0,nullptr).ToLocal(&v);if(v.IsEmpty()){check(tc.HasCaught());v8::String::Utf8Value s(i,tc.Exception());return std::string(*s).substr(0,std::string(*s).find(':',7));}check(v->IsObject());auto id=v.As<v8::Object>()->Get(c,make_v8_ascii_string(i,"observedClassId")).ToLocalChecked();return std::to_string(id->Uint32Value(c).FromMaybe(0));}
void Reject(v8::Local<v8::Name>,const v8::PropertyCallbackInfo<v8::Value>&info){info.GetReturnValue().Set(v8::Undefined(info.GetIsolate()));}
void NamespaceSetter(v8::Local<v8::Name>,v8::Local<v8::Value>value,const v8::PropertyCallbackInfo<void>&info){++setter_calls;auto*i=info.GetIsolate();check(value->IsFunction());escaped.Reset(i,value.As<v8::Function>());if(reenter_setter)check(Invoke(i,i->GetCurrentContext(),value.As<v8::Function>())=="42");i->ThrowException(v8::Exception::Error(make_v8_ascii_string(i,"namespace-rejected")));}
V8TypedConstructorData*Own(V8TypedObjectArena&a,uint32_t id){auto*d=a.own_constructor_data(id,"fixture",nullptr);d->prototype.Reset(a.isolate,v8::Object::New(a.isolate));return d;}
v8::Local<v8::Function>Function(v8::Isolate*i,v8::Local<v8::Context>c,V8TypedConstructorData*d,bool generic=false){v8::Local<v8::Value>data;if(generic){data=make_v8_callback_data(i,make_v8_callback_identity(V8CallbackTokenKind::CONSTRUCTOR,V8CallbackSlotRole::CONSTRUCTOR,42,42,"generic"),d).ToLocalChecked();}else data=Publish(i,d).ToLocalChecked();return v8::Function::New(c,v8_construct_typed_godot_object,data).ToLocalChecked();}
std::vector<std::string>Exercise(v8::Isolate*i,v8::Local<v8::Context>c,int scenario){
 v8::HandleScope hs(i);JsBradgeTypedBindingRegistry registry;V8TypedObjectArena arena(i,&registry);active_arena=&arena;prototype_ok=true;fault_mode=0;escaped.Reset();reenter_setter=false;setter_calls=0;
 auto*d=Own(arena,42);auto f=Function(i,c,d);std::vector<std::string>out;
 switch(scenario){case 1:arena.registry=nullptr;break;case 2:arena.disposed=true;break;case 3:++arena.arena_runtime_id;break;case 4:arena.arena_runtime_id=0;break;case 5:arena.runtime_epoch_exhausted=true;break;case 6:arena.owner_thread_is_godot_main_thread=false;break;case 7:arena.owner_thread=std::thread::id();break;case 8:prototype_ok=false;break;case 9:d->engine_class=nullptr;break;case 10:arena.fail_host=true;break;case 11:i->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);break;
 case 12:arena.close();break;case 13:++arena.arena_runtime_id;arena.pages.front()->forbid();break;case 14:arena.owner_thread_is_godot_main_thread=false;arena.pages.front()->forbid();break;
 case 15:{arena.close();arena.disposed=false;++arena.arena_runtime_id;arena.pages.front()->revive();auto*nd=arena.pages.front()->value;nd->registry=&registry;nd->arena=&arena;nd->class_id=43;nd->engine_class=reinterpret_cast<const void*>(1);nd->prototype.Reset(i,v8::Object::New(i));auto nf=Function(i,c,nd);out.push_back(Invoke(i,c,nf));break;}
 case 16:{auto*other=Own(arena,43);auto nf=Function(i,c,other);out.push_back(Invoke(i,c,nf));break;}
 case 17:arena.runtime_epoch_exhausted=true;arena.pages.front()->forbid();break;
 case 18:{// 受控close早失败：未提交disposed/未释放metadata；不冒充完整生产teardown。
  check(!arena.disposed&&arena.pages.front()->alive);out.push_back(Invoke(i,c,f));check(out.back()=="42");arena.close();break;}
 }
 out.insert(out.begin(),Invoke(i,c,f));out.push_back(std::to_string(arena.host_calls));escaped.Reset();return out;
}
int Boundary(v8::Isolate*i,v8::Local<v8::Context>c){
 v8::HandleScope hs(i);JsBradgeTypedBindingRegistry registry;V8TypedObjectArena arena(i,&registry);prototype_ok=true;auto*d=Own(arena,42);auto data=Publish(i,d).ToLocalChecked();check(data->IsObject()==${newer?"true":"false"});check(arena.callback_slots.size()==${newer?"0":"1"});check(decode_v8_callback_data(i,data,V8CallbackTokenKind::CONSTRUCTOR,V8CallbackSlotRole::CONSTRUCTOR)==${newer?"nullptr":"d"});auto f=v8::Function::New(c,v8_construct_typed_godot_object,data).ToLocalChecked();check(Invoke(i,c,f)=="42");check(Invoke(i,c,f,false).find("JSB_TYPE_MISMATCH")!=std::string::npos);
 // 通用BigInt入口same-identity转发/失败墓碑/重新激活保留原协议。
 auto g=Function(i,c,d,true);auto*other=Own(arena,43);auto fresh=make_v8_callback_data(i,make_v8_callback_identity(V8CallbackTokenKind::CONSTRUCTOR,V8CallbackSlotRole::CONSTRUCTOR,42,42,"generic"),other).ToLocalChecked();check(fresh->IsBigInt());check(Invoke(i,c,g)=="43");{v8::TryCatch tc(i);arena.fail_next_callback_data_object=true;v8::Local<v8::Value>ignored;check(!make_v8_callback_data(i,make_v8_callback_identity(V8CallbackTokenKind::CONSTRUCTOR,V8CallbackSlotRole::CONSTRUCTOR,42,42,"generic"),d).ToLocal(&ignored)&&tc.HasCaught());}check(Invoke(i,c,g).find("JSB_METHOD_NOT_BOUND")!=std::string::npos);Function(i,c,d,true);check(Invoke(i,c,g)=="42");
 auto wrong=make_v8_callback_data(i,make_v8_callback_identity(V8CallbackTokenKind::DIRECT_SIGNAL,V8CallbackSlotRole::SIGNAL,99,99,"wrong"),d).ToLocalChecked();check(decode_v8_callback_data(i,wrong,V8CallbackTokenKind::CONSTRUCTOR,V8CallbackSlotRole::CONSTRUCTOR)==nullptr);auto wf=v8::Function::New(c,v8_construct_typed_godot_object,wrong).ToLocalChecked();check(Invoke(i,c,wf).find("JSB_METHOD_NOT_BOUND")!=std::string::npos);
 ${newer?String.raw`// 私有factory的更窄资格；不把旧通用factory的任意payload域冒充同一合同。
 for(int n=0;n<10;n++){arena.registry=&registry;arena.disposed=false;arena.arena_runtime_id=7;arena.runtime_epoch_exhausted=false;arena.owner_thread_is_godot_main_thread=true;arena.owner_thread=std::this_thread::get_id();d->arena=&arena;d->registry=&registry;d->class_id=42;if(n==0)arena.registry=nullptr;else if(n==1)arena.disposed=true;else if(n==2)arena.arena_runtime_id=0;else if(n==3)arena.runtime_epoch_exhausted=true;else if(n==4)arena.owner_thread_is_godot_main_thread=false;else if(n==5)arena.owner_thread=std::thread::id();else if(n==6)d->arena=nullptr;else if(n==7)d->registry=nullptr;else if(n==8)d->class_id=0;v8::TryCatch tc(i);v8::Local<v8::Value>ignored;check(!make_v8_generated_constructor_callback_data(i,n==9?nullptr:d).ToLocal(&ignored)&&tc.HasCaught());}
 arena.registry=&registry;arena.disposed=false;arena.arena_runtime_id=7;arena.runtime_epoch_exhausted=false;arena.owner_thread_is_godot_main_thread=true;arena.owner_thread=std::this_thread::get_id();d->arena=&arena;d->registry=&registry;d->class_id=42;`:""}
 return 1;
}
int Registration(v8::Isolate*i,v8::Local<v8::Context>c,int failure){
 v8::HandleScope hs(i);JsBradgeTypedBindingRegistry registry;V8TypedObjectArena arena(i,&registry);active_arena=&arena;prototype_ok=true;fault_mode=0;escaped.Reset();reenter_setter=failure==6;setter_calls=0;
 V8GeneratedClassRegistrationContext context;context.isolate=i;context.context=c;context.namespace_object=v8::Object::New(i);context.registry=&registry;
 const JsBradgeGeneratedTypedClassInfo info{42,"A",true,nullptr},other{43,"B",true,nullptr};
 v8::Local<v8::Function>prior;
 if(failure!=0){const JsBradgeGeneratedTypedClassInfo previous{99,"Z",true,nullptr};register_v8_generated_class_constructor(previous,&context);check(context.success);prior=context.namespace_object->Get(c,make_v8_ascii_string(i,"Z")).ToLocalChecked().As<v8::Function>();check(Invoke(i,c,prior)=="99");}
 if(failure==1||failure==2){fault_mode=failure;}
 if(failure==3)arena.fail_next_callback_data_object=true;
 if(failure==4)arena.fail_next_callback_data_template=true;
 if(failure==5||failure==6)check(context.namespace_object->SetNativeDataProperty(c,make_v8_ascii_string(i,"A"),Reject,NamespaceSetter).FromMaybe(false));
 {v8::TryCatch tc(i);register_v8_generated_class_constructor(info,&context);if(tc.HasCaught())tc.Reset();}
 if(failure==0){check(context.success);check(arena.own_calls==1);auto f=context.namespace_object->Get(c,make_v8_ascii_string(i,"A")).ToLocalChecked().As<v8::Function>();check(Invoke(i,c,f)=="42");register_v8_generated_class_constructor(other,&context);check(context.success);auto g=context.namespace_object->Get(c,make_v8_ascii_string(i,"B")).ToLocalChecked().As<v8::Function>();check(Invoke(i,c,g)=="43");check(Invoke(i,c,f)=="42");arena.close();check(Invoke(i,c,f).find("JSB_METHOD_NOT_BOUND")!=std::string::npos);return 1;}
 check(!context.success);arena.close();check(!prior.IsEmpty()&&Invoke(i,c,prior).find("JSB_METHOD_NOT_BOUND")!=std::string::npos);if(!escaped.IsEmpty())check(Invoke(i,c,escaped.Get(i)).find("JSB_METHOD_NOT_BOUND")!=std::string::npos);if(failure==5||failure==6)check(setter_calls==1);escaped.Reset();fault_mode=0;return 1;
}
int Duplicate(v8::Isolate*i,v8::Local<v8::Context>c){v8::HandleScope hs(i);JsBradgeTypedBindingRegistry registry;V8TypedObjectArena arena(i,&registry);prototype_ok=true;fault_mode=0;V8GeneratedClassRegistrationContext context;context.isolate=i;context.context=c;context.namespace_object=v8::Object::New(i);context.registry=&registry;JsBradgeGeneratedTypedClassInfo info{42,"A",true,nullptr};register_v8_generated_class_constructor(info,&context);check(context.success&&arena.own_calls==1);const auto slots=arena.callback_slots.size();register_v8_generated_class_constructor(info,&context);${newer?"check(!context.success&&arena.own_calls==1&&arena.callback_slots.size()==slots);":"check(arena.own_calls==2);"}arena.close();return 1;}
}
`;
}
const common=String.raw`#include <v8.h>
#include <libplatform/libplatform.h>
#include <windows.h>
#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <limits>
#include <memory>
#include <new>
#include <string>
#include <thread>
#include <unordered_set>
#include <vector>
#define JSBRADGE_ENABLE_TEST_PROBES 1
#define JSBRADGE_NATIVE_CALL_SPEED 1
static uint64_t checks=0;
#define check(x) do{++checks;if(!(x)){std::fprintf(stderr,"controlled assertion: %s at %d\n",#x,__LINE__);std::exit(41);}}while(false)
`;
const main=String.raw`int main(int argc,char**argv){bool jitless=argc==2&&std::strcmp(argv[1],"--jitless")==0;v8::V8::SetFlagsFromString(jitless?"--expose-gc --jitless --max-old-space-size=128":"--expose-gc --max-old-space-size=128");v8::V8::InitializeICUDefaultLocation(argv[0]);auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();auto allocator=std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());v8::Isolate::CreateParams params;params.array_buffer_allocator=allocator.get();auto*i=v8::Isolate::New(params);{v8::Isolate::Scope enter(i);v8::HandleScope hs(i);auto c=v8::Context::New(i);v8::Context::Scope cs(c);for(int n=0;n<19;n++){auto old=old_flow::Exercise(i,c,n),now=new_flow::Exercise(i,c,n);check(old==now);if(n==0||n==11||n==16)check(now.front()=="42");else check(now.front().find("JSB_")!=std::string::npos);if(n==15)check(now.at(1)=="43");if(n==18)check(now.at(1)=="42");}check(old_flow::Boundary(i,c)==1&&new_flow::Boundary(i,c)==1);for(int n=0;n<7;n++)check(old_flow::Registration(i,c,n)==1&&new_flow::Registration(i,c,n)==1);check(old_flow::Duplicate(i,c)==1&&new_flow::Duplicate(i,c)==1);std::printf("{\"v8\":\"%s\",\"jitless\":%s,\"checks\":%llu,\"scenarios\":19,\"registrationModes\":7,\"timingCollected\":false,\"failures\":0}\n",v8::V8::GetVersion(),jitless?"true":"false",(unsigned long long)checks);}i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();return 0;}`;
const program=(common+world("old_flow",before,false)+world("new_flow",after,true)+main).replaceAll("uint32_t*=nullptr","uint32_t* = nullptr");
write("contract.cpp",program);write("provenance.json",provenance);
const settings=JSON.parse(fs.readFileSync(path.join(root,".generated-checks/godotjs-shared-v8-module/GodotJS/jsbradge-v8-build-settings.json"),"utf8").replace(/^\uFEFF/u,"")),sdk=path.join(root,".third_party_cache/puerts-backend-v8/v8_13.6.233.17"),lib=path.join(sdk,"Lib/Win64/wee8.lib");assert.equal(sha(fs.readFileSync(lib)),"6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea");
let install=path.dirname(settings.compilerExecutable);for(let n=0;n<7;n++)install=path.dirname(install);const setup=cp.spawnSync(process.env.ComSpec||"cmd.exe",["/d","/c",'call "'+path.join(install,"Common7/Tools/VsDevCmd.bat")+'" -no_logo -arch=x64 -host_arch=x64 >nul && set'],{windowsHide:true,windowsVerbatimArguments:true,encoding:"utf8",timeout:60000,maxBuffer:4*1048576});write("environment.json",{status:setup.status,error:setup.error?.message||null,stderr:setup.stderr});assert.equal(setup.status,0);const env={...process.env,VSLANG:"1033"};for(const l of setup.stdout.split(/\r?\n/u)){const at=l.indexOf("=");if(at>0)env[l.slice(0,at)]=l.slice(at+1);}
function compile(label,source){const cpp=path.join(work,label+".cpp"),exe=path.join(work,label+".exe");if(label!=="contract")write(label+".cpp",source);const args=["/nologo","/MT","/EHsc","/O2","/std:c++20","/utf-8","/Zc:__cplusplus","/DBUILDING_V8_SHARED","/DPLATFORM_WINDOWS","/DNOMINMAX","/D_ITERATOR_DEBUG_LEVEL=0","/I"+path.join(sdk,"Inc"),cpp,"/Fo:"+path.join(work,label+".obj"),"/Fe:"+exe,"/link","/INCREMENTAL:NO",lib,"winmm.lib","dbghelp.lib","shlwapi.lib"];const r=cp.spawnSync(settings.compilerExecutable,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:90000,maxBuffer:4*1048576});write("compile-"+label+".json",{args,status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});assert.equal(r.status,0,r.stdout+r.stderr);return exe;}
function run(label,exe,args=[]){const r=cp.spawnSync(exe,args,{cwd:work,env,windowsHide:true,encoding:"utf8",timeout:30000,maxBuffer:2*1048576});write("run-"+label+".json",{status:r.status,error:r.error?.message||null,stdout:r.stdout,stderr:r.stderr});return r;}
const exe=compile("contract",program),rows=[];for(const mode of["default","jitless"]){const r=run(mode,exe,mode==="jitless"?["--jitless"]:[]);assert.equal(r.error,undefined);assert.equal(r.status,0,r.stdout+r.stderr);const row=JSON.parse(r.stdout.trim());assert.ok(row.v8.startsWith("13.6.233.17"));assert.equal(row.failures,0);rows.push(row);console.log(JSON.stringify({mode,...row}));}
const mutants=[];for(const [label,marker,from,to]of[
 ["epoch","bool registered_method_callback_epoch_valid(","captured_epoch == arena_runtime_id","true"],
 ["owner","bool registered_method_callback_epoch_valid(","return callback_context_valid(captured_epoch) &&","return true &&"],
 ["early-pointer","V8TypedConstructorData *decode_v8_generated_constructor_callback_data(","  uint32_t captured_epoch = 0;","  volatile uint32_t early_class = static_cast<V8TypedConstructorData *>(data->GetAlignedPointerFromInternalField(0))->class_id;\n  (void)early_class;\n  uint32_t captured_epoch = 0;"],
 ["duplicate-guard","void register_v8_generated_class_constructor(","std::find(published.begin(), published.end(), info.class_id) != published.end()","false"],
]){const at=program.indexOf("namespace new_flow {"),prefix=program.slice(0,at),tail=program.slice(at),body=take(tail,marker);assert.equal(body.split(from).length,2,label);const variant=prefix+tail.replace(body,body.replace(from,to)),me=compile("mutant-"+label,variant),r=run("mutant-"+label,me);assert.equal(r.error,undefined);assert.notEqual(r.status,0,label);if(label!=="early-pointer")assert.equal(r.status,41,r.stderr);mutants.push({label,status:r.status,rejected:true});console.log(JSON.stringify(mutants.at(-1)));}
const report={passed:true,work:path.relative(root,work).replaceAll("\\","/"),rows,mutants,provenance,programSha256:sha(program),productSourcesWritten:false,runtimeLaunched:false,newCaptures:0,formalBenchmark:false,timingCollected:false,performanceBenefitProved:false,limits:["完整旧/新生产factory、indexed/registered decoder、原构造callback、原ensure-prototype与for-class控制流、原registration context/register函数均编译；原始源码SHA及两处V8失败边界适配逐项封存。","受控Arena仅metadata/slot生命周期；registry、Host构造与wrapper写入、prototype实际API装配、全局epoch分配器由替身提供，不是Godot/Runtime/GC并发或完整失败teardown实现证明。","真实V8 Function Data保活/default+jitless/GC/namespace setter重入与异常被执行；GetFunction空返回、prototype非Object仅由精确V8边界fault注入，不伪称自然V8分配失败。","旧metadata销毁后真实PAGE_NOACCESS，受控teardown严格先disposed再释放；真实Runtime的该顺序仍须原正确性/完整非计时门独立验证。","生成重复class仅要求新单publisher guard拒绝且不新增metadata，不将旧生成器未承诺的重复注册输出当兼容合同。"]};write("report.json",report);console.log(JSON.stringify({passed:true,work:report.work,checks:rows.map(r=>r.checks),mutants:mutants.length}));
return report;
};
if(require.main===module)module.exports();

