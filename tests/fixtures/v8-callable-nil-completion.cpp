#include <v8.h>
#include <libplatform/libplatform.h>
#include <array>
#include <atomic>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <utility>
#include <vector>

// 完整生产call/invoke使用真实V8。Variant、转换与Host世界为受控替身。
#ifndef _FORCE_INLINE_
#define _FORCE_INLINE_ inline
#endif
#ifndef _NO_INLINE_
#define _NO_INLINE_
#endif
struct Counts { int nil=0,copy=0,move=0,destroy=0,type=0,convert=0; bool operator==(const Counts&) const = default; };
Counts counts;
std::vector<std::string> events;
int resource_refs[16]{};
struct Variant {
  enum Type { NIL, BOOL, INT, FLOAT, RESOURCE } kind=NIL;
  int value=0;
  Variant(){++counts.nil;}
  explicit Variant(int n):kind(INT),value(n){}
  Variant(const Variant& o):kind(o.kind),value(o.value){++counts.copy;retain();}
  Variant(Variant&& o){std::swap(kind,o.kind);std::swap(value,o.value);++counts.move;}
  ~Variant(){++counts.destroy;release();}
  void retain(){if(kind==RESOURCE){++resource_refs[value];events.push_back("retain:"+std::to_string(value));}}
  void release(){if(kind==RESOURCE){events.push_back("release:"+std::to_string(value));if(--resource_refs[value]==0)events.push_back("final:"+std::to_string(value));}}
  Type get_type()const{++counts.type;return kind;}
  void clear(){if(get_type()==RESOURCE)release();kind=NIL;value=0;++counts.nil;}
  Variant& operator=(const Variant& o){if(this!=&o){clear();kind=o.kind;value=o.value;++counts.copy;retain();}return *this;}
  Variant& operator=(Variant&& o){std::swap(kind,o.kind);std::swap(value,o.value);++counts.move;return *this;}
  static Variant resource(int id){Variant v;v.kind=RESOURCE;v.value=id;v.retain();return v;}
};
struct GDExtensionCallError { int error=0,argument=0,expected=0; };
constexpr int GDEXTENSION_CALL_OK=0,GDEXTENSION_CALL_ERROR_INVALID_METHOD=1,GODOTTSX_TYPED_MAX_ARGS=16;
struct GodotTSXTypedBindingRegistry {} registry;
struct VariantInternal {
  static const bool *get_bool(const Variant *) { static const bool b = false; return &b; }
  static const int64_t *get_int(const Variant *v) { static thread_local int64_t n = 0; n = v->value; return &n; }
  static const double *get_float(const Variant *) { static const double d = 0.0; return &d; }
};
inline v8::Local<v8::Value> make_v8_int64_value(v8::Isolate *i, int64_t v) { return v8::Integer::New(i, int32_t(v)); }
struct V8TypedObjectArena {
  bool js_turn_journal_active() const {return false;}
  void begin_external_v8_entry_fast() {}
  void end_external_v8_entry_fast() {}
  static V8TypedObjectArena *from_isolate(v8::Isolate *) {return nullptr;}
};
struct V8FunctionCallableState {
  V8TypedObjectArena *arena = nullptr;
  v8::Global<v8::Value> global_receiver;
  std::thread::id owner_thread=std::this_thread::get_id();
  std::atomic<bool> callable_valid{true};
  v8::Isolate* isolate=nullptr;
  GodotTSXTypedBindingRegistry* registry=nullptr;
  v8::Global<v8::Context> context;
  v8::Global<v8::Function> function;
  std::mutex mutex;
};
Variant* output_alias=nullptr;
v8::Local<v8::String> S(v8::Isolate* i,const char* s){return v8::String::NewFromUtf8(i,s).ToLocalChecked();}
void Mutate(const v8::FunctionCallbackInfo<v8::Value>&){*output_alias=Variant::resource(3);}
v8::Local<v8::Value> variant_to_v8_value(v8::Isolate* i,v8::Local<v8::Context>,GodotTSXTypedBindingRegistry*,const Variant& v){return v.kind==Variant::INT?v8::Local<v8::Value>(v8::Integer::New(i,v.value)):v8::Local<v8::Value>(v8::Null(i));}
bool v8_value_to_variant_slow_path(v8::Isolate* i,v8::Local<v8::Context> c,GodotTSXTypedBindingRegistry*,v8::Local<v8::Value> v,Variant& out){
  ++counts.convert;
  if(v->IsNullOrUndefined()){out=Variant();return true;}
  if(v->IsInt32()){out=Variant(v.As<v8::Int32>()->Value());return true;}
  if(v->IsString()){out=Variant::resource(4);return true;}
  if(v->IsObject()){out=Variant::resource(5);return !v.As<v8::Object>()->HasOwnProperty(c,S(i,"fail")).FromMaybe(false);}
  return false;
}
static inline bool v8_microtask_queue_has_pending_fast(v8::MicrotaskQueue *) noexcept {
  return true;
}
struct Base { virtual ~Base()=default; virtual void call(const Variant**,int,Variant&,GDExtensionCallError&)const=0; };
// COMPLETE_PRODUCTION_CLASSES

struct Case {int result,context,initial,alias,argc,discard,state;};
struct Outcome {int kind,value,error;bool restored_context;Counts count;std::vector<std::string> resources;};
template<class H> Outcome Run(v8::Isolate* i,v8::Local<v8::Context> a,v8::Local<v8::Context> b,const Case& x){
  const char* expressions[]={"undefined","null","42","'value'","({value:7})","Symbol('unsupported')","({fail:true})","throw"};
  Outcome o;events.clear();counts={};for(int n:resource_refs)if(n)std::abort();
  {
    v8::Context::Scope enter(a);
    std::string body="(function(a,b){ ";if(x.alias)body+="mutate(); ";
    body+=x.result==7?"throw new Error('fixture'); })":"return "+std::string(expressions[x.result])+"; })";
    auto f=v8::Script::Compile(a,S(i,body.c_str())).ToLocalChecked()->Run(a).ToLocalChecked().As<v8::Function>();
    auto state=std::make_shared<V8FunctionCallableState>();state->isolate=x.state==3?nullptr:i;state->registry=&registry;
    state->context.Reset(i,a);state->function.Reset(i,f);if(x.state==1)state->callable_valid=false;
    H h;h.state=x.state==2?nullptr:state;if(x.discard)h.signal_owner=std::make_shared<int>(1);
    Variant out;if(x.initial)out=Variant::resource(2);
    Variant v1(1),v2(2);const Variant* argv[]={&v1,&v2};output_alias=&out;
    events.clear();counts={};GDExtensionCallError error;
    {
      v8::Context::Scope selected(x.context?b:a);
      if(x.state==4){std::thread worker([&]{h.call(argv,x.argc,out,error);});worker.join();}else h.call(argv,x.argc,out,error);
      o.restored_context=i->GetCurrentContext()==(x.context?b:a);
    }
    o.kind=out.kind;o.value=out.value;o.error=error.error;output_alias=nullptr;
  }
  o.count=counts;o.resources=events;for(int n:resource_refs)if(n)std::abort();return o;
}
bool Equal(const Outcome&a,const Outcome&b){return a.kind==b.kind&&a.value==b.value&&a.error==b.error&&a.restored_context==b.restored_context&&a.resources==b.resources;}
int main(int argc,char** argv){
  const bool jitless=argc>1&&std::strcmp(argv[1],"--jitless")==0;
  v8::V8::SetFlagsFromString(jitless?"--expose-gc --jitless":"--expose-gc");v8::V8::InitializeICUDefaultLocation(argv[0]);
  auto platform=v8::platform::NewDefaultPlatform();v8::V8::InitializePlatform(platform.get());v8::V8::Initialize();
  auto allocator=std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());v8::Isolate::CreateParams params;params.array_buffer_allocator=allocator.get();auto* i=v8::Isolate::New(params);
  int cases=0,failures=0,nil_deleted=0,entry_deleted=0,bad_initial=0,bad_commit=0,bad_direct=0;
  {
    v8::Isolate::Scope isolate_scope(i);v8::HandleScope root(i);auto a=v8::Context::New(i),b=v8::Context::New(i);v8::Context::Scope entered(a);
    a->Global()->Set(a,S(i,"mutate"),v8::Function::New(a,Mutate).ToLocalChecked()).Check();
    for(int result=0;result<8;result++)for(int context=0;context<2;context++)for(int initial=0;initial<2;initial++)for(int alias=0;alias<2;alias++)for(int args=0;args<2;args++)for(int discard=0;discard<2;discard++)for(int state=0;state<5;state++){
      v8::HandleScope case_scope(i);Case x{result,context,initial,alias,args?2:0,discard,state};
      const auto compact=Run<CompactHarness>(i,a,b,x),speed=Run<SpeedHarness>(i,a,b,x);
      ++cases;if(!Equal(compact,speed)||!speed.restored_context){++failures;if(failures<4)std::printf("{\"mismatch\":%d,\"result\":%d,\"state\":%d,\"alias\":%d}\n",cases,result,state,alias);}
      if(state==0&&!discard&&result<2){++nil_deleted;if(compact.count.convert!=1||speed.count.convert!=0||!(speed.count.nil<compact.count.nil))++failures;}
      if(!initial){++entry_deleted;if(!(speed.count.nil<compact.count.nil))++failures;}
      bad_initial+=!Equal(compact,Run<BadInitialHarness>(i,a,b,x));bad_commit+=!Equal(compact,Run<BadCommitHarness>(i,a,b,x));bad_direct+=!Equal(compact,Run<BadDirectHarness>(i,a,b,x));
    }
  }
  i->Dispose();v8::V8::Dispose();v8::V8::DisposePlatform();
  std::printf("{\"summary\":true,\"v8\":\"%s\",\"jitless\":%s,\"cases\":%d,\"failures\":%d,\"nilTransactionsDeleted\":%d,\"entryLifetimesDeleted\":%d,\"badInitialRejected\":%d,\"badCommitRejected\":%d,\"badDirectRejected\":%d,\"timingCollected\":false}\n",v8::V8::GetVersion(),jitless?"true":"false",cases,failures,nil_deleted,entry_deleted,bad_initial,bad_commit,bad_direct);
  return failures||!bad_initial||!bad_commit||!bad_direct?1:0;
}
