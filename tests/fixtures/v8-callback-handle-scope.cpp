#include <v8.h>
#include <libplatform/libplatform.h>
#include <algorithm>
#include <climits>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <optional>
#include <cstring>
#include <type_traits>

// V8_SCOPE_PRODUCTION_ADAPTER

// 只验证真实SDK的作用域/GC/重入语义，不计时，不包含Godot或Runtime。
int checks=0,failures=0;
void Check(bool ok,const char* label){++checks;if(!ok)++failures;std::printf("{\"ok\":%s,\"label\":\"%s\"}\n",ok?"true":"false",label);}
v8::Local<v8::String> S(v8::Isolate* i,const char* text){return v8::String::NewFromUtf8(i,text).ToLocalChecked();}
struct Config{bool explicit_scope;int calls=0,minimum=INT_MAX,maximum=0;};
Config configs[2]={{true},{false}};
void Body(const v8::FunctionCallbackInfo<v8::Value>& args,Config& config){
  auto* i=args.GetIsolate();auto c=i->GetCurrentContext();
  const int count=v8::HandleScope::NumberOfHandles(i);
  ++config.calls;config.minimum=std::min(config.minimum,count);config.maximum=std::max(config.maximum,count);
  const int mode=args.Length()>0?args[0]->Int32Value(c).FromMaybe(0):0;
  auto anchor=v8::Object::New(i);auto key=S(i,"token");
  if(!anchor->Set(c,key,v8::Int32::New(i,42)).FromMaybe(false))std::abort();
  const int allocation_count=mode==5?8192:8;
  for(int n=0;n<allocation_count;++n){auto value=v8::Object::New(i);if(value.IsEmpty())std::abort();}
  if(mode==1||mode==6)i->RequestGarbageCollectionForTesting(v8::Isolate::kFullGarbageCollection);
  if(mode==3||mode==4){
    v8::TryCatch catcher(i);v8::Local<v8::Value> result;
    if(!args[1].As<v8::Function>()->Call(c,args.This(),0,nullptr).ToLocal(&result)){
      if(!catcher.HasCaught())std::abort();catcher.ReThrow();return;
    }
    if(result->Int32Value(c).FromMaybe(-1)!=7)std::abort();
  }
  auto value=anchor->Get(c,key).ToLocalChecked();
  if(!value->IsInt32()||value.As<v8::Int32>()->Value()!=42)std::abort();
  if(mode==2){i->ThrowException(args[2]);return;}
  if(args.IsConstructCall()){
    args.This()->SetInternalField(0,anchor);
    if(!args.This()->Set(c,key,value).FromMaybe(false))std::abort();
    args.GetReturnValue().Set(args.This());
  }else args.GetReturnValue().Set(anchor);
}
void Probe(const v8::FunctionCallbackInfo<v8::Value>& args){
  auto* config=static_cast<Config*>(args.Data().As<v8::External>()->Value());
  std::optional<v8::HandleScope> scope;
  std::optional<V8FunctionCallbackHandleScope> callback_scope;
  if(config->explicit_scope)scope.emplace(args.GetIsolate());else callback_scope.emplace(args);
  Body(args,*config);
}
bool Run(v8::Isolate* i,v8::Local<v8::Context> c,const char* source){
  v8::HandleScope scope(i);v8::TryCatch catcher(i);
  v8::Local<v8::Script> script;v8::Local<v8::Value> result;
  if(!v8::Script::Compile(c,S(i,source)).ToLocal(&script)||!script->Run(c).ToLocal(&result)){
    if(catcher.HasCaught()){v8::String::Utf8Value message(i,catcher.Exception());std::fprintf(stderr,"script:%s\n",*message?*message:"empty");}return false;
  }
  return result->IsTrue();
}
void AllocateDirectly(v8::Isolate* i){for(int n=0;n<1024;++n){auto value=v8::Object::New(i);if(value.IsEmpty())std::abort();}}
int main(int argc,char** argv){
  const bool jitless=argc==2&&std::strcmp(argv[1],"--jitless")==0;
  const char* flags=jitless?"--expose-gc --jitless":"--expose-gc";
  v8::V8::SetFlagsFromString(flags);v8::V8::InitializeICUDefaultLocation(argv[0]);
  auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();
  std::unique_ptr<v8::ArrayBuffer::Allocator> allocator(v8::ArrayBuffer::Allocator::NewDefaultAllocator());
  v8::Isolate::CreateParams params;params.array_buffer_allocator=allocator.get();auto* i=v8::Isolate::New(params);
  std::printf("{\"v8\":\"%s\",\"jitless\":%s,\"timingCollected\":false}\n",v8::V8::GetVersion(),jitless?"true":"false");
  {
    v8::Isolate::Scope entered(i);v8::HandleScope root(i);auto c=v8::Context::New(i);v8::Context::Scope context(c);
    for(int index=0;index<2;++index){
      auto t=v8::FunctionTemplate::New(i,Probe,v8::External::New(i,&configs[index]));
      t->InstanceTemplate()->SetInternalFieldCount(1);auto f=t->GetFunction(c).ToLocalChecked();
      if(!c->Global()->Set(c,S(i,index==0?"explicitProbe":"implicitProbe"),f).FromMaybe(false))std::abort();
    }
    Check(Run(i,c,"explicitProbe(0).token===42 && implicitProbe(0).token===42"),"ordinary-return-survives-callback");
    Check(Run(i,c,"new explicitProbe(0).token===42 && new implicitProbe(0).token===42"),"constructor-return-survives-callback");
    for(int index=0;index<2;++index){
      const char* name=index==0?"explicitProbe":"implicitProbe";char source[3072];
      std::snprintf(source,sizeof(source),"(()=>{const p=%s;for(let n=0;n<4096;++n)if(p(0).token!==42)return false;return true})()",name);
      configs[index].calls=0;configs[index].minimum=INT_MAX;configs[index].maximum=0;
      Check(Run(i,c,source),index==0?"explicit-repeated-call-results":"implicit-repeated-call-results");
      Check(configs[index].calls==4096,index==0?"explicit-all-callbacks-executed":"implicit-all-callbacks-executed");
      Check(configs[index].maximum-configs[index].minimum<=16,index==0?"explicit-no-per-call-handle-accumulation":"implicit-no-per-call-handle-accumulation");
      std::printf("{\"scope\":\"%s\",\"calls\":%d,\"entryHandlesMin\":%d,\"entryHandlesMax\":%d}\n",name,configs[index].calls,configs[index].minimum,configs[index].maximum);
      std::snprintf(source,sizeof(source),"(()=>{const p=%s;for(let n=0;n<8;++n)if(p(5).token!==42)return false;return p(0).token===42})()",name);
      Check(Run(i,c,source),index==0?"explicit-handle-block-extension-and-return":"implicit-handle-block-extension-and-return");
      std::snprintf(source,sizeof(source),"(()=>{const p=%s;for(let n=0;n<4;++n)if(p(1).token!==42)return false;return true})()",name);
      Check(Run(i,c,source),index==0?"explicit-local-retained-during-gc":"implicit-local-retained-during-gc");
      std::snprintf(source,sizeof(source),"(()=>{const p=%s,sentinel={identity:37};for(let n=0;n<32;++n){try{p(2,null,sentinel);return false}catch(e){if(e!==sentinel)return false}}return p(0).token===42})()",name);
      Check(Run(i,c,source),index==0?"explicit-exception-identity-and-recovery":"implicit-exception-identity-and-recovery");
      std::snprintf(source,sizeof(source),"(()=>{const p=%s;return p(3,()=>{if(implicitProbe(1).token!==42)throw 9;return 7}).token===42})()",name);
      Check(Run(i,c,source),index==0?"explicit-native-js-native-gc-reentry":"implicit-native-js-native-gc-reentry");
      std::snprintf(source,sizeof(source),"(()=>{const p=%s,sentinel={};try{p(4,()=>{implicitProbe(1);throw sentinel});return false}catch(e){return e===sentinel&&p(0).token===42}})()",name);
      Check(Run(i,c,source),index==0?"explicit-nested-exception-identity":"implicit-nested-exception-identity");
      std::snprintf(source,sizeof(source),"(()=>{const p=%s;let a=p(6);gc();return a.token===42&&(new p(1)).token===42})()",name);
      Check(Run(i,c,source),index==0?"explicit-result-root-after-return-and-gc":"implicit-result-root-after-return-and-gc");
      std::snprintf(source,sizeof(source),"(()=>{const p=%s;return Reflect.apply(p,null,[0]).token===42&&Reflect.construct(p,[1],class Derived{}).token===42})()",name);
      Check(Run(i,c,source),index==0?"explicit-reflect-call-and-derived-newtarget":"implicit-reflect-call-and-derived-newtarget");
    }
    // C++普通helper不是V8 callback；有无显式作用域是可见的负控制。
    const int before=v8::HandleScope::NumberOfHandles(i);
    {
      v8::HandleScope bounded(i);const int start=v8::HandleScope::NumberOfHandles(i);
      AllocateDirectly(i);const int one=v8::HandleScope::NumberOfHandles(i);AllocateDirectly(i);
      const int two=v8::HandleScope::NumberOfHandles(i);
      Check(one>=start+1024&&two>=one+1024,"negative-direct-cpp-helper-has-no-per-call-scope");
    }
    Check(v8::HandleScope::NumberOfHandles(i)==before,"negative-control-outer-scope-releases-handles");
    for(int n=0;n<8;++n){v8::HandleScope bounded(i);AllocateDirectly(i);}
    Check(v8::HandleScope::NumberOfHandles(i)==before,"cold-cpp-explicit-scopes-remain-necessary-and-bounded");
  }
  i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();
  std::printf("{\"summary\":true,\"checks\":%d,\"failures\":%d,\"timingCollected\":false}\n",checks,failures);return failures?1:0;
}
