// Compile the current production callback and lease/completion logic against a
// deterministic one-record Host. Record counts even on early returns.
#include <algorithm>
#include <array>
#include <atomic>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <optional>
#include <span>
#include <string>
#include <tuple>
#include <type_traits>
#include <utility>

#define _NO_INLINE_
#define GODOTTSX_NATIVE_CALL_SPEED 1
#define GODOTTSX_V8_PUBLIC_TARGET 1
#define GODOTTSX_PUBLIC_GDEXTENSION 1
#define GODOTTSX_ENABLE_TEST_PROBES 1
constexpr int GODOTTSX_TYPED_MAX_ARGS = 16;
#include "../../native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h"
enum class GodotTSXNativeReturnOwnership { VALUE, BORROWED, TRANSFERRED };
enum class GodotTSXTypedError { OK };
enum class V8TypedResolveRole { OBJECT_ARGUMENT };
enum class V8NativePrimitiveFastCallResult { NOT_ELIGIBLE, COMPLETED };
using String = std::string;
constexpr unsigned GODOTTSX_TYPED_ARG_OUTPUT = 1u << 1, GODOTTSX_TYPED_ARG_NATIVE_VARIANT = 1u << 4;
enum class Failure { none, primitive, snapshot, metadata, registry, tooMany, initialize, conversion,
  revalidate, changedPlan, changedMethod, changedClass, changedArena, changedEpoch,
  tokenArena, tokenEpoch, admission, overflow, inactive, finalized, destroyed, argument, foreignRegistry,
  classId, arity, output, variant, prepare, host, exception, session, retire, staleArgument };
enum class Pin { first, reused, admitted, capacity };
enum class Arg { absent, scalar, distinct, alias };
Failure fault;
Pin pin;
Arg arg;
std::string error;
int peak, hosts, atHost, returned, receiverCompletions, argCompletions, snapshots, pinAttempts;
struct Counter {
  uint32_t value{};
  uint32_t load(std::memory_order) const { return value; }
  bool compare_exchange_weak(uint32_t &old, uint32_t next, std::memory_order, std::memory_order) {
    if (value != old) { old = value; return false; }
    value = next;
    if (next <= 2) peak = std::max(peak, int(next));
    return true;
  }
};
namespace v8 {
struct Value {};
struct Isolate { int GetCurrentContext() const { return 0; } } isolate;
struct ReturnSlot { void Set(int) const { ++returned; } };
template<class T> struct FunctionCallbackInfo {
  Isolate *GetIsolate() const { return &isolate; }
  int This() const { return 0; }
  int Length() const { return fault == Failure::tooMany ? 17 : int(arg != Arg::absent); }
  ReturnSlot GetReturnValue() const { return {}; }
};
}
using Args = v8::FunctionCallbackInfo<v8::Value>;
struct V8FunctionCallbackHandleScope { explicit V8FunctionCallbackHandleScope(const Args &) {} };
void throw_invalid_v8_typed_receiver(v8::Isolate *, int, const char *) { error = "invalid"; }
void throw_typed_error(v8::Isolate *, const String &code, const String &) { error = code; }
struct Registry { void note_v8_native_full_callback() {} } registry, foreign;
struct GodotTSXTypedHandleStore { static String error_message(GodotTSXTypedError) { return "native"; } };
struct V8TypedObjectArena;
struct V8TypedObjectRecord {
  struct { V8TypedObjectArena *arena; uint32_t runtime_id, generation; } opaque;
  bool active = true, finalization_complete = false;
  std::atomic<bool> native_destroyed{false};
  Counter invocation_lease_count;
} object, other;
struct V8TypedReceiverTokenSnapshot {
  V8TypedObjectArena *arena{}; V8TypedObjectRecord *candidate{}; uint32_t runtime_epoch{}, generation{};
};
struct ValidatedV8TypedReceiver { V8TypedObjectRecord *record{}; Registry *registry{}; int class_id{}, engine_object_ptr{}; };
struct V8TypedCallbackAddressProof {};
struct V8TypedObjectArena {
  uint32_t arena_runtime_id = 1;
  bool disposed = false;
  bool is_owner_thread() const { return true; }
  Registry *binding_registry() { return fault == Failure::registry ? nullptr : &registry; }
  bool acquire_invocation_lease(V8TypedObjectRecord *, uint32_t, uint32_t);
  bool acquire_invocation_lease_after_callback_validation(V8TypedObjectRecord *, uint32_t, uint32_t);
  bool invocation_lease_valid(V8TypedObjectRecord *, uint32_t, uint32_t) const;
  void release_invocation_lease(V8TypedObjectRecord *) noexcept;
  void try_recycle_record_on_owner_thread(V8TypedObjectRecord *) {}
  void prove_wrapper_token_address(const V8TypedReceiverTokenSnapshot &, V8TypedCallbackAddressProof *, int) {}
  bool receiver_turn_record_seen_before(V8TypedObjectRecord *) const { return pin != Pin::first; }
  bool pin_receiver_for_js_turn(const V8TypedReceiverTokenSnapshot &, V8TypedObjectRecord *, V8TypedCallbackAddressProof *) {
    ++pinAttempts; return pin == Pin::reused || pin == Pin::admitted;
  }
  bool resolve_record_pointer_after_callback_validation(V8TypedObjectRecord *r, uint32_t, uint32_t,
      ValidatedV8TypedReceiver &out, V8TypedCallbackAddressProof *, unsigned, bool *pinned = nullptr) {
    if (pinned) *pinned = pin == Pin::admitted;
    out = {r, &registry, 1, 7};
    return fault != Failure::admission;
  }
  void note_node_token_validation_after_callback() {}
  bool registered_method_callback_epoch_valid(uint32_t) const { return fault != Failure::session; }
  bool receiver_turn_pin_valid(const V8TypedReceiverTokenSnapshot &, V8TypedObjectRecord *r) const {
    return r->active && !r->finalization_complete && !r->native_destroyed;
  }
} arena, otherArena;
bool snapshot_v8_typed_object_receiver(v8::Isolate *, int, V8TypedReceiverTokenSnapshot &t) {
  t = {fault == Failure::tokenArena ? &otherArena : &arena, &object, fault == Failure::tokenEpoch ? 3u : 1u, 1};
  return fault != Failure::snapshot;
}
struct Signature { struct { int class_id{}; } return_type; } signature;
struct Spec { Signature *signature; } spec{&signature};
struct Plan { Spec *spec; } plan{&spec}, alternative{&spec};
struct Method { Plan *native_plan; } method{&plan}, alternativeMethod{&plan};
struct V8DirectMethodPlanView { Method *method; Plan *plan; int class_id; };
struct V8NativeMethodEntryView { V8DirectMethodPlanView dispatch; V8TypedObjectArena *arena; uint32_t runtime_epoch; };
bool snapshot_v8_native_method_entry(const Args &, V8NativeMethodEntryView &entry) {
  bool second = snapshots++ > 0;
  entry = {{second && fault == Failure::changedMethod ? &alternativeMethod : &method,
            second && fault == Failure::changedPlan ? &alternative : &plan,
            fault == Failure::classId || (second && fault == Failure::changedClass) ? 2 : 1},
            second && fault == Failure::changedArena ? &otherArena : &arena,
            second && fault == Failure::changedEpoch ? 2u : 1u};
  return fault != Failure::metadata && !(second && fault == Failure::revalidate);
}
template<unsigned K> constexpr bool is_v8_direct_primitive_or_text_argument_kind() { return false; }
template<auto... K> V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call(const Args &) {
  return fault == Failure::primitive ? V8NativePrimitiveFastCallResult::COMPLETED : V8NativePrimitiveFastCallResult::NOT_ELIGIBLE;
}
template<unsigned K> struct GodotTSXNativeCodecType { using Type = int; };
template<class T> struct V8NativeActualStorage {};
struct V8NativeSuppliedArgument {
  bool has_object_token{}; V8TypedReceiverTokenSnapshot object_token{}; struct { unsigned flags{}; } descriptor;
};
using V8NativeCallableSuppliedArgument = V8NativeSuppliedArgument;
struct ObjectList : std::array<int, 16> { auto span() { return std::span<int>(*this); } };
struct V8NativeObjectSidecars { ObjectList validated_objects; std::array<V8TypedReceiverTokenSnapshot,16> refresh_tokens{}; int refresh_count{}; };
template<class T> struct V8NativeSuppliedFrame : V8NativeObjectSidecars {
  std::array<T,16> arguments{}; bool reentered = true;
  bool initialize(const Args &, bool = false) { return fault != Failure::initialize; }
};
template<class T> using V8NativeSharedArgumentsFrame = V8NativeSuppliedFrame<T>;
template<auto... K> constexpr bool v8_closed_value_input_signature() { return true; }
template<unsigned... K, class Frame, class Storage, class Sequence> bool snapshot_v8_signature_arguments(
    const Args &, Registry *, Frame &frame, Storage &, Sequence) {
  auto &a = frame.arguments[0];
  a.has_object_token = arg == Arg::distinct || arg == Arg::alias;
  a.object_token = {&arena, arg == Arg::alias ? &object : &other, 1, 1};
  a.descriptor.flags = fault == Failure::output ? GODOTTSX_TYPED_ARG_OUTPUT : fault == Failure::variant ? GODOTTSX_TYPED_ARG_NATIVE_VARIANT : 0;
  return fault != Failure::conversion;
}
template<class F> void dispatch_v8_native_object_sidecars(int, const void *context, F body) {
  V8NativeObjectSidecars sidecars; body(context, &sidecars);
}
struct GodotTSXNativeArgumentObjects { Registry *registry{}; std::span<int> arguments; };
bool decode_v8_typed_object_receiver(const V8TypedReceiverTokenSnapshot &t, ValidatedV8TypedReceiver &out,
    V8TypedResolveRole, V8TypedCallbackAddressProof *, unsigned) {
  out = {t.candidate, fault == Failure::foreignRegistry ? &foreign : &registry, 1, 7};
  return fault != Failure::argument;
}
int make_validated_v8_object(const ValidatedV8TypedReceiver &) { return 1; }
bool v8_direct_method_accepts_argument_count(const Method &, int) { return fault != Failure::arity; }
template<unsigned... K, class Frame, class Storage, class Sequence> bool prepare_v8_signature_arguments(
    const Spec &, GodotTSXNativeArgumentObjects &, int, Frame *, Storage &, const void **, GodotTSXTypedError &, Sequence) {
  return fault != Failure::prepare;
}
struct V8FusedPostCallContext {};
struct ScopedV8FusedPostCallContext { V8FusedPostCallContext *context() { return nullptr; } };
struct Targets { V8TypedReceiverTokenSnapshot *tokens; void *snapshots; int count; };
template<class Body> void dispatch_v8_method_post_call_strategy(V8TypedObjectArena *, Targets, Body body) { body(nullptr); }
template<unsigned R, GodotTSXNativeReturnOwnership O> struct V8NativeActualReturn {
  int value{}; int *pointer() { return &value; } int engine_object() { return 7; }
};
bool godottsx_invoke_prepared_native_method(const Plan &, Registry *, int, const void **, int *, unsigned, bool, GodotTSXTypedError &) {
  ++hosts; atHost = int(object.invocation_lease_count.value);
  if (fault == Failure::exception) throw 42;
  if (fault == Failure::retire) object.active = false;
  return fault != Failure::host;
}
int materialize_v8_engine_object(v8::Isolate *, int, Registry *, int, int) { return 42; }
int native_actual_value_to_v8(v8::Isolate *, int, Registry *, int) { return 42; }
struct V8ObjectCompletionContext {
  bool receiver_lease_held; V8FusedPostCallContext *fused_context; bool receiver_turn_pinned; V8TypedCallbackAddressProof *address_proof;
};
bool complete_v8_object_token_after_native_call(const V8TypedReceiverTokenSnapshot &t, bool receiver, unsigned,
    const V8ObjectCompletionContext &state) {
  if (receiver) {
    ++receiverCompletions;
    return state.receiver_turn_pinned ? arena.receiver_turn_pin_valid(t, t.candidate)
        : state.receiver_lease_held && arena.invocation_lease_valid(t.candidate,t.runtime_epoch,t.generation);
  }
  ++argCompletions;
  return fault != Failure::staleArgument;
}
bool complete_v8_multiple_object_tokens_after_native_call(const V8TypedReceiverTokenSnapshot &,
    const V8TypedReceiverTokenSnapshot *, int, bool, const V8ObjectCompletionContext &) { std::abort(); }

#include "current-callback.inc"

int cases;
void expect(bool value, const char *contract) {
  if (!value) {
    std::fprintf(stderr, "contract=%s case=%d failure=%d pin=%d arg=%d peak=%d hosts=%d returned=%d error=%s\n",
        contract,cases,int(fault),int(pin),int(arg),peak,hosts,returned,error.c_str());
    std::exit(41);
  }
}
template<unsigned R, GodotTSXNativeReturnOwnership O, bool Frame = true>
void exercise(Failure failure, Pin policy, Arg argument, bool expectHost, bool expectReturn, bool admitted, const char *code = "") {
  ++cases; fault=failure; pin=policy; arg=argument; error.clear();
  peak=hosts=returned=receiverCompletions=argCompletions=snapshots=pinAttempts=0; atHost=-1;
  object.opaque={&arena,1,1}; object.active=fault!=Failure::inactive; object.finalization_complete=fault==Failure::finalized;
  object.native_destroyed=fault==Failure::destroyed;
  object.invocation_lease_count.value=fault==Failure::overflow ? UINT32_MAX : 0;
  try {
    if constexpr (Frame) v8_signature_native_method_call_impl<true,R,O,GODOTTSX_ENGINE_TYPED_VALUE_OBJECT>(Args{});
    else v8_signature_native_method_call_impl<false,R,O>(Args{});
  } catch (int exception) { expect(failure==Failure::exception && exception==42, "exception"); }
  bool pinned=policy==Pin::admitted || policy==Pin::reused;
  expect(hosts==int(expectHost),"host"); expect(returned==int(expectReturn),"return");
  expect(error==code,"error");
  expect(object.invocation_lease_count.value==(failure==Failure::overflow?UINT32_MAX:0),"lease-end");
  expect(peak==int(admitted && !pinned),"lease-peak");
  if (expectHost) {
    expect(atHost==int(!pinned),"lease-during-host");
    expect(pinAttempts==int(policy!=Pin::first),"pin-admission");
  }
  if (expectReturn && argument==Arg::alias) {
    expect(receiverCompletions==1 && argCompletions==0,"alias-completed-once-as-receiver");
  }
  if (expectReturn && argument==Arg::distinct) expect(argCompletions==1,"distinct-argument-completed");
}
template<unsigned R,GodotTSXNativeReturnOwnership O> void runShapes() {
  const char *disposed="JSB_OBJECT_DISPOSED", *missing="JSB_METHOD_NOT_BOUND", *type="JSB_TYPE_MISMATCH";
  for (Pin p : {Pin::first,Pin::reused,Pin::admitted,Pin::capacity}) {
    for (Arg a : {Arg::absent,Arg::scalar,Arg::distinct,Arg::alias}) {
      exercise<R,O>(Failure::none,p,a,true,true,true);
      exercise<R,O>(Failure::host,p,a,true,false,true,"native");
      exercise<R,O>(Failure::exception,p,a,true,false,true);
      bool independent=O==GodotTSXNativeReturnOwnership::VALUE && R<=3 && a!=Arg::alias;
      exercise<R,O>(Failure::retire,p,a,true,independent,true,independent?"":disposed);
      if (independent) exercise<R,O>(Failure::session,p,a,true,false,true,disposed);
    }
    exercise<R,O,false>(Failure::none,p,Arg::absent,true,true,true);
    for(Failure f : {Failure::snapshot,Failure::metadata,Failure::registry,Failure::tooMany,Failure::initialize,
        Failure::conversion,Failure::revalidate,Failure::changedPlan,Failure::changedMethod,Failure::changedClass,
        Failure::changedArena,Failure::changedEpoch,Failure::tokenArena,Failure::tokenEpoch,Failure::admission}) {
      const char *c=f==Failure::snapshot?"invalid":f==Failure::registry||f==Failure::tooMany?type:
          f==Failure::initialize||f==Failure::conversion?"":f>=Failure::tokenArena?disposed:missing;
      exercise<R,O>(f,p,Arg::scalar,false,false,false,c);
    }
    for(Failure f : {Failure::inactive,Failure::finalized,Failure::destroyed}) exercise<R,O>(f,p,Arg::scalar,false,false,true,disposed);
    for(Failure f : {Failure::argument,Failure::foreignRegistry,Failure::classId,Failure::arity,Failure::output,Failure::variant,Failure::prepare}) {
      const char *c=f==Failure::argument||f==Failure::foreignRegistry?disposed:f==Failure::output||f==Failure::variant?type:f==Failure::prepare?"native":missing;
      exercise<R,O>(f,p,Arg::distinct,false,false,true,c);
    }
    exercise<R,O>(Failure::staleArgument,p,Arg::distinct,true,false,true,disposed);
  }
  exercise<R,O>(Failure::overflow,Pin::first,Arg::scalar,false,false,false,disposed);
  exercise<R,O>(Failure::primitive,Pin::first,Arg::scalar,false,false,false);
}
template<unsigned R> void ownerships() {
  runShapes<R,GodotTSXNativeReturnOwnership::VALUE>();
  runShapes<R,GodotTSXNativeReturnOwnership::BORROWED>();
  runShapes<R,GodotTSXNativeReturnOwnership::TRANSFERRED>();
}
int main() {
  ownerships<0>(); ownerships<1>(); ownerships<2>(); ownerships<3>();
  ownerships<4>(); ownerships<9>(); ownerships<10>();
  std::printf("passed %d callback cases across 21 return shapes\n",cases);
}
