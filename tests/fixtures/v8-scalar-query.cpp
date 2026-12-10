#include <v8.h>
#include <v8-fast-api-calls.h>
#include <libplatform/libplatform.h>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <fstream>
#include <iostream>
#include <iterator>
#include <memory>
#include <optional>
#include <string>
#include <type_traits>
#include "v8_scalar_query.h"

using godot::V8ScalarQuery;
using godot::V8ScalarQueryKind;
constexpr int GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT = 2;
constexpr int GODOTTSX_ENGINE_TYPED_VALUE_BOOL = 1, GODOTTSX_ENGINE_TYPED_VALUE_INT = 2;
enum class V8CallbackTokenKind { DIRECT_METHOD_DISPATCH };
enum class V8CallbackSlotRole { METHOD };
struct V8TypedObjectArena;
struct Record {
  v8::Global<v8::Object> js_object;
  bool finalization_complete = false;
  std::atomic<uint32_t> host_binding_runtime_id{1}, host_binding_generation{1};
  std::atomic<bool> engine_object_host_binding_active{true};
  uintptr_t host_object_key = 0;
};
struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectArena *arena{};
  Record *candidate{};
  uint32_t runtime_epoch = 1, generation = 1;
};
struct Registry {
  void note_generated_method_dispatch() {}
  void note_v8_method_plan_dispatch() {}
};
struct ValidatedV8TypedReceiver {
  Record *record{};
  uint32_t class_id{};
  void *engine_object_ptr{};
  Registry *registry{};
};
struct Signature { size_t argument_count{}; struct { int kind = GODOTTSX_ENGINE_TYPED_VALUE_INT; } return_type; };
struct Spec { bool is_const = true; uint32_t method_hash = 42; Signature *signature; };
struct Plan { Spec *spec; void *engine_method; };
struct Method { uint32_t declaring_class_id = 2, method_id = 3; Plan *native_plan; };
struct V8BoundScalarQuery {
  const V8ScalarQuery *definition{};
  void *method{};
  V8TypedReceiverTokenSnapshot receiver;
  void *wrapper_locator{};
};
struct V8DirectTypedMethodDispatchData {
  uint32_t class_id = 2;
  Method *method{};
  std::unique_ptr<V8BoundScalarQuery> scalar_query;
};
static size_t engines, cold, fast_hits, leases;
static bool jitless;
static Registry registry;
static Record record;
static V8DirectTypedMethodDispatchData dispatch;
static bool enabled = true, disposed, active = true;
static V8ScalarQuery metadata{(2ull << 32) | 3, 42, 0, V8ScalarQueryKind::INT32};
struct V8TypedObjectArena {
  static V8TypedObjectArena *from_isolate(v8::Isolate *i) {
    return static_cast<V8TypedObjectArena *>(i->GetData(0));
  }
  Registry *binding_registry() { return &registry; }
  bool is_owner_thread() { return true; }
  bool is_generation_exhausted() { return false; }
  bool receiver_turn_pin_valid(const V8TypedReceiverTokenSnapshot &, Record *) const { return false; }
  bool receiver_turn_record_seen_before(Record *) const { return false; }
  bool pin_receiver_for_js_turn(const V8TypedReceiverTokenSnapshot &, Record *) { return false; }
  enum class QueryRoute { ORDINARY, FAST };
  void note_scalar_query(const V8ScalarQuery *, QueryRoute route) {
    if (route == QueryRoute::FAST) ++fast_hits; else ++cold;
  }
  void note_fast_api_method_result(bool) {}
};
struct V8InvocationLease {
  V8InvocationLease(V8TypedObjectArena *, Record *, uint32_t, uint32_t, bool) { ++leases; }
  ~V8InvocationLease() { --leases; }
  bool held() const { return true; }
};
static bool snapshot_v8_typed_object_receiver(V8TypedObjectArena *arena, v8::Local<v8::Object> obj,
                                               V8TypedReceiverTokenSnapshot &token) {
  if (obj->InternalFieldCount() != 2 || obj->GetAlignedPointerFromInternalField(0) != &record) return false;
  token = {arena, &record, 1, 1};
  return true;
}
static bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot &token, ValidatedV8TypedReceiver &live) {
  if (disposed || !token.arena || token.candidate != &record) return false;
  live = {&record, 2, &record, &registry};
  return true;
}
static V8DirectTypedMethodDispatchData *decode_v8_registered_direct_method_data(
    V8TypedObjectArena *, v8::Local<v8::Value>) { return active ? &dispatch : nullptr; }
static void *decode_v8_callback_data(v8::Isolate *, v8::Local<v8::Value>, V8CallbackTokenKind, V8CallbackSlotRole) {
  return active ? &dispatch : nullptr;
}
static bool godottsx_call_engine_typed_raw_ptrcall_unfused(void *, void *obj, const void **, void *out) {
  assert(obj == &record && !disposed);
  ++engines;
  *static_cast<int64_t *>(out) = -7;
  return true;
}
static void throw_typed_error(v8::Isolate *i, const char *code, const char *) {
  i->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8(i, code).ToLocalChecked()));
}
static bool v8_fast_api_enabled() { return enabled; }
#include "query-functions.inc"

static void ordinary(const v8::FunctionCallbackInfo<v8::Value> &args) {
  if (args.Length() || !active) { throw_typed_error(args.GetIsolate(), "JSB_METHOD_NOT_BOUND", ""); return; }
  if (disposed || record.js_object != args.This()) { throw_typed_error(args.GetIsolate(), "JSB_OBJECT_DISPOSED", ""); return; }
  ++engines;
  args.GetReturnValue().Set(-7);
}
static void change(const v8::FunctionCallbackInfo<v8::Value> &a) { disposed = a[0]->IsTrue(); }
static void jitted_hits(const v8::FunctionCallbackInfo<v8::Value> &a) { a.GetReturnValue().Set(double(fast_hits)); }
static bool exercise(v8::Isolate *i, const char *script) {
  v8::HandleScope scope(i);
  const auto c = v8::Context::New(i);
  v8::Context::Scope entered(c);
  V8TypedObjectArena arena;
  i->SetData(0, &arena);
  Signature sig;
  Spec spec{true, 42, &sig};
  Plan plan{&spec, &record};
  Method method{2, 3, &plan};
  dispatch.method = &method;
  auto data = v8::Object::New(i);
  v8::FunctionCallback callback = ordinary;
  const v8::CFunction *target = nullptr;
  assert(configure_v8_scalar_query(i, data, &metadata, &dispatch, true, callback, target) && target);
  const auto type = v8::FunctionTemplate::New(i);
  type->InstanceTemplate()->SetInternalFieldCount(2);
  auto read = v8::String::NewFromUtf8Literal(i, "read");
  type->PrototypeTemplate()->Set(read, v8::FunctionTemplate::New(i, callback, data, {}, 0,
      v8::ConstructorBehavior::kThrow, v8::SideEffectType::kHasSideEffect, target));
  auto object = type->GetFunction(c).ToLocalChecked()->NewInstance(c).ToLocalChecked();
  c->Global()->Set(c, v8::String::NewFromUtf8Literal(i, "jitless"), v8::Boolean::New(i, jitless)).Check();
  object->SetAlignedPointerInInternalField(0, &record);
  record.js_object.Reset(i, object);
  record.host_object_key = reinterpret_cast<uintptr_t>(&record);
  auto options = v8::FastApiCallbackOptions::CreateForTesting(i);
  options.isolate = i;
  options.data = data;
  assert(v8_fast_scalar_query<int32_t>(object, options) == -7 && engines == 1 && cold == 1 && fast_hits == 0);
  const int hot_handles = v8::HandleScope::NumberOfHandles(i);
  assert(v8_fast_scalar_query<int32_t>(object, options) == -7 && engines == 2 && cold == 1 && fast_hits == 1);
  assert(v8::HandleScope::NumberOfHandles(i) == hot_handles && leases == 0);
  disposed = true;
  const int before = v8::HandleScope::NumberOfHandles(i);
  for (int n = 0; n < 16000; ++n) {
    v8::TryCatch caught(i);
    v8_fast_scalar_query<int32_t>(object, options);
    assert(caught.HasCaught() && engines == 2 && leases == 0);
  }
  const int after = v8::HandleScope::NumberOfHandles(i);
  assert(after == before && cold == 16001 && fast_hits == 1);
  std::cout << "cold error handles " << before << " -> " << after << ", native executions 1/1/0\n";
  disposed = false;
  for (const auto &[name, value] : {std::pair<const char *, v8::Local<v8::Value>>{"node", object},
        {"change", v8::Function::New(c, change).ToLocalChecked()}, {"jitHits", v8::Function::New(c, jitted_hits).ToLocalChecked()}}) {
    c->Global()->Set(c, v8::String::NewFromUtf8(i, name).ToLocalChecked(), value).Check();
  }
  std::ifstream file(script);
  std::string source{std::istreambuf_iterator<char>(file), std::istreambuf_iterator<char>()};
  v8::TryCatch caught(i);
  v8::Local<v8::Value> result;
  const bool ok = v8::Script::Compile(c, v8::String::NewFromUtf8(i, source.c_str()).ToLocalChecked())
      .ToLocalChecked()->Run(c).ToLocal(&result);
  if (!ok) std::cerr << *v8::String::Utf8Value(i, caught.Exception()) << "\n";
  record.js_object.Reset();
  return ok;
}
static bool bytecode_mode;
static bool is_v8_bytecode_startup_mode() { return bytecode_mode; }
static int default_v8_max_old_space_mb() { return 256; }
static int configured_v8_max_old_space_mb() { return 256; }
#include "query-flags.inc"
int main(int argc, char **argv) {
  if (argc != 3) return 2;
  bytecode_mode = std::string(argv[2]) == "shipping";
  jitless = std::string(argv[2]) == "jitless";
  v8::V8::SetFlagsFromString((make_v8_startup_flags() + (jitless ? " --jitless" : "")).c_str());
  v8::V8::InitializeICUDefaultLocation(argv[0]);
  auto platform = v8::platform::NewDefaultPlatform();
  v8::V8::InitializePlatform(platform.get());
  v8::V8::Initialize();
  auto allocator = std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());
  v8::Isolate::CreateParams p;
  p.array_buffer_allocator = allocator.get();
  auto *i = v8::Isolate::New(p);
  bool ok;
  { v8::Isolate::Scope isolate(i); ok = exercise(i, argv[1]); }
  i->Dispose();
  v8::V8::Dispose();
  v8::V8::DisposePlatform();
  return ok ? 0 : 1;
}
