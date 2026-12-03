#include <v8.h>
#include <libplatform/libplatform.h>
#include <memory>
#include <cstdio>

int main() {
  auto platform = v8::platform::NewDefaultPlatform();
  v8::V8::InitializePlatform(platform.get());
  v8::V8::Initialize();
  v8::Isolate::CreateParams params;
  params.array_buffer_allocator = v8::ArrayBuffer::Allocator::NewDefaultAllocator();
  auto* isolate = v8::Isolate::New(params);
  isolate->SetCaptureStackTraceForUncaughtExceptions(true, 16, v8::StackTrace::kDetailed);
  int failures = 0;
  {
    v8::Isolate::Scope entered(isolate);
    v8::HandleScope handles(isolate);
    auto context = v8::Context::New(isolate);
    v8::Context::Scope current(context);
    const char* cases[] = {
      "function first(){second()} function second(){throw new Error('ordinary')} first();",
      "globalThis.calls=0;var e=new Error('getter');Object.defineProperty(e,'stack',{get(){calls++;throw 1}});throw e;",
      "globalThis.calls=0;Error.prepareStackTrace=()=>{calls++;throw 1};throw new Error('prepare');",
      "throw 'primitive';"
    };
    std::printf("{\"version\":\"%s\"}\n",v8::V8::GetVersion());
    for(int n=0;n<4;++n) {
      {
        v8::TryCatch caught(isolate);
        auto source = v8::String::NewFromUtf8(isolate,cases[n]).ToLocalChecked();
        auto name = v8::String::NewFromUtf8Literal(isolate,"exception-probe.js");
        v8::ScriptOrigin origin(name);
        auto script = v8::Script::Compile(context,source,&origin).ToLocalChecked();
        v8::Local<v8::Value> ignored;
        bool ran = script->Run(context).ToLocal(&ignored);
        auto trace = v8::Exception::GetStackTrace(caught.Exception());
        int frames = trace.IsEmpty()?0:trace->GetFrameCount();
        bool ok = !ran && (n==3 ? frames==0 : frames>0);
        if(!ok) failures++;
        std::printf("{\"case\":%d,\"frames\":%d,\"passed\":%s}\n",n,frames,ok?"true":"false");
      }
      auto key = v8::String::NewFromUtf8Literal(isolate,"calls");
      auto count = context->Global()->Get(context,key).ToLocalChecked();
      if(n>0 && count->Int32Value(context).FromMaybe(-1)!=0) failures++;
    }
  }
  isolate->Dispose(); delete params.array_buffer_allocator;
  v8::V8::Dispose(); v8::V8::DisposePlatform();
  std::printf("{\"failures\":%d,\"timing\":false}\n",failures);
  return failures?1:0;
}
