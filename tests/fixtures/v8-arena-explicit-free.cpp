#include <atomic>
#include <cstdint>
#include <iostream>
#include <string>

struct V8TypedObjectArena;
struct V8TypedObjectRecord;
struct String : std::string {
  using std::string::string;
  String(const std::string &s) : std::string(s) {}
  bool is_empty() const { return empty(); }
};

namespace v8 {
struct Isolate {
  V8TypedObjectArena *arena;
  String error_code;
};
struct Value {};
struct Object { int InternalFieldCount() const { return 2; } };
template<typename T> struct Local {
  T *ptr;
  bool IsEmpty() const { return ptr == nullptr; }
  T *operator->() const { return ptr; }
};
struct ReturnValue { void Set(Value) const {} };
inline Value Undefined(Isolate *) { return {}; }
template<typename T> struct FunctionCallbackInfo {
  Isolate *isolate;
  Object *receiver;
  Isolate *GetIsolate() const { return isolate; }
  Local<Object> This() const { return {receiver}; }
  ReturnValue GetReturnValue() const { return {}; }
};
}

#include "disposal-result.inc"
struct GodotTSXTypedBindingRegistry {};
struct V8TypedCallbackAddressProof {};
constexpr int GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT = 2;
struct V8FunctionCallbackHandleScope {
  explicit V8FunctionCallbackHandleScope(const v8::FunctionCallbackInfo<v8::Value> &) {}
};
struct GodotTSXTypedCallResult { String message; };
struct Id { bool is_valid() const { return true; } };
enum class V8TypedObjectOwnership { JS_OWNED_OBJECT, ENGINE_OWNED_OBJECT, REF_COUNTED_OBJECT };
struct V8TypedObjectRecord {
  bool active = true, disposal_in_progress = false, finalization_complete = false;
  uint16_t active_object_call_pin_count = 0;
  std::atomic<bool> native_destroyed{false};
  V8TypedObjectOwnership ownership = V8TypedObjectOwnership::JS_OWNED_OBJECT;
  struct {
    V8TypedObjectArena *arena;
    GodotTSXTypedBindingRegistry *registry;
    uint32_t runtime_id = 7, generation = 11;
    Id object_id;
    void *engine_object_ptr;
  } opaque{};
  uintptr_t host_object_key{};
};
struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectRecord *candidate;
  uint32_t runtime_epoch, generation;
};
struct V8TypedObjectArena {
  GodotTSXTypedBindingRegistry *registry = nullptr;
  bool generation_exhausted = false, runtime_epoch_exhausted = false, disposed = false, session_started = true;
  uint32_t arena_runtime_id = 7;
  uint32_t active_object_call_depth = 0;
  int explicit_dispose_count = 0, destroy_calls = 0, old_error_reads = 0;
  bool destroy_succeeds = true;
  V8TypedObjectRecord *member = nullptr;
  GodotTSXTypedCallResult old_error{"old signal failure"};

  static V8TypedObjectArena *from_isolate(v8::Isolate *isolate) { return isolate->arena; }
  bool is_owner_thread() const { return true; }
  bool owns_record(V8TypedObjectRecord *record, V8TypedCallbackAddressProof * = nullptr) const { return record == member; }
  bool prove_wrapper_token_address(const V8TypedReceiverTokenSnapshot &, V8TypedCallbackAddressProof *, int) const { return true; }
  bool drain_native_destroy_queue_if_threshold_reached() { return true; }
  bool explicitly_destroy_validated_raw_engine_record_on_owner_thread(
      V8TypedObjectRecord *, bool, const v8::FunctionCallbackInfo<v8::Value> * = nullptr) {
    ++destroy_calls;
    return destroy_succeeds;
  }
  const GodotTSXTypedCallResult &last_signal_lifecycle_failure() { ++old_error_reads; return old_error; }
  GodotTSXTypedBindingRegistry *binding_registry() const;
  bool allocation_context_valid() const;
  bool record_context_valid(uint32_t, uint32_t) const;
  static bool has_any_active_object_calls_fast() noexcept { return false; }
  bool is_validated_receiver_busy_in_active_object_call(
      V8TypedObjectRecord *, uint32_t, uint32_t, V8TypedCallbackAddressProof * = nullptr) const noexcept {
    return false;
  }
  V8ImmediateDisposalResult dispose_validated_receiver(V8TypedObjectRecord *, uint32_t, uint32_t
#if GODOTTSX_NATIVE_CALL_SPEED
      , V8TypedCallbackAddressProof *, const v8::FunctionCallbackInfo<v8::Value> *
#endif
  );
};

bool snapshot_v8_typed_object_receiver(V8TypedObjectArena *arena, v8::Local<v8::Object>, V8TypedReceiverTokenSnapshot &out) {
  out = {arena->member, arena->arena_runtime_id, arena->member->opaque.generation};
  return true;
}
void tombstone_v8_typed_object_token(v8::Isolate *, v8::Local<v8::Object>) {}
String typed_error_code_for_result(const GodotTSXTypedCallResult &) { return "OLD_SIGNAL_ERROR"; }
void throw_typed_error(v8::Isolate *isolate, const String &code, const String &) { isolate->error_code = code; }

#include "explicit-free-under-test.inc"

bool check(bool exhausted, bool ref_counted, bool destroy_succeeds) {
  GodotTSXTypedBindingRegistry registry;
  V8TypedObjectArena arena;
  V8TypedObjectRecord record;
  arena.registry = &registry;
  arena.member = &record;
  arena.generation_exhausted = exhausted;
  arena.destroy_succeeds = destroy_succeeds;
  record.opaque.arena = &arena;
  record.opaque.registry = &registry;
  record.opaque.engine_object_ptr = &record;
  record.host_object_key = reinterpret_cast<uintptr_t>(&record);
  if (ref_counted) record.ownership = V8TypedObjectOwnership::REF_COUNTED_OBJECT;
  v8::Object receiver;
  v8::Isolate isolate{&arena, {}};
  const v8::FunctionCallbackInfo<v8::Value> args{&isolate, &receiver};
  if (!arena.record_context_valid(7, 11)) throw_invalid_v8_typed_receiver(&isolate, args.This(), "Object.call");
  const String method_error = isolate.error_code;
  isolate.error_code.clear();
  v8_free_direct_typed_godot_object(args);
  const bool admitted = !exhausted && !ref_counted;
  const bool transaction_failure = admitted && !destroy_succeeds;
  const String expected = exhausted ? method_error : ref_counted ? String("JSB_TYPE_MISMATCH")
      : transaction_failure ? String("OLD_SIGNAL_ERROR") : String();
  const bool ok = arena.allocation_context_valid() == !exhausted &&
      (exhausted ? method_error == "JSB_OBJECT_DISPOSED" : method_error.empty()) &&
      isolate.error_code == expected && arena.destroy_calls == int(admitted) &&
      arena.old_error_reads == int(transaction_failure);
  std::cout << "speed=" << GODOTTSX_NATIVE_CALL_SPEED << " exhausted=" << exhausted << " ref=" << ref_counted
            << " destroy_succeeds=" << destroy_succeeds << " method_error=" << method_error
            << " free_error=" << isolate.error_code << " destroy_calls=" << arena.destroy_calls
            << " signal_error_reads=" << arena.old_error_reads << (ok ? " PASS" : " FAIL") << '\n';
  return ok;
}

int main() {
  bool ok = true;
  for (bool exhausted : {false, true}) {
    ok &= check(exhausted, false, true);
    ok &= check(exhausted, true, true);
  }
  ok &= check(false, false, false);
  return ok ? 0 : 1;
}
