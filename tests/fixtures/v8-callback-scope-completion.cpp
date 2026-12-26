#include <v8.h>
#include <libplatform/libplatform.h>
#include <optional>
#include <algorithm>
#include <climits>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <type_traits>

// SCOPE_ADAPTER

int checks=0,failures=0;
void Check(bool ok,const char* label){++checks;if(!ok)++failures;std::printf("{\"ok\":%s,\"label\":\"%s\"}\n",ok?"true":"false",label);}
v8::Local<v8::String> S(v8::Isolate* i,const char* s){return v8::String::NewFromUtf8(i,s).ToLocalChecked();}
struct Config{int calls=0,low=INT_MAX,high=0;};Config config;
void Observe(v8::Isolate* i){const int n=v8::HandleScope::NumberOfHandles(i);++config.calls;config.low=std::min(config.low,n);config.high=std::max(config.high,n);}
void v8_direct_typed_method_call(const v8::FunctionCallbackInfo<v8::Value>& a){a.GetReturnValue().Set(-1);}
using GodotTSXTypedDirectBoolScalarThunk=bool(*)();
using GodotTSXTypedDirectIntScalarThunk=int64_t(*)();
using GodotTSXTypedDirectFloatScalarThunk=double(*)();
bool B(){return true;}int64_t I(){return 77;}double F(){return 9.5;}
v8::Local<v8::Value> make_v8_int64_value(v8::Isolate* i,int64_t n){return v8::Number::New(i,double(n));}
template<class T,class Thunk>bool dispatch_v8_generated_zero_arg_scalar_callback_common(const v8::FunctionCallbackInfo<v8::Value>& a,uint32_t,uint32_t,Thunk thunk,T& out){
 auto* i=a.GetIsolate();auto c=i->GetCurrentContext();Observe(i);
 auto anchor=v8::Object::New(i);anchor->Set(c,S(i,"alive"),v8::Int32::New(i,37)).Check();
 for(int n=0;n<16;++n){auto p=v8::Object::New(i);if(p.IsEmpty())std::abort();}
 if(!c->Global()->Get(c,S(i,"fixtureMode")).ToLocalChecked()->IsUndefined()){
  int mode=c->Global()->Get(c,S(i,"fixtureMode")).ToLocalChecked()->Int32Value(c).FromMaybe(0);
  if(mode==1)i->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);
  if(mode==2){i->ThrowException(c->Global()->Get(c,S(i,"sentinel")).ToLocalChecked());return false;}
  if(mode==3){for(int n=0;n<8192;++n){auto p=v8::Object::New(i);if(p.IsEmpty())std::abort();}}
  if(mode==4){v8::TryCatch catcher(i);auto fn=c->Global()->Get(c,S(i,"nested")).ToLocalChecked().As<v8::Function>();v8::Local<v8::Value> result;
   if(!fn->Call(c,c->Global(),0,nullptr).ToLocal(&result)){catcher.ReThrow();return false;}if(!result->IsTrue())std::abort();}
 }
 if(anchor->Get(c,S(i,"alive")).ToLocalChecked()->Int32Value(c).FromMaybe(0)!=37)std::abort();out=thunk();return true;
}
// SCALAR_BEFORE
// SCALAR_AFTER

struct V8TypedObjectRecord{v8::Global<v8::Object> js_object;};
#ifndef V8_LIKELY
#define V8_LIKELY(x) (x)
#endif
static inline bool v8_try_clear_typed_object_slot0_fast(v8::Isolate *, v8::internal::Address) noexcept {
  return false;
}
constexpr int GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT=2;
namespace before{
class V8TypedObjectArena{public:v8::Isolate* isolate;uint64_t receiver_token_clear_count=0;void clear_published_receiver_token(V8TypedObjectRecord*);};
// CLEAR_BEFORE
}
namespace after{
class V8TypedObjectArena{public:v8::Isolate* isolate;uint64_t receiver_token_clear_count=0;void clear_published_receiver_token(V8TypedObjectRecord*,const v8::FunctionCallbackInfo<v8::Value>* =nullptr, bool = false, bool = false);};
// CLEAR_AFTER
}
before::V8TypedObjectArena old_arena;after::V8TypedObjectArena new_arena;
V8TypedObjectRecord record;
template<int N>void Scalar(const v8::FunctionCallbackInfo<v8::Value>& a){
 if constexpr(N==0)old_dispatch_v8_generated_zero_arg_bool_callback_impl(a,1,1,B);
 if constexpr(N==1)new_dispatch_v8_generated_zero_arg_bool_callback_impl(a,1,1,B);
 if constexpr(N==2)old_dispatch_v8_generated_zero_arg_int_callback_impl(a,1,1,I);
 if constexpr(N==3)new_dispatch_v8_generated_zero_arg_int_callback_impl(a,1,1,I);
 if constexpr(N==4)old_dispatch_v8_generated_zero_arg_float_callback_impl(a,1,1,F);
 if constexpr(N==5)new_dispatch_v8_generated_zero_arg_float_callback_impl(a,1,1,F);
}
template<int Mode>void Free(const v8::FunctionCallbackInfo<v8::Value>& a){
 auto* i=a.GetIsolate();auto c=i->GetCurrentContext();Observe(i);auto t=v8::ObjectTemplate::New(i);t->SetInternalFieldCount(2);auto o=t->NewInstance(c).ToLocalChecked();
 o->SetAlignedPointerInInternalField(0,reinterpret_cast<void*>(uintptr_t(8)));o->SetInternalField(1,v8::Uint32::New(i,37));record.js_object.Reset(i,o);
 if constexpr(Mode==0)old_arena.clear_published_receiver_token(&record);
 else new_arena.clear_published_receiver_token(&record,Mode==1?&a:nullptr);
 if(a.Length()>0)i->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);
 const bool ok=o->GetAlignedPointerFromInternalField(0)==nullptr&&o->GetInternalField(1).As<v8::Uint32>()->Value()==37;
 record.js_object.Reset();a.GetReturnValue().Set(ok);
}
bool Run(v8::Isolate* i,v8::Local<v8::Context> c,const char* src){v8::HandleScope h(i);v8::TryCatch catcher(i);v8::Local<v8::Value> out;
 if(!v8::Script::Compile(c,S(i,src)).ToLocalChecked()->Run(c).ToLocal(&out)){v8::String::Utf8Value m(i,catcher.Exception());std::fprintf(stderr,"%s\n",*m?*m:"exception");return false;}return out->IsTrue();}
int main(int argc,char**argv){bool jitless=argc==2&&std::strcmp(argv[1],"--jitless")==0;v8::V8::SetFlagsFromString(jitless?"--expose-gc --jitless":"--expose-gc");v8::V8::InitializeICUDefaultLocation(argv[0]);auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();std::unique_ptr<v8::ArrayBuffer::Allocator> alloc(v8::ArrayBuffer::Allocator::NewDefaultAllocator());v8::Isolate::CreateParams p;p.array_buffer_allocator=alloc.get();auto* i=v8::Isolate::New(p);
 std::printf("{\"v8\":\"%s\",\"jitless\":%s,\"timingCollected\":false}\n",v8::V8::GetVersion(),jitless?"true":"false");
 {v8::Isolate::Scope entered(i);v8::HandleScope root(i);auto c=v8::Context::New(i);v8::Context::Scope context(c);old_arena.isolate=i;new_arena.isolate=i;
  v8::FunctionCallback scalar[]={Scalar<0>,Scalar<1>,Scalar<2>,Scalar<3>,Scalar<4>,Scalar<5>};
  const char* scalar_names[]={"oldB","newB","oldI","newI","oldF","newF"};char src[2048];
  for(int n=0;n<6;++n){c->Global()->Set(c,S(i,scalar_names[n]),v8::Function::New(c,scalar[n]).ToLocalChecked()).Check();}
  Check(Run(i,c,"oldB()===newB()&&oldI()===newI()&&oldF()===newF()&&newI(1)===-1"),"scalar-result-and-original-supplied-fallback");
  for(const auto* name:scalar_names){config={};std::snprintf(src,sizeof(src),"(()=>{fixtureMode=0;const p=%s;for(let n=0;n<4096;++n)p();return true})()",name);Check(Run(i,c,src),"scalar-repeated-calls");Check(config.calls==4096&&config.high-config.low<=16,"scalar-callback-handles-bounded");
   std::snprintf(src,sizeof(src),"(()=>{const p=%s;fixtureMode=1;for(let n=0;n<4;++n)p();fixtureMode=3;p();fixtureMode=0;return true})()",name);Check(Run(i,c,src),"scalar-gc-and-extended-handle-block");
   std::snprintf(src,sizeof(src),"(()=>{const p=%s;sentinel={};fixtureMode=2;try{p();return false}catch(e){fixtureMode=0;return e===sentinel}})()",name);Check(Run(i,c,src),"scalar-exception-identity");
   std::snprintf(src,sizeof(src),"(()=>{const p=%s;fixtureMode=4;nested=()=>{fixtureMode=1;const r=newB();fixtureMode=4;return r};p();fixtureMode=0;return true})()",name);Check(Run(i,c,src),"scalar-forwarded-native-js-native-reentry");
  }
  v8::FunctionCallback frees[]={Free<0>,Free<1>,Free<2>};const char* free_names[]={"oldFree","newFree","coldFree"};
  for(int n=0;n<3;++n){c->Global()->Set(c,S(i,free_names[n]),v8::Function::New(c,frees[n]).ToLocalChecked()).Check();config={};std::snprintf(src,sizeof(src),"(()=>{for(let n=0;n<4096;++n)if(!%s())return false;return true})()",free_names[n]);Check(Run(i,c,src),"free-global-token-and-generation-preserved");Check(config.calls==4096&&config.high-config.low<=16,"free-callback-handles-bounded");std::snprintf(src,sizeof(src),"%s(1)&&%s(1)",free_names[n],free_names[n]);Check(Run(i,c,src),"free-root-survives-forced-gc");}
  auto t=v8::ObjectTemplate::New(i);t->SetInternalFieldCount(2);auto o=t->NewInstance(c).ToLocalChecked();o->SetInternalField(1,v8::Uint32::New(i,37));record.js_object.Reset(i,o);int count=v8::HandleScope::NumberOfHandles(i);for(int n=0;n<128;++n)new_arena.clear_published_receiver_token(&record);Check(v8::HandleScope::NumberOfHandles(i)==count,"cold-cpp-entry-retains-explicit-scope");
  new_arena.clear_published_receiver_token(nullptr);record.js_object.Reset();new_arena.clear_published_receiver_token(&record);Check(true,"null-and-empty-global-guards");
 }
 record.js_object.Reset();i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();std::printf("{\"summary\":true,\"checks\":%d,\"failures\":%d,\"timingCollected\":false}\n",checks,failures);return failures?1:0;
}
