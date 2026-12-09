#include <cstdint>
#include <cstdio>
#include <initializer_list>
#include <string>

using String = std::string;
namespace v8 {
struct Isolate {};
struct Context {};
struct Object {};
struct Value {};
template<class T> struct Local {};
template<class T> struct ReturnValue { void Set(Value) const {} };
}

enum class GodotTSXTypedError { OK, JSB_TYPE_MISMATCH, JSB_OBJECT_DISPOSED, JSB_METHOD_NOT_BOUND };
enum class GodotTSXTypedDisposalMode { DEFERRED_QUEUE_FREE };
enum class V8CallbackTokenKind { DIRECT_METHOD_DISPATCH };
enum class V8CallbackSlotRole { METHOD };
constexpr int GODOTTSX_TYPED_MAX_ARGS = 16;
struct GodotTSXTypedCallResult { GodotTSXTypedError error{}; String message; int value{}; };
struct GodotTSXTypedCallFrame {};
struct GodotTSXTypedBindingRegistry;
struct GodotTSXValidatedObjectCall {
  GodotTSXTypedBindingRegistry *registry{};
  struct { void *ptr; uint32_t id; bool valid; } receiver{};
};
using GodotTSXTypedDirectObjectMethodThunk = bool (*)(const GodotTSXValidatedObjectCall &);
struct GodotTSXTypedBindingRegistry {
  int destroy_calls = 0;
  void note_generated_method_dispatch() {}
  GodotTSXTypedCallResult call_typed_destructive_method_validated(uint32_t, uint32_t,
      GodotTSXTypedDisposalMode, const GodotTSXValidatedObjectCall &, GodotTSXTypedCallFrame &) {
    ++destroy_calls;
    return {};
  }
};
struct Record { struct { uint32_t class_id = 1; } opaque; };
struct V8ValidatedDisposalTicket { Record *record{}; void *object{}; GodotTSXTypedBindingRegistry *registry{}; };
struct V8TypedObjectArena {
  GodotTSXTypedBindingRegistry registry;
  bool generation_exhausted = false;
  int ticket_calls = 0;
  #include "generation-exhausted-under-test.inc"
  GodotTSXTypedBindingRegistry *binding_registry() { return &registry; }
  GodotTSXTypedError prepare_disposal_ticket(Record *record, GodotTSXTypedBindingRegistry *reg,
      uint32_t, uint32_t, V8ValidatedDisposalTicket &ticket) {
    ++ticket_calls;
    ticket = {record, record, reg};
    return GodotTSXTypedError::OK;
  }
  template<class Action> bool commit_validated_deferred_disposal(V8ValidatedDisposalTicket &, Action action) {
    return action().error == GodotTSXTypedError::OK;
  }
  GodotTSXTypedCallResult last_signal_lifecycle_failure() const { return {}; }
};
struct V8TypedReceiverTokenSnapshot { V8TypedObjectArena *arena; Record *candidate; uint32_t runtime_epoch, generation; };
struct V8DirectTypedMethodData {
  uint32_t method_id = 3005;
  GodotTSXTypedDisposalMode disposal_mode = GodotTSXTypedDisposalMode::DEFERRED_QUEUE_FREE;
  int required_argument_count = 0, argument_count = 0;
  bool is_vararg = false;
};
struct V8DirectTypedMethodDispatchData { V8DirectTypedMethodData *method; uint32_t class_id; };
void *decode_v8_callback_data(v8::Isolate *, v8::Local<v8::Value>, V8CallbackTokenKind, V8CallbackSlotRole) {
  static V8DirectTypedMethodData method;
  static V8DirectTypedMethodDispatchData dispatch{&method, 1};
  return &dispatch;
}
void clear_v8_typed_object_token(v8::Isolate *, v8::Local<v8::Object>) {}
v8::Value typed_return_to_v8_value(v8::Isolate *, v8::Local<v8::Context>, GodotTSXTypedBindingRegistry *, int, void *) { return {}; }

#include "queue-free-under-test.inc"

int main() {
  bool ok = true;
  for (bool exhausted : {false, true}) {
    for (bool stable_callback : {false, true}) {
      Record record;
      V8TypedObjectArena arena;
      arena.generation_exhausted = exhausted;
      V8TypedReceiverTokenSnapshot token{&arena, &record, 7, 11};
      GodotTSXTypedCallResult result;
      const bool accepted = dispatch_v8_generated_destructive_method(nullptr, {}, {}, token, 3005, nullptr,
          GodotTSXTypedDisposalMode::DEFERRED_QUEUE_FREE, 0, stable_callback, 1, {}, {}, result);
      const auto expected = exhausted ? GodotTSXTypedError::JSB_OBJECT_DISPOSED : GodotTSXTypedError::OK;
      const bool passed = accepted == !exhausted && result.error == expected &&
          arena.ticket_calls == int(!exhausted) && arena.registry.destroy_calls == int(!exhausted);
      std::printf("speed=%d exhausted=%d stable_callback=%d accepted=%d error=%s ticket_calls=%d destroy_calls=%d %s\n",
          GODOTTSX_NATIVE_CALL_SPEED, exhausted, stable_callback, accepted,
          result.error == GodotTSXTypedError::JSB_OBJECT_DISPOSED ? "JSB_OBJECT_DISPOSED" :
          result.error == GodotTSXTypedError::OK ? "OK" : "OTHER", arena.ticket_calls, arena.registry.destroy_calls, passed ? "PASS" : "FAIL");
      ok &= passed;
    }
  }
  return ok ? 0 : 1;
}
