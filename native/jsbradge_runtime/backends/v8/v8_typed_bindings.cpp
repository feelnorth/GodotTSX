#include "v8_typed_bindings.h"
#include "v8_native_variant_wrapper.h"
#include "v8_string_conversion.h"
#if JSBRADGE_ENABLE_TEST_PROBES
#include "v8_runtime.h"
#include "v8_native_variant_container_methods.h"
#include <godot_cpp/core/gdextension_interface_loader.hpp>
#include <condition_variable>
#endif

#include "../../core/jsbradge_typed_call_frame.h"
#include "../../core/jsbradge_typed_class_id.h"
#include "../../core/jsbradge_builtin_tag.h"
#include "../../core/jsbradge_native_value.h"
#include "../../core/jsbradge_native_method_kernel.h"
#if JSBRADGE_NATIVE_CALL_SPEED
#include "v8_native_method_entry.h"
#include "../../generated/godot_native_method_plans.h"
#include <optional>
#endif
#include "../../core/jsbradge_call_local_array.h"
#include "../../core/jsbradge_engine_typed_host_client.h"
#include "../../core/native_godot_variant_codec.h"
#include "../../generated/godot_builtin_method_bindings.h"
#include "../../generated/godot_typed_bindings.h"
#include "../../generated/godot_v8_fast_bindings.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/node3d.hpp>
#include <godot_cpp/classes/button.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/packed_scene.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/classes/rigid_body3d.hpp>
#include <godot_cpp/classes/scene_tree.hpp>
#include <godot_cpp/classes/window.hpp>
#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/callable_custom.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/packed_vector2_array.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/signal.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/variant_internal.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>
#include <godot_cpp/variant/utility_functions.hpp>

#if defined(JSBRADGE_WITH_V8)
#include <v8.h>
#include <v8-fast-api-calls.h>
#endif

#include <algorithm>
#include <atomic>
#include <array>
#include <cstddef>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdlib>
#include <functional>
#include <limits>
#include <memory>
#include <mutex>
#include <new>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

namespace godot {

#if defined(JSBRADGE_WITH_V8) && JSBRADGE_ENABLE_TEST_PROBES
// Test-boundary interposition only: the real Host/session/object are unchanged.
// All hooks run after the real owner-thread Host operation has returned.
struct V8RefNoticeProbe {
  V8TypedObjectArena *arena;
  const JsBradgeObjectHostV1 *original;
  JsBradgeObjectHostV1 table;
  V8RefNoticeProbe *previous;
  inline static thread_local V8RefNoticeProbe *current = nullptr;
  std::function<void(V8TypedObjectRecord *)> after_query;
  std::function<void(V8TypedObjectRecord *)> after_attach;
  std::function<void(JsBradgeEngineObjectV1)> after_construct;
  bool fail_query_once = false;
  unsigned query_count = 0;

  explicit V8RefNoticeProbe(V8TypedObjectArena *p_arena)
      : arena(p_arena), original(arena->engine_object_host),
        table(*original), previous(current) {
    current = this;
    table.query_binding_state = [](JsBradgeObjectHostSessionV1 session,
        JsBradgeEngineObjectV1 object, JsBradgeObjectRecordV1 opaque,
        JsBradgeObjectBindingStateV1 *state) -> uint32_t {
      auto &probe = *current;
      const uint32_t result = probe.original->query_binding_state(
          session, object, opaque, state);
      probe.query_count += 1;
      if (result != JSBRADGE_OBJECT_HOST_OK) return result;
      auto hook = std::move(probe.after_query);
      probe.after_query = nullptr;
      if (hook) hook(static_cast<V8TypedObjectRecord *>(opaque));
      if (probe.fail_query_once) {
        probe.fail_query_once = false;
        return JSBRADGE_OBJECT_HOST_ERROR_BINDING_MISMATCH;
      }
      return result;
    };
    table.attach = [](JsBradgeObjectHostSessionV1 session,
        JsBradgeEngineObjectV1 object, JsBradgeObjectRecordV1 candidate,
        JsBradgeObjectRecordV1 *actual, JsBradgeObjectBindingStateV1 *state) {
      auto &probe = *current;
      const uint32_t result = probe.original->attach(
          session, object, candidate, actual, state);
      auto hook = std::move(probe.after_attach);
      probe.after_attach = nullptr;
      if (result == JSBRADGE_OBJECT_HOST_ATTACH_CREATED && hook) {
        hook(static_cast<V8TypedObjectRecord *>(candidate));
      }
      return result;
    };
    table.construct_attached = [](JsBradgeObjectHostSessionV1 session,
        JsBradgeEngineClassV1 cls, JsBradgeObjectRecordV1 candidate,
        JsBradgeEngineObjectV1 *object, JsBradgeObjectBindingStateV1 *state) {
      auto &probe = *current;
      const uint32_t result = probe.original->construct_attached(
          session, cls, candidate, object, state);
      auto hook = std::move(probe.after_construct);
      probe.after_construct = nullptr;
      if (result == JSBRADGE_OBJECT_HOST_OK && hook) hook(*object);
      return result;
    };
    arena->engine_object_host = &table;
  }
  ~V8RefNoticeProbe() {
    arena->engine_object_host = original;
    current = previous;
  }
  bool drain_once() { return arena->drain_ref_transition_queue_at_safepoint(); }
};
#endif

namespace {

void ensure_generated_bindings_registered(JsBradgeTypedBindingRegistry *registry) {
  if (registry != nullptr) register_generated_godot_typed_bindings(*registry);
}

#if defined(JSBRADGE_WITH_V8)

bool v8_is_variant_container(const Variant &value) {
  return value.get_type() == Variant::ARRAY ||
      value.get_type() == Variant::DICTIONARY ||
      value.get_type() == Variant::PACKED_BYTE_ARRAY ||
      value.get_type() == Variant::PACKED_INT32_ARRAY ||
      value.get_type() == Variant::PACKED_INT64_ARRAY ||
      value.get_type() == Variant::PACKED_FLOAT32_ARRAY ||
      value.get_type() == Variant::PACKED_FLOAT64_ARRAY ||
      value.get_type() == Variant::PACKED_STRING_ARRAY ||
      value.get_type() == Variant::PACKED_VECTOR2_ARRAY ||
      value.get_type() == Variant::PACKED_VECTOR3_ARRAY ||
      value.get_type() == Variant::PACKED_VECTOR4_ARRAY ||
      value.get_type() == Variant::PACKED_COLOR_ARRAY;
}

bool v8_is_same_variant_container(
    const Variant &left,
    const Variant &right) {
  return left.get_type() == right.get_type() &&
      v8_is_variant_container(left) &&
      UtilityFunctions::is_same(left, right);
}

struct V8VariantMaterializationScope {
  struct Entry {
    Variant container;
    JsBradgeNativeVariantRecord *record = nullptr;
    v8::Local<v8::Value> object;
  };

  explicit V8VariantMaterializationScope(v8::Isolate *) {}

  bool lookup(const Variant &value, v8::Local<v8::Value> &out_object) const {
    if (!v8_is_variant_container(value)) return false;
    const Entry *match = nullptr;
    for (const Entry &entry : entries) {
      if (v8_is_same_variant_container(entry.container, value)) {
        if (match != nullptr) return false;
        match = &entry;
      }
    }
    if (match == nullptr) return false;
    out_object = match->object;
    return true;
  }

  void remember(const Variant &value, v8::Local<v8::Value> object) {
    if (object.IsEmpty() || !object->IsObject()) return;
    if (!v8_is_variant_container(value)) return;
    for (const Entry &entry : entries) {
      if (v8_is_same_variant_container(entry.container, value)) return;
    }
    entries.push_back({value, nullptr, object});
  }

  void remember_live_record(
      JsBradgeNativeVariantRecord *record,
      const Variant &value,
      v8::Local<v8::Value> object) {
    if (record == nullptr || object.IsEmpty() || !object->IsObject()) return;
    if (!v8_is_variant_container(value)) return;
    for (const Entry &entry : entries) {
      if (entry.record == record) return;
    }
    entries.push_back({value, record, object});
  }

  std::vector<Entry> entries;
};

struct V8FunctionCallableState;
std::mutex g_v8_function_callable_mutex;
std::vector<std::weak_ptr<V8FunctionCallableState>> g_v8_function_callable_states;
std::vector<std::shared_ptr<V8FunctionCallableState>>
    g_v8_function_callable_pending_cleanup;
#if JSBRADGE_ENABLE_TEST_PROBES
std::atomic<V8FunctionCallableState *> g_v8_function_callable_pause_before_defer{nullptr};
std::atomic<bool> g_v8_function_callable_pause_reached{false};
std::atomic<bool> g_v8_function_callable_pause_resume{false};
#endif

void v8_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_property_get(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_property_set(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_typed_signal_is_connected(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_destructive_method_call(
    const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_property_get(v8::Local<v8::Name> property, const v8::PropertyCallbackInfo<v8::Value> &info);
void v8_direct_typed_property_set(
    v8::Local<v8::Name> property,
    v8::Local<v8::Value> value,
    const v8::PropertyCallbackInfo<void> &info);
void v8_direct_typed_property_get_accessor(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_property_set_accessor(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_property_get_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_property_set_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_direct_typed_signal_is_connected(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_free_direct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_construct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_construct_typed_godot_object_from_namespace(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_singleton_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_static_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_utility_function(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_builtin_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_call_static_builtin_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args);
void v8_create_callable_from_function(const v8::FunctionCallbackInfo<v8::Value> &args);
const v8::CFunction *v8_fast_c_function_for_generated_method(
    const JsBradgeGeneratedTypedMethodInfo &info);
v8::FunctionCallback v8_callback_for_generated_method(
    const JsBradgeGeneratedTypedMethodInfo &info);
v8::Local<v8::Object> make_v8_vector2_object(
    v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y);
v8::Local<v8::Object> make_v8_vector3_object(
    v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z);
v8::Local<v8::Object> make_v8_vector4_object(
    v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z, real_t w);
v8::Local<v8::Object> make_v8_color_object(
    v8::Isolate *isolate, v8::Local<v8::Context> context, real_t r, real_t g, real_t b, real_t a);
void v8_typed_object_weak_callback(const v8::WeakCallbackInfo<V8TypedGodotObjectOpaque> &data);
void v8_typed_rid_weak_callback(const v8::WeakCallbackInfo<V8OwnedTypedRid> &data);
bool watch_v8_typed_object(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    v8::Local<v8::Object> object);
v8::Local<v8::Object> make_v8_typed_rid_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const RID &rid);
void throw_typed_error(v8::Isolate *isolate, const String &code, const String &message);
String typed_error_code_for_result(const JsBradgeTypedCallResult &result);
v8::Local<v8::Value> typed_return_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value,
    V8VariantMaterializationScope *materialization_scope);
v8::Local<v8::Value> typed_flat_value_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const JsBradgeTypedFlatValue &value);
v8::Local<v8::Value> typed_return_to_v8_value_with_frame(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value,
    const JsBradgeTypedCallFrame &frame,
    v8::Local<v8::Array> original_args);
v8::Local<v8::Value> make_v8_call_outcome(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedCallResult &result,
    const JsBradgeTypedCallFrame &frame,
    v8::Local<v8::Array> original_args);

constexpr int64_t JSBRADGE_MAX_SAFE_INTEGER = 9007199254740991LL;
constexpr int JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT = 2;

bool write_v8_typed_object_token(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    V8TypedObjectRecord *record) {
  if (isolate == nullptr || object.IsEmpty() || record == nullptr ||
      object->InternalFieldCount() < JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT ||
      record->opaque.generation == 0) {
    return false;
  }
  object->SetAlignedPointerInInternalField(0, record);
  object->SetInternalField(
      1,
      v8::Integer::NewFromUnsigned(isolate, record->opaque.generation));
  return true;
}

void clear_v8_typed_object_token(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object) {
  if (isolate == nullptr || object.IsEmpty() ||
      object->InternalFieldCount() < JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT) return;
  object->SetAlignedPointerInInternalField(0, nullptr);
  object->SetInternalField(1, v8::Undefined(isolate));
}

void tombstone_v8_typed_object_token(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object) {
  if (isolate == nullptr || object.IsEmpty() ||
      object->InternalFieldCount() < JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT) return;
  object->SetAlignedPointerInInternalField(0, nullptr);
}

bool snapshot_v8_typed_object_receiver(
    V8TypedObjectArena *arena,
    v8::Local<v8::Object> receiver,
    V8TypedReceiverTokenSnapshot &out) {
  out = V8TypedReceiverTokenSnapshot();
  if (arena == nullptr || receiver.IsEmpty() ||
      receiver->InternalFieldCount() < JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
    return false;
  }
  out.candidate = static_cast<V8TypedObjectRecord *>(
      receiver->GetAlignedPointerFromInternalField(0));
  if (out.candidate == nullptr) {
    out = V8TypedReceiverTokenSnapshot();
    return false;
  }
  // Capture the wrapper's generation before any conversion can re-enter JS.
  // Never dereference candidate before the arena has validated its address:
  // a recycled record's current generation must not revive an old token.
  const v8::Local<v8::Value> generation =
      receiver->GetInternalField(1).As<v8::Value>();
  if (!generation->IsUint32()) {
    out = V8TypedReceiverTokenSnapshot();
    return false;
  }
  out.generation = generation.As<v8::Uint32>()->Value();
  if (out.generation == 0) {
    out = V8TypedReceiverTokenSnapshot();
    return false;
  }
  out.arena = arena;
  out.runtime_epoch = arena->runtime_id();
  return true;
}

bool snapshot_v8_typed_object_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Object> receiver,
    V8TypedReceiverTokenSnapshot &out) {
  return snapshot_v8_typed_object_receiver(
      V8TypedObjectArena::from_isolate(isolate), receiver, out);
}

bool decode_v8_typed_object_receiver(
    const V8TypedReceiverTokenSnapshot &snapshot,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) {
  out = ValidatedV8TypedReceiver();
  return snapshot.arena != nullptr && snapshot.arena->resolve_record_pointer(
      snapshot.candidate,
      snapshot.runtime_epoch,
      snapshot.generation,
      out,
      role);
}

bool decode_v8_typed_object_receiver_after_callback_validation(
    V8TypedObjectArena *arena,
    v8::Local<v8::Object> receiver,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) {
  V8TypedReceiverTokenSnapshot snapshot;
  return snapshot_v8_typed_object_receiver(arena, receiver, snapshot) &&
      snapshot.arena->resolve_trusted_record_pointer_after_callback_validation(
          snapshot.candidate,
          snapshot.runtime_epoch,
          snapshot.generation,
          out,
          role);
}

bool decode_trusted_v8_typed_object_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Object> receiver,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) {
  V8TypedReceiverTokenSnapshot snapshot;
  return snapshot_v8_typed_object_receiver(isolate, receiver, snapshot) &&
      snapshot.arena->resolve_trusted_record_pointer(
          snapshot.candidate,
          snapshot.runtime_epoch,
          snapshot.generation,
          out,
          role);
}

bool decode_v8_typed_object_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Object> receiver,
    ValidatedV8TypedReceiver &out,
    V8TypedResolveRole role = V8TypedResolveRole::RECEIVER) {
  V8TypedReceiverTokenSnapshot snapshot;
  return snapshot_v8_typed_object_receiver(isolate, receiver, snapshot) &&
      decode_v8_typed_object_receiver(snapshot, out, role);
}

V8TypedObjectRecord *decode_v8_typed_object_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Object> receiver) {
  ValidatedV8TypedReceiver validated;
  return decode_v8_typed_object_receiver(isolate, receiver, validated)
      ? validated.record
      : nullptr;
}

void throw_invalid_v8_typed_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Object> receiver,
    const String &operation) {
  const bool has_typed_receiver_storage = !receiver.IsEmpty() &&
      receiver->InternalFieldCount() >= JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT;
  throw_typed_error(
      isolate,
      has_typed_receiver_storage ? String("JSB_OBJECT_DISPOSED") : String("JSB_METHOD_NOT_BOUND"),
      has_typed_receiver_storage
          ? String("Typed Godot object is no longer alive during ") + operation + String(".")
          : String("Typed Godot InternalField storage is missing during ") + operation + String("."));
}

V8CallbackIdentity make_v8_callback_identity(
    V8CallbackTokenKind kind,
    V8CallbackSlotRole role,
    uint32_t scope_id,
    uint32_t member_id,
    const char *member_name) {
  V8CallbackIdentity identity;
  identity.kind = kind;
  identity.role = role;
  identity.scope_id = scope_id;
  identity.member_id = member_id;
  identity.member_name = member_name == nullptr ? std::string() : std::string(member_name);
  return identity;
}

v8::MaybeLocal<v8::Value> make_v8_callback_data(
    v8::Isolate *isolate,
    const V8CallbackIdentity &identity,
    void *payload) {
  if (isolate == nullptr) return v8::MaybeLocal<v8::Value>();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  V8StableCallbackSlot *slot = arena == nullptr
      ? nullptr
      : arena->activate_callback_slot(identity, payload);
  const auto fail = [&](const char *stage) -> v8::MaybeLocal<v8::Value> {
    if (arena != nullptr && slot != nullptr) arena->tombstone_callback_slot(slot);
    throw_typed_error(
        isolate,
        "JSB_CALLBACK_DATA_ALLOCATION_FAILED",
        String("Stable callback data allocation failed during ") + String(stage) + String("."));
    return v8::MaybeLocal<v8::Value>();
  };
  void *encoded_epoch = nullptr;
  if (slot == nullptr ||
      !encode_v8_typed_receiver_uint32(arena->runtime_id(), encoded_epoch)) {
    return fail("slot_activation");
  }
  v8::Local<v8::ObjectTemplate> data_template = arena->callback_data_template();
  if (data_template.IsEmpty()) return fail("data_template");
#if JSBRADGE_ENABLE_TEST_PROBES
  if (arena->consume_callback_data_object_failure_for_test()) {
    return fail("data_object");
  }
#endif
  v8::Local<v8::Object> data;
  if (!data_template->NewInstance(context).ToLocal(&data) ||
      data->InternalFieldCount() < JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT) {
    return fail("data_object");
  }
  data->SetAlignedPointerInInternalField(0, slot);
  data->SetAlignedPointerInInternalField(1, encoded_epoch);
  return data;
}

void *decode_v8_callback_data(
    v8::Isolate *isolate,
    v8::Local<v8::Value> value,
    V8CallbackTokenKind expected_kind,
    V8CallbackSlotRole expected_role) {
  if (isolate == nullptr || value.IsEmpty() || !value->IsObject()) return nullptr;
  v8::Local<v8::Object> data = value.As<v8::Object>();
  if (data->InternalFieldCount() < JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT) {
    return nullptr;
  }
  V8StableCallbackSlot *slot = static_cast<V8StableCallbackSlot *>(
      data->GetAlignedPointerFromInternalField(0));
  uint32_t captured_epoch = 0;
  if (!decode_v8_typed_receiver_uint32(
          data->GetAlignedPointerFromInternalField(1),
          captured_epoch)) {
    return nullptr;
  }
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  return arena == nullptr
      ? nullptr
      : arena->resolve_callback_slot(
            slot,
            expected_kind,
            expected_role,
            captured_epoch);
}

struct V8VariantInputConversionContext {
  size_t depth = 0;
  size_t visited_nodes = 0;
  std::vector<v8::Local<v8::Object>> active_objects;
};

class V8VariantInputPathGuard {
 public:
  V8VariantInputPathGuard(
      V8VariantInputConversionContext &conversion_context,
      v8::Local<v8::Object> object)
      : conversion_context_(conversion_context) {
    conversion_context_.active_objects.push_back(object);
    conversion_context_.depth += 1;
  }

  ~V8VariantInputPathGuard() {
    conversion_context_.depth -= 1;
    conversion_context_.active_objects.pop_back();
  }

 private:
  V8VariantInputConversionContext &conversion_context_;
};

bool consume_v8_variant_input_node(
    v8::Isolate *isolate,
    V8VariantInputConversionContext &conversion_context) {
  if (conversion_context.depth > JSBRADGE_VARIANT_INPUT_MAX_DEPTH ||
      conversion_context.visited_nodes >= JSBRADGE_VARIANT_INPUT_MAX_NODES) {
    throw_typed_error(
        isolate,
        "JSB_VARIANT_INPUT_LIMIT_EXCEEDED",
        "Variant input exceeded its depth or visited-node budget.");
    return false;
  }
  conversion_context.visited_nodes += 1;
  return true;
}

bool enter_v8_variant_input_object(
    v8::Isolate *isolate,
    V8VariantInputConversionContext &conversion_context,
    v8::Local<v8::Object> object) {
  for (v8::Local<v8::Object> active : conversion_context.active_objects) {
    if (active->StrictEquals(object)) {
      throw_typed_error(
          isolate,
          "JSB_CYCLIC_VARIANT_INPUT",
          "JavaScript Array or Object input contains a cyclic reference.");
      return false;
    }
  }
  return true;
}

v8::Local<v8::Value> make_v8_int64_value(v8::Isolate *isolate, int64_t value) {
  if (value > JSBRADGE_MAX_SAFE_INTEGER || value < -JSBRADGE_MAX_SAFE_INTEGER) {
    return v8::BigInt::New(isolate, value);
  }
  return v8::Number::New(isolate, double(value));
}

bool v8_bigint_to_int64(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    int64_t &out_value) {
  (void)context;
  if (!value->IsBigInt()) return false;
  bool lossless = false;
  out_value = value.As<v8::BigInt>()->Int64Value(&lossless);
  if (!lossless) {
    throw_typed_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "BigInt input is outside the signed int64 range.");
  }
  return lossless;
}
V8TypedConstructorData *own_v8_constructor_data(
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    const char *class_name);
V8DirectTypedMethodData *get_v8_direct_method_data(
    uint32_t declaring_class_id,
    uint32_t method_id,
    JsBradgeTypedDirectObjectMethodThunk direct_required_object_thunk,
    JsBradgeTypedDirectObjectMethodThunk direct_destructive_thunk,
    JsBradgeTypedDisposalMode disposal_mode,
    int required_argument_count,
    int argument_count,
    bool is_vararg,
    const JsBradgeNativeMethodSpec *native_spec,
    bool container_transaction);
V8DirectTypedMethodDispatchData *get_v8_direct_method_dispatch_data(uint32_t class_id, const char *js_name);
bool add_v8_direct_method_candidate(
    V8DirectTypedMethodDispatchData *dispatch,
    V8DirectTypedMethodData *method);
V8DirectTypedPropertyData *get_v8_direct_property_data(
    uint32_t class_id,
    uint32_t property_id,
    JsBradgeTypedScalarKind scalar_kind,
    JsBradgeTypedScalarPropertyGetter scalar_getter,
    JsBradgeTypedScalarPropertySetter scalar_setter,
    JsBradgeTypedFlatValueKind flat_value_kind,
    JsBradgeTypedFlatPropertyGetter flat_getter,
    JsBradgeTypedFlatPropertySetter flat_setter,
    JsBradgeTypedNativeVariantPropertyGetter native_variant_getter,
    JsBradgeTypedNativeVariantPropertySetter native_variant_setter);
V8DirectTypedPropertyDispatchData *get_v8_direct_property_dispatch_data(uint32_t class_id, const char *js_name);
void add_v8_direct_property_candidate(
    V8DirectTypedPropertyDispatchData *dispatch,
    V8DirectTypedPropertyData *property);
V8DirectTypedSignalData *get_v8_direct_signal_data(uint32_t signal_id);
bool v8_direct_signal_connection_cache_hit(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token = 0);
bool find_v8_direct_signal_connection_identity(
    v8::Isolate *isolate,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token,
    std::shared_ptr<V8DirectSignalCallableOwner> &out_callable_owner);
void remember_v8_direct_signal_connection(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token = 0,
    const std::shared_ptr<V8DirectSignalCallableOwner> &callable_owner = nullptr,
    uint32_t native_signal_id = 0);
void forget_v8_direct_signal_connection(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token = 0);
void clear_v8_direct_signal_connection_cache_for_registry(JsBradgeTypedBindingRegistry *registry);
v8::MaybeLocal<v8::ObjectTemplate> create_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id);
v8::MaybeLocal<v8::ObjectTemplate> create_v8_typed_namespace_template(v8::Isolate *isolate);
v8::MaybeLocal<v8::ObjectTemplate> make_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id);
v8::Local<v8::Value> make_v8_typed_godot_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false,
    Object *native_ptr = nullptr,
    bool owns_native_object = false);
v8::Local<v8::Value> materialize_v8_typed_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle = false,
    Object *native_ptr = nullptr,
    bool owns_native_object = false,
    bool identity_already_checked = false);
v8::Local<v8::Value> materialize_v8_engine_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    JsBradgeEngineObjectV1 engine_object);
JsBradgeTypedError validate_v8_typed_object(
    V8TypedGodotObjectOpaque *opaque,
    Object *&out_object);
bool ensure_v8_typed_object_handle(V8TypedGodotObjectOpaque *opaque);
V8NativeVariantWrapperState *find_native_variant_wrapper_state(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  return arena != nullptr && arena->native_variant_state() != nullptr &&
      registry != nullptr
      ? arena->native_variant_state()
      : nullptr;
}

v8::Local<v8::Value> make_v8_native_variant_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Variant &value,
    V8VariantMaterializationScope *materialization_scope = nullptr) {
  v8::Local<v8::Value> existing;
  if (materialization_scope != nullptr &&
      materialization_scope->lookup(value, existing)) {
    return existing;
  }
  V8NativeVariantWrapperState *state =
      find_native_variant_wrapper_state(isolate, registry);
  if (state == nullptr) {
    throw_typed_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Native Variant wrapper state is unavailable for this runtime.");
    return v8::Undefined(isolate);
  }
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state,
          isolate,
          context,
          registry,
          value).ToLocal(&wrapper)) {
    return v8::Undefined(isolate);
  }
  if (materialization_scope != nullptr) {
    materialization_scope->remember(value, wrapper);
  }
  return wrapper;
}

v8::Local<v8::Value> variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Variant &value,
    V8VariantMaterializationScope *materialization_scope = nullptr);
bool v8_value_to_variant_slow_path(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value);
bool v8_value_to_variant_with_context(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value,
    V8VariantInputConversionContext &conversion_context);
v8::Local<v8::String> make_v8_ascii_string(v8::Isolate *isolate, const char *value) {
  return v8::String::NewFromUtf8(isolate, value, v8::NewStringType::kInternalized).ToLocalChecked();
}

v8::Local<v8::Object> make_v8_tagged_string_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const char *godot_type,
    const String &value) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  object->Set(
      context,
      make_v8_ascii_string(isolate, "__godotType"),
      make_v8_ascii_string(isolate, godot_type)).Check();
  object->Set(
      context,
      make_v8_ascii_string(isolate, "value"),
      make_v8_string(isolate, value)).Check();
  return object;
}

const char *generated_typed_class_name(uint32_t class_id) {
  struct LookupContext {
    uint32_t class_id = 0;
    const char *name = nullptr;
  };
  LookupContext context{class_id, nullptr};
  visit_generated_godot_typed_classes(
      [](const JsBradgeGeneratedTypedClassInfo &info, void *user_data) {
        LookupContext *context = static_cast<LookupContext *>(user_data);
        if (context != nullptr && context->name == nullptr && info.class_id == context->class_id) {
          context->name = info.name;
        }
      },
      &context);
  return context.name;
}

bool generated_typed_class_inherits(uint32_t class_id, uint32_t ancestor_class_id) {
  if (ancestor_class_id == 0 || class_id == ancestor_class_id) {
    return true;
  }
  if (class_id == 0) {
    return true;
  }

  const int generated_compatibility =
      generated_godot_typed_class_compatibility(class_id, ancestor_class_id);
  if (generated_compatibility >= 0) {
    return generated_compatibility == 1;
  }

  const char *class_name = generated_typed_class_name(class_id);
  const char *ancestor_name = generated_typed_class_name(ancestor_class_id);
  if (class_name == nullptr || ancestor_name == nullptr) {
    return false;
  }
  return ClassDB::is_parent_class(StringName(class_name), StringName(ancestor_name));
}

bool collect_generated_typed_class_chain(
    uint32_t class_id,
    std::vector<uint32_t> &out_chain) {
  out_chain.clear();
  if (generated_godot_typed_class_compatibility(class_id, class_id) < 0) {
    return false;
  }
  uint32_t cursor = class_id;
  while (cursor != 0) {
    out_chain.push_back(cursor);
    if (out_chain.size() > 64) {
      out_chain.clear();
      return false;
    }
    cursor = generated_godot_typed_parent_class_id(cursor);
  }
  std::reverse(out_chain.begin(), out_chain.end());
  return true;
}

void visit_v8_generated_typed_methods(
    uint32_t class_id,
    JsBradgeGeneratedTypedMethodVisitor visitor,
    void *user_data) {
  std::vector<uint32_t> class_chain;
  if (!collect_generated_typed_class_chain(class_id, class_chain)) {
    visit_generated_godot_typed_methods(visitor, user_data);
    return;
  }
  for (const uint32_t declaring_class_id : class_chain) {
    visit_generated_godot_typed_methods_for_class(
        declaring_class_id, visitor, user_data);
  }
}

void visit_v8_generated_typed_properties(
    uint32_t class_id,
    JsBradgeGeneratedTypedPropertyVisitor visitor,
    void *user_data) {
  std::vector<uint32_t> class_chain;
  if (!collect_generated_typed_class_chain(class_id, class_chain)) {
    visit_generated_godot_typed_properties(visitor, user_data);
    return;
  }
  for (const uint32_t declaring_class_id : class_chain) {
    visit_generated_godot_typed_properties_for_class(
        declaring_class_id, visitor, user_data);
  }
}

void visit_v8_generated_typed_signals(
    uint32_t class_id,
    JsBradgeGeneratedTypedSignalVisitor visitor,
    void *user_data) {
  std::vector<uint32_t> class_chain;
  if (!collect_generated_typed_class_chain(class_id, class_chain)) {
    visit_generated_godot_typed_signals(visitor, user_data);
    return;
  }
  for (const uint32_t declaring_class_id : class_chain) {
    visit_generated_godot_typed_signals_for_class(
        declaring_class_id, visitor, user_data);
  }
}

std::string property_method_alias_name(const char *prefix, const char *property_name) {
  std::string result(prefix == nullptr ? "" : prefix);
  if (property_name == nullptr || property_name[0] == '\0') {
    return result;
  }
  unsigned char first = static_cast<unsigned char>(property_name[0]);
  result.push_back(static_cast<char>(std::toupper(first)));
  result.append(property_name + 1);
  return result;
}

v8::Local<v8::String> cached_v8_name(
    v8::Isolate *isolate,
    V8CachedName slot,
    const char *value) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  return arena == nullptr
      ? make_v8_ascii_string(isolate, value)
      : arena->cached_name(slot, value);
}

v8::Local<v8::String> cached_v8_name_x(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::X, "x");
}

v8::Local<v8::String> cached_v8_name_y(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::Y, "y");
}

v8::Local<v8::String> cached_v8_name_z(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::Z, "z");
}

v8::Local<v8::String> cached_v8_name_w(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::W, "w");
}

v8::Local<v8::String> cached_v8_name_r(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::R, "r");
}

v8::Local<v8::String> cached_v8_name_g(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::G, "g");
}

v8::Local<v8::String> cached_v8_name_b(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::B, "b");
}

v8::Local<v8::String> cached_v8_name_a(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::A, "a");
}

v8::Local<v8::String> cached_v8_name_godot_type(v8::Isolate *isolate) {
  return cached_v8_name(isolate, V8CachedName::GODOT_TYPE, "__godotType");
}

v8::Local<v8::String> cached_v8_type_name(
    v8::Isolate *isolate,
    V8CachedName slot,
    const char *type) {
  return cached_v8_name(isolate, slot, type);
}

bool ensure_v8_typed_array_intrinsics(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (arena == nullptr) return false;
  if (!arena->typed_array_values().IsEmpty()) return true;

  v8::TryCatch try_catch(isolate);
  v8::Local<v8::Value> constructor_value;
  v8::Local<v8::Value> concrete_prototype_value;
  v8::Local<v8::Value> values_value;
  if (!context->Global()
           ->Get(context, make_v8_ascii_string(isolate, "Uint8Array"))
           .ToLocal(&constructor_value) ||
      !constructor_value->IsObject() ||
      !constructor_value.As<v8::Object>()
           ->Get(context, make_v8_ascii_string(isolate, "prototype"))
           .ToLocal(&concrete_prototype_value) ||
      !concrete_prototype_value->IsObject()) {
    try_catch.Reset();
    return false;
  }
  v8::Local<v8::Value> typed_array_prototype_value =
      concrete_prototype_value.As<v8::Object>()->GetPrototype();
  if (typed_array_prototype_value.IsEmpty() ||
      !typed_array_prototype_value->IsObject() ||
      !typed_array_prototype_value.As<v8::Object>()
           ->Get(context, make_v8_ascii_string(isolate, "values"))
           .ToLocal(&values_value) ||
      !values_value->IsFunction()) {
    try_catch.Reset();
    return false;
  }

  arena->cache_typed_array_values(values_value.As<v8::Function>());
  return true;
}

bool validate_v8_typed_array_bounds(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::TypedArray> view) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  v8::Local<v8::Function> values = arena == nullptr
      ? v8::Local<v8::Function>()
      : arena->typed_array_values();
  if (values.IsEmpty()) return false;

  v8::TryCatch try_catch(isolate);
  v8::Local<v8::Value> iterator;
  if (!values->Call(context, view, 0, nullptr).ToLocal(&iterator)) {
    try_catch.Reset();
    return false;
  }
  return true;
}

String v8_value_to_godot(v8::Isolate *isolate, v8::Local<v8::Value> value) {
  if (value->IsString()) return read_v8_primitive_string(isolate, value.As<v8::String>());
  v8::String::Utf8Value text(isolate, value);
  return *text == nullptr ? String() : String::utf8(*text);
}

bool v8_value_to_string_name(
    v8::Isolate *isolate,
    v8::Local<v8::Value> value,
    StringName &out_value) {
  if (isolate == nullptr || value.IsEmpty() || !value->IsString()) return false;
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (arena != nullptr &&
      arena->string_name_from_v8(value.As<v8::String>(), out_value)) {
    return true;
  }
  v8::String::Utf8Value utf8(isolate, value);
  if (*utf8 == nullptr) return false;
  out_value = StringName(String::utf8(*utf8, utf8.length()));
  return true;
}

bool read_v8_number(v8::Local<v8::Context> context, v8::Local<v8::Value> value, double &out_value) {
  if (!value->IsNumber() && !value->IsObject()) {
    return false;
  }
  v8::Maybe<double> number = value->NumberValue(context);
  if (number.IsNothing()) {
    return false;
  }
  out_value = number.FromJust();
  return true;
}

struct V8FunctionCallableState {
  mutable std::mutex mutex;
  v8::Isolate *isolate = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  std::thread::id owner_thread;
  v8::Global<v8::Context> context;
  v8::Global<v8::Function> function;
  uint64_t identity_token = 0;
  std::atomic<uint32_t> active_wrapper_count{0};
  std::atomic<bool> callable_valid{false};
  bool cleanup_pending = false;
#if JSBRADGE_ENABLE_TEST_PROBES
  uint64_t owner_cleanup_count = 0;
#endif

  bool invalidate_on_owner_thread() {
    std::lock_guard<std::mutex> lock(mutex);
    callable_valid.store(false, std::memory_order_release);
    if (isolate == nullptr) {
      cleanup_pending = false;
      return true;
    }
    if (std::this_thread::get_id() != owner_thread) return false;
    function.Reset();
    context.Reset();
    isolate = nullptr;
    registry = nullptr;
    cleanup_pending = false;
#if JSBRADGE_ENABLE_TEST_PROBES
    owner_cleanup_count += 1;
#endif
    return true;
  }

  bool belongs_to(JsBradgeTypedBindingRegistry *target_registry) const {
    std::lock_guard<std::mutex> lock(mutex);
    return registry == target_registry;
  }
};

struct V8FunctionCallableCacheKey {
  v8::Isolate *isolate = nullptr;
  v8::Context *context = nullptr;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  uint64_t identity_token = 0;

  bool operator==(const V8FunctionCallableCacheKey &other) const {
    return isolate == other.isolate && context == other.context &&
        registry == other.registry &&
        identity_token == other.identity_token;
  }
};

struct V8FunctionCallableCacheKeyHash {
  size_t operator()(const V8FunctionCallableCacheKey &key) const {
    const size_t isolate_hash = std::hash<void *>()(key.isolate);
    const size_t context_hash = std::hash<void *>()(key.context);
    const size_t registry_hash = std::hash<void *>()(key.registry);
    const size_t token_hash = std::hash<uint64_t>()(key.identity_token);
    return isolate_hash ^ (context_hash + size_t(0x9e3779b9) +
        (isolate_hash << 6) + (isolate_hash >> 2)) ^
        (registry_hash + size_t(0x9e3779b9) +
        (context_hash << 6) + (context_hash >> 2)) ^
        (token_hash + size_t(0x9e3779b9) +
            (registry_hash << 6) + (registry_hash >> 2));
  }
};

std::unordered_map<
    V8FunctionCallableCacheKey,
    std::weak_ptr<V8FunctionCallableState>,
    V8FunctionCallableCacheKeyHash>
    g_v8_function_callable_state_cache;

bool get_or_assign_v8_function_callable_identity(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Function> function,
    uint64_t &out_identity_token) {
  out_identity_token = 0;
  if (isolate == nullptr || registry == nullptr || function.IsEmpty()) return false;
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  return arena != nullptr && arena->binding_registry() == registry &&
      arena->get_or_assign_function_identity(function, out_identity_token);
}

bool retain_v8_function_callable_wrapper(
    const std::shared_ptr<V8FunctionCallableState> &state) {
  if (state == nullptr) return false;
  std::lock_guard<std::mutex> state_lock(state->mutex);
  if (!state->callable_valid.load(std::memory_order_acquire) ||
      state->isolate == nullptr || state->registry == nullptr ||
      state->function.IsEmpty()) {
    return false;
  }
  state->active_wrapper_count.fetch_add(1, std::memory_order_relaxed);
  return true;
}

bool release_v8_function_callable_wrapper(
    const std::shared_ptr<V8FunctionCallableState> &state) {
  if (state == nullptr) return false;
  std::lock_guard<std::mutex> state_lock(state->mutex);
  const uint32_t active = state->active_wrapper_count.load(std::memory_order_relaxed);
  if (active == 0) return false;
  state->active_wrapper_count.store(active - 1, std::memory_order_relaxed);
  return active == 1;
}

std::shared_ptr<V8FunctionCallableState>
make_v8_function_callable_state_locked(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Function> function,
    uint64_t identity_token,
    bool cache_state) {
  if (isolate == nullptr || registry == nullptr || context.IsEmpty() ||
      function.IsEmpty() || identity_token == 0) {
    return nullptr;
  }
  const std::shared_ptr<V8FunctionCallableState> state =
      std::make_shared<V8FunctionCallableState>();
  state->isolate = isolate;
  state->registry = registry;
  state->owner_thread = std::this_thread::get_id();
  state->identity_token = identity_token;
  state->context.Reset(isolate, context);
  state->function.Reset(isolate, function);
  state->active_wrapper_count.store(1, std::memory_order_relaxed);
  state->callable_valid.store(true, std::memory_order_release);
  g_v8_function_callable_states.push_back(state);
  if (cache_state) {
    g_v8_function_callable_state_cache.insert_or_assign(
        V8FunctionCallableCacheKey{
            isolate, *context, registry, identity_token},
        state);
  }
  return state;
}

void prune_v8_function_callable_state_cache_locked() {
  for (auto iterator = g_v8_function_callable_state_cache.begin();
       iterator != g_v8_function_callable_state_cache.end();) {
    const std::shared_ptr<V8FunctionCallableState> state = iterator->second.lock();
    if (state == nullptr) {
      iterator = g_v8_function_callable_state_cache.erase(iterator);
      continue;
    }
    bool erase = false;
    {
      std::lock_guard<std::mutex> state_lock(state->mutex);
      erase = !state->callable_valid.load(std::memory_order_acquire) ||
          state->isolate != iterator->first.isolate ||
          state->registry != iterator->first.registry ||
          state->identity_token != iterator->first.identity_token ||
          state->function.IsEmpty();
    }
    if (erase) {
      iterator = g_v8_function_callable_state_cache.erase(iterator);
    } else {
      ++iterator;
    }
  }
}

std::shared_ptr<V8FunctionCallableState>
acquire_v8_function_callable_state(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Function> function,
    uint64_t identity_token) {
  if (isolate == nullptr || registry == nullptr || context.IsEmpty() ||
      function.IsEmpty() || identity_token == 0) {
    return nullptr;
  }
  std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
  prune_v8_function_callable_state_cache_locked();
  const V8FunctionCallableCacheKey key{
      isolate, *context, registry, identity_token};
  const auto iterator = g_v8_function_callable_state_cache.find(key);
  if (iterator != g_v8_function_callable_state_cache.end()) {
    const std::shared_ptr<V8FunctionCallableState> state = iterator->second.lock();
    if (state != nullptr) {
      std::lock_guard<std::mutex> state_lock(state->mutex);
      if (state->callable_valid.load(std::memory_order_acquire) &&
          state->isolate == isolate && state->registry == registry &&
          state->identity_token == identity_token &&
          !state->function.IsEmpty() &&
          state->function.Get(isolate)->StrictEquals(function)) {
        state->active_wrapper_count.fetch_add(1, std::memory_order_relaxed);
        return state;
      }
    }
    g_v8_function_callable_state_cache.erase(iterator);
  }
  return make_v8_function_callable_state_locked(
      isolate, context, registry, function, identity_token, true);
}

void defer_v8_function_callable_cleanup(
    const std::shared_ptr<V8FunctionCallableState> &state) {
  if (state == nullptr) return;
  std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
  std::lock_guard<std::mutex> state_lock(state->mutex);
  state->callable_valid.store(false, std::memory_order_release);
  if (state->isolate == nullptr || state->registry == nullptr ||
      state->cleanup_pending) {
    return;
  }
  state->cleanup_pending = true;
  g_v8_function_callable_pending_cleanup.push_back(state);
}

void prune_v8_function_callable_states() {
  std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
  prune_v8_function_callable_state_cache_locked();
  g_v8_function_callable_states.erase(
      std::remove_if(
          g_v8_function_callable_states.begin(),
          g_v8_function_callable_states.end(),
          [](const std::weak_ptr<V8FunctionCallableState> &weak_state) {
            return weak_state.expired();
          }),
      g_v8_function_callable_states.end());
}

#if JSBRADGE_ENABLE_TEST_PROBES
size_t count_live_v8_function_callable_states(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Function> function) {
  size_t count = 0;
  std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
  for (auto iterator = g_v8_function_callable_states.begin();
       iterator != g_v8_function_callable_states.end();) {
    std::shared_ptr<V8FunctionCallableState> state = iterator->lock();
    if (state == nullptr) {
      iterator = g_v8_function_callable_states.erase(iterator);
      continue;
    }
    std::lock_guard<std::mutex> state_lock(state->mutex);
    if (state->callable_valid.load(std::memory_order_acquire) &&
        state->isolate == isolate &&
        state->registry == registry && !state->function.IsEmpty() &&
        state->function.Get(isolate)->StrictEquals(function)) {
      count += 1;
    }
    ++iterator;
  }
  return count;
}

std::shared_ptr<V8FunctionCallableState> find_live_v8_function_callable_state(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Function> function) {
  std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
  for (const std::weak_ptr<V8FunctionCallableState> &weak_state :
       g_v8_function_callable_states) {
    const std::shared_ptr<V8FunctionCallableState> state = weak_state.lock();
    if (state == nullptr) continue;
    std::lock_guard<std::mutex> state_lock(state->mutex);
    if (state->callable_valid.load(std::memory_order_acquire) &&
        state->isolate == isolate &&
        state->registry == registry && !state->function.IsEmpty() &&
        state->function.Get(isolate)->StrictEquals(function)) {
      return state;
    }
  }
  return nullptr;
}
#endif

bool drain_v8_function_callable_cleanup_internal(
    JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) return true;
  std::vector<std::shared_ptr<V8FunctionCallableState>> pending;
  {
    std::lock_guard<std::mutex> lock(g_v8_function_callable_mutex);
    g_v8_function_callable_pending_cleanup.erase(
        std::remove_if(
            g_v8_function_callable_pending_cleanup.begin(),
            g_v8_function_callable_pending_cleanup.end(),
            [&](const std::shared_ptr<V8FunctionCallableState> &state) {
              if (state == nullptr) return false;
              std::lock_guard<std::mutex> state_lock(state->mutex);
              if (state->registry != registry) return false;
              state->cleanup_pending = false;
              pending.push_back(state);
              return true;
            }),
        g_v8_function_callable_pending_cleanup.end());
  }
  bool all_drained = true;
  for (const std::shared_ptr<V8FunctionCallableState> &state : pending) {
    if (!state->invalidate_on_owner_thread()) {
      defer_v8_function_callable_cleanup(state);
      all_drained = false;
    }
  }
  pending.clear();
  prune_v8_function_callable_states();
  return all_drained;
}

void invalidate_v8_function_callables(JsBradgeTypedBindingRegistry *registry) {
  drain_v8_function_callable_cleanup_internal(registry);
  std::vector<std::shared_ptr<V8FunctionCallableState>> deferred;
  {
    std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
    for (auto iterator = g_v8_function_callable_state_cache.begin();
         iterator != g_v8_function_callable_state_cache.end();) {
      const std::shared_ptr<V8FunctionCallableState> state = iterator->second.lock();
      bool matches_registry = state == nullptr;
      if (state != nullptr) {
        std::lock_guard<std::mutex> state_lock(state->mutex);
        matches_registry = state->registry == registry;
      }
      if (matches_registry) {
        iterator = g_v8_function_callable_state_cache.erase(iterator);
      } else {
        ++iterator;
      }
    }
    g_v8_function_callable_states.erase(
        std::remove_if(
            g_v8_function_callable_states.begin(),
            g_v8_function_callable_states.end(),
            [&deferred, registry](const std::weak_ptr<V8FunctionCallableState> &weak_state) {
              std::shared_ptr<V8FunctionCallableState> state = weak_state.lock();
              if (state == nullptr) return true;
              bool matches_registry = false;
              {
                std::lock_guard<std::mutex> state_lock(state->mutex);
                matches_registry = state->registry == registry;
              }
              if (matches_registry && !state->invalidate_on_owner_thread()) {
                deferred.push_back(state);
              }
              return matches_registry;
            }),
        g_v8_function_callable_states.end());
  }
  for (const std::shared_ptr<V8FunctionCallableState> &state : deferred) {
    defer_v8_function_callable_cleanup(state);
  }
}

bool dispose_v8_function_callables_internal(
    JsBradgeTypedBindingRegistry *registry) {
  if (registry == nullptr) return true;
  invalidate_v8_function_callables(registry);
  if (!drain_v8_function_callable_cleanup_internal(registry)) return false;

  std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
  for (const std::shared_ptr<V8FunctionCallableState> &state :
       g_v8_function_callable_pending_cleanup) {
    if (state == nullptr) continue;
    std::lock_guard<std::mutex> state_lock(state->mutex);
    if (state->registry == registry) return false;
  }
  for (const std::weak_ptr<V8FunctionCallableState> &weak_state :
       g_v8_function_callable_states) {
    const std::shared_ptr<V8FunctionCallableState> state = weak_state.lock();
    if (state == nullptr) continue;
    std::lock_guard<std::mutex> state_lock(state->mutex);
    if (state->registry == registry) return false;
  }
  return true;
}

class V8JsFunctionCallable : public CallableCustom {
public:
  V8JsFunctionCallable(
      v8::Isolate *p_isolate,
      v8::Local<v8::Context> p_context,
      JsBradgeTypedBindingRegistry *p_registry,
      v8::Local<v8::Function> p_function,
      uint64_t p_identity_token,
      const std::shared_ptr<V8DirectSignalCallableOwner> &p_signal_owner = nullptr,
      const std::shared_ptr<V8FunctionCallableState> &p_state = nullptr,
      bool p_state_retained = false)
      : state(p_state), signal_owner(p_signal_owner) {
    bool owner_retained = false;
    if (state == nullptr) {
      if (signal_owner != nullptr && !signal_owner->retain_owner()) {
        signal_owner.reset();
        return;
      }
      owner_retained = signal_owner != nullptr;
      std::lock_guard<std::mutex> lock(g_v8_function_callable_mutex);
      state = make_v8_function_callable_state_locked(
          p_isolate,
          p_context,
          p_registry,
          p_function,
          p_identity_token,
          false);
      if (state == nullptr) {
        if (owner_retained) signal_owner->release_owner();
        signal_owner.reset();
        return;
      }
    } else if (!p_state_retained && !retain_v8_function_callable_wrapper(state)) {
      state.reset();
      return;
    }
    if (signal_owner != nullptr && !owner_retained &&
        !signal_owner->retain_owner()) {
      if (release_v8_function_callable_wrapper(state)) {
        if (!state->invalidate_on_owner_thread()) {
          defer_v8_function_callable_cleanup(state);
        }
      }
      signal_owner.reset();
      return;
    }
  }

  ~V8JsFunctionCallable() override {
    if (release_v8_function_callable_wrapper(state)) {
      if (!state->invalidate_on_owner_thread()) {
#if JSBRADGE_ENABLE_TEST_PROBES
        if (g_v8_function_callable_pause_before_defer.load(
                std::memory_order_acquire) == state.get()) {
          g_v8_function_callable_pause_reached.store(
              true, std::memory_order_release);
          while (!g_v8_function_callable_pause_resume.load(
              std::memory_order_acquire)) {
            std::this_thread::yield();
          }
        }
#endif
        defer_v8_function_callable_cleanup(state);
      }
    }
    if (signal_owner != nullptr) signal_owner->release_owner();
  }

#if JSBRADGE_ENABLE_TEST_PROBES
  std::shared_ptr<V8FunctionCallableState> state_for_test() const {
    return state;
  }
#endif

  uint32_t hash() const override {
    const uint64_t token = state->identity_token;
    return uint32_t(token ^ (token >> 32));
  }

  String get_as_text() const override {
    return "JsBradge V8 JS Function Callable";
  }

  CompareEqualFunc get_compare_equal_func() const override {
    return compare_function_identity;
  }

  CompareLessFunc get_compare_less_func() const override {
    return compare_function_less;
  }

  ObjectID get_object() const override {
    return ObjectID();
  }

  bool is_valid() const override {
    V8FunctionCallableState *callable_state = state.get();
    const bool result = callable_state != nullptr &&
        callable_state->callable_valid.load(std::memory_order_acquire);
    return result;
  }

  bool materialize_function(
      v8::Isolate *p_isolate,
      JsBradgeTypedBindingRegistry *p_registry,
      v8::Local<v8::Function> &out_function) const {
    out_function.Clear();
    const std::shared_ptr<V8FunctionCallableState> retained_state = state;
    std::lock_guard<std::mutex> state_lock(retained_state->mutex);
    if (!retained_state->callable_valid.load(std::memory_order_acquire) ||
        retained_state->isolate != p_isolate ||
        retained_state->registry != p_registry ||
        retained_state->owner_thread != std::this_thread::get_id() ||
        retained_state->function.IsEmpty()) {
      return false;
    }
    out_function = retained_state->function.Get(p_isolate);
    return !out_function.IsEmpty();
  }

  void call(
      const Variant **p_arguments,
      int p_argcount,
      Variant &r_return_value,
      GDExtensionCallError &r_call_error) const override {
    r_call_error.error = GDEXTENSION_CALL_OK;
    r_call_error.argument = 0;
    r_call_error.expected = 0;
    r_return_value = Variant();

    V8FunctionCallableState *callable_state = state.get();
    if (callable_state == nullptr ||
        std::this_thread::get_id() != callable_state->owner_thread ||
        !callable_state->callable_valid.load(std::memory_order_acquire)) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }

    v8::Isolate *isolate = callable_state->isolate;
    JsBradgeTypedBindingRegistry *registry = callable_state->registry;
    if (isolate == nullptr || registry == nullptr) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
      return;
    }
    const bool discard_return_value = signal_owner != nullptr;
    bool call_succeeded = false;
    bool used_current_context = false;
    if (v8::Isolate::GetCurrent() == isolate && isolate->InContext()) {
      v8::Local<v8::Context> current_context = isolate->GetCurrentContext();
      v8::Local<v8::Context> callable_context = callable_state->context.Get(isolate);
      if (!current_context.IsEmpty() && !callable_context.IsEmpty() &&
          current_context == callable_context &&
          !callable_state->function.IsEmpty()) {
        v8::HandleScope handle_scope(isolate);
        used_current_context = true;
        call_succeeded = invoke_function(
            isolate,
            current_context,
            registry,
            callable_state->function.Get(isolate),
            p_arguments,
            p_argcount,
            discard_return_value,
            r_return_value
        );
      }
    }
    if (!used_current_context) {
      std::unique_lock<std::mutex> state_lock(callable_state->mutex);
      if (!callable_state->callable_valid.load(std::memory_order_acquire) ||
          callable_state->isolate != isolate ||
          callable_state->registry != registry ||
          callable_state->function.IsEmpty() ||
          callable_state->context.IsEmpty()) {
        r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
        return;
      }
      v8::Isolate::Scope isolate_scope(isolate);
      v8::HandleScope handle_scope(isolate);
      v8::Local<v8::Context> local_context = callable_state->context.Get(isolate);
      v8::Local<v8::Function> local_function = callable_state->function.Get(isolate);
      state_lock.unlock();
      v8::Context::Scope context_scope(local_context);
      call_succeeded = invoke_function(
          isolate,
          local_context,
          registry,
          local_function,
          p_arguments,
          p_argcount,
          discard_return_value,
          r_return_value
      );
    }
    if (!call_succeeded) {
      r_call_error.error = GDEXTENSION_CALL_ERROR_INVALID_METHOD;
    }
  }

private:
  static bool invoke_function(
      v8::Isolate *isolate,
      v8::Local<v8::Context> context,
      JsBradgeTypedBindingRegistry *registry,
      v8::Local<v8::Function> function,
      const Variant **arguments,
      int argument_count,
      bool discard_return_value,
      Variant &return_value
  ) {
    if (isolate == nullptr || context.IsEmpty() || function.IsEmpty() ||
        argument_count < 0) {
      return false;
    }
    std::array<v8::Local<v8::Value>, JSBRADGE_TYPED_MAX_ARGS> stack_argv;
    std::vector<v8::Local<v8::Value>> overflow_argv;
    v8::Local<v8::Value> *argv = nullptr;
    if (argument_count <= JSBRADGE_TYPED_MAX_ARGS) {
      argv = argument_count == 0 ? nullptr : stack_argv.data();
    } else {
      overflow_argv.resize(size_t(argument_count));
      argv = overflow_argv.data();
    }
    for (int index = 0; index < argument_count; index += 1) {
      if (arguments == nullptr || arguments[index] == nullptr) {
        argv[index] = v8::Null(isolate);
      } else {
        argv[index] = variant_to_v8_value(
            isolate, context, registry, *arguments[index]);
      }
    }
    v8::TryCatch try_catch(isolate);
    v8::Local<v8::Value> result;
    const bool succeeded = function
        ->Call(
            context,
            context->Global(),
            argument_count,
            argv)
        .ToLocal(&result);
    if (succeeded && !discard_return_value) {
      Variant converted_result;
      if (v8_value_to_variant_slow_path(
              isolate, context, registry, result, converted_result)) {
        return_value = converted_result;
      }
    }
    return succeeded;
  }

  static bool compare_function_identity(
      const CallableCustom *left,
      const CallableCustom *right) {
    const auto *left_callable = static_cast<const V8JsFunctionCallable *>(left);
    const auto *right_callable = static_cast<const V8JsFunctionCallable *>(right);
    return left_callable->state->identity_token != 0 &&
        left_callable->state->identity_token ==
            right_callable->state->identity_token;
  }

  static bool compare_function_less(
      const CallableCustom *left,
      const CallableCustom *right) {
    const auto *left_callable = static_cast<const V8JsFunctionCallable *>(left);
    const auto *right_callable = static_cast<const V8JsFunctionCallable *>(right);
    return left_callable->state->identity_token <
        right_callable->state->identity_token;
  }

  std::shared_ptr<V8FunctionCallableState> state;
  std::shared_ptr<V8DirectSignalCallableOwner> signal_owner;
};

Callable make_v8_function_callable(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Function> function,
    uint64_t identity_token = 0,
    const std::shared_ptr<V8DirectSignalCallableOwner> &signal_owner = nullptr) {
  if (identity_token == 0 &&
      !get_or_assign_v8_function_callable_identity(
          isolate,
          registry,
          function,
          identity_token)) {
    return Callable();
  }
  const std::shared_ptr<V8FunctionCallableState> state =
      acquire_v8_function_callable_state(
          isolate,
          context,
          registry,
          function,
          identity_token);
  if (state == nullptr) return Callable();
  return Callable(memnew(V8JsFunctionCallable(
      isolate,
      context,
      registry,
      function,
      identity_token,
      signal_owner,
      state,
      true)));
}

v8::Local<v8::Value> make_v8_callable_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Callable &callable,
    V8VariantMaterializationScope *materialization_scope = nullptr) {
  if (callable.is_null()) return v8::Null(isolate);

  CallableCustom *custom = callable.get_custom();
  V8JsFunctionCallable *function_callable =
      dynamic_cast<V8JsFunctionCallable *>(custom);
  if (function_callable != nullptr) {
    v8::Local<v8::Function> function;
    if (function_callable->materialize_function(
            isolate, registry, function)) {
      return function;
    }
  }

  return make_v8_native_variant_value(
      isolate,
      context,
      registry,
      Variant(callable),
      materialization_scope);
}

JsBradgeTypedCallResult dispatch_v8_direct_signal_lifecycle(
    void *user_data,
    V8DirectSignalLifecycleOperation operation,
    const V8DirectSignalLifecycleRequest &request) {
  const auto fail = [](JsBradgeTypedError error,
                       const String &message) -> JsBradgeTypedCallResult {
    JsBradgeTypedCallResult result;
    result.error = error;
    result.message = message;
    return result;
  };
  JsBradgeTypedBindingRegistry *registry =
      static_cast<JsBradgeTypedBindingRegistry *>(user_data);
  if (registry == nullptr || request.registry != registry ||
      request.record == nullptr || request.record->opaque.registry != registry ||
      request.record->opaque.runtime_id != request.runtime_id ||
      request.record->opaque.generation != request.generation ||
      request.record->opaque.object_id != request.object_id ||
      request.record->opaque.class_id != request.class_id ||
      request.record->opaque.native_ptr == nullptr || request.signal_id == 0) {
    return fail(
        JsBradgeTypedError::JSB_OBJECT_DISPOSED,
        "Typed signal lifecycle receiver changed before dispatch.");
  }

  JsBradgeTypedValue callback_value;
  Callable temporary_callable;
  if (!request.callback_function.IsEmpty()) {
    v8::Isolate *isolate = v8::Isolate::GetCurrent();
    if (isolate == nullptr || request.identity_token == 0 ||
        request.callable_owner == nullptr) {
      return fail(
          JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
          "Typed signal lifecycle function callback is unavailable.");
    }
    const v8::Local<v8::Context> context = isolate->GetCurrentContext();
    if (context.IsEmpty()) {
      return fail(
          JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
          "Typed signal lifecycle V8 context is unavailable.");
    }
    temporary_callable = make_v8_function_callable(
        isolate,
        context,
        registry,
        request.callback_function,
        request.identity_token,
        request.callable_owner);
    if (!temporary_callable.is_valid()) {
      return fail(
          JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
          "Typed signal lifecycle Callable materialization failed.");
    }
    callback_value = JsBradgeTypedValueCodec::encode_variant(
        Variant(temporary_callable));
  } else {
    if (request.callback_id.empty()) {
      return fail(
          JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
          "Typed signal lifecycle callback id is empty.");
    }
    callback_value = JsBradgeTypedValueCodec::encode_string(
        String::utf8(request.callback_id.c_str()));
  }

  JsBradgeValidatedObjectCall validated;
  validated.registry = registry;
  validated.receiver.native_ptr = request.record->opaque.native_ptr;
  validated.receiver.class_id = request.class_id;
  validated.receiver.resolved = true;
  validated.receiver.engine_object_ptr =
      request.record->opaque.engine_object_ptr;
  validated.receiver.native_ptr_slot = &request.record->opaque.native_ptr;
  switch (operation) {
    case V8DirectSignalLifecycleOperation::QUERY_CONNECTED:
      return registry->call_typed_signal_is_connected_validated(
          request.class_id,
          request.signal_id,
          validated,
          &callback_value,
          1);
    case V8DirectSignalLifecycleOperation::CONNECT:
      return registry->call_typed_signal_connect_validated(
          request.class_id,
          request.signal_id,
          validated,
          &callback_value,
          1);
    case V8DirectSignalLifecycleOperation::DISCONNECT:
      return registry->call_typed_signal_disconnect_validated(
          request.class_id,
          request.signal_id,
          validated,
          &callback_value,
          1);
  }
  return fail(
      JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
      "Typed signal lifecycle operation is unsupported.");
}

bool v8_object_has_internal_typed_object(
    v8::Local<v8::Object> object,
    JsBradgeTypedBindingRegistry *registry,
    V8TypedGodotObjectOpaque *&out_typed_object) {
  out_typed_object = nullptr;
  V8TypedObjectRecord *record = decode_v8_typed_object_receiver(v8::Isolate::GetCurrent(), object);
  if (record == nullptr || record->opaque.registry != registry) return false;
  out_typed_object = &record->opaque;
  return true;
}

bool v8_typed_object_to_variant(
    V8TypedGodotObjectOpaque *typed_object,
    JsBradgeTypedBindingRegistry *registry,
    Variant &out_value) {
  Object *object = nullptr;
  if (typed_object == nullptr || typed_object->registry != registry ||
      validate_v8_typed_object(typed_object, object) != JsBradgeTypedError::OK ||
      object == nullptr) return false;
  out_value = Variant(object);
  return true;
}

bool read_v8_string_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    String &out_value) {
  v8::Local<v8::Value> value;
  if (!object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) ||
      !value->IsString()) {
    return false;
  }
  out_value = v8_value_to_godot(isolate, value);
  return true;
}

bool read_v8_int_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    int64_t &out_value) {
  v8::Local<v8::Value> value;
  if (!object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) ||
      !value->IsNumber()) {
    return false;
  }
  out_value = int64_t(value->IntegerValue(context).FromMaybe(0));
  return true;
}

bool read_v8_int_property(
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    v8::Local<v8::Name> name,
    int64_t &out_value) {
  v8::Local<v8::Value> value;
  if (!object->Get(context, name).ToLocal(&value) || !value->IsNumber()) {
    return false;
  }
  out_value = int64_t(value->IntegerValue(context).FromMaybe(0));
  return true;
}

bool read_v8_number_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    double &out_value) {
  v8::Local<v8::Value> value;
  return object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) &&
      read_v8_number(context, value, out_value);
}

bool read_v8_number_property(
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    v8::Local<v8::Name> name,
    double &out_value) {
  v8::Local<v8::Value> value;
  return object->Get(context, name).ToLocal(&value) &&
      read_v8_number(context, value, out_value);
}

bool has_exact_v8_godot_type(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    V8CachedName type_slot,
    const char *type) {
  v8::Local<v8::Value> value;
  return object
          ->Get(context, cached_v8_name_godot_type(isolate))
          .ToLocal(&value) &&
      value->IsString() &&
      value->StrictEquals(cached_v8_type_name(isolate, type_slot, type));
}

bool read_v8_object_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    v8::Local<v8::Object> &out_value) {
  v8::Local<v8::Value> value;
  if (!object->Get(context, make_v8_ascii_string(isolate, name)).ToLocal(&value) ||
      !value->IsObject()) {
    return false;
  }
  out_value = value.As<v8::Object>();
  return true;
}

bool read_v8_vector2_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector2 &out_value) {
  double x = 0.0;
  double y = 0.0;
  if (!read_v8_number_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_number_property(context, object, cached_v8_name_y(isolate), y) ||
      !std::isfinite(x) || !std::isfinite(y)) {
    return false;
  }
  out_value = Vector2(real_t(x), real_t(y));
  return std::isfinite(double(out_value.x)) &&
      std::isfinite(double(out_value.y));
}

bool read_v8_vector2i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector2i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  if (!read_v8_int_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_int_property(context, object, cached_v8_name_y(isolate), y)) {
    return false;
  }
  out_value = Vector2i(int32_t(x), int32_t(y));
  return true;
}

bool read_v8_vector3_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector3 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_v8_number_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_number_property(context, object, cached_v8_name_y(isolate), y) ||
      !read_v8_number_property(context, object, cached_v8_name_z(isolate), z) ||
      !std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z)) {
    return false;
  }
  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return std::isfinite(double(out_value.x)) &&
      std::isfinite(double(out_value.y)) &&
      std::isfinite(double(out_value.z));
}

bool read_v8_vector3i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector3i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  if (!read_v8_int_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_int_property(context, object, cached_v8_name_y(isolate), y) ||
      !read_v8_int_property(context, object, cached_v8_name_z(isolate), z)) {
    return false;
  }
  out_value = Vector3i(int32_t(x), int32_t(y), int32_t(z));
  return true;
}

bool read_v8_color_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Color &out_value) {
  double r = 0.0;
  double g = 0.0;
  double b = 0.0;
  double a = 1.0;
  if (!read_v8_number_property(context, object, cached_v8_name_r(isolate), r) ||
      !read_v8_number_property(context, object, cached_v8_name_g(isolate), g) ||
      !read_v8_number_property(context, object, cached_v8_name_b(isolate), b) ||
      !read_v8_number_property(context, object, cached_v8_name_a(isolate), a) ||
      !std::isfinite(r) || !std::isfinite(g) ||
      !std::isfinite(b) || !std::isfinite(a)) {
    return false;
  }
  out_value = Color(real_t(r), real_t(g), real_t(b), real_t(a));
  return std::isfinite(double(out_value.r)) &&
      std::isfinite(double(out_value.g)) &&
      std::isfinite(double(out_value.b)) &&
      std::isfinite(double(out_value.a));
}

bool read_v8_vector4_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector4 &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 0.0;
  if (!read_v8_number_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_number_property(context, object, cached_v8_name_y(isolate), y) ||
      !read_v8_number_property(context, object, cached_v8_name_z(isolate), z) ||
      !read_v8_number_property(context, object, cached_v8_name_w(isolate), w) ||
      !std::isfinite(x) || !std::isfinite(y) ||
      !std::isfinite(z) || !std::isfinite(w)) {
    return false;
  }
  out_value = Vector4(real_t(x), real_t(y), real_t(z), real_t(w));
  return std::isfinite(double(out_value.x)) &&
      std::isfinite(double(out_value.y)) &&
      std::isfinite(double(out_value.z)) &&
      std::isfinite(double(out_value.w));
}

bool read_v8_vector4i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Vector4i &out_value) {
  int64_t x = 0;
  int64_t y = 0;
  int64_t z = 0;
  int64_t w = 0;
  if (!read_v8_int_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_int_property(context, object, cached_v8_name_y(isolate), y) ||
      !read_v8_int_property(context, object, cached_v8_name_z(isolate), z) ||
      !read_v8_int_property(context, object, cached_v8_name_w(isolate), w)) {
    return false;
  }
  out_value = Vector4i(int32_t(x), int32_t(y), int32_t(z), int32_t(w));
  return true;
}

bool read_v8_quaternion_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Quaternion &out_value) {
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 1.0;
  if (!read_v8_number_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_number_property(context, object, cached_v8_name_y(isolate), y) ||
      !read_v8_number_property(context, object, cached_v8_name_z(isolate), z) ||
      !read_v8_number_property(context, object, cached_v8_name_w(isolate), w)) {
    return false;
  }
  out_value = Quaternion(real_t(x), real_t(y), real_t(z), real_t(w));
  return true;
}

bool read_v8_basis_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Basis &out_value) {
  v8::Local<v8::Object> x_object;
  v8::Local<v8::Object> y_object;
  v8::Local<v8::Object> z_object;
  Vector3 x;
  Vector3 y;
  Vector3 z;
  if (!read_v8_object_property(isolate, context, object, "x", x_object) ||
      !read_v8_object_property(isolate, context, object, "y", y_object) ||
      !read_v8_object_property(isolate, context, object, "z", z_object) ||
      !read_v8_vector3_object(isolate, context, x_object, x) ||
      !read_v8_vector3_object(isolate, context, y_object, y) ||
      !read_v8_vector3_object(isolate, context, z_object, z)) {
    return false;
  }
  out_value = Basis(x, y, z);
  return true;
}

bool read_v8_plane_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Plane &out_value) {
  v8::Local<v8::Object> normal_object;
  Vector3 normal;
  double d = 0.0;
  if (!read_v8_object_property(isolate, context, object, "normal", normal_object) ||
      !read_v8_vector3_object(isolate, context, normal_object, normal) ||
      !read_v8_number_property(isolate, context, object, "d", d)) {
    return false;
  }
  out_value = Plane(normal, real_t(d));
  return true;
}

bool read_v8_transform2d_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Transform2D &out_value) {
  v8::Local<v8::Object> x_object;
  v8::Local<v8::Object> y_object;
  v8::Local<v8::Object> origin_object;
  Vector2 x;
  Vector2 y;
  Vector2 origin;
  if (!read_v8_object_property(isolate, context, object, "x", x_object) ||
      !read_v8_object_property(isolate, context, object, "y", y_object) ||
      !read_v8_object_property(isolate, context, object, "origin", origin_object) ||
      !read_v8_vector2_object(isolate, context, x_object, x) ||
      !read_v8_vector2_object(isolate, context, y_object, y) ||
      !read_v8_vector2_object(isolate, context, origin_object, origin)) {
    return false;
  }
  out_value = Transform2D(x, y, origin);
  return true;
}

bool read_v8_transform3d_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Transform3D &out_value) {
  v8::Local<v8::Object> basis_object;
  v8::Local<v8::Object> origin_object;
  Basis basis;
  Vector3 origin;
  if (!read_v8_object_property(isolate, context, object, "basis", basis_object) ||
      !read_v8_object_property(isolate, context, object, "origin", origin_object) ||
      !read_v8_basis_object(isolate, context, basis_object, basis) ||
      !read_v8_vector3_object(isolate, context, origin_object, origin)) {
    return false;
  }
  out_value = Transform3D(basis, origin);
  return true;
}

bool read_v8_rect2_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Rect2 &out_value) {
  v8::Local<v8::Object> position_object;
  v8::Local<v8::Object> size_object;
  Vector2 position;
  Vector2 size;
  if (!read_v8_object_property(isolate, context, object, "position", position_object) ||
      !read_v8_object_property(isolate, context, object, "size", size_object) ||
      !read_v8_vector2_object(isolate, context, position_object, position) ||
      !read_v8_vector2_object(isolate, context, size_object, size)) {
    return false;
  }
  out_value = Rect2(position, size);
  return true;
}

bool read_v8_rect2i_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Rect2i &out_value) {
  v8::Local<v8::Object> position_object;
  v8::Local<v8::Object> size_object;
  Vector2i position;
  Vector2i size;
  if (!read_v8_object_property(isolate, context, object, "position", position_object) ||
      !read_v8_object_property(isolate, context, object, "size", size_object) ||
      !read_v8_vector2i_object(isolate, context, position_object, position) ||
      !read_v8_vector2i_object(isolate, context, size_object, size)) {
    return false;
  }
  out_value = Rect2i(position, size);
  return true;
}

bool read_v8_aabb_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    AABB &out_value) {
  v8::Local<v8::Object> position_object;
  v8::Local<v8::Object> size_object;
  Vector3 position;
  Vector3 size;
  if (!read_v8_object_property(isolate, context, object, "position", position_object) ||
      !read_v8_object_property(isolate, context, object, "size", size_object) ||
      !read_v8_vector3_object(isolate, context, position_object, position) ||
      !read_v8_vector3_object(isolate, context, size_object, size)) {
    return false;
  }
  out_value = AABB(position, size);
  return true;
}

bool read_v8_projection_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    Projection &out_value) {
  v8::Local<v8::Object> x_object;
  v8::Local<v8::Object> y_object;
  v8::Local<v8::Object> z_object;
  v8::Local<v8::Object> w_object;
  Vector4 x;
  Vector4 y;
  Vector4 z;
  Vector4 w;
  if (!read_v8_object_property(isolate, context, object, "x", x_object) ||
      !read_v8_object_property(isolate, context, object, "y", y_object) ||
      !read_v8_object_property(isolate, context, object, "z", z_object) ||
      !read_v8_object_property(isolate, context, object, "w", w_object) ||
      !read_v8_vector4_object(isolate, context, x_object, x) ||
      !read_v8_vector4_object(isolate, context, y_object, y) ||
      !read_v8_vector4_object(isolate, context, z_object, z) ||
      !read_v8_vector4_object(isolate, context, w_object, w)) {
    return false;
  }
  out_value = Projection(x, y, z, w);
  return true;
}

bool read_v8_values_array_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    v8::Local<v8::Array> &out_values) {
  v8::Local<v8::Value> values;
  if (!object->Get(context, make_v8_ascii_string(isolate, "values")).ToLocal(&values) ||
      !values->IsArray()) {
    return false;
  }
  out_values = values.As<v8::Array>();
  return true;
}

bool read_v8_packed_byte_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedByteArray &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedByteArray array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item)) {
      return false;
    }
    array.push_back(uint8_t(item->IntegerValue(context).FromMaybe(0)));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_int32_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedInt32Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedInt32Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item)) {
      return false;
    }
    array.push_back(int32_t(item->IntegerValue(context).FromMaybe(0)));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_int64_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedInt64Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedInt64Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item)) {
      return false;
    }
    if (!item->IsBigInt()) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedInt64Array 元素必须使用 bigint。");
      return false;
    }
    int64_t integer = 0;
    if (!v8_bigint_to_int64(isolate, context, item, integer)) {
      return false;
    }
    array.push_back(integer);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_float32_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedFloat32Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedFloat32Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    double number = 0.0;
    if (!values->Get(context, index).ToLocal(&item) || !read_v8_number(context, item, number)) {
      return false;
    }
    array.push_back(float(number));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_float64_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedFloat64Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedFloat64Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    double number = 0.0;
    if (!values->Get(context, index).ToLocal(&item) || !read_v8_number(context, item, number)) {
      return false;
    }
    array.push_back(number);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_string_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedStringArray &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedStringArray array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsString()) {
      return false;
    }
    array.push_back(v8_value_to_godot(isolate, item));
  }
  out_value = array;
  return true;
}

bool read_v8_packed_vector2_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedVector2Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedVector2Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Vector2 vector;
    if (!read_v8_vector2_object(isolate, context, item.As<v8::Object>(), vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_vector3_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedVector3Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedVector3Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Vector3 vector;
    if (!read_v8_vector3_object(isolate, context, item.As<v8::Object>(), vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_vector4_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedVector4Array &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedVector4Array array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Vector4 vector;
    if (!read_v8_vector4_object(isolate, context, item.As<v8::Object>(), vector)) {
      return false;
    }
    array.push_back(vector);
  }
  out_value = array;
  return true;
}

bool read_v8_packed_color_array_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    PackedColorArray &out_value) {
  v8::Local<v8::Array> values;
  if (!read_v8_values_array_property(isolate, context, object, values)) {
    return false;
  }
  PackedColorArray array;
  for (uint32_t index = 0; index < values->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!values->Get(context, index).ToLocal(&item) || !item->IsObject()) {
      return false;
    }
    Color color;
    if (!read_v8_color_object(isolate, context, item.As<v8::Object>(), color)) {
      return false;
    }
    array.push_back(color);
  }
  out_value = array;
  return true;
}

// 两种载体只共享 JS 分类与字段观察顺序，不互相构造或复制。
// native-slot 的 Object 在入口先快照 token，永远不经旧 handle 物化。
struct V8LegacyTypedValueEncoder : JsBradgeTypedValueCodec {
  using Value = JsBradgeTypedValue;
  static constexpr bool materialize_typed_object_handles = true;
};

struct V8NativeCallValueEncoder : JsBradgeNativeValueEncoder {
  static constexpr bool materialize_typed_object_handles = false;
};

JsBradgeBuiltinTag classify_v8_builtin_godot_type(const String &godot_type) noexcept {
  const int64_t length = godot_type.length();
  if (length <= 0) return JsBradgeBuiltinTag::UNKNOWN;
  const char32_t *characters = godot_type.ptr();
  return classify_jsbradge_builtin_tag(
      std::u32string_view(characters, static_cast<std::size_t>(length)));
}

template <typename Encoder>
bool v8_builtin_object_to_typed_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    JsBradgeBuiltinTag godot_tag,
    typename Encoder::Value &out_value) {
  if (godot_tag == JsBradgeBuiltinTag::VECTOR2I) {
    Vector2i value;
    if (!read_v8_vector2i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_vector2i(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::VECTOR3I) {
    Vector3i value;
    if (!read_v8_vector3i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_vector3i(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::VECTOR4) {
    Vector4 value;
    if (!read_v8_vector4_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_vector4(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::VECTOR4I) {
    Vector4i value;
    if (!read_v8_vector4i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_vector4i(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::QUATERNION) {
    Quaternion value;
    if (!read_v8_quaternion_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_quaternion(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PLANE) {
    Plane value;
    if (!read_v8_plane_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_plane(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::BASIS) {
    Basis value;
    if (!read_v8_basis_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_basis(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::TRANSFORM2D) {
    Transform2D value;
    if (!read_v8_transform2d_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_transform2d(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::TRANSFORM3D) {
    Transform3D value;
    if (!read_v8_transform3d_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_transform3d(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::RECT2) {
    Rect2 value;
    if (!read_v8_rect2_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_rect2(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::RECT2I) {
    Rect2i value;
    if (!read_v8_rect2i_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_rect2i(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::AABB) {
    AABB value;
    if (!read_v8_aabb_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_aabb(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PROJECTION) {
    Projection value;
    if (!read_v8_projection_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_projection(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_BYTE_ARRAY) {
    PackedByteArray value;
    if (!read_v8_packed_byte_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_byte_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_INT32_ARRAY) {
    PackedInt32Array value;
    if (!read_v8_packed_int32_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_int32_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_INT64_ARRAY) {
    PackedInt64Array value;
    if (!read_v8_packed_int64_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_int64_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_FLOAT32_ARRAY) {
    PackedFloat32Array value;
    if (!read_v8_packed_float32_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_float32_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_FLOAT64_ARRAY) {
    PackedFloat64Array value;
    if (!read_v8_packed_float64_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_float64_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_STRING_ARRAY) {
    PackedStringArray value;
    if (!read_v8_packed_string_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_string_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_VECTOR2_ARRAY) {
    PackedVector2Array value;
    if (!read_v8_packed_vector2_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_vector2_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_VECTOR3_ARRAY) {
    PackedVector3Array value;
    if (!read_v8_packed_vector3_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_vector3_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_VECTOR4_ARRAY) {
    PackedVector4Array value;
    if (!read_v8_packed_vector4_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_vector4_array(value);
    return true;
  }
  if (godot_tag == JsBradgeBuiltinTag::PACKED_COLOR_ARRAY) {
    PackedColorArray value;
    if (!read_v8_packed_color_array_object(isolate, context, object, value)) {
      return false;
    }
    out_value = Encoder::encode_packed_color_array(value);
    return true;
  }
  return false;
}

bool v8_object_to_dictionary_slow_path(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Dictionary &out_dictionary,
    V8VariantInputConversionContext &conversion_context) {
  v8::Local<v8::Array> property_names;
  if (!object->GetOwnPropertyNames(context).ToLocal(&property_names)) {
    return false;
  }
  const uint32_t property_count = property_names->Length();
  for (uint32_t index = 0; index < property_count; index += 1) {
    v8::Local<v8::Value> key_value;
    v8::Local<v8::Value> item_value;
    Variant item_variant;
    if (!property_names->Get(context, index).ToLocal(&key_value) ||
        !object->Get(context, key_value).ToLocal(&item_value) ||
        !v8_value_to_variant_with_context(
            isolate,
            context,
            registry,
            item_value,
            item_variant,
            conversion_context)) {
      return false;
    }
    out_dictionary[String(v8_value_to_godot(isolate, key_value))] = item_variant;
  }
  return true;
}

bool v8_decode_native_codec_builtin_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    JsBradgeBuiltinTag godot_tag,
    const String &godot_type,
    Variant &out_value,
    V8VariantInputConversionContext &conversion_context) {
  if (!jsbradge_builtin_tag_uses_native_codec(godot_tag)) {
    return false;
  }

  Dictionary dictionary;
  if (!v8_object_to_dictionary_slow_path(
          isolate,
          context,
          registry,
          object,
          dictionary,
          conversion_context)) {
    return false;
  }
  dictionary["__godotType"] = godot_type;

  NativeGodotVariantCodec codec;
  out_value = codec.decode_variant(dictionary);
  return true;
}

bool v8_decode_tagged_dictionary(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Dictionary &out_dictionary,
    V8VariantInputConversionContext &conversion_context) {
  v8::Local<v8::Value> entries_value;
  if (!object->Get(context, make_v8_ascii_string(isolate, "entries")).ToLocal(&entries_value) || !entries_value->IsArray()) {
    return false;
  }
  v8::Local<v8::Array> entries = entries_value.As<v8::Array>();
  for (uint32_t index = 0; index < entries->Length(); index += 1) {
    v8::Local<v8::Value> pair_value;
    if (!entries->Get(context, index).ToLocal(&pair_value) || !pair_value->IsArray()) return false;
    v8::Local<v8::Array> pair = pair_value.As<v8::Array>();
    if (pair->Length() != 2) return false;
    v8::Local<v8::Value> key_value;
    v8::Local<v8::Value> item_value;
    Variant key;
    Variant item;
    if (!pair->Get(context, 0).ToLocal(&key_value) ||
        !pair->Get(context, 1).ToLocal(&item_value) ||
        !v8_value_to_variant_with_context(
            isolate, context, registry, key_value, key, conversion_context) ||
        !v8_value_to_variant_with_context(
            isolate, context, registry, item_value, item, conversion_context)) {
      return false;
    }
    out_dictionary[key] = item;
  }
  return true;
}

bool v8_value_to_variant_with_context(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value,
    V8VariantInputConversionContext &conversion_context) {
  if (!consume_v8_variant_input_node(isolate, conversion_context)) {
    return false;
  }
  const V8ScalarConversionStatus scalar_status =
      try_v8_scalar_value_to_godot_variant(
          isolate, context, value, out_value);
  if (scalar_status == V8ScalarConversionStatus::CONVERTED) return true;
  if (scalar_status == V8ScalarConversionStatus::ERROR) return false;
  if (value->IsFunction()) {
    const Callable callable = make_v8_function_callable(
        isolate,
        context,
        registry,
        value.As<v8::Function>());
    if (callable.is_null()) return false;
    out_value = callable;
    return true;
  }
  if (value->IsArray()) {
    v8::Local<v8::Array> js_array = value.As<v8::Array>();
    if (!enter_v8_variant_input_object(
            isolate, conversion_context, js_array)) {
      return false;
    }
    V8VariantInputPathGuard path_guard(conversion_context, js_array);
    Array array;
    const uint32_t length = js_array->Length();
    for (uint32_t index = 0; index < length; index += 1) {
      v8::Local<v8::Value> item;
      Variant converted_item;
      if (!js_array->Get(context, index).ToLocal(&item) ||
          !v8_value_to_variant_with_context(
              isolate,
              context,
              registry,
              item,
              converted_item,
              conversion_context)) {
        return false;
      }
      array.push_back(converted_item);
    }
    out_value = array;
    return true;
  }
  if (!value->IsObject()) {
    return false;
  }

  v8::Local<v8::Object> object = value.As<v8::Object>();
  if (is_v8_native_variant_wrapper(object)) {
    JsBradgeNativeVariantRecord *record = require_v8_native_variant(
        isolate,
        registry,
        object,
        V8_NATIVE_VARIANT_ANY_TYPE);
    if (record == nullptr) return false;
    out_value = record->value;
    return true;
  }
  V8TypedGodotObjectOpaque *typed_object = nullptr;
  if (v8_object_has_internal_typed_object(object, registry, typed_object) &&
      v8_typed_object_to_variant(typed_object, registry, out_value)) {
    return true;
  }
  if (!enter_v8_variant_input_object(
          isolate, conversion_context, object)) {
    return false;
  }
  V8VariantInputPathGuard path_guard(conversion_context, object);

  String godot_type;
  const bool has_godot_type = read_v8_string_property(isolate, context, object, "__godotType", godot_type);
  const JsBradgeBuiltinTag godot_tag = has_godot_type
      ? classify_v8_builtin_godot_type(godot_type)
      : JsBradgeBuiltinTag::UNKNOWN;
  if (has_godot_type && godot_type == "StringName") {
    String string_value;
    if (!read_v8_string_property(
            isolate, context, object, "value", string_value)) {
      return false;
    }
    out_value = StringName(string_value);
    return true;
  }
  if (has_godot_type && godot_type == "NodePath") {
    String string_value;
    if (!read_v8_string_property(
            isolate, context, object, "value", string_value)) {
      return false;
    }
    out_value = NodePath(string_value);
    return true;
  }
  if (has_godot_type && godot_type == "Dictionary") {
    Dictionary dictionary;
    if (!v8_decode_tagged_dictionary(
            isolate,
            context,
            registry,
            object,
            dictionary,
            conversion_context)) {
      return false;
    }
    out_value = dictionary;
    return true;
  }
  if (has_godot_type && godot_type == "Vector3") {
    Vector3 vector;
    if (decode_v8_typed_vector3(isolate, context, value, vector)) {
      out_value = vector;
      return true;
    }
    return false;
  }
  if (has_godot_type && godot_type == "Vector2") {
    Vector2 vector;
    if (decode_v8_typed_vector2(isolate, context, value, vector)) {
      out_value = vector;
      return true;
    }
    return false;
  }
  if (has_godot_type && godot_type == "Color") {
    Color color;
    if (decode_v8_typed_color(isolate, context, value, color)) {
      out_value = color;
      return true;
    }
    return false;
  }
  if (has_godot_type && godot_type == "Vector4") {
    Vector4 vector;
    if (decode_v8_typed_vector4(isolate, context, value, vector)) {
      out_value = vector;
      return true;
    }
    return false;
  }
  if (has_godot_type &&
      v8_decode_native_codec_builtin_object(
          isolate,
          context,
          registry,
          object,
          godot_tag,
          godot_type,
          out_value,
          conversion_context)) {
    return true;
  }
  if (has_godot_type && godot_type == "Callable") {
    v8::Local<v8::Value> target_value;
    v8::Local<v8::Value> method_value;
    Variant target_variant;
    if (object->Get(context, make_v8_ascii_string(isolate, "target")).ToLocal(&target_value) &&
        object->Get(context, make_v8_ascii_string(isolate, "method")).ToLocal(&method_value) &&
        method_value->IsString() &&
        v8_value_to_variant_with_context(
            isolate,
            context,
            registry,
            target_value,
            target_variant,
            conversion_context) &&
        target_variant.get_type() == Variant::OBJECT) {
      Object *target = target_variant;
      StringName method_name;
      if (target != nullptr &&
          v8_value_to_string_name(isolate, method_value, method_name)) {
        out_value = Callable(target, method_name);
        return true;
      }
    }
    return false;
  }
  if (has_godot_type && godot_type == "Signal") {
    v8::Local<v8::Value> target_value;
    v8::Local<v8::Value> signal_name_value;
    Variant target_variant;
    if (object->Get(context, make_v8_ascii_string(isolate, "target")).ToLocal(&target_value) &&
        object->Get(context, make_v8_ascii_string(isolate, "signalName")).ToLocal(&signal_name_value) &&
        signal_name_value->IsString() &&
        v8_value_to_variant_with_context(
            isolate,
            context,
            registry,
            target_value,
            target_variant,
            conversion_context) &&
        target_variant.get_type() == Variant::OBJECT) {
      Object *target = target_variant;
      StringName signal_name;
      if (target != nullptr &&
          v8_value_to_string_name(isolate, signal_name_value, signal_name)) {
        out_value = Signal(target, signal_name);
        return true;
      }
    }
    return false;
  }

  Dictionary dictionary;
  if (!v8_object_to_dictionary_slow_path(
          isolate,
          context,
          registry,
          object,
          dictionary,
          conversion_context)) {
    return false;
  }
  out_value = dictionary;
  return true;
}

bool v8_value_to_variant_slow_path(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value) {
  V8VariantInputConversionContext conversion_context;
  return v8_value_to_variant_with_context(
      isolate,
      context,
      registry,
      value,
      out_value,
      conversion_context);
}

template <typename Encoder>
bool v8_typed_array_snapshot_to_typed_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    typename Encoder::Value &out_value) {
  if (!value->IsArrayBufferView()) return false;
  if (!value->IsTypedArray() ||
      (!value->IsUint8Array() &&
       !value->IsInt32Array() &&
       !value->IsBigInt64Array() &&
       !value->IsFloat32Array() &&
       !value->IsFloat64Array())) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "仅支持 Uint8Array、Int32Array、BigInt64Array、Float32Array 和 Float64Array 快照输入。");
    return false;
  }
  v8::Local<v8::TypedArray> view = value.As<v8::TypedArray>();
  v8::Local<v8::ArrayBuffer> buffer = view->Buffer();
  if (buffer->WasDetached() || !validate_v8_typed_array_bounds(isolate, context, view)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "TypedArray 快照输入的底层缓冲区已分离或越界。");
    return false;
  }
  const size_t expected_bytes_per_element = value->IsUint8Array()
      ? 1
      : (value->IsInt32Array() || value->IsFloat32Array() ? 4 : 8);
  const size_t length_value = view->Length();
  const size_t byte_length = view->ByteLength();
  const size_t byte_offset = view->ByteOffset();
  const size_t buffer_size = buffer->ByteLength();
  if (length_value > size_t(std::numeric_limits<uint32_t>::max()) ||
      length_value > std::numeric_limits<size_t>::max() / expected_bytes_per_element ||
      byte_length != length_value * expected_bytes_per_element ||
      byte_offset > buffer_size ||
      byte_length > buffer_size - byte_offset) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "TypedArray 快照输入已分离或长度无效。");
    return false;
  }
  const uint32_t length = uint32_t(length_value);
  if (value->IsUint8Array()) {
    PackedByteArray array;
    for (uint32_t index = 0; index < length; index += 1) {
      v8::Local<v8::Value> item;
      if (!view->Get(context, index).ToLocal(&item) || !item->IsUint32()) return false;
      array.push_back(uint8_t(item->Uint32Value(context).FromMaybe(0)));
    }
    out_value = Encoder::encode_packed_byte_array(array);
    return true;
  }
  if (value->IsInt32Array()) {
    PackedInt32Array array;
    for (uint32_t index = 0; index < length; index += 1) {
      v8::Local<v8::Value> item;
      if (!view->Get(context, index).ToLocal(&item) || !item->IsInt32()) return false;
      array.push_back(item->Int32Value(context).FromMaybe(0));
    }
    out_value = Encoder::encode_packed_int32_array(array);
    return true;
  }
  if (value->IsBigInt64Array()) {
    PackedInt64Array array;
    for (uint32_t index = 0; index < length; index += 1) {
      v8::Local<v8::Value> item;
      int64_t integer = 0;
      if (!view->Get(context, index).ToLocal(&item) ||
          !v8_bigint_to_int64(isolate, context, item, integer)) {
        return false;
      }
      array.push_back(integer);
    }
    out_value = Encoder::encode_packed_int64_array(array);
    return true;
  }
  if (value->IsFloat32Array()) {
    PackedFloat32Array array;
    for (uint32_t index = 0; index < length; index += 1) {
      v8::Local<v8::Value> item;
      if (!view->Get(context, index).ToLocal(&item) || !item->IsNumber()) return false;
      array.push_back(float(item->NumberValue(context).FromMaybe(0.0)));
    }
    out_value = Encoder::encode_packed_float32_array(array);
    return true;
  }
  PackedFloat64Array array;
  for (uint32_t index = 0; index < length; index += 1) {
    v8::Local<v8::Value> item;
    if (!view->Get(context, index).ToLocal(&item) || !item->IsNumber()) return false;
    array.push_back(item->NumberValue(context).FromMaybe(0.0));
  }
  out_value = Encoder::encode_packed_float64_array(array);
  return true;
}

struct V8CheckedNativeNumber {
  bool is_integer = false;
  int64_t integer = 0;
  double floating = 0.0;
};

// Shared observation policy: integer classification and failure occur during
// snapshot, before any later argument getter, independently of the target kind.
bool snapshot_v8_checked_native_number(v8::Isolate *isolate,
    v8::Local<v8::Context> context, v8::Local<v8::Value> value,
    V8CheckedNativeNumber &out) {
  if (value->IsInt32()) {
    out.is_integer = true;
    out.integer = int64_t(value->Int32Value(context).FromMaybe(0));
    return true;
  }
  if (value->IsBigInt()) {
    out.is_integer = true;
    return v8_bigint_to_int64(isolate, context, value, out.integer);
  }
  const double number = value->NumberValue(context).FromMaybe(0.0);
  if (std::isfinite(number) && std::trunc(number) == number) {
    if (std::abs(number) > double(JSBRADGE_MAX_SAFE_INTEGER)) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "unsafe integer Number input must be passed as bigint.");
      return false;
    }
    out.is_integer = true;
    out.integer = static_cast<int64_t>(number);
  } else {
    out.is_integer = false;
    out.floating = number;
  }
  return true;
}

template <typename Encoder>
typename Encoder::Value v8_value_to_encoded_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value) {
  if (value->IsUndefined() || value->IsNull()) {
    return typename Encoder::Value();
  }
  if (value->IsBoolean()) {
    return Encoder::encode_bool(value->BooleanValue(isolate));
  }
  if (value->IsNumber() || value->IsBigInt()) {
    V8CheckedNativeNumber number;
    if (!snapshot_v8_checked_native_number(isolate, context, value, number)) return typename Encoder::Value();
    return number.is_integer ? Encoder::encode_int(number.integer) : Encoder::encode_float(number.floating);
  }
  if (value->IsString()) {
    return Encoder::encode_string(v8_value_to_godot(isolate, value));
  }
  if (value->IsArrayBufferView()) {
    typename Encoder::Value typed_array_value;
    if (v8_typed_array_snapshot_to_typed_value<Encoder>(isolate, context, value, typed_array_value)) {
      return typed_array_value;
    }
    return typename Encoder::Value();
  }
  if (value->IsObject()) {
    v8::Local<v8::Object> object = value.As<v8::Object>();
    if (is_v8_native_variant_wrapper(object)) {
      JsBradgeNativeVariantRecord *record = require_v8_native_variant(
          isolate,
          registry,
          object,
          V8_NATIVE_VARIANT_ANY_TYPE);
      if (record == nullptr) return typename Encoder::Value();
      return Encoder::encode_variant(record->value);
    }
    if constexpr (Encoder::materialize_typed_object_handles) {
      V8TypedObjectRecord *typed_record = decode_v8_typed_object_receiver(isolate, object);
      if (typed_record != nullptr && typed_record->opaque.registry == registry) {
        V8TypedGodotObjectOpaque *typed_object = &typed_record->opaque;
        if (typed_object != nullptr && typed_object->object_handle == 0) {
          ensure_v8_typed_object_handle(typed_object);
        }
        if (typed_object != nullptr && typed_object->object_handle != 0) {
          return Encoder::encode_object(typed_object->class_id, typed_object->object_handle);
        }
      }
    }
    if (object->InternalFieldCount() == 1) {
      V8OwnedTypedRid *typed_rid =
          static_cast<V8OwnedTypedRid *>(object->GetAlignedPointerFromInternalField(0));
      if (typed_rid != nullptr && typed_rid->active) {
        return Encoder::encode_rid(typed_rid->rid);
      }
    }

    String godot_type;
    if (read_v8_string_property(isolate, context, object, "__godotType", godot_type)) {
      const JsBradgeBuiltinTag godot_tag = classify_v8_builtin_godot_type(godot_type);
      typename Encoder::Value typed_builtin;
      if (v8_builtin_object_to_typed_value<Encoder>(isolate, context, object, godot_tag, typed_builtin)) {
        return typed_builtin;
      }
      if (isolate->HasPendingException()) {
        return typename Encoder::Value();
      }
      if (jsbradge_builtin_tag_uses_native_codec(godot_tag)) {
        Variant variant_value;
        if (v8_value_to_variant_slow_path(isolate, context, registry, value, variant_value)) {
          return Encoder::encode_variant(variant_value);
        }
        if (isolate->HasPendingException()) return typename Encoder::Value();
      }
    } else if (isolate->HasPendingException()) {
      return typename Encoder::Value();
    }

    v8::Local<v8::Value> x_value;
    v8::Local<v8::Value> y_value;
    v8::Local<v8::Value> z_value;
    if (object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) &&
        object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value) &&
        object->Get(context, cached_v8_name_z(isolate)).ToLocal(&z_value)) {
      double x = 0.0;
      double y = 0.0;
      double z = 0.0;
      if (read_v8_number(context, x_value, x) &&
          read_v8_number(context, y_value, y) &&
          read_v8_number(context, z_value, z) &&
          std::isfinite(x) && std::isfinite(y) && std::isfinite(z)) {
        return Encoder::encode_vector3(Vector3(real_t(x), real_t(y), real_t(z)));
      }
    }
    // 形状不匹配可以继续试探；getter 已抛错时必须立即停止，不再执行 JS。
    if (isolate->HasPendingException()) return typename Encoder::Value();

    v8::Local<v8::Value> r_value;
    v8::Local<v8::Value> g_value;
    v8::Local<v8::Value> b_value;
    v8::Local<v8::Value> a_value;
    if (object->Get(context, cached_v8_name_r(isolate)).ToLocal(&r_value) &&
        object->Get(context, cached_v8_name_g(isolate)).ToLocal(&g_value) &&
        object->Get(context, cached_v8_name_b(isolate)).ToLocal(&b_value) &&
        object->Get(context, cached_v8_name_a(isolate)).ToLocal(&a_value)) {
      double r = 0.0;
      double g = 0.0;
      double b = 0.0;
      double a = 1.0;
      if (read_v8_number(context, r_value, r) &&
          read_v8_number(context, g_value, g) &&
          read_v8_number(context, b_value, b) &&
          read_v8_number(context, a_value, a) &&
          std::isfinite(r) && std::isfinite(g) &&
          std::isfinite(b) && std::isfinite(a)) {
        return Encoder::encode_color(Color(real_t(r), real_t(g), real_t(b), real_t(a)));
      }
    }
    if (isolate->HasPendingException()) return typename Encoder::Value();

    if (object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) &&
        object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value)) {
      double x = 0.0;
      double y = 0.0;
      if (read_v8_number(context, x_value, x) &&
          read_v8_number(context, y_value, y) &&
          std::isfinite(x) && std::isfinite(y)) {
        return Encoder::encode_vector2(Vector2(real_t(x), real_t(y)));
      }
    }
    if (isolate->HasPendingException()) return typename Encoder::Value();

    Variant variant_value;
    if (v8_value_to_variant_slow_path(isolate, context, registry, value, variant_value)) {
      return Encoder::encode_variant(variant_value);
    }
  }

  return typename Encoder::Value();
}

JsBradgeTypedValue v8_value_to_typed_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value) {
  return v8_value_to_encoded_value<V8LegacyTypedValueEncoder>(
      isolate, context, registry, value);
}

template <typename Encoder>
bool v8_value_to_encoded_value_checked(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    typename Encoder::Value &out_value) {
  if (value->IsNumber() || value->IsBigInt()) {
    V8CheckedNativeNumber number;
    if (!snapshot_v8_checked_native_number(isolate, context, value, number)) return false;
    out_value = number.is_integer ? Encoder::encode_int(number.integer) : Encoder::encode_float(number.floating);
    return !isolate->HasPendingException();
  }
  out_value = v8_value_to_encoded_value<Encoder>(isolate, context, registry, value);
  return !isolate->HasPendingException();
}

bool v8_value_to_typed_value_checked(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgeTypedValue &out_value) {
  return v8_value_to_encoded_value_checked<V8LegacyTypedValueEncoder>(
      isolate, context, registry, value, out_value);
}

bool v8_array_to_packed_snapshot(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Array> source,
    JsBradgePackedArrayKind expected_kind,
    JsBradgeTypedValue &out_value) {
  if (!jsbradge_is_readonly_array_packed_kind(expected_kind)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedArray snapshot input does not match the generated target signature.");
    return false;
  }
  Array values;
  const uint32_t length = source->Length();
  for (uint32_t index = 0; index < length; index += 1) {
    v8::Local<v8::Value> item;
    Variant converted;
    if (!source->Get(context, index).ToLocal(&item) ||
        !v8_value_to_variant_slow_path(isolate, context, registry, item, converted)) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedArray snapshot element does not match the generated target signature.");
      return false;
    }
    values.push_back(converted);
  }
  if (!JsBradgeTypedValueCodec::encode_packed_array_snapshot(expected_kind, values, out_value)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedArray snapshot element does not match the generated target signature.");
    return false;
  }
  return true;
}

bool v8_value_to_live_packed_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgePackedArrayKind expected_kind,
    JsBradgeTypedValue &out_value) {
  if (expected_kind == JsBradgePackedArrayKind::NONE) {
    return v8_value_to_typed_value_checked(isolate, context, registry, value, out_value);
  }
  if (expected_kind == JsBradgePackedArrayKind::INVALID || !value->IsObject()) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedArray property setters require a live native wrapper.");
    return false;
  }
  v8::Local<v8::Object> object = value.As<v8::Object>();
  if (!is_v8_native_variant_wrapper(object)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedArray property setters require a live native wrapper.");
    return false;
  }
  JsBradgeNativeVariantRecord *record = require_v8_native_variant(
      isolate,
      registry,
      object,
      jsbradge_packed_array_variant_type(expected_kind));
  if (record == nullptr) return false;
  if (record->value.get_type() != jsbradge_packed_array_variant_type(expected_kind)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedArray property wrapper does not match the generated target signature.");
    return false;
  }
  out_value = JsBradgeTypedValueCodec::encode_variant(record->value);
  return true;
}

enum class V8TypedScalarConversionResult : uint8_t {
  SUCCESS = 0,
  NOT_APPLICABLE = 1,
  TYPE_MISMATCH = 2,
};

V8TypedScalarConversionResult v8_value_to_typed_scalar(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    JsBradgeTypedScalarKind kind,
    JsBradgeTypedScalarValue &out_value) {
  if (value.IsEmpty() || value->IsObject() ||
      kind == JsBradgeTypedScalarKind::NONE) {
    return V8TypedScalarConversionResult::NOT_APPLICABLE;
  }
  switch (kind) {
    case JsBradgeTypedScalarKind::BOOL:
      if (!value->IsBoolean()) {
        return V8TypedScalarConversionResult::TYPE_MISMATCH;
      }
      out_value.bool_value = value->BooleanValue(isolate);
      return V8TypedScalarConversionResult::SUCCESS;
    case JsBradgeTypedScalarKind::INT: {
      if (value->IsBigInt()) {
        return v8_bigint_to_int64(
            isolate, context, value, out_value.int_value)
            ? V8TypedScalarConversionResult::SUCCESS
            : V8TypedScalarConversionResult::TYPE_MISMATCH;
      }
      if (!value->IsNumber()) {
        return V8TypedScalarConversionResult::TYPE_MISMATCH;
      }
      const double number = value->NumberValue(context).FromMaybe(0.0);
      if (!std::isfinite(number) || std::trunc(number) != number) {
        return V8TypedScalarConversionResult::TYPE_MISMATCH;
      }
      if (std::abs(number) > double(JSBRADGE_MAX_SAFE_INTEGER)) {
        throw_typed_error(
            isolate,
            "JSB_TYPE_MISMATCH",
            "unsafe integer Number input must be passed as bigint.");
        return V8TypedScalarConversionResult::TYPE_MISMATCH;
      }
      out_value.int_value = static_cast<int64_t>(number);
      return V8TypedScalarConversionResult::SUCCESS;
    }
    case JsBradgeTypedScalarKind::FLOAT:
      if (value->IsBigInt()) {
        int64_t integer = 0;
        if (!v8_bigint_to_int64(isolate, context, value, integer)) {
          return V8TypedScalarConversionResult::TYPE_MISMATCH;
        }
        out_value.float_value = double(integer);
        return V8TypedScalarConversionResult::SUCCESS;
      }
      if (!value->IsNumber()) {
        return V8TypedScalarConversionResult::TYPE_MISMATCH;
      }
      out_value.float_value = value->NumberValue(context).FromMaybe(0.0);
      return V8TypedScalarConversionResult::SUCCESS;
    default:
      return V8TypedScalarConversionResult::NOT_APPLICABLE;
  }
}

enum class V8TypedFlatConversionResult : uint8_t {
  SUCCESS = 0,
  NOT_APPLICABLE = 1,
  TYPE_MISMATCH = 2,
};

V8TypedFlatConversionResult v8_value_to_typed_flat_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    JsBradgeTypedFlatValueKind kind,
    JsBradgeTypedFlatValue &out_value) {
  if (value.IsEmpty() || kind == JsBradgeTypedFlatValueKind::NONE) {
    return V8TypedFlatConversionResult::NOT_APPLICABLE;
  }
  if (!value->IsObject()) return V8TypedFlatConversionResult::TYPE_MISMATCH;
  const v8::Local<v8::Object> object = value.As<v8::Object>();
  switch (kind) {
    case JsBradgeTypedFlatValueKind::VECTOR2: {
      Vector2 decoded;
      if (!read_v8_vector2_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::VECTOR2I: {
      Vector2i decoded;
      if (!read_v8_vector2i_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::VECTOR3: {
      Vector3 decoded;
      if (!read_v8_vector3_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::VECTOR3I: {
      Vector3i decoded;
      if (!read_v8_vector3i_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::VECTOR4: {
      Vector4 decoded;
      if (!read_v8_vector4_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::VECTOR4I: {
      Vector4i decoded;
      if (!read_v8_vector4i_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::QUATERNION: {
      Quaternion decoded;
      if (!read_v8_quaternion_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::PLANE: {
      Plane decoded;
      if (!read_v8_plane_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::BASIS: {
      Basis decoded;
      if (!read_v8_basis_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::TRANSFORM2D: {
      Transform2D decoded;
      if (!read_v8_transform2d_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::TRANSFORM3D: {
      Transform3D decoded;
      if (!read_v8_transform3d_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::RECT2: {
      Rect2 decoded;
      if (!read_v8_rect2_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::RECT2I: {
      Rect2i decoded;
      if (!read_v8_rect2i_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::AABB: {
      AABB decoded;
      if (!read_v8_aabb_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::COLOR: {
      Color decoded;
      if (!read_v8_color_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    case JsBradgeTypedFlatValueKind::PROJECTION: {
      Projection decoded;
      if (!read_v8_projection_object(isolate, context, object, decoded)) break;
      out_value = JsBradgeTypedFlatValueCodec::encode(decoded);
      return V8TypedFlatConversionResult::SUCCESS;
    }
    default:
      return V8TypedFlatConversionResult::NOT_APPLICABLE;
  }
  return V8TypedFlatConversionResult::TYPE_MISMATCH;
}

v8::Local<v8::Value> typed_scalar_to_v8_value(
    v8::Isolate *isolate,
    JsBradgeTypedScalarKind kind,
    const JsBradgeTypedScalarValue &value) {
  switch (kind) {
    case JsBradgeTypedScalarKind::BOOL:
      return v8::Boolean::New(isolate, value.bool_value);
    case JsBradgeTypedScalarKind::INT:
      return make_v8_int64_value(isolate, value.int_value);
    case JsBradgeTypedScalarKind::FLOAT:
      return v8::Number::New(isolate, value.float_value);
    default:
      return v8::Undefined(isolate);
  }
}

// 旧 descriptor 与 compact 参数共用 envelope 观察顺序，尤其 mode/value getter
// 及 live-native wrapper 的校验；native view 不得被偷偷展开成普通值。
template <typename Descriptor>
bool read_v8_typed_argument_envelope(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgePackedArrayKind expected_kind,
    Descriptor &out_descriptor,
    v8::Local<v8::Value> &payload,
    bool &native_variant_supplied) {
  bool inout = false;
  payload = value;
  native_variant_supplied = false;
  if (value->IsObject()) {
    v8::Local<v8::Object> object = value.As<v8::Object>();
    v8::Local<v8::Value> mode;
    if (object->Get(context, make_v8_ascii_string(isolate, "mode")).ToLocal(&mode) &&
        mode->IsString() && v8_value_to_godot(isolate, mode) == "inout") {
      if (!object->Get(context, make_v8_ascii_string(isolate, "value")).ToLocal(&payload)) {
        return false;
      }
      inout = true;
    }
  }

  if (payload->IsObject()) {
    v8::Local<v8::Object> object = payload.As<v8::Object>();
    if (is_v8_native_variant_wrapper(object)) {
      JsBradgeNativeVariantRecord *record = require_v8_native_variant(
          isolate,
          registry,
          object,
          V8_NATIVE_VARIANT_ANY_TYPE);
      if (record == nullptr) return false;
      if (expected_kind != JsBradgePackedArrayKind::NONE &&
          record->value.get_type() !=
              jsbradge_packed_array_variant_type(expected_kind)) {
        throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Native Variant wrapper does not match the generated target signature.");
        return false;
      }
      out_descriptor.native_variant_record = record;
      out_descriptor.native_variant_view.input = &record->value;
      out_descriptor.native_variant_view.inout = inout ? &record->value : nullptr;
      out_descriptor.native_variant_view.type = record->value.get_type();
      out_descriptor.flags =
          JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_NATIVE_VARIANT;
      if (inout) {
        out_descriptor.flags =
            JSBRADGE_TYPED_ARG_INOUT | JSBRADGE_TYPED_ARG_NATIVE_VARIANT;
      }
      native_variant_supplied = true;
      return true;
    }
  }
  if (inout) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "inout() requires a live native Variant container wrapper.");
    return false;
  }
  return true;
}

bool v8_value_to_typed_descriptor(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgeTypedArgDescriptorV2 &out_descriptor,
    JsBradgePackedArrayKind expected_kind = JsBradgePackedArrayKind::NONE) {
  if (expected_kind == JsBradgePackedArrayKind::INVALID) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "PackedArray target signature is ambiguous.");
    return false;
  }
  v8::Local<v8::Value> payload;
  bool native_variant_supplied = false;
  if (!read_v8_typed_argument_envelope(
          isolate, context, registry, value, expected_kind,
          out_descriptor, payload, native_variant_supplied)) {
    return false;
  }
  if (native_variant_supplied) {
    // The numeric-ID compatibility route copies descriptor.value into its
    // bounded call frame before the native plan is invoked.  A native wrapper
    // therefore needs both contracts: the validated view (for ownership and
    // inout admission) and an ordinary Variant snapshot (for the Callable
    // codec).  Returning with only native_variant_view leaves frame.data()[i]
    // as NIL and rejects an otherwise valid Callable input.
    if (out_descriptor.native_variant_view.input == nullptr ||
        out_descriptor.native_variant_view.type !=
            out_descriptor.native_variant_view.input->get_type()) {
      throw_typed_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Native Variant wrapper payload is invalid.");
      return false;
    }
    out_descriptor.value = JsBradgeTypedValueCodec::encode_variant(
        *out_descriptor.native_variant_view.input);
    return true;
  }
  if (expected_kind != JsBradgePackedArrayKind::NONE && payload->IsArray()) {
    if (!v8_array_to_packed_snapshot(
            isolate,
            context,
            registry,
            payload.As<v8::Array>(),
            expected_kind,
            out_descriptor.value)) {
      return false;
    }
    out_descriptor.flags = JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
    return true;
  }
  if (!v8_value_to_typed_value_checked(isolate, context, registry, value, out_descriptor.value)) {
    return false;
  }
  out_descriptor.flags = JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
  return true;
}

struct V8TypedCallArgumentSnapshot {
  JsBradgeTypedArgDescriptorV2 descriptor;
  V8TypedReceiverTokenSnapshot object_token;
  bool has_object_token = false;
  bool conversion_may_have_reentered = false;
};

class V8TypedCallArgumentSnapshotBuffer {
public:
  V8TypedCallArgumentSnapshotBuffer() = default;
  ~V8TypedCallArgumentSnapshotBuffer() { reset(); }
  V8TypedCallArgumentSnapshotBuffer(
      const V8TypedCallArgumentSnapshotBuffer &) = delete;
  V8TypedCallArgumentSnapshotBuffer &operator=(
      const V8TypedCallArgumentSnapshotBuffer &) = delete;
  V8TypedCallArgumentSnapshotBuffer(
      V8TypedCallArgumentSnapshotBuffer &&) = delete;
  V8TypedCallArgumentSnapshotBuffer &operator=(
      V8TypedCallArgumentSnapshotBuffer &&) = delete;

  V8TypedCallArgumentSnapshot *emplace_back() {
    if (count >= JSBRADGE_TYPED_MAX_ARGS) return nullptr;
    V8TypedCallArgumentSnapshot *snapshot = ::new (
        static_cast<void *>(storage +
            sizeof(V8TypedCallArgumentSnapshot) * count))
        V8TypedCallArgumentSnapshot();
    count += 1;
    return snapshot;
  }

  V8TypedCallArgumentSnapshot *data() {
    return count == 0 ? nullptr : snapshot_at(0);
  }

  int size() const { return count; }

  void reset() {
    while (count > 0) {
      count -= 1;
      snapshot_at(count)->~V8TypedCallArgumentSnapshot();
    }
  }

private:
  V8TypedCallArgumentSnapshot *snapshot_at(int index) {
    return std::launder(reinterpret_cast<V8TypedCallArgumentSnapshot *>(
        storage + sizeof(V8TypedCallArgumentSnapshot) * index));
  }

  alignas(V8TypedCallArgumentSnapshot) std::byte storage[
      sizeof(V8TypedCallArgumentSnapshot) * JSBRADGE_TYPED_MAX_ARGS];
  int count = 0;
};

enum class V8TypedObjectArgumentKind {
  NON_TYPED_OBJECT,
  LIVE_TYPED_OBJECT,
  DISPOSED_TYPED_OBJECT,
};

V8TypedObjectArgumentKind classify_v8_typed_object_argument(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    V8TypedReceiverTokenSnapshot &out_token) {
  out_token = V8TypedReceiverTokenSnapshot();
  if (object.IsEmpty() || is_v8_native_variant_wrapper(object) ||
      object->InternalFieldCount() < JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
    return V8TypedObjectArgumentKind::NON_TYPED_OBJECT;
  }
  return snapshot_v8_typed_object_receiver(isolate, object, out_token)
      ? V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT
      : V8TypedObjectArgumentKind::DISPOSED_TYPED_OBJECT;
}

// 与 legacy descriptor 分离；这里只保存传参合同，不构造 dense value。
struct V8NativeCallArgumentDescriptor {
  JsBradgeNativeVariantRecord *native_variant_record = nullptr;
  JsBradgeNativeVariantView native_variant_view;
  uint32_t flags = JSBRADGE_TYPED_ARG_INPUT;
};

bool snapshot_v8_native_call_argument(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgeNativeValue &out_value,
    V8TypedReceiverTokenSnapshot &object_token,
    bool &has_object_token,
    bool &conversion_may_have_reentered,
    V8NativeCallArgumentDescriptor &out_descriptor) {
#if JSBRADGE_ENABLE_TEST_PROBES
  if (registry != nullptr) registry->note_v8_native_compatibility_decode();
#endif
  out_value = JsBradgeNativeValue();
  object_token = V8TypedReceiverTokenSnapshot();
  has_object_token = false;
  conversion_may_have_reentered = value->IsObject();
  out_descriptor = V8NativeCallArgumentDescriptor();
  if (value->IsObject()) {
    const V8TypedObjectArgumentKind argument_kind =
        classify_v8_typed_object_argument(
            isolate, value.As<v8::Object>(), object_token);
    if (argument_kind == V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT) {
      conversion_may_have_reentered = false;
      has_object_token = true;
      // 这里只标记种类；所有 getter 完成后的 token 复核才能写入 native owner。
      out_value.set_source<void *>(JsBradgeTypedValueKind::OBJECT, nullptr);
      out_descriptor.flags =
          JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
      return true;
    }
    if (argument_kind ==
        V8TypedObjectArgumentKind::DISPOSED_TYPED_OBJECT) {
      throw_typed_error(
          isolate,
          "JSB_OBJECT_DISPOSED",
          "Typed Godot Object argument has already been disposed.");
      return false;
    }
  }

  v8::Local<v8::Value> payload;
  bool native_variant_supplied = false;
  if (!read_v8_typed_argument_envelope(
          isolate, context, registry, value, JsBradgePackedArrayKind::NONE,
          out_descriptor, payload, native_variant_supplied)) {
    return false;
  }
  if (native_variant_supplied) {
    // Native Variant wrappers are already decoded by the envelope.  Native
    // slots still need the payload in the ordinary JsBradgeNativeValue so the
    // generated codec can perform its signature-specific type check (for
    // example Variant::CALLABLE -> Callable).  Keep the view/flags intact so
    // inout/output admission remains a separate, explicit policy check.
    if (out_descriptor.native_variant_view.input == nullptr ||
        out_descriptor.native_variant_view.type !=
            out_descriptor.native_variant_view.input->get_type()) {
      throw_typed_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Native Variant wrapper payload is invalid.");
      return false;
    }
    out_value.set_source<Variant>(
        JsBradgeTypedValueKind::VARIANT,
        *out_descriptor.native_variant_view.input);
    return true;
  }
  if (!v8_value_to_encoded_value_checked<V8NativeCallValueEncoder>(
          isolate, context, registry, value, out_value)) {
    return false;
  }
  out_descriptor.flags =
      JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
  return true;
}

bool snapshot_v8_typed_call_argument(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgePackedArrayKind expected_kind,
    V8TypedCallArgumentSnapshot &out) {
  out.conversion_may_have_reentered = value->IsObject();
  if (value->IsObject()) {
    const V8TypedObjectArgumentKind argument_kind =
        classify_v8_typed_object_argument(
            isolate, value.As<v8::Object>(), out.object_token);
    if (argument_kind == V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT) {
      out.conversion_may_have_reentered = false;
      out.has_object_token = true;
      out.descriptor.value = JsBradgeTypedValueCodec::encode_object(0, 0);
      out.descriptor.flags =
          JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
      return true;
    }
    if (argument_kind ==
        V8TypedObjectArgumentKind::DISPOSED_TYPED_OBJECT) {
      throw_typed_error(
          isolate,
          "JSB_OBJECT_DISPOSED",
          "Typed Godot Object argument has already been disposed.");
      return false;
    }
  }
  return v8_value_to_typed_descriptor(
      isolate, context, registry, value, out.descriptor, expected_kind);
}

bool snapshot_v8_typed_property_argument(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgePackedArrayKind expected_kind,
    V8TypedCallArgumentSnapshot &out) {
  out.conversion_may_have_reentered = value->IsObject();
  if (expected_kind != JsBradgePackedArrayKind::NONE) {
    if (!v8_value_to_live_packed_property(
            isolate,
            context,
            registry,
            value,
            expected_kind,
            out.descriptor.value)) {
      return false;
    }
    out.descriptor.flags =
        JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
    return true;
  }
  if (value->IsObject() &&
      is_v8_native_variant_wrapper(value.As<v8::Object>())) {
    if (!v8_value_to_typed_value_checked(
            isolate,
            context,
            registry,
            value,
            out.descriptor.value)) {
      return false;
    }
    out.descriptor.flags =
        JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
    return true;
  }
  return snapshot_v8_typed_call_argument(
      isolate, context, registry, value, expected_kind, out);
}

JsBradgeValidatedObject make_validated_v8_object(
    const ValidatedV8TypedReceiver &receiver) {
  JsBradgeValidatedObject validated;
  validated.native_ptr = receiver.native_ptr;
  validated.class_id = receiver.class_id;
  validated.resolved = true;
  validated.engine_object_ptr = receiver.engine_object_ptr;
  validated.native_ptr_slot = receiver.native_ptr_slot;
  return validated;
}

Object *require_validated_v8_native_ptr(
    const ValidatedV8TypedReceiver &receiver) {
  return jsbradge_require_validated_native_ptr(
      make_validated_v8_object(receiver));
}

bool resolve_v8_typed_object_tokens(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    V8TypedCallArgumentSnapshot *argument_snapshots,
    int argument_count,
    ValidatedV8TypedReceiver &out_receiver,
    JsBradgeValidatedObjectCall &out_validated) {
  out_validated = JsBradgeValidatedObjectCall();
  if (argument_count < 0 || argument_count > JSBRADGE_TYPED_MAX_ARGS ||
      !decode_v8_typed_object_receiver(receiver_token, out_receiver)) {
    return false;
  }
  out_validated.registry = out_receiver.registry;
  out_validated.receiver = make_validated_v8_object(out_receiver);
  for (int index = 0; index < argument_count; index += 1) {
    V8TypedCallArgumentSnapshot &snapshot = argument_snapshots[index];
    if (snapshot.has_object_token) {
      ValidatedV8TypedReceiver object_argument;
      if (!decode_v8_typed_object_receiver(
              snapshot.object_token,
              object_argument,
              V8TypedResolveRole::OBJECT_ARGUMENT) ||
          object_argument.registry != out_receiver.registry) {
        return false;
      }
      JsBradgeValidatedObject &validated_argument =
          out_validated.arguments[index];
      validated_argument = make_validated_v8_object(object_argument);
    }
  }
  return true;
}

bool resolve_v8_direct_object_tokens(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8TypedReceiverTokenSnapshot *argument_tokens,
    int argument_count,
    ValidatedV8TypedReceiver &out_receiver,
    JsBradgeValidatedObjectCall &out_validated) {
  out_validated = JsBradgeValidatedObjectCall();
  if (argument_count <= 0 || argument_count > JSBRADGE_TYPED_MAX_ARGS ||
      argument_tokens == nullptr) {
    return false;
  }
  if (argument_count == 1) {
    if (receiver_token.arena == nullptr ||
        argument_tokens[0].arena != receiver_token.arena) {
      return false;
    }
    ValidatedV8TypedReceiver argument;
    if (!receiver_token.arena->resolve_record_pointer_pair(
            receiver_token.candidate,
            receiver_token.runtime_epoch,
            receiver_token.generation,
            V8TypedResolveRole::RECEIVER,
            out_receiver,
            argument_tokens[0].candidate,
            argument_tokens[0].runtime_epoch,
            argument_tokens[0].generation,
            V8TypedResolveRole::OBJECT_ARGUMENT,
            argument)) {
      return false;
    }
    out_validated.registry = out_receiver.registry;
    out_validated.receiver = make_validated_v8_object(out_receiver);
    out_validated.arguments[0] = make_validated_v8_object(argument);
    return true;
  }
  if (!decode_v8_typed_object_receiver(receiver_token, out_receiver)) {
    return false;
  }
  out_validated.registry = out_receiver.registry;
  out_validated.receiver = make_validated_v8_object(out_receiver);
  for (int index = 0; index < argument_count; index += 1) {
    ValidatedV8TypedReceiver argument;
    if (!decode_v8_typed_object_receiver(
            argument_tokens[index],
            argument,
            V8TypedResolveRole::OBJECT_ARGUMENT) ||
        argument.registry != out_receiver.registry) {
      return false;
    }
    out_validated.arguments[index] = make_validated_v8_object(argument);
  }
  return true;
}

bool resolve_v8_typed_call_objects(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    V8TypedCallArgumentSnapshot *argument_snapshots,
    int argument_count,
    ValidatedV8TypedReceiver &out_receiver,
    JsBradgeValidatedObjectCall &out_validated,
    JsBradgeTypedCallFrame &out_frame) {
  out_frame.reset();
  if (!resolve_v8_typed_object_tokens(
          receiver_token,
          argument_snapshots,
          argument_count,
          out_receiver,
          out_validated)) {
    return false;
  }
  for (int index = 0; index < argument_count; index += 1) {
    V8TypedCallArgumentSnapshot &snapshot = argument_snapshots[index];
    if (snapshot.has_object_token) {
      snapshot.descriptor.value = JsBradgeTypedValueCodec::encode_object(
          out_validated.arguments[index].class_id, 0);
    }
    if (!out_frame.push_v2(snapshot.descriptor)) return false;
  }
  return true;
}

#if JSBRADGE_NATIVE_CALL_SPEED
struct V8FusedPostCallContext {
  JsBradgeEngineTypedPostCallContextV1 host_context;
  std::array<V8TypedReceiverTokenSnapshot, JSBRADGE_TYPED_MAX_ARGS> tokens{};
  std::array<JsBradgeEngineTypedPostCallTargetV1, JSBRADGE_TYPED_MAX_ARGS> abi_targets{};
  std::array<JsBradgeObjectBindingStateV1, JSBRADGE_TYPED_MAX_ARGS> states{};
  std::array<uint8_t, JSBRADGE_TYPED_MAX_ARGS> statuses{};
  V8TypedObjectArena *arena = nullptr;
  int count = 0;
  bool prepared = false;

  V8FusedPostCallContext() {
    host_context = {};
  }
};

uint8_t v8_fused_post_call_target_is_alive(
    void *context,
    JsBradgeObjectRecordV1 expected_binding) {
  auto *arena = static_cast<V8TypedObjectArena *>(context);
  auto *record = static_cast<V8TypedObjectRecord *>(expected_binding);
  if (arena == nullptr || record == nullptr || !arena->is_owner_thread() ||
      !arena->owns_record(record) || !record->active ||
      record->finalization_complete ||
      record->native_destroyed.load(std::memory_order_acquire) ||
      !record->engine_object_host_binding_active.load(
          std::memory_order_acquire)) {
    return 0;
  }
  return 1;
}

bool prepare_v8_fused_post_call_context(
    V8TypedObjectArena *receiver_arena,
    const V8TypedReceiverTokenSnapshot *tokens,
    int token_count,
    V8FusedPostCallContext &out) {
  if (receiver_arena == nullptr || tokens == nullptr || token_count <= 0 ||
      token_count > JSBRADGE_TYPED_MAX_ARGS ||
      !jsbradge_engine_typed_host_supports_fused_post_call()) {
    return false;
  }
  const JsBradgeObjectHostV1 *object_host =
      receiver_arena->engine_object_host_for_fused_call();
  const JsBradgeObjectHostSessionV1 object_host_session =
      receiver_arena->engine_object_host_session_for_fused_call();
  if (object_host == nullptr || object_host_session == nullptr ||
      object_host->query_binding_state == nullptr) {
    return false;
  }
  if (receiver_arena->js_turn_journal_active()) {
    return false;
  }
  for (int index = 0; index < token_count; index += 1) {
    const V8TypedReceiverTokenSnapshot &token = tokens[index];
    if (token.arena != receiver_arena || token.candidate == nullptr ||
        token.runtime_epoch == 0 || token.generation == 0 ||
        !receiver_arena->owns_record(token.candidate)) {
      continue;
    }
    V8TypedObjectRecord *record = token.candidate;
    if (!record->active || record->finalization_complete ||
        record->native_destroyed.load(std::memory_order_acquire) ||
        !record->engine_object_host_binding_active.load(
            std::memory_order_acquire) ||
        record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
        !record->node_compatible || record->host_object_key <= 1) {
      continue;
    }
    bool duplicate = false;
    for (int prior = 0; prior < out.count; prior += 1) {
      if (out.tokens[prior].candidate == token.candidate) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) continue;
    if (out.count >= JSBRADGE_TYPED_MAX_ARGS) return false;
    const int target_index = out.count++;
    out.arena = receiver_arena;
    out.tokens[target_index] = token;
    out.states[target_index] = {};
    out.states[target_index].struct_size =
        uint32_t(sizeof(JsBradgeObjectBindingStateV1));
    out.statuses[target_index] =
        JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_NOT_QUERIED;
    out.abi_targets[target_index] = {};
    out.abi_targets[target_index].struct_size =
        uint32_t(sizeof(JsBradgeEngineTypedPostCallTargetV1));
    out.abi_targets[target_index].object_host = object_host;
    out.abi_targets[target_index].object_host_session = object_host_session;
    out.abi_targets[target_index].object =
        reinterpret_cast<JsBradgeEngineObjectPtrV1>(record->host_object_key);
    out.abi_targets[target_index].expected_binding = record;
    out.abi_targets[target_index].out_state = &out.states[target_index];
    out.abi_targets[target_index].out_status = &out.statuses[target_index];
    out.abi_targets[target_index].alive_context = receiver_arena;
    out.abi_targets[target_index].is_alive =
        v8_fused_post_call_target_is_alive;
  }
  if (out.count == 0) return false;
  out.host_context.targets = out.abi_targets.data();
  out.host_context.target_count = uint32_t(out.count);
  out.host_context.enabled = true;
  out.prepared = true;
  return true;
}

class ScopedV8FusedPostCallContext final {
 public:
  explicit ScopedV8FusedPostCallContext(V8FusedPostCallContext *context)
      : context_(context) {
    if (context_ != nullptr && context_->prepared) {
      jsbradge_push_engine_typed_post_call_context(&context_->host_context);
      pushed_ = true;
    }
  }
  ScopedV8FusedPostCallContext(const ScopedV8FusedPostCallContext &) = delete;
  ScopedV8FusedPostCallContext &operator=(
      const ScopedV8FusedPostCallContext &) = delete;
  ~ScopedV8FusedPostCallContext() {
    if (pushed_) {
      jsbradge_pop_engine_typed_post_call_context(&context_->host_context);
    }
  }
  bool fused_completed() const {
    return pushed_ && context_->host_context.fused_completed;
  }
  V8FusedPostCallContext *context() const {
    return fused_completed() ? context_ : nullptr;
  }

 private:
  V8FusedPostCallContext *context_ = nullptr;
  bool pushed_ = false;
};

bool refresh_v8_fused_post_call_target(
    const V8TypedReceiverTokenSnapshot &token,
    V8FusedPostCallContext *context) {
  if (context == nullptr || !context->host_context.fused_completed) return false;
  for (int index = 0; index < context->count; index += 1) {
    if (context->tokens[index].arena != token.arena ||
        context->tokens[index].candidate != token.candidate ||
        context->tokens[index].runtime_epoch != token.runtime_epoch ||
        context->tokens[index].generation != token.generation) {
      continue;
    }
    switch (context->statuses[index]) {
      case JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_STATE:
        return token.arena->apply_js_owned_node_state_after_fused_query(
            token, token.candidate, context->states[index]);
      case JSBRADGE_ENGINE_TYPED_POST_CALL_TARGET_NATIVE_DESTROYED:
        return token.arena->refresh_js_owned_node_state_after_validated_call(
            token, token.candidate);
      default:
        return false;
    }
  }
  return false;
}
#endif

template <bool ValidatedReceiver = false>
bool refresh_v8_typed_node_tokens_after_native_call(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8TypedReceiverTokenSnapshot *argument_tokens,
    int argument_count,
    V8TypedObjectRecord *known_receiver = nullptr,
    bool receiver_lease_held = false
#if JSBRADGE_NATIVE_CALL_SPEED
    , V8FusedPostCallContext *fused_context = nullptr,
    bool receiver_turn_pinned = false
#endif
    ) {
  if (argument_count < 0 || argument_count > JSBRADGE_TYPED_MAX_ARGS ||
      (argument_count != 0 && argument_tokens == nullptr)) {
    return false;
  }
#if JSBRADGE_NATIVE_CALL_SPEED
  // A zero-Object call has no second record to de-duplicate. Keep the same
  // lower-level token/generation/Node-state checks, but avoid the MAX_ARGS
  // visited carrier and closure used by the general multi-object path.
  if (argument_count == 0) {
    // Ordinary method completion must retain receiver ABA/generation proof,
    // but it is not an ownership transition. JS-owned Node binding state is
    // reconciled at GC/free/safepoint boundaries, not after every call.
    ValidatedV8TypedReceiver still_live;
    if (receiver_token.arena == nullptr) return false;
    receiver_token.arena->note_node_token_validation_after_callback();
    return receiver_token.arena != nullptr &&
        (receiver_turn_pinned
            ? receiver_token.arena->receiver_turn_pin_valid(
                receiver_token, receiver_token.candidate)
            : receiver_lease_held
            ? receiver_token.arena->invocation_lease_valid(
                receiver_token.candidate,
                receiver_token.runtime_epoch,
                receiver_token.generation)
            :
        receiver_token.arena->resolve_record_pointer_after_callback_validation(
            receiver_token.candidate,
            receiver_token.runtime_epoch,
            receiver_token.generation,
            still_live));
  }
#endif
  V8TypedObjectArena *visited_arenas[JSBRADGE_TYPED_MAX_ARGS + 1];
  V8TypedObjectRecord *visited_records[JSBRADGE_TYPED_MAX_ARGS + 1];
  int visited_count = 0;
  const auto refresh_once = [&visited_arenas, &visited_records, &visited_count, known_receiver, receiver_lease_held
#if JSBRADGE_NATIVE_CALL_SPEED
      , fused_context, receiver_turn_pinned
#endif
      ](
      const V8TypedReceiverTokenSnapshot &token, bool receiver) -> bool {
    if (token.arena == nullptr || token.candidate == nullptr) return false;
    for (int index = 0; index < visited_count; index += 1) {
      if (visited_arenas[index] == token.arena &&
          visited_records[index] == token.candidate) {
        return true;
      }
    }
#if JSBRADGE_NATIVE_CALL_SPEED
    if (receiver) {
      // Receiver ownership state is not re-queried on ordinary completion;
      // only the callback-local record/generation proof remains here.
      ValidatedV8TypedReceiver still_live;
      token.arena->note_node_token_validation_after_callback();
      if ((receiver_turn_pinned
          ? !token.arena->receiver_turn_pin_valid(token, token.candidate)
          : receiver_lease_held
          ? !token.arena->invocation_lease_valid(
              token.candidate, token.runtime_epoch, token.generation)
          : !token.arena->resolve_record_pointer_after_callback_validation(
              token.candidate,
              token.runtime_epoch,
              token.generation,
              still_live))) return false;
    }
    else if (
        token.arena->js_turn_journal_active() &&
        token.arena->mark_js_owned_node_state_dirty_after_validated_call(
            token,
            token.candidate)) {
      // The wrapper is pinned for this turn; authoritative state is flushed
      // at the existing owner-thread safepoint.
    } else if (
        fused_context != nullptr &&
        refresh_v8_fused_post_call_target(token, fused_context)) {
      // The fused Host already supplied the authoritative state observation.
    } else if (!token.arena->refresh_js_owned_node_state(token)) return false;
#else
    if (!token.arena->refresh_js_owned_node_state(token)) return false;
#endif
    visited_arenas[visited_count] = token.arena;
    visited_records[visited_count] = token.candidate;
    visited_count += 1;
    return true;
  };
  if (!refresh_once(receiver_token, true)) return false;
  for (int index = 0; index < argument_count; index += 1) {
    if (!refresh_once(argument_tokens[index], false)) return false;
  }
  return true;
}

bool refresh_v8_typed_node_snapshots_after_native_call(
    const V8TypedReceiverTokenSnapshot &receiver_token,
    V8TypedCallArgumentSnapshot *argument_snapshots,
    int argument_count
#if JSBRADGE_NATIVE_CALL_SPEED
    , V8FusedPostCallContext *fused_context = nullptr
#endif
    ) {
  if (argument_count < 0 || argument_count > JSBRADGE_TYPED_MAX_ARGS ||
      (argument_count != 0 && argument_snapshots == nullptr)) {
    return false;
  }
  V8TypedReceiverTokenSnapshot object_tokens[JSBRADGE_TYPED_MAX_ARGS];
  int object_count = 0;
  for (int index = 0; index < argument_count; index += 1) {
    if (argument_snapshots[index].has_object_token) {
      object_tokens[object_count++] = argument_snapshots[index].object_token;
    }
  }
  return refresh_v8_typed_node_tokens_after_native_call(
      receiver_token,
      object_tokens,
      object_count
#if JSBRADGE_NATIVE_CALL_SPEED
      , nullptr, false, fused_context
#endif
      );
}

bool v8_value_to_vector3(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector3 &out_value) {
  if (!value->IsObject()) {
    return false;
  }
  v8::Local<v8::Object> object = value.As<v8::Object>();
  v8::Local<v8::Value> x_value;
  v8::Local<v8::Value> y_value;
  v8::Local<v8::Value> z_value;
  if (!object->Get(context, cached_v8_name_x(isolate)).ToLocal(&x_value) ||
      !object->Get(context, cached_v8_name_y(isolate)).ToLocal(&y_value) ||
      !object->Get(context, cached_v8_name_z(isolate)).ToLocal(&z_value)) {
    return false;
  }

  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!read_v8_number(context, x_value, x) ||
      !read_v8_number(context, y_value, y) ||
      !read_v8_number(context, z_value, z)) {
    return false;
  }

  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return true;
}

V8TypedObjectRecord *v8_owned_record_for_opaque(V8TypedGodotObjectOpaque *opaque) {
  return opaque == nullptr ? nullptr : opaque->owner_record;
}

JsBradgeTypedError validate_v8_typed_object(
    V8TypedGodotObjectOpaque *opaque,
    Object *&out_object) {
  out_object = nullptr;
  if (opaque == nullptr || opaque->arena == nullptr || opaque->owner_record == nullptr) {
    return JsBradgeTypedError::JSB_OBJECT_DISPOSED;
  }
  return opaque->arena->validate(opaque->owner_record, opaque->registry, out_object);
}

bool ensure_v8_typed_object_handle(V8TypedGodotObjectOpaque *opaque) {
  return opaque != nullptr && opaque->arena != nullptr && opaque->owner_record != nullptr &&
      opaque->arena->ensure_handle(opaque->owner_record);
}

bool direct_v8_typed_method_to_native(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const ValidatedV8TypedReceiver &receiver,
    const JsBradgeValidatedObjectCall &validated,
    const V8DirectTypedMethodData &method_data,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    V8TypedCallArgumentSnapshot *argument_snapshots,
    int argument_count,
    JsBradgeTypedCallFrame &typed_args,
    v8::Local<v8::Array> original_args,
    bool requires_original_args,
    v8::ReturnValue<v8::Value> return_value,
    JsBradgeTypedCallResult &out_result) {
  if (receiver.registry == nullptr ||
      jsbradge_validated_engine_object(validated.receiver) == nullptr) {
    return false;
  }
  // output 的事务提交和额外 vararg 是实参语义，不是尝试失败后的回退。
  // 普通无输出调用直接执行注册期绑定的 thunk，保留原 cached 入口的
  // 所有局部验证，但不再经第二个 registry forwarding adapter。
  const bool use_full_registry_dispatch = method_data.container_transaction || typed_args.has_output_descriptors() ||
      (method_data.is_vararg && typed_args.size() > method_data.argument_count);
#if JSBRADGE_NATIVE_CALL_SPEED
  V8TypedReceiverTokenSnapshot fused_tokens[JSBRADGE_TYPED_MAX_ARGS];
  int fused_token_count = 0;
  for (int index = 0; index < argument_count; index += 1) {
    if (argument_snapshots[index].has_object_token) {
      fused_tokens[fused_token_count++] = argument_snapshots[index].object_token;
    }
  }
  V8FusedPostCallContext fused_context;
  prepare_v8_fused_post_call_context(
      receiver_token.arena,
      fused_tokens,
      fused_token_count,
      fused_context);
  ScopedV8FusedPostCallContext fused_scope(&fused_context);
#endif
  if (use_full_registry_dispatch) {
    receiver.registry->note_v8_method_plan_dispatch();
    out_result = receiver.registry->call_typed_method_v2_validated(
        receiver.class_id, method_data.method_id, validated, typed_args);
  } else {
    typed_args.clear_mutations();
    if (method_data.thunk == nullptr || receiver.class_id == 0 ||
        method_data.declaring_class_id == 0 ||
        validated.method_call_kind != JsBradgeTypedMethodCallKind::INSTANCE ||
        validated.registry != receiver.registry || !validated.receiver.resolved ||
        validated.receiver.class_id != receiver.class_id ||
        jsbradge_validated_engine_object(validated.receiver) == nullptr ||
        typed_args.has_output_descriptors()) {
      out_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
      out_result.message = JsBradgeTypedHandleStore::error_message(out_result.error);
      return false;
    }
    receiver.registry->note_generated_method_dispatch();
    receiver.registry->note_v8_method_plan_dispatch();
    out_result = method_data.thunk(
        receiver.registry->method_plan_handle_store(), validated, typed_args);
  }
  if (out_result.error != JsBradgeTypedError::OK) return false;
  if (!refresh_v8_typed_node_snapshots_after_native_call(
          receiver_token,
          argument_snapshots,
          argument_count
#if JSBRADGE_NATIVE_CALL_SPEED
          , fused_scope.context()
#endif
          )) {
    out_result.error = JsBradgeTypedError::JSB_OBJECT_DISPOSED;
    out_result.message =
        "Typed Godot Node binding state did not converge after native dispatch.";
    return false;
  }
  const bool has_output_descriptors = typed_args.has_output_descriptors();
  if (!requires_original_args) {
    return_value.Set(typed_return_to_v8_value(
        isolate,
        context,
        receiver.registry,
        out_result.value,
        nullptr));
  } else {
    return_value.Set(has_output_descriptors
        ? make_v8_call_outcome(
            isolate, context, receiver.registry, out_result, typed_args, original_args)
        : typed_return_to_v8_value_with_frame(
            isolate,
            context,
            receiver.registry,
            out_result.value,
            typed_args,
            original_args));
  }
  return true;
}

bool direct_v8_typed_property_get_to_native(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const ValidatedV8TypedReceiver &receiver,
    const JsBradgeValidatedObjectCall &validated,
    const V8DirectTypedPropertyData &property_data,
    v8::ReturnValue<v8::Value> return_value,
    JsBradgeTypedCallResult &out_result) {
  const JsBradgeEngineObjectV1 engine_receiver =
      jsbradge_validated_engine_object(validated.receiver);
  if (receiver.registry == nullptr || engine_receiver == nullptr) return false;
  if (property_data.scalar_kind != JsBradgeTypedScalarKind::NONE &&
      property_data.scalar_getter != nullptr) {
    JsBradgeTypedScalarValue scalar_value;
    if (!property_data.scalar_getter(engine_receiver, scalar_value)) {
      out_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    receiver.registry->note_generated_property_dispatch();
    return_value.Set(typed_scalar_to_v8_value(
        isolate, property_data.scalar_kind, scalar_value));
    out_result = JsBradgeTypedCallResult();
    return true;
  }
  if (property_data.flat_value_kind != JsBradgeTypedFlatValueKind::NONE &&
      property_data.flat_getter != nullptr) {
    JsBradgeTypedFlatValue flat_value;
    if (!property_data.flat_getter(engine_receiver, flat_value) ||
        flat_value.kind != property_data.flat_value_kind) {
      out_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    receiver.registry->note_generated_property_dispatch();
    return_value.Set(typed_flat_value_to_v8_value(isolate, context, flat_value));
    out_result = JsBradgeTypedCallResult();
    return true;
  }
  if (property_data.native_variant_getter != nullptr) {
    Variant native_value;
    if (!property_data.native_variant_getter(
            engine_receiver, native_value)) {
      out_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    receiver.registry->note_generated_property_dispatch();
    return_value.Set(make_v8_native_variant_value(
        isolate, context, receiver.registry, native_value));
    out_result = JsBradgeTypedCallResult();
    return true;
  }
  out_result = receiver.registry->call_cached_typed_property_get_validated(
      property_data.getter_thunk,
      receiver.class_id,
      property_data.declaring_class_id,
      validated);
  if (out_result.error != JsBradgeTypedError::OK) return false;
  return_value.Set(typed_return_to_v8_value(
      isolate, context, receiver.registry, out_result.value, nullptr));
  return true;
}

bool direct_v8_typed_property_set_to_native(
    const ValidatedV8TypedReceiver &receiver,
    const JsBradgeValidatedObjectCall &validated,
    const V8DirectTypedPropertyData &property_data,
    const JsBradgeTypedScalarValue *scalar_value,
    const JsBradgeTypedFlatValue *flat_value,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  const JsBradgeEngineObjectV1 engine_receiver =
      jsbradge_validated_engine_object(validated.receiver);
  if (receiver.registry == nullptr || engine_receiver == nullptr) return false;
  if (scalar_value != nullptr &&
      property_data.scalar_kind != JsBradgeTypedScalarKind::NONE &&
      property_data.scalar_setter != nullptr) {
    if (!property_data.scalar_setter(engine_receiver, *scalar_value)) {
      out_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    receiver.registry->note_generated_property_dispatch();
    out_result = JsBradgeTypedCallResult();
    return true;
  }
  if (flat_value != nullptr &&
      property_data.flat_value_kind != JsBradgeTypedFlatValueKind::NONE &&
      property_data.flat_setter != nullptr) {
    if (flat_value->kind != property_data.flat_value_kind ||
        !property_data.flat_setter(engine_receiver, *flat_value)) {
      out_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
      return false;
    }
    receiver.registry->note_generated_property_dispatch();
    out_result = JsBradgeTypedCallResult();
    return true;
  }
  out_result = receiver.registry->call_cached_typed_property_set_validated(
      property_data.setter_thunk,
      receiver.class_id,
      property_data.declaring_class_id,
      validated,
      args,
      arg_count);
  return out_result.error == JsBradgeTypedError::OK;
}

bool direct_v8_typed_signal_to_native(
    const ValidatedV8TypedReceiver &receiver,
    const JsBradgeValidatedObjectCall &validated,
    uint32_t signal_id,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  if (receiver.registry == nullptr ||
      jsbradge_require_validated_native_ptr(validated.receiver) == nullptr) {
    return false;
  }
  out_result = receiver.registry->call_typed_signal_connect_validated(
      receiver.class_id, signal_id, validated, args, arg_count);
  return out_result.error == JsBradgeTypedError::OK;
}

bool direct_v8_typed_signal_query_to_native(
    const ValidatedV8TypedReceiver &receiver,
    const JsBradgeValidatedObjectCall &validated,
    uint32_t signal_id,
    const JsBradgeTypedValue *args,
    int arg_count,
    JsBradgeTypedCallResult &out_result) {
  if (receiver.registry == nullptr ||
      jsbradge_require_validated_native_ptr(validated.receiver) == nullptr) {
    return false;
  }
  out_result = receiver.registry->call_typed_signal_is_connected_validated(
      receiver.class_id, signal_id, validated, args, arg_count);
  return out_result.error == JsBradgeTypedError::OK;
}

bool dispatch_v8_generated_destructive_method(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> receiver,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    uint32_t method_id,
    JsBradgeTypedDirectObjectMethodThunk direct_destructive_thunk,
    JsBradgeTypedDisposalMode disposal_mode,
    int argument_count,
    bool require_stable_callback,
    uint32_t expected_callback_class_id,
    v8::Local<v8::Value> callback_data,
    v8::ReturnValue<v8::Value> return_value,
    JsBradgeTypedCallResult &out_result) {
  const auto fail = [&](JsBradgeTypedError error, const String &message) {
    out_result.error = error;
    out_result.message = message;
    return false;
  };
  if (receiver_token.arena == nullptr ||
      disposal_mode != JsBradgeTypedDisposalMode::DEFERRED_QUEUE_FREE ||
      argument_count != 0) {
    return fail(
        JsBradgeTypedError::JSB_TYPE_MISMATCH,
        "JSB_DESTRUCTIVE_METHOD_DISPOSAL_MODE_MISMATCH");
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  V8ValidatedDisposalTicket ticket;
  const JsBradgeTypedError ticket_error =
      receiver_token.arena->prepare_disposal_ticket(
          receiver_token.candidate,
          registry,
          receiver_token.runtime_epoch,
          receiver_token.generation,
          ticket);
  if (ticket_error != JsBradgeTypedError::OK || ticket.record == nullptr ||
      ticket.object == nullptr || ticket.registry == nullptr) {
    return fail(
        JsBradgeTypedError::JSB_OBJECT_DISPOSED,
        "Typed Godot object was disposed before destructive dispatch.");
  }
  const uint32_t class_id = ticket.record->opaque.class_id;
  if (require_stable_callback) {
    V8DirectTypedMethodDispatchData *method_dispatch =
        static_cast<V8DirectTypedMethodDispatchData *>(decode_v8_callback_data(
            isolate,
            callback_data,
            V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
            V8CallbackSlotRole::METHOD));
    const V8DirectTypedMethodData *method =
        method_dispatch == nullptr ? nullptr : method_dispatch->method;
    const bool matching_plan = method != nullptr &&
        method_dispatch->class_id == expected_callback_class_id &&
        method_dispatch->class_id == class_id &&
        method->method_id == method_id && method->disposal_mode == disposal_mode &&
        argument_count >= method->required_argument_count &&
        argument_count <= (method->is_vararg
            ? JSBRADGE_TYPED_MAX_ARGS
            : method->argument_count);
    if (!matching_plan) {
      return fail(
          JsBradgeTypedError::JSB_METHOD_NOT_BOUND,
          "Typed Godot destructive method callback data is stale.");
    }
  }
  JsBradgeValidatedObjectCall validated;
  validated.registry = ticket.registry;
  validated.receiver = {ticket.object, class_id, true};
  if (!receiver_token.arena->commit_validated_deferred_disposal(
          ticket,
          [&]() -> JsBradgeTypedCallResult {
            if (direct_destructive_thunk != nullptr) {
              if (!direct_destructive_thunk(validated)) {
                out_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
                out_result.message = "JSB_DESTRUCTIVE_METHOD_DIRECT_THUNK_REJECTED";
                return out_result;
              }
              ticket.registry->note_generated_method_dispatch();
              out_result = JsBradgeTypedCallResult();
              return out_result;
            }
            JsBradgeTypedCallFrame frame;
            out_result = ticket.registry->call_typed_destructive_method_validated(
                class_id,
                method_id,
                disposal_mode,
                validated,
                frame);
            return out_result;
          })) {
    if (out_result.error == JsBradgeTypedError::OK) {
      out_result = receiver_token.arena->last_signal_lifecycle_failure();
    }
    if (out_result.error == JsBradgeTypedError::OK) {
      return fail(
          JsBradgeTypedError::JSB_OBJECT_DISPOSED,
          "Typed Godot deferred disposal transaction did not commit.");
    }
    return false;
  }
  clear_v8_typed_object_token(isolate, receiver);
  return_value.Set(typed_return_to_v8_value(
      isolate, context, ticket.registry, out_result.value, nullptr));
  return true;
}

void v8_typed_object_class_id_metadata(
    v8::Local<v8::Name> property,
    const v8::PropertyCallbackInfo<v8::Value> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  v8::Local<v8::Object> receiver = info.This();
  ValidatedV8TypedReceiver validated;
  if (!decode_v8_typed_object_receiver(isolate, receiver, validated)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "metadata get");
    return;
  }
  info.GetReturnValue().Set(v8::Uint32::New(info.GetIsolate(), validated.class_id));
}

v8::Local<v8::Value> make_v8_typed_godot_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle,
    Object *native_ptr,
    bool owns_native_object) {
  return materialize_v8_typed_object(
      isolate,
      context,
      registry,
      class_id,
      object_handle,
      owns_handle,
      native_ptr,
      owns_native_object);
}

void release_untransferred_v8_typed_object(
    V8TypedObjectArena *arena,
    JsBradgeTypedBindingRegistry *registry,
    uint64_t object_handle,
    bool owns_handle,
    Object *native_ptr,
    bool owns_native_object,
    bool native_destroyed = false) {
  if (owns_handle && object_handle != 0 && registry != nullptr) {
    if (native_destroyed) {
      // 发布失败回滚可能已释放原生所有权；句柄仅撤销记录，不能再次 unref。
      registry->release_validated_object(object_handle, nullptr, true);
    } else {
      registry->release_object(object_handle);
    }
  } else if (owns_native_object && native_ptr != nullptr && !native_destroyed) {
    if (arena != nullptr) {
      arena->abort_constructed_object(native_ptr);
    }
  }
}

v8::Local<v8::Value> materialize_v8_typed_record(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8TypedObjectRecord *record) {
  if (record == nullptr) return v8::Null(isolate);
  if (!record->js_object.IsEmpty()) return record->js_object.Get(isolate);

  v8::Local<v8::ObjectTemplate> object_template;
  v8::Local<v8::Object> typed_object;
  if (!make_v8_typed_object_template(isolate, record->opaque.class_id)
           .ToLocal(&object_template) ||
      !object_template->NewInstance(context).ToLocal(&typed_object)) {
    return v8::Null(isolate);
  }
  if (!write_v8_typed_object_token(isolate, typed_object, record) ||
      !watch_v8_typed_object(isolate, &record->opaque, typed_object)) {
    clear_v8_typed_object_token(isolate, typed_object);
    return v8::Null(isolate);
  }
  return typed_object;
}

v8::Local<v8::Value> materialize_v8_engine_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    JsBradgeEngineObjectV1 engine_object) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (registry == nullptr || arena == nullptr ||
      arena->binding_registry() != registry || engine_object == nullptr) {
    return v8::Null(isolate);
  }

  V8TypedObjectRecord *record =
      arena->find_engine_identity_record(engine_object);
  if (record != nullptr) {
    return materialize_v8_typed_record(isolate, context, record);
  }

  Object *object = internal::get_object_instance_binding(
      reinterpret_cast<GodotObject *>(engine_object));
  if (object == nullptr) return v8::Null(isolate);
  const uint32_t dynamic_class_id = jsbradge_typed_class_id_for_object(object);
  if (dynamic_class_id != 0) class_id = dynamic_class_id;
  return materialize_v8_typed_object(
      isolate,
      context,
      registry,
      class_id,
      0,
      false,
      object,
      false,
      true);
}

v8::Local<v8::Value> materialize_v8_typed_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    uint64_t object_handle,
    bool owns_handle,
    Object *native_ptr,
    bool owns_native_object,
    bool identity_already_checked) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (registry == nullptr || (object_handle == 0 && native_ptr == nullptr)) {
    release_untransferred_v8_typed_object(
        arena,
        registry,
        object_handle,
        owns_handle,
        native_ptr,
        owns_native_object);
    return v8::Null(isolate);
  }
  if (arena == nullptr) {
    release_untransferred_v8_typed_object(
        arena,
        registry,
        object_handle,
        owns_handle,
        native_ptr,
        owns_native_object);
    return v8::Null(isolate);
  }
  Object *object = native_ptr != nullptr
      ? native_ptr
      : registry->resolve_object_ptr_for_lifetime_guard(object_handle, class_id);
  if (object == nullptr) {
    release_untransferred_v8_typed_object(
        arena,
        registry,
        object_handle,
        owns_handle,
        native_ptr,
        owns_native_object);
    return v8::Null(isolate);
  }
  if (!owns_native_object) {
    const uint32_t dynamic_class_id = jsbradge_typed_class_id_for_object(object);
    if (dynamic_class_id != 0) class_id = dynamic_class_id;
  }

  // Identity lookup must precede V8 receiver creation. The Object Host session
  // returns the stable record even after a weak Global has been cleared, so a
  // cache hit never needs a godot-cpp wrapper or a second host lookup.
  bool host_identity_checked = identity_already_checked;
  if (!owns_native_object && !host_identity_checked) {
    V8TypedObjectRecord *existing_identity =
        arena->find_identity_record(object);
    host_identity_checked = true;
    if (existing_identity != nullptr) {
      if (owns_handle && object_handle != 0) registry->release_object(object_handle);
      return materialize_v8_typed_record(
          isolate,
          context,
          existing_identity);
    }
  }

  v8::Local<v8::Object> typed_object;
  v8::Local<v8::ObjectTemplate> object_template;
  if (!make_v8_typed_object_template(isolate, class_id).ToLocal(&object_template) ||
      !object_template->NewInstance(context).ToLocal(&typed_object)) {
    release_untransferred_v8_typed_object(
        arena,
        registry,
        object_handle,
        owns_handle,
        native_ptr,
        owns_native_object);
    return v8::Null(isolate);
  }
  V8TypedObjectRecord *existing_identity = nullptr;
  V8TypedObjectAllocationFailure allocation_failure =
      V8TypedObjectAllocationFailure::NONE;
  V8TypedObjectRecord *record = arena->allocate(
      class_id,
      object_handle,
      owns_handle,
      object,
      owns_native_object,
      host_identity_checked,
      &existing_identity,
      &allocation_failure);
  if (record == nullptr) {
    if (existing_identity != nullptr) {
      if (owns_handle && object_handle != 0) registry->release_object(object_handle);
      return materialize_v8_typed_record(
          isolate,
          context,
          existing_identity);
    }
    release_untransferred_v8_typed_object(
        arena,
        registry,
        object_handle,
        owns_handle,
        native_ptr,
        owns_native_object,
        allocation_failure == V8TypedObjectAllocationFailure::NATIVE_DESTROYED);
    return v8::Null(isolate);
  }
  V8TypedGodotObjectOpaque *opaque = &record->opaque;
  if (!write_v8_typed_object_token(isolate, typed_object, record) ||
      !watch_v8_typed_object(isolate, opaque, typed_object)) {
    clear_v8_typed_object_token(isolate, typed_object);
    arena->dispose(record);
    return v8::Null(isolate);
  }
  return typed_object;
}

v8::Local<v8::ObjectTemplate> make_v8_typed_rid_template(v8::Isolate *isolate) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (arena == nullptr) return v8::ObjectTemplate::New(isolate);
  v8::Local<v8::ObjectTemplate> cached = arena->find_rid_template();
  if (!cached.IsEmpty()) return cached;
  v8::Local<v8::ObjectTemplate> object_template = v8::ObjectTemplate::New(isolate);
  object_template->SetInternalFieldCount(1);
  arena->cache_rid_template(object_template);
  return object_template;
}

v8::Local<v8::Object> make_v8_typed_rid_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const RID &rid) {
  v8::Local<v8::Object> object;
  if (!make_v8_typed_rid_template(isolate)->NewInstance(context).ToLocal(&object)) {
    return v8::Object::New(isolate);
  }

  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  V8OwnedTypedRid *raw_record = arena == nullptr ? nullptr : arena->own_rid(rid);
  if (raw_record == nullptr) return v8::Object::New(isolate);

  object->SetAlignedPointerInInternalField(0, raw_record);
  object->Set(context, make_v8_ascii_string(isolate, "__godotType"), make_v8_ascii_string(isolate, "RID")).Check();
  object->Set(
      context,
      make_v8_ascii_string(isolate, "id"),
      v8::BigInt::NewFromUnsigned(isolate, uint64_t(rid.get_id()))).Check();
  object->Set(context, make_v8_ascii_string(isolate, "valid"), v8::Boolean::New(isolate, rid.is_valid())).Check();
  raw_record->js_object.Reset(isolate, object);
  raw_record->js_object.SetWeak(raw_record, v8_typed_rid_weak_callback, v8::WeakCallbackType::kParameter);
  return object;
}

void set_v8_godot_type(v8::Isolate *isolate, v8::Local<v8::Context> context, v8::Local<v8::Object> object, const char *type) {
  object->Set(context, make_v8_ascii_string(isolate, "__godotType"), make_v8_ascii_string(isolate, type)).Check();
}

v8::Local<v8::Object> native_value_prototype(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8NativeValuePrototype type,
    const char *type_name) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (arena == nullptr) {
    throw_typed_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Primitive value prototype cache is unavailable.");
    return v8::Object::New(isolate);
  }
  v8::Local<v8::Object> cached = arena->native_value_prototype(type);
  if (!cached.IsEmpty()) return cached;

  v8::Local<v8::Value> registry_value;
  v8::Local<v8::Value> prototype_value;
  if (!context->Global()->Get(
          context,
          make_v8_ascii_string(isolate, "__jsbradgeNativeValuePrototypesV1")).ToLocal(&registry_value) ||
      !registry_value->IsObject() ||
      !registry_value.As<v8::Object>()->Get(
          context,
          make_v8_ascii_string(isolate, type_name)).ToLocal(&prototype_value) ||
      !prototype_value->IsObject()) {
    throw_typed_error(
        isolate,
        "JSB_NATIVE_VALUE_PROTOTYPE_UNAVAILABLE",
        String("Primitive value prototype is unavailable: ") + type_name);
    return v8::Object::New(isolate);
  }
  v8::Local<v8::Object> prototype = prototype_value.As<v8::Object>();
  arena->cache_native_value_prototype(type, prototype);
  return prototype;
}

template <size_t ComponentCount>
v8::Local<v8::Object> make_v8_flat_value_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8CachedName type_slot,
    V8NativeValuePrototype prototype_slot,
    const char *type,
    const std::array<v8::Local<v8::Name>, ComponentCount> &component_names,
    const std::array<v8::Local<v8::Value>, ComponentCount> &component_values) {
  std::array<v8::Local<v8::Name>, ComponentCount + 1> names;
  std::array<v8::Local<v8::Value>, ComponentCount + 1> values;
  names[0] = cached_v8_name_godot_type(isolate);
  values[0] = cached_v8_type_name(isolate, type_slot, type);
  for (size_t index = 0; index < ComponentCount; index += 1) {
    names[index + 1] = component_names[index];
    values[index + 1] = component_values[index];
  }
  return v8::Object::New(
      isolate,
      native_value_prototype(isolate, context, prototype_slot, type),
      names.data(),
      values.data(),
      names.size());
}

v8::Local<v8::Object> make_v8_vector2_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y) {
  (void)context;
  return make_v8_flat_value_object<2>(
      isolate,
      context,
      V8CachedName::TYPE_VECTOR2,
      V8NativeValuePrototype::VECTOR2,
      "Vector2",
      {cached_v8_name_x(isolate), cached_v8_name_y(isolate)},
      {v8::Number::New(isolate, x), v8::Number::New(isolate, y)});
}

v8::Local<v8::Object> make_v8_vector2i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, int32_t x, int32_t y) {
  (void)context;
  return make_v8_flat_value_object<2>(
      isolate,
      context,
      V8CachedName::TYPE_VECTOR2I,
      V8NativeValuePrototype::VECTOR2I,
      "Vector2i",
      {cached_v8_name_x(isolate), cached_v8_name_y(isolate)},
      {v8::Integer::New(isolate, x), v8::Integer::New(isolate, y)});
}

v8::Local<v8::Object> make_v8_vector3_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z) {
  (void)context;
  return make_v8_flat_value_object<3>(
      isolate,
      context,
      V8CachedName::TYPE_VECTOR3,
      V8NativeValuePrototype::VECTOR3,
      "Vector3",
      {cached_v8_name_x(isolate), cached_v8_name_y(isolate), cached_v8_name_z(isolate)},
      {v8::Number::New(isolate, x), v8::Number::New(isolate, y), v8::Number::New(isolate, z)});
}

v8::Local<v8::Object> make_v8_vector3i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, int32_t x, int32_t y, int32_t z) {
  (void)context;
  return make_v8_flat_value_object<3>(
      isolate,
      context,
      V8CachedName::TYPE_VECTOR3I,
      V8NativeValuePrototype::VECTOR3I,
      "Vector3i",
      {cached_v8_name_x(isolate), cached_v8_name_y(isolate), cached_v8_name_z(isolate)},
      {v8::Integer::New(isolate, x), v8::Integer::New(isolate, y), v8::Integer::New(isolate, z)});
}

v8::Local<v8::Object> make_v8_vector4_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z, real_t w) {
  (void)context;
  return make_v8_flat_value_object<4>(
      isolate,
      context,
      V8CachedName::TYPE_VECTOR4,
      V8NativeValuePrototype::VECTOR4,
      "Vector4",
      {cached_v8_name_x(isolate), cached_v8_name_y(isolate), cached_v8_name_z(isolate), cached_v8_name_w(isolate)},
      {v8::Number::New(isolate, x), v8::Number::New(isolate, y), v8::Number::New(isolate, z), v8::Number::New(isolate, w)});
}

v8::Local<v8::Object> make_v8_vector4i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, int32_t x, int32_t y, int32_t z, int32_t w) {
  (void)context;
  return make_v8_flat_value_object<4>(
      isolate,
      context,
      V8CachedName::TYPE_VECTOR4I,
      V8NativeValuePrototype::VECTOR4I,
      "Vector4i",
      {cached_v8_name_x(isolate), cached_v8_name_y(isolate), cached_v8_name_z(isolate), cached_v8_name_w(isolate)},
      {v8::Integer::New(isolate, x), v8::Integer::New(isolate, y), v8::Integer::New(isolate, z), v8::Integer::New(isolate, w)});
}

v8::Local<v8::Object> make_v8_quaternion_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t x, real_t y, real_t z, real_t w) {
  (void)context;
  return make_v8_flat_value_object<4>(
      isolate,
      context,
      V8CachedName::TYPE_QUATERNION,
      V8NativeValuePrototype::QUATERNION,
      "Quaternion",
      {cached_v8_name_x(isolate), cached_v8_name_y(isolate), cached_v8_name_z(isolate), cached_v8_name_w(isolate)},
      {v8::Number::New(isolate, x), v8::Number::New(isolate, y), v8::Number::New(isolate, z), v8::Number::New(isolate, w)});
}

v8::Local<v8::Object> make_v8_color_object(v8::Isolate *isolate, v8::Local<v8::Context> context, real_t r, real_t g, real_t b, real_t a) {
  (void)context;
  return make_v8_flat_value_object<4>(
      isolate,
      context,
      V8CachedName::TYPE_COLOR,
      V8NativeValuePrototype::COLOR,
      "Color",
      {cached_v8_name_r(isolate), cached_v8_name_g(isolate), cached_v8_name_b(isolate), cached_v8_name_a(isolate)},
      {v8::Number::New(isolate, r), v8::Number::New(isolate, g), v8::Number::New(isolate, b), v8::Number::New(isolate, a)});
}

v8::Local<v8::Object> make_v8_native_value_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8NativeValuePrototype prototype_slot,
    const char *type_name) {
  v8::Local<v8::Object> object = v8::Object::New(
      isolate,
      native_value_prototype(
          isolate,
          context,
          prototype_slot,
          type_name),
      nullptr,
      nullptr,
      0);
  set_v8_godot_type(isolate, context, object, type_name);
  return object;
}

v8::Local<v8::Object> make_v8_basis_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedBasis &basis) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::BASIS, "Basis");
  object->Set(context, cached_v8_name_x(isolate), make_v8_vector3_object(isolate, context, basis.x.x, basis.x.y, basis.x.z)).Check();
  object->Set(context, cached_v8_name_y(isolate), make_v8_vector3_object(isolate, context, basis.y.x, basis.y.y, basis.y.z)).Check();
  object->Set(context, cached_v8_name_z(isolate), make_v8_vector3_object(isolate, context, basis.z.x, basis.z.y, basis.z.z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_plane_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedPlane &plane) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::PLANE, "Plane");
  object->Set(context, make_v8_ascii_string(isolate, "normal"), make_v8_vector3_object(isolate, context, plane.normal.x, plane.normal.y, plane.normal.z)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "d"), v8::Number::New(isolate, plane.d)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_transform2d_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedTransform2D &transform) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::TRANSFORM2D, "Transform2D");
  object->Set(context, cached_v8_name_x(isolate), make_v8_vector2_object(isolate, context, transform.x.x, transform.x.y)).Check();
  object->Set(context, cached_v8_name_y(isolate), make_v8_vector2_object(isolate, context, transform.y.x, transform.y.y)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "origin"), make_v8_vector2_object(isolate, context, transform.origin.x, transform.origin.y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_transform3d_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedTransform3D &transform) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::TRANSFORM3D, "Transform3D");
  object->Set(context, make_v8_ascii_string(isolate, "basis"), make_v8_basis_object(isolate, context, transform.basis)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "origin"), make_v8_vector3_object(isolate, context, transform.origin.x, transform.origin.y, transform.origin.z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_rect2_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedRect2 &rect) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::RECT2, "Rect2");
  object->Set(context, make_v8_ascii_string(isolate, "position"), make_v8_vector2_object(isolate, context, rect.position.x, rect.position.y)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "size"), make_v8_vector2_object(isolate, context, rect.size.x, rect.size.y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_rect2i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedRect2i &rect) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::RECT2I, "Rect2i");
  object->Set(context, make_v8_ascii_string(isolate, "position"), make_v8_vector2i_object(isolate, context, rect.position.x, rect.position.y)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "size"), make_v8_vector2i_object(isolate, context, rect.size.x, rect.size.y)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_aabb_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedAABB &aabb) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::AABB, "AABB");
  object->Set(context, make_v8_ascii_string(isolate, "position"), make_v8_vector3_object(isolate, context, aabb.position.x, aabb.position.y, aabb.position.z)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "size"), make_v8_vector3_object(isolate, context, aabb.size.x, aabb.size.y, aabb.size.z)).Check();
  return object;
}

v8::Local<v8::Object> make_v8_projection_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const JsBradgeTypedProjection &projection) {
  v8::Local<v8::Object> object = make_v8_native_value_object(
      isolate, context, V8NativeValuePrototype::PROJECTION, "Projection");
  object->Set(context, cached_v8_name_x(isolate), make_v8_vector4_object(isolate, context, projection.x.x, projection.x.y, projection.x.z, projection.x.w)).Check();
  object->Set(context, cached_v8_name_y(isolate), make_v8_vector4_object(isolate, context, projection.y.x, projection.y.y, projection.y.z, projection.y.w)).Check();
  object->Set(context, cached_v8_name_z(isolate), make_v8_vector4_object(isolate, context, projection.z.x, projection.z.y, projection.z.z, projection.z.w)).Check();
  object->Set(context, make_v8_ascii_string(isolate, "w"), make_v8_vector4_object(isolate, context, projection.w.x, projection.w.y, projection.w.z, projection.w.w)).Check();
  return object;
}

// native 返回仅暂存对应标量 POD，并复用既有 JS 布局；不构造 dense 载体。
JsBradgeTypedBasis native_basis_to_v8_components(const Basis &basis) {
  const Vector3 x = basis.get_column(0);
  const Vector3 y = basis.get_column(1);
  const Vector3 z = basis.get_column(2);
  return JsBradgeTypedBasis{
      JsBradgeTypedVector3{x.x, x.y, x.z},
      JsBradgeTypedVector3{y.x, y.y, y.z},
      JsBradgeTypedVector3{z.x, z.y, z.z}};
}

v8::Local<v8::Object> make_v8_basis_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const Basis &basis) {
  return make_v8_basis_object(isolate, context, native_basis_to_v8_components(basis));
}

v8::Local<v8::Object> make_v8_plane_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const Plane &plane) {
  return make_v8_plane_object(isolate, context, JsBradgeTypedPlane{
      JsBradgeTypedVector3{plane.normal.x, plane.normal.y, plane.normal.z}, plane.d});
}

v8::Local<v8::Object> make_v8_transform2d_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const Transform2D &transform) {
  const Vector2 origin = transform.get_origin();
  return make_v8_transform2d_object(isolate, context, JsBradgeTypedTransform2D{
      JsBradgeTypedVector2{transform[0].x, transform[0].y},
      JsBradgeTypedVector2{transform[1].x, transform[1].y},
      JsBradgeTypedVector2{origin.x, origin.y}});
}

v8::Local<v8::Object> make_v8_transform3d_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const Transform3D &transform) {
  return make_v8_transform3d_object(isolate, context, JsBradgeTypedTransform3D{
      native_basis_to_v8_components(transform.basis),
      JsBradgeTypedVector3{transform.origin.x, transform.origin.y, transform.origin.z}});
}

v8::Local<v8::Object> make_v8_rect2_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const Rect2 &rect) {
  return make_v8_rect2_object(isolate, context, JsBradgeTypedRect2{
      JsBradgeTypedVector2{rect.position.x, rect.position.y},
      JsBradgeTypedVector2{rect.size.x, rect.size.y}});
}

v8::Local<v8::Object> make_v8_rect2i_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const Rect2i &rect) {
  return make_v8_rect2i_object(isolate, context, JsBradgeTypedRect2i{
      JsBradgeTypedVector2i{rect.position.x, rect.position.y},
      JsBradgeTypedVector2i{rect.size.x, rect.size.y}});
}

v8::Local<v8::Object> make_v8_aabb_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const AABB &aabb) {
  return make_v8_aabb_object(isolate, context, JsBradgeTypedAABB{
      JsBradgeTypedVector3{aabb.position.x, aabb.position.y, aabb.position.z},
      JsBradgeTypedVector3{aabb.size.x, aabb.size.y, aabb.size.z}});
}

v8::Local<v8::Object> make_v8_projection_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const Projection &projection) {
  return make_v8_projection_object(isolate, context, JsBradgeTypedProjection{
      JsBradgeTypedVector4{projection[0].x, projection[0].y, projection[0].z, projection[0].w},
      JsBradgeTypedVector4{projection[1].x, projection[1].y, projection[1].z, projection[1].w},
      JsBradgeTypedVector4{projection[2].x, projection[2].y, projection[2].z, projection[2].w},
      JsBradgeTypedVector4{projection[3].x, projection[3].y, projection[3].z, projection[3].w}});
}

v8::Local<v8::Value> typed_flat_value_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const JsBradgeTypedFlatValue &value) {
  const double *real = value.real_components;
  const int64_t *integer = value.integer_components;
  const auto as_real = [](double component) {
    return static_cast<real_t>(component);
  };
  const auto make_vector2 = [&as_real](double x, double y) {
    JsBradgeTypedVector2 vector;
    vector.x = as_real(x);
    vector.y = as_real(y);
    return vector;
  };
  const auto make_vector3 = [&as_real](double x, double y, double z) {
    JsBradgeTypedVector3 vector;
    vector.x = as_real(x);
    vector.y = as_real(y);
    vector.z = as_real(z);
    return vector;
  };
  const auto make_vector4 = [&as_real](double x, double y, double z, double w) {
    JsBradgeTypedVector4 vector;
    vector.x = as_real(x);
    vector.y = as_real(y);
    vector.z = as_real(z);
    vector.w = as_real(w);
    return vector;
  };
  switch (value.kind) {
    case JsBradgeTypedFlatValueKind::VECTOR2:
      return make_v8_vector2_object(isolate, context, as_real(real[0]), as_real(real[1]));
    case JsBradgeTypedFlatValueKind::VECTOR2I:
      return make_v8_vector2i_object(isolate, context, int32_t(integer[0]), int32_t(integer[1]));
    case JsBradgeTypedFlatValueKind::VECTOR3:
      return make_v8_vector3_object(
          isolate, context, as_real(real[0]), as_real(real[1]), as_real(real[2]));
    case JsBradgeTypedFlatValueKind::VECTOR3I:
      return make_v8_vector3i_object(
          isolate, context, int32_t(integer[0]), int32_t(integer[1]), int32_t(integer[2]));
    case JsBradgeTypedFlatValueKind::VECTOR4:
      return make_v8_vector4_object(
          isolate,
          context,
          as_real(real[0]),
          as_real(real[1]),
          as_real(real[2]),
          as_real(real[3]));
    case JsBradgeTypedFlatValueKind::VECTOR4I:
      return make_v8_vector4i_object(
          isolate,
          context,
          int32_t(integer[0]),
          int32_t(integer[1]),
          int32_t(integer[2]),
          int32_t(integer[3]));
    case JsBradgeTypedFlatValueKind::QUATERNION:
      return make_v8_quaternion_object(
          isolate,
          context,
          as_real(real[0]),
          as_real(real[1]),
          as_real(real[2]),
          as_real(real[3]));
    case JsBradgeTypedFlatValueKind::PLANE: {
      JsBradgeTypedPlane plane;
      plane.normal = make_vector3(real[0], real[1], real[2]);
      plane.d = as_real(real[3]);
      return make_v8_plane_object(isolate, context, plane);
    }
    case JsBradgeTypedFlatValueKind::BASIS: {
      JsBradgeTypedBasis basis;
      basis.x = make_vector3(real[0], real[1], real[2]);
      basis.y = make_vector3(real[3], real[4], real[5]);
      basis.z = make_vector3(real[6], real[7], real[8]);
      return make_v8_basis_object(isolate, context, basis);
    }
    case JsBradgeTypedFlatValueKind::TRANSFORM2D: {
      JsBradgeTypedTransform2D transform;
      transform.x = make_vector2(real[0], real[1]);
      transform.y = make_vector2(real[2], real[3]);
      transform.origin = make_vector2(real[4], real[5]);
      return make_v8_transform2d_object(isolate, context, transform);
    }
    case JsBradgeTypedFlatValueKind::TRANSFORM3D: {
      JsBradgeTypedTransform3D transform;
      transform.basis.x = make_vector3(real[0], real[1], real[2]);
      transform.basis.y = make_vector3(real[3], real[4], real[5]);
      transform.basis.z = make_vector3(real[6], real[7], real[8]);
      transform.origin = make_vector3(real[9], real[10], real[11]);
      return make_v8_transform3d_object(isolate, context, transform);
    }
    case JsBradgeTypedFlatValueKind::RECT2: {
      JsBradgeTypedRect2 rect;
      rect.position = make_vector2(real[0], real[1]);
      rect.size = make_vector2(real[2], real[3]);
      return make_v8_rect2_object(isolate, context, rect);
    }
    case JsBradgeTypedFlatValueKind::RECT2I: {
      const JsBradgeTypedRect2i rect{
          JsBradgeTypedVector2i{int32_t(integer[0]), int32_t(integer[1])},
          JsBradgeTypedVector2i{int32_t(integer[2]), int32_t(integer[3])}};
      return make_v8_rect2i_object(isolate, context, rect);
    }
    case JsBradgeTypedFlatValueKind::AABB: {
      JsBradgeTypedAABB aabb;
      aabb.position = make_vector3(real[0], real[1], real[2]);
      aabb.size = make_vector3(real[3], real[4], real[5]);
      return make_v8_aabb_object(isolate, context, aabb);
    }
    case JsBradgeTypedFlatValueKind::COLOR:
      return make_v8_color_object(
          isolate,
          context,
          as_real(real[0]),
          as_real(real[1]),
          as_real(real[2]),
          as_real(real[3]));
    case JsBradgeTypedFlatValueKind::PROJECTION: {
      JsBradgeTypedProjection projection;
      projection.x = make_vector4(real[0], real[1], real[2], real[3]);
      projection.y = make_vector4(real[4], real[5], real[6], real[7]);
      projection.z = make_vector4(real[8], real[9], real[10], real[11]);
      projection.w = make_vector4(real[12], real[13], real[14], real[15]);
      return make_v8_projection_object(isolate, context, projection);
    }
    default:
      return v8::Undefined(isolate);
  }
}

v8::Local<v8::Object> make_v8_packed_byte_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedByteArray &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedByteArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Integer::New(isolate, int32_t(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_int32_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedInt32Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedInt32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Integer::New(isolate, int32_t(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_int64_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedInt64Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedInt64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::BigInt::New(isolate, int64_t(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_float32_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedFloat32Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedFloat32Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Number::New(isolate, double(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_float64_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedFloat64Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedFloat64Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), v8::Number::New(isolate, double(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_string_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedStringArray &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedStringArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    values->Set(context, uint32_t(index), make_v8_string(isolate, String(array[index]))).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_vector2_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedVector2Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedVector2Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector2 value = array[index];
    values->Set(context, uint32_t(index), make_v8_vector2_object(isolate, context, value.x, value.y)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_vector3_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedVector3Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedVector3Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector3 value = array[index];
    values->Set(context, uint32_t(index), make_v8_vector3_object(isolate, context, value.x, value.y, value.z)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_vector4_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedVector4Array &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedVector4Array");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Vector4 value = array[index];
    values->Set(context, uint32_t(index), make_v8_vector4_object(isolate, context, value.x, value.y, value.z, value.w)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Object> make_v8_packed_color_array_object(v8::Isolate *isolate, v8::Local<v8::Context> context, const PackedColorArray &array) {
  v8::Local<v8::Object> object = v8::Object::New(isolate);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(array.size()));
  set_v8_godot_type(isolate, context, object, "PackedColorArray");
  for (int64_t index = 0; index < array.size(); index += 1) {
    const Color value = array[index];
    values->Set(context, uint32_t(index), make_v8_color_object(isolate, context, value.r, value.g, value.b, value.a)).Check();
  }
  object->Set(context, make_v8_ascii_string(isolate, "values"), values).Check();
  return object;
}

v8::Local<v8::Value> variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Variant &value,
    V8VariantMaterializationScope *materialization_scope) {
  v8::Local<v8::Value> scalar_value;
  if (try_godot_scalar_variant_to_v8_value(
          isolate, context, value, scalar_value)) {
    return scalar_value;
  }
  switch (value.get_type()) {
    case Variant::VECTOR2: {
      Vector2 vector = value;
      return make_v8_vector2_object(isolate, context, vector.x, vector.y);
    }
    case Variant::VECTOR2I: {
      Vector2i vector = value;
      return make_v8_vector2i_object(isolate, context, vector.x, vector.y);
    }
    case Variant::VECTOR3: {
      Vector3 vector = value;
      return make_v8_vector3_object(isolate, context, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR3I: {
      Vector3i vector = value;
      return make_v8_vector3i_object(isolate, context, vector.x, vector.y, vector.z);
    }
    case Variant::VECTOR4: {
      Vector4 vector = value;
      return make_v8_vector4_object(isolate, context, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::VECTOR4I: {
      Vector4i vector = value;
      return make_v8_vector4i_object(isolate, context, vector.x, vector.y, vector.z, vector.w);
    }
    case Variant::QUATERNION: {
      Quaternion quaternion = value;
      return make_v8_quaternion_object(isolate, context, quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    }
    case Variant::PLANE: {
      return make_v8_plane_object(isolate, context, Plane(value));
    }
    case Variant::BASIS: {
      return make_v8_basis_object(isolate, context, Basis(value));
    }
    case Variant::TRANSFORM2D: {
      return make_v8_transform2d_object(isolate, context, Transform2D(value));
    }
    case Variant::TRANSFORM3D: {
      return make_v8_transform3d_object(isolate, context, Transform3D(value));
    }
    case Variant::RECT2: {
      return make_v8_rect2_object(isolate, context, Rect2(value));
    }
    case Variant::RECT2I: {
      return make_v8_rect2i_object(isolate, context, Rect2i(value));
    }
    case Variant::AABB: {
      return make_v8_aabb_object(isolate, context, AABB(value));
    }
    case Variant::COLOR: {
      Color color = value;
      return make_v8_color_object(isolate, context, color.r, color.g, color.b, color.a);
    }
    case Variant::PROJECTION: {
      return make_v8_projection_object(isolate, context, Projection(value));
    }
    case Variant::NODE_PATH:
      return make_v8_tagged_string_object(
          isolate, context, "NodePath", String(NodePath(value)));
    case Variant::RID:
      return make_v8_typed_rid_object(isolate, context, RID(value));
    case Variant::CALLABLE: {
      return make_v8_callable_value(
          isolate,
          context,
          registry,
          Callable(value),
          materialization_scope);
    }
    case Variant::SIGNAL:
    case Variant::ARRAY: {
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    }
    case Variant::DICTIONARY: {
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    }
    case Variant::PACKED_BYTE_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_INT32_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_INT64_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_FLOAT32_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_FLOAT64_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_STRING_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_VECTOR2_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_VECTOR3_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_VECTOR4_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::PACKED_COLOR_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, value, materialization_scope);
    case Variant::OBJECT: {
      Object *object = value;
      if (object == nullptr || registry == nullptr) {
        return v8::Null(isolate);
      }
      const uint32_t class_id = jsbradge_typed_class_id_for_object(object);
      return make_v8_typed_godot_object(
          isolate,
          context,
          registry,
          class_id,
          0,
          false,
          object,
          false);
    }
    default:
      return v8::Null(isolate);
  }
}

v8::Local<v8::Value> typed_return_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value,
    V8VariantMaterializationScope *materialization_scope = nullptr) {
  const JsBradgeTypedValue &typed = value.typed;
  switch (value.kind) {
    case JsBradgeTypedReturnKind::NIL:
      return v8::Undefined(isolate);
    case JsBradgeTypedReturnKind::BOOL:
      return v8::Boolean::New(isolate, typed.bool_value);
    case JsBradgeTypedReturnKind::INT:
      return make_v8_int64_value(isolate, typed.int_value);
    case JsBradgeTypedReturnKind::FLOAT:
      return v8::Number::New(isolate, typed.float_value);
    case JsBradgeTypedReturnKind::STRING:
      return make_v8_string(isolate, typed.string_value);
    case JsBradgeTypedReturnKind::VECTOR2: {
      return make_v8_vector2_object(isolate, context, typed.vector2.x, typed.vector2.y);
    }
    case JsBradgeTypedReturnKind::VECTOR2I: {
      return make_v8_vector2i_object(isolate, context, typed.vector2i.x, typed.vector2i.y);
    }
    case JsBradgeTypedReturnKind::VECTOR3: {
      return make_v8_vector3_object(isolate, context, typed.vector3.x, typed.vector3.y, typed.vector3.z);
    }
    case JsBradgeTypedReturnKind::VECTOR3I: {
      return make_v8_vector3i_object(isolate, context, typed.vector3i.x, typed.vector3i.y, typed.vector3i.z);
    }
    case JsBradgeTypedReturnKind::VECTOR4: {
      return make_v8_vector4_object(isolate, context, typed.vector4.x, typed.vector4.y, typed.vector4.z, typed.vector4.w);
    }
    case JsBradgeTypedReturnKind::VECTOR4I: {
      return make_v8_vector4i_object(isolate, context, typed.vector4i.x, typed.vector4i.y, typed.vector4i.z, typed.vector4i.w);
    }
    case JsBradgeTypedReturnKind::QUATERNION: {
      return make_v8_quaternion_object(isolate, context, typed.quaternion.x, typed.quaternion.y, typed.quaternion.z, typed.quaternion.w);
    }
    case JsBradgeTypedReturnKind::PLANE: {
      return make_v8_plane_object(isolate, context, typed.plane);
    }
    case JsBradgeTypedReturnKind::BASIS: {
      return make_v8_basis_object(isolate, context, typed.basis);
    }
    case JsBradgeTypedReturnKind::TRANSFORM2D: {
      return make_v8_transform2d_object(isolate, context, typed.transform2d);
    }
    case JsBradgeTypedReturnKind::TRANSFORM3D: {
      return make_v8_transform3d_object(isolate, context, typed.transform3d);
    }
    case JsBradgeTypedReturnKind::RECT2: {
      return make_v8_rect2_object(isolate, context, typed.rect2);
    }
    case JsBradgeTypedReturnKind::RECT2I: {
      return make_v8_rect2i_object(isolate, context, typed.rect2i);
    }
    case JsBradgeTypedReturnKind::AABB: {
      return make_v8_aabb_object(isolate, context, typed.aabb);
    }
    case JsBradgeTypedReturnKind::COLOR: {
      return make_v8_color_object(isolate, context, typed.color.r, typed.color.g, typed.color.b, typed.color.a);
    }
    case JsBradgeTypedReturnKind::PROJECTION: {
      return make_v8_projection_object(isolate, context, typed.projection);
    }
    case JsBradgeTypedReturnKind::RID:
      return make_v8_typed_rid_object(isolate, context, typed.rid_value);
    case JsBradgeTypedReturnKind::PACKED_BYTE_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_byte_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_INT32_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_int32_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_INT64_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_int64_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_FLOAT32_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_float32_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_FLOAT64_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_float64_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_STRING_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_string_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_VECTOR2_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_vector2_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_VECTOR3_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_vector3_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_VECTOR4_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_vector4_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::PACKED_COLOR_ARRAY:
      return make_v8_native_variant_value(isolate, context, registry, Variant(typed.packed_color_array_value), materialization_scope);
    case JsBradgeTypedReturnKind::OBJECT_HANDLE:
      return make_v8_typed_godot_object(isolate, context, registry, typed.object_class_id, typed.object_handle, true);
    case JsBradgeTypedReturnKind::OBJECT_POINTER:
      if (typed.engine_object_ptr != nullptr) {
        return materialize_v8_engine_object(
            isolate,
            context,
            registry,
            typed.object_class_id,
            typed.engine_object_ptr);
      }
      if (typed.object_ptr == nullptr) return v8::Null(isolate);
      return make_v8_typed_godot_object(
          isolate,
          context,
          registry,
          typed.object_class_id,
          0,
          false,
          typed.object_ptr,
          false);
    case JsBradgeTypedReturnKind::VARIANT_SLOW_PATH:
      return variant_to_v8_value(isolate, context, registry, value.variant_slow_path, materialization_scope);
    default:
      return v8::Null(isolate);
  }
}

void throw_typed_error(v8::Isolate *isolate, const String &code, const String &message) {
  if (isolate->HasPendingException()) return;
  isolate->ThrowException(v8::Exception::TypeError(make_v8_string(
      isolate,
      String("JSB_TYPED_BINDING_CALLBACK_FAILED:") + code + String(":") + message)));
}

String typed_error_code_for_result(const JsBradgeTypedCallResult &result) {
  if (result.message.begins_with("JSB_SIGNAL_LIFECYCLE_ROLLBACK_FAILED")) {
    return "JSB_SIGNAL_LIFECYCLE_ROLLBACK_FAILED";
  }
  return result.error == JsBradgeTypedError::OK
      ? String("JSB_OBJECT_DISPOSED")
      : JsBradgeTypedHandleStore::error_message(result.error);
}

V8TypedConstructorData *own_v8_constructor_data(
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id,
    const char *class_name) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  return arena == nullptr
      ? nullptr
      : arena->own_constructor_data(class_id, class_name);
}

V8DirectTypedMethodData *get_v8_direct_method_data(
    uint32_t declaring_class_id,
    uint32_t method_id,
    JsBradgeTypedDirectObjectMethodThunk direct_required_object_thunk,
    JsBradgeTypedDirectObjectMethodThunk direct_destructive_thunk,
    JsBradgeTypedDisposalMode disposal_mode,
    int required_argument_count,
    int argument_count,
    bool is_vararg,
    const JsBradgeNativeMethodSpec *native_spec,
    bool container_transaction) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  return arena == nullptr
      ? nullptr
      : arena->get_direct_method_data(
          declaring_class_id,
          method_id,
          direct_required_object_thunk,
          direct_destructive_thunk,
          disposal_mode,
          required_argument_count,
          argument_count,
          is_vararg,
           native_spec,
           container_transaction);
}

#if JSBRADGE_NATIVE_CALL_SPEED
void configure_v8_direct_zero_arg_scalar_method(
    V8DirectTypedMethodData *data,
    uint32_t declaring_class_id,
    uint32_t method_id) {
  if (data == nullptr) return;
  JsBradgeTypedZeroArgScalarMethod scalar;
  if (generated_v8_zero_arg_scalar_method(
          declaring_class_id, method_id, scalar)) {
    data->direct_zero_arg_scalar = scalar;
  }
}
#endif

V8DirectTypedMethodDispatchData *get_v8_direct_method_dispatch_data(uint32_t class_id, const char *js_name) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  return arena == nullptr ? nullptr : arena->get_direct_method_dispatch_data(class_id, js_name);
}

bool add_v8_direct_method_candidate(
    V8DirectTypedMethodDispatchData *dispatch,
    V8DirectTypedMethodData *method) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  if (arena == nullptr || dispatch == nullptr) return false;
  const bool creates_plan = dispatch->method == nullptr;
  if (!arena->add_direct_method_candidate(dispatch, method)) return false;
  if (creates_plan && arena->binding_registry() != nullptr) {
    arena->binding_registry()->note_v8_method_plan_build();
  }
  return true;
}

V8DirectTypedPropertyData *get_v8_direct_property_data(
    uint32_t class_id,
    uint32_t property_id,
    JsBradgeTypedScalarKind scalar_kind,
    JsBradgeTypedScalarPropertyGetter scalar_getter,
    JsBradgeTypedScalarPropertySetter scalar_setter,
    JsBradgeTypedFlatValueKind flat_value_kind,
    JsBradgeTypedFlatPropertyGetter flat_getter,
    JsBradgeTypedFlatPropertySetter flat_setter,
    JsBradgeTypedNativeVariantPropertyGetter native_variant_getter,
    JsBradgeTypedNativeVariantPropertySetter native_variant_setter) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  return arena == nullptr
      ? nullptr
      : arena->get_direct_property_data(
          class_id,
          property_id,
          scalar_kind,
          scalar_getter,
          scalar_setter,
          flat_value_kind,
          flat_getter,
          flat_setter,
          native_variant_getter,
          native_variant_setter);
}

V8DirectTypedPropertyDispatchData *get_v8_direct_property_dispatch_data(uint32_t class_id, const char *js_name) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  return arena == nullptr ? nullptr : arena->get_direct_property_dispatch_data(class_id, js_name);
}

void add_v8_direct_property_candidate(
    V8DirectTypedPropertyDispatchData *dispatch,
    V8DirectTypedPropertyData *property) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  if (arena != nullptr) arena->add_direct_property_candidate(dispatch, property);
}

V8DirectTypedSignalData *get_v8_direct_signal_data(uint32_t signal_id) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  return arena == nullptr ? nullptr : arena->get_direct_signal_data(signal_id);
}

bool v8_direct_signal_connection_cache_hit(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  return arena != nullptr && opaque != nullptr &&
      arena->signal_connection_cache_hit(
          opaque->owner_record,
          signal_id,
          callback_value,
          identity_token);
}

bool find_v8_direct_signal_connection_identity(
    v8::Isolate *isolate,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token,
    std::shared_ptr<V8DirectSignalCallableOwner> &out_callable_owner) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  return arena != nullptr && arena->find_signal_connection_identity(
      receiver_token,
      signal_id,
      callback_value,
      identity_token,
      out_callable_owner);
}

void remember_v8_direct_signal_connection(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token,
    const std::shared_ptr<V8DirectSignalCallableOwner> &callable_owner,
    uint32_t native_signal_id) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (arena != nullptr && opaque != nullptr) {
    arena->remember_signal_connection(
        opaque->owner_record,
        signal_id,
        callback_value,
        identity_token,
        callable_owner,
        native_signal_id);
  }
}

void forget_v8_direct_signal_connection(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    uint32_t signal_id,
    v8::Local<v8::Value> callback_value,
    uint64_t identity_token) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (arena != nullptr && opaque != nullptr) {
    arena->forget_signal_connection(
        opaque->owner_record,
        signal_id,
        callback_value,
        identity_token);
  }
}

void clear_v8_direct_signal_connection_cache_for_registry(JsBradgeTypedBindingRegistry *registry) {
  (void)registry;
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(v8::Isolate::GetCurrent());
  if (arena != nullptr) arena->clear_signal_connection_cache();
}

bool disconnect_v8_direct_signal_connections(V8TypedObjectArena *arena) {
  return arena == nullptr || arena->disconnect_all_signal_connections();
}

bool watch_v8_typed_object(
    v8::Isolate *isolate,
    V8TypedGodotObjectOpaque *opaque,
    v8::Local<v8::Object> object) {
  if (opaque == nullptr) {
    return false;
  }
  V8TypedObjectRecord *record = opaque->owner_record;
  if (record == nullptr || opaque->arena == nullptr ||
      !opaque->arena->bind_wrapper(record, object)) return false;
  if (!opaque->arena->keep_wrapper_strong(record)) {
    record->js_object.SetWeak(
        opaque,
        v8_typed_object_weak_callback,
        v8::WeakCallbackType::kParameter);
  }
  return true;
}

bool remember_v8_call_frame_native_variants(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedCallFrame &frame,
    v8::Local<v8::Array> original_args,
    V8VariantMaterializationScope &materialization_scope) {
  const uint32_t count = std::min<uint32_t>(
      original_args->Length(),
      uint32_t(frame.size()));
  for (uint32_t index = 0; index < count; index += 1) {
    const JsBradgeTypedArgDescriptorV2 *descriptor = frame.descriptor(int(index));
    if (descriptor == nullptr ||
        (descriptor->flags & JSBRADGE_TYPED_ARG_NATIVE_VARIANT) == 0) {
      continue;
    }
    const JsBradgeNativeVariantView &native_view = descriptor->native_variant_view;
    if (native_view.input == nullptr ||
        native_view.input->get_type() != native_view.type) {
      return false;
    }
    v8::Local<v8::Value> item;
    if (!original_args->Get(context, index).ToLocal(&item)) {
      return false;
    }
    if (item->IsObject()) {
      v8::Local<v8::Value> mode;
      v8::Local<v8::Object> marker = item.As<v8::Object>();
      if (marker->Get(context, make_v8_ascii_string(isolate, "mode")).ToLocal(&mode) &&
          mode->IsString() && v8_value_to_godot(isolate, mode) == "inout" &&
          !marker->Get(context, make_v8_ascii_string(isolate, "value")).ToLocal(&item)) {
        return false;
      }
    }
    if (!item->IsObject() ||
        !is_v8_native_variant_wrapper(item.As<v8::Object>())) {
      return false;
    }
    JsBradgeNativeVariantRecord *record = require_v8_native_variant(
        isolate,
        registry,
        item.As<v8::Object>(),
        native_view.type);
    if (record == nullptr) return false;
    if (record != descriptor->native_variant_record ||
        native_view.input != &record->value) {
      return false;
    }
    materialization_scope.remember_live_record(
        record,
        *native_view.input,
        item);
  }
  return true;
}

v8::Local<v8::Value> typed_return_to_v8_value_with_frame(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedReturnValue &value,
    const JsBradgeTypedCallFrame &frame,
    v8::Local<v8::Array> original_args) {
  V8VariantMaterializationScope materialization_scope(isolate);
  if (!remember_v8_call_frame_native_variants(
          isolate,
          context,
          registry,
          frame,
          original_args,
          materialization_scope)) {
    return v8::Undefined(isolate);
  }
  return typed_return_to_v8_value(
      isolate,
      context,
      registry,
      value,
      &materialization_scope);
}

v8::Local<v8::Value> make_v8_call_outcome(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeTypedCallResult &result,
    const JsBradgeTypedCallFrame &frame,
    v8::Local<v8::Array> original_args) {
  V8VariantMaterializationScope materialization_scope(isolate);
  if (!remember_v8_call_frame_native_variants(
          isolate,
          context,
          registry,
          frame,
          original_args,
          materialization_scope)) {
    return v8::Undefined(isolate);
  }
  v8::Local<v8::Object> outcome = v8::Object::New(isolate);
  outcome->Set(
      context,
      make_v8_ascii_string(isolate, "__jsbradgeType"),
      make_v8_ascii_string(isolate, "CallOutcome")).Check();
  outcome->Set(
      context,
      make_v8_ascii_string(isolate, "mutationCount"),
      v8::Integer::New(isolate, frame.mutation_size())).Check();
  v8::Local<v8::Array> output_args = v8::Array::New(isolate, int(original_args->Length()));
  for (uint32_t index = 0; index < original_args->Length(); index += 1) {
    v8::Local<v8::Value> item;
    if (!original_args->Get(context, index).ToLocal(&item)) {
      continue;
    }
    if (item->IsObject()) {
      v8::Local<v8::Value> mode;
      v8::Local<v8::Object> marker = item.As<v8::Object>();
      if (marker->Get(context, make_v8_ascii_string(isolate, "mode")).ToLocal(&mode) &&
          mode->IsString() && v8_value_to_godot(isolate, mode) == "inout") {
        marker->Get(context, make_v8_ascii_string(isolate, "value")).ToLocal(&item);
      }
    }
    output_args->Set(context, index, item).Check();
  }
  outcome->Set(
      context,
      make_v8_ascii_string(isolate, "value"),
      typed_return_to_v8_value(isolate, context, registry, result.value, &materialization_scope)).Check();
  outcome->Set(context, make_v8_ascii_string(isolate, "args"), output_args).Check();
  return outcome;
}

void v8_typed_object_weak_callback(const v8::WeakCallbackInfo<V8TypedGodotObjectOpaque> &data) {
  V8TypedGodotObjectOpaque *opaque = data.GetParameter();
  V8TypedObjectRecord *record = opaque == nullptr ? nullptr : opaque->owner_record;
  if (record != nullptr && opaque->arena != nullptr) {
    // V8 first pass has already decided this weak handle is dead. Roots must
    // take effect before collection; this callback may not resurrect a handle.
    record->js_object.Reset();
    opaque->arena->enqueue_gc_release(record);
  }
}

void v8_typed_rid_weak_callback(const v8::WeakCallbackInfo<V8OwnedTypedRid> &data) {
  V8OwnedTypedRid *record = data.GetParameter();
  if (record != nullptr && record->arena != nullptr) {
    record->js_object.Reset();
    record->arena->release_rid(record);
  }
}

void v8_free_direct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "free");
    return;
  }
  V8TypedObjectArena *arena = receiver_token.arena;
  if (arena == nullptr || arena->binding_registry() == nullptr) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot object has already been disposed.");
    return;
  }
  const V8ImmediateDisposalResult disposal_result =
      arena->dispose_validated_receiver(
          receiver_token.candidate,
          receiver_token.runtime_epoch,
          receiver_token.generation);
  if (disposal_result != V8ImmediateDisposalResult::COMMITTED) {
    if (disposal_result == V8ImmediateDisposalResult::REF_COUNTED) {
      throw_typed_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "RefCounted Godot objects cannot be freed explicitly.");
      return;
    }
    const JsBradgeTypedCallResult &failure =
        arena->last_signal_lifecycle_failure();
    throw_typed_error(
        isolate,
        typed_error_code_for_result(failure),
        failure.message.is_empty()
            ? String("Typed Godot object disposal transaction did not commit.")
            : failure.message);
    return;
  }
  tombstone_v8_typed_object_token(isolate, receiver);
  args.GetReturnValue().Set(v8::Undefined(isolate));
}

bool configure_v8_typed_constructor_prototype(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> prototype,
    uint32_t class_id) {
  if (prototype.IsEmpty()) return false;
  const v8::PropertyAttribute metadata_attributes =
      static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete);
  if (!prototype->DefineOwnProperty(
          context,
          make_v8_ascii_string(isolate, "typedClassId"),
          v8::Uint32::New(isolate, class_id),
          metadata_attributes).FromMaybe(false) ||
      !prototype->DefineOwnProperty(
          context,
          make_v8_ascii_string(isolate, "classId"),
          v8::Uint32::New(isolate, class_id),
          metadata_attributes).FromMaybe(false) ||
      !prototype->DefineOwnProperty(
          context,
          make_v8_ascii_string(isolate, "__godotType"),
          make_v8_ascii_string(isolate, "TypedObjectRef"),
          metadata_attributes).FromMaybe(false)) {
    return false;
  }

  struct DirectPrototypeContext {
    v8::Isolate *isolate = nullptr;
    v8::Local<v8::Context> context;
    v8::Local<v8::Object> prototype;
    uint32_t class_id = 0;
    std::unordered_set<std::string> installed_names;
    bool ok = true;

    void install_method(
        const String &name,
        v8::FunctionCallback callback,
        v8::Local<v8::Value> data = v8::Local<v8::Value>()) {
      if (!ok) return;
      v8::Local<v8::Function> function;
      ok = v8::Function::New(context, callback, data).ToLocal(&function) &&
           prototype->Set(context, make_v8_string(isolate, name), function).FromMaybe(false);
    }

    void install_callback_method(
        const String &name,
        v8::FunctionCallback callback,
        const V8CallbackIdentity &identity,
        void *payload,
        const v8::CFunction *fast_c_function = nullptr) {
      if (!ok) return;
      if (callback == nullptr) {
        ok = false;
        return;
      }
      v8::Local<v8::Value> data;
      if (!make_v8_callback_data(isolate, identity, payload).ToLocal(&data)) {
        ok = false;
        return;
      }
      if (fast_c_function == nullptr) {
        install_method(name, callback, data);
        return;
      }
      v8::Local<v8::FunctionTemplate> function_template =
          v8::FunctionTemplate::New(
              isolate,
              callback,
              data,
              v8::Local<v8::Signature>(),
              0,
              v8::ConstructorBehavior::kThrow,
              v8::SideEffectType::kHasSideEffect,
              fast_c_function);
      v8::Local<v8::Function> function;
      ok = function_template->GetFunction(context).ToLocal(&function) &&
          prototype->Set(context, make_v8_string(isolate, name), function)
              .FromMaybe(false);
    }

    void install_property(
        const String &name,
        v8::Local<v8::Value> getter_data,
        v8::Local<v8::Value> setter_data) {
      if (!ok) return;
      v8::Local<v8::Function> getter;
      v8::Local<v8::Function> setter;
      ok = v8::Function::New(
               context,
               v8_direct_typed_property_get_accessor,
               getter_data).ToLocal(&getter) &&
          v8::Function::New(
               context,
               v8_direct_typed_property_set_accessor,
               setter_data).ToLocal(&setter);
      if (ok) {
        prototype->SetAccessorProperty(
            make_v8_string(isolate, name),
            getter,
            setter);
      }
    }

    void install_callback_property(
        const String &name,
        const V8CallbackIdentity &getter_identity,
        const V8CallbackIdentity &setter_identity,
        void *payload) {
      if (!ok) return;
      v8::Local<v8::Value> getter_data;
      v8::Local<v8::Value> setter_data;
      if (!make_v8_callback_data(isolate, getter_identity, payload).ToLocal(&getter_data) ||
          !make_v8_callback_data(isolate, setter_identity, payload).ToLocal(&setter_data)) {
        ok = false;
        return;
      }
      install_property(name, getter_data, setter_data);
    }
  };

  DirectPrototypeContext registration_context{
      isolate,
      context,
      prototype,
      class_id,
      {"typedClassId", "classId", "__godotType",
       "call", "getProperty", "setProperty", "connectSignal", "isSignalConnected", "free"},
      true};
  registration_context.install_method("call", v8_typed_method_call);
  registration_context.install_method("getProperty", v8_typed_property_get);
  registration_context.install_method("setProperty", v8_typed_property_set);
  registration_context.install_method("connectSignal", v8_typed_signal_connect);
  registration_context.install_method("isSignalConnected", v8_typed_signal_is_connected);
  registration_context.install_method("free", v8_free_direct_typed_godot_object);

  visit_v8_generated_typed_methods(
      class_id,
      [](const JsBradgeGeneratedTypedMethodInfo &info, void *user_data) {
        DirectPrototypeContext *context = static_cast<DirectPrototypeContext *>(user_data);
        if (context == nullptr || !context->ok || context->isolate == nullptr ||
            info.js_name == nullptr ||
            !generated_typed_class_inherits(context->class_id, info.declaring_class_id) ||
            info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        if (info.is_static) return;
        V8DirectTypedMethodData *data = get_v8_direct_method_data(
            info.declaring_class_id,
            info.method_id,
            info.direct_required_object_thunk,
            info.direct_destructive_thunk,
            info.disposal_mode,
            info.required_argument_count,
            info.argument_count,
            info.is_vararg,
            info.native_spec,
            info.container_transaction);
        if (data == nullptr || (data->thunk == nullptr && data->native_plan == nullptr)) {
          context->ok = false;
          return;
        }
#if JSBRADGE_NATIVE_CALL_SPEED
        configure_v8_direct_zero_arg_scalar_method(
            data, info.declaring_class_id, info.method_id);
#endif
        V8DirectTypedMethodDispatchData *dispatch =
            get_v8_direct_method_dispatch_data(context->class_id, info.js_name);
        if (dispatch == nullptr) {
          context->ok = false;
          return;
        }
        if (!add_v8_direct_method_candidate(dispatch, data)) {
          context->ok = false;
          return;
        }
        if (!context->installed_names.insert(info.js_name).second) return;
        context->install_callback_method(
            String(info.js_name),
            v8_callback_for_generated_method(info),
            make_v8_callback_identity(
                V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
                V8CallbackSlotRole::METHOD,
                context->class_id,
                info.method_id,
                info.js_name),
            dispatch,
            v8_fast_c_function_for_generated_method(info));
      },
      &registration_context);
  visit_v8_generated_typed_properties(
      class_id,
      [](const JsBradgeGeneratedTypedPropertyInfo &info, void *user_data) {
        DirectPrototypeContext *context = static_cast<DirectPrototypeContext *>(user_data);
        if (context == nullptr || !context->ok || context->isolate == nullptr ||
            info.js_name == nullptr ||
            !generated_typed_class_inherits(context->class_id, info.declaring_class_id) ||
            info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedPropertyData *data = get_v8_direct_property_data(
            context->class_id,
            info.property_id,
            info.scalar_kind,
            info.scalar_getter,
            info.scalar_setter,
            info.flat_value_kind,
            info.flat_getter,
            info.flat_setter,
            info.native_variant_getter,
            info.native_variant_setter);
        V8DirectTypedPropertyDispatchData *dispatch =
            get_v8_direct_property_dispatch_data(context->class_id, info.js_name);
        if (data == nullptr || dispatch == nullptr) {
          context->ok = false;
          return;
        }
        add_v8_direct_property_candidate(dispatch, data);
        if (context->installed_names.insert(info.js_name).second) {
          context->install_callback_property(
              String(info.js_name),
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_NATIVE_GETTER,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_NATIVE_SETTER,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              dispatch);
        }
        const std::string getter_name = property_method_alias_name("get", info.js_name);
        const std::string setter_name = property_method_alias_name("set", info.js_name);
        if (context->installed_names.insert(getter_name).second) {
          context->install_callback_method(
              String(getter_name.c_str()),
              v8_direct_typed_property_get_method,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_GETTER_ALIAS,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              dispatch);
        }
        if (context->installed_names.insert(setter_name).second) {
          context->install_callback_method(
              String(setter_name.c_str()),
              v8_direct_typed_property_set_method,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_SETTER_ALIAS,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              dispatch);
        }
      },
      &registration_context);
  visit_v8_generated_typed_signals(
      class_id,
      [](const JsBradgeGeneratedTypedSignalInfo &info, void *user_data) {
        DirectPrototypeContext *context = static_cast<DirectPrototypeContext *>(user_data);
        if (context == nullptr || !context->ok || context->isolate == nullptr ||
            info.js_name == nullptr || info.connected_js_name == nullptr ||
            !generated_typed_class_inherits(context->class_id, info.declaring_class_id) ||
            info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedSignalData *data = get_v8_direct_signal_data(info.signal_id);
        if (context->installed_names.insert(info.js_name).second) {
          context->install_callback_method(
              String(info.js_name),
              v8_direct_typed_signal_connect,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_SIGNAL,
                  V8CallbackSlotRole::SIGNAL,
                  context->class_id,
                  info.signal_id,
                  info.js_name),
              data);
        }
        if (context->installed_names.insert(info.connected_js_name).second) {
          context->install_callback_method(
              String(info.connected_js_name),
              v8_direct_typed_signal_is_connected,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_SIGNAL,
                  V8CallbackSlotRole::SIGNAL_QUERY,
                  context->class_id,
                  info.signal_id,
                  info.connected_js_name),
              data);
        }
      },
      &registration_context);
  return registration_context.ok;
}

bool ensure_v8_typed_constructor_prototype(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8TypedConstructorData *data) {
  if (data == nullptr) return false;
  if (data->prototype_configured) return true;
  if (data->prototype.IsEmpty()) return false;
  if (!configure_v8_typed_constructor_prototype(
          isolate,
          context,
          data->prototype.Get(isolate),
          data->class_id)) {
    return false;
  }
  data->prototype_configured = true;
  return true;
}

bool configure_v8_typed_object_template(
    v8::Isolate *isolate,
    v8::Local<v8::ObjectTemplate> object_template,
    uint32_t class_id) {
  object_template->SetInternalFieldCount(JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT);
  const v8::PropertyAttribute metadata_attributes =
      static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete);
  object_template->SetNativeDataProperty(
      make_v8_ascii_string(isolate, "typedClassId"),
      v8_typed_object_class_id_metadata,
      nullptr,
      v8::Local<v8::Value>(),
      metadata_attributes);
  object_template->SetNativeDataProperty(
      make_v8_ascii_string(isolate, "classId"),
      v8_typed_object_class_id_metadata,
      nullptr,
      v8::Local<v8::Value>(),
      metadata_attributes);
  object_template->Set(
      make_v8_ascii_string(isolate, "__godotType"),
      make_v8_ascii_string(isolate, "TypedObjectRef"),
      metadata_attributes);
  v8::Local<v8::FunctionTemplate> call_template = v8::FunctionTemplate::New(isolate, v8_typed_method_call);
  object_template->Set(make_v8_string(isolate, "call"), call_template);
  v8::Local<v8::FunctionTemplate> get_property_template = v8::FunctionTemplate::New(isolate, v8_typed_property_get);
  object_template->Set(make_v8_string(isolate, "getProperty"), get_property_template);
  v8::Local<v8::FunctionTemplate> set_property_template = v8::FunctionTemplate::New(isolate, v8_typed_property_set);
  object_template->Set(make_v8_string(isolate, "setProperty"), set_property_template);
  v8::Local<v8::FunctionTemplate> connect_signal_template = v8::FunctionTemplate::New(isolate, v8_typed_signal_connect);
  object_template->Set(make_v8_string(isolate, "connectSignal"), connect_signal_template);
  v8::Local<v8::FunctionTemplate> is_signal_connected_template =
      v8::FunctionTemplate::New(isolate, v8_typed_signal_is_connected);
  object_template->Set(make_v8_string(isolate, "isSignalConnected"), is_signal_connected_template);
  v8::Local<v8::FunctionTemplate> free_template =
      v8::FunctionTemplate::New(isolate, v8_free_direct_typed_godot_object);
  object_template->Set(make_v8_string(isolate, "free"), free_template);

  struct DirectTemplateContext {
    v8::Isolate *isolate = nullptr;
    v8::Local<v8::ObjectTemplate> object_template;
    uint32_t class_id = 0;
    std::unordered_set<std::string> installed_names;
    bool ok = true;

    void install_callback(
        const char *name,
        v8::FunctionCallback callback,
        const V8CallbackIdentity &identity,
        void *payload,
        const v8::CFunction *fast_c_function = nullptr) {
      if (!ok) return;
      if (callback == nullptr) {
        ok = false;
        return;
      }
      v8::Local<v8::Value> callback_data;
      if (!make_v8_callback_data(isolate, identity, payload).ToLocal(&callback_data)) {
        ok = false;
        return;
      }
      object_template->Set(
          make_v8_ascii_string(isolate, name),
          v8::FunctionTemplate::New(
              isolate,
              callback,
              callback_data,
              v8::Local<v8::Signature>(),
              0,
              v8::ConstructorBehavior::kThrow,
              v8::SideEffectType::kHasSideEffect,
              fast_c_function));
    }

    void install_callback_property(
        const char *name,
        const V8CallbackIdentity &getter_identity,
        const V8CallbackIdentity &setter_identity,
        void *payload) {
      if (!ok) return;
      v8::Local<v8::Value> getter_data;
      v8::Local<v8::Value> setter_data;
      if (!make_v8_callback_data(isolate, getter_identity, payload).ToLocal(&getter_data) ||
          !make_v8_callback_data(isolate, setter_identity, payload).ToLocal(&setter_data)) {
        ok = false;
        return;
      }
      object_template->SetAccessorProperty(
          make_v8_ascii_string(isolate, name),
          v8::FunctionTemplate::New(
              isolate,
              v8_direct_typed_property_get_accessor,
              getter_data),
          v8::FunctionTemplate::New(
              isolate,
              v8_direct_typed_property_set_accessor,
              setter_data));
    }
  };
  DirectTemplateContext registration_context{
      isolate,
      object_template,
      class_id,
      {"typedClassId", "classId", "__godotType",
       "call", "getProperty", "setProperty", "connectSignal", "isSignalConnected", "free"},
      true};
  visit_v8_generated_typed_methods(
      class_id,
      [](const JsBradgeGeneratedTypedMethodInfo &info, void *user_data) {
        DirectTemplateContext *context = static_cast<DirectTemplateContext *>(user_data);
        if (context == nullptr || !context->ok || context->isolate == nullptr ||
            info.js_name == nullptr) {
          return;
        }
        if (info.is_static) return;
        if (!generated_typed_class_inherits(context->class_id, info.declaring_class_id)) {
          return;
        }
        if (info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedMethodData *data = get_v8_direct_method_data(
            info.declaring_class_id,
            info.method_id,
            info.direct_required_object_thunk,
            info.direct_destructive_thunk,
            info.disposal_mode,
            info.required_argument_count,
            info.argument_count,
            info.is_vararg,
            info.native_spec,
            info.container_transaction);
        if (data == nullptr || (data->thunk == nullptr && data->native_plan == nullptr)) {
          context->ok = false;
          return;
        }
#if JSBRADGE_NATIVE_CALL_SPEED
        configure_v8_direct_zero_arg_scalar_method(
            data, info.declaring_class_id, info.method_id);
#endif
        V8DirectTypedMethodDispatchData *dispatch = get_v8_direct_method_dispatch_data(context->class_id, info.js_name);
        if (dispatch == nullptr) {
          context->ok = false;
          return;
        }
        if (!add_v8_direct_method_candidate(dispatch, data)) {
          context->ok = false;
          return;
        }
        if (!context->installed_names.insert(info.js_name).second) {
          return;
        }
        context->install_callback(
            info.js_name,
            v8_callback_for_generated_method(info),
            make_v8_callback_identity(
                V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
                V8CallbackSlotRole::METHOD,
                context->class_id,
                info.method_id,
                info.js_name),
            dispatch,
            v8_fast_c_function_for_generated_method(info));
      },
      &registration_context);
  visit_v8_generated_typed_properties(
      class_id,
      [](const JsBradgeGeneratedTypedPropertyInfo &info, void *user_data) {
        DirectTemplateContext *context = static_cast<DirectTemplateContext *>(user_data);
        if (context == nullptr || !context->ok || context->isolate == nullptr || info.js_name == nullptr) {
          return;
        }
        if (!generated_typed_class_inherits(context->class_id, info.declaring_class_id)) {
          return;
        }
        if (info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedPropertyData *data = get_v8_direct_property_data(
            context->class_id,
            info.property_id,
            info.scalar_kind,
            info.scalar_getter,
            info.scalar_setter,
            info.flat_value_kind,
            info.flat_getter,
            info.flat_setter,
            info.native_variant_getter,
            info.native_variant_setter);
        V8DirectTypedPropertyDispatchData *dispatch = get_v8_direct_property_dispatch_data(context->class_id, info.js_name);
        if (data == nullptr || dispatch == nullptr) {
          context->ok = false;
          return;
        }
        add_v8_direct_property_candidate(dispatch, data);
        if (context->installed_names.insert(info.js_name).second) {
          context->install_callback_property(
              info.js_name,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_NATIVE_GETTER,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_NATIVE_SETTER,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              dispatch);
        }
        const std::string getter_name = property_method_alias_name("get", info.js_name);
        const std::string setter_name = property_method_alias_name("set", info.js_name);
        if (context->installed_names.insert(getter_name).second) {
          context->install_callback(
              getter_name.c_str(),
              v8_direct_typed_property_get_method,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_GETTER_ALIAS,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              dispatch);
        }
        if (context->installed_names.insert(setter_name).second) {
          context->install_callback(
              setter_name.c_str(),
              v8_direct_typed_property_set_method,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                  V8CallbackSlotRole::PROPERTY_SETTER_ALIAS,
                  context->class_id,
                  info.property_id,
                  info.js_name),
              dispatch);
        }
      },
      &registration_context);
  visit_v8_generated_typed_signals(
      class_id,
      [](const JsBradgeGeneratedTypedSignalInfo &info, void *user_data) {
        DirectTemplateContext *context = static_cast<DirectTemplateContext *>(user_data);
        if (context == nullptr || !context->ok || context->isolate == nullptr ||
            info.js_name == nullptr || info.connected_js_name == nullptr) {
          return;
        }
        if (!generated_typed_class_inherits(context->class_id, info.declaring_class_id)) {
          return;
        }
        if (info.declaring_class_id == JSB_CLASS_RESOURCELOADER) {
          return;
        }
        V8DirectTypedSignalData *data = get_v8_direct_signal_data(info.signal_id);
        if (context->installed_names.insert(info.js_name).second) {
          context->install_callback(
              info.js_name,
              v8_direct_typed_signal_connect,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_SIGNAL,
                  V8CallbackSlotRole::SIGNAL,
                  context->class_id,
                  info.signal_id,
                  info.js_name),
              data);
        }
        if (context->installed_names.insert(info.connected_js_name).second) {
          context->install_callback(
              info.connected_js_name,
              v8_direct_typed_signal_is_connected,
              make_v8_callback_identity(
                  V8CallbackTokenKind::DIRECT_SIGNAL,
                  V8CallbackSlotRole::SIGNAL_QUERY,
                  context->class_id,
                  info.signal_id,
                  info.connected_js_name),
              data);
        }
      },
      &registration_context);
  return registration_context.ok;
}

v8::MaybeLocal<v8::ObjectTemplate> create_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id) {
  v8::Local<v8::ObjectTemplate> object_template = v8::ObjectTemplate::New(isolate);
  if (!configure_v8_typed_object_template(isolate, object_template, class_id)) {
    return v8::MaybeLocal<v8::ObjectTemplate>();
  }
  return object_template;
}

v8::MaybeLocal<v8::ObjectTemplate> make_v8_typed_object_template(v8::Isolate *isolate, uint32_t class_id) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  if (arena == nullptr) return create_v8_typed_object_template(isolate, class_id);
  v8::Local<v8::ObjectTemplate> cached = arena->find_object_template(class_id);
  if (!cached.IsEmpty()) return cached;
  v8::Local<v8::ObjectTemplate> created;
  if (!create_v8_typed_object_template(isolate, class_id).ToLocal(&created)) {
    return v8::MaybeLocal<v8::ObjectTemplate>();
  }
  arena->cache_object_template(class_id, created);
  return created;
}

void v8_create_callable_from_function(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::CALLABLE_FACTORY,
          V8CallbackSlotRole::CALLABLE_FACTORY) == nullptr) {
    throw_typed_error(
        isolate,
        "JSB_METHOD_NOT_BOUND",
        "Native callable function factory callback is stale.");
    return;
  }
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(
          isolate,
          args.This(),
          receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, args.This(), "callable factory");
    return;
  }
  ValidatedV8TypedReceiver validated_namespace;
  if (!decode_v8_typed_object_receiver(
          receiver_token,
          validated_namespace,
          V8TypedResolveRole::RECEIVER)) {
    throw_invalid_v8_typed_receiver(isolate, args.This(), "callable factory");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = validated_namespace.registry;
  if (registry == nullptr) {
    throw_typed_error(
        isolate,
        "JSB_METHOD_NOT_BOUND",
        "Native callable function factory has no active typed registry.");
    return;
  }
  if (args.Length() != 1 || !args[0]->IsFunction()) {
    throw_typed_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Callable.create(Function) requires exactly one JavaScript Function.");
    return;
  }

  Callable callable = make_v8_function_callable(
      isolate,
      context,
      registry,
      args[0].As<v8::Function>());
  if (callable.is_null()) {
    throw_typed_error(
        isolate,
        "JSB_METHOD_NOT_BOUND",
        "Callable.create(Function) could not create a V8 callable.");
    return;
  }

  args.GetReturnValue().Set(make_v8_native_variant_value(
      isolate,
      context,
      registry,
      Variant(callable)));
}

v8::MaybeLocal<v8::ObjectTemplate> create_v8_typed_namespace_template(v8::Isolate *isolate) {
  v8::Local<v8::ObjectTemplate> namespace_template = v8::ObjectTemplate::New(isolate);
  namespace_template->SetInternalFieldCount(JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT);
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  const auto install = [&](const char *name,
                           v8::FunctionCallback callback,
                           V8CallbackTokenKind kind,
                           V8CallbackSlotRole role) {
    v8::Local<v8::Value> callback_data;
    if (!make_v8_callback_data(
             isolate,
             make_v8_callback_identity(kind, role, 0, 0, name),
             arena).ToLocal(&callback_data)) {
      return false;
    }
    namespace_template->Set(
        make_v8_ascii_string(isolate, name),
        v8::FunctionTemplate::New(isolate, callback, callback_data));
    return true;
  };
  if (!install(
          "constructObject",
          v8_construct_typed_godot_object_from_namespace,
          V8CallbackTokenKind::NAMESPACE_CONSTRUCTOR,
          V8CallbackSlotRole::NAMESPACE_CONSTRUCTOR) ||
      !install(
          "callSingletonTypedMethod",
          v8_call_singleton_typed_method,
          V8CallbackTokenKind::SINGLETON_METHOD,
          V8CallbackSlotRole::SINGLETON_METHOD) ||
      !install(
          "callStaticTypedMethod",
          v8_call_static_typed_method,
          V8CallbackTokenKind::STATIC_METHOD,
          V8CallbackSlotRole::STATIC_METHOD) ||
      !install(
          "callUtilityFunction",
          v8_call_utility_function,
          V8CallbackTokenKind::UTILITY_FUNCTION,
          V8CallbackSlotRole::UTILITY) ||
      !install(
          "callBuiltinMethod",
          v8_call_builtin_typed_method,
          V8CallbackTokenKind::BUILTIN_METHOD,
          V8CallbackSlotRole::BUILTIN_METHOD) ||
      !install(
          "callStaticBuiltinMethod",
          v8_call_static_builtin_typed_method,
          V8CallbackTokenKind::STATIC_BUILTIN_METHOD,
          V8CallbackSlotRole::STATIC_BUILTIN_METHOD) ||
      !install(
          "createCallableFromFunction",
          v8_create_callable_from_function,
          V8CallbackTokenKind::CALLABLE_FACTORY,
          V8CallbackSlotRole::CALLABLE_FACTORY)) {
    return v8::MaybeLocal<v8::ObjectTemplate>();
  }
  return namespace_template;
}

void v8_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "method call");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (args.Length() < 1 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot method id must be numeric.");
    return;
  }

  const uint32_t method_id = args[0]->Uint32Value(context).FromMaybe(0);
  V8TypedCallArgumentSnapshotBuffer argument_snapshots;
  const int argument_count = args.Length() - 1;
  if (argument_count > JSBRADGE_TYPED_MAX_ARGS) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
  v8::Local<v8::Array> original_args = v8::Array::New(isolate, args.Length() - 1);
  for (int index = 1; index < args.Length(); index += 1) {
    V8TypedCallArgumentSnapshot *argument_snapshot =
        argument_snapshots.emplace_back();
    if (argument_snapshot == nullptr ||
        !snapshot_v8_typed_call_argument(
            isolate,
            context,
            registry,
            args[index],
            JsBradgePackedArrayKind::NONE,
            *argument_snapshot)) return;
    original_args->Set(context, index - 1, args[index]).Check();
  }

  const JsBradgeTypedDisposalMode disposal_mode =
      registry->typed_method_disposal_mode(method_id);
  if (disposal_mode != JsBradgeTypedDisposalMode::NONE) {
    JsBradgeTypedCallResult result;
    if (dispatch_v8_generated_destructive_method(
            isolate,
            context,
            receiver,
            receiver_token,
            method_id,
            nullptr,
            disposal_mode,
            argument_count,
            false,
            0,
            v8::Local<v8::Value>(),
            args.GetReturnValue(),
            result)) {
      return;
    }
    const String code = typed_error_code_for_result(result);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          argument_snapshots.data(),
          argument_count,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }

#if JSBRADGE_NATIVE_CALL_SPEED
  V8TypedReceiverTokenSnapshot fused_tokens[JSBRADGE_TYPED_MAX_ARGS];
  int fused_token_count = 0;
  V8TypedCallArgumentSnapshot *snapshot_data = argument_snapshots.data();
  for (int index = 0; index < argument_count; index += 1) {
    if (snapshot_data[index].has_object_token) {
      fused_tokens[fused_token_count++] = snapshot_data[index].object_token;
    }
  }
  V8FusedPostCallContext fused_context;
  prepare_v8_fused_post_call_context(
      receiver_token.arena,
      fused_tokens,
      fused_token_count,
      fused_context);
  ScopedV8FusedPostCallContext fused_scope(&fused_context);
#endif
  JsBradgeTypedCallResult result = validated_receiver.registry->call_typed_method_v2_validated(
      validated_receiver.class_id,
      method_id,
      validated,
      typed_args);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  if (!refresh_v8_typed_node_snapshots_after_native_call(
          receiver_token,
          argument_snapshots.data(),
          argument_count
#if JSBRADGE_NATIVE_CALL_SPEED
          , fused_scope.context()
#endif
          )) {
    throw_typed_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Typed Godot Node binding state did not converge after native dispatch.");
    return;
  }

  args.GetReturnValue().Set(typed_args.has_output_descriptors()
      ? make_v8_call_outcome(isolate, context, validated_receiver.registry, result, typed_args, original_args)
      : typed_return_to_v8_value_with_frame(
          isolate,
          context,
          validated_receiver.registry,
          result.value,
          typed_args,
          original_args));
}

void v8_typed_property_get(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  ValidatedV8TypedReceiver validated_receiver;
  if (!decode_v8_typed_object_receiver(isolate, receiver, validated_receiver)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "property get");
    return;
  }
  if (validated_receiver.registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (args.Length() < 1 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot property id must be numeric.");
    return;
  }

  const uint32_t property_id = args[0]->Uint32Value(context).FromMaybe(0);
  JsBradgeValidatedObjectCall validated;
  validated.registry = validated_receiver.registry;
  validated.receiver = make_validated_v8_object(validated_receiver);
  JsBradgeTypedCallResult result = validated_receiver.registry->call_typed_property_get_validated(
      validated_receiver.class_id,
      property_id,
      validated);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(
      isolate, context, validated_receiver.registry, result.value, nullptr));
}

void v8_typed_property_set(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "property set");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot property id and value are required.");
    return;
  }

  const uint32_t property_id = args[0]->Uint32Value(context).FromMaybe(0);
  V8TypedCallArgumentSnapshot argument_snapshot;
  if (!snapshot_v8_typed_call_argument(
          isolate,
          context,
          registry,
          args[1],
          JsBradgePackedArrayKind::NONE,
          argument_snapshot)) return;
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          &argument_snapshot,
          1,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }

  JsBradgeTypedCallResult result = validated_receiver.registry->call_typed_property_set_validated(
      validated_receiver.class_id,
      property_id,
      validated,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(
      isolate, context, validated_receiver.registry, result.value, nullptr));
}

void v8_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "signal connect");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
    return;
  }

  const uint32_t signal_id = args[0]->Uint32Value(context).FromMaybe(0);
  V8TypedCallArgumentSnapshot argument_snapshot;
  if (!snapshot_v8_typed_call_argument(
          isolate,
          context,
          registry,
          args[1],
          JsBradgePackedArrayKind::NONE,
          argument_snapshot)) return;
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          &argument_snapshot,
          1,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }

  JsBradgeTypedCallResult result = validated_receiver.registry->call_typed_signal_connect_validated(
      validated_receiver.class_id,
      signal_id,
      validated,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(
      isolate, context, validated_receiver.registry, result.value));
}

void v8_typed_signal_is_connected(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "signal connected query");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal id and callback id are required.");
    return;
  }

  const uint32_t signal_id = args[0]->Uint32Value(context).FromMaybe(0);
  V8TypedCallArgumentSnapshot argument_snapshot;
  if (!snapshot_v8_typed_call_argument(
          isolate,
          context,
          registry,
          args[1],
          JsBradgePackedArrayKind::NONE,
          argument_snapshot)) return;
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          &argument_snapshot,
          1,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }

  JsBradgeTypedCallResult result = validated_receiver.registry->call_typed_signal_is_connected_validated(
      validated_receiver.class_id,
      signal_id,
      validated,
      typed_args.data(),
      typed_args.size());
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  args.GetReturnValue().Set(typed_return_to_v8_value(
      isolate, context, validated_receiver.registry, result.value));
}

constexpr int JSBRADGE_V8_MAX_DIRECT_OVERLOADS = 16;

bool v8_direct_method_accepts_argument_count(
    const V8DirectTypedMethodData &method_data,
    int argument_count) {
  if (argument_count < method_data.required_argument_count ||
      argument_count > JSBRADGE_TYPED_MAX_ARGS) {
    return false;
  }
  return method_data.is_vararg || argument_count <= method_data.argument_count;
}

struct V8DirectMethodPlanView {
  uint32_t class_id = 0;
  // 注册期已证明单目标；entered isolate 保住计划寿命。重入后仍须复核
  // callback slot，不能把元数据不可变误当作 slot 永远有效。
  const V8DirectTypedMethodDispatchData *plan = nullptr;
  const V8DirectTypedMethodData *method = nullptr;

  void reset() {
    class_id = 0;
    plan = nullptr;
    method = nullptr;
  }
};

struct V8DirectPropertyDispatchSnapshot {
  uint32_t class_id = 0;
  V8DirectTypedPropertyData properties[JSBRADGE_V8_MAX_DIRECT_OVERLOADS];
  int property_count = 0;

  void reset() {
    class_id = 0;
    property_count = 0;
  }
};

bool snapshot_v8_direct_method_dispatch_impl(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    V8DirectMethodPlanView &out,
    bool trusted_data) {
  out.reset();
  if (isolate == nullptr || data.IsEmpty() || !data->IsObject()) return false;
  v8::Local<v8::Object> callback_data = data.As<v8::Object>();
  if (callback_data->InternalFieldCount() < JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT) return false;
  auto *slot = static_cast<V8StableCallbackSlot *>(
      callback_data->GetAlignedPointerFromInternalField(0));
  uint32_t captured_epoch = 0;
  if (!decode_v8_typed_receiver_uint32(
          callback_data->GetAlignedPointerFromInternalField(1), captured_epoch)) return false;
  auto *arena = V8TypedObjectArena::from_isolate(isolate);
  auto *dispatch = arena == nullptr ? nullptr : static_cast<V8DirectTypedMethodDispatchData *>(
      trusted_data
          ? arena->resolve_trusted_callback_slot(
                slot, V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
                V8CallbackSlotRole::METHOD, captured_epoch)
          : arena->resolve_callback_slot(
                slot, V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
                V8CallbackSlotRole::METHOD, captured_epoch));
  if (dispatch == nullptr || dispatch->method == nullptr ||
      (dispatch->method->thunk == nullptr && dispatch->method->native_plan == nullptr)) {
    return false;
  }
  out.class_id = dispatch->class_id;
  out.plan = dispatch;
  out.method = dispatch->method;
  return true;
}

bool snapshot_v8_direct_method_dispatch(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    V8DirectMethodPlanView &out) {
  return snapshot_v8_direct_method_dispatch_impl(isolate, data, out, false);
}

#if JSBRADGE_NATIVE_CALL_SPEED
bool snapshot_v8_trusted_direct_method_dispatch(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    V8DirectMethodPlanView &out) {
  return snapshot_v8_direct_method_dispatch_impl(isolate, data, out, true);
}
#endif

template <typename T>
v8::Local<v8::Value> native_actual_value_to_v8(
    v8::Isolate *isolate, v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry, const T &value) {
  if constexpr (std::is_same_v<T, std::monostate>) return v8::Undefined(isolate);
  else if constexpr (std::is_same_v<T, bool>) return v8::Boolean::New(isolate, value);
  else if constexpr (std::is_same_v<T, int64_t>) return make_v8_int64_value(isolate, value);
  else if constexpr (std::is_same_v<T, double>) return v8::Number::New(isolate, value);
  else if constexpr (std::is_same_v<T, String>) return make_v8_string(isolate, value);
  else if constexpr (std::is_same_v<T, StringName> || std::is_same_v<T, NodePath>) return make_v8_string(isolate, String(value));
  else if constexpr (std::is_same_v<T, Vector2>) return make_v8_vector2_object(isolate, context, value.x, value.y);
  else if constexpr (std::is_same_v<T, Vector2i>) return make_v8_vector2i_object(isolate, context, value.x, value.y);
  else if constexpr (std::is_same_v<T, Vector3>) return make_v8_vector3_object(isolate, context, value.x, value.y, value.z);
  else if constexpr (std::is_same_v<T, Vector3i>) return make_v8_vector3i_object(isolate, context, value.x, value.y, value.z);
  else if constexpr (std::is_same_v<T, Vector4>) return make_v8_vector4_object(isolate, context, value.x, value.y, value.z, value.w);
  else if constexpr (std::is_same_v<T, Vector4i>) return make_v8_vector4i_object(isolate, context, value.x, value.y, value.z, value.w);
  else if constexpr (std::is_same_v<T, Quaternion>) return make_v8_quaternion_object(isolate, context, value.x, value.y, value.z, value.w);
  else if constexpr (std::is_same_v<T, Plane>) return make_v8_plane_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, Basis>) return make_v8_basis_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, Transform2D>) return make_v8_transform2d_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, Transform3D>) return make_v8_transform3d_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, Rect2>) return make_v8_rect2_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, Rect2i>) return make_v8_rect2i_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, AABB>) return make_v8_aabb_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, Color>) return make_v8_color_object(isolate, context, value.r, value.g, value.b, value.a);
  else if constexpr (std::is_same_v<T, Projection>) return make_v8_projection_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, RID>) return make_v8_typed_rid_object(isolate, context, value);
  else if constexpr (std::is_same_v<T, Variant> || std::is_same_v<T, Callable>) return variant_to_v8_value(isolate, context, registry, Variant(value));
  else if constexpr (std::is_same_v<T, void *>) return v8::Null(isolate);
  else return make_v8_native_variant_value(isolate, context, registry, Variant(value));
}

v8::Local<v8::Value> native_slot_return_to_v8(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const JsBradgeNativeMethodSpec &spec,
    const JsBradgeNativeCallResult &result) {
  if (spec.signature->return_type.kind == JSBRADGE_ENGINE_TYPED_VALUE_VOID) return v8::Undefined(isolate);
  if (spec.signature->return_type.kind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT) {
    return materialize_v8_engine_object(
        isolate, context, registry, spec.signature->return_type.class_id, result.engine_object());
  }
  // 返回只访问实际 native 类型；不构造 JsBradgeTypedReturnValue/CallResult。
  return std::visit([&](const auto &value) -> v8::Local<v8::Value> {
    return native_actual_value_to_v8(isolate, context, registry, value);
  }, result.value.storage);
}

void dispatch_v8_native_method_plan(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8DirectMethodPlanView &dispatch_snapshot) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  const JsBradgeBoundNativeMethodPlan &native_plan = *dispatch_snapshot.method->native_plan;
  JsBradgeCallLocalArray<JsBradgeNativeValue, JSBRADGE_TYPED_MAX_ARGS> argument_storage;
  JsBradgeCallLocalArray<V8TypedReceiverTokenSnapshot, JSBRADGE_TYPED_MAX_ARGS> object_tokens;
  JsBradgeCallLocalArray<bool, JSBRADGE_TYPED_MAX_ARGS> has_object_tokens;
  JsBradgeCallLocalArray<V8NativeCallArgumentDescriptor, JSBRADGE_TYPED_MAX_ARGS> descriptors;
  if (!argument_storage.initialize(std::max(args.Length(), int(native_plan.spec->signature->argument_count))) ||
      !object_tokens.initialize(args.Length()) || !has_object_tokens.initialize(args.Length()) ||
      !descriptors.initialize(args.Length())) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Native argument storage exceeds the bounded call capacity.");
    return;
  }
  const std::span<JsBradgeNativeValue> arguments = argument_storage.span();
  int object_token_count = 0;
  bool conversion_may_have_reentered = false;
  for (int index = 0; index < args.Length(); ++index) {
    bool argument_reentered = false;
    if (!snapshot_v8_native_call_argument(
            isolate, context, registry, args[index], arguments[index], object_tokens[index],
            has_object_tokens[index], argument_reentered, descriptors[index])) return;
    if (has_object_tokens[index]) ++object_token_count;
    conversion_may_have_reentered = conversion_may_have_reentered || argument_reentered;
  }
  if (conversion_may_have_reentered) {
    V8DirectMethodPlanView revalidated_plan;
    if (!snapshot_v8_direct_method_dispatch(isolate, args.Data(), revalidated_plan) ||
        revalidated_plan.plan != dispatch_snapshot.plan ||
        revalidated_plan.method != dispatch_snapshot.method ||
        revalidated_plan.class_id != dispatch_snapshot.class_id) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data became stale during conversion.");
      return;
    }
  }
  ValidatedV8TypedReceiver receiver;
  JsBradgeNativeValidatedCall validated;
  JsBradgeCallLocalArray<JsBradgeValidatedObject, JSBRADGE_TYPED_MAX_ARGS> validated_objects;
  JsBradgeCallLocalArray<V8TypedReceiverTokenSnapshot, JSBRADGE_TYPED_MAX_ARGS> refresh_tokens;
  if (!validated_objects.initialize(args.Length()) || !refresh_tokens.initialize(object_token_count)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Native Object argument storage exceeds the bounded call capacity.");
    return;
  }
  if (!decode_v8_typed_object_receiver(receiver_token, receiver)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed during conversion.");
    return;
  }
  validated.registry = receiver.registry;
  validated.receiver = make_validated_v8_object(receiver);
  validated.arguments = validated_objects.span();
  int refresh_token_count = 0;
  for (int index = 0; index < args.Length(); ++index) {
    if (!has_object_tokens[index]) continue;
    ValidatedV8TypedReceiver argument;
    if (!decode_v8_typed_object_receiver(object_tokens[index], argument, V8TypedResolveRole::OBJECT_ARGUMENT) ||
        argument.registry != receiver.registry) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Object argument was disposed during conversion.");
      return;
    }
    validated_objects[index] = make_validated_v8_object(argument);
    refresh_tokens[refresh_token_count++] = object_tokens[index];
  }
  if (dispatch_snapshot.class_id != receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is stale.");
    return;
  }
  if (!v8_direct_method_accepts_argument_count(*dispatch_snapshot.method, args.Length())) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot method argument count is not bound.");
    return;
  }
  // Native Variant wrappers are admissible only for a generated Callable
  // input slot.  Other native Variant/container descriptors remain rejected;
  // inout/output is never admitted by this native-slot route.
  const JsBradgeNativeSignaturePlan *signature = native_plan.spec->signature;
  for (int index = 0; index < args.Length(); ++index) {
    const uint32_t flags = descriptors[index].flags;
    const bool native_variant =
        (flags & JSBRADGE_TYPED_ARG_NATIVE_VARIANT) != 0;
    const bool callable_slot =
        signature != nullptr &&
        size_t(index) < signature->argument_count &&
        signature->arguments != nullptr &&
        signature->arguments[index].kind == JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE;
    if ((flags & JSBRADGE_TYPED_ARG_OUTPUT) != 0 ||
        (native_variant && !callable_slot)) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Native container descriptors do not match this generated method signature.");
      return;
    }
  }
  #if JSBRADGE_NATIVE_CALL_SPEED
  V8FusedPostCallContext fused_context;
  prepare_v8_fused_post_call_context(
      receiver_token.arena,
      refresh_tokens.data(),
      refresh_token_count,
      fused_context);
  ScopedV8FusedPostCallContext fused_scope(&fused_context);
  #endif
  JsBradgeNativeCallResult result;
  if (!jsbradge_invoke_native_method_plan(native_plan, validated, arguments, args.Length(), result)) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, code);
    return;
  }
  if (!refresh_v8_typed_node_tokens_after_native_call(
          receiver_token,
          refresh_tokens.data(),
          refresh_token_count,
          nullptr
#if JSBRADGE_NATIVE_CALL_SPEED
          , false, fused_scope.context()
#endif
          )) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Node binding state did not converge after native dispatch.");
    return;
  }
  args.GetReturnValue().Set(native_slot_return_to_v8(isolate, context, registry, *native_plan.spec, result));
}

#if JSBRADGE_NATIVE_CALL_SPEED
struct V8NativeMethodEntryView {
  V8DirectMethodPlanView dispatch;
  V8TypedObjectArena *arena = nullptr;
  uint32_t runtime_epoch = 0;
};

class V8InvocationLease final {
 public:
  V8InvocationLease(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *record,
      uint32_t epoch,
      uint32_t generation)
      : arena_(arena), record_(record) {
    held_ = arena_ != nullptr && arena_->acquire_invocation_lease(
        record_, epoch, generation);
  }
  V8InvocationLease(
      V8TypedObjectArena *arena,
      V8TypedObjectRecord *record,
      uint32_t epoch,
      uint32_t generation,
      bool callback_validation_complete)
      : arena_(arena), record_(record) {
    held_ = arena_ != nullptr && callback_validation_complete
        ? arena_->acquire_invocation_lease_after_callback_validation(
              record_, epoch, generation)
        : arena_ != nullptr && arena_->acquire_invocation_lease(
              record_, epoch, generation);
  }
  V8InvocationLease(const V8InvocationLease &) = delete;
  V8InvocationLease &operator=(const V8InvocationLease &) = delete;
  ~V8InvocationLease() {
    if (held_) arena_->release_invocation_lease(record_);
  }
  bool held() const { return held_; }
  bool valid(uint32_t epoch, uint32_t generation) const {
    return held_ && arena_->invocation_lease_valid(record_, epoch, generation);
  }

 private:
  V8TypedObjectArena *arena_ = nullptr;
  V8TypedObjectRecord *record_ = nullptr;
  bool held_ = false;
};

enum class V8DirectScalarCallAdmissionError : uint8_t {
  NONE = 0,
  INVALID_RECEIVER,
  METHOD_NOT_BOUND,
  SCALAR_METADATA_STALE,
  RECEIVER_DISPOSED,
};

struct V8DirectScalarCallAdmission {
  V8TypedReceiverTokenSnapshot receiver_token;
  V8DirectMethodPlanView dispatch_snapshot;
  ValidatedV8TypedReceiver receiver;
  const JsBradgeTypedZeroArgScalarMethod *scalar = nullptr;
  V8DirectScalarCallAdmissionError error =
      V8DirectScalarCallAdmissionError::NONE;
};

inline bool snapshot_v8_direct_scalar_call_admission(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    V8DirectScalarCallAdmission &out) {
  out = V8DirectScalarCallAdmission();
  auto *isolate = args.GetIsolate();
  if (!snapshot_v8_typed_object_receiver(isolate, args.This(), out.receiver_token)) {
    out.error = V8DirectScalarCallAdmissionError::INVALID_RECEIVER;
    return false;
  }
  if (!snapshot_v8_trusted_direct_method_dispatch(
          isolate, args.Data(), out.dispatch_snapshot)) {
    out.error = V8DirectScalarCallAdmissionError::METHOD_NOT_BOUND;
    return false;
  }
  if (out.dispatch_snapshot.method == nullptr) {
    out.error = V8DirectScalarCallAdmissionError::METHOD_NOT_BOUND;
    return false;
  }
  const JsBradgeTypedZeroArgScalarMethod &scalar =
      out.dispatch_snapshot.method->direct_zero_arg_scalar;
  if (scalar.kind == JsBradgeTypedZeroArgScalarKind::NONE) {
    out.error = V8DirectScalarCallAdmissionError::SCALAR_METADATA_STALE;
    return false;
  }
  if (out.receiver_token.arena == nullptr ||
      !out.receiver_token.arena->resolve_record_pointer_after_callback_validation(
          out.receiver_token.candidate,
          out.receiver_token.runtime_epoch,
          out.receiver_token.generation,
          out.receiver)) {
    out.error = V8DirectScalarCallAdmissionError::RECEIVER_DISPOSED;
    return false;
  }
  if (out.dispatch_snapshot.class_id != out.receiver.class_id) {
    out.error = V8DirectScalarCallAdmissionError::SCALAR_METADATA_STALE;
    return false;
  }
  out.scalar = &scalar;
  out.error = V8DirectScalarCallAdmissionError::NONE;
  return true;
}

// Ordinary V8 callback adapter for generated zero-argument scalar methods.
// This is deliberately separate from V8 Fast API: it may establish a
// HandleScope, throw the existing typed errors, and retain the callback-local
// lease/ABA proof used by the normal speed route.
void v8_direct_typed_zero_arg_scalar_method_call(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  if (args.Length() != 0) {
    // Optional arguments (when present) must retain the generic conversion and
    // default-argument contract.  The generated scalar thunk is only the
    // zero-supplied-argument shape.
    v8_direct_typed_method_call(args);
    return;
  }

  V8DirectScalarCallAdmission admission;
  if (!snapshot_v8_direct_scalar_call_admission(args, admission)) {
    switch (admission.error) {
      case V8DirectScalarCallAdmissionError::INVALID_RECEIVER:
        throw_invalid_v8_typed_receiver(isolate, args.This(), "zero-arg scalar method call");
        break;
      case V8DirectScalarCallAdmissionError::RECEIVER_DISPOSED:
        throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed before scalar dispatch.");
        break;
      case V8DirectScalarCallAdmissionError::SCALAR_METADATA_STALE:
        throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method metadata is stale.");
        break;
      case V8DirectScalarCallAdmissionError::METHOD_NOT_BOUND:
      default:
        throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method data is missing.");
        break;
    }
    return;
  }
  const V8TypedReceiverTokenSnapshot &receiver_token = admission.receiver_token;
  const V8DirectMethodPlanView &dispatch_snapshot = admission.dispatch_snapshot;
  ValidatedV8TypedReceiver &receiver = admission.receiver;
  const JsBradgeTypedZeroArgScalarMethod &scalar = *admission.scalar;

  const bool receiver_turn_pinned = receiver_token.arena->pin_receiver_for_js_turn(
      receiver_token, receiver.record);
  std::optional<V8InvocationLease> invocation_lease;
  if (!receiver_turn_pinned) {
    invocation_lease.emplace(
        receiver_token.arena,
        receiver.record,
        receiver_token.runtime_epoch,
        receiver_token.generation,
        true);
    if (!invocation_lease->held()) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver could not acquire an invocation lease.");
      return;
    }
  }

  JsBradgeValidatedScalarCall validated;
  validated.registry = receiver.registry;
  validated.receiver = make_validated_v8_object(receiver);
  bool dispatched = false;
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
  switch (scalar.kind) {
    case JsBradgeTypedZeroArgScalarKind::BOOL:
      dispatched = scalar.bool_thunk != nullptr && scalar.bool_thunk(validated, bool_value);
      break;
    case JsBradgeTypedZeroArgScalarKind::INT:
      dispatched = scalar.int_thunk != nullptr && scalar.int_thunk(validated, int_value);
      break;
    case JsBradgeTypedZeroArgScalarKind::FLOAT:
      dispatched = scalar.float_thunk != nullptr && scalar.float_thunk(validated, float_value);
      break;
    default:
      break;
  }
  if (!dispatched) {
    const bool still_valid = receiver_turn_pinned
        ? receiver_token.arena->receiver_turn_pin_valid(
            receiver_token, receiver.record)
        : invocation_lease->valid(
            receiver_token.runtime_epoch,
            receiver_token.generation);
    if (!still_valid) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed during scalar dispatch.");
    } else {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method dispatch failed.");
    }
    return;
  }

#if JSBRADGE_ENABLE_TEST_PROBES
  receiver.registry->note_v8_direct_zero_arg_scalar_dispatch();
#endif
  receiver.registry->note_generated_method_dispatch();
  receiver.registry->note_v8_method_plan_dispatch();
  if (!refresh_v8_typed_node_tokens_after_native_call<true>(
          receiver_token,
          nullptr,
          0,
          receiver.record,
          true,
          nullptr,
          receiver_turn_pinned)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver became invalid after scalar dispatch.");
    return;
  }
  switch (scalar.kind) {
    case JsBradgeTypedZeroArgScalarKind::BOOL:
      args.GetReturnValue().Set(v8::Boolean::New(isolate, bool_value));
      break;
    case JsBradgeTypedZeroArgScalarKind::INT:
      args.GetReturnValue().Set(make_v8_int64_value(isolate, int_value));
      break;
    case JsBradgeTypedZeroArgScalarKind::FLOAT:
      args.GetReturnValue().Set(v8::Number::New(isolate, float_value));
      break;
    default:
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot scalar method return kind is invalid.");
      break;
  }
}

bool snapshot_v8_native_method_entry(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    V8NativeMethodEntryView &out) {
  out = V8NativeMethodEntryView();
  auto *isolate = args.GetIsolate();
  if (isolate == nullptr) return false;
  // Only installed native callbacks reach this helper. Their private Data is
  // created and shape-checked by make_v8_callback_data before publication.
  // Do not apply this assumption to the user-supplied receiver or arguments.
  auto callback_data = args.Data().As<v8::Object>();
  auto *slot = static_cast<V8StableCallbackSlot *>(callback_data->GetAlignedPointerFromInternalField(0));
  uint32_t captured_epoch = 0;
  if (!decode_v8_typed_receiver_uint32(callback_data->GetAlignedPointerFromInternalField(1), captured_epoch)) return false;
  auto *arena = V8TypedObjectArena::from_isolate(isolate);
  // Data 由本 isolate 的注册器建立且不暴露给 JS；slot 字段/epoch/owner 校验仍完整执行。
  auto *dispatch = arena == nullptr ? nullptr : static_cast<V8DirectTypedMethodDispatchData *>(
      arena->resolve_trusted_callback_slot(slot, V8CallbackTokenKind::DIRECT_METHOD_DISPATCH,
          V8CallbackSlotRole::METHOD, captured_epoch));
  if (dispatch == nullptr || dispatch->method == nullptr || dispatch->method->native_plan == nullptr) return false;
  out.dispatch.class_id = dispatch->class_id;
  out.dispatch.plan = dispatch;
  out.dispatch.method = dispatch->method;
  out.arena = arena;
  out.runtime_epoch = captured_epoch;
  return true;
}

struct V8NativeSuppliedArgument {
  std::optional<JsBradgeNativeValue> compatibility;
  V8TypedReceiverTokenSnapshot object_token;
  V8NativeCallArgumentDescriptor descriptor;
  V8TypedObjectArgumentKind object_kind = V8TypedObjectArgumentKind::NON_TYPED_OBJECT;
  bool direct = false;
  bool has_object_token = false;
  bool reentered = false;
};

struct V8NativeSuppliedFrame {
  // optional::emplace() must default-initialize the arrays, not zero their
  // unused raw capacity. Member defaults still initialize all live metadata.
  V8NativeSuppliedFrame() {}

  JsBradgeCallLocalArray<V8NativeSuppliedArgument, JSBRADGE_TYPED_MAX_ARGS> arguments;
  JsBradgeCallLocalArray<JsBradgeValidatedObject, JSBRADGE_TYPED_MAX_ARGS> validated_objects;
  JsBradgeCallLocalArray<V8TypedReceiverTokenSnapshot, JSBRADGE_TYPED_MAX_ARGS> refresh_tokens;
  int refresh_count = 0;
  bool reentered = false;

  bool initialize(const v8::FunctionCallbackInfo<v8::Value> &args) {
    if (!arguments.initialize(args.Length()) || !validated_objects.initialize(args.Length()) ||
        !refresh_tokens.initialize(args.Length())) return false;
    // Capture all wrapper identities before the first user getter. A disposed
    // supplied wrapper still raises at its original snapshot position below.
    for (int index = 0; index < args.Length(); ++index) {
      if (args[index]->IsObject()) arguments[index].object_kind = classify_v8_typed_object_argument(
          args.GetIsolate(), args[index].As<v8::Object>(), arguments[index].object_token);
    }
    return true;
  }
};

bool snapshot_v8_native_compatibility_argument(
    const v8::FunctionCallbackInfo<v8::Value> &args, int index,
    JsBradgeTypedBindingRegistry *registry, V8NativeSuppliedArgument &argument) {
  auto *isolate = args.GetIsolate();
  argument.compatibility.emplace();
  if (argument.object_kind == V8TypedObjectArgumentKind::DISPOSED_TYPED_OBJECT) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Object argument has already been disposed.");
    return false;
  }
  if (argument.object_kind == V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT) {
    // Preserve an immediate snapshot failure if an earlier getter disposed this
    // wrapper. Keep the original token for final generation/ABA revalidation.
    V8TypedReceiverTokenSnapshot current_token;
    if (classify_v8_typed_object_argument(isolate, args[index].As<v8::Object>(), current_token) !=
        V8TypedObjectArgumentKind::LIVE_TYPED_OBJECT) {
      throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Object argument has already been disposed.");
      return false;
    }
    argument.has_object_token = true;
    argument.compatibility->set_source<void *>(JsBradgeTypedValueKind::OBJECT, nullptr);
    argument.descriptor.flags = JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
    return true;
  }
  return snapshot_v8_native_call_argument(isolate, isolate->GetCurrentContext(), registry, args[index],
      *argument.compatibility, argument.object_token, argument.has_object_token, argument.reentered, argument.descriptor);
}

template <uint32_t Kind>
bool snapshot_v8_signature_argument(const v8::FunctionCallbackInfo<v8::Value> &args,
    int index, JsBradgeTypedBindingRegistry *registry, V8NativeSuppliedArgument &argument,
    V8NativeActualStorage<typename JsBradgeNativeCodecType<Kind>::Type> &storage) {
  auto value = args[index];
  auto *isolate = args.GetIsolate();
  if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_BOOL) {
    if (value->IsBoolean()) { storage.emplace(value->BooleanValue(isolate)); argument.direct = true; }
  } else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_INT || Kind == JSBRADGE_ENGINE_TYPED_VALUE_FLOAT) {
    if (value->IsNumber() || value->IsBigInt()) {
      V8CheckedNativeNumber number;
      if (!snapshot_v8_checked_native_number(isolate, isolate->GetCurrentContext(), value, number)) return false;
      if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_FLOAT) {
        storage.emplace(number.is_integer ? double(number.integer) : number.floating);
        argument.direct = true;
      } else if (number.is_integer) {
        storage.emplace(number.integer);
        argument.direct = true;
      }
    }
  } else if constexpr (Kind == JSBRADGE_ENGINE_TYPED_VALUE_STRING) {
    if (value->IsString()) { storage.emplace(v8_value_to_godot(isolate, value)); argument.direct = true; }
  }
  return argument.direct ? !isolate->HasPendingException()
      : snapshot_v8_native_compatibility_argument(args, index, registry, argument);
}

template <uint32_t... Kinds, size_t... Indices>
bool snapshot_v8_signature_arguments(const v8::FunctionCallbackInfo<v8::Value> &args,
    JsBradgeTypedBindingRegistry *registry, V8NativeSuppliedFrame &frame,
    std::tuple<V8NativeActualStorage<typename JsBradgeNativeCodecType<Kinds>::Type>...> &storage,
    std::index_sequence<Indices...>) {
  // && preserves snapshot failures and original argument/getter order.
  if (!((Indices >= size_t(args.Length()) || snapshot_v8_signature_argument<Kinds>(
          args, int(Indices), registry, frame.arguments[Indices], std::get<Indices>(storage))) && ...)) return false;
  for (int index = int(sizeof...(Kinds)); index < args.Length(); ++index) {
    if (!snapshot_v8_native_compatibility_argument(args, index, registry, frame.arguments[index])) return false;
  }
  for (int index = 0; index < args.Length(); ++index) frame.reentered |= frame.arguments[index].reentered;
  return true;
}

template <size_t Index, uint32_t Kind, typename Storage>
bool prepare_v8_signature_argument(const JsBradgeNativeMethodSpec &spec,
    const JsBradgeNativeValidatedCall &validated, int supplied_count,
    V8NativeSuppliedFrame *frame, Storage &storage, const void **native_arguments,
    JsBradgeTypedError &error) {
  using T = typename JsBradgeNativeCodecType<Kind>::Type;
  if (Index >= size_t(supplied_count)) {
    // Fixed callback admission proved the complete immutable trailing-default
    // table; runtime argc was checked after conversion and object revalidation.
    const size_t default_index = Index - spec.required_argument_count;
    storage.initialize_default(spec.defaults[default_index].initialize_storage);
  } else if (!frame->arguments[Index].direct) {
    auto &argument = frame->arguments[Index];
    T *prepared = static_cast<T *>(jsbradge_prepare_native_argument<Kind>(
        spec.signature->arguments[Index].class_id, int(Index), validated, *argument.compatibility));
    if (prepared == nullptr) { error = JsBradgeTypedError::JSB_TYPE_MISMATCH; return false; }
    storage.emplace(*prepared);
  }
  native_arguments[Index] = storage.get();
  return true;
}

template <uint32_t... Kinds, size_t... Indices>
bool prepare_v8_signature_arguments(const JsBradgeNativeMethodSpec &spec,
    const JsBradgeNativeValidatedCall &validated, int supplied_count,
    V8NativeSuppliedFrame *frame,
    std::tuple<V8NativeActualStorage<typename JsBradgeNativeCodecType<Kinds>::Type>...> &storage,
    const void **native_arguments, JsBradgeTypedError &error, std::index_sequence<Indices...>) {
  return (prepare_v8_signature_argument<Indices, Kinds>(spec, validated, supplied_count,
      frame, std::get<Indices>(storage), native_arguments, error) && ...);
}

template <uint32_t ReturnKind, JsBradgeNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>
void v8_signature_native_method_call(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  auto context = isolate->GetCurrentContext();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, args.This(), receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, args.This(), "method call");
    return;
  }
  V8NativeMethodEntryView method_entry;
  if (!snapshot_v8_native_method_entry(args, method_entry)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is missing.");
    return;
  }
  const V8DirectMethodPlanView &dispatch_snapshot = method_entry.dispatch;
  auto *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr || args.Length() > JSBRADGE_TYPED_MAX_ARGS) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
#if JSBRADGE_ENABLE_TEST_PROBES
  registry->note_v8_native_full_callback();
#endif
  const auto &native_plan = *dispatch_snapshot.method->native_plan;
  // Copy immutable spec pointer before user code, then revalidate the plan after it.
  const auto *spec = native_plan.spec;
  std::tuple<V8NativeActualStorage<typename JsBradgeNativeCodecType<ArgumentKinds>::Type>...> storage;
  std::optional<V8NativeSuppliedFrame> frame;
  if (args.Length() != 0) {
    frame.emplace();
    if (!frame->initialize(args) || !snapshot_v8_signature_arguments<ArgumentKinds...>(args, registry,
            *frame, storage, std::index_sequence_for<typename JsBradgeNativeCodecType<ArgumentKinds>::Type...>{})) return;
  }
  if (frame && frame->reentered) {
    V8NativeMethodEntryView revalidated_entry;
    if (!snapshot_v8_native_method_entry(args, revalidated_entry) ||
        revalidated_entry.dispatch.plan != dispatch_snapshot.plan ||
        revalidated_entry.dispatch.method != dispatch_snapshot.method ||
        revalidated_entry.dispatch.class_id != dispatch_snapshot.class_id ||
        revalidated_entry.arena != method_entry.arena ||
        revalidated_entry.runtime_epoch != method_entry.runtime_epoch) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data became stale during conversion.");
      return;
    }
    method_entry = revalidated_entry;
  }
  ValidatedV8TypedReceiver receiver;
  if (receiver_token.arena != method_entry.arena ||
      receiver_token.runtime_epoch != method_entry.runtime_epoch ||
      !method_entry.arena->resolve_record_pointer_after_callback_validation(
          receiver_token.candidate, receiver_token.runtime_epoch, receiver_token.generation, receiver)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver was disposed during conversion.");
    return;
  }
  V8InvocationLease invocation_lease(
      receiver_token.arena,
      receiver.record,
      receiver_token.runtime_epoch,
      receiver_token.generation);
  if (!invocation_lease.held()) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver could not acquire an invocation lease.");
    return;
  }
  JsBradgeNativeValidatedCall validated;
  validated.registry = receiver.registry;
  validated.receiver = make_validated_v8_object(receiver);
  if (frame) {
    validated.arguments = frame->validated_objects.span();
    for (int index = 0; index < args.Length(); ++index) {
      auto &snapshot = frame->arguments[index];
      if (!snapshot.has_object_token) continue;
      ValidatedV8TypedReceiver argument;
      if (!decode_v8_typed_object_receiver(snapshot.object_token, argument, V8TypedResolveRole::OBJECT_ARGUMENT) ||
          argument.registry != receiver.registry) {
        throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Object argument was disposed during conversion.");
        return;
      }
      frame->validated_objects[index] = make_validated_v8_object(argument);
      frame->refresh_tokens[frame->refresh_count++] = snapshot.object_token;
    }
  }
  if (dispatch_snapshot.class_id != receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is stale.");
    return;
  }
  if (!v8_direct_method_accepts_argument_count(*dispatch_snapshot.method, args.Length())) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot method argument count is not bound.");
    return;
  }
  constexpr std::array<uint32_t, sizeof...(ArgumentKinds)> signature_kinds = {
      ArgumentKinds...};
  if (frame) for (int index = 0; index < args.Length(); ++index) {
    const uint32_t flags = frame->arguments[index].descriptor.flags;
    const bool native_variant =
        (flags & JSBRADGE_TYPED_ARG_NATIVE_VARIANT) != 0;
    const bool callable_slot =
        size_t(index) < signature_kinds.size() &&
        signature_kinds[size_t(index)] == JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE;
    if ((flags & JSBRADGE_TYPED_ARG_OUTPUT) != 0 ||
        (native_variant && !callable_slot)) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Native container descriptors do not match this generated method signature.");
      return;
    }
  }
  JsBradgeTypedError error = JsBradgeTypedError::OK;
  std::array<const void *, sizeof...(ArgumentKinds)> native_arguments;
  // Cold metadata admission + generated signature matching prove fixed arity,
  // storage shape and the bound handle. Dynamic receiver/class/argc checks above
  // remain mandatory; numeric and compact entries keep the generic validator.
  if (!prepare_v8_signature_arguments<ArgumentKinds...>(*spec, validated, args.Length(),
          frame ? &*frame : nullptr, storage, native_arguments.data(), error,
          std::index_sequence_for<typename JsBradgeNativeCodecType<ArgumentKinds>::Type...>{})) {
    const String code = JsBradgeTypedHandleStore::error_message(error);
    throw_typed_error(isolate, code, code);
    return;
  }
  V8FusedPostCallContext fused_context;
  prepare_v8_fused_post_call_context(
      receiver_token.arena,
      frame ? frame->refresh_tokens.data() : nullptr,
      frame ? frame->refresh_count : 0,
      fused_context);
  ScopedV8FusedPostCallContext fused_scope(&fused_context);
  V8NativeActualReturn<ReturnKind, ReturnOwnership> result;
  if (!jsbradge_invoke_prepared_native_method(native_plan, validated, native_arguments.data(),
          result.pointer(), uint32_t(sizeof...(ArgumentKinds)), false, error)) {
    const String code = JsBradgeTypedHandleStore::error_message(error);
    throw_typed_error(isolate, code, code);
    return;
  }
  if (!refresh_v8_typed_node_tokens_after_native_call<true>(receiver_token,
          frame ? frame->refresh_tokens.data() : nullptr, frame ? frame->refresh_count : 0,
          receiver.record,
          true,
          fused_scope.context())) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot Node binding state did not converge after native dispatch.");
    return;
  }
  if constexpr (ReturnKind == JSBRADGE_ENGINE_TYPED_VALUE_OBJECT) {
    args.GetReturnValue().Set(materialize_v8_engine_object(isolate, context, registry,
        spec->signature->return_type.class_id, result.engine_object()));
  } else {
    args.GetReturnValue().Set(native_actual_value_to_v8(isolate, context, registry, result.value));
  }
}
#include "../../generated/godot_v8_native_method_entries.inc"
#endif

bool v8_fast_api_enabled() {
  // Signature compatibility alone does not prove no JS re-entry/allocation or
  // error equivalence. Keep generated assets, but quarantine their admission
  // until that contract is verified. No environment override can bypass it.
  return false;
}

const v8::CFunction *v8_fast_c_function_for_generated_method(
    const JsBradgeGeneratedTypedMethodInfo &info) {
  if (info.disposal_mode != JsBradgeTypedDisposalMode::NONE) return nullptr;
  return v8_fast_api_enabled()
      ? generated_v8_fast_method(
            info.declaring_class_id,
            info.method_id)
      : nullptr;
}

v8::FunctionCallback v8_callback_for_generated_method(
    const JsBradgeGeneratedTypedMethodInfo &info) {
  if (info.disposal_mode == JsBradgeTypedDisposalMode::DEFERRED_QUEUE_FREE) {
    return v8_direct_typed_destructive_method_call;
  }
  if (info.disposal_mode != JsBradgeTypedDisposalMode::NONE) return nullptr;
#if JSBRADGE_NATIVE_CALL_SPEED
  JsBradgeTypedZeroArgScalarMethod scalar;
  if (generated_v8_zero_arg_scalar_method(
          info.declaring_class_id, info.method_id, scalar)) {
    return v8_direct_typed_zero_arg_scalar_method_call;
  }
  if (info.native_spec != nullptr && info.native_spec == find_generated_godot_native_method_spec(
          info.declaring_class_id, info.method_id)) {
    v8::FunctionCallback native = generated_v8_native_method_callback(info.declaring_class_id, info.method_id);
    if (native != nullptr) return native;
  }
#endif
  v8::FunctionCallback specialized = generated_v8_specialized_method_callback(
      info.declaring_class_id,
      info.method_id);
  return specialized == nullptr ? v8_direct_typed_method_call : specialized;
}

bool snapshot_v8_direct_property_dispatch(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    V8CallbackSlotRole role,
    V8DirectPropertyDispatchSnapshot &out) {
  out.reset();
  V8DirectTypedPropertyDispatchData *dispatch =
      static_cast<V8DirectTypedPropertyDispatchData *>(decode_v8_callback_data(
          isolate,
          data,
          V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
          role));
  if (dispatch == nullptr ||
      dispatch->properties.size() > JSBRADGE_V8_MAX_DIRECT_OVERLOADS) {
    return false;
  }
  out.class_id = dispatch->class_id;
  for (V8DirectTypedPropertyData *property : dispatch->properties) {
    if (property == nullptr) return false;
    out.properties[out.property_count++] = *property;
  }
  return true;
}

struct V8DirectPropertyFastSnapshot {
  V8TypedObjectArena *arena = nullptr;
  uint32_t class_id = 0;
  const V8DirectTypedPropertyData *property = nullptr;
};

bool snapshot_trusted_v8_direct_property(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    V8CallbackSlotRole role,
    bool require_setter,
    V8DirectPropertyFastSnapshot &out) {
  out = V8DirectPropertyFastSnapshot();
  if (isolate == nullptr || data.IsEmpty() || !data->IsObject()) return false;
  v8::Local<v8::Object> callback_data = data.As<v8::Object>();
  if (callback_data->InternalFieldCount() <
      JSBRADGE_STABLE_CALLBACK_DATA_FIELD_COUNT) {
    return false;
  }
  V8StableCallbackSlot *slot = static_cast<V8StableCallbackSlot *>(
      callback_data->GetAlignedPointerFromInternalField(0));
  uint32_t captured_epoch = 0;
  if (!decode_v8_typed_receiver_uint32(
          callback_data->GetAlignedPointerFromInternalField(1),
          captured_epoch)) {
    return false;
  }
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  V8DirectTypedPropertyDispatchData *dispatch = arena == nullptr
      ? nullptr
      : static_cast<V8DirectTypedPropertyDispatchData *>(
            arena->resolve_trusted_callback_slot(
                slot,
                V8CallbackTokenKind::DIRECT_PROPERTY_DISPATCH,
                role,
                captured_epoch));
  if (dispatch == nullptr || dispatch->properties.size() != 1) return false;
  const V8DirectTypedPropertyData *property = dispatch->properties[0];
  if (property == nullptr) return false;
  const bool scalar_available =
      property->scalar_kind != JsBradgeTypedScalarKind::NONE &&
      (require_setter
          ? property->scalar_setter != nullptr
          : property->scalar_getter != nullptr);
  const bool native_variant_available = require_setter
      ? property->native_variant_setter != nullptr
      : property->native_variant_getter != nullptr;
  if (!scalar_available && !native_variant_available) {
    return false;
  }
  out.arena = arena;
  out.class_id = dispatch->class_id;
  out.property = property;
  return true;
}

bool snapshot_v8_direct_signal_data(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    uint32_t &out_signal_id) {
  V8DirectTypedSignalData *signal =
      static_cast<V8DirectTypedSignalData *>(decode_v8_callback_data(
          isolate,
          data,
          V8CallbackTokenKind::DIRECT_SIGNAL,
          V8CallbackSlotRole::SIGNAL));
  if (signal == nullptr) return false;
  out_signal_id = signal->signal_id;
  return true;
}

bool snapshot_v8_direct_signal_query_data(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    uint32_t &out_signal_id) {
  V8DirectTypedSignalData *signal =
      static_cast<V8DirectTypedSignalData *>(decode_v8_callback_data(
          isolate,
          data,
          V8CallbackTokenKind::DIRECT_SIGNAL,
          V8CallbackSlotRole::SIGNAL_QUERY));
  if (signal == nullptr) return false;
  out_signal_id = signal->signal_id;
  return true;
}

void v8_direct_typed_destructive_method_call(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "destructive method call");
    return;
  }
  V8DirectMethodPlanView dispatch_snapshot;
  if (!snapshot_v8_direct_method_dispatch(
          isolate, args.Data(), dispatch_snapshot)) {
    throw_typed_error(
        isolate,
        "JSB_METHOD_NOT_BOUND",
        "Typed Godot destructive method requires one stable generated binding.");
    return;
  }
  const V8DirectTypedMethodData &method_data = *dispatch_snapshot.method;
  if (dispatch_snapshot.class_id == 0 ||
      method_data.direct_destructive_thunk == nullptr ||
      method_data.disposal_mode == JsBradgeTypedDisposalMode::NONE ||
      method_data.required_argument_count != 0 ||
      method_data.argument_count != 0 || method_data.is_vararg ||
      args.Length() != 0) {
    throw_typed_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Typed Godot destructive method metadata or arguments are invalid.");
    return;
  }
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  JsBradgeTypedCallResult result;
  if (dispatch_v8_generated_destructive_method(
          isolate,
          context,
          receiver,
          receiver_token,
          method_data.method_id,
          method_data.direct_destructive_thunk,
          method_data.disposal_mode,
          0,
          false,
          dispatch_snapshot.class_id,
          v8::Local<v8::Value>(),
          args.GetReturnValue(),
          result)) {
    receiver_token.arena->binding_registry()->note_v8_method_plan_dispatch();
    return;
  }
  const String code = typed_error_code_for_result(result);
  throw_typed_error(
      isolate,
      code,
      result.message.is_empty() ? code : result.message);
}

_NO_INLINE_ void dispatch_v8_legacy_method_plan(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    const V8TypedReceiverTokenSnapshot &receiver_token,
    const V8DirectMethodPlanView &dispatch_snapshot,
    JsBradgeTypedBindingRegistry *registry) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Object> receiver = args.This();
  const V8DirectTypedMethodData &method_data = *dispatch_snapshot.method;
  const bool accepts_argument_count =
      v8_direct_method_accepts_argument_count(method_data, args.Length());
  if (method_data.direct_required_object_thunk != nullptr &&
      args.Length() == method_data.required_argument_count) {
    V8TypedReceiverTokenSnapshot
        direct_argument_tokens[JSBRADGE_TYPED_MAX_ARGS];
    bool direct_arguments_ready = true;
    for (int index = 0; index < args.Length(); index += 1) {
      if (!args[index]->IsObject() ||
          !snapshot_v8_typed_object_receiver(
              isolate,
              args[index].As<v8::Object>(),
              direct_argument_tokens[index])) {
        direct_arguments_ready = false;
        break;
      }
    }
    if (direct_arguments_ready) {
      ValidatedV8TypedReceiver direct_receiver;
      JsBradgeValidatedObjectCall direct_validated;
      if (!resolve_v8_direct_object_tokens(
              receiver_token,
              direct_argument_tokens,
              args.Length(),
              direct_receiver,
              direct_validated)) {
        throw_typed_error(
            isolate,
            "JSB_OBJECT_DISPOSED",
            "Typed Godot receiver or Object argument was disposed before direct native dispatch.");
        return;
      }
      if (dispatch_snapshot.class_id != direct_receiver.class_id) {
        throw_typed_error(
            isolate,
            "JSB_METHOD_NOT_BOUND",
            "Typed Godot direct Object method metadata is stale.");
        return;
      }
      // 只有快形状已执行时才返回；类型不匹配的 false 沿原通用 codec
      // 产生既有错误。快形状的拒绝不能执行 native 或触发 JS getter。
#if JSBRADGE_NATIVE_CALL_SPEED
      V8FusedPostCallContext fused_context;
      prepare_v8_fused_post_call_context(
          receiver_token.arena,
          direct_argument_tokens,
          args.Length(),
          fused_context);
      ScopedV8FusedPostCallContext fused_scope(&fused_context);
#endif
      if (method_data.direct_required_object_thunk(direct_validated)) {
        if (!refresh_v8_typed_node_tokens_after_native_call(
                receiver_token,
                direct_argument_tokens,
                args.Length()
#if JSBRADGE_NATIVE_CALL_SPEED
                , nullptr, false, fused_scope.context()
#endif
                )) {
          throw_typed_error(
              isolate,
              "JSB_OBJECT_DISPOSED",
              "Typed Godot Node binding state did not converge after direct native dispatch.");
          return;
        }
        direct_receiver.registry->note_generated_method_dispatch();
        direct_receiver.registry->note_v8_method_plan_dispatch();
        args.GetReturnValue().Set(v8::Undefined(isolate));
        return;
      }
    }
  }

  v8::Local<v8::Context> context = isolate->GetCurrentContext();

  V8TypedCallArgumentSnapshotBuffer argument_snapshots;
  v8::Local<v8::Array> original_args;
  bool conversion_may_have_reentered = false;
  bool requires_original_args = false;
  for (int index = 0; index < args.Length(); index += 1) {
    V8TypedCallArgumentSnapshot *argument_snapshot =
        argument_snapshots.emplace_back();
    if (argument_snapshot == nullptr) {
      throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
      return;
    }
    // 错误 arity 仍先以 NONE 转换，再按原顺序拒绝；不跳过 getter，
    // 也不把显式 undefined 当成缺席默认值。额外 vararg 没有 packed 约束。
    const JsBradgePackedArrayKind expected_kind =
        accepts_argument_count && index < method_data.argument_count
        ? jsbradge_packed_array_kind_at(method_data.packed_array_signature, index)
        : JsBradgePackedArrayKind::NONE;
    if (!snapshot_v8_typed_call_argument(
            isolate,
            context,
            registry,
            args[index],
            expected_kind,
            *argument_snapshot)) return;
    conversion_may_have_reentered = conversion_may_have_reentered ||
        argument_snapshot->conversion_may_have_reentered;
    requires_original_args = requires_original_args ||
        (argument_snapshot->descriptor.flags &
            (JSBRADGE_TYPED_ARG_OUTPUT |
             JSBRADGE_TYPED_ARG_NATIVE_VARIANT)) != 0;
  }
  if (requires_original_args) {
    original_args = v8::Array::New(isolate, args.Length());
    for (int index = 0; index < args.Length(); index += 1) {
      original_args->Set(context, index, args[index]).Check();
    }
  }

  if (method_data.disposal_mode != JsBradgeTypedDisposalMode::NONE &&
      accepts_argument_count) {
    JsBradgeTypedCallResult result;
    if (dispatch_v8_generated_destructive_method(
            isolate,
            context,
            receiver,
            receiver_token,
            method_data.method_id,
            method_data.direct_destructive_thunk,
            method_data.disposal_mode,
            args.Length(),
            true,
            dispatch_snapshot.class_id,
            args.Data(),
            args.GetReturnValue(),
            result)) {
      registry->note_v8_method_plan_dispatch();
      return;
    }
    const String code = typed_error_code_for_result(result);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }

  if (conversion_may_have_reentered) {
    V8DirectMethodPlanView revalidated_plan;
    if (!snapshot_v8_direct_method_dispatch(
            isolate, args.Data(), revalidated_plan) ||
        revalidated_plan.plan != dispatch_snapshot.plan ||
        revalidated_plan.method != dispatch_snapshot.method ||
        revalidated_plan.class_id != dispatch_snapshot.class_id) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data became stale during conversion.");
      return;
    }
  }
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          argument_snapshots.data(),
          args.Length(),
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }
  if (dispatch_snapshot.class_id != validated_receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is stale.");
    return;
  }
  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_METHOD_NOT_BOUND;
  if (accepts_argument_count) {
    const bool direct_success = direct_v8_typed_method_to_native(
            isolate,
            context,
            validated_receiver,
            validated,
            method_data,
            receiver_token,
            argument_snapshots.data(),
            args.Length(),
            typed_args,
            original_args,
            requires_original_args,
            args.GetReturnValue(),
            last_result);
    if (direct_success) {
      return;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_method_call(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "method call");
    return;
  }
  V8DirectMethodPlanView dispatch_snapshot;
  if (!snapshot_v8_direct_method_dispatch(
          isolate, args.Data(), dispatch_snapshot)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct method data is missing.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr || args.Length() > JSBRADGE_TYPED_MAX_ARGS) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed method argument count exceeds JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }

  const V8DirectTypedMethodData &method_data = *dispatch_snapshot.method;
  if (method_data.native_plan != nullptr) {
    dispatch_v8_native_method_plan(args, receiver_token, dispatch_snapshot);
    return;
  }
  dispatch_v8_legacy_method_plan(args, receiver_token, dispatch_snapshot, registry);
}

void v8_direct_typed_property_get(
    v8::Local<v8::Name> property,
    const v8::PropertyCallbackInfo<v8::Value> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = info.This();
  V8DirectPropertyFastSnapshot property_fast;
  if (snapshot_trusted_v8_direct_property(
          isolate,
          info.Data(),
          V8CallbackSlotRole::PROPERTY_NATIVE_GETTER,
          false,
          property_fast)) {
    ValidatedV8TypedReceiver validated_receiver;
    if (!decode_v8_typed_object_receiver_after_callback_validation(
            property_fast.arena, receiver, validated_receiver)) {
      throw_invalid_v8_typed_receiver(isolate, receiver, "direct property get");
      return;
    }
    if (validated_receiver.registry == nullptr ||
        property_fast.class_id != validated_receiver.class_id) {
      throw_typed_error(
          isolate,
          "JSB_METHOD_NOT_BOUND",
          "Typed Godot direct property data is stale.");
      return;
    }
    if (property_fast.property->scalar_kind !=
            JsBradgeTypedScalarKind::NONE &&
        property_fast.property->scalar_getter != nullptr) {
      JsBradgeTypedScalarValue scalar_value;
      if (!property_fast.property->scalar_getter(
              validated_receiver.engine_object_ptr,
              scalar_value)) {
        throw_typed_error(
            isolate,
            "JSB_TYPE_MISMATCH",
            "Typed Godot direct scalar property getter rejected the receiver.");
        return;
      }
      validated_receiver.registry->note_generated_property_dispatch();
      info.GetReturnValue().Set(typed_scalar_to_v8_value(
          isolate, property_fast.property->scalar_kind, scalar_value));
      return;
    }
    if (property_fast.property->native_variant_getter == nullptr) {
      throw_typed_error(
          isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property getter is missing.");
      return;
    }
    Variant native_value;
    if (!property_fast.property->native_variant_getter(
            validated_receiver.engine_object_ptr,
            native_value)) {
      throw_typed_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Typed Godot direct native Variant property getter rejected the receiver.");
      return;
    }
    validated_receiver.registry->note_generated_property_dispatch();
    info.GetReturnValue().Set(make_v8_native_variant_value(
        isolate, context, validated_receiver.registry, native_value));
    return;
  }
  V8DirectPropertyDispatchSnapshot dispatch_snapshot;
  if (!snapshot_v8_direct_property_dispatch(
          isolate,
          info.Data(),
          V8CallbackSlotRole::PROPERTY_NATIVE_GETTER,
          dispatch_snapshot)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property data is missing.");
    return;
  }
  ValidatedV8TypedReceiver validated_receiver;
  if (!decode_v8_typed_object_receiver(isolate, receiver, validated_receiver)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "property get");
    return;
  }
  if (validated_receiver.registry == nullptr ||
      dispatch_snapshot.class_id != validated_receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property data is missing.");
    return;
  }
  JsBradgeValidatedObjectCall validated;
  validated.registry = validated_receiver.registry;
  validated.receiver = make_validated_v8_object(validated_receiver);
  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
    const V8DirectTypedPropertyData &property_data =
        dispatch_snapshot.properties[index];
    if (direct_v8_typed_property_get_to_native(
            isolate,
            context,
            validated_receiver,
            validated,
            property_data,
            info.GetReturnValue(),
            last_result)) {
      return;
    }
    if (last_result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        last_result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_set(
    v8::Local<v8::Name> property,
    v8::Local<v8::Value> value,
    const v8::PropertyCallbackInfo<void> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Object> receiver = info.This();
  V8DirectPropertyFastSnapshot property_fast;
  if (snapshot_trusted_v8_direct_property(
          isolate,
          info.Data(),
          V8CallbackSlotRole::PROPERTY_NATIVE_SETTER,
          true,
          property_fast)) {
    if (property_fast.property->scalar_kind !=
            JsBradgeTypedScalarKind::NONE &&
        property_fast.property->scalar_setter != nullptr) {
      v8::Local<v8::Context> context = isolate->GetCurrentContext();
      JsBradgeTypedScalarValue scalar_value;
      const V8TypedScalarConversionResult scalar_conversion =
          v8_value_to_typed_scalar(
              isolate,
              context,
              value,
              property_fast.property->scalar_kind,
              scalar_value);
      if (scalar_conversion == V8TypedScalarConversionResult::SUCCESS) {
        ValidatedV8TypedReceiver validated_receiver;
        if (!decode_v8_typed_object_receiver_after_callback_validation(
                property_fast.arena, receiver, validated_receiver)) {
          throw_invalid_v8_typed_receiver(isolate, receiver, "scalar property set");
          return;
        }
        if (validated_receiver.registry == nullptr ||
            property_fast.class_id != validated_receiver.class_id) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct scalar property data is stale.");
          return;
        }
        if (!property_fast.property->scalar_setter(
                validated_receiver.engine_object_ptr,
                scalar_value)) {
          throw_typed_error(
              isolate,
              "JSB_TYPE_MISMATCH",
              "Typed Godot direct scalar property setter rejected the value.");
          return;
        }
        validated_receiver.registry->note_generated_property_dispatch();
        return;
      }
      if (scalar_conversion == V8TypedScalarConversionResult::TYPE_MISMATCH) {
        if (!isolate->HasPendingException()) {
          throw_typed_error(
              isolate,
              "JSB_TYPE_MISMATCH",
            "Typed Godot scalar property setter received an incompatible value.");
        }
        return;
      }
    }
    if (property_fast.property->native_variant_setter != nullptr &&
        value->IsObject() &&
        is_v8_native_variant_wrapper(value.As<v8::Object>())) {
      ValidatedV8TypedReceiver validated_receiver;
      if (!decode_v8_typed_object_receiver_after_callback_validation(
              property_fast.arena, receiver, validated_receiver)) {
        throw_invalid_v8_typed_receiver(
            isolate, receiver, "native Variant property set");
        return;
      }
      if (validated_receiver.registry == nullptr ||
          property_fast.class_id != validated_receiver.class_id) {
        throw_typed_error(
            isolate,
            "JSB_METHOD_NOT_BOUND",
            "Typed Godot direct native Variant property data is stale.");
        return;
      }
      JsBradgeNativeVariantRecord *record =
          require_trusted_v8_native_variant_callback(
          isolate,
          validated_receiver.registry,
          value.As<v8::Object>(),
          V8_NATIVE_VARIANT_ANY_TYPE);
      if (record == nullptr) return;
      if (!property_fast.property->native_variant_setter(
              validated_receiver.engine_object_ptr,
              record->value)) {
        throw_typed_error(
            isolate,
            "JSB_TYPE_MISMATCH",
            "Typed Godot native Variant property setter rejected the value.");
        return;
      }
      validated_receiver.registry->note_generated_property_dispatch();
      return;
    }
  }
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "property set");
    return;
  }
  V8DirectPropertyDispatchSnapshot dispatch_snapshot;
  if (!snapshot_v8_direct_property_dispatch(
          isolate,
          info.Data(),
          V8CallbackSlotRole::PROPERTY_NATIVE_SETTER,
          dispatch_snapshot)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property data is missing.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (dispatch_snapshot.property_count == 1) {
    const V8DirectTypedPropertyData &property_data =
        dispatch_snapshot.properties[0];
    JsBradgeTypedScalarValue scalar_value;
    const V8TypedScalarConversionResult scalar_conversion =
        v8_value_to_typed_scalar(
            isolate,
            context,
            value,
            property_data.scalar_kind,
            scalar_value);
    if (scalar_conversion == V8TypedScalarConversionResult::SUCCESS &&
        property_data.scalar_setter != nullptr) {
      ValidatedV8TypedReceiver validated_receiver;
      if (!decode_v8_typed_object_receiver(receiver_token, validated_receiver)) {
        throw_invalid_v8_typed_receiver(isolate, receiver, "scalar property set");
        return;
      }
      if (dispatch_snapshot.class_id != validated_receiver.class_id) {
        throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct scalar property data is stale.");
        return;
      }
      JsBradgeValidatedObjectCall validated;
      validated.registry = validated_receiver.registry;
      validated.receiver = make_validated_v8_object(validated_receiver);
      JsBradgeTypedCallResult scalar_result;
      if (direct_v8_typed_property_set_to_native(
              validated_receiver,
              validated,
              property_data,
              &scalar_value,
              nullptr,
              nullptr,
              0,
              scalar_result)) {
        return;
      }
      const String code = JsBradgeTypedHandleStore::error_message(
          scalar_result.error);
      throw_typed_error(
          isolate,
          code,
          scalar_result.message.is_empty() ? code : scalar_result.message);
      return;
    }
    if (scalar_conversion == V8TypedScalarConversionResult::TYPE_MISMATCH) {
      if (!isolate->HasPendingException()) {
        throw_typed_error(
            isolate,
            "JSB_TYPE_MISMATCH",
            "Typed Godot scalar property setter received an incompatible value.");
      }
      return;
    }
    const JsBradgeTypedFlatValueKind flat_value_kind =
        property_data.flat_value_kind;
    const JsBradgeTypedFlatPropertySetter flat_setter =
        property_data.flat_setter;
    if (flat_value_kind != JsBradgeTypedFlatValueKind::NONE &&
        flat_setter != nullptr) {
      JsBradgeTypedFlatValue flat_value;
      const V8TypedFlatConversionResult flat_conversion =
          v8_value_to_typed_flat_value(
              isolate, context, value, flat_value_kind, flat_value);
      if (flat_conversion == V8TypedFlatConversionResult::SUCCESS) {
        if (!snapshot_v8_direct_property_dispatch(
                isolate,
                info.Data(),
                V8CallbackSlotRole::PROPERTY_NATIVE_SETTER,
                dispatch_snapshot) ||
            dispatch_snapshot.property_count != 1) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct flat property data became stale during conversion.");
          return;
        }
        const V8DirectTypedPropertyData &current_property_data =
            dispatch_snapshot.properties[0];
        if (current_property_data.flat_value_kind != flat_value_kind ||
            current_property_data.flat_setter != flat_setter) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct flat property metadata changed during conversion.");
          return;
        }
        ValidatedV8TypedReceiver validated_receiver;
        if (!decode_v8_typed_object_receiver(receiver_token, validated_receiver)) {
          throw_invalid_v8_typed_receiver(isolate, receiver, "flat property set");
          return;
        }
        if (dispatch_snapshot.class_id != validated_receiver.class_id) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct flat property data is stale.");
          return;
        }
        JsBradgeValidatedObjectCall validated;
        validated.registry = validated_receiver.registry;
        validated.receiver = make_validated_v8_object(validated_receiver);
        JsBradgeTypedCallResult flat_result;
        if (direct_v8_typed_property_set_to_native(
                validated_receiver,
                validated,
                current_property_data,
                nullptr,
                &flat_value,
                nullptr,
                0,
                flat_result)) {
          return;
        }
        const String code = JsBradgeTypedHandleStore::error_message(
            flat_result.error);
        throw_typed_error(
            isolate,
            code,
            flat_result.message.is_empty() ? code : flat_result.message);
        return;
      }
      if (flat_conversion == V8TypedFlatConversionResult::TYPE_MISMATCH) {
        if (!isolate->HasPendingException()) {
          throw_typed_error(
              isolate,
              "JSB_TYPE_MISMATCH",
              "Typed Godot flat property setter received an incompatible value.");
        }
        return;
      }
    }
  }
  if (value->IsObject() &&
      is_v8_native_variant_wrapper(value.As<v8::Object>())) {
    bool has_native_variant_setter = false;
    for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
      has_native_variant_setter = has_native_variant_setter ||
          dispatch_snapshot.properties[index].native_variant_setter != nullptr;
    }
    if (has_native_variant_setter) {
      JsBradgeNativeVariantRecord *record = require_v8_native_variant(
          isolate,
          registry,
          value.As<v8::Object>(),
          V8_NATIVE_VARIANT_ANY_TYPE);
      if (record == nullptr) return;
      ValidatedV8TypedReceiver validated_receiver;
      if (!decode_v8_typed_object_receiver(
              receiver_token, validated_receiver)) {
        throw_invalid_v8_typed_receiver(
            isolate, receiver, "native Variant property set");
        return;
      }
      if (dispatch_snapshot.class_id != validated_receiver.class_id) {
        throw_typed_error(
            isolate,
            "JSB_METHOD_NOT_BOUND",
            "Typed Godot direct native Variant property data is stale.");
        return;
      }
      for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
        const V8DirectTypedPropertyData &property_data =
            dispatch_snapshot.properties[index];
        if (property_data.native_variant_setter != nullptr &&
            property_data.native_variant_setter(
                validated_receiver.engine_object_ptr,
                record->value)) {
          registry->note_generated_property_dispatch();
          return;
        }
      }
      throw_typed_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Typed Godot native Variant property setter rejected the value.");
      return;
    }
  }
  JsBradgePackedArrayKind expected_kind = JsBradgePackedArrayKind::NONE;
  bool found_property_kind = false;
  for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
    const JsBradgePackedArrayKind candidate =
        dispatch_snapshot.properties[index].packed_array_kind;
    if (!found_property_kind) {
      expected_kind = candidate;
      found_property_kind = true;
    } else if (candidate != expected_kind) {
      expected_kind = JsBradgePackedArrayKind::INVALID;
      break;
    }
  }
  V8TypedCallArgumentSnapshot argument_snapshot;
  if (!snapshot_v8_typed_property_argument(
          isolate,
          context,
          registry,
          value,
          expected_kind,
          argument_snapshot)) return;
  if (argument_snapshot.conversion_may_have_reentered) {
    if (!snapshot_v8_direct_property_dispatch(
            isolate,
            info.Data(),
            V8CallbackSlotRole::PROPERTY_NATIVE_SETTER,
            dispatch_snapshot)) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property data became stale during conversion.");
      return;
    }
  }
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          &argument_snapshot,
          1,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }
  if (dispatch_snapshot.class_id != validated_receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property data is stale.");
    return;
  }
  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
    if (direct_v8_typed_property_set_to_native(
        validated_receiver,
        validated,
        dispatch_snapshot.properties[index],
        nullptr,
        nullptr,
        typed_args.data(),
        typed_args.size(),
        last_result)) {
      return;
    }
    if (last_result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        last_result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_get_function(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    V8CallbackSlotRole expected_role) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  if (args.Length() != 0) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot property getter method requires no arguments.");
    return;
  }
  V8DirectPropertyFastSnapshot property_fast;
  if (snapshot_trusted_v8_direct_property(
          isolate,
          args.Data(),
          expected_role,
          false,
          property_fast)) {
    ValidatedV8TypedReceiver validated_receiver;
    if (!decode_v8_typed_object_receiver_after_callback_validation(
            property_fast.arena, receiver, validated_receiver)) {
      throw_invalid_v8_typed_receiver(isolate, receiver, "direct property get");
      return;
    }
    if (validated_receiver.registry == nullptr ||
        property_fast.class_id != validated_receiver.class_id) {
      throw_typed_error(
          isolate,
          "JSB_METHOD_NOT_BOUND",
          "Typed Godot direct property data is stale.");
      return;
    }
    if (property_fast.property->scalar_kind !=
            JsBradgeTypedScalarKind::NONE &&
        property_fast.property->scalar_getter != nullptr) {
      JsBradgeTypedScalarValue scalar_value;
      if (!property_fast.property->scalar_getter(
              validated_receiver.engine_object_ptr,
              scalar_value)) {
        throw_typed_error(
            isolate,
            "JSB_TYPE_MISMATCH",
            "Typed Godot direct scalar property getter rejected the receiver.");
        return;
      }
      validated_receiver.registry->note_generated_property_dispatch();
      args.GetReturnValue().Set(typed_scalar_to_v8_value(
          isolate, property_fast.property->scalar_kind, scalar_value));
      return;
    }
    if (property_fast.property->native_variant_getter == nullptr) {
      throw_typed_error(
          isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property getter is missing.");
      return;
    }
    Variant native_value;
    if (!property_fast.property->native_variant_getter(
            validated_receiver.engine_object_ptr,
            native_value)) {
      throw_typed_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Typed Godot direct native Variant property getter rejected the receiver.");
      return;
    }
    validated_receiver.registry->note_generated_property_dispatch();
    args.GetReturnValue().Set(make_v8_native_variant_value(
        isolate, context, validated_receiver.registry, native_value));
    return;
  }
  V8DirectPropertyDispatchSnapshot dispatch_snapshot;
  if (!snapshot_v8_direct_property_dispatch(
          isolate,
          args.Data(),
          expected_role,
          dispatch_snapshot)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property method data is missing.");
    return;
  }
  ValidatedV8TypedReceiver validated_receiver;
  if (!decode_v8_typed_object_receiver(isolate, receiver, validated_receiver)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "property get");
    return;
  }
  if (validated_receiver.registry == nullptr ||
      dispatch_snapshot.class_id != validated_receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property method data is missing.");
    return;
  }
  JsBradgeValidatedObjectCall validated;
  validated.registry = validated_receiver.registry;
  validated.receiver = make_validated_v8_object(validated_receiver);
  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
    const V8DirectTypedPropertyData &property_data =
        dispatch_snapshot.properties[index];
    if (direct_v8_typed_property_get_to_native(
            isolate,
            context,
            validated_receiver,
            validated,
            property_data,
            args.GetReturnValue(),
            last_result)) {
      return;
    }
    if (last_result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        last_result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_get_accessor(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8_direct_typed_property_get_function(
      args,
      V8CallbackSlotRole::PROPERTY_NATIVE_GETTER);
}

void v8_direct_typed_property_get_method(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8_direct_typed_property_get_function(
      args,
      V8CallbackSlotRole::PROPERTY_GETTER_ALIAS);
}

void v8_direct_typed_property_set_function(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    V8CallbackSlotRole expected_role) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Object> receiver = args.This();
  if (args.Length() != 1) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot property setter method requires one argument.");
    return;
  }
  V8DirectPropertyFastSnapshot property_fast;
  if (snapshot_trusted_v8_direct_property(
          isolate,
          args.Data(),
          expected_role,
          true,
          property_fast)) {
    if (property_fast.property->scalar_kind !=
            JsBradgeTypedScalarKind::NONE &&
        property_fast.property->scalar_setter != nullptr) {
      v8::Local<v8::Context> context = isolate->GetCurrentContext();
      JsBradgeTypedScalarValue scalar_value;
      const V8TypedScalarConversionResult scalar_conversion =
          v8_value_to_typed_scalar(
              isolate,
              context,
              args[0],
              property_fast.property->scalar_kind,
              scalar_value);
      if (scalar_conversion == V8TypedScalarConversionResult::SUCCESS) {
        ValidatedV8TypedReceiver validated_receiver;
        if (!decode_v8_typed_object_receiver_after_callback_validation(
                property_fast.arena, receiver, validated_receiver)) {
          throw_invalid_v8_typed_receiver(isolate, receiver, "scalar property set");
          return;
        }
        if (validated_receiver.registry == nullptr ||
            property_fast.class_id != validated_receiver.class_id) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct scalar property data is stale.");
          return;
        }
        if (!property_fast.property->scalar_setter(
                validated_receiver.engine_object_ptr,
                scalar_value)) {
          throw_typed_error(
              isolate,
              "JSB_TYPE_MISMATCH",
              "Typed Godot direct scalar property setter rejected the value.");
          return;
        }
        validated_receiver.registry->note_generated_property_dispatch();
        args.GetReturnValue().Set(v8::Undefined(isolate));
        return;
      }
      if (scalar_conversion == V8TypedScalarConversionResult::TYPE_MISMATCH) {
        if (!isolate->HasPendingException()) {
          throw_typed_error(
              isolate,
              "JSB_TYPE_MISMATCH",
              "Typed Godot scalar property setter received an incompatible value.");
        }
        return;
      }
    }
    if (property_fast.property->native_variant_setter != nullptr &&
        args[0]->IsObject() &&
        is_v8_native_variant_wrapper(args[0].As<v8::Object>())) {
      ValidatedV8TypedReceiver validated_receiver;
      if (!decode_v8_typed_object_receiver_after_callback_validation(
              property_fast.arena, receiver, validated_receiver)) {
        throw_invalid_v8_typed_receiver(
            isolate, receiver, "native Variant property set");
        return;
      }
      if (validated_receiver.registry == nullptr ||
          property_fast.class_id != validated_receiver.class_id) {
        throw_typed_error(
            isolate,
            "JSB_METHOD_NOT_BOUND",
            "Typed Godot direct native Variant property data is stale.");
        return;
      }
      JsBradgeNativeVariantRecord *record =
          require_trusted_v8_native_variant_callback(
          isolate,
          validated_receiver.registry,
          args[0].As<v8::Object>(),
          V8_NATIVE_VARIANT_ANY_TYPE);
      if (record == nullptr) return;
      if (!property_fast.property->native_variant_setter(
              validated_receiver.engine_object_ptr,
              record->value)) {
        throw_typed_error(
            isolate,
            "JSB_TYPE_MISMATCH",
            "Typed Godot native Variant property setter rejected the value.");
        return;
      }
      validated_receiver.registry->note_generated_property_dispatch();
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return;
    }
  }
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "property set");
    return;
  }
  V8DirectPropertyDispatchSnapshot dispatch_snapshot;
  if (!snapshot_v8_direct_property_dispatch(
          isolate, args.Data(), expected_role, dispatch_snapshot)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property method data is missing.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  if (dispatch_snapshot.property_count == 1) {
    const V8DirectTypedPropertyData &property_data =
        dispatch_snapshot.properties[0];
    JsBradgeTypedScalarValue scalar_value;
    const V8TypedScalarConversionResult scalar_conversion =
        v8_value_to_typed_scalar(
            isolate,
            context,
            args[0],
            property_data.scalar_kind,
            scalar_value);
    if (scalar_conversion == V8TypedScalarConversionResult::SUCCESS &&
        property_data.scalar_setter != nullptr) {
      ValidatedV8TypedReceiver validated_receiver;
      if (!decode_v8_typed_object_receiver(receiver_token, validated_receiver)) {
        throw_invalid_v8_typed_receiver(isolate, receiver, "scalar property set");
        return;
      }
      if (dispatch_snapshot.class_id != validated_receiver.class_id) {
        throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct scalar property method data is stale.");
        return;
      }
      JsBradgeValidatedObjectCall validated;
      validated.registry = validated_receiver.registry;
      validated.receiver = make_validated_v8_object(validated_receiver);
      JsBradgeTypedCallResult scalar_result;
      if (direct_v8_typed_property_set_to_native(
              validated_receiver,
              validated,
              property_data,
              &scalar_value,
              nullptr,
              nullptr,
              0,
              scalar_result)) {
        args.GetReturnValue().Set(v8::Undefined(isolate));
        return;
      }
      const String code = JsBradgeTypedHandleStore::error_message(
          scalar_result.error);
      throw_typed_error(
          isolate,
          code,
          scalar_result.message.is_empty() ? code : scalar_result.message);
      return;
    }
    if (scalar_conversion == V8TypedScalarConversionResult::TYPE_MISMATCH) {
      if (!isolate->HasPendingException()) {
        throw_typed_error(
            isolate,
            "JSB_TYPE_MISMATCH",
            "Typed Godot scalar property setter method received an incompatible value.");
      }
      return;
    }
    const JsBradgeTypedFlatValueKind flat_value_kind =
        property_data.flat_value_kind;
    const JsBradgeTypedFlatPropertySetter flat_setter =
        property_data.flat_setter;
    if (flat_value_kind != JsBradgeTypedFlatValueKind::NONE &&
        flat_setter != nullptr) {
      JsBradgeTypedFlatValue flat_value;
      const V8TypedFlatConversionResult flat_conversion =
          v8_value_to_typed_flat_value(
              isolate, context, args[0], flat_value_kind, flat_value);
      if (flat_conversion == V8TypedFlatConversionResult::SUCCESS) {
        if (!snapshot_v8_direct_property_dispatch(
                isolate, args.Data(), expected_role, dispatch_snapshot) ||
            dispatch_snapshot.property_count != 1) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct flat property method data became stale during conversion.");
          return;
        }
        const V8DirectTypedPropertyData &current_property_data =
            dispatch_snapshot.properties[0];
        if (current_property_data.flat_value_kind != flat_value_kind ||
            current_property_data.flat_setter != flat_setter) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct flat property method metadata changed during conversion.");
          return;
        }
        ValidatedV8TypedReceiver validated_receiver;
        if (!decode_v8_typed_object_receiver(receiver_token, validated_receiver)) {
          throw_invalid_v8_typed_receiver(isolate, receiver, "flat property set");
          return;
        }
        if (dispatch_snapshot.class_id != validated_receiver.class_id) {
          throw_typed_error(
              isolate,
              "JSB_METHOD_NOT_BOUND",
              "Typed Godot direct flat property method data is stale.");
          return;
        }
        JsBradgeValidatedObjectCall validated;
        validated.registry = validated_receiver.registry;
        validated.receiver = make_validated_v8_object(validated_receiver);
        JsBradgeTypedCallResult flat_result;
        if (direct_v8_typed_property_set_to_native(
                validated_receiver,
                validated,
                current_property_data,
                nullptr,
                &flat_value,
                nullptr,
                0,
                flat_result)) {
          args.GetReturnValue().Set(v8::Undefined(isolate));
          return;
        }
        const String code = JsBradgeTypedHandleStore::error_message(
            flat_result.error);
        throw_typed_error(
            isolate,
            code,
            flat_result.message.is_empty() ? code : flat_result.message);
        return;
      }
      if (flat_conversion == V8TypedFlatConversionResult::TYPE_MISMATCH) {
        if (!isolate->HasPendingException()) {
          throw_typed_error(
              isolate,
              "JSB_TYPE_MISMATCH",
              "Typed Godot flat property setter method received an incompatible value.");
        }
        return;
      }
    }
  }
  if (args[0]->IsObject() &&
      is_v8_native_variant_wrapper(args[0].As<v8::Object>())) {
    bool has_native_variant_setter = false;
    for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
      has_native_variant_setter = has_native_variant_setter ||
          dispatch_snapshot.properties[index].native_variant_setter != nullptr;
    }
    if (has_native_variant_setter) {
      JsBradgeNativeVariantRecord *record = require_v8_native_variant(
          isolate,
          registry,
          args[0].As<v8::Object>(),
          V8_NATIVE_VARIANT_ANY_TYPE);
      if (record == nullptr) return;
      ValidatedV8TypedReceiver validated_receiver;
      if (!decode_v8_typed_object_receiver(
              receiver_token, validated_receiver)) {
        throw_invalid_v8_typed_receiver(
            isolate, receiver, "native Variant property set");
        return;
      }
      if (dispatch_snapshot.class_id != validated_receiver.class_id) {
        throw_typed_error(
            isolate,
            "JSB_METHOD_NOT_BOUND",
            "Typed Godot direct native Variant property data is stale.");
        return;
      }
      for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
        const V8DirectTypedPropertyData &property_data =
            dispatch_snapshot.properties[index];
        if (property_data.native_variant_setter != nullptr &&
            property_data.native_variant_setter(
                validated_receiver.engine_object_ptr,
                record->value)) {
          registry->note_generated_property_dispatch();
          args.GetReturnValue().Set(v8::Undefined(isolate));
          return;
        }
      }
      throw_typed_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Typed Godot native Variant property setter rejected the value.");
      return;
    }
  }
  JsBradgePackedArrayKind expected_kind = JsBradgePackedArrayKind::NONE;
  bool found_property_kind = false;
  for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
    const JsBradgePackedArrayKind candidate =
        dispatch_snapshot.properties[index].packed_array_kind;
    if (!found_property_kind) {
      expected_kind = candidate;
      found_property_kind = true;
    } else if (candidate != expected_kind) {
      expected_kind = JsBradgePackedArrayKind::INVALID;
      break;
    }
  }
  V8TypedCallArgumentSnapshot argument_snapshot;
  if (!snapshot_v8_typed_property_argument(
          isolate,
          context,
          registry,
          args[0],
          expected_kind,
          argument_snapshot)) return;
  if (argument_snapshot.conversion_may_have_reentered) {
    if (!snapshot_v8_direct_property_dispatch(
            isolate,
            args.Data(),
            expected_role,
            dispatch_snapshot)) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property method data became stale during conversion.");
      return;
    }
  }
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          &argument_snapshot,
          1,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }
  if (dispatch_snapshot.class_id != validated_receiver.class_id) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct property method data is stale.");
    return;
  }
  JsBradgeTypedCallResult last_result;
  last_result.error = JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND;
  for (int index = 0; index < dispatch_snapshot.property_count; index += 1) {
    if (direct_v8_typed_property_set_to_native(
        validated_receiver,
        validated,
        dispatch_snapshot.properties[index],
        nullptr,
        nullptr,
        typed_args.data(),
        typed_args.size(),
        last_result)) {
      args.GetReturnValue().Set(v8::Undefined(isolate));
      return;
    }
    if (last_result.error != JsBradgeTypedError::JSB_PROPERTY_NOT_BOUND &&
        last_result.error != JsBradgeTypedError::JSB_METHOD_NOT_BOUND) {
      break;
    }
  }
  const String code = JsBradgeTypedHandleStore::error_message(last_result.error);
  throw_typed_error(isolate, code, last_result.message.is_empty() ? code : last_result.message);
}

void v8_direct_typed_property_set_accessor(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8_direct_typed_property_set_function(
      args,
      V8CallbackSlotRole::PROPERTY_NATIVE_SETTER);
}

void v8_direct_typed_property_set_method(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8_direct_typed_property_set_function(
      args,
      V8CallbackSlotRole::PROPERTY_SETTER_ALIAS);
}

void v8_direct_typed_signal_connect(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "signal connect");
    return;
  }
  uint32_t signal_id = 0;
  if (!snapshot_v8_direct_signal_data(isolate, args.Data(), signal_id)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct signal data is missing.");
    return;
  }
  if (args.Length() != 1) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot signal connector requires one callback id.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  const uint32_t callback_identity_id =
      generated_godot_typed_signal_callback_identity(signal_id);
  Callable native_callable;
  uint64_t identity_token = 0;
  std::shared_ptr<V8DirectSignalCallableOwner> signal_callable_owner;
  V8TypedCallArgumentSnapshot argument_snapshot;
  const bool callback_is_function = args[0]->IsFunction();
  bool cached_identity = false;
  if (callback_is_function) {
    if (!get_or_assign_v8_function_callable_identity(
            isolate,
            registry,
            args[0].As<v8::Function>(),
            identity_token)) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal callback identity is exhausted.");
      return;
    }
    cached_identity = find_v8_direct_signal_connection_identity(
        isolate,
        receiver_token,
        callback_identity_id,
        args[0],
        identity_token,
        signal_callable_owner);
    if (signal_callable_owner == nullptr) {
      signal_callable_owner = receiver_token.arena->create_signal_callable_owner(
          receiver_token,
          callback_identity_id,
          identity_token);
    }
    if (signal_callable_owner == nullptr) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal callback owner did not materialize.");
      return;
    }
    native_callable = make_v8_function_callable(
        isolate,
        context,
        registry,
        args[0].As<v8::Function>(),
        identity_token,
        signal_callable_owner);
    if (!native_callable.is_valid()) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal callback did not materialize as a Callable.");
      return;
    }
    argument_snapshot.descriptor.value =
        JsBradgeTypedValueCodec::encode_variant(Variant(native_callable));
    argument_snapshot.descriptor.flags =
        JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
  } else {
    if (!snapshot_v8_typed_call_argument(
            isolate,
            context,
            registry,
            args[0],
            JsBradgePackedArrayKind::NONE,
            argument_snapshot)) return;
  }
  if (!snapshot_v8_direct_signal_data(
          isolate, args.Data(), signal_id)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct signal data became stale during conversion.");
    return;
  }
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          &argument_snapshot,
          1,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }
  V8TypedGodotObjectOpaque *opaque = &validated_receiver.record->opaque;
  JsBradgeTypedCallResult result;
  if (!direct_v8_typed_signal_to_native(
      validated_receiver,
      validated,
      signal_id,
      typed_args.data(),
      typed_args.size(),
      result)) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  remember_v8_direct_signal_connection(
      isolate,
      opaque,
      callback_identity_id,
      args[0],
      identity_token,
      signal_callable_owner,
      signal_id);
  args.GetReturnValue().Set(typed_return_to_v8_value(
      isolate, context, validated_receiver.registry, result.value));
}

void v8_direct_typed_signal_is_connected(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "signal connected query");
    return;
  }
  uint32_t signal_id = 0;
  if (!snapshot_v8_direct_signal_query_data(isolate, args.Data(), signal_id)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct signal query data is missing.");
    return;
  }
  if (args.Length() != 1) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot signal connected query requires one callback id.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot registry is missing.");
    return;
  }
  const uint32_t callback_identity_id =
      generated_godot_typed_signal_callback_identity(signal_id);
  Callable native_callable;
  uint64_t identity_token = 0;
  std::shared_ptr<V8DirectSignalCallableOwner> signal_callable_owner;
  V8TypedCallArgumentSnapshot argument_snapshot;
  const bool callback_is_function = args[0]->IsFunction();
  bool cached_identity = false;
  if (callback_is_function) {
    if (!get_or_assign_v8_function_callable_identity(
            isolate,
            registry,
            args[0].As<v8::Function>(),
            identity_token)) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal callback identity is exhausted.");
      return;
    }
    cached_identity = find_v8_direct_signal_connection_identity(
        isolate,
        receiver_token,
        callback_identity_id,
        args[0],
        identity_token,
        signal_callable_owner);
    if (signal_callable_owner == nullptr) {
      signal_callable_owner = receiver_token.arena->create_signal_callable_owner(
          receiver_token,
          callback_identity_id,
          identity_token);
    }
    if (signal_callable_owner == nullptr) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal callback owner did not materialize.");
      return;
    }
    native_callable = make_v8_function_callable(
        isolate,
        context,
        registry,
        args[0].As<v8::Function>(),
        identity_token,
        signal_callable_owner);
    if (!native_callable.is_valid()) {
      throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot signal callback did not materialize as a Callable.");
      return;
    }
    argument_snapshot.descriptor.value =
        JsBradgeTypedValueCodec::encode_variant(Variant(native_callable));
    argument_snapshot.descriptor.flags =
        JSBRADGE_TYPED_ARG_INPUT | JSBRADGE_TYPED_ARG_SNAPSHOT;
  } else if (!snapshot_v8_typed_call_argument(
                 isolate,
                 context,
                 registry,
                 args[0],
                 JsBradgePackedArrayKind::NONE,
                 argument_snapshot)) {
    return;
  }
  if (!snapshot_v8_direct_signal_query_data(isolate, args.Data(), signal_id)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot direct signal query data became stale during conversion.");
    return;
  }
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          &argument_snapshot,
          1,
          validated_receiver,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot receiver or Object argument was disposed during conversion.");
    return;
  }

  V8TypedGodotObjectOpaque *opaque = &validated_receiver.record->opaque;
  const bool cache_hit = cached_identity ||
      v8_direct_signal_connection_cache_hit(
          isolate,
          opaque,
          callback_identity_id,
          args[0],
          identity_token);
  JsBradgeTypedCallResult result;
  if (!direct_v8_typed_signal_query_to_native(
          validated_receiver,
          validated,
          signal_id,
          typed_args.data(),
          typed_args.size(),
          result)) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  if (result.value.kind != JsBradgeTypedReturnKind::BOOL ||
      result.value.typed.kind != JsBradgeTypedValueKind::BOOL) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot signal connected query returned a non-boolean value.");
    return;
  }
  const bool connected = result.value.typed.bool_value;
  if (connected && !cache_hit) {
    remember_v8_direct_signal_connection(
        isolate,
        opaque,
        callback_identity_id,
        args[0],
        identity_token,
        signal_callable_owner,
        signal_id);
  } else if (!connected && cache_hit) {
    forget_v8_direct_signal_connection(
        isolate,
        opaque,
        callback_identity_id,
        args[0],
        identity_token);
  }
  args.GetReturnValue().Set(v8::Boolean::New(isolate, connected));
}

bool v8_array_to_typed_call_frame(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    JsBradgeTypedCallFrame &out_frame,
    uint64_t packed_array_signature = 0) {
  if (value->IsUndefined() || value->IsNull()) {
    return true;
  }
  if (!value->IsArray()) {
    return false;
  }

  v8::Local<v8::Array> array = value.As<v8::Array>();
  const uint32_t length = array->Length();
  for (uint32_t index = 0; index < length; index += 1) {
    v8::Local<v8::Value> item;
    if (!array->Get(context, index).ToLocal(&item) ||
        [&]() {
          JsBradgeTypedArgDescriptorV2 descriptor;
          return v8_value_to_typed_descriptor(
                     isolate,
                     context,
                     registry,
                     item,
                     descriptor,
                     jsbradge_packed_array_kind_at(packed_array_signature, int(index))) &&
              out_frame.push_v2(descriptor);
        }() == false) {
      return false;
    }
  }
  return true;
}

bool snapshot_v8_typed_call_array(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    uint64_t packed_array_signature,
    V8TypedCallArgumentSnapshotBuffer &out_snapshots,
    int &out_count,
    v8::Local<v8::Array> &out_original_args) {
  out_count = 0;
  out_original_args = v8::Array::New(isolate, 0);
  if (value->IsUndefined() || value->IsNull()) return true;
  if (registry == nullptr || !value->IsArray()) {
    return false;
  }
  v8::Local<v8::Array> array = value.As<v8::Array>();
  const uint32_t length = array->Length();
  if (length > uint32_t(JSBRADGE_TYPED_MAX_ARGS)) return false;
  out_original_args = v8::Array::New(isolate, int(length));
  for (uint32_t index = 0; index < length; index += 1) {
    v8::Local<v8::Value> item;
    V8TypedCallArgumentSnapshot *snapshot = out_snapshots.emplace_back();
    if (!array->Get(context, index).ToLocal(&item) ||
        snapshot == nullptr ||
        !snapshot_v8_typed_call_argument(
            isolate,
            context,
            registry,
            item,
            jsbradge_packed_array_kind_at(
                packed_array_signature,
                int(index)),
            *snapshot)) {
      return false;
    }
    out_original_args->Set(context, index, item).Check();
  }
  out_count = out_snapshots.size();
  return true;
}

bool bind_v8_typed_object_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Object> receiver,
    V8TypedObjectRecord *record) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  const auto release_record = [&]() {
    if (arena != nullptr && record != nullptr && arena->owns_record(record)) {
      (void)arena->dispose(record);
    }
  };
  if (record == nullptr || receiver.IsEmpty() ||
      receiver->InternalFieldCount() < JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
    release_record();
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor receiver is unavailable.");
    return false;
  }

  if (arena == nullptr || !arena->owns_record(record) ||
      record->opaque.arena != arena ||
      record->opaque.registry != arena->binding_registry() ||
      record->opaque.class_id == 0 ||
      record->opaque.engine_object_ptr == nullptr || !record->active) {
    release_record();
    throw_typed_error(isolate, "JSB_RUNTIME_MISMATCH", "Typed Godot object arena is unavailable.");
    return false;
  }

  V8TypedGodotObjectOpaque *opaque = &record->opaque;
  const bool token_written = write_v8_typed_object_token(isolate, receiver, record);
  const bool wrapper_watched = token_written &&
      watch_v8_typed_object(isolate, opaque, receiver);
  if (!token_written || !wrapper_watched || record->js_object.IsEmpty()) {
    clear_v8_typed_object_token(isolate, receiver);
    release_record();
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot constructor could not watch its receiver.");
    return false;
  }
  return true;
}

bool v8_construct_typed_godot_object_for_class(
    v8::Isolate *isolate,
    V8TypedConstructorData *constructor_data,
    v8::Local<v8::Object> receiver) {
  if (constructor_data == nullptr || constructor_data->registry == nullptr ||
      constructor_data->class_id == 0 || constructor_data->arena == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Engine Object Host constructor is missing.");
    return false;
  }
  if (constructor_data->engine_class == nullptr) {
    throw_typed_error(
        isolate,
        "JSB_CLASS_NOT_CONSTRUCTIBLE",
        "Typed Godot class is not constructible in the current host.");
    return false;
  }

  V8TypedObjectRecord *record = constructor_data->arena->construct_typed_object(
      constructor_data);
  if (record == nullptr) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Engine Object Host constructor returned null.");
    return false;
  }
  return bind_v8_typed_object_receiver(
      isolate,
      receiver,
      record);
}

v8::Local<v8::Value> materialize_v8_constructed_godot_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    uint32_t class_id) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  V8TypedConstructorData *constructor_data = arena == nullptr
      ? nullptr
      : arena->find_constructor_data(class_id);
  if (registry == nullptr || class_id == 0 || constructor_data == nullptr ||
      constructor_data->registry != registry || constructor_data->arena != arena) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor registry is missing.");
    return v8::Undefined(isolate);
  }
  if (constructor_data->engine_class == nullptr) {
    throw_typed_error(
        isolate,
        "JSB_CLASS_NOT_CONSTRUCTIBLE",
        "Typed Godot class is not constructible in the current host.");
    return v8::Undefined(isolate);
  }

  V8TypedObjectRecord *record = arena->construct_typed_object(constructor_data);
  if (record == nullptr) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Engine Object Host constructor returned null.");
    return v8::Undefined(isolate);
  }
  v8::Local<v8::Value> materialized =
      materialize_v8_typed_record(isolate, context, record);
  if (materialized->IsNull() || record->js_object.IsEmpty()) {
    (void)arena->dispose(record);
    throw_typed_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Typed Godot constructor could not materialize its receiver.");
    return v8::Undefined(isolate);
  }
  return materialized;
}

void v8_construct_typed_godot_object(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8TypedConstructorData *data =
      static_cast<V8TypedConstructorData *>(decode_v8_callback_data(
          isolate,
          args.Data(),
           V8CallbackTokenKind::CONSTRUCTOR,
           V8CallbackSlotRole::CONSTRUCTOR));
  if (data == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor data is missing.");
    return;
  }
  if (!args.IsConstructCall()) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed Godot constructors require new.");
    return;
  }
  if (!ensure_v8_typed_constructor_prototype(isolate, context, data)) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor prototype could not be configured.");
    return;
  }
  v8_construct_typed_godot_object_for_class(isolate, data, args.This());
}

void v8_construct_typed_godot_object_from_namespace(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::NAMESPACE_CONSTRUCTOR,
          V8CallbackSlotRole::NAMESPACE_CONSTRUCTOR) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor namespace callback is stale.");
    return;
  }
  v8::Local<v8::Object> receiver = args.This();
  ValidatedV8TypedReceiver validated_namespace;
  if (!decode_v8_typed_object_receiver(
          isolate,
          receiver,
          validated_namespace)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "object construction");
    return;
  }
  if (args.Length() < 1 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor requires a class id.");
    return;
  }

  if (validated_namespace.registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot constructor namespace is missing.");
    return;
  }
  const uint32_t class_id = args[0]->Uint32Value(context).FromMaybe(0);
  args.GetReturnValue().Set(materialize_v8_constructed_godot_object(
      isolate, context, validated_namespace.registry, class_id));
}

void v8_call_singleton_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::SINGLETON_METHOD,
          V8CallbackSlotRole::SINGLETON_METHOD) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton callback is stale.");
    return;
  }
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(
          isolate,
          receiver,
          receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "singleton method call");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32() || !args[1]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton call requires class and method ids.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton namespace is missing.");
    return;
  }

  const uint32_t class_id = args[0]->Uint32Value(context).FromMaybe(0);
  const uint32_t method_id = args[1]->Uint32Value(context).FromMaybe(0);
  V8TypedCallArgumentSnapshotBuffer argument_snapshots;
  int argument_count = 0;
  v8::Local<v8::Array> original_args;
  const v8::Local<v8::Value> argument_array = args.Length() >= 3
      ? args[2]
      : v8::Undefined(isolate);
  if (!snapshot_v8_typed_call_array(
          isolate,
          context,
          registry,
          argument_array,
          registry->typed_method_packed_array_signature(class_id, method_id),
          argument_snapshots,
          argument_count,
          original_args)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed singleton arguments must be an array within JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::SINGLETON_METHOD,
          V8CallbackSlotRole::SINGLETON_METHOD) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot singleton callback became stale during conversion.");
    return;
  }
  ValidatedV8TypedReceiver validated_namespace;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          argument_snapshots.data(),
          argument_count,
          validated_namespace,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot singleton namespace or Object argument was disposed during conversion.");
    return;
  }
  validated.receiver = {nullptr, class_id, true};
  validated.method_call_kind = JsBradgeTypedMethodCallKind::SINGLETON;
  JsBradgeTypedCallResult result = registry->call_singleton_typed_method_v2_validated(
      class_id,
      method_id,
      validated,
      typed_args);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  args.GetReturnValue().Set(typed_args.has_output_descriptors()
      ? make_v8_call_outcome(isolate, context, registry, result, typed_args, original_args)
      : typed_return_to_v8_value_with_frame(
          isolate,
          context,
          registry,
          result.value,
          typed_args,
          original_args));
}

void v8_call_static_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::STATIC_METHOD,
          V8CallbackSlotRole::STATIC_METHOD) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot static callback is stale.");
    return;
  }
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "static method call");
    return;
  }
  if (args.Length() < 2 || !args[0]->IsUint32() || !args[1]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot static call requires class and method ids.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot static namespace is missing.");
    return;
  }

  const uint32_t class_id = args[0]->Uint32Value(context).FromMaybe(0);
  const uint32_t method_id = args[1]->Uint32Value(context).FromMaybe(0);
  V8TypedCallArgumentSnapshotBuffer argument_snapshots;
  int argument_count = 0;
  v8::Local<v8::Array> original_args;
  const v8::Local<v8::Value> argument_array = args.Length() >= 3
      ? args[2]
      : v8::Undefined(isolate);
  if (!snapshot_v8_typed_call_array(
          isolate,
          context,
          registry,
          argument_array,
          registry->typed_method_packed_array_signature(class_id, method_id),
          argument_snapshots,
          argument_count,
          original_args)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed static arguments must be an array within JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::STATIC_METHOD,
          V8CallbackSlotRole::STATIC_METHOD) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot static callback became stale during conversion.");
    return;
  }
  ValidatedV8TypedReceiver validated_namespace;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          argument_snapshots.data(),
          argument_count,
          validated_namespace,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot static namespace or Object argument was disposed during conversion.");
    return;
  }
  validated.receiver = {nullptr, class_id, true};
  validated.method_call_kind = JsBradgeTypedMethodCallKind::STATIC;
  JsBradgeTypedCallResult result = registry->call_static_typed_method_v2_validated(
      class_id,
      method_id,
      validated,
      typed_args);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  args.GetReturnValue().Set(typed_args.has_output_descriptors()
      ? make_v8_call_outcome(isolate, context, registry, result, typed_args, original_args)
      : typed_return_to_v8_value_with_frame(
          isolate,
          context,
          registry,
          result.value,
          typed_args,
          original_args));
}

void v8_call_utility_function(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::UTILITY_FUNCTION,
          V8CallbackSlotRole::UTILITY) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot utility callback is stale.");
    return;
  }
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(
          isolate,
          receiver,
          receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "utility function call");
    return;
  }
  if (args.Length() < 1 || !args[0]->IsUint32()) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot utility call requires a function id.");
    return;
  }
  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot utility namespace is missing.");
    return;
  }
  const uint32_t function_id = args[0]->Uint32Value(context).FromMaybe(0);
  V8TypedCallArgumentSnapshotBuffer argument_snapshots;
  int argument_count = 0;
  v8::Local<v8::Array> original_args;
  const v8::Local<v8::Value> argument_array = args.Length() >= 2
      ? args[1]
      : v8::Undefined(isolate);
  if (!snapshot_v8_typed_call_array(
          isolate,
          context,
          registry,
          argument_array,
          registry->utility_packed_array_signature(function_id),
          argument_snapshots,
          argument_count,
          original_args)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed utility arguments must be an array within JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          V8CallbackTokenKind::UTILITY_FUNCTION,
          V8CallbackSlotRole::UTILITY) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot utility callback became stale during conversion.");
    return;
  }
  ValidatedV8TypedReceiver validated_namespace;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          argument_snapshots.data(),
          argument_count,
          validated_namespace,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot utility namespace or Object argument was disposed during conversion.");
    return;
  }
  JsBradgeTypedCallResult result = registry->call_utility_function_v2_validated(
      function_id,
      validated,
      typed_args);
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  args.GetReturnValue().Set(typed_return_to_v8_value(
      isolate, context, registry, result.value));
}

void v8_call_builtin_typed_method_internal(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    bool static_call) {
  v8::Isolate *isolate = args.GetIsolate();
#if JSBRADGE_ENABLE_TEST_PROBES
  if (!static_call) {
    V8TypedObjectArena *probe_arena =
        isolate == nullptr ? nullptr : V8TypedObjectArena::from_isolate(isolate);
    if (probe_arena != nullptr) probe_arena->note_builtin_method_call();
  }
#endif
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  const V8CallbackTokenKind callback_kind = static_call
      ? V8CallbackTokenKind::STATIC_BUILTIN_METHOD
      : V8CallbackTokenKind::BUILTIN_METHOD;
  const V8CallbackSlotRole callback_role = static_call
      ? V8CallbackSlotRole::STATIC_BUILTIN_METHOD
      : V8CallbackSlotRole::BUILTIN_METHOD;
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          callback_kind,
          callback_role) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin callback is stale.");
    return;
  }
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(
          isolate,
          receiver,
          receiver_token)) {
    throw_invalid_v8_typed_receiver(isolate, receiver, "builtin method call");
    return;
  }
  const int minimum_callback_argument_count = static_call ? 2 : 3;
  if (args.Length() < minimum_callback_argument_count ||
      !args[0]->IsUint32() || !args[1]->IsUint32()) {
    throw_typed_error(
        isolate,
        "JSB_METHOD_NOT_BOUND",
        static_call
            ? "Typed Godot static builtin call requires builtin class id and method id."
            : "Typed Godot builtin call requires builtin class id, method id and base value.");
    return;
  }

  JsBradgeTypedBindingRegistry *registry = receiver_token.arena->binding_registry();
  if (registry == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin namespace is missing.");
    return;
  }

  const uint32_t builtin_class_id = args[0]->Uint32Value(context).FromMaybe(0);
  const uint32_t method_id = args[1]->Uint32Value(context).FromMaybe(0);
  const JsBradgeGeneratedBuiltinMethodBinding *binding = find_generated_godot_builtin_method_binding(
      builtin_class_id,
      method_id);
  if (binding == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Generated builtin method signature is missing.");
    return;
  }
  if (binding->is_static != static_call) {
    throw_typed_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        static_call
            ? "Typed builtin method requires an instance base value."
            : "Typed builtin method is static and must be called without a base value.");
    return;
  }

  JsBradgeTypedValue base;
  JsBradgeNativeVariantRecord *native_base_record = nullptr;
  const bool native_base_wrapper = !static_call &&
      args[2]->IsObject() &&
      is_v8_native_variant_wrapper(args[2].As<v8::Object>());
  if (!static_call) {
    if (native_base_wrapper) {
      native_base_record = require_v8_native_variant(
          isolate,
          registry,
          args[2].As<v8::Object>(),
          V8_NATIVE_VARIANT_ANY_TYPE);
      if (native_base_record == nullptr) return;
    } else {
      if (!v8_value_to_typed_value_checked(
              isolate,
              context,
              registry,
              args[2],
              base)) {
        return;
      }
      if (base.kind == JsBradgeTypedValueKind::OBJECT) {
        throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed builtin base value must be a non-Object builtin value.");
        return;
      }
    }
  }

  V8TypedCallArgumentSnapshotBuffer argument_snapshots;
  int argument_count = 0;
  v8::Local<v8::Array> original_args;
  const int argument_array_index = static_call ? 2 : 3;
  const v8::Local<v8::Value> argument_array = args.Length() > argument_array_index
      ? args[argument_array_index]
      : v8::Undefined(isolate);
  if (!snapshot_v8_typed_call_array(
          isolate,
          context,
          registry,
          argument_array,
          binding->packed_array_signature,
          argument_snapshots,
          argument_count,
          original_args)) {
    throw_typed_error(isolate, "JSB_TYPE_MISMATCH", "Typed builtin arguments must be an array within JSBRADGE_TYPED_MAX_ARGS.");
    return;
  }
  if (decode_v8_callback_data(
          isolate,
          args.Data(),
          callback_kind,
          callback_role) == nullptr) {
    throw_typed_error(isolate, "JSB_METHOD_NOT_BOUND", "Typed Godot builtin callback became stale during conversion.");
    return;
  }
  ValidatedV8TypedReceiver validated_namespace;
  JsBradgeValidatedObjectCall validated;
  JsBradgeTypedCallFrame typed_args;
  if (!resolve_v8_typed_call_objects(
          receiver_token,
          argument_snapshots.data(),
          argument_count,
          validated_namespace,
          validated,
          typed_args)) {
    throw_typed_error(isolate, "JSB_OBJECT_DISPOSED", "Typed Godot builtin namespace or Object argument was disposed during conversion.");
    return;
  }
  JsBradgeTypedCallResult result;
  if (native_base_wrapper) {
    native_base_record = require_v8_native_variant(
        isolate,
        registry,
        args[2].As<v8::Object>(),
        V8_NATIVE_VARIANT_ANY_TYPE);
    if (native_base_record == nullptr) return;
  }
  if (static_call) {
    result = registry->call_static_builtin_method_v2_validated(
        builtin_class_id,
        method_id,
        validated,
        typed_args);
  } else if (native_base_record != nullptr) {
    result = registry->call_builtin_method_v2_validated_native_base(
        builtin_class_id,
        method_id,
        native_base_record->value,
        validated,
        typed_args);
  } else {
    result = registry->call_builtin_method_v2_validated(
        builtin_class_id,
        method_id,
        base,
        validated,
        typed_args);
  }
  if (result.error != JsBradgeTypedError::OK) {
    const String code = JsBradgeTypedHandleStore::error_message(result.error);
    throw_typed_error(isolate, code, result.message.is_empty() ? code : result.message);
    return;
  }
  args.GetReturnValue().Set(typed_return_to_v8_value(
      isolate, context, registry, result.value));
}

void v8_call_builtin_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8_call_builtin_typed_method_internal(args, false);
}

void v8_call_static_builtin_typed_method(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8_call_builtin_typed_method_internal(args, true);
}

struct V8GeneratedClassRegistrationContext {
  v8::Isolate *isolate = nullptr;
  v8::Local<v8::Context> context;
  v8::Local<v8::Object> namespace_object;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  bool success = true;
};

void register_v8_generated_class_constructor(
    const JsBradgeGeneratedTypedClassInfo &info,
    void *user_data) {
  V8GeneratedClassRegistrationContext *context =
      static_cast<V8GeneratedClassRegistrationContext *>(user_data);
  if (context == nullptr) {
    return;
  }
  if (!context->success) return;
  if (context->isolate == nullptr || context->registry == nullptr) {
    context->success = false;
    return;
  }
  if (!info.constructible) return;
  if (info.name == nullptr || info.name[0] == '\0') {
    context->success = false;
    return;
  }

  V8TypedConstructorData *constructor_data = own_v8_constructor_data(
      context->registry, info.class_id, info.name);
  if (constructor_data == nullptr) {
    context->success = false;
    return;
  }
  v8::Local<v8::Value> constructor_token;
  if (!make_v8_callback_data(
           context->isolate,
           make_v8_callback_identity(
               V8CallbackTokenKind::CONSTRUCTOR,
               V8CallbackSlotRole::CONSTRUCTOR,
               info.class_id,
               info.class_id,
               info.name),
           constructor_data).ToLocal(&constructor_token)) {
    context->success = false;
    return;
  }
  v8::Local<v8::FunctionTemplate> tpl =
      v8::FunctionTemplate::New(
          context->isolate,
          v8_construct_typed_godot_object,
          constructor_token);
  tpl->InstanceTemplate()->SetInternalFieldCount(JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT);
  v8::Local<v8::Function> constructor;
  if (!tpl->GetFunction(context->context).ToLocal(&constructor)) {
    context->success = false;
    return;
  }
  v8::Local<v8::Value> prototype;
  if (!constructor
           ->Get(context->context, make_v8_ascii_string(context->isolate, "prototype"))
           .ToLocal(&prototype) ||
      !prototype->IsObject()) {
    context->success = false;
    return;
  }
  constructor_data->prototype.Reset(context->isolate, prototype.As<v8::Object>());
  if (!context->namespace_object
           ->Set(
               context->context,
               make_v8_string(context->isolate, info.name),
               constructor)
           .FromMaybe(false)) {
    context->success = false;
  }
}

#endif

} // namespace

#if defined(JSBRADGE_WITH_V8)
bool V8TypedObjectArena::set_refcounted_wrapper_external_reference_on_owner_thread(
    V8TypedObjectRecord *record,
    bool referenced) {
  if (!is_owner_thread() || record == nullptr || !owns_record(record) ||
      !record->active || record->finalization_complete ||
      record->ownership != V8TypedObjectOwnership::REF_COUNTED_OBJECT ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
  // A legal late Ref notice cannot resurrect a collected wrapper. The native
  // retain is released separately; a later materialization may cold-rebind it.
  if (record->js_object.IsEmpty()) return true;
  if (referenced) {
    if (record->js_object.IsWeak()) record->js_object.ClearWeak();
    record->awaiting_gc_release = false;
    return true;
  }
  if (!record->js_object.IsWeak()) {
    record->js_object.SetWeak(
        &record->opaque,
        v8_typed_object_weak_callback,
        v8::WeakCallbackType::kParameter);
  }
  return true;
}

bool V8TypedObjectArena::set_js_owned_node_attached_on_owner_thread(
    V8TypedObjectRecord *record,
    bool attached) {
#if !JSBRADGE_NATIVE_CALL_SPEED
  if (!is_owner_thread() || record == nullptr || !owns_record(record)) return false;
#endif
  // speed 的唯一生产调用点是已验证 token/cold query；现有 Host query 不重入 JS 或 owner 回收。
  // 原生失效仍可能由其他线程发布，以下存活与所有权判定不能合并掉。
  if (record == nullptr || !record->active || record->finalization_complete ||
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->node_compatible ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
  if (record->node_attached == attached) return true;
  record->node_attached = attached;
  if (attached) {
    record->engine_object_host_binding_flags |=
        JSBRADGE_OBJECT_BINDING_NODE_ATTACHED;
  } else {
    record->engine_object_host_binding_flags &=
        ~uint64_t(JSBRADGE_OBJECT_BINDING_NODE_ATTACHED);
  }
  node_state_transition_count += 1;
  if (record->js_object.IsEmpty()) {
    return !attached;
  }
  if (attached) {
    if (record->js_object.IsWeak()) record->js_object.ClearWeak();
    record->awaiting_gc_release = false;
    return true;
  }
  if (!record->js_object.IsWeak()) {
    record->js_object.SetWeak(
        &record->opaque,
        v8_typed_object_weak_callback,
        v8::WeakCallbackType::kParameter);
  }
  return true;
}

#if JSBRADGE_NATIVE_CALL_SPEED
bool V8TypedObjectArena::restore_js_owned_node_wrapper_root_on_owner_thread(
    V8TypedObjectRecord *record) {
  if (!is_owner_thread() || record == nullptr || !owns_record(record) ||
      !record->active || record->finalization_complete ||
      record->ownership != V8TypedObjectOwnership::JS_OWNED_OBJECT ||
      !record->node_compatible ||
      record->native_destroyed.load(std::memory_order_acquire)) {
    return false;
  }
  if (record->js_object.IsEmpty()) return true;
  if (keep_wrapper_strong(record)) {
    if (record->js_object.IsWeak()) record->js_object.ClearWeak();
    record->awaiting_gc_release = false;
    return true;
  }
  if (!record->js_object.IsWeak()) {
    record->js_object.SetWeak(
        &record->opaque,
        v8_typed_object_weak_callback,
        v8::WeakCallbackType::kParameter);
  }
  return true;
}
#endif

void dispatch_v8_generated_required_object_method(
    v8::Local<v8::Object> receiver,
    v8::Local<v8::Value> object_argument,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectObjectMethodThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  if (isolate == nullptr || arena == nullptr || direct_thunk == nullptr ||
      declaring_class_id == 0 || receiver.IsEmpty() ||
      object_argument.IsEmpty() || !object_argument->IsObject()) {
    finish();
    return;
  }

  V8TypedReceiverTokenSnapshot receiver_token;
  V8TypedReceiverTokenSnapshot argument_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token) ||
      !snapshot_v8_typed_object_receiver(
          isolate,
          object_argument.As<v8::Object>(),
          argument_token)) {
    finish();
    return;
  }
  ValidatedV8TypedReceiver validated_receiver;
  JsBradgeValidatedObjectCall validated_call;
  if (!resolve_v8_direct_object_tokens(
          receiver_token,
          &argument_token,
          1,
          validated_receiver,
          validated_call) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id,
          declaring_class_id)) {
    finish();
    return;
  }
  dispatched = direct_thunk(validated_call);
  if (dispatched &&
      !refresh_v8_typed_node_tokens_after_native_call(
          receiver_token,
          &argument_token,
          1)) {
    dispatched = false;
  }
  if (dispatched) {
    validated_receiver.registry->note_generated_method_dispatch();
  }
  finish();
}

bool dispatch_v8_generated_zero_arg_bool_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectBoolScalarThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  if (isolate == nullptr || arena == nullptr || direct_thunk == nullptr ||
      declaring_class_id == 0 || receiver.IsEmpty()) {
    finish();
    return false;
  }
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    finish();
    return false;
  }
  ValidatedV8TypedReceiver validated_receiver;
  if (!decode_v8_typed_object_receiver(receiver_token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id,
          declaring_class_id)) {
    finish();
    return false;
  }
  JsBradgeValidatedScalarCall validated_call;
  validated_call.registry = validated_receiver.registry;
  validated_call.receiver = make_validated_v8_object(validated_receiver);
  bool result = false;
  dispatched = direct_thunk(validated_call, result);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
  return dispatched ? result : false;
}

int64_t dispatch_v8_generated_zero_arg_int_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectIntScalarThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  if (isolate == nullptr || arena == nullptr || direct_thunk == nullptr ||
      declaring_class_id == 0 || receiver.IsEmpty()) {
    finish();
    return 0;
  }
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    finish();
    return 0;
  }
  ValidatedV8TypedReceiver validated_receiver;
  if (!decode_v8_typed_object_receiver(receiver_token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id,
          declaring_class_id)) {
    finish();
    return 0;
  }
  JsBradgeValidatedScalarCall validated_call;
  validated_call.registry = validated_receiver.registry;
  validated_call.receiver = make_validated_v8_object(validated_receiver);
  int64_t result = 0;
  dispatched = direct_thunk(validated_call, result);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
  return dispatched ? result : 0;
}

double dispatch_v8_generated_zero_arg_float_method(
    v8::Local<v8::Object> receiver,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectFloatScalarThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  if (isolate == nullptr || arena == nullptr || direct_thunk == nullptr ||
      declaring_class_id == 0 || receiver.IsEmpty()) {
    finish();
    return 0.0;
  }
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    finish();
    return 0.0;
  }
  ValidatedV8TypedReceiver validated_receiver;
  if (!decode_v8_typed_object_receiver(receiver_token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id,
          declaring_class_id)) {
    finish();
    return 0.0;
  }
  JsBradgeValidatedScalarCall validated_call;
  validated_call.registry = validated_receiver.registry;
  validated_call.receiver = make_validated_v8_object(validated_receiver);
  double result = 0.0;
  dispatched = direct_thunk(validated_call, result);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
  return dispatched ? result : 0.0;
}

void dispatch_v8_generated_bool_arg_void_method(
    v8::Local<v8::Object> receiver,
    bool value,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectBoolArgVoidMethodThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  V8TypedReceiverTokenSnapshot token;
  ValidatedV8TypedReceiver validated_receiver;
  if (isolate == nullptr || arena == nullptr || direct_thunk == nullptr ||
      declaring_class_id == 0 || receiver.IsEmpty() ||
      !snapshot_v8_typed_object_receiver(isolate, receiver, token) ||
      !decode_v8_typed_object_receiver(token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id, declaring_class_id)) {
    finish();
    return;
  }
  JsBradgeValidatedObjectCall call;
  call.registry = validated_receiver.registry;
  call.receiver = make_validated_v8_object(validated_receiver);
  dispatched = direct_thunk(call, value);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
}

void dispatch_v8_generated_int_arg_void_method(
    v8::Local<v8::Object> receiver,
    int64_t value,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectIntArgVoidMethodThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  V8TypedReceiverTokenSnapshot token;
  ValidatedV8TypedReceiver validated_receiver;
  if (isolate == nullptr || arena == nullptr || direct_thunk == nullptr ||
      declaring_class_id == 0 || receiver.IsEmpty() ||
      !snapshot_v8_typed_object_receiver(isolate, receiver, token) ||
      !decode_v8_typed_object_receiver(token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id, declaring_class_id)) {
    finish();
    return;
  }
  JsBradgeValidatedObjectCall call;
  call.registry = validated_receiver.registry;
  call.receiver = make_validated_v8_object(validated_receiver);
  dispatched = direct_thunk(call, value);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
}

void dispatch_v8_generated_float_arg_void_method(
    v8::Local<v8::Object> receiver,
    double value,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectFloatArgVoidMethodThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  V8TypedReceiverTokenSnapshot token;
  ValidatedV8TypedReceiver validated_receiver;
  if (isolate == nullptr || arena == nullptr || direct_thunk == nullptr ||
      declaring_class_id == 0 || receiver.IsEmpty() ||
      !snapshot_v8_typed_object_receiver(isolate, receiver, token) ||
      !decode_v8_typed_object_receiver(token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id, declaring_class_id)) {
    finish();
    return;
  }
  JsBradgeValidatedObjectCall call;
  call.registry = validated_receiver.registry;
  call.receiver = make_validated_v8_object(validated_receiver);
  dispatched = direct_thunk(call, value);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
}

bool prepare_v8_generated_fixed_vararg_string_name_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    ValidatedV8TypedReceiver &out_receiver,
    JsBradgeValidatedObjectCall &out_validated,
    StringName &out_value) {
  v8::Isolate *isolate = args.GetIsolate();
  if (isolate == nullptr || declaring_class_id == 0 || args.Length() != 1 ||
      !args[0]->IsString()) return false;
  v8::Local<v8::Object> receiver = args.This();
  V8TypedReceiverTokenSnapshot receiver_token;
  if (!snapshot_v8_typed_object_receiver(isolate, receiver, receiver_token)) {
    return false;
  }
  if (!decode_v8_typed_object_receiver(receiver_token, out_receiver) ||
      !out_receiver.registry->is_typed_class_compatible(
          out_receiver.class_id,
          declaring_class_id)) {
    return false;
  }
  if (!receiver_token.arena->string_name_from_v8(
          args[0].As<v8::String>(), out_value)) return false;
  out_validated.registry = out_receiver.registry;
  out_validated.receiver = make_validated_v8_object(out_receiver);
  return true;
}

void dispatch_v8_generated_fixed_vararg_string_name_void_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsVoidMethodThunk direct_thunk) {
  ValidatedV8TypedReceiver receiver;
  JsBradgeValidatedObjectCall validated;
  StringName value;
  const void *arguments[] = {&value};
  if (direct_thunk == nullptr ||
      !prepare_v8_generated_fixed_vararg_string_name_method(
          args, declaring_class_id, receiver, validated, value) ||
      !direct_thunk(validated, arguments)) {
    v8_direct_typed_method_call(args);
    return;
  }
  receiver.registry->note_generated_method_dispatch();
}

void dispatch_v8_generated_fixed_vararg_string_name_int_method(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk) {
  ValidatedV8TypedReceiver receiver;
  JsBradgeValidatedObjectCall validated;
  StringName value;
  const void *arguments[] = {&value};
  int64_t result = 0;
  if (direct_thunk == nullptr ||
      !prepare_v8_generated_fixed_vararg_string_name_method(
          args, declaring_class_id, receiver, validated, value) ||
      !direct_thunk(validated, arguments, &result)) {
    v8_direct_typed_method_call(args);
    return;
  }
  receiver.registry->note_generated_method_dispatch();
  args.GetReturnValue().Set(v8::Number::New(args.GetIsolate(), double(result)));
}

void dispatch_v8_generated_raw_args_void_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsVoidMethodThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  V8TypedReceiverTokenSnapshot token;
  ValidatedV8TypedReceiver validated_receiver;
  if (isolate == nullptr || arena == nullptr || arguments == nullptr ||
      direct_thunk == nullptr || declaring_class_id == 0 || receiver.IsEmpty() ||
      !snapshot_v8_typed_object_receiver(isolate, receiver, token) ||
      !decode_v8_typed_object_receiver(token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id, declaring_class_id)) {
    finish();
    return;
  }
  JsBradgeValidatedObjectCall call;
  call.registry = validated_receiver.registry;
  call.receiver = make_validated_v8_object(validated_receiver);
  dispatched = direct_thunk(call, arguments);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
}

template <typename RawReturn>
RawReturn dispatch_v8_generated_raw_args_scalar_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk) {
  v8::Isolate *isolate = v8::Isolate::GetCurrent();
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  bool dispatched = false;
  const auto finish = [&]() {
#if JSBRADGE_ENABLE_TEST_PROBES
    if (arena != nullptr) arena->note_fast_api_method_result(dispatched);
#endif
  };
  V8TypedReceiverTokenSnapshot token;
  ValidatedV8TypedReceiver validated_receiver;
  if (isolate == nullptr || arena == nullptr || arguments == nullptr ||
      direct_thunk == nullptr || declaring_class_id == 0 || receiver.IsEmpty() ||
      !snapshot_v8_typed_object_receiver(isolate, receiver, token) ||
      !decode_v8_typed_object_receiver(token, validated_receiver) ||
      !validated_receiver.registry->is_typed_class_compatible(
          validated_receiver.class_id, declaring_class_id)) {
    finish();
    return RawReturn{};
  }
  JsBradgeValidatedObjectCall call;
  call.registry = validated_receiver.registry;
  call.receiver = make_validated_v8_object(validated_receiver);
  RawReturn result{};
  dispatched = direct_thunk(call, arguments, &result);
  if (dispatched) validated_receiver.registry->note_generated_method_dispatch();
  finish();
  return dispatched ? result : RawReturn{};
}

bool dispatch_v8_generated_raw_args_bool_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk) {
  return dispatch_v8_generated_raw_args_scalar_method<uint8_t>(
             receiver, arguments, declaring_class_id, direct_thunk) != 0;
}

int64_t dispatch_v8_generated_raw_args_int_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk) {
  return dispatch_v8_generated_raw_args_scalar_method<int64_t>(
      receiver, arguments, declaring_class_id, direct_thunk);
}

double dispatch_v8_generated_raw_args_float_method(
    v8::Local<v8::Object> receiver,
    const void **arguments,
    uint32_t declaring_class_id,
    JsBradgeTypedDirectRawArgsScalarMethodThunk direct_thunk) {
  return dispatch_v8_generated_raw_args_scalar_method<double>(
      receiver, arguments, declaring_class_id, direct_thunk);
}

bool rebind_v8_typed_session_for_probe(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    V8NativeVariantWrapperState *native_variant_wrapper_state,
    V8TypedObjectArena *typed_object_arena,
    String *out_diagnostic);

bool decode_v8_typed_vector2(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector2 &out_value) {
  if (!value->IsObject()) return false;
  v8::Local<v8::Object> object = value.As<v8::Object>();
  double x = 0.0;
  double y = 0.0;
  if (!has_exact_v8_godot_type(
          isolate, context, object, V8CachedName::TYPE_VECTOR2, "Vector2") ||
      !read_v8_number_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_number_property(context, object, cached_v8_name_y(isolate), y) ||
      !std::isfinite(x) || !std::isfinite(y)) {
    return false;
  }
  out_value = Vector2(real_t(x), real_t(y));
  return std::isfinite(double(out_value.x)) &&
      std::isfinite(double(out_value.y));
}

bool decode_v8_typed_vector3(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector3 &out_value) {
  if (!value->IsObject()) return false;
  v8::Local<v8::Object> object = value.As<v8::Object>();
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  if (!has_exact_v8_godot_type(
          isolate, context, object, V8CachedName::TYPE_VECTOR3, "Vector3") ||
      !read_v8_number_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_number_property(context, object, cached_v8_name_y(isolate), y) ||
      !read_v8_number_property(context, object, cached_v8_name_z(isolate), z) ||
      !std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z)) {
    return false;
  }
  out_value = Vector3(real_t(x), real_t(y), real_t(z));
  return std::isfinite(double(out_value.x)) &&
      std::isfinite(double(out_value.y)) &&
      std::isfinite(double(out_value.z));
}

bool decode_v8_typed_vector4(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Vector4 &out_value) {
  if (!value->IsObject()) return false;
  v8::Local<v8::Object> object = value.As<v8::Object>();
  double x = 0.0;
  double y = 0.0;
  double z = 0.0;
  double w = 0.0;
  if (!has_exact_v8_godot_type(
          isolate, context, object, V8CachedName::TYPE_VECTOR4, "Vector4") ||
      !read_v8_number_property(context, object, cached_v8_name_x(isolate), x) ||
      !read_v8_number_property(context, object, cached_v8_name_y(isolate), y) ||
      !read_v8_number_property(context, object, cached_v8_name_z(isolate), z) ||
      !read_v8_number_property(context, object, cached_v8_name_w(isolate), w) ||
      !std::isfinite(x) || !std::isfinite(y) ||
      !std::isfinite(z) || !std::isfinite(w)) {
    return false;
  }
  out_value = Vector4(real_t(x), real_t(y), real_t(z), real_t(w));
  return std::isfinite(double(out_value.x)) &&
      std::isfinite(double(out_value.y)) &&
      std::isfinite(double(out_value.z)) &&
      std::isfinite(double(out_value.w));
}

bool decode_v8_typed_color(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Color &out_value) {
  if (!value->IsObject()) return false;
  v8::Local<v8::Object> object = value.As<v8::Object>();
  double r = 0.0;
  double g = 0.0;
  double b = 0.0;
  double a = 0.0;
  if (!has_exact_v8_godot_type(
          isolate, context, object, V8CachedName::TYPE_COLOR, "Color") ||
      !read_v8_number_property(context, object, cached_v8_name_r(isolate), r) ||
      !read_v8_number_property(context, object, cached_v8_name_g(isolate), g) ||
      !read_v8_number_property(context, object, cached_v8_name_b(isolate), b) ||
      !read_v8_number_property(context, object, cached_v8_name_a(isolate), a) ||
      !std::isfinite(r) || !std::isfinite(g) ||
      !std::isfinite(b) || !std::isfinite(a)) {
    return false;
  }
  out_value = Color(real_t(r), real_t(g), real_t(b), real_t(a));
  return std::isfinite(double(out_value.r)) &&
      std::isfinite(double(out_value.g)) &&
      std::isfinite(double(out_value.b)) &&
      std::isfinite(double(out_value.a));
}

v8::MaybeLocal<v8::Value> encode_v8_typed_vector2(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Vector2 &value) {
  return make_v8_vector2_object(isolate, context, value.x, value.y);
}

v8::MaybeLocal<v8::Value> encode_v8_typed_vector3(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Vector3 &value) {
  return make_v8_vector3_object(
      isolate, context, value.x, value.y, value.z);
}

v8::MaybeLocal<v8::Value> encode_v8_typed_vector4(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Vector4 &value) {
  return make_v8_vector4_object(
      isolate, context, value.x, value.y, value.z, value.w);
}

v8::MaybeLocal<v8::Value> encode_v8_typed_color(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Color &value) {
  return make_v8_color_object(
      isolate, context, value.r, value.g, value.b, value.a);
}

V8ScalarConversionStatus try_v8_scalar_value_to_godot_variant(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    Variant &out_value) {
  if (value->IsUndefined() || value->IsNull()) {
    out_value = Variant();
    return V8ScalarConversionStatus::CONVERTED;
  }
  if (value->IsBoolean()) {
    out_value = Variant(value->BooleanValue(isolate));
    return V8ScalarConversionStatus::CONVERTED;
  }
  if (value->IsBigInt()) {
    int64_t integer = 0;
    if (!v8_bigint_to_int64(isolate, context, value, integer)) {
      return V8ScalarConversionStatus::ERROR;
    }
    out_value = Variant(integer);
    return V8ScalarConversionStatus::CONVERTED;
  }
  if (value->IsNumber()) {
    const double number = value->NumberValue(context).FromMaybe(
        std::numeric_limits<double>::quiet_NaN());
    if (std::isfinite(number) && std::trunc(number) == number) {
      if (std::abs(number) > double(JSBRADGE_MAX_SAFE_INTEGER)) {
        throw_typed_error(
            isolate,
            "JSB_OUT_OF_RANGE",
            "Integral Number input must be within Number.isSafeInteger range.");
        return V8ScalarConversionStatus::ERROR;
      }
      out_value = Variant(static_cast<int64_t>(number));
      return V8ScalarConversionStatus::CONVERTED;
    }
    out_value = Variant(number);
    return V8ScalarConversionStatus::CONVERTED;
  }
  if (value->IsString()) {
    out_value = Variant(v8_value_to_godot(isolate, value));
    return V8ScalarConversionStatus::CONVERTED;
  }
  return V8ScalarConversionStatus::NOT_SCALAR;
}

bool try_godot_scalar_variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value,
    v8::Local<v8::Value> &out_value) {
  switch (value.get_type()) {
    case Variant::NIL:
      out_value = v8::Undefined(isolate);
      return true;
    case Variant::BOOL:
      out_value = v8::Boolean::New(isolate, bool(value));
      return true;
    case Variant::INT:
      out_value = make_v8_int64_value(isolate, int64_t(value));
      return true;
    case Variant::FLOAT:
      out_value = v8::Number::New(isolate, double(value));
      return true;
    case Variant::STRING:
      out_value = make_v8_string(
          isolate, *VariantInternal::get_string(&value));
      return true;
    case Variant::STRING_NAME:
      out_value = make_v8_tagged_string_object(
          isolate, context, "StringName", String(StringName(value)));
      return true;
    case Variant::NODE_PATH:
      return false;
    default:
      return false;
  }
}

bool v8_value_to_godot_variant(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    Variant &out_value) {
  const V8ScalarConversionStatus scalar_status =
      try_v8_scalar_value_to_godot_variant(
          isolate, context, value, out_value);
  if (scalar_status == V8ScalarConversionStatus::CONVERTED) return true;
  if (scalar_status == V8ScalarConversionStatus::ERROR) return false;
  return v8_value_to_variant_slow_path(
      isolate,
      context,
      registry,
      value,
      out_value);
}

v8::MaybeLocal<v8::Value> godot_variant_to_v8_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    const Variant &value) {
  v8::Local<v8::Value> converted =
      variant_to_v8_value(isolate, context, registry, value);
  if (isolate->HasPendingException()) {
    return v8::MaybeLocal<v8::Value>();
  }
  return converted;
}

namespace {

struct V8BackendPayloadMaterializationState {
  std::vector<std::pair<uint64_t, v8::Local<v8::Value>>> wrappers;
  size_t visited = 0;
};

bool materialize_v8_backend_payload_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    size_t depth,
    V8BackendPayloadMaterializationState &state,
    v8::Local<v8::Value> &out_value) {
  out_value = value;
  if (!value->IsObject()) return true;
  if (depth > JSBRADGE_VARIANT_INPUT_MAX_DEPTH ||
      state.visited >= JSBRADGE_VARIANT_INPUT_MAX_NODES) return false;
  state.visited += 1;

  v8::Local<v8::Object> object = value.As<v8::Object>();
  v8::Local<v8::Value> marker;
  if (!object
           ->Get(
               context,
               make_v8_ascii_string(isolate, "__jsbradgeBackendTypedObjectRef"))
           .ToLocal(&marker)) {
    return false;
  }
  if (marker->IsTrue()) {
    int64_t class_id = 0;
    int64_t object_handle = 0;
    if (!read_v8_int_property(
            isolate, context, object, "typedClassId", class_id) ||
        !read_v8_int_property(
            isolate, context, object, "typedObjectHandle", object_handle) ||
        class_id <= 0 || object_handle <= 0) {
      return false;
    }
    const uint64_t handle = uint64_t(object_handle);
    for (const auto &entry : state.wrappers) {
      if (entry.first == handle) {
        out_value = entry.second;
        return true;
      }
    }
    if (!registry->retain_object(handle)) return false;
    v8::Local<v8::Value> wrapper = materialize_v8_typed_object(
        isolate,
        context,
        registry,
        uint32_t(class_id),
        handle,
        true,
        nullptr,
        false);
    if (wrapper->IsNullOrUndefined()) return false;
    state.wrappers.push_back({handle, wrapper});
    out_value = wrapper;
    return true;
  }

  v8::Local<v8::Array> properties;
  if (!object->GetOwnPropertyNames(context).ToLocal(&properties)) return false;
  for (uint32_t index = 0; index < properties->Length(); index += 1) {
    v8::Local<v8::Value> key;
    v8::Local<v8::Value> child;
    v8::Local<v8::Value> converted;
    if (!properties->Get(context, index).ToLocal(&key) ||
        !object->Get(context, key).ToLocal(&child) ||
        !materialize_v8_backend_payload_value(
            isolate,
            context,
            registry,
            child,
            depth + 1,
            state,
            converted)) {
      return false;
    }
    if (!converted->StrictEquals(child) &&
        !object->Set(context, key, converted).FromMaybe(false)) {
      return false;
    }
  }
  return true;
}

} // namespace

v8::MaybeLocal<v8::Value> materialize_v8_backend_typed_object_payload(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Value> value) {
  if (isolate == nullptr || registry == nullptr || value.IsEmpty()) return {};
  V8BackendPayloadMaterializationState state;
  v8::Local<v8::Value> converted;
  if (!materialize_v8_backend_payload_value(
          isolate, context, registry, value, 0, state, converted)) {
    return {};
  }
  return converted;
}
#endif

bool drain_v8_function_callable_cleanup(
    JsBradgeTypedBindingRegistry *registry) {
#if defined(JSBRADGE_WITH_V8)
  return drain_v8_function_callable_cleanup_internal(registry);
#else
  (void)registry;
  return true;
#endif
}

bool dispose_v8_function_callables(
    JsBradgeTypedBindingRegistry *registry) {
#if defined(JSBRADGE_WITH_V8)
  return dispose_v8_function_callables_internal(registry);
#else
  (void)registry;
  return true;
#endif
}

#if JSBRADGE_ENABLE_TEST_PROBES
#if defined(JSBRADGE_WITH_V8)
namespace {

class V8NativeVariantRecordRestorationGuard {
public:
  V8NativeVariantRecordRestorationGuard(
      v8::Local<v8::Object> p_wrapper,
      JsBradgeNativeVariantRecord *replacement)
      : wrapper(p_wrapper) {
    if (!wrapper.IsEmpty()) {
      original = static_cast<JsBradgeNativeVariantRecord *>(
          wrapper->GetAlignedPointerFromInternalField(0));
      wrapper->SetAlignedPointerInInternalField(0, replacement);
      installed = true;
    }
  }

  ~V8NativeVariantRecordRestorationGuard() {
    if (installed) {
      wrapper->SetAlignedPointerInInternalField(0, original);
    }
  }

  V8NativeVariantRecordRestorationGuard(
      const V8NativeVariantRecordRestorationGuard &) = delete;
  V8NativeVariantRecordRestorationGuard &operator=(
      const V8NativeVariantRecordRestorationGuard &) = delete;

private:
  v8::Local<v8::Object> wrapper;
  JsBradgeNativeVariantRecord *original = nullptr;
  bool installed = false;
};

class V8TypedReceiverTokenRestorationGuard {
public:
  explicit V8TypedReceiverTokenRestorationGuard(v8::Local<v8::Object> p_wrapper)
      : wrapper(p_wrapper) {
    if (wrapper.IsEmpty() ||
        wrapper->InternalFieldCount() < JSBRADGE_TYPED_OBJECT_TOKEN_FIELD_COUNT) {
      return;
    }
    original_record = wrapper->GetAlignedPointerFromInternalField(0);
    original_generation = wrapper->GetInternalField(1).As<v8::Value>();
    installed = true;
  }

  ~V8TypedReceiverTokenRestorationGuard() {
    if (!installed) return;
    wrapper->SetAlignedPointerInInternalField(0, original_record);
    wrapper->SetInternalField(1, original_generation);
  }

  bool replace(
      V8TypedObjectRecord *candidate,
      uint32_t runtime_epoch,
      uint32_t generation) {
    if (!installed || runtime_epoch == 0 ||
        generation == 0) {
      return false;
    }
    wrapper->SetAlignedPointerInInternalField(0, candidate);
    wrapper->SetInternalField(
        1,
        v8::Integer::NewFromUnsigned(
            wrapper->GetIsolate(),
            generation));
    return true;
  }

  bool clear() {
    if (!installed) return false;
    wrapper->SetAlignedPointerInInternalField(0, nullptr);
    wrapper->SetInternalField(1, v8::Undefined(wrapper->GetIsolate()));
    return true;
  }

private:
  v8::Local<v8::Object> wrapper;
  void *original_record = nullptr;
  v8::Local<v8::Value> original_generation;
  bool installed = false;
};

} // namespace
#endif

Dictionary run_v8_runtime_function_callable_dispose_probe() {
  Dictionary report;
#if defined(JSBRADGE_WITH_V8)
  auto state_is_fully_clean = [](
      const std::shared_ptr<V8FunctionCallableState> &state) -> bool {
    if (state == nullptr) return false;
    std::lock_guard<std::mutex> state_lock(state->mutex);
    return !state->callable_valid.load(std::memory_order_acquire) &&
        state->isolate == nullptr &&
        state->registry == nullptr && state->function.IsEmpty() &&
        state->context.IsEmpty() && !state->cleanup_pending &&
        state->owner_cleanup_count == 1;
  };
  auto state_pending_count = [](
      const std::shared_ptr<V8FunctionCallableState> &state) -> size_t {
    std::lock_guard<std::mutex> global_lock(g_v8_function_callable_mutex);
    return size_t(std::count(
        g_v8_function_callable_pending_cleanup.begin(),
        g_v8_function_callable_pending_cleanup.end(),
        state));
  };

  bool directBackendDisposeClosesFunctionCallablesBeforeIsolate = false;
  {
    JsBradgeTypedBindingRegistry registry;
    V8Runtime runtime;
    Callable retained_callable;
    std::shared_ptr<V8FunctionCallableState> retained_state;
    const bool initialized = runtime.initialize() &&
        runtime.install_typed_godot_bindings(&registry);
    if (initialized) {
      v8::Isolate *probe_isolate =
          static_cast<v8::Isolate *>(runtime.isolate);
      v8::Isolate::Scope isolate_scope(probe_isolate);
      v8::HandleScope handle_scope(probe_isolate);
      v8::Local<v8::Context> probe_context =
          static_cast<v8::Global<v8::Context> *>(runtime.context)
              ->Get(probe_isolate);
      v8::Context::Scope context_scope(probe_context);
      v8::Local<v8::Function> function;
      if (v8::Function::New(
              probe_context,
              [](const v8::FunctionCallbackInfo<v8::Value> &) {})
              .ToLocal(&function)) {
        V8JsFunctionCallable *callable = memnew(V8JsFunctionCallable(
            probe_isolate,
            probe_context,
            &registry,
            function,
            UINT64_C(0xffffffffffffffe0)));
        retained_state = callable->state_for_test();
        retained_callable = Callable(callable);
      }
    }
    runtime.dispose();
    directBackendDisposeClosesFunctionCallablesBeforeIsolate = initialized &&
        !retained_callable.is_valid() &&
        state_is_fully_clean(retained_state) &&
        state_pending_count(retained_state) == 0;
    retained_callable = Callable();
    directBackendDisposeClosesFunctionCallablesBeforeIsolate =
        directBackendDisposeClosesFunctionCallablesBeforeIsolate &&
        state_is_fully_clean(retained_state) &&
        state_pending_count(retained_state) == 0;
  }

  bool coreTypedThenRuntimeDoubleDisposeIdempotent = false;
  {
    JsBradgeTypedBindingRegistry registry;
    V8Runtime runtime;
    Callable retained_callable;
    std::shared_ptr<V8FunctionCallableState> retained_state;
    const bool initialized = runtime.initialize() &&
        runtime.install_typed_godot_bindings(&registry);
    if (initialized) {
      v8::Isolate *probe_isolate =
          static_cast<v8::Isolate *>(runtime.isolate);
      v8::Isolate::Scope isolate_scope(probe_isolate);
      v8::HandleScope handle_scope(probe_isolate);
      v8::Local<v8::Context> probe_context =
          static_cast<v8::Global<v8::Context> *>(runtime.context)
              ->Get(probe_isolate);
      v8::Context::Scope context_scope(probe_context);
      v8::Local<v8::Function> function;
      if (v8::Function::New(
              probe_context,
              [](const v8::FunctionCallbackInfo<v8::Value> &) {})
              .ToLocal(&function)) {
        V8JsFunctionCallable *callable = memnew(V8JsFunctionCallable(
            probe_isolate,
            probe_context,
            &registry,
            function,
            UINT64_C(0xffffffffffffffe1)));
        retained_state = callable->state_for_test();
        retained_callable = Callable(callable);
      }
    }
    const bool typed_disposed = initialized &&
        runtime.dispose_typed_godot_bindings(&registry);
    const bool clean_after_typed_dispose = typed_disposed &&
        state_is_fully_clean(retained_state) &&
        state_pending_count(retained_state) == 0;
    runtime.dispose();
    runtime.dispose();
    coreTypedThenRuntimeDoubleDisposeIdempotent = clean_after_typed_dispose &&
        state_is_fully_clean(retained_state) &&
        state_pending_count(retained_state) == 0;
    retained_callable = Callable();
    coreTypedThenRuntimeDoubleDisposeIdempotent =
        coreTypedThenRuntimeDoubleDisposeIdempotent &&
        state_is_fully_clean(retained_state) &&
        state_pending_count(retained_state) == 0;
  }

  bool ordinaryCallableReturnPreserved = false;
  bool ordinaryCallableForeignContextFallback = false;
  bool signalCallableReturnDiscarded = false;
  bool sharedFunctionStateReused = false;
  bool sharedFunctionStateSurvivesOneWrapper = false;
  bool sharedFunctionStateCleansAfterLastWrapper = false;
  bool callableFactoryInstalled = false;
  bool callableFactoryReturnsNativeCallable = false;
  bool callableFactoryCallableCopiesPreserved = false;
  bool callableFactoryWrapperDisposesSafely = false;
  Array callable_factory_boundary_failures;
  int callable_factory_boundary_checks = 0;
  const auto factory_boundary_check = [&](bool passed, const char *name) {
    callable_factory_boundary_checks += 1;
    if (!passed) callable_factory_boundary_failures.append(String(name));
  };
  {
    JsBradgeTypedBindingRegistry registry;
    V8Runtime runtime;
    const bool initialized = runtime.initialize() &&
        runtime.install_typed_godot_bindings(&registry);
    v8::Isolate *probe_isolate = nullptr;
    v8::Global<v8::Object> old_namespace_global;
    v8::Global<v8::Function> old_factory_global;
    v8::Global<v8::Function> factory_source_global;
    if (initialized) {
      probe_isolate =
          static_cast<v8::Isolate *>(runtime.isolate);
      {
      v8::Isolate::Scope isolate_scope(probe_isolate);
      v8::HandleScope handle_scope(probe_isolate);
      v8::Local<v8::Context> probe_context =
          static_cast<v8::Global<v8::Context> *>(runtime.context)
              ->Get(probe_isolate);
      v8::Context::Scope context_scope(probe_context);
      v8::Local<v8::Function> ordinary_function;
      if (v8::Function::New(
              probe_context,
              [](const v8::FunctionCallbackInfo<v8::Value> &info) {
                const bool receiver_is_global = info.This()->StrictEquals(
                    info.GetIsolate()->GetCurrentContext()->Global());
                info.GetReturnValue().Set(v8::Integer::New(
                    info.GetIsolate(), receiver_is_global ? 42 : -1));
              })
              .ToLocal(&ordinary_function)) {
        V8JsFunctionCallable *ordinary_impl = memnew(V8JsFunctionCallable(
            probe_isolate,
            probe_context,
            &registry,
            ordinary_function,
            UINT64_C(0xffffffffffffffd0)));
        Callable ordinary_callable(ordinary_impl);
        Variant ordinary_return;
        GDExtensionCallError ordinary_error = {};
        ordinary_impl->call(nullptr, 0, ordinary_return, ordinary_error);
        ordinaryCallableReturnPreserved =
            ordinary_error.error == GDEXTENSION_CALL_OK &&
            ordinary_return.get_type() == Variant::INT &&
            int64_t(ordinary_return) == 42;

        v8::Local<v8::Context> foreign_context =
            v8::Context::New(probe_isolate);
        if (!foreign_context.IsEmpty()) {
          v8::Context::Scope foreign_context_scope(foreign_context);
          Variant foreign_return;
          GDExtensionCallError foreign_error = {};
          ordinary_impl->call(nullptr, 0, foreign_return, foreign_error);
          ordinaryCallableForeignContextFallback =
              foreign_error.error == GDEXTENSION_CALL_OK &&
              foreign_return.get_type() == Variant::INT &&
              int64_t(foreign_return) == 42;
        }
        ordinary_callable = Callable();
      }

      int signal_invocation_count = 0;
      v8::Local<v8::Function> signal_function;
      if (v8::Function::New(
              probe_context,
              [](const v8::FunctionCallbackInfo<v8::Value> &info) {
                int *count = static_cast<int *>(
                    info.Data().As<v8::External>()->Value());
                *count += 1;
                info.GetReturnValue().Set(v8::Integer::New(
                    info.GetIsolate(), 99));
              },
              v8::External::New(probe_isolate, &signal_invocation_count))
              .ToLocal(&signal_function)) {
        const std::shared_ptr<V8DirectSignalReleaseQueue> release_queue =
            std::make_shared<V8DirectSignalReleaseQueue>();
        const std::shared_ptr<V8DirectSignalCallableOwner> signal_owner =
            std::make_shared<V8DirectSignalCallableOwner>(
                release_queue,
                1,
                1,
                ObjectID(),
                1,
                1,
                UINT64_C(0xffffffffffffffd1));
        V8JsFunctionCallable *signal_impl = memnew(V8JsFunctionCallable(
            probe_isolate,
            probe_context,
            &registry,
            signal_function,
            UINT64_C(0xffffffffffffffd1),
            signal_owner));
        Callable signal_callable(signal_impl);
        Variant signal_return = int64_t(-1);
        GDExtensionCallError signal_error = {};
        signal_impl->call(nullptr, 0, signal_return, signal_error);
        signalCallableReturnDiscarded =
            signal_error.error == GDEXTENSION_CALL_OK &&
            signal_invocation_count == 1 &&
            signal_return.get_type() == Variant::NIL;
        signal_callable = Callable();
        release_queue->close();
      }

      int shared_invocation_count = 0;
      v8::Local<v8::Function> shared_function;
      if (v8::Function::New(
              probe_context,
              [](const v8::FunctionCallbackInfo<v8::Value> &info) {
                int *count = static_cast<int *>(
                    info.Data().As<v8::External>()->Value());
                *count += 1;
              },
              v8::External::New(probe_isolate, &shared_invocation_count))
              .ToLocal(&shared_function)) {
        const std::shared_ptr<V8DirectSignalReleaseQueue> first_release_queue =
            std::make_shared<V8DirectSignalReleaseQueue>();
        const std::shared_ptr<V8DirectSignalReleaseQueue> second_release_queue =
            std::make_shared<V8DirectSignalReleaseQueue>();
        const std::shared_ptr<V8DirectSignalCallableOwner> first_owner =
            std::make_shared<V8DirectSignalCallableOwner>(
                first_release_queue, 1, 1, ObjectID(), 1, 1,
                UINT64_C(0xffffffffffffffd2));
        const std::shared_ptr<V8DirectSignalCallableOwner> second_owner =
            std::make_shared<V8DirectSignalCallableOwner>(
                second_release_queue, 1, 1, ObjectID(), 1, 1,
                UINT64_C(0xffffffffffffffd2));
        Callable first_callable = make_v8_function_callable(
            probe_isolate,
            probe_context,
            &registry,
            shared_function,
            0,
            first_owner);
        Callable second_callable = make_v8_function_callable(
            probe_isolate,
            probe_context,
            &registry,
            shared_function,
            0,
            second_owner);
        V8JsFunctionCallable *first_impl = dynamic_cast<V8JsFunctionCallable *>(
            first_callable.get_custom());
        V8JsFunctionCallable *second_impl = dynamic_cast<V8JsFunctionCallable *>(
            second_callable.get_custom());
        std::shared_ptr<V8FunctionCallableState> shared_state;
        if (first_impl != nullptr && second_impl != nullptr) {
          shared_state = first_impl->state_for_test();
          sharedFunctionStateReused =
              shared_state != nullptr &&
              shared_state == second_impl->state_for_test() &&
              first_callable.is_valid() && second_callable.is_valid();
          first_callable = Callable();
          Variant second_return;
          GDExtensionCallError second_error = {};
          second_impl->call(nullptr, 0, second_return, second_error);
          sharedFunctionStateSurvivesOneWrapper =
              second_callable.is_valid() &&
              second_error.error == GDEXTENSION_CALL_OK &&
              shared_invocation_count == 1;
          second_callable = Callable();
          sharedFunctionStateCleansAfterLastWrapper =
              shared_state != nullptr && state_is_fully_clean(shared_state) &&
              state_pending_count(shared_state) == 0;
        }
        first_release_queue->close();
        second_release_queue->close();
      }

      JsBradgeTypedBindingRegistry *factory_registry = &registry;
      v8::Local<v8::Value> namespace_value;
      v8::Local<v8::Value> factory_value;
      v8::Local<v8::Function> factory_function;
      if (probe_context->Global()
              ->Get(
                  probe_context,
                  make_v8_ascii_string(probe_isolate, "__jsbradgeTypedGodot"))
              .ToLocal(&namespace_value) &&
          namespace_value->IsObject() &&
          namespace_value.As<v8::Object>()
              ->Get(
                  probe_context,
                  make_v8_ascii_string(probe_isolate, "createCallableFromFunction"))
              .ToLocal(&factory_value) &&
          factory_value->IsFunction() &&
          factory_value.As<v8::Function>()->IsFunction()) {
        callableFactoryInstalled = true;
        factory_function = factory_value.As<v8::Function>();
        old_namespace_global.Reset(
            probe_isolate, namespace_value.As<v8::Object>());
        old_factory_global.Reset(probe_isolate, factory_function);
      }
      if (callableFactoryInstalled) {
        int factory_invocation_count = 0;
        v8::Local<v8::Function> factory_source_function;
        if (v8::Function::New(
                probe_context,
                [](const v8::FunctionCallbackInfo<v8::Value> &info) {
                  int *count = static_cast<int *>(
                      info.Data().As<v8::External>()->Value());
                  *count += 1;
                },
                v8::External::New(probe_isolate, &factory_invocation_count))
                .ToLocal(&factory_source_function)) {
          factory_source_global.Reset(probe_isolate, factory_source_function);
          v8::TryCatch factory_try_catch(probe_isolate);
          v8::Local<v8::Value> factory_args[] = {factory_source_function};
          v8::Local<v8::Value> wrapper_value;
          if (factory_function
                  ->Call(
                      probe_context,
                      namespace_value.As<v8::Object>(),
                      1,
                      factory_args)
                  .ToLocal(&wrapper_value) &&
              !factory_try_catch.HasCaught() &&
              wrapper_value->IsObject() &&
              is_v8_native_variant_wrapper(wrapper_value.As<v8::Object>())) {
            v8::Local<v8::Object> wrapper = wrapper_value.As<v8::Object>();
            JsBradgeNativeVariantRecord *record = require_v8_native_variant(
                probe_isolate,
                factory_registry,
                wrapper,
                Variant::CALLABLE);
            if (record != nullptr) {
              Variant converted_value;
              const bool converted = v8_value_to_variant_slow_path(
                  probe_isolate,
                  probe_context,
                  factory_registry,
                  wrapper_value,
                  converted_value);
              callableFactoryReturnsNativeCallable =
                  converted && converted_value.get_type() == Variant::CALLABLE;
              Callable first_callable = converted_value;
              Callable second_callable = first_callable;
              GDExtensionCallError first_error = {};
              Variant first_return;
              if (!first_callable.is_null()) {
                V8JsFunctionCallable *first_impl =
                    dynamic_cast<V8JsFunctionCallable *>(
                        first_callable.get_custom());
                if (first_impl != nullptr) {
                  first_impl->call(nullptr, 0, first_return, first_error);
                }
              }
              first_callable = Callable();
              GDExtensionCallError second_error = {};
              Variant second_return;
              if (!second_callable.is_null()) {
                V8JsFunctionCallable *second_impl =
                    dynamic_cast<V8JsFunctionCallable *>(
                        second_callable.get_custom());
                if (second_impl != nullptr) {
                  second_impl->call(nullptr, 0, second_return, second_error);
                }
              }
              callableFactoryCallableCopiesPreserved =
                  first_error.error == GDEXTENSION_CALL_OK &&
                  second_error.error == GDEXTENSION_CALL_OK &&
                  factory_invocation_count == 2 &&
                  second_callable.is_valid();

              v8::Local<v8::Value> dispose_value;
              bool disposed = false;
              if (wrapper->Get(
                          probe_context,
                          make_v8_ascii_string(probe_isolate, "dispose"))
                      .ToLocal(&dispose_value) &&
                  dispose_value->IsFunction()) {
                v8::Local<v8::Value> ignored;
                disposed = dispose_value.As<v8::Function>()
                                ->Call(
                                    probe_context,
                                    wrapper,
                                    0,
                                    nullptr)
                                .ToLocal(&ignored) &&
                    !factory_try_catch.HasCaught();
                factory_try_catch.Reset();
                if (!disposed) {
                  disposed = wrapper->GetAlignedPointerFromInternalField(0) == nullptr;
                }
              }
              callableFactoryWrapperDisposesSafely =
                  disposed &&
                  wrapper->GetAlignedPointerFromInternalField(0) == nullptr &&
                  second_callable.is_valid();
              second_callable = Callable();
            }
          }
          if (factory_try_catch.HasCaught()) factory_try_catch.Reset();

          const auto rejects_factory_call = [&](
              v8::Local<v8::Function> factory,
              v8::Local<v8::Value> receiver,
              int count,
              v8::Local<v8::Value> *values,
              const char *expected_code) {
            v8::TryCatch rejected(probe_isolate);
            v8::Local<v8::Value> result;
            const bool returned = factory->Call(
                probe_context, receiver, count, values).ToLocal(&result);
            if (returned || !rejected.HasCaught()) return false;
            v8::String::Utf8Value message(probe_isolate, rejected.Exception());
            const bool matches = *message != nullptr &&
                String::utf8(*message).contains(expected_code);
            rejected.Reset();
            return matches;
          };
          factory_boundary_check(rejects_factory_call(
              factory_function, v8::Object::New(probe_isolate), 1,
              factory_args, "JSB_METHOD_NOT_BOUND"), "plain-receiver");
          factory_boundary_check(rejects_factory_call(
              factory_function, namespace_value, 0, nullptr,
              "JSB_TYPE_MISMATCH"), "missing-function");
          v8::Local<v8::Value> wrong_args[] = {v8::Integer::New(probe_isolate, 7)};
          factory_boundary_check(rejects_factory_call(
              factory_function, namespace_value, 1, wrong_args,
              "JSB_TYPE_MISMATCH"), "non-function");
          v8::Local<v8::Value> extra_args[] = {
              factory_source_function, v8::Undefined(probe_isolate)};
          factory_boundary_check(rejects_factory_call(
              factory_function, namespace_value, 2, extra_args,
              "JSB_TYPE_MISMATCH"), "extra-argument");
          {
            V8TypedReceiverTokenSnapshot namespace_token;
            const bool captured = snapshot_v8_typed_object_receiver(
                probe_isolate, namespace_value.As<v8::Object>(), namespace_token);
            V8TypedReceiverTokenRestorationGuard guard(namespace_value.As<v8::Object>());
            const uint32_t wrong_generation = namespace_token.generation == 1 ? 2 : 1;
            factory_boundary_check(captured && guard.replace(
                namespace_token.candidate, namespace_token.runtime_epoch,
                wrong_generation) && rejects_factory_call(
                    factory_function, namespace_value, 1, factory_args,
                    "JSB_OBJECT_DISPOSED"), "stale-generation");
          }
        }
      }
    }
      }

    if (initialized) {
      const bool rebound = runtime.dispose_typed_godot_bindings(&registry) &&
          runtime.install_typed_godot_bindings(&registry);
      {
        v8::Isolate::Scope rebound_isolate_scope(probe_isolate);
        v8::HandleScope rebound_handle_scope(probe_isolate);
        v8::Local<v8::Context> rebound_context =
            static_cast<v8::Global<v8::Context> *>(runtime.context)
                ->Get(probe_isolate);
        v8::Context::Scope rebound_context_scope(rebound_context);
        const v8::Local<v8::Object> old_namespace =
            old_namespace_global.Get(probe_isolate);
        const v8::Local<v8::Function> old_factory =
            old_factory_global.Get(probe_isolate);
        const v8::Local<v8::Function> source_function =
            factory_source_global.Get(probe_isolate);
        v8::Local<v8::Value> new_namespace;
        v8::Local<v8::Value> new_factory;
        const bool new_factory_ready = rebound &&
            rebound_context->Global()
                ->Get(
                    rebound_context,
                    make_v8_ascii_string(probe_isolate, "__jsbradgeTypedGodot"))
                .ToLocal(&new_namespace) &&
            new_namespace->IsObject() &&
            new_namespace.As<v8::Object>()
                ->Get(
                    rebound_context,
                    make_v8_ascii_string(
                        probe_isolate, "createCallableFromFunction"))
                .ToLocal(&new_factory) &&
            new_factory->IsFunction();
        v8::Local<v8::Value> source_args[] = {source_function};
        const auto rejects_rebound_factory_call = [&](
            v8::Local<v8::Function> factory,
            v8::Local<v8::Value> receiver,
            const char *expected_code) {
          v8::TryCatch rejected(probe_isolate);
          v8::Local<v8::Value> result;
          const bool returned = factory->Call(
              rebound_context,
              receiver,
              1,
              source_args).ToLocal(&result);
          if (returned || !rejected.HasCaught()) return false;
          v8::String::Utf8Value message(
              probe_isolate, rejected.Exception());
          const bool matches = *message != nullptr &&
              String::utf8(*message).contains(expected_code);
          rejected.Reset();
          return matches;
        };
        factory_boundary_check(
            new_factory_ready && rejects_rebound_factory_call(
                old_factory,
                new_namespace,
                "JSB_METHOD_NOT_BOUND"),
            "old-callback-new-namespace");
        factory_boundary_check(
            new_factory_ready && rejects_rebound_factory_call(
                new_factory.As<v8::Function>(),
                old_namespace,
                "JSB_OBJECT_DISPOSED"),
            "new-callback-old-namespace");
        v8::Local<v8::Value> new_callable;
        factory_boundary_check(
            new_factory_ready &&
                new_factory.As<v8::Function>()
                    ->Call(
                        rebound_context,
                        new_namespace,
                        1,
                        source_args)
                    .ToLocal(&new_callable) &&
                new_callable->IsObject() &&
                is_v8_native_variant_wrapper(new_callable.As<v8::Object>()),
            "new-session-accepts-valid-call");
      }
    }
    runtime.dispose();
  }

  report["directBackendDisposeClosesFunctionCallablesBeforeIsolate"] =
      directBackendDisposeClosesFunctionCallablesBeforeIsolate;
  report["coreTypedThenRuntimeDoubleDisposeIdempotent"] =
      coreTypedThenRuntimeDoubleDisposeIdempotent;
  report["ordinaryCallableReturnPreserved"] =
      ordinaryCallableReturnPreserved;
  report["ordinaryCallableForeignContextFallback"] =
      ordinaryCallableForeignContextFallback;
  report["signalCallableReturnDiscarded"] =
      signalCallableReturnDiscarded;
  report["sharedFunctionStateReused"] = sharedFunctionStateReused;
  report["sharedFunctionStateSurvivesOneWrapper"] =
      sharedFunctionStateSurvivesOneWrapper;
  report["sharedFunctionStateCleansAfterLastWrapper"] =
      sharedFunctionStateCleansAfterLastWrapper;
  report["callableFactoryInstalled"] = callableFactoryInstalled;
  report["callableFactoryReturnsNativeCallable"] =
      callableFactoryReturnsNativeCallable;
  report["callableFactoryCallableCopiesPreserved"] =
      callableFactoryCallableCopiesPreserved;
  report["callableFactoryWrapperDisposesSafely"] =
      callableFactoryWrapperDisposesSafely;
  Dictionary factory_boundary_report;
  factory_boundary_report["ok"] = callable_factory_boundary_checks == 8 &&
      callable_factory_boundary_failures.is_empty();
  factory_boundary_report["checks"] = callable_factory_boundary_checks;
  factory_boundary_report["failures"] = callable_factory_boundary_failures;
  factory_boundary_report["timingCollected"] = false;
  factory_boundary_report["generationCaseIsGuardMutation"] = true;
  report["callableFactoryBoundary"] = factory_boundary_report;
  report["ok"] = directBackendDisposeClosesFunctionCallablesBeforeIsolate &&
      coreTypedThenRuntimeDoubleDisposeIdempotent &&
      ordinaryCallableReturnPreserved &&
      ordinaryCallableForeignContextFallback &&
      signalCallableReturnDiscarded && sharedFunctionStateReused &&
      sharedFunctionStateSurvivesOneWrapper &&
      sharedFunctionStateCleansAfterLastWrapper &&
      callableFactoryInstalled && callableFactoryReturnsNativeCallable &&
      callableFactoryCallableCopiesPreserved &&
      callableFactoryWrapperDisposesSafely &&
      bool(factory_boundary_report["ok"]);
#else
  report["directBackendDisposeClosesFunctionCallablesBeforeIsolate"] = false;
  report["coreTypedThenRuntimeDoubleDisposeIdempotent"] = false;
  report["ordinaryCallableReturnPreserved"] = false;
  report["ordinaryCallableForeignContextFallback"] = false;
  report["signalCallableReturnDiscarded"] = false;
  report["sharedFunctionStateReused"] = false;
  report["sharedFunctionStateSurvivesOneWrapper"] = false;
  report["sharedFunctionStateCleansAfterLastWrapper"] = false;
  report["callableFactoryInstalled"] = false;
  report["callableFactoryReturnsNativeCallable"] = false;
  report["callableFactoryCallableCopiesPreserved"] = false;
  report["callableFactoryWrapperDisposesSafely"] = false;
  report["ok"] = false;
#endif
  return report;
}

Dictionary run_v8_native_variant_cross_runtime_typed_call_probe(
    void *source_isolate,
    void *source_context,
    JsBradgeTypedBindingRegistry *source_registry,
    void *target_isolate,
    void *target_context,
    JsBradgeTypedBindingRegistry *target_registry) {
  Dictionary report;
  report["attempted"] = false;
  report["rejected"] = false;
  report["errorCode"] = "";
  report["errorMessage"] = "";
  report["sourceIdentityPreserved"] = false;
  report["targetIdentityPreserved"] = false;
  report["aliasConflictRejected"] = false;
  report["aliasConflictUnchanged"] = false;
#if defined(JSBRADGE_WITH_V8)
  if (source_isolate == nullptr || source_context == nullptr ||
      source_registry == nullptr || target_isolate == nullptr ||
      target_context == nullptr || target_registry == nullptr ||
      source_isolate == target_isolate || source_registry == target_registry) {
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_CROSS_RUNTIME_PROBE_UNAVAILABLE";
    return report;
  }
  if (!source_registry->native_variants().is_owner_thread() ||
      !target_registry->native_variants().is_owner_thread()) {
    report["ok"] = false;
    report["errorCode"] = "JSB_NATIVE_VARIANT_WRONG_THREAD";
    return report;
  }

  constexpr const char *wrapper_global =
      "__jsbradgeTask6WrongRuntimeWrapper";
  constexpr const char *identity_global =
      "__jsbradgeTask6WrongRuntimeIdentity";
  v8::Isolate *source_v8 = static_cast<v8::Isolate *>(source_isolate);
  v8::Isolate *target_v8 = static_cast<v8::Isolate *>(target_isolate);
  JsBradgeNativeVariantRecord *source_record = nullptr;
  JsBradgeNativeVariantRecord *target_record = nullptr;
  Variant source_value_before;
  Variant target_value_before;
  bool source_identity_before = false;
  bool target_identity_before = false;

  {
    v8::Isolate::Scope isolate_scope(source_v8);
    v8::HandleScope handle_scope(source_v8);
    v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(source_context)->Get(source_v8);
    v8::Context::Scope context_scope(context);
    v8::TryCatch try_catch(source_v8);
    v8::Local<v8::Value> wrapper_value;
    v8::Local<v8::Value> identity_value;
    if (!context->Global()
             ->Get(context, make_v8_ascii_string(source_v8, wrapper_global))
             .ToLocal(&wrapper_value) ||
        !context->Global()
             ->Get(context, make_v8_ascii_string(source_v8, identity_global))
             .ToLocal(&identity_value) ||
        !wrapper_value->IsObject() ||
        !is_v8_native_variant_wrapper(wrapper_value.As<v8::Object>())) {
      report["ok"] = false;
      report["errorCode"] = "JSB_V8_CROSS_RUNTIME_SOURCE_WRAPPER_MISSING";
      return report;
    }
    source_identity_before = wrapper_value->StrictEquals(identity_value);
    source_record = require_v8_native_variant(
        source_v8,
        source_registry,
        wrapper_value.As<v8::Object>(),
        Variant::PACKED_VECTOR2_ARRAY);
    if (source_record == nullptr || try_catch.HasCaught()) {
      report["ok"] = false;
      report["errorCode"] = "JSB_V8_CROSS_RUNTIME_SOURCE_WRAPPER_INVALID";
      return report;
    }
    source_value_before = source_record->value;
  }

  String error_text;
  bool attempted = false;
  bool call_rejected = false;
  bool target_identity_after = false;
  bool target_value_unchanged = false;
  bool alias_conflict_rejected = false;
  bool alias_conflict_unchanged = false;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    v8::TryCatch setup_try_catch(target_v8);
    v8::Local<v8::Value> wrapper_value;
    v8::Local<v8::Value> identity_value;
    v8::Local<v8::Value> namespace_value;
    if (!context->Global()
             ->Get(context, make_v8_ascii_string(target_v8, wrapper_global))
             .ToLocal(&wrapper_value) ||
        !context->Global()
             ->Get(context, make_v8_ascii_string(target_v8, identity_global))
             .ToLocal(&identity_value) ||
        !context->Global()
             ->Get(context, make_v8_ascii_string(target_v8, "__jsbradgeTypedGodot"))
             .ToLocal(&namespace_value) ||
        !wrapper_value->IsObject() || !namespace_value->IsObject() ||
        !is_v8_native_variant_wrapper(wrapper_value.As<v8::Object>())) {
      report["ok"] = false;
      report["errorCode"] = "JSB_V8_CROSS_RUNTIME_TARGET_WRAPPER_MISSING";
      return report;
    }
    v8::Local<v8::Object> namespace_object = namespace_value.As<v8::Object>();
    V8TypedObjectRecord *namespace_record =
        decode_v8_typed_object_receiver(target_v8, namespace_object);
    V8TypedGodotObjectOpaque *namespace_opaque =
        namespace_record == nullptr ? nullptr : &namespace_record->opaque;
    v8::Local<v8::Function> call_function;
    v8::Local<v8::Value> call_data;
    if (namespace_opaque == nullptr ||
        namespace_opaque->registry != target_registry ||
        !make_v8_callback_data(
             target_v8,
             make_v8_callback_identity(
                 V8CallbackTokenKind::SINGLETON_METHOD,
                 V8CallbackSlotRole::SINGLETON_METHOD,
                 0,
                 0,
                 "callSingletonTypedMethod"),
             namespace_opaque->arena).ToLocal(&call_data) ||
        !v8::Function::New(
             context,
             v8_call_singleton_typed_method,
             call_data)
             .ToLocal(&call_function)) {
      report["ok"] = false;
      report["errorCode"] = "JSB_V8_CROSS_RUNTIME_TARGET_CALLBACK_INVALID";
      return report;
    }
    v8::Local<v8::Object> target_wrapper = wrapper_value.As<v8::Object>();
    target_identity_before = wrapper_value->StrictEquals(identity_value);
    target_record = require_v8_native_variant(
        target_v8,
        target_registry,
        target_wrapper,
        Variant::PACKED_VECTOR2_ARRAY);
    if (target_record == nullptr || setup_try_catch.HasCaught()) {
      report["ok"] = false;
      report["errorCode"] = "JSB_V8_CROSS_RUNTIME_TARGET_WRAPPER_INVALID";
      return report;
    }
    target_value_before = target_record->value;

    v8::Local<v8::Array> typed_args = v8::Array::New(target_v8, 2);
    typed_args
        ->Set(
            context,
            0,
            make_v8_vector2_object(target_v8, context, 0.5, 0.5))
        .Check();
    typed_args->Set(context, 1, target_wrapper).Check();
    v8::Local<v8::Value> call_args[] = {
        v8::Integer::NewFromUnsigned(target_v8, JSB_CLASS_GEOMETRY2D),
        v8::Integer::NewFromUnsigned(
            target_v8,
            JSB_METHOD_GEOMETRY2D_IS_POINT_IN_POLYGON),
        typed_args,
    };

    {
      V8NativeVariantRecordRestorationGuard restoration_guard(
          target_wrapper,
          source_record);
      v8::TryCatch call_try_catch(target_v8);
      attempted = true;
      v8::MaybeLocal<v8::Value> call_result =
          call_function->Call(
              context,
              namespace_object,
              3,
              call_args);
      call_rejected = call_result.IsEmpty() && call_try_catch.HasCaught();
      if (call_try_catch.HasCaught()) {
        v8::Local<v8::String> exception_string;
        if (call_try_catch.Exception()->ToString(context).ToLocal(&exception_string)) {
          error_text = v8_value_to_godot(target_v8, exception_string);
        }
      }
    }
    JsBradgeTypedArgDescriptorV2 alias_descriptor;
    alias_descriptor.flags =
        JSBRADGE_TYPED_ARG_INOUT | JSBRADGE_TYPED_ARG_NATIVE_VARIANT;
    alias_descriptor.native_variant_record = target_record;
    alias_descriptor.native_variant_view.input = &target_record->value;
    alias_descriptor.native_variant_view.inout = &target_record->value;
    alias_descriptor.native_variant_view.type = Variant::PACKED_VECTOR2_ARRAY;
    JsBradgeTypedCallFrame alias_frame;
    PackedVector2Array alias_first = PackedVector2Array(target_value_before);
    PackedVector2Array alias_second = PackedVector2Array(target_value_before);
    alias_first.append(Vector2(101.0, 101.0));
    alias_second.append(Vector2(202.0, 202.0));
    JsBradgeTypedCallResult alias_result;
    if (alias_frame.push_v2(alias_descriptor) &&
        alias_frame.push_v2(alias_descriptor) &&
        alias_frame.stage_mutation(0, Variant(alias_first)) &&
        alias_frame.stage_mutation(1, Variant(alias_second))) {
      alias_result = target_registry->commit_mutations(alias_frame);
    } else {
      alias_result.error = JsBradgeTypedError::JSB_TYPE_MISMATCH;
    }
    alias_conflict_rejected =
        alias_result.error == JsBradgeTypedError::JSB_MUTATION_ALIAS_CONFLICT;
    alias_conflict_unchanged =
        target_record->active && target_record->value == target_value_before;
    target_identity_after =
        target_wrapper->StrictEquals(identity_value) &&
        target_wrapper->GetAlignedPointerFromInternalField(0) == target_record;
    target_value_unchanged =
        target_record->active && target_record->value == target_value_before;
  }

  bool source_identity_after = false;
  bool source_value_unchanged = false;
  {
    v8::Isolate::Scope isolate_scope(source_v8);
    v8::HandleScope handle_scope(source_v8);
    v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(source_context)->Get(source_v8);
    v8::Context::Scope context_scope(context);
    v8::Local<v8::Value> wrapper_value;
    v8::Local<v8::Value> identity_value;
    if (context->Global()
            ->Get(context, make_v8_ascii_string(source_v8, wrapper_global))
            .ToLocal(&wrapper_value) &&
        context->Global()
            ->Get(context, make_v8_ascii_string(source_v8, identity_global))
            .ToLocal(&identity_value) &&
        wrapper_value->IsObject()) {
      source_identity_after =
          wrapper_value->StrictEquals(identity_value) &&
          wrapper_value.As<v8::Object>()
                  ->GetAlignedPointerFromInternalField(0) == source_record;
      source_value_unchanged =
          source_record->active && source_record->value == source_value_before;
    }
  }

  const String error_marker =
      "JSB_TYPED_BINDING_CALLBACK_FAILED:JSB_RUNTIME_MISMATCH:";
  const int marker_index = error_text.find(error_marker);
  const bool deterministic_mismatch =
      call_rejected && marker_index >= 0;
  const String error_message = deterministic_mismatch
      ? error_text.substr(marker_index + error_marker.length())
      : String();
  const bool source_identity_preserved =
      source_identity_before && source_identity_after && source_value_unchanged;
  const bool target_identity_preserved =
      target_identity_before && target_identity_after && target_value_unchanged;

  report["attempted"] = attempted;
  report["rejected"] = deterministic_mismatch;
  report["errorCode"] = deterministic_mismatch
      ? "JSB_RUNTIME_MISMATCH"
      : "JSB_V8_CROSS_RUNTIME_PROBE_DID_NOT_REJECT";
  report["errorMessage"] = error_message;
  report["errorText"] = error_text;
  report["sourceIdentityPreserved"] = source_identity_preserved;
  report["targetIdentityPreserved"] = target_identity_preserved;
  report["aliasConflictRejected"] = alias_conflict_rejected;
  report["aliasConflictUnchanged"] = alias_conflict_unchanged;
  report["sourceRecordInjected"] = true;
  report["sourceRuntimeId"] = int64_t(source_record->runtime_id);
  report["targetRuntimeId"] = int64_t(target_record->runtime_id);
  report["ok"] = attempted && deterministic_mismatch &&
      error_message == "Native Variant record is not owned by this runtime." &&
      source_identity_preserved && target_identity_preserved &&
      alias_conflict_rejected && alias_conflict_unchanged &&
      source_record->runtime_id != target_record->runtime_id;
#else
  (void)source_isolate;
  (void)source_context;
  (void)source_registry;
  (void)target_isolate;
  (void)target_context;
  (void)target_registry;
  report["ok"] = false;
  report["errorCode"] = "JSB_V8_BACKEND_UNAVAILABLE";
#endif
  return report;
}

static Dictionary run_v8_string_input_self_test(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry) {
  Dictionary report;
  Array failures;
  const auto check = [&](bool value, const char *label) {
    if (!value) failures.push_back(String(label));
  };
  const char *source = R"JS((() => {
    const cases = [
      ['', true], ['arbitrary-key-37', true], ['caf\u00e9\u00ff', true],
      ['\u4e2d\u6587', true], ['\ud83d\ude80', true], ['x\ufeffy', true],
      ['a'.repeat(255), true], ['b'.repeat(256), true], ['c'.repeat(257), false],
      ['long'.repeat(1024), false], ['\u4e2d'.repeat(256), true],
      ['a'.repeat(254) + '\ud83d\ude80', true],
      ['a'.repeat(255) + '\ud83d\ude80', false],
      ['\0abc', false], ['ab\0cd', false], ['ab\0', false],
      ['\ufeffabc', false], ['\ufffeabc', false], ['\ufeff\ufeffabc', false],
      ['\ud800', false], ['\udc00', false], ['\ud800x', false],
      ['\ud800\ud800\udc00', false], ['\ud800\udc00\udc00', false],
      ['x'.repeat(255) + '\ud800', false],
      [('prefix-' + 'q'.repeat(80)).slice(7), true],
      [Array.from({length: 40}, (_, i) => String.fromCharCode(128+i)).join(''), true]
    ];
    return cases;
  })())JS";
  v8::Local<v8::Script> script;
  v8::Local<v8::Value> value;
  v8::TryCatch try_catch(isolate);
  if (!v8::Script::Compile(context, v8::String::NewFromUtf8(isolate, source).ToLocalChecked()).ToLocal(&script) ||
      !script->Run(context).ToLocal(&value) || !value->IsArray()) {
    report["ok"] = false;
    report["error"] = "string-input corpus failed";
    return report;
  }
  const auto corpus = value.As<v8::Array>();
  const Dictionary before = registry->get_methodbind_ptrcall_report();
  int64_t eligible_count = 0;
  for (uint32_t index = 0; index < corpus->Length(); ++index) {
    const auto item = corpus->Get(context, index).ToLocalChecked().As<v8::Array>();
    const auto string = item->Get(context, 0).ToLocalChecked().As<v8::String>();
    eligible_count += item->Get(context, 1).ToLocalChecked()->IsTrue() ? 1 : 0;
    // Exact old implementation, independent of the new helper and classifier.
    v8::String::Utf8Value legacy(isolate, string);
    const String expected = *legacy == nullptr ? String() : String::utf8(*legacy);
    check(v8_value_to_godot(isolate, string) == expected, "primitive-codec");
    Variant scalar;
    check(try_v8_scalar_value_to_godot_variant(isolate, context, string, scalar) ==
              V8ScalarConversionStatus::CONVERTED && scalar.get_type() == Variant::STRING &&
              String(scalar) == expected, "scalar-type-and-value");
    check(check_v8_packed_string_input_for_test(isolate, context, registry, string, expected),
        "general-and-typed-packed-input");
  }
  const Dictionary after = registry->get_methodbind_ptrcall_report();
  const int64_t direct = int64_t(after["v8StringInputDirectCount"]) - int64_t(before["v8StringInputDirectCount"]);
  const int64_t legacy_count = int64_t(after["v8StringInputLegacyCount"]) - int64_t(before["v8StringInputLegacyCount"]);
  const int64_t expected_direct = JSBRADGE_NATIVE_CALL_SPEED ? eligible_count * 4 : 0;
  check(direct == expected_direct && legacy_count == int64_t(corpus->Length()) * 4 - expected_direct,
      "actual-helper-path-counts");
  // Coercive Value conversion must retain the original getter/call order,
  // including Utf8Value's handling of a failed ToString.
  for (bool throws : {false, true}) {
    const char *coercion_source = throws
        ? "({log:[],get toString(){this.log.push('get');return function(){this.log.push('call');throw Error('coercion-stop');}}})"
        : "({log:[],get toString(){this.log.push('get');return function(){this.log.push('call');return 'coerced-value';}}})";
    v8::Local<v8::Value> object;
    check(v8::Script::Compile(context, v8::String::NewFromUtf8(isolate, coercion_source).ToLocalChecked()).ToLocal(&script) &&
        script->Run(context).ToLocal(&object) && object->IsObject(), "coercion-setup");
    if (object.IsEmpty() || !object->IsObject()) continue;
    String expected;
    bool old_threw = false;
    {
      v8::TryCatch caught(isolate);
      v8::String::Utf8Value text(isolate, object);
      expected = *text == nullptr ? String() : String::utf8(*text);
      old_threw = caught.HasCaught();
    }
    {
      v8::TryCatch caught(isolate);
      const String actual = v8_value_to_godot(isolate, object);
      check(actual == expected && caught.HasCaught() == old_threw, "coercion-result-and-exception");
    }
    const auto log = object.As<v8::Object>()->Get(context,
        v8::String::NewFromUtf8Literal(isolate, "log")).ToLocalChecked().As<v8::Array>();
    check(log->Length() == 4, "coercion-exactly-once");
    for (uint32_t i = 0; i < log->Length(); ++i) {
      v8::String::Utf8Value text(isolate, log->Get(context, i).ToLocalChecked());
      check(*text != nullptr && std::string(*text) == ((i & 1) ? "call" : "get"), "coercion-order");
    }
  }
  check(!try_catch.HasCaught(), "unexpected-exception");
  report["ok"] = failures.is_empty();
  report["failures"] = failures;
  report["cases"] = int64_t(corpus->Length());
  report["eligibleCases"] = eligible_count;
  report["directInputs"] = direct;
  report["legacyInputs"] = legacy_count;
  report["coercionCases"] = 2;
  report["timingCollected"] = false;
  return report;
}

Dictionary run_v8_typed_object_arena_probe(
    void *target_isolate,
    void *target_context,
    JsBradgeTypedBindingRegistry *target_registry,
    V8TypedObjectArena *target_arena,
    void *other_isolate,
    void *other_context,
    JsBradgeTypedBindingRegistry *other_registry,
    V8TypedObjectArena *other_arena,
    Object *signal_reconnect_target) {
  Dictionary report;
#if defined(JSBRADGE_WITH_V8)
  if (target_isolate == nullptr || target_context == nullptr || target_registry == nullptr ||
      target_arena == nullptr || other_isolate == nullptr || other_context == nullptr ||
      other_registry == nullptr || other_arena == nullptr || target_arena == other_arena) {
    report["ok"] = false;
    report["errorCode"] = "JSB_ENGINE_OBJECT_HOST_ARENA_UNAVAILABLE";
    return report;
  }

  v8::Isolate *target_v8 = static_cast<v8::Isolate *>(target_isolate);
  v8::Isolate *other_v8 = static_cast<v8::Isolate *>(other_isolate);
  (void)signal_reconnect_target;
  const Dictionary before = target_arena->snapshot();
  const int64_t target_bind_before = int64_t(
      before.get("wrapperBindCount", 0));
  Object *shared = memnew(Object);
  const ObjectID shared_id(shared->get_instance_id());
  V8TypedObjectRecord *target_record = nullptr;
  Dictionary validation_phase_self_test;
  Dictionary trusted_call_boundary_self_test;
  Dictionary string_input_self_test;
  V8TypedObjectRecord *other_record = nullptr;
  bool target_identity_same = false;
  bool target_lookup_same = false;
  bool target_wrapper_strong = false;
  bool cross_session_identity_isolated = false;
  bool string_name_cache_same_handle_hit = false;
  bool string_name_cache_hash_collision_safe = false;
  bool string_name_cache_lru_bounded = false;
  bool string_name_cache_clear_zero_residual = false;

  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);

    target_arena->clear_string_name_cache_for_test();
    string_input_self_test = run_v8_string_input_self_test(target_v8, context, target_registry);
    const Dictionary collision_before = target_arena->snapshot();
    const v8::Local<v8::String> collision_left =
        v8::String::NewFromUtf8(
            target_v8,
            "jsbradge_cache_collision_left",
            v8::NewStringType::kNormal).ToLocalChecked();
    const v8::Local<v8::String> collision_right =
        v8::String::NewFromUtf8(
            target_v8,
            "jsbradge_cache_collision_right",
            v8::NewStringType::kNormal).ToLocalChecked();
    StringName collision_left_first;
    StringName collision_right_first;
    StringName collision_left_second;
    const bool collision_calls_succeeded =
        target_arena->string_name_from_v8_for_test(
            collision_left, 73, collision_left_first) &&
        target_arena->string_name_from_v8_for_test(
            collision_right, 73, collision_right_first) &&
        target_arena->string_name_from_v8_for_test(
            collision_left, 73, collision_left_second);
    const Dictionary collision_after = target_arena->snapshot();
    string_name_cache_same_handle_hit = collision_calls_succeeded &&
        collision_left_first == collision_left_second &&
        int64_t(collision_after.get("stringNameCacheHitCount", 0)) ==
            int64_t(collision_before.get("stringNameCacheHitCount", 0)) + 1;
    string_name_cache_hash_collision_safe = collision_calls_succeeded &&
        collision_left_first == StringName("jsbradge_cache_collision_left") &&
        collision_right_first == StringName("jsbradge_cache_collision_right") &&
        collision_left_first != collision_right_first &&
        int64_t(collision_after.get("stringNameCacheMissCount", 0)) ==
            int64_t(collision_before.get("stringNameCacheMissCount", 0)) + 2 &&
        int64_t(collision_after.get(
            "stringNameCacheHashCollisionCount", 0)) >=
            int64_t(collision_before.get(
                "stringNameCacheHashCollisionCount", 0)) + 1 &&
        int64_t(collision_after.get("stringNameCacheEntryCount", 0)) == 2;

    target_arena->clear_string_name_cache_for_test();
    const Dictionary capacity_before = target_arena->snapshot();
    v8::Global<v8::String> first_key;
    v8::Global<v8::String> second_key;
    bool fill_succeeded = true;
    for (int index = 0; index < 512; index += 1) {
      const std::string text =
          std::string("jsbradge_cache_lru_") + std::to_string(index);
      const v8::Local<v8::String> key = v8::String::NewFromUtf8(
          target_v8,
          text.c_str(),
          v8::NewStringType::kNormal).ToLocalChecked();
      if (index == 0) first_key.Reset(target_v8, key);
      if (index == 1) second_key.Reset(target_v8, key);
      StringName converted;
      fill_succeeded = target_arena->string_name_from_v8_for_test(
          key, index, converted) &&
          converted == StringName(String::utf8(text.c_str())) &&
          fill_succeeded;
    }
    StringName first_before_overflow;
    StringName overflow_value;
    StringName first_after_overflow;
    StringName second_after_eviction;
    const v8::Local<v8::String> first_local = first_key.Get(target_v8);
    const bool first_touched = target_arena->string_name_from_v8_for_test(
        first_local, 0, first_before_overflow);
    const v8::Local<v8::String> overflow_key = v8::String::NewFromUtf8(
        target_v8,
        "jsbradge_cache_lru_512",
        v8::NewStringType::kNormal).ToLocalChecked();
    const bool overflow_inserted = target_arena->string_name_from_v8_for_test(
        overflow_key, 512, overflow_value);
    const bool first_survived = target_arena->string_name_from_v8_for_test(
        first_local, 0, first_after_overflow);
    const v8::Local<v8::String> second_local = second_key.Get(target_v8);
    const bool second_reinserted = target_arena->string_name_from_v8_for_test(
        second_local, 1, second_after_eviction);
    const Dictionary capacity_after = target_arena->snapshot();
    string_name_cache_lru_bounded = fill_succeeded && first_touched &&
        overflow_inserted && first_survived && second_reinserted &&
        first_before_overflow == StringName("jsbradge_cache_lru_0") &&
        first_after_overflow == first_before_overflow &&
        overflow_value == StringName("jsbradge_cache_lru_512") &&
        second_after_eviction == StringName("jsbradge_cache_lru_1") &&
        int64_t(capacity_after.get("stringNameCacheCapacity", 0)) == 512 &&
        int64_t(capacity_after.get("stringNameCacheEntryCount", 0)) == 512 &&
        int64_t(capacity_after.get("stringNameCacheLiveGlobalCount", 0)) == 512 &&
        int64_t(capacity_after.get("stringNameCacheMissCount", 0)) ==
            int64_t(capacity_before.get("stringNameCacheMissCount", 0)) + 514 &&
        int64_t(capacity_after.get("stringNameCacheHitCount", 0)) ==
            int64_t(capacity_before.get("stringNameCacheHitCount", 0)) + 2 &&
        int64_t(capacity_after.get("stringNameCacheEvictionCount", 0)) ==
            int64_t(capacity_before.get("stringNameCacheEvictionCount", 0)) + 2;
    first_key.Reset();
    second_key.Reset();
    target_arena->clear_string_name_cache_for_test();
    const Dictionary cleared = target_arena->snapshot();
    string_name_cache_clear_zero_residual =
        int64_t(cleared.get("stringNameCacheEntryCount", -1)) == 0 &&
        int64_t(cleared.get("stringNameCacheLiveGlobalCount", -1)) == 0;
  }

  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    const v8::Local<v8::Value> first = materialize_v8_typed_object(
        target_v8,
        context,
        target_registry,
        JSB_CLASS_OBJECT,
        0,
        false,
        shared,
        false);
    const v8::Local<v8::Value> second = materialize_v8_typed_object(
        target_v8,
        context,
        target_registry,
        JSB_CLASS_OBJECT,
        0,
        false,
        shared,
        false);
    target_identity_same = first->IsObject() && second->IsObject() &&
        first->StrictEquals(second);
    if (first->IsObject()) {
      target_record = decode_v8_typed_object_receiver(
          target_v8,
          first.As<v8::Object>());
      v8::Local<v8::Object> lookup;
      target_lookup_same = target_arena->find_identity(shared).ToLocal(&lookup) &&
          lookup->StrictEquals(first);
      target_wrapper_strong = target_record != nullptr &&
          !target_record->js_object.IsWeak();
      validation_phase_self_test = target_arena->validation_phase_self_test(target_record);
#if JSBRADGE_NATIVE_CALL_SPEED
      trusted_call_boundary_self_test = target_arena->trusted_call_boundary_self_test(target_record);
#else
      trusted_call_boundary_self_test["available"] = false;
      trusted_call_boundary_self_test["ok"] = true;
#endif
    }
  }
  {
    v8::Isolate::Scope isolate_scope(other_v8);
    v8::HandleScope handle_scope(other_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(other_context)->Get(other_v8);
    v8::Context::Scope context_scope(context);
    const v8::Local<v8::Value> wrapper = materialize_v8_typed_object(
        other_v8,
        context,
        other_registry,
        JSB_CLASS_OBJECT,
        0,
        false,
        shared,
        false);
    if (wrapper->IsObject()) {
      other_record = decode_v8_typed_object_receiver(
          other_v8,
          wrapper.As<v8::Object>());
    }
  }
  cross_session_identity_isolated = target_record != nullptr &&
      other_record != nullptr && target_record != other_record &&
      target_record->opaque.runtime_id != other_record->opaque.runtime_id;
  const Dictionary target_bound = target_arena->snapshot();
  const Dictionary other_bound = other_arena->snapshot();
  const bool one_target_wrapper_created =
      int64_t(target_bound.get("wrapperBindCount", 0)) ==
      target_bind_before + 1;
  const bool host_live_once_per_session =
      int64_t(target_bound.get("engineObjectHostLiveBindingCount", 0)) == 1 &&
      int64_t(other_bound.get("engineObjectHostLiveBindingCount", 0)) == 1;

  memdelete(shared);
  const Dictionary target_before_native_drain = target_arena->snapshot();
  const Dictionary other_before_native_drain = other_arena->snapshot();
  const bool native_free_identity_erased_before_drain =
      int64_t(target_before_native_drain.get("identityMapEntryCount", -1)) == 0 &&
      int64_t(other_before_native_drain.get("identityMapEntryCount", -1)) == 0 &&
      int64_t(target_before_native_drain.get("identityMapNativeFreeEraseCount", -1)) ==
          int64_t(target_bound.get("identityMapNativeFreeEraseCount", -2)) + 1 &&
      int64_t(other_before_native_drain.get("identityMapNativeFreeEraseCount", -1)) ==
          int64_t(other_bound.get("identityMapNativeFreeEraseCount", -2)) + 1;
  const bool native_free_queued_for_both = target_record != nullptr &&
      other_record != nullptr &&
      target_record->native_destroyed.load(std::memory_order_acquire) &&
      other_record->native_destroyed.load(std::memory_order_acquire) &&
      int64_t(target_arena->snapshot().get("pendingNativeDestroyCount", 0)) == 1 &&
      int64_t(other_arena->snapshot().get("pendingNativeDestroyCount", 0)) == 1;
  const bool target_drained = target_arena->drain_gc_queue_at_safepoint();
  const bool other_drained = other_arena->drain_gc_queue_at_safepoint();
  const Dictionary target_after_external = target_arena->snapshot();
  const Dictionary other_after_external = other_arena->snapshot();
  Object *target_validated = nullptr;
  Object *other_validated = nullptr;
  const bool external_native_free_converged = target_drained && other_drained &&
      target_record != nullptr && other_record != nullptr &&
      validate_v8_typed_object(&target_record->opaque, target_validated) ==
          JsBradgeTypedError::JSB_OBJECT_DISPOSED &&
      validate_v8_typed_object(&other_record->opaque, other_validated) ==
          JsBradgeTypedError::JSB_OBJECT_DISPOSED &&
      int64_t(target_after_external.get("pendingNativeDestroyCount", -1)) == 0 &&
      int64_t(other_after_external.get("pendingNativeDestroyCount", -1)) == 0 &&
      int64_t(target_after_external.get("engineObjectHostLiveBindingCount", -1)) == 0 &&
      int64_t(other_after_external.get("engineObjectHostLiveBindingCount", -1)) == 0 &&
      ObjectDB::get_instance(uint64_t(shared_id)) == nullptr;

  bool identity_publication_failure_transactional = true;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    const auto balanced_after_failure = [&](const Dictionary &prior) {
      const Dictionary current = target_arena->snapshot();
      for (const char *key : {"identityMapEntryCount", "activeRecordCount",
               "engineObjectHostLiveBindingCount", "pendingNativeDestroyCount",
               "pendingGcReleaseCount", "pendingRefTransitionCount"}) {
        if (int64_t(current.get(key, -1)) != int64_t(prior.get(key, -2))) return false;
      }
      return int64_t(current.get("identityMapPublicationFailureCount", -1)) ==
          int64_t(prior.get("identityMapPublicationFailureCount", -2)) + 1;
    };
    // 真正的 construct_attached 路线：注入后须撤销刚创建的 native Object。
    {
      const Dictionary prior = target_arena->snapshot();
      v8::TryCatch expected_error(target_v8);
      target_arena->fail_next_identity_map_publication_for_test();
      const v8::Local<v8::Value> failed = materialize_v8_constructed_godot_object(
          target_v8, context, target_registry, JSB_CLASS_OBJECT);
      const uint64_t failed_id =
          target_arena->last_identity_map_publication_failure_object_id_for_test();
      identity_publication_failure_transactional =
          identity_publication_failure_transactional && expected_error.HasCaught() &&
          failed->IsUndefined() && failed_id != 0 &&
          ObjectDB::get_instance(failed_id) == nullptr && balanced_after_failure(prior);
    }
    // 借入普通 Object：失败不得删掉 native 对象，随后重新物化仍能成功。
    {
      Object *borrowed = memnew(Object);
      const uint64_t borrowed_id = borrowed->get_instance_id();
      const Dictionary prior = target_arena->snapshot();
      target_arena->fail_next_identity_map_publication_for_test();
      const v8::Local<v8::Value> failed = materialize_v8_typed_object(
          target_v8, context, target_registry, JSB_CLASS_OBJECT,
          0, false, borrowed, false);
      identity_publication_failure_transactional =
          identity_publication_failure_transactional && failed->IsNull() &&
          ObjectDB::get_instance(borrowed_id) == borrowed && balanced_after_failure(prior);
      const v8::Local<v8::Value> recovered = materialize_v8_typed_object(
          target_v8, context, target_registry, JSB_CLASS_OBJECT,
          0, false, borrowed, false);
      identity_publication_failure_transactional =
          identity_publication_failure_transactional && recovered->IsObject();
      memdelete(borrowed);
      identity_publication_failure_transactional =
          target_arena->drain_gc_queue_at_safepoint() && identity_publication_failure_transactional;
    }
    // 借入 Ref：分别验证直接桥接引用与已持有 handle 的引用失败回滚。
    for (bool owns_handle : {false, true}) {
      Ref<RefCounted> borrowed;
      borrowed.instantiate();
      const uint64_t borrowed_id = borrowed->get_instance_id();
      const int32_t reference_count = borrowed->get_reference_count();
      const Dictionary prior = target_arena->snapshot();
      const int64_t handles_before = int64_t(
          target_registry->get_methodbind_ptrcall_report().get("activeHandleCount", -1));
      const uint64_t handle = owns_handle
          ? target_registry->bind_object(borrowed.ptr(), JSB_CLASS_REFCOUNTED, false)
          : 0;
      target_arena->fail_next_identity_map_publication_for_test();
      const v8::Local<v8::Value> failed = materialize_v8_typed_object(
          target_v8, context, target_registry, JSB_CLASS_REFCOUNTED,
          handle, owns_handle, borrowed.ptr(), false);
      identity_publication_failure_transactional =
          identity_publication_failure_transactional && (!owns_handle || handle != 0) &&
          failed->IsNull() && ObjectDB::get_instance(borrowed_id) == borrowed.ptr() &&
          borrowed->get_reference_count() == reference_count && balanced_after_failure(prior) &&
          int64_t(target_registry->get_methodbind_ptrcall_report().get("activeHandleCount", -1)) ==
              handles_before;
    }
  }

  bool native_ref_return_failure_released = false;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    Ref<Resource> source;
    source.instantiate();
    const JsBradgeBoundNativeMethodPlan *plan = target_registry->resolve_native_method_plan(
        JSB_CLASS_RESOURCE, JSB_METHOD_RESOURCE_DUPLICATE, JSB_CLASS_RESOURCE);
    JsBradgeValidatedObjectCall validated;
    validated.registry = target_registry;
    validated.receiver = {source.ptr(), JSB_CLASS_RESOURCE, true};
    const Dictionary prior = target_arena->snapshot();
    uint64_t returned_id = 0;
    bool failure_observed = false;
    {
      JsBradgeNativeValue arguments[JSBRADGE_TYPED_MAX_ARGS];
      JsBradgeNativeCallResult result;
      if (plan != nullptr && jsbradge_invoke_native_method_plan(*plan, validated, arguments, 0, result) &&
          result.owns_ptrcall_ref && result.engine_object() != nullptr) {
        // 仅测试观察 ObjectID，不把此 godot-cpp 物化放到生产命中路径。
        Object *returned = internal::get_object_instance_binding(
            reinterpret_cast<GodotObject *>(result.engine_object()));
        if (returned != nullptr) {
          returned_id = returned->get_instance_id();
          target_arena->fail_next_identity_map_publication_for_test();
          const v8::Local<v8::Value> failed = materialize_v8_engine_object(
              target_v8, context, target_registry, JSB_CLASS_RESOURCE, result.engine_object());
          failure_observed = failed->IsNull() && ObjectDB::get_instance(returned_id) != nullptr;
        }
      }
    } // 失败后也必须由真实 raw Ref-slot guard 归还临时引用。
    const Dictionary current = target_arena->snapshot();
    native_ref_return_failure_released = failure_observed && returned_id != 0 &&
        ObjectDB::get_instance(returned_id) == nullptr &&
        int64_t(current.get("identityMapEntryCount", -1)) == int64_t(prior.get("identityMapEntryCount", -2)) &&
        int64_t(current.get("engineObjectHostLiveBindingCount", -1)) ==
            int64_t(prior.get("engineObjectHostLiveBindingCount", -2)) &&
        int64_t(current.get("activeRecordCount", -1)) == int64_t(prior.get("activeRecordCount", -2));
  }

  bool js_owned_destroyed_once = false;
  bool explicit_destroy_used_host_callback = false;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    Object *js_owned = memnew(Object);
    const ObjectID js_owned_id(js_owned->get_instance_id());
    const Dictionary destroy_before = target_arena->snapshot();
    const v8::Local<v8::Value> wrapper = materialize_v8_typed_object(
        target_v8,
        context,
        target_registry,
        JSB_CLASS_OBJECT,
        0,
        false,
        js_owned,
        true);
    V8TypedObjectRecord *record = wrapper->IsObject()
        ? decode_v8_typed_object_receiver(target_v8, wrapper.As<v8::Object>())
        : nullptr;
    const bool first_dispose = record != nullptr && target_arena->dispose(record);
    const bool second_dispose = record != nullptr && target_arena->dispose(record);
    const Dictionary destroy_after = target_arena->snapshot();
    js_owned_destroyed_once = first_dispose && !second_dispose &&
        ObjectDB::get_instance(uint64_t(js_owned_id)) == nullptr &&
        int64_t(destroy_after.get("nativeDestroyCount", 0)) ==
            int64_t(destroy_before.get("nativeDestroyCount", 0)) + 1;
    explicit_destroy_used_host_callback = first_dispose && record != nullptr &&
        int64_t(destroy_after.get("directNativeReleaseCount", 0)) ==
            int64_t(destroy_before.get("directNativeReleaseCount", 0)) + 1 &&
        int64_t(destroy_after.get(
            "directNativeReleaseConfirmationMissCount", -1)) ==
            int64_t(destroy_before.get(
                "directNativeReleaseConfirmationMissCount", -2)) &&
        int64_t(destroy_after.get("pendingNativeDestroyCount", -1)) ==
            int64_t(destroy_before.get("pendingNativeDestroyCount", -2));
  }

  bool generated_return_explicit_free_committed = false;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    Node *source = memnew(Node);
    const ObjectID source_id(source->get_instance_id());
    const v8::Local<v8::Value> source_value = materialize_v8_typed_object(
        target_v8,
        context,
        target_registry,
        JSB_CLASS_NODE,
        0,
        false,
        source,
        true);
    V8TypedObjectRecord *source_record = source_value->IsObject()
        ? decode_v8_typed_object_receiver(
              target_v8,
              source_value.As<v8::Object>())
        : nullptr;
    v8::Local<v8::Value> duplicate_method;
    v8::Local<v8::Value> duplicate_value;
    const bool duplicate_dispatched = source_record != nullptr &&
        source_value.As<v8::Object>()
            ->Get(
                context,
                make_v8_ascii_string(target_v8, "duplicate"))
            .ToLocal(&duplicate_method) &&
        duplicate_method->IsFunction() &&
        duplicate_method.As<v8::Function>()
            ->Call(
                context,
                source_value.As<v8::Object>(),
                0,
                nullptr)
            .ToLocal(&duplicate_value) &&
        duplicate_value->IsObject();
    V8TypedObjectRecord *duplicate_record = duplicate_dispatched
        ? decode_v8_typed_object_receiver(
              target_v8,
              duplicate_value.As<v8::Object>())
        : nullptr;
    const ObjectID duplicate_id = duplicate_record != nullptr
        ? duplicate_record->opaque.object_id
        : ObjectID();
    const uint32_t duplicate_runtime_id = duplicate_record != nullptr
        ? duplicate_record->opaque.runtime_id
        : 0;
    const uint32_t duplicate_generation = duplicate_record != nullptr
        ? duplicate_record->opaque.generation
        : 0;
    const bool generated_return_engine_owned = duplicate_record != nullptr &&
        duplicate_record->ownership ==
            V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;
    const Dictionary generated_free_before = target_arena->snapshot();
    v8::Local<v8::Value> free_method;
    v8::Local<v8::Value> free_result;
    const bool free_dispatched = generated_return_engine_owned &&
        duplicate_value.As<v8::Object>()
            ->Get(
                context,
                make_v8_ascii_string(target_v8, "free"))
            .ToLocal(&free_method) &&
        free_method->IsFunction() &&
        free_method.As<v8::Function>()
            ->Call(
                context,
                duplicate_value.As<v8::Object>(),
                0,
                nullptr)
            .ToLocal(&free_result);
    const Dictionary generated_free_after = target_arena->snapshot();
    const bool source_disposed = source_record != nullptr &&
        target_arena->dispose(source_record);
    generated_return_explicit_free_committed = duplicate_dispatched &&
        free_dispatched && duplicate_id.is_valid() &&
        duplicate_runtime_id != 0 && duplicate_generation != 0 &&
        duplicate_record != nullptr && !duplicate_record->active &&
        duplicate_record->opaque.runtime_id == 0 &&
        duplicate_record->opaque.generation != duplicate_generation &&
        duplicate_record->opaque.engine_object_ptr == nullptr &&
        int64_t(generated_free_after.get("explicitDisposeCount", 0)) ==
            int64_t(generated_free_before.get("explicitDisposeCount", 0)) + 1 &&
        int64_t(generated_free_after.get("directNativeReleaseCount", 0)) ==
            int64_t(generated_free_before.get("directNativeReleaseCount", 0)) + 1 &&
        int64_t(generated_free_after.get(
            "directNativeReleaseConfirmationMissCount", -1)) ==
            int64_t(generated_free_before.get(
                "directNativeReleaseConfirmationMissCount", -2)) &&
        int64_t(generated_free_after.get(
            "engineObjectHostLiveBindingCount", -1)) + 1 ==
            int64_t(generated_free_before.get(
                "engineObjectHostLiveBindingCount", -2)) &&
        ObjectDB::get_instance(uint64_t(duplicate_id)) == nullptr &&
        source_disposed &&
        ObjectDB::get_instance(uint64_t(source_id)) == nullptr;
  }

  bool refcounted_initially_weak = false;
  bool refcounted_strong_before_drain = false;
  bool refcounted_bookkeeping_deferred = false;
  bool refcounted_demotion_deferred = false;
  bool refcounted_strong_after_reference = false;
  bool refcounted_weak_after_dereference = false;
  bool refcounted_final_release_confirmed = false;
  bool refcounted_explicit_free_rejected = false;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    RefCounted *ref_object = memnew(RefCounted);
    const ObjectID ref_object_id(ref_object->get_instance_id());
    const Dictionary ref_before = target_arena->snapshot();
    V8TypedObjectRecord *ref_record = nullptr;
    {
      v8::HandleScope wrapper_scope(target_v8);
      const v8::Local<v8::Value> wrapper = materialize_v8_typed_object(
          target_v8,
          context,
          target_registry,
          JSB_CLASS_REFCOUNTED,
          0,
          false,
          ref_object,
          true);
      ref_record = wrapper->IsObject()
          ? decode_v8_typed_object_receiver(
                target_v8,
                wrapper.As<v8::Object>())
          : nullptr;
      refcounted_initially_weak = ref_record != nullptr &&
          ref_record->js_object.IsWeak() &&
          ref_object->get_reference_count() == 1;
    }
    if (ref_record != nullptr) {
      const V8ImmediateDisposalResult ref_disposal =
          target_arena->dispose_validated_receiver(
              ref_record,
              ref_record->opaque.runtime_id,
              ref_record->opaque.generation);
      refcounted_explicit_free_rejected =
          ref_disposal == V8ImmediateDisposalResult::REF_COUNTED &&
          ref_record->active &&
          ref_record->opaque.native_ptr == ref_object &&
          ObjectDB::get_instance(uint64_t(ref_object_id)) == ref_object;
    }
    Ref<RefCounted> external_reference(ref_object);
    refcounted_strong_before_drain = ref_record != nullptr &&
        !ref_record->js_object.IsEmpty() && !ref_record->js_object.IsWeak();
    // An early root promotion must not consume the queue or its parity ledger.
    refcounted_bookkeeping_deferred = ref_record != nullptr &&
        ref_record->queued_for_ref_transition.load(std::memory_order_acquire) &&
        ref_record->ref_transition_consumed_count == 0 &&
        !ref_record->ref_external_reference;
    const bool referenced_drained =
        target_arena->drain_gc_queue_at_safepoint();
    refcounted_strong_after_reference = referenced_drained &&
        ref_record != nullptr && !ref_record->js_object.IsWeak() &&
        ref_object->get_reference_count() == 2;
    external_reference.unref();
    refcounted_demotion_deferred = ref_record != nullptr &&
        !ref_record->js_object.IsWeak() &&
        ref_record->queued_for_ref_transition.load(std::memory_order_acquire) &&
        ref_record->ref_transition_consumed_count == 1 &&
        ref_record->ref_external_reference;
    const bool dereferenced_drained =
        target_arena->drain_gc_queue_at_safepoint();
    refcounted_weak_after_dereference = dereferenced_drained &&
        ref_record != nullptr && ref_record->js_object.IsWeak() &&
        ref_object->get_reference_count() == 1;
    if (ref_record != nullptr) {
      ref_record->js_object.Reset();
      target_arena->enqueue_gc_release(ref_record);
    }
    const bool final_release_drained =
        target_arena->drain_gc_queue_at_safepoint();
    const Dictionary ref_after = target_arena->snapshot();
    refcounted_final_release_confirmed = final_release_drained &&
        ObjectDB::get_instance(uint64_t(ref_object_id)) == nullptr &&
        int64_t(ref_after.get("directRefRetainCount", 0)) ==
            int64_t(ref_before.get("directRefRetainCount", 0)) + 1 &&
        int64_t(ref_after.get("directRefReleaseCount", 0)) ==
            int64_t(ref_before.get("directRefReleaseCount", 0)) + 1 &&
        int64_t(ref_after.get("refTransitionDrainCount", 0)) ==
            int64_t(ref_before.get("refTransitionDrainCount", 0)) + 2 &&
        int64_t(ref_after.get("pendingRefTransitionCount", -1)) == 0 &&
        int64_t(ref_after.get("engineObjectHostLiveBindingCount", -1)) ==
            int64_t(ref_before.get("engineObjectHostLiveBindingCount", -1));
  }

  bool ref_gc_before_late_reference = false;
  bool ref_late_reference_released_once = false;
  bool ref_late_reference_cold_identity = false;
  bool ref_late_reference_final_release = false;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    RefCounted *late_native = memnew(RefCounted);
    const ObjectID late_id(late_native->get_instance_id());
    V8TypedObjectRecord *late_record = nullptr;
    {
      v8::HandleScope wrapper_scope(target_v8);
      const v8::Local<v8::Value> wrapper = materialize_v8_typed_object(
          target_v8, context, target_registry, JSB_CLASS_REFCOUNTED,
          0, false, late_native, true);
      if (!wrapper.IsEmpty() && wrapper->IsObject()) {
        late_record = decode_v8_typed_object_receiver(
            target_v8, wrapper.As<v8::Object>());
      }
    }
    // Real GC ends this wrapper's lifetime. The arena still owns one native
    // retain until its normal safepoint, so the worker's borrow below is valid.
    target_v8->LowMemoryNotification();
    ref_gc_before_late_reference = late_record != nullptr &&
        late_record->js_object.IsEmpty() &&
        late_record->queued_for_gc_release.load(std::memory_order_acquire) &&
        late_native->get_reference_count() == 1;
    Ref<RefCounted> late_external;
    if (ref_gc_before_late_reference) {
      std::thread late_worker([&]() {
        late_external = Ref<RefCounted>(late_native);
      });
      late_worker.join();
      const bool acquired = late_external.is_valid() &&
          late_native->get_reference_count() == 2 &&
          late_record->queued_for_ref_transition.load(std::memory_order_acquire);
      const Dictionary before_release = target_arena->snapshot();
      const bool drained = target_arena->drain_gc_queue_at_safepoint();
      const Dictionary after_release = target_arena->snapshot();
      ref_late_reference_released_once = acquired && drained &&
          ObjectDB::get_instance(uint64_t(late_id)) == late_native &&
          late_native->get_reference_count() == 1 &&
          int64_t(after_release.get("directRefReleaseCount", 0)) ==
              int64_t(before_release.get("directRefReleaseCount", 0)) + 1 &&
          int64_t(after_release.get("rejectedRefTransitionCount", -1)) ==
              int64_t(before_release.get("rejectedRefTransitionCount", -2)) &&
          int64_t(after_release.get("pendingRefTransitionCount", -1)) == 0;
      if (ref_late_reference_released_once) {
        {
          v8::HandleScope replacement_scope(target_v8);
          const v8::Local<v8::Value> first = materialize_v8_typed_object(
              target_v8, context, target_registry, JSB_CLASS_REFCOUNTED,
              0, false, late_native, false);
          const v8::Local<v8::Value> second = materialize_v8_typed_object(
              target_v8, context, target_registry, JSB_CLASS_REFCOUNTED,
              0, false, late_native, false);
          ref_late_reference_cold_identity = !first.IsEmpty() &&
              !second.IsEmpty() && first->IsObject() &&
              first->StrictEquals(second) &&
              late_native->get_reference_count() == 2;
        }
        late_external.unref();
        const bool demotion_drained = target_arena->drain_gc_queue_at_safepoint();
        target_v8->LowMemoryNotification();
        ref_late_reference_final_release = demotion_drained &&
            target_arena->drain_gc_queue_at_safepoint() &&
            ObjectDB::get_instance(uint64_t(late_id)) == nullptr;
      }
    }
  }

  Dictionary ref_retirement_evidence;
  bool ref_retirement_cases_passed = true;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    const auto run_retirement_case = [&](bool closing, bool fail_once) {
      Dictionary evidence;
      struct HookState {
        RefCounted *native = nullptr;
        Ref<RefCounted> external;
        V8TypedObjectArena *arena = nullptr;
        bool closing = false;
        bool fail_once = false;
        bool closing_phase_observed = false;
        bool retiring_before_detach = false;
        bool worker_published = false;
      } state;
      bool released_once = false;
      bool retry_preserved = !fail_once;
      bool clean_close = false;
      bool gc_cleared = false;
      bool wrapper_ready = false;
      ObjectID native_id;
      {
        V8TypedObjectArena retirement_arena(target_v8, target_registry);
        v8::Global<v8::Value> close_root;
        const bool started = retirement_arena.start_session(target_registry, nullptr);
        V8TypedObjectRecord *record = nullptr;
        if (started) {
          state.native = memnew(RefCounted);
          native_id = ObjectID(state.native->get_instance_id());
          {
            v8::HandleScope wrapper_scope(target_v8);
            const v8::Local<v8::Value> wrapper = materialize_v8_typed_object(
                target_v8, context, target_registry, JSB_CLASS_REFCOUNTED,
                0, false, state.native, true);
            if (!wrapper.IsEmpty() && wrapper->IsObject()) {
              record = decode_v8_typed_object_receiver(
                  target_v8, wrapper.As<v8::Object>());
              if (closing) close_root.Reset(target_v8, wrapper);
            }
          }
          if (!closing) target_v8->LowMemoryNotification();
          gc_cleared = record != nullptr && record->js_object.IsEmpty() &&
              record->queued_for_gc_release.load(std::memory_order_acquire) &&
              state.native->get_reference_count() == 1;
          wrapper_ready = closing
              ? record != nullptr && !record->js_object.IsEmpty() &&
                    state.native->get_reference_count() == 1
              : gc_cleared;
        }
        if (wrapper_ready) {
          const uint32_t generation = record->opaque.generation;
          state.arena = &retirement_arena;
          state.closing = closing;
          state.fail_once = fail_once;
          retirement_arena.set_ref_release_hook_for_test(
              [](void *data, V8TypedObjectRecord *retiring_record) {
                auto &hook = *static_cast<HookState *>(data);
                hook.closing_phase_observed = !hook.closing ||
                    bool(Variant(hook.arena->snapshot().get("disposed", false)));
                hook.retiring_before_detach = !retiring_record->active &&
                    retiring_record->disposal_in_progress &&
                    retiring_record->direct_ref_retained &&
                    !retiring_record->native_destroyed.load(std::memory_order_acquire) &&
                    retiring_record->engine_object_host_binding_active.load(
                        std::memory_order_acquire);
                std::thread worker([&]() {
                  hook.external = Ref<RefCounted>(hook.native);
                });
                worker.join();
                hook.worker_published = hook.external.is_valid() &&
                    hook.native->get_reference_count() == 2 &&
                    retiring_record->queued_for_ref_transition.load(
                        std::memory_order_acquire);
                return !hook.fail_once;
              }, &state);
          const Dictionary before_release = retirement_arena.snapshot();
          bool released = closing ? retirement_arena.teardown()
                                  : retirement_arena.drain_gc_queue_at_safepoint();
          if (fail_once) {
            const Dictionary failed = retirement_arena.snapshot();
            retry_preserved = record->direct_ref_retained &&
                record->awaiting_gc_release && !record->finalization_complete &&
                !record->disposal_in_progress && record->opaque.generation == generation &&
                !record->native_destroyed.load(std::memory_order_acquire) &&
                state.native->get_reference_count() == 2 &&
                int64_t(failed.get("directRefReleaseCount", -1)) ==
                    int64_t(before_release.get("directRefReleaseCount", -2)) &&
                int64_t(failed.get("rejectedRefTransitionCount", -1)) == 0;
            evidence["afterInjectedFailure"] = failed;
            released = closing ? retirement_arena.teardown()
                               : retirement_arena.drain_gc_queue_at_safepoint();
          }
          const Dictionary after = retirement_arena.snapshot();
          released_once = released && state.external.is_valid() &&
              ObjectDB::get_instance(uint64_t(native_id)) == state.native &&
              state.native->get_reference_count() == 1 &&
              int64_t(after.get("directRefReleaseCount", -1)) ==
                  int64_t(before_release.get("directRefReleaseCount", -2)) + 1 &&
              int64_t(after.get("pendingRefTransitionCount", -1)) == 0 &&
              int64_t(after.get("pendingGcReleaseCount", -1)) == 0 &&
              int64_t(after.get("rejectedRefTransitionCount", -1)) == 0 &&
              int64_t(after.get("engineObjectHostLiveBindingCount", -1)) == 0 &&
              int64_t(after.get("engineObjectHostCallbacksInFlight", -1)) == 0;
          evidence["after"] = after;
        }
        clean_close = retirement_arena.teardown();
        close_root.Reset();
      }
      target_v8->SetData(0, target_arena);
      state.external.unref();
      const bool native_reclaimed = uint64_t(native_id) != 0 &&
          ObjectDB::get_instance(uint64_t(native_id)) == nullptr;
      // Destroyed auxiliary arenas must have removed their GC callback/data.
      target_v8->LowMemoryNotification();
      evidence["gcCleared"] = gc_cleared;
      evidence["wrapperReady"] = wrapper_ready;
      evidence["closingPhaseObserved"] = state.closing_phase_observed;
      evidence["retiringBeforeDetach"] = state.retiring_before_detach;
      evidence["workerPublished"] = state.worker_published;
      evidence["retryPreserved"] = retry_preserved;
      evidence["releasedOnce"] = released_once;
      evidence["cleanClose"] = clean_close;
      evidence["nativeReclaimed"] = native_reclaimed;
      evidence["ok"] = wrapper_ready && state.closing_phase_observed &&
          state.retiring_before_detach &&
          state.worker_published && retry_preserved && released_once &&
          clean_close && native_reclaimed;
      return evidence;
    };
    for (int scenario = 0; scenario < 4; scenario += 1) {
      const Dictionary evidence = run_retirement_case(
          (scenario & 1) != 0, (scenario & 2) != 0);
      ref_retirement_evidence[String::num_int64(scenario)] = evidence;
      ref_retirement_cases_passed = ref_retirement_cases_passed &&
          bool(Variant(evidence.get("ok", false)));
    }
  }

  bool node_initially_weak = false;
  bool node_strong_after_attach = false;
  bool node_attached_gc_preserved_identity = false;
  bool node_attached_explicit_free_committed = false;
  bool node_ownership_stable = false;
  bool node_weak_after_detach = false;
  bool node_detached_gc_destroyed = false;
  Dictionary node_detached_gc_evidence;
  bool node_external_attach_refresh = false;
  bool node_parent_native_destroy_converged = false;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    Node *parent = memnew(Node);
    Node *child = memnew(Node);
    const ObjectID parent_id(parent->get_instance_id());
    const ObjectID child_id(child->get_instance_id());
    V8TypedObjectRecord *parent_record = nullptr;
    V8TypedObjectRecord *child_record = nullptr;
    bool add_dispatched = false;
    {
      v8::HandleScope wrapper_scope(target_v8);
      const v8::Local<v8::Value> parent_value = materialize_v8_typed_object(
          target_v8,
          context,
          target_registry,
          JSB_CLASS_NODE,
          0,
          false,
          parent,
          false);
      const v8::Local<v8::Value> child_value = materialize_v8_typed_object(
          target_v8,
          context,
          target_registry,
          JSB_CLASS_NODE,
          0,
          false,
          child,
          true);
      parent_record = parent_value->IsObject()
          ? decode_v8_typed_object_receiver(
                target_v8,
                parent_value.As<v8::Object>())
          : nullptr;
      child_record = child_value->IsObject()
          ? decode_v8_typed_object_receiver(
                target_v8,
                child_value.As<v8::Object>())
          : nullptr;
      node_initially_weak = child_record != nullptr &&
          child_record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT &&
          child_record->node_compatible && !child_record->node_attached &&
          child_record->js_object.IsWeak();
      if (parent_value->IsObject() && child_value->IsObject()) {
        v8::Local<v8::Object> parent_wrapper = parent_value.As<v8::Object>();
        v8::Local<v8::Object> child_wrapper = child_value.As<v8::Object>();
        child_wrapper
            ->Set(
                context,
                make_v8_ascii_string(target_v8, "__nodeLifetimeMarker"),
                v8::Integer::New(target_v8, 73))
            .Check();
        v8::Local<v8::Value> add_method;
        v8::Local<v8::Value> add_result;
        v8::Local<v8::Value> argv[] = {child_wrapper};
        add_dispatched = parent_wrapper
            ->Get(
                context,
                make_v8_ascii_string(target_v8, "addChild"))
            .ToLocal(&add_method) &&
            add_method->IsFunction() &&
            add_method.As<v8::Function>()
                ->Call(context, parent_wrapper, 1, argv)
                .ToLocal(&add_result);
      }
      node_strong_after_attach = add_dispatched && child_record != nullptr &&
          child->get_parent() == parent && child_record->node_attached &&
          !child_record->js_object.IsWeak() &&
          child_record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT;
    }
    target_v8->LowMemoryNotification();
    const bool attached_gc_drained =
        target_arena->drain_gc_queue_at_safepoint();
    if (child_record != nullptr && !child_record->js_object.IsEmpty()) {
      v8::HandleScope identity_scope(target_v8);
      v8::Local<v8::Object> preserved =
          child_record->js_object.Get(target_v8);
      v8::Local<v8::Value> marker;
      node_attached_gc_preserved_identity = attached_gc_drained &&
          !preserved.IsEmpty() &&
          preserved
              ->Get(
                  context,
                  make_v8_ascii_string(
                      target_v8,
                      "__nodeLifetimeMarker"))
              .ToLocal(&marker) &&
          marker->Int32Value(context).FromMaybe(0) == 73 &&
          child_record->active && child_record->node_attached &&
          child_record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT;
    }
    Node *explicit_child = memnew(Node);
    const ObjectID explicit_child_id(explicit_child->get_instance_id());
    V8TypedObjectRecord *explicit_child_record = nullptr;
    {
      v8::HandleScope explicit_child_scope(target_v8);
      const v8::Local<v8::Value> explicit_child_value =
          materialize_v8_typed_object(
              target_v8,
              context,
              target_registry,
              JSB_CLASS_NODE,
              0,
              false,
              explicit_child,
              false);
      explicit_child_record = explicit_child_value->IsObject()
          ? decode_v8_typed_object_receiver(
                target_v8,
                explicit_child_value.As<v8::Object>())
          : nullptr;
      parent->add_child(explicit_child);
      const uint32_t explicit_child_runtime_id = explicit_child_record != nullptr
          ? explicit_child_record->opaque.runtime_id
          : 0;
      const uint32_t explicit_child_generation = explicit_child_record != nullptr
          ? explicit_child_record->opaque.generation
          : 0;
      const Dictionary explicit_free_before = target_arena->snapshot();
      v8::Local<v8::Value> free_method;
      v8::Local<v8::Value> free_result;
      const bool free_dispatched = explicit_child_record != nullptr &&
          explicit_child_record->ownership ==
              V8TypedObjectOwnership::ENGINE_OWNED_OBJECT &&
          explicit_child_value.As<v8::Object>()
              ->Get(
                  context,
                  make_v8_ascii_string(target_v8, "free"))
              .ToLocal(&free_method) &&
          free_method->IsFunction() &&
          free_method.As<v8::Function>()
              ->Call(
                  context,
                  explicit_child_value.As<v8::Object>(),
                  0,
                  nullptr)
              .ToLocal(&free_result);
      const Dictionary explicit_free_after = target_arena->snapshot();
      node_attached_explicit_free_committed = free_dispatched &&
          explicit_child_record != nullptr &&
          !explicit_child_record->active &&
          explicit_child_runtime_id != 0 &&
          explicit_child_generation != 0 &&
          explicit_child_record->opaque.runtime_id == 0 &&
          explicit_child_record->opaque.generation != explicit_child_generation &&
          explicit_child_record->opaque.engine_object_ptr == nullptr &&
          int64_t(explicit_free_after.get("explicitDisposeCount", 0)) ==
              int64_t(explicit_free_before.get("explicitDisposeCount", 0)) + 1 &&
          int64_t(explicit_free_after.get("directNativeReleaseCount", 0)) ==
              int64_t(explicit_free_before.get("directNativeReleaseCount", 0)) + 1 &&
          int64_t(explicit_free_after.get(
              "directNativeReleaseConfirmationMissCount", -1)) ==
              int64_t(explicit_free_before.get(
                  "directNativeReleaseConfirmationMissCount", -2)) &&
          int64_t(explicit_free_after.get(
              "engineObjectHostLiveBindingCount", -1)) + 1 ==
              int64_t(explicit_free_before.get(
                  "engineObjectHostLiveBindingCount", -2)) &&
          ObjectDB::get_instance(uint64_t(explicit_child_id)) == nullptr;
    }
    bool remove_dispatched = false;
    if (parent_record != nullptr && child_record != nullptr &&
        !parent_record->js_object.IsEmpty() &&
        !child_record->js_object.IsEmpty()) {
      v8::HandleScope remove_scope(target_v8);
      v8::Local<v8::Object> parent_wrapper =
          parent_record->js_object.Get(target_v8);
      v8::Local<v8::Object> child_wrapper =
          child_record->js_object.Get(target_v8);
      v8::Local<v8::Value> remove_method;
      v8::Local<v8::Value> remove_result;
      v8::Local<v8::Value> argv[] = {child_wrapper};
      remove_dispatched = parent_wrapper
          ->Get(
              context,
              make_v8_ascii_string(target_v8, "removeChild"))
          .ToLocal(&remove_method) &&
          remove_method->IsFunction() &&
          remove_method.As<v8::Function>()
              ->Call(context, parent_wrapper, 1, argv)
              .ToLocal(&remove_result);
    }
    node_ownership_stable = child_record != nullptr &&
        child_record->ownership == V8TypedObjectOwnership::JS_OWNED_OBJECT;
    node_weak_after_detach = remove_dispatched && child_record != nullptr &&
        child->get_parent() == nullptr && !child_record->node_attached &&
        child_record->js_object.IsWeak() && node_ownership_stable;
    const Dictionary detached_gc_before = target_arena->snapshot();
    if (child_record != nullptr) {
      child_record->js_object.Reset();
      target_arena->enqueue_gc_release(child_record);
    }
    const bool detached_gc_drained =
        target_arena->drain_gc_queue_at_safepoint();
    const Dictionary detached_gc_after = target_arena->snapshot();
    const bool detached_child_object_gone =
        ObjectDB::get_instance(uint64_t(child_id)) == nullptr;
    const bool detached_child_record_count_converged =
        int64_t(detached_gc_after.get("activeRecordCount", -1)) ==
        int64_t(detached_gc_before.get("activeRecordCount", -1)) - 1;
    const bool detached_child_binding_count_converged =
        int64_t(detached_gc_after.get("engineObjectHostLiveBindingCount", -1)) ==
        int64_t(detached_gc_before.get("engineObjectHostLiveBindingCount", -1)) - 1;
    const bool detached_child_native_destroyed_once =
        int64_t(detached_gc_after.get("nativeDestroyCount", -1)) ==
        int64_t(detached_gc_before.get("nativeDestroyCount", -1)) + 1;
    const bool detached_child_gc_released_once =
        int64_t(detached_gc_after.get("gcReleaseCount", -1)) ==
        int64_t(detached_gc_before.get("gcReleaseCount", -1)) + 1;
    const bool detached_child_queues_converged =
        int64_t(detached_gc_after.get("pendingGcReleaseCount", -1)) == 0 &&
        int64_t(detached_gc_after.get("pendingNativeDestroyCount", -1)) == 0;
    const bool detached_child_list_converged =
        int64_t(detached_gc_after.get("jsOwnedNodeCount", -1)) == 0;
    const bool detached_child_converged = detached_gc_drained &&
        detached_child_object_gone && detached_child_record_count_converged &&
        detached_child_binding_count_converged &&
        detached_child_native_destroyed_once && detached_child_gc_released_once &&
        detached_child_queues_converged && detached_child_list_converged;

    const Dictionary parent_destroy_before = target_arena->snapshot();
    memdelete(parent);
    const bool parent_drained = target_arena->drain_gc_queue_at_safepoint();
    const Dictionary parent_destroy_after = target_arena->snapshot();
    const bool parent_object_gone =
        ObjectDB::get_instance(uint64_t(parent_id)) == nullptr;
    const bool parent_record_count_converged =
        int64_t(parent_destroy_after.get("activeRecordCount", -1)) ==
        int64_t(parent_destroy_before.get("activeRecordCount", -1)) - 1;
    const bool parent_binding_count_converged =
        int64_t(parent_destroy_after.get("engineObjectHostLiveBindingCount", -1)) ==
        int64_t(parent_destroy_before.get("engineObjectHostLiveBindingCount", -1)) - 1;
    const bool parent_external_destroyed_once =
        int64_t(parent_destroy_after.get("engineExternalDestroyCount", -1)) ==
        int64_t(parent_destroy_before.get("engineExternalDestroyCount", -1)) + 1;
    const bool parent_native_notice_converged =
        int64_t(parent_destroy_after.get("nativeDestroyEnqueueCount", -1)) ==
            int64_t(parent_destroy_before.get("nativeDestroyEnqueueCount", -1)) + 1 &&
        int64_t(parent_destroy_after.get("nativeDestroyDrainCount", -1)) ==
            int64_t(parent_destroy_before.get("nativeDestroyDrainCount", -1)) + 1 &&
        int64_t(parent_destroy_after.get("pendingNativeDestroyCount", -1)) == 0 &&
        int64_t(parent_destroy_after.get("engineObjectHostCallbacksInFlight", -1)) == 0;
    const bool parent_destroy_converged = parent_drained && parent_object_gone &&
        parent_record_count_converged && parent_binding_count_converged &&
        parent_external_destroyed_once && parent_native_notice_converged;
    node_detached_gc_destroyed =
        detached_child_converged && parent_destroy_converged;

    node_detached_gc_evidence["childBefore"] = detached_gc_before;
    node_detached_gc_evidence["childAfter"] = detached_gc_after;
    node_detached_gc_evidence["childDrainCompleted"] = detached_gc_drained;
    node_detached_gc_evidence["childObjectGone"] = detached_child_object_gone;
    node_detached_gc_evidence["childRecordCountConverged"] =
        detached_child_record_count_converged;
    node_detached_gc_evidence["childBindingCountConverged"] =
        detached_child_binding_count_converged;
    node_detached_gc_evidence["childNativeDestroyedOnce"] =
        detached_child_native_destroyed_once;
    node_detached_gc_evidence["childGcReleasedOnce"] =
        detached_child_gc_released_once;
    node_detached_gc_evidence["childQueuesConverged"] =
        detached_child_queues_converged;
    node_detached_gc_evidence["childListConverged"] =
        detached_child_list_converged;
    node_detached_gc_evidence["childConverged"] = detached_child_converged;
    node_detached_gc_evidence["parentBefore"] = parent_destroy_before;
    node_detached_gc_evidence["parentAfter"] = parent_destroy_after;
    node_detached_gc_evidence["parentDrainCompleted"] = parent_drained;
    node_detached_gc_evidence["parentObjectGone"] = parent_object_gone;
    node_detached_gc_evidence["parentRecordCountConverged"] =
        parent_record_count_converged;
    node_detached_gc_evidence["parentBindingCountConverged"] =
        parent_binding_count_converged;
    node_detached_gc_evidence["parentExternalDestroyedOnce"] =
        parent_external_destroyed_once;
    node_detached_gc_evidence["parentNativeNoticeConverged"] =
        parent_native_notice_converged;
    node_detached_gc_evidence["parentConverged"] = parent_destroy_converged;

    Node *external_parent = memnew(Node);
    Node *external_child = memnew(Node);
    const ObjectID external_parent_id(external_parent->get_instance_id());
    const ObjectID external_child_id(external_child->get_instance_id());
    V8TypedObjectRecord *external_parent_record = nullptr;
    V8TypedObjectRecord *external_child_record = nullptr;
    {
      v8::HandleScope external_wrapper_scope(target_v8);
      const v8::Local<v8::Value> external_parent_value =
          materialize_v8_typed_object(
              target_v8,
              context,
              target_registry,
              JSB_CLASS_NODE,
              0,
              false,
              external_parent,
              false);
      const v8::Local<v8::Value> external_child_value =
          materialize_v8_typed_object(
              target_v8,
              context,
              target_registry,
              JSB_CLASS_NODE,
              0,
              false,
              external_child,
              true);
      external_parent_record = external_parent_value->IsObject()
          ? decode_v8_typed_object_receiver(
                target_v8,
                external_parent_value.As<v8::Object>())
          : nullptr;
      external_child_record = external_child_value->IsObject()
          ? decode_v8_typed_object_receiver(
                target_v8,
                external_child_value.As<v8::Object>())
          : nullptr;
    }
    external_parent->add_child(external_child);
    const bool external_refreshed =
        target_arena->refresh_js_owned_node_states_at_safepoint();
    node_external_attach_refresh = external_refreshed &&
        external_child_record != nullptr &&
        external_child_record->node_attached &&
        !external_child_record->js_object.IsWeak() &&
        external_child_record->ownership ==
            V8TypedObjectOwnership::JS_OWNED_OBJECT;
    memdelete(external_parent);
    const bool external_parent_drained =
        target_arena->drain_gc_queue_at_safepoint();
    Object *external_parent_validated = nullptr;
    Object *external_child_validated = nullptr;
    node_parent_native_destroy_converged = external_parent_drained &&
        external_parent_record != nullptr &&
        external_child_record != nullptr &&
        validate_v8_typed_object(
            &external_parent_record->opaque,
            external_parent_validated) ==
            JsBradgeTypedError::JSB_OBJECT_DISPOSED &&
        validate_v8_typed_object(
            &external_child_record->opaque,
            external_child_validated) ==
            JsBradgeTypedError::JSB_OBJECT_DISPOSED &&
        ObjectDB::get_instance(uint64_t(external_parent_id)) == nullptr &&
        ObjectDB::get_instance(uint64_t(external_child_id)) == nullptr;
  }

  bool ref_notice_reordering_observed = false;
  bool ref_notice_gc_preserved = false;
  bool ref_notice_state_reconciled = false;
  bool ref_notice_final_release = false;
  Dictionary ref_notice_order_evidence;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    // Pause only this test object's script hook, before Godot takes the binding
    // mutex. Native refcounts and both Host notifications remain real.
    struct RefOrderHook {
      std::mutex mutex;
      std::condition_variable changed;
      bool armed = true;
      bool paused = false;
      bool resume = false;
      bool timed_out = false;
      bool detached = false;
    } hook;
    static const GDExtensionScriptInstanceInfo3 hook_info = []() {
      GDExtensionScriptInstanceInfo3 info{};
      info.refcount_decremented_func = [](GDExtensionScriptInstanceDataPtr data)
          -> GDExtensionBool {
        auto &state = *static_cast<RefOrderHook *>(data);
        std::unique_lock<std::mutex> lock(state.mutex);
        if (state.armed) {
          state.armed = false;
          state.paused = true;
          state.changed.notify_all();
          if (!state.changed.wait_for(lock, std::chrono::seconds(5),
                  [&]() { return state.resume; })) {
            state.timed_out = true;
          }
        }
        return 1;
      };
      info.free_func = [](GDExtensionScriptInstanceDataPtr data) {
        static_cast<RefOrderHook *>(data)->detached = true;
      };
      return info;
    }();
    RefCounted *native = memnew(RefCounted);
    const ObjectID native_id(native->get_instance_id());
    V8TypedObjectRecord *record = nullptr;
    const Dictionary before_order = target_arena->snapshot();
    {
      v8::HandleScope wrapper_scope(target_v8);
      const v8::Local<v8::Value> wrapper = materialize_v8_typed_object(
          target_v8, context, target_registry, JSB_CLASS_REFCOUNTED,
          0, false, native, true);
      if (!wrapper.IsEmpty() && wrapper->IsObject()) {
        record = decode_v8_typed_object_receiver(target_v8, wrapper.As<v8::Object>());
        wrapper.As<v8::Object>()->Set(context,
            v8::String::NewFromUtf8Literal(target_v8, "refOrderWitness"),
            v8::Integer::New(target_v8, 73129)).Check();
      }
    }
    Ref<RefCounted> old_external;
    Ref<RefCounted> new_external;
    if (record != nullptr && record->direct_ref_retained) {
      const uint64_t initial_published =
          record->ref_transition_published.load(std::memory_order_acquire);
      // Foreign acquisition intentionally stays pending: no JS roots or owner
      // safepoint are inserted before the GC that follows the reordered notices.
      std::thread initial_worker([&]() { old_external = Ref<RefCounted>(native); });
      initial_worker.join();
      const bool initially_weak_pending = old_external.is_valid() &&
          native->get_reference_count() == 2 && record->js_object.IsWeak() &&
          record->ref_transition_consumed_count == 0;
      const GDExtensionScriptInstancePtr script_instance =
          gdextension_interface::script_instance_create3(&hook_info, &hook);
      gdextension_interface::object_set_script_instance(native->_owner, script_instance);
      std::thread releasing_worker([&]() { old_external.unref(); });
      bool paused = false;
      {
        std::unique_lock<std::mutex> lock(hook.mutex);
        paused = hook.changed.wait_for(lock, std::chrono::seconds(5),
            [&]() { return hook.paused; });
      }
      const bool native_one_before_new_ref = paused && native->get_reference_count() == 1;
      if (native_one_before_new_ref) {
        std::thread acquiring_worker([&]() { new_external = Ref<RefCounted>(native); });
        acquiring_worker.join();
      }
      const uint64_t before_delayed_false =
          record->ref_transition_published.load(std::memory_order_acquire);
      {
        std::lock_guard<std::mutex> lock(hook.mutex);
        hook.resume = true;
      }
      hook.changed.notify_all();
      releasing_worker.join();
      // Both workers have left the test ScriptInstance before its data expires.
      gdextension_interface::object_set_script_instance(native->_owner, nullptr);
      const uint64_t after_delayed_false =
          record->ref_transition_published.load(std::memory_order_acquire);
      ref_notice_reordering_observed = initially_weak_pending &&
          native_one_before_new_ref && new_external.is_valid() &&
          native->get_reference_count() == 2 && !hook.timed_out && hook.detached &&
          (before_delayed_false >> 1) == (initial_published >> 1) + 2 &&
          (before_delayed_false & 1) == 1 &&
          (after_delayed_false >> 1) == (initial_published >> 1) + 3 &&
          (after_delayed_false & 1) == 0;
      ref_notice_order_evidence["initiallyWeakPending"] = initially_weak_pending;
      ref_notice_order_evidence["nativeOneBeforeNewRef"] = native_one_before_new_ref;
      ref_notice_order_evidence["beforeDelayedFalse"] = int64_t(before_delayed_false);
      ref_notice_order_evidence["afterDelayedFalse"] = int64_t(after_delayed_false);
      ref_notice_order_evidence["nativeReferenceCount"] = native->get_reference_count();
      ref_notice_order_evidence["hookTimedOut"] = hook.timed_out;
      ref_notice_order_evidence["hookDetached"] = hook.detached;
      target_v8->LowMemoryNotification();
      if (!record->js_object.IsEmpty()) {
        v8::HandleScope check_scope(target_v8);
        const v8::Local<v8::Object> preserved = record->js_object.Get(target_v8);
        v8::Local<v8::Value> witness;
        ref_notice_gc_preserved = !record->js_object.IsWeak() &&
            preserved->Get(context,
                v8::String::NewFromUtf8Literal(target_v8, "refOrderWitness"))
                .ToLocal(&witness) && witness->IsInt32() &&
            witness.As<v8::Int32>()->Value() == 73129;
      }
      const bool reconciled = target_arena->drain_gc_queue_at_safepoint();
      const Dictionary after_order = target_arena->snapshot();
      ref_notice_state_reconciled = reconciled &&
          !record->js_object.IsEmpty() && !record->js_object.IsWeak() &&
          record->ref_external_reference && native->get_reference_count() == 2 &&
          record->ref_transition_consumed_count == (after_delayed_false >> 1) &&
          int64_t(after_order.get("rejectedRefTransitionCount", -1)) ==
              int64_t(before_order.get("rejectedRefTransitionCount", -2)) &&
          int64_t(after_order.get("pendingRefTransitionCount", -1)) == 0;
      ref_notice_order_evidence["afterReconcile"] = after_order;
      new_external.unref();
      const bool demoted = target_arena->drain_gc_queue_at_safepoint() &&
          !record->js_object.IsEmpty() && record->js_object.IsWeak() &&
          !record->ref_external_reference && native->get_reference_count() == 1;
      target_v8->LowMemoryNotification();
      const bool released = target_arena->drain_gc_queue_at_safepoint();
      const Dictionary final_order = target_arena->snapshot();
      ref_notice_final_release = demoted && released &&
          ObjectDB::get_instance(uint64_t(native_id)) == nullptr &&
          int64_t(final_order.get("directRefReleaseCount", -1)) ==
              int64_t(before_order.get("directRefReleaseCount", -2)) + 1 &&
          int64_t(final_order.get("pendingRefTransitionCount", -1)) == 0 &&
          int64_t(final_order.get("pendingGcReleaseCount", -1)) == 0;
      ref_notice_order_evidence["demotedAfterRelease"] = demoted;
      ref_notice_order_evidence["final"] = final_order;
    }
  }

  Dictionary ref_notice_boundary_evidence;
  bool ref_notice_boundary_cases_passed = true;
  {
    v8::Isolate::Scope isolate_scope(target_v8);
    v8::HandleScope handle_scope(target_v8);
    const v8::Local<v8::Context> context =
        static_cast<v8::Global<v8::Context> *>(target_context)->Get(target_v8);
    v8::Context::Scope context_scope(context);
    V8RefNoticeProbe probe(target_arena);
    const auto wrap = [&](RefCounted *native) {
      v8::HandleScope wrapper_scope(target_v8);
      const v8::Local<v8::Value> value = materialize_v8_typed_object(
          target_v8, context, target_registry, JSB_CLASS_REFCOUNTED,
          0, false, native, true);
      return !value.IsEmpty() && value->IsObject()
          ? decode_v8_typed_object_receiver(target_v8, value.As<v8::Object>())
          : nullptr;
    };
    const auto acquire = [](Ref<RefCounted> &ref, RefCounted *native) {
      std::thread worker([&]() { ref = Ref<RefCounted>(native); });
      worker.join();
    };
    const auto release = [](Ref<RefCounted> &ref) {
      std::thread worker([&]() { ref.unref(); });
      worker.join();
    };
    const auto check = [&](const char *name, bool passed) {
      ref_notice_boundary_evidence[name] = passed;
      ref_notice_boundary_cases_passed = ref_notice_boundary_cases_passed && passed;
    };
    RefCounted *native = memnew(RefCounted);
    const ObjectID native_id(native->get_instance_id());
    V8TypedObjectRecord *record = wrap(native);
    Ref<RefCounted> external;
    if (record != nullptr) {
      const uint32_t generation = record->opaque.generation;
      const int64_t rejected_before = target_arena->snapshot().get(
          "rejectedRefTransitionCount", -1);
      acquire(external, native);
      probe.fail_query_once = true;
      const unsigned queries_before = probe.query_count;
      const bool failed = !probe.drain_once();
      check("queryFailurePreservesPending", failed &&
          probe.query_count == queries_before + 1 && record->direct_ref_retained &&
          record->opaque.generation == generation && native->get_reference_count() == 2 &&
          record->ref_transition_consumed_count == 0 &&
          record->queued_for_ref_transition.load(std::memory_order_acquire) &&
          !record->js_object.IsEmpty() && !record->js_object.IsWeak() &&
          int64_t(target_arena->snapshot().get("rejectedRefTransitionCount", -2)) ==
              rejected_before);
      target_v8->LowMemoryNotification();
      check("queryFailureGcPreservesWrapper", !record->js_object.IsEmpty());
      probe.fail_query_once = false;
      check("queryFailureRetries", probe.drain_once() &&
          probe.query_count == queries_before + 2 && record->ref_external_reference &&
          !record->js_object.IsEmpty() && !record->js_object.IsWeak() &&
          record->ref_transition_consumed_count == 1 &&
          !record->queued_for_ref_transition.load(std::memory_order_acquire));

      release(external); // Query sees one; a newer acquisition arrives on return.
      const uint64_t consumed_before_acquire = record->ref_transition_consumed_count;
      probe.after_query = [&](V8TypedObjectRecord *) { acquire(external, native); };
      const unsigned acquire_queries = probe.query_count;
      const bool acquire_drain = probe.drain_once();
      check("queryAcquireRaceDefers", acquire_drain &&
          probe.query_count == acquire_queries + 1 && native->get_reference_count() == 2 &&
          record->ref_transition_consumed_count == consumed_before_acquire &&
          record->queued_for_ref_transition.load(std::memory_order_acquire) &&
          !record->js_object.IsEmpty() && !record->js_object.IsWeak());
      probe.after_query = nullptr;
      check("queryAcquireRaceConverges", probe.drain_once() &&
          record->ref_external_reference && !record->js_object.IsWeak() &&
          !record->queued_for_ref_transition.load(std::memory_order_acquire));

      release(external);
      acquire(external, native); // Query sees two; a newer release arrives on return.
      const uint64_t consumed_before_release = record->ref_transition_consumed_count;
      probe.after_query = [&](V8TypedObjectRecord *) { release(external); };
      const bool release_drain = probe.drain_once();
      check("queryReleaseRaceDefers", release_drain &&
          native->get_reference_count() == 1 &&
          record->ref_transition_consumed_count == consumed_before_release &&
          record->queued_for_ref_transition.load(std::memory_order_acquire) &&
          !record->js_object.IsEmpty() && !record->js_object.IsWeak());
      probe.after_query = nullptr;
      check("queryReleaseRaceConverges", probe.drain_once() &&
          !record->ref_external_reference && record->js_object.IsWeak() &&
          !record->queued_for_ref_transition.load(std::memory_order_acquire));
      external.unref();
      (void)probe.drain_once();
      target_v8->LowMemoryNotification();
      check("queryCasesNativeReclaimed", target_arena->drain_gc_queue_at_safepoint() &&
          ObjectDB::get_instance(uint64_t(native_id)) == nullptr);
    } else {
      check("queryFixtureCreated", false);
    }

    RefCounted *attached = memnew(RefCounted);
    const ObjectID attached_id(attached->get_instance_id());
    Ref<RefCounted> attach_external;
    probe.after_attach = [&](V8TypedObjectRecord *) { acquire(attach_external, attached); };
    V8TypedObjectRecord *attached_record = wrap(attached);
    check("attachDoesNotConsumeNotice", attached_record != nullptr &&
        attached->get_reference_count() == 2 &&
        attached_record->ref_transition_consumed_count == 0 &&
        (attached_record->ref_transition_published.load(std::memory_order_acquire) >> 1) == 1 &&
        !attached_record->js_object.IsWeak());
    check("attachReconciles", probe.drain_once() && attached_record != nullptr &&
        attached_record->ref_external_reference &&
        attached_record->engine_object_host_reference_count == 2 &&
        !attached_record->queued_for_ref_transition.load(std::memory_order_acquire));
    attach_external.unref();
    (void)probe.drain_once();
    target_v8->LowMemoryNotification();
    check("attachNativeReclaimed", target_arena->drain_gc_queue_at_safepoint() &&
        ObjectDB::get_instance(uint64_t(attached_id)) == nullptr);

    RefCounted *cold = memnew(RefCounted);
    const ObjectID cold_id(cold->get_instance_id());
    V8TypedObjectRecord *cold_record = target_arena->allocate(
        JSB_CLASS_REFCOUNTED, 0, false, cold, true);
    Ref<RefCounted> cold_external;
    acquire(cold_external, cold);
    release(cold_external);
    V8TypedObjectRecord *cold_wrapped = wrap(cold);
    check("coldPendingFalseRootsWrapper", cold_record != nullptr &&
        cold_wrapped == cold_record && cold->get_reference_count() == 1 &&
        cold_record->ref_transition_consumed_count == 0 &&
        cold_record->ref_transition_published.load(std::memory_order_acquire) == 4 &&
        !cold_record->js_object.IsWeak());
    check("coldPendingConverges", probe.drain_once() && cold_record != nullptr &&
        !cold_record->ref_external_reference && cold_record->js_object.IsWeak());
    target_v8->LowMemoryNotification();
    check("coldNativeReclaimed", target_arena->drain_gc_queue_at_safepoint() &&
        ObjectDB::get_instance(uint64_t(cold_id)) == nullptr);

    Ref<RefCounted> constructed_external;
    RefCounted *constructed_native = nullptr;
    probe.after_construct = [&](JsBradgeEngineObjectV1 object) {
      const uint64_t id = gdextension_interface::object_get_instance_id(object);
      constructed_native = Object::cast_to<RefCounted>(ObjectDB::get_instance(id));
      if (constructed_native != nullptr) acquire(constructed_external, constructed_native);
    };
    V8TypedObjectRecord *constructed_record = target_arena->construct_typed_object(
        target_arena->own_constructor_data(JSB_CLASS_REFCOUNTED, "RefCounted"));
    const ObjectID constructed_id = constructed_record != nullptr
        ? constructed_record->opaque.object_id : ObjectID();
    check("constructorPreservesNotice", constructed_record != nullptr &&
        constructed_external.is_valid() && constructed_native->get_reference_count() == 2 &&
        constructed_record->ref_transition_consumed_count == 0 &&
        (constructed_record->ref_transition_published.load(std::memory_order_acquire) >> 1) == 1 &&
        constructed_record->queued_for_ref_transition.load(std::memory_order_acquire));
    if (constructed_record != nullptr && constructed_native != nullptr) {
      // The constructor already owns the native retain and identity record.
      // Match production constructor binding, not a second JS-owned allocation.
      v8::HandleScope constructed_scope(target_v8);
      const auto wrapper = materialize_v8_typed_record(
          target_v8, context, constructed_record);
      check("constructorBindsSingleRetain", !wrapper.IsEmpty() && wrapper->IsObject() &&
          constructed_native->get_reference_count() == 2);
    }
    check("constructorReconciles", probe.drain_once() && constructed_record != nullptr &&
        constructed_record->ref_external_reference &&
        !constructed_record->js_object.IsEmpty() && !constructed_record->js_object.IsWeak());
    constructed_external.unref();
    (void)probe.drain_once();
    target_v8->LowMemoryNotification();
    check("constructorNativeReclaimed", target_arena->drain_gc_queue_at_safepoint() &&
        uint64_t(constructed_id) != 0 && ObjectDB::get_instance(uint64_t(constructed_id)) == nullptr);
    ref_notice_boundary_evidence["queryCount"] = probe.query_count;
  }

  const Dictionary after = target_arena->snapshot();
  const bool object_host_backend_active =
      String(after.get("lifetimeBackend", "")) ==
          "engine-object-host-v1" &&
      bool(after.get("engineObjectHostSessionOpen", false));
  const bool no_ref_transition_escaped =
      int64_t(after.get("rejectedRefTransitionCount", -1)) == 0;
  const Dictionary native_kernel_self_test = jsbradge_native_method_kernel_self_test();
  const bool ok = target_identity_same && target_lookup_same &&
      bool(Variant(native_kernel_self_test.get("ok", false))) &&
      bool(Variant(validation_phase_self_test.get("ok", false))) &&
      bool(Variant(trusted_call_boundary_self_test.get("ok", false))) &&
      bool(Variant(string_input_self_test.get("ok", false))) &&
      target_wrapper_strong && cross_session_identity_isolated &&
      one_target_wrapper_created && host_live_once_per_session &&
      native_free_queued_for_both &&
      native_free_identity_erased_before_drain &&
      identity_publication_failure_transactional &&
      native_ref_return_failure_released &&
      external_native_free_converged && js_owned_destroyed_once &&
      explicit_destroy_used_host_callback &&
      generated_return_explicit_free_committed && object_host_backend_active &&
      no_ref_transition_escaped && refcounted_initially_weak &&
      refcounted_strong_before_drain && refcounted_bookkeeping_deferred &&
      refcounted_demotion_deferred &&
      refcounted_strong_after_reference &&
      refcounted_weak_after_dereference &&
      refcounted_final_release_confirmed &&
      ref_gc_before_late_reference && ref_late_reference_released_once &&
      ref_late_reference_cold_identity && ref_late_reference_final_release &&
      ref_retirement_cases_passed && ref_notice_reordering_observed &&
      ref_notice_gc_preserved && ref_notice_state_reconciled &&
      ref_notice_final_release && ref_notice_boundary_cases_passed &&
      refcounted_explicit_free_rejected && node_initially_weak &&
      node_strong_after_attach && node_attached_gc_preserved_identity &&
      node_attached_explicit_free_committed && node_ownership_stable &&
      node_weak_after_detach && node_detached_gc_destroyed &&
      node_external_attach_refresh && node_parent_native_destroy_converged &&
      int64_t(after.get("jsOwnedNodeCount", -1)) == 0 &&
      int64_t(after.get("nodeStateQueryFailureCount", -1)) == 0 &&
      int64_t(after.get("engineObjectHostLiveBindingCount", -1)) == 0 &&
      string_name_cache_same_handle_hit &&
      string_name_cache_hash_collision_safe &&
      string_name_cache_lru_bounded &&
      string_name_cache_clear_zero_residual;
  report["ok"] = ok;
  report["errorCode"] = ok ? "" : "JSB_ENGINE_OBJECT_HOST_ARENA_FAILED";
  report["lifetimeBackend"] = after.get("lifetimeBackend", "");
  report["targetIdentitySame"] = target_identity_same;
  report["targetLookupSame"] = target_lookup_same;
  report["targetWrapperStrong"] = target_wrapper_strong;
  report["crossSessionIdentityIsolated"] = cross_session_identity_isolated;
  report["stringNameCacheSameHandleHit"] =
      string_name_cache_same_handle_hit;
  report["stringNameCacheHashCollisionSafe"] =
      string_name_cache_hash_collision_safe;
  report["stringNameCacheLruBounded"] = string_name_cache_lru_bounded;
  report["stringNameCacheClearZeroResidual"] =
      string_name_cache_clear_zero_residual;
  report["oneTargetWrapperCreated"] = one_target_wrapper_created;
  report["objectHostBackendActive"] = object_host_backend_active;
  report["hostLiveOncePerSession"] = host_live_once_per_session;
  report["nativeFreeQueuedForBoth"] = native_free_queued_for_both;
  report["nativeFreeIdentityErasedBeforeDrain"] = native_free_identity_erased_before_drain;
  report["identityPublicationFailureTransactional"] = identity_publication_failure_transactional;
  report["nativeRefReturnFailureReleased"] = native_ref_return_failure_released;
  report["nativeKernelSelfTest"] = native_kernel_self_test;
  report["validationPhaseSelfTest"] = validation_phase_self_test;
  report["trustedCallBoundarySelfTest"] = trusted_call_boundary_self_test;
  report["stringInputSelfTest"] = string_input_self_test;
#if JSBRADGE_NATIVE_CALL_SPEED
  report["methodEntryViewSizeBytes"] = int64_t(sizeof(V8NativeMethodEntryView));
#else
  report["methodEntryViewSizeBytes"] = 0;
#endif
  report["externalNativeFreeConverged"] = external_native_free_converged;
  report["jsOwnedDestroyedOnce"] = js_owned_destroyed_once;
  report["explicitDestroyUsedHostCallback"] = explicit_destroy_used_host_callback;
  report["generatedReturnExplicitFreeCommitted"] =
      generated_return_explicit_free_committed;
  report["noRefTransitionEscaped"] = no_ref_transition_escaped;
  report["refcountedInitiallyWeak"] = refcounted_initially_weak;
  report["refcountedStrongBeforeDrain"] = refcounted_strong_before_drain;
  report["refcountedBookkeepingDeferred"] = refcounted_bookkeeping_deferred;
  report["refcountedDemotionDeferred"] = refcounted_demotion_deferred;
  report["refGcBeforeLateReference"] = ref_gc_before_late_reference;
  report["refLateReferenceReleasedOnce"] = ref_late_reference_released_once;
  report["refLateReferenceColdIdentity"] = ref_late_reference_cold_identity;
  report["refLateReferenceFinalRelease"] = ref_late_reference_final_release;
  report["refRetirementCasesPassed"] = ref_retirement_cases_passed;
  report["refRetirementEvidence"] = ref_retirement_evidence;
  report["refNoticeReorderingObserved"] = ref_notice_reordering_observed;
  report["refNoticeGcPreserved"] = ref_notice_gc_preserved;
  report["refNoticeStateReconciled"] = ref_notice_state_reconciled;
  report["refNoticeFinalRelease"] = ref_notice_final_release;
  report["refNoticeOrderEvidence"] = ref_notice_order_evidence;
  report["refNoticeBoundaryCasesPassed"] = ref_notice_boundary_cases_passed;
  report["refNoticeBoundaryEvidence"] = ref_notice_boundary_evidence;
  report["refcountedStrongAfterReference"] =
      refcounted_strong_after_reference;
  report["refcountedWeakAfterDereference"] =
      refcounted_weak_after_dereference;
  report["refcountedFinalReleaseConfirmed"] =
      refcounted_final_release_confirmed;
  report["refcountedExplicitFreeRejected"] =
      refcounted_explicit_free_rejected;
  report["nodeInitiallyWeak"] = node_initially_weak;
  report["nodeStrongAfterAttach"] = node_strong_after_attach;
  report["nodeAttachedGcPreservedIdentity"] =
      node_attached_gc_preserved_identity;
  report["nodeAttachedExplicitFreeCommitted"] =
      node_attached_explicit_free_committed;
  report["nodeOwnershipStable"] = node_ownership_stable;
  report["nodeWeakAfterDetach"] = node_weak_after_detach;
  report["nodeDetachedGcDestroyed"] = node_detached_gc_destroyed;
  report["nodeDetachedGcEvidence"] = node_detached_gc_evidence;
  report["nodeExternalAttachRefresh"] = node_external_attach_refresh;
  report["nodeParentNativeDestroyConverged"] =
      node_parent_native_destroy_converged;
  report["before"] = before;
  report["after"] = after;
  return report;
#else
  (void)target_isolate;
  (void)target_context;
  (void)target_registry;
  (void)target_arena;
  (void)other_isolate;
  (void)other_context;
  (void)other_registry;
  (void)other_arena;
  report["ok"] = false;
  report["errorCode"] = "JSB_V8_BACKEND_UNAVAILABLE";
#endif
  return report;
}

#endif

bool register_typed_godot_bindings(
    void *isolate,
    void *context,
    JsBradgeTypedBindingRegistry *registry,
    V8NativeVariantWrapperState *native_variant_wrapper_state,
    V8TypedObjectArena *typed_object_arena,
    String *out_diagnostic) {
#if defined(JSBRADGE_WITH_V8)
  if (out_diagnostic != nullptr) *out_diagnostic = String();
  if (isolate == nullptr || context == nullptr || registry == nullptr ||
      native_variant_wrapper_state == nullptr || typed_object_arena == nullptr) {
    if (out_diagnostic != nullptr) *out_diagnostic = "stage=validate_arguments; exception=invalid registration input";
    return false;
  }

  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = *static_cast<v8::Local<v8::Context> *>(context);
  v8::Context::Scope context_scope(local_context);
  v8::TryCatch registration_try_catch(v8_isolate);
  String registration_stage = "start_session";
  const auto fail_registration = [&]() {
    String exception_text = "none";
    if (registration_try_catch.HasCaught()) {
      exception_text = v8_value_to_godot(v8_isolate, registration_try_catch.Exception());
      if (exception_text.is_empty()) exception_text = "unknown V8 exception";
      registration_try_catch.Reset();
    }
    if (out_diagnostic != nullptr) {
      *out_diagnostic = String("stage=") + registration_stage +
          String("; exception=") + exception_text;
    }
    teardown_v8_typed_object_arena(typed_object_arena);
    uninstall_v8_native_container_factory(
        native_variant_wrapper_state,
        v8_isolate,
        local_context);
    return false;
  };
  if (!typed_object_arena->start_session(
          registry,
          native_variant_wrapper_state)) {
    return fail_registration();
  }
  typed_object_arena->set_signal_lifecycle_hook(
      dispatch_v8_direct_signal_lifecycle,
      registry);
  ensure_generated_bindings_registered(registry);
  registration_stage = "typed_array_intrinsics";
  if (!ensure_v8_typed_array_intrinsics(v8_isolate, local_context)) {
    return fail_registration();
  }

  registration_stage = "namespace_template";
  v8::Local<v8::ObjectTemplate> namespace_template;
  if (!create_v8_typed_namespace_template(v8_isolate).ToLocal(&namespace_template)) {
    return fail_registration();
  }

  v8::Local<v8::Object> typed_namespace;
  registration_stage = "namespace_instance";
  if (!namespace_template->NewInstance(local_context).ToLocal(&typed_namespace)) {
    return fail_registration();
  }
  V8TypedObjectRecord *namespace_record = typed_object_arena->allocate(
      0,
      0,
      false,
      nullptr,
      false);
  registration_stage = "namespace_record";
  if (namespace_record == nullptr) return fail_registration();
  V8TypedGodotObjectOpaque *opaque = &namespace_record->opaque;
  registration_stage = "namespace_bind";
  if (!write_v8_typed_object_token(v8_isolate, typed_namespace, namespace_record) ||
      !watch_v8_typed_object(v8_isolate, opaque, typed_namespace) ||
      !typed_namespace
           ->Set(
               local_context,
               make_v8_ascii_string(v8_isolate, "directNativeObjectInstances"),
               v8::Boolean::New(v8_isolate, true))
           .FromMaybe(false)) {
    return fail_registration();
  }
  V8GeneratedClassRegistrationContext class_registration;
  class_registration.isolate = v8_isolate;
  class_registration.context = local_context;
  class_registration.namespace_object = typed_namespace;
  class_registration.registry = registry;
  registration_stage = "generated_constructors";
  visit_generated_godot_typed_classes(register_v8_generated_class_constructor, &class_registration);
  if (!class_registration.success) {
    return fail_registration();
  }
  registration_stage = "define_typed_global";
  if (!local_context->Global()
           ->DefineOwnProperty(
               local_context,
               make_v8_string(v8_isolate, "__jsbradgeTypedGodot"),
               typed_namespace,
               v8::DontEnum)
           .FromMaybe(false)) {
    return fail_registration();
  }
  return true;
#else
  (void)isolate;
  (void)context;
  (void)native_variant_wrapper_state;
  (void)typed_object_arena;
  if (out_diagnostic != nullptr) *out_diagnostic = "stage=backend; exception=V8 backend unavailable";
  return false;
#endif
}

#if JSBRADGE_ENABLE_TEST_PROBES || defined(DEBUG_ENABLED)
#if defined(JSBRADGE_WITH_V8)
bool rebind_v8_typed_session_for_probe(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    V8NativeVariantWrapperState *native_variant_wrapper_state,
    V8TypedObjectArena *typed_object_arena,
    String *out_diagnostic) {
  return register_typed_godot_bindings(
      isolate,
      &context,
      registry,
      native_variant_wrapper_state,
      typed_object_arena,
      out_diagnostic);
}
#endif

Dictionary run_v8_typed_binding_registration_failure_probe(
    void *target_isolate,
    JsBradgeTypedBindingRegistry *target_registry) {
  Dictionary report;
  report["typedRegistrationFailureReturnsFalse"] = false;
  report["typedRegistrationFailurePreservesStaleGlobal"] = false;
  report["typedRegistrationFailureArenaZeroResidual"] = false;
  report["typedRegistrationFailureDeactivatesFactory"] = false;
#if defined(JSBRADGE_WITH_V8)
  if (target_isolate == nullptr || target_registry == nullptr) {
    report["ok"] = false;
    return report;
  }
  v8::Isolate *isolate = static_cast<v8::Isolate *>(target_isolate);
  V8TypedObjectArena *original_arena = V8TypedObjectArena::from_isolate(isolate);
  V8NativeVariantWrapperState *state =
      create_v8_native_variant_wrapper_state(isolate, target_registry);
  V8TypedObjectArena *arena = create_v8_typed_object_arena(isolate, target_registry);
  v8::Local<v8::Context> context = v8::Context::New(isolate);
  bool registration_failed = false;
  bool stale_global_preserved = false;
  bool arena_zero_residual = false;
  bool factory_deactivated = false;
  bool registration_failure_diagnostic_has_stage = false;
  bool registration_failure_diagnostic_has_exception = false;
  bool registration_failure_clears_pending_exception = false;
  if (state != nullptr && arena != nullptr && !context.IsEmpty()) {
    v8::Context::Scope context_scope(context);
    const v8::Local<v8::String> factory_name =
        make_v8_ascii_string(isolate, "__jsbradgeNativeContainerFactoriesV2");
    const v8::Local<v8::String> typed_name =
        make_v8_ascii_string(isolate, "__jsbradgeTypedGodot");
    v8::Local<v8::Object> stale_global = v8::Object::New(isolate);
    const bool stale_locked = context->Global()
        ->DefineOwnProperty(
            context,
            typed_name,
            stale_global,
            static_cast<v8::PropertyAttribute>(
                v8::ReadOnly | v8::DontDelete | v8::DontEnum))
        .FromMaybe(false);
    const bool factory_installed = stale_locked &&
        install_v8_native_container_factory(state, isolate, context);
    v8::Local<v8::Value> factory_registry;
    v8::Local<v8::Value> array_factory;
    const bool factory_captured = factory_installed &&
        context->Global()->Get(context, factory_name).ToLocal(&factory_registry) &&
        factory_registry->IsObject() &&
        factory_registry.As<v8::Object>()
            ->Get(context, make_v8_ascii_string(isolate, "Array"))
            .ToLocal(&array_factory) &&
        array_factory->IsFunction();
    String registration_diagnostic;
    registration_failed = factory_captured &&
        !register_typed_godot_bindings(
            isolate,
            &context,
            target_registry,
            state,
            arena,
            &registration_diagnostic);
    registration_failure_diagnostic_has_stage = registration_failed &&
        registration_diagnostic.contains("stage=define_typed_global");
    registration_failure_diagnostic_has_exception = registration_failed &&
        registration_diagnostic.contains("exception=") &&
        !registration_diagnostic.ends_with("exception=");
    registration_failure_clears_pending_exception = registration_failed &&
        !isolate->HasPendingException();
    v8::Local<v8::Value> installed_typed_global;
    stale_global_preserved = registration_failed &&
        context->Global()
            ->Get(context, typed_name)
            .ToLocal(&installed_typed_global) &&
        installed_typed_global->StrictEquals(stale_global);
    const Dictionary arena_snapshot = arena->snapshot();
    arena_zero_residual = registration_failed &&
        bool(Variant(arena_snapshot.get("disposed", false))) &&
        int64_t(arena_snapshot.get("activeRecordCount", -1)) == 0 &&
        int64_t(arena_snapshot.get("pendingGcReleaseCount", -1)) == 0;
    if (registration_failed) {
      v8::TryCatch inactive_try_catch(isolate);
      v8::Local<v8::Object> unexpected_instance;
      factory_deactivated =
          !array_factory.As<v8::Function>()
               ->NewInstance(context)
               .ToLocal(&unexpected_instance) &&
          inactive_try_catch.HasCaught();
      if (factory_deactivated) {
        v8::String::Utf8Value message(isolate, inactive_try_catch.Exception());
        factory_deactivated = *message != nullptr &&
            std::string(*message).find("JSB_RUNTIME_MISMATCH") !=
                std::string::npos;
      }
      inactive_try_catch.Reset();
    }
  }
  if (arena != nullptr) destroy_v8_typed_object_arena(arena);
  dispose_v8_native_variant_wrapper_state(state);
  isolate->SetData(0, original_arena);
#if JSBRADGE_ENABLE_TEST_PROBES
  bool callback_registration_recovery_success = true;
  const auto run_callback_failure_scenario = [&](int fault_kind) {
    V8NativeVariantWrapperState *fault_state =
        create_v8_native_variant_wrapper_state(isolate, target_registry);
    V8TypedObjectArena *fault_arena =
        create_v8_typed_object_arena(isolate, target_registry);
    v8::Local<v8::Context> fault_context = v8::Context::New(isolate);
    bool transactional = false;
    bool recovery = false;
    if (fault_state != nullptr && fault_arena != nullptr && !fault_context.IsEmpty()) {
      v8::Context::Scope fault_context_scope(fault_context);
      switch (fault_kind) {
        case 1:
          fault_arena->fail_next_callback_slot_allocation_for_test();
          break;
        case 2:
          fault_arena->fail_next_callback_membership_insert_for_test();
          break;
        case 3:
          fault_arena->fail_next_callback_data_template_for_test();
          break;
        case 4:
          fault_arena->fail_next_callback_data_object_for_test();
          break;
        case 5:
          fault_arena->fail_callback_data_at_for_test(12);
          break;
        default:
          break;
      }
      String fault_diagnostic;
      const bool registration_result = register_typed_godot_bindings(
          isolate,
          &fault_context,
          target_registry,
          fault_state,
          fault_arena,
          &fault_diagnostic);
      const v8::Local<v8::String> typed_name =
          make_v8_ascii_string(isolate, "__jsbradgeTypedGodot");
      const bool no_partial_global =
          !fault_context->Global()->Has(fault_context, typed_name).FromMaybe(true);
      const Dictionary failed_snapshot = fault_arena->snapshot();
      const int64_t failed_slot_count =
          int64_t(failed_snapshot.get("callbackSlotCount", -1));
      transactional = !registration_result && no_partial_global &&
          bool(Variant(failed_snapshot.get("disposed", false))) &&
          int64_t(failed_snapshot.get("activeRecordCount", -1)) == 0 &&
          int64_t(failed_snapshot.get("callbackSlotActiveCount", -1)) == 0 &&
          int64_t(failed_snapshot.get("callbackSlotTombstoneCount", -2)) ==
              failed_slot_count &&
          fault_diagnostic.contains("stage=") &&
          fault_diagnostic.contains("JSB_CALLBACK_DATA_ALLOCATION_FAILED") &&
          !isolate->HasPendingException();

      String recovery_diagnostic;
      const bool recovery_registered = register_typed_godot_bindings(
          isolate,
          &fault_context,
          target_registry,
          fault_state,
          fault_arena,
          &recovery_diagnostic);
      v8::Local<v8::Value> recovered_namespace;
      v8::Local<v8::Value> recovered_constructor;
      v8::Local<v8::Object> recovered_instance;
      v8::Local<v8::Value> recovered_prototype;
      v8::Local<v8::Value> recovered_method;
      v8::Local<v8::Value> recovered_signal;
      v8::Local<v8::Value> recovered_descriptor;
      v8::Local<v8::Value> recovered_singleton;
      v8::Local<v8::Value> recovered_builtin;
      recovery = recovery_registered &&
          fault_context->Global()
              ->Get(fault_context, typed_name)
              .ToLocal(&recovered_namespace) &&
          recovered_namespace->IsObject() &&
          recovered_namespace.As<v8::Object>()
              ->Get(
                  fault_context,
                  make_v8_ascii_string(isolate, "Node3D"))
              .ToLocal(&recovered_constructor) &&
          recovered_constructor->IsFunction() &&
          recovered_constructor.As<v8::Function>()
              ->NewInstance(fault_context)
              .ToLocal(&recovered_instance) &&
          recovered_constructor.As<v8::Function>()
              ->Get(
                  fault_context,
                  make_v8_ascii_string(isolate, "prototype"))
              .ToLocal(&recovered_prototype) &&
          recovered_prototype->IsObject() &&
          recovered_prototype.As<v8::Object>()
              ->Get(
                  fault_context,
                  make_v8_ascii_string(isolate, "getInstanceId"))
              .ToLocal(&recovered_method) &&
          recovered_method->IsFunction() &&
          recovered_prototype.As<v8::Object>()
              ->Get(
                  fault_context,
                  make_v8_ascii_string(isolate, "connectReady"))
              .ToLocal(&recovered_signal) &&
          recovered_signal->IsFunction() &&
          recovered_prototype.As<v8::Object>()
              ->GetOwnPropertyDescriptor(
                  fault_context,
                  make_v8_ascii_string(isolate, "position"))
              .ToLocal(&recovered_descriptor) &&
          recovered_descriptor->IsObject() &&
          recovered_namespace.As<v8::Object>()
              ->Get(
                  fault_context,
                  make_v8_ascii_string(isolate, "callSingletonTypedMethod"))
              .ToLocal(&recovered_singleton) &&
          recovered_singleton->IsFunction() &&
          recovered_namespace.As<v8::Object>()
              ->Get(
                  fault_context,
                  make_v8_ascii_string(isolate, "callBuiltinMethod"))
              .ToLocal(&recovered_builtin) &&
          recovered_builtin->IsFunction() &&
          !isolate->HasPendingException();
      if (!recovered_instance.IsEmpty()) {
        V8TypedObjectRecord *recovered_record =
            decode_v8_typed_object_receiver(isolate, recovered_instance);
        clear_v8_typed_object_token(isolate, recovered_instance);
        if (recovered_record != nullptr) fault_arena->dispose(recovered_record);
      }
    }
    if (fault_arena != nullptr) destroy_v8_typed_object_arena(fault_arena);
    dispose_v8_native_variant_wrapper_state(fault_state);
    isolate->SetData(0, original_arena);
    callback_registration_recovery_success =
        callback_registration_recovery_success && recovery;
    return transactional;
  };
  const bool callback_slot_allocation_failure_transactional =
      run_callback_failure_scenario(1);
  const bool callback_slot_membership_failure_transactional =
      run_callback_failure_scenario(2);
  const bool callback_data_template_failure_transactional =
      run_callback_failure_scenario(3);
  const bool callback_data_object_failure_transactional =
      run_callback_failure_scenario(4);
  const bool callback_data_nth_failure_transactional =
      run_callback_failure_scenario(5);
  report["callbackSlotAllocationFailureTransactional"] =
      callback_slot_allocation_failure_transactional;
  report["callbackSlotMembershipFailureTransactional"] =
      callback_slot_membership_failure_transactional;
  report["callbackDataTemplateFailureTransactional"] =
      callback_data_template_failure_transactional;
  report["callbackDataObjectFailureTransactional"] =
      callback_data_object_failure_transactional;
  report["callbackDataNthFailureTransactional"] =
      callback_data_nth_failure_transactional;
  report["callbackRegistrationRecoverySuccess"] =
      callback_registration_recovery_success;
#endif
  report["typedRegistrationFailureReturnsFalse"] = registration_failed;
  report["typedRegistrationFailurePreservesStaleGlobal"] =
      stale_global_preserved;
  report["typedRegistrationFailureArenaZeroResidual"] = arena_zero_residual;
  report["typedRegistrationFailureDeactivatesFactory"] = factory_deactivated;
  report["registrationFailureDiagnosticHasStage"] = registration_failure_diagnostic_has_stage;
  report["registrationFailureDiagnosticHasException"] = registration_failure_diagnostic_has_exception;
  report["registrationFailureClearsPendingException"] = registration_failure_clears_pending_exception;
  report["ok"] = registration_failed && stale_global_preserved &&
      arena_zero_residual && factory_deactivated &&
      registration_failure_diagnostic_has_stage &&
      registration_failure_diagnostic_has_exception &&
      registration_failure_clears_pending_exception
#if JSBRADGE_ENABLE_TEST_PROBES
      && callback_slot_allocation_failure_transactional
      && callback_slot_membership_failure_transactional
      && callback_data_template_failure_transactional
      && callback_data_object_failure_transactional
      && callback_data_nth_failure_transactional
      && callback_registration_recovery_success
#endif
      ;
#else
  (void)target_isolate;
  (void)target_registry;
  report["ok"] = false;
#endif
  return report;
}
#endif

bool dispose_v8_typed_godot_bindings(
    JsBradgeTypedBindingRegistry *registry,
    V8TypedObjectArena *typed_object_arena) {
#if defined(JSBRADGE_WITH_V8)
  if (typed_object_arena != nullptr && !typed_object_arena->is_owner_thread()) {
    return false;
  }
  if (!disconnect_v8_direct_signal_connections(typed_object_arena)) return false;
  if (registry != nullptr && !dispose_v8_function_callables(registry)) return false;
  return teardown_v8_typed_object_arena(typed_object_arena);
#else
  (void)registry;
  (void)typed_object_arena;
  return true;
#endif
}

} // namespace godot
