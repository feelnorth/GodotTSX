#include <v8.h>
#include <libplatform/libplatform.h>
#include <algorithm>
#include <atomic>
#include <barrier>
#include <cassert>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <iterator>
#include <memory>
#include <string>
#include <thread>

#include "stage-types.inc"

struct V8TypedObjectArena {
  V8NativeValueReturnStage stage;
  static V8TypedObjectArena *from_isolate(v8::Isolate *isolate) {
    return static_cast<V8TypedObjectArena *>(isolate->GetData(0));
  }
  V8NativeValueReturnStage &native_value_return_stage() { return stage; }
};
static v8::Local<v8::String> native_value_registry_key(v8::Isolate *isolate) {
  return v8::String::NewFromUtf8Literal(isolate, "__godottsxNativeValuePrototypesV1");
}
static void throw_typed_error(v8::Isolate *isolate, const char *, const char *message) {
  isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8(isolate, message).ToLocalChecked()));
}
#include "stage-functions.inc"

static void read_value(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *isolate = args.GetIsolate();
  v8::HandleScope scope(isolate);
  double values[16];
  const double base = args[1].As<v8::Number>()->Value();
  for (int i = 0; i < 16; i++) values[i] = base + i;
  auto type = static_cast<V8NativeValuePrototype>(args[0].As<v8::Uint32>()->Value());
  v8::Local<v8::Object> object;
  assert(try_v8_staged_value(isolate, isolate->GetCurrentContext(), type, values).ToLocal(&object));
  args.GetReturnValue().Set(object);
}

static void evaluate(v8::Isolate *isolate, v8::Local<v8::Context> context, const std::string &source) {
  v8::TryCatch errors(isolate);
  auto text = v8::String::NewFromUtf8(isolate, source.c_str()).ToLocalChecked();
  v8::Local<v8::Script> script;
  v8::Local<v8::Value> result;
  if (!v8::Script::Compile(context, text).ToLocal(&script) || !script->Run(context).ToLocal(&result)) {
    v8::String::Utf8Value msg(isolate, errors.Exception());
    std::cerr << *msg << std::endl;
    std::abort();
  }
}

static void run(int id, const std::string &script, std::barrier<> &both, void **stores) {
  auto allocator = std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());
  v8::Isolate::CreateParams params;
  params.array_buffer_allocator = allocator.get();
  auto *isolate = v8::Isolate::New(params);
  {
    v8::Isolate::Scope entered(isolate);
    v8::HandleScope scope(isolate);
    V8TypedObjectArena arena;
    isolate->SetData(0, &arena);
    auto context = v8::Context::New(isolate);
    auto other = v8::Context::New(isolate);
    for (auto ctx : {context, other}) {
      v8::Context::Scope active(ctx);
      ctx->Global()->Set(ctx, v8::String::NewFromUtf8Literal(isolate, "nativeRead"),
          v8::Function::New(ctx, read_value).ToLocalChecked()).Check();
      evaluate(isolate, ctx, script);
    }
    for (auto ctx : {context, other, context}) {
      v8::Context::Scope active(ctx);
      evaluate(isolate, ctx, "check(" + std::to_string(1000 * (id + 1)) + ")");
      assert(arena.stage.context == ctx);
      stores[id] = arena.stage.backing->Data();
      both.arrive_and_wait();
      assert(stores[0] != stores[1]);
      both.arrive_and_wait();
    }
    arena.stage.reset();
    assert(!arena.stage.backing && arena.stage.materialize.IsEmpty() && arena.stage.context.IsEmpty());
    isolate->SetData(0, nullptr);
  }
  isolate->Dispose();
}

int main(int argc, char **argv) {
  assert(argc == 2);
  std::ifstream file(argv[1]);
  const std::string script{std::istreambuf_iterator<char>(file), {}};
  assert(!script.empty());
  v8::V8::InitializeICUDefaultLocation(argv[0]);
  auto platform = v8::platform::NewDefaultPlatform();
  v8::V8::InitializePlatform(platform.get());
  v8::V8::Initialize();
  std::barrier both(2);
  void *stores[2]{};
  std::thread worker([&]() { run(1, script, both, stores); });
  run(0, script, both, stores);
  worker.join();
  v8::V8::Dispose();
  v8::V8::DisposePlatform();
  std::cout << "16 types, nested returns, two V8 threads, context changes and teardown passed\n";
}
