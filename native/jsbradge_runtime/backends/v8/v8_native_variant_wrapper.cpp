#include "v8_native_variant_wrapper.h"
#include "v8_native_variant_container_methods.h"
#include "../../core/jsbradge_bundle_crypto.h"

#if defined(JSBRADGE_WITH_V8)

#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <new>
#include <string>
#include <utility>
#include <vector>

#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/signal.hpp>

namespace godot {

namespace {

char v8_native_variant_disposed_lifetime_sentinel = 0;

void *v8_native_variant_disposed_lifetime_tag() {
  return &v8_native_variant_disposed_lifetime_sentinel;
}

v8::Local<v8::String> make_v8_native_variant_string(
    v8::Isolate *isolate,
    const char *value) {
  return v8::String::NewFromUtf8(
      isolate,
      value,
      v8::NewStringType::kNormal).ToLocalChecked();
}

v8::Local<v8::String> make_v8_native_container_factory_prop_key(v8::Isolate *isolate) {
  JSB_SCOPED_OBF_STR(k_key, "__jsbradgeNativeContainerFactoriesV2", 0x52a2b301u);
  return make_v8_native_variant_string(isolate, k_key.c_str());
}

v8::Local<v8::String> make_v8_native_container_initializer_prop_key(v8::Isolate *isolate) {
  JSB_SCOPED_OBF_STR(k_key, "__jsbradgeNativeContainerInitializersV2", 0x52a2b302u);
  return make_v8_native_variant_string(isolate, k_key.c_str());
}

v8::Local<v8::String> make_v8_native_variant_prototype_marker_key(v8::Isolate *isolate) {
  JSB_SCOPED_OBF_STR(k_key, "__jsbradgeNativeVariantPrototypeV2", 0x52a2b303u);
  return make_v8_native_variant_string(isolate, k_key.c_str());
}

void throw_v8_native_variant_error(
    v8::Isolate *isolate,
    const char *code,
    const char *message) {
  const std::string text =
      std::string("JSB_TYPED_BINDING_CALLBACK_FAILED:") + code + ":" + message;
  isolate->ThrowException(v8::Exception::TypeError(
      make_v8_native_variant_string(isolate, text.c_str())));
}

struct NativeBuiltinTypeEntry {
  Variant::Type type;
  const char *name;
  bool requires_initializer;
  bool has_container_helpers;
};

constexpr std::array<NativeBuiltinTypeEntry, 16> NATIVE_BUILTIN_TYPES = {{
  { Variant::NODE_PATH, "NodePath", false, false },
  { Variant::RID, "RID", false, false },
  { Variant::CALLABLE, "Callable", false, false },
  { Variant::SIGNAL, "Signal", false, false },
  { Variant::ARRAY, "Array", true, true },
  { Variant::DICTIONARY, "Dictionary", true, true },
  { Variant::PACKED_BYTE_ARRAY, "PackedByteArray", true, true },
  { Variant::PACKED_INT32_ARRAY, "PackedInt32Array", true, true },
  { Variant::PACKED_INT64_ARRAY, "PackedInt64Array", true, true },
  { Variant::PACKED_FLOAT32_ARRAY, "PackedFloat32Array", true, true },
  { Variant::PACKED_FLOAT64_ARRAY, "PackedFloat64Array", true, true },
  { Variant::PACKED_STRING_ARRAY, "PackedStringArray", true, true },
  { Variant::PACKED_VECTOR2_ARRAY, "PackedVector2Array", true, true },
  { Variant::PACKED_VECTOR3_ARRAY, "PackedVector3Array", true, true },
  { Variant::PACKED_VECTOR4_ARRAY, "PackedVector4Array", true, true },
  { Variant::PACKED_COLOR_ARRAY, "PackedColorArray", true, true },
}};

Variant make_empty_native_builtin(Variant::Type type) {
  switch (type) {
    case Variant::NODE_PATH: return NodePath();
    case Variant::RID: return RID();
    case Variant::CALLABLE: return Callable();
    case Variant::SIGNAL: return Signal();
    case Variant::ARRAY: return Array();
    case Variant::DICTIONARY: return Dictionary();
    case Variant::PACKED_BYTE_ARRAY: return PackedByteArray();
    case Variant::PACKED_INT32_ARRAY: return PackedInt32Array();
    case Variant::PACKED_INT64_ARRAY: return PackedInt64Array();
    case Variant::PACKED_FLOAT32_ARRAY: return PackedFloat32Array();
    case Variant::PACKED_FLOAT64_ARRAY: return PackedFloat64Array();
    case Variant::PACKED_STRING_ARRAY: return PackedStringArray();
    case Variant::PACKED_VECTOR2_ARRAY: return PackedVector2Array();
    case Variant::PACKED_VECTOR3_ARRAY: return PackedVector3Array();
    case Variant::PACKED_VECTOR4_ARRAY: return PackedVector4Array();
    case Variant::PACKED_COLOR_ARRAY: return PackedColorArray();
    default: return Variant();
  }
}

#ifdef DEBUG_ENABLED
int64_t snapshot_count(const Dictionary &snapshot, const char *key) {
  return int64_t(snapshot.get(key, -1));
}

bool snapshot_has_no_reserved_records(const Dictionary &snapshot) {
  return snapshot_count(snapshot, "activeRecordCount") == 0 &&
      snapshot_count(snapshot, "pendingGcReleaseCount") == 0 &&
      snapshot_count(snapshot, "awaitingGcReleaseCount") == 0 &&
      snapshot_count(snapshot, "reservedRecordCount") == 0 &&
      snapshot_count(snapshot, "outstandingBackingStoreCount") == 0;
}

bool exception_has_code(v8::Isolate *isolate, v8::TryCatch &try_catch, const char *code) {
  if (!try_catch.HasCaught()) return false;
  v8::String::Utf8Value text(isolate, try_catch.Exception());
  return *text != nullptr && std::string(*text).find(code) != std::string::npos;
}

bool call_wrapper_dispose(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *expected_error = nullptr) {
  v8::TryCatch try_catch(isolate);
  v8::Local<v8::Value> method_value;
  if (!object->Get(
          context,
          make_v8_native_variant_string(isolate, "dispose")).ToLocal(&method_value) ||
      !method_value->IsFunction()) {
    return false;
  }
  v8::MaybeLocal<v8::Value> result =
      method_value.As<v8::Function>()->Call(context, object, 0, nullptr);
  if (expected_error == nullptr) {
    return !result.IsEmpty() && !try_catch.HasCaught();
  }
  return result.IsEmpty() && exception_has_code(isolate, try_catch, expected_error);
}

void v8_probe_array_initializer(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (args.Length() != 2 || !args[0]->IsObject()) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Probe initializer requires a wrapper and one value.");
    return;
  }
  v8::Local<v8::Object> wrapper = args[0].As<v8::Object>();
  v8::Local<v8::Value> push_value;
  if (!wrapper
           ->Get(
               context,
               make_v8_native_variant_string(isolate, "push"))
           .ToLocal(&push_value) ||
      !push_value->IsFunction()) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_METHOD_NOT_BOUND",
        "Probe initializer could not resolve wrapper.push.");
    return;
  }
  v8::Local<v8::Value> push_args[] = {args[1]};
  v8::Local<v8::Value> ignored;
  if (!push_value.As<v8::Function>()
           ->Call(context, wrapper, 1, push_args)
           .ToLocal(&ignored)) {
    return;
  }
  args.GetReturnValue().Set(v8::Undefined(isolate));
}

bool force_v8_native_variant_gc(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry) {
  for (int attempt = 0; attempt < 8; attempt += 1) {
    isolate->LowMemoryNotification();
    isolate->PerformMicrotaskCheckpoint();
    if (registry->native_variant_safepoint() != JSB_NATIVE_VARIANT_OK) return false;
    if (snapshot_has_no_reserved_records(registry->native_variants().snapshot())) {
      return true;
    }
  }
  return false;
}

bool wrapper_has_no_public_lifetime_property(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object) {
  v8::Local<v8::Array> own_keys;
  if (!object->GetOwnPropertyNames(
          context,
          v8::ALL_PROPERTIES,
          v8::KeyConversionMode::kKeepNumbers).ToLocal(&own_keys)) {
    return false;
  }
  for (uint32_t index = 0; index < own_keys->Length(); index += 1) {
    v8::Local<v8::Value> key;
    if (!own_keys->Get(context, index).ToLocal(&key)) return false;
    if (key->IsSymbol()) return false;
    if (key->IsString()) {
      v8::String::Utf8Value name(isolate, key);
      if (*name != nullptr && std::string(*name) == "handle") return false;
    }
    v8::Local<v8::Value> property;
    if (object->Get(context, key).ToLocal(&property) && property->IsArrayBuffer()) {
      return false;
    }
  }

  v8::Local<v8::Array> enumerable_keys;
  if (!object->GetPropertyNames(context).ToLocal(&enumerable_keys)) return false;
  for (uint32_t index = 0; index < enumerable_keys->Length(); index += 1) {
    v8::Local<v8::Value> key;
    if (!enumerable_keys->Get(context, index).ToLocal(&key)) return false;
    if (key->IsSymbol()) return false;
  }
  return true;
}
#endif

} // namespace

struct V8NativeContainerFactoryBinding {
  V8NativeVariantWrapperState *state = nullptr;
  Variant::Type type = Variant::NIL;
  const char *name = nullptr;
  bool requires_initializer = false;
  bool has_container_helpers = false;
};

struct V8NativeVariantLifetimeToken {
  V8NativeVariantWrapperState *state = nullptr;
  JsBradgeNativeVariantRecord *record = nullptr;
  uint64_t release_id = 0;
  v8::Global<v8::Object> wrapper;
  V8NativeVariantLifetimeToken *previous = nullptr;
  V8NativeVariantLifetimeToken *next = nullptr;
};

struct V8NativeVariantWrapperState {
  bool has_allocated_wrappers = false;
  JsBradgeTypedBindingRegistry *registry = nullptr;
  // These two External values are created once per runtime.  Wrapper
  // instances only publish one of the shared markers; the record keeps the
  // owner-thread token back pointer used to validate the live wrapper.
  v8::Global<v8::External> active_lifetime_marker;
  v8::Global<v8::External> disposed_lifetime_marker;
#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
  // The ArrayBuffer is stored as a V8 private property on each value wrapper.
  // Its BackingStore owns the record's final release callback; the private key
  // itself is runtime-scoped and never visible to script enumeration.
  v8::Global<v8::Private> backing_store_private;
#endif
  std::array<V8NativeContainerFactoryBinding, Variant::VARIANT_MAX>
      container_factory_bindings;
  std::array<v8::Global<v8::Function>, Variant::VARIANT_MAX>
      container_factories;
  std::array<v8::Global<v8::ObjectTemplate>, Variant::VARIANT_MAX>
      container_instance_templates;
  std::array<v8::Global<v8::Object>, Variant::VARIANT_MAX>
      container_prototypes;
  v8::Global<v8::Object> container_factory_registry;
  V8NativeVariantLifetimeToken *lifetime_tokens = nullptr;
  // Explicitly disposed wrappers no longer own a weak handle, but their
  // small lifetime token can be reused by the next wrapper. The pool is
  // owner-thread-only; live weak callbacks still delete their token directly.
  std::vector<V8NativeVariantLifetimeToken *> free_lifetime_tokens;
  uint64_t lifetime_token_count = 0;
  bool container_factory_active = false;
#ifdef DEBUG_ENABLED
  bool force_lifetime_install_failure = false;
  bool inject_pending_exception_on_lifetime_failure = false;
  int force_factory_install_failure_after = -1;
#endif
};
static_assert(offsetof(V8NativeVariantWrapperState, has_allocated_wrappers) == 0,
    "has_allocated_wrappers must remain at offset 0 for inline safepoint check");

#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
// V8 destroys a BackingStore exactly once.  The arena keeps the record
// reserved while release_callback_pending is true, so release_id remains
// stable until this callback claims the record.  No wrapper/state pointer is
// captured here; teardown is guarded by outstandingBackingStoreCount.
void v8_native_variant_backing_store_deleter(
    void *data,
    size_t length,
    void *deleter_data) noexcept {
  (void)data;
  if (length != sizeof(Variant) || deleter_data == nullptr) return;
  JsBradgeNativeVariantRecord *record =
      static_cast<JsBradgeNativeVariantRecord *>(deleter_data);
  if (record->arena == nullptr || record->release_id == 0) return;
  record->arena->release_from_v8_backing_store(
      record,
      record->release_id);
}
#endif

void unlink_v8_native_variant_lifetime_token(
    V8NativeVariantLifetimeToken *token) {
  if (token == nullptr || token->state == nullptr) return;
  V8NativeVariantWrapperState *state = token->state;
  if (token->previous != nullptr) {
    token->previous->next = token->next;
  } else if (state->lifetime_tokens == token) {
    state->lifetime_tokens = token->next;
  }
  if (token->next != nullptr) token->next->previous = token->previous;
  if (state->lifetime_token_count > 0) state->lifetime_token_count -= 1;
  token->state = nullptr;
  token->previous = nullptr;
  token->next = nullptr;
}

void v8_native_variant_weak_callback(
    const v8::WeakCallbackInfo<V8NativeVariantLifetimeToken> &data) {
  V8NativeVariantLifetimeToken *token = data.GetParameter();
  if (token == nullptr) return;
  JsBradgeNativeVariantRecord *record = token->record;
  const uint64_t release_id = token->release_id;
  if (record != nullptr && record->lifetime_token == token) {
    record->lifetime_token = nullptr;
  }
  token->wrapper.Reset();
  unlink_v8_native_variant_lifetime_token(token);
  if (record != nullptr && record->arena != nullptr) {
    record->arena->release_from_gc_thread(record, release_id);
  }
  delete token;
}

V8NativeVariantLifetimeToken *watch_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    JsBradgeNativeVariantRecord *record) {
  if (state == nullptr || isolate == nullptr || object.IsEmpty() ||
      record == nullptr || record->release_id == 0) {
    return nullptr;
  }
  V8NativeVariantLifetimeToken *token = nullptr;
  if (!state->free_lifetime_tokens.empty()) {
    token = state->free_lifetime_tokens.back();
    state->free_lifetime_tokens.pop_back();
  } else {
    token = new (std::nothrow) V8NativeVariantLifetimeToken;
  }
  if (token == nullptr) return nullptr;
  token->state = state;
  token->record = record;
  token->release_id = record->release_id;
  token->next = state->lifetime_tokens;
  if (token->next != nullptr) token->next->previous = token;
  state->lifetime_tokens = token;
  state->lifetime_token_count += 1;
  record->lifetime_token = token;
  token->wrapper.Reset(isolate, object);
  token->wrapper.SetWeak(
      token,
      v8_native_variant_weak_callback,
      v8::WeakCallbackType::kParameter);
  return token;
}

void unwatch_v8_native_variant_wrapper(
    V8NativeVariantLifetimeToken *token) {
  if (token == nullptr) return;
  V8NativeVariantWrapperState *state = token->state;
  JsBradgeNativeVariantRecord *record = token->record;
  if (record != nullptr && record->lifetime_token == token) {
    record->lifetime_token = nullptr;
  }
  token->wrapper.Reset();
  unlink_v8_native_variant_lifetime_token(token);
  token->record = nullptr;
  token->release_id = 0;
  if (state == nullptr) {
    delete token;
    return;
  }
  try {
    state->free_lifetime_tokens.push_back(token);
  } catch (...) {
    delete token;
  }
}

void release_all_v8_native_variant_watchers(
    V8NativeVariantWrapperState *state) {
  if (state == nullptr) return;
  while (state->lifetime_tokens != nullptr) {
    V8NativeVariantLifetimeToken *token = state->lifetime_tokens;
    JsBradgeNativeVariantRecord *record = token->record;
    const uint64_t release_id = token->release_id;
    unwatch_v8_native_variant_wrapper(token);
    if (record != nullptr && record->arena != nullptr) {
      record->arena->release_from_gc_thread(record, release_id);
    }
  }
  if (state->registry != nullptr) {
    state->registry->native_variants().drain_gc_queue_at_safepoint();
  }
}

V8NativeVariantLifetimeToken *get_v8_native_variant_lifetime_token(
    V8NativeVariantWrapperState *state,
    v8::Local<v8::Object> object,
    JsBradgeNativeVariantRecord *record) {
  if (state == nullptr || object.IsEmpty() || object->InternalFieldCount() != 2 ||
      record == nullptr ||
      object->GetAlignedPointerFromInternalField(0) != record) {
    return nullptr;
  }
  const v8::Local<v8::Value> lifetime_value =
      object->GetInternalField(1).As<v8::Value>();
  if (!lifetime_value->IsExternal()) return nullptr;
  if (lifetime_value.As<v8::External>()->Value() != state) return nullptr;
  V8NativeVariantLifetimeToken *token =
      static_cast<V8NativeVariantLifetimeToken *>(record->lifetime_token);
  if (token == nullptr || token->state != state || token->record != record ||
      token->release_id == 0) {
    return nullptr;
  }
  return token;
}

bool dispose_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    JsBradgeNativeVariantRecord *record) {
  if (state == nullptr || isolate == nullptr || object.IsEmpty() ||
      record == nullptr || state->registry == nullptr) {
    return false;
  }
#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
  // In the value-fast profile the private ArrayBuffer, rather than a weak
  // Global<Object>, owns the final arena release.  Validate its presence
  // before changing the record so a malformed/foreign wrapper cannot consume
  // a live value.
  if (!state->backing_store_private.IsEmpty()) {
    v8::Local<v8::Value> backing_value;
    const v8::Local<v8::Context> context = isolate->GetCurrentContext();
    if (!context.IsEmpty() &&
        object->GetPrivate(
            context,
            state->backing_store_private.Get(isolate)).ToLocal(&backing_value) &&
        backing_value->IsArrayBuffer()) {
      v8::Local<v8::ArrayBuffer> backing = backing_value.As<v8::ArrayBuffer>();
      if (!backing->IsDetachable()) return false;
      const JsBradgeNativeVariantError error =
          state->registry->native_variants().dispose(record);
      if (error != JSB_NATIVE_VARIANT_OK) return false;
      // Publish the tombstone before Detach can synchronously release the
      // BackingStore and make a direct-release record reusable.
      object->SetAlignedPointerInInternalField(0, nullptr);
      object->SetInternalField(
          1,
          state->disposed_lifetime_marker.Get(isolate));
      // Detach prevents any accidental byte access and releases the
      // BackingStore; its deleter performs the one callback claim.  If V8
      // defers the deleter, the record remains reserved until the safepoint.
      if (!backing->Detach(v8::Local<v8::Value>()).FromMaybe(false)) return false;
      // Deleting the detached shell is best-effort; it no longer owns any
      // record and a pending exception is left intact for the caller.
      object->DeletePrivate(
          context,
          state->backing_store_private.Get(isolate)).FromMaybe(false);
      return true;
    }
  }
#endif
  V8NativeVariantLifetimeToken *token =
      get_v8_native_variant_lifetime_token(state, object, record);
  if (token == nullptr) {
    return false;
  }
  // Clear the non-owning back pointer before the arena can put the record on
  // its free list.  Restore it if validation fails so the live wrapper keeps
  // its GC/explicit-dispose proof intact.
  record->lifetime_token = nullptr;
  const JsBradgeNativeVariantError error =
      state->registry->native_variants().dispose_and_recycle(
          record,
          token->release_id);
  if (error != JSB_NATIVE_VARIANT_OK) {
    record->lifetime_token = token;
    return false;
  }
  unwatch_v8_native_variant_wrapper(token);
  object->SetAlignedPointerInInternalField(0, nullptr);
  object->SetInternalField(
      1,
      state->disposed_lifetime_marker.Get(isolate));
  return true;
}

void clear_v8_native_container_factory_state(
    V8NativeVariantWrapperState *state) {
  if (state == nullptr) return;
  for (v8::Global<v8::Function> &factory : state->container_factories) {
    factory.Reset();
  }
  for (v8::Global<v8::ObjectTemplate> &instance_template :
       state->container_instance_templates) {
    instance_template.Reset();
  }
  for (v8::Global<v8::Object> &prototype : state->container_prototypes) {
    prototype.Reset();
  }
  for (V8NativeContainerFactoryBinding &binding :
       state->container_factory_bindings) {
    binding = V8NativeContainerFactoryBinding();
  }
  state->container_factory_registry.Reset();
  state->container_factory_active = false;
}

bool v8_native_container_factory_state_is_empty(
    const V8NativeVariantWrapperState *state) {
  if (state == nullptr || !state->container_factory_registry.IsEmpty()) {
    return false;
  }
  for (const v8::Global<v8::Function> &factory :
       state->container_factories) {
    if (!factory.IsEmpty()) return false;
  }
  for (const v8::Global<v8::ObjectTemplate> &instance_template :
       state->container_instance_templates) {
    if (!instance_template.IsEmpty()) return false;
  }
  for (const v8::Global<v8::Object> &prototype :
       state->container_prototypes) {
    if (!prototype.IsEmpty()) return false;
  }
  for (const V8NativeContainerFactoryBinding &binding :
       state->container_factory_bindings) {
    if (binding.state != nullptr || binding.type != Variant::NIL ||
        binding.name != nullptr) {
      return false;
    }
  }
  return true;
}

bool initialize_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant value);

#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
bool install_v8_native_variant_backing_store(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    JsBradgeNativeVariantRecord *record,
    bool &out_backing_store_owned_by_v8) {
  out_backing_store_owned_by_v8 = false;
  if (state == nullptr || isolate == nullptr || object.IsEmpty() ||
      record == nullptr || record->value.get_type() == Variant::OBJECT ||
      state->backing_store_private.IsEmpty()) {
    return false;
  }
  const v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (context.IsEmpty()) return false;
  std::unique_ptr<v8::BackingStore> backing_store =
      v8::ArrayBuffer::NewBackingStore(
          &record->value,
          sizeof(Variant),
          v8_native_variant_backing_store_deleter,
          record);
  if (!backing_store) return false;
  const v8::Local<v8::ArrayBuffer> backing =
      v8::ArrayBuffer::New(isolate, std::move(backing_store));
  // From this point the backing store owns the release callback, including
  // the empty-MaybeLocal failure path where V8 destroys it immediately.
  out_backing_store_owned_by_v8 = true;
  if (backing.IsEmpty()) return false;
  if (!object->SetPrivate(
          context,
          state->backing_store_private.Get(isolate),
          backing).FromMaybe(false)) {
    backing->Detach(v8::Local<v8::Value>()).FromMaybe(false);
    return false;
  }
  object->SetAlignedPointerInInternalField(0, record);
  object->SetInternalField(
      1,
      state->active_lifetime_marker.Get(isolate));
  return true;
}
#endif

void v8_native_container_factory_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if JSBRADGE_NATIVE_CALL_SPEED
  v8::Local<v8::Value> data = args.Data();
  V8NativeContainerFactoryBinding *binding = data->IsExternal()
      ? static_cast<V8NativeContainerFactoryBinding *>(
            data.As<v8::External>()->Value())
      : nullptr;
#else
  V8NativeContainerFactoryBinding *binding = args.Data()->IsExternal()
      ? static_cast<V8NativeContainerFactoryBinding *>(
            args.Data().As<v8::External>()->Value())
      : nullptr;
#endif
  V8NativeVariantWrapperState *state =
      binding == nullptr ? nullptr : binding->state;
  const Variant::Type type =
      binding == nullptr ? Variant::NIL : binding->type;
  if (state == nullptr || state->registry == nullptr ||
      !state->container_factory_active ||
      type == Variant::NIL || type >= Variant::VARIANT_MAX ||
      binding->name == nullptr) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
      "Typed native container factory state is unavailable.");
    return;
  }
  if (!args.IsConstructCall()) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Typed native containers must be created with new.");
    return;
  }
  if (!initialize_v8_native_variant_wrapper(
          state,
          isolate,
          state->registry,
          args.This(),
          make_empty_native_builtin(type))) {
    return;
  }
  if (args.Length() == 0 || !binding->requires_initializer) {
    args.GetReturnValue().Set(args.This());
    return;
  }

  JsBradgeNativeVariantRecord *record =
      static_cast<JsBradgeNativeVariantRecord *>(
          args.This()->GetAlignedPointerFromInternalField(0));
  bool initializer_unavailable = false;
  bool initializer_failed_without_exception = false;
  {
    v8::TryCatch try_catch(isolate);
    v8::Local<v8::Context> context = isolate->GetCurrentContext();
    v8::Local<v8::Value> registry_value;
    v8::Local<v8::Value> initializer_value;
    if (!context->Global()->Get(
            context,
            make_v8_native_container_initializer_prop_key(isolate)).ToLocal(
                    &registry_value) ||
        !registry_value->IsObject() ||
        !registry_value.As<v8::Object>()->Get(
            context,
            make_v8_native_variant_string(isolate, binding->name)).ToLocal(
                &initializer_value) ||
        !initializer_value->IsFunction()) {
      dispose_v8_native_variant_wrapper(
          state,
          isolate,
          args.This(),
          record);
      if (try_catch.HasCaught()) {
        try_catch.ReThrow();
        return;
      }
      initializer_unavailable = true;
    } else {
      v8::Local<v8::Function> initializer =
          initializer_value.As<v8::Function>();
      v8::Local<v8::Value> initializer_args[] = { args.This(), args[0] };
      v8::MaybeLocal<v8::Value> initialized =
          initializer->Call(
              context,
              v8::Undefined(isolate),
              2,
              initializer_args);
      if (initialized.IsEmpty()) {
        dispose_v8_native_variant_wrapper(
            state,
            isolate,
            args.This(),
            record);
        if (try_catch.HasCaught()) {
          try_catch.ReThrow();
          return;
        }
        initializer_failed_without_exception = true;
      }
    }
  }
  if (initializer_unavailable) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_NATIVE_CONTAINER_BACKEND_UNAVAILABLE",
        "Native container initializer registry is unavailable.");
    return;
  }
  if (initializer_failed_without_exception) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPED_BINDING_CALLBACK_FAILED",
        "Native container initializer failed without an exception.");
    return;
  }
  args.GetReturnValue().Set(args.This());
}

void v8_native_variant_dispose_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if JSBRADGE_NATIVE_CALL_SPEED
  v8::Local<v8::Value> data = args.Data();
  V8NativeVariantWrapperState *state = data->IsExternal()
      ? static_cast<V8NativeVariantWrapperState *>(
            data.As<v8::External>()->Value())
      : nullptr;
#else
  V8NativeVariantWrapperState *state = args.Data()->IsExternal()
      ? static_cast<V8NativeVariantWrapperState *>(
            args.Data().As<v8::External>()->Value())
      : nullptr;
#endif
  JsBradgeTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry(state);
  // The callback is installed only on the native-container prototype, but
  // the public receiver still needs the wrapper-brand check.  Once that
  // shape is proven, speed builds can use the callback-trusted record path
  // and avoid the arena ownership-table lookup done by the generic route.
  // The trusted helper retains registry, runtime-id, active-state, and type
  // checks; compact builds keep the original full lookup.
#if JSBRADGE_NATIVE_CALL_SPEED
  JsBradgeNativeVariantRecord *record =
      is_v8_native_variant_wrapper(args.This())
      ? require_trusted_v8_native_variant_callback(
            isolate,
            registry,
            args.This(),
            V8_NATIVE_VARIANT_ANY_TYPE)
      : require_v8_native_variant(
            isolate,
            registry,
            args.This(),
            V8_NATIVE_VARIANT_ANY_TYPE);
#else
  JsBradgeNativeVariantRecord *record = require_v8_native_variant(
      isolate,
      registry,
      args.This(),
      V8_NATIVE_VARIANT_ANY_TYPE);
#endif
  if (record == nullptr) return;

  if (!dispose_v8_native_variant_wrapper(
          state,
          isolate,
          args.This(),
          record)) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Native Variant wrapper disposal failed.");
    return;
  }
  args.GetReturnValue().Set(v8::Undefined(isolate));
}

V8NativeVariantWrapperState *create_v8_native_variant_wrapper_state(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry) {
  if (isolate == nullptr || registry == nullptr) return nullptr;
  std::unique_ptr<V8NativeVariantWrapperState> state(
      new V8NativeVariantWrapperState);
  state->registry = registry;
  state->active_lifetime_marker.Reset(
      isolate,
      v8::External::New(isolate, state.get()));
  state->disposed_lifetime_marker.Reset(
      isolate,
      v8::External::New(
          isolate,
          v8_native_variant_disposed_lifetime_tag()));
#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
  state->backing_store_private.Reset(isolate, v8::Private::New(isolate));
#endif
  if (state->active_lifetime_marker.IsEmpty() ||
      state->disposed_lifetime_marker.IsEmpty()
#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
      || state->backing_store_private.IsEmpty()
#endif
      ) {
    return nullptr;
  }
  state->free_lifetime_tokens.reserve(256);
  return state.release();
}

void dispose_v8_native_variant_wrapper_state(
  V8NativeVariantWrapperState *state) {
  if (state == nullptr) return;
  release_all_v8_native_variant_watchers(state);
  clear_v8_native_container_factory_state(state);
  state->active_lifetime_marker.Reset();
  state->disposed_lifetime_marker.Reset();
#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
  state->backing_store_private.Reset();
#endif
  for (V8NativeVariantLifetimeToken *token : state->free_lifetime_tokens) {
    delete token;
  }
  state->free_lifetime_tokens.clear();
  delete state;
}

JsBradgeTypedBindingRegistry *get_v8_native_variant_wrapper_registry(
    V8NativeVariantWrapperState *state) {
  return state == nullptr ? nullptr : state->registry;
}

bool install_v8_native_container_factory(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context) {
  if (state == nullptr || isolate == nullptr || context.IsEmpty() ||
      state->registry == nullptr) {
    return false;
  }
  if (!state->container_factory_registry.IsEmpty()) {
    v8::Local<v8::Value> installed;
    if (!context->Global()
             ->Get(
                 context,
                 make_v8_native_container_factory_prop_key(isolate))
             .ToLocal(&installed) ||
        !installed->StrictEquals(state->container_factory_registry.Get(isolate)) ||
        state->container_factory_active) {
      return false;
    }
    state->container_factory_active = true;
    return true;
  }
  clear_v8_native_container_factory_state(state);

  std::array<v8::Local<v8::Function>, Variant::VARIANT_MAX>
      pending_factories;
  std::array<v8::Local<v8::ObjectTemplate>, Variant::VARIANT_MAX>
      pending_instance_templates;
  std::array<v8::Local<v8::Object>, Variant::VARIANT_MAX>
      pending_prototypes;
  v8::Local<v8::Object> factory_registry = v8::Object::New(isolate);
  int factory_index = 0;
  for (const NativeBuiltinTypeEntry &entry : NATIVE_BUILTIN_TYPES) {
#ifdef DEBUG_ENABLED
    if (state->force_factory_install_failure_after == factory_index) {
      clear_v8_native_container_factory_state(state);
      return false;
    }
#endif
    V8NativeContainerFactoryBinding &binding =
        state->container_factory_bindings[size_t(entry.type)];
    v8::Local<v8::FunctionTemplate> constructor_template =
        v8::FunctionTemplate::New(
            isolate,
            v8_native_container_factory_callback,
            v8::External::New(isolate, &binding));
    constructor_template->SetClassName(
        make_v8_native_variant_string(isolate, entry.name));
    constructor_template->InstanceTemplate()->SetInternalFieldCount(2);
    pending_instance_templates[size_t(entry.type)] =
        constructor_template->InstanceTemplate();
    constructor_template->PrototypeTemplate()->Set(
        make_v8_native_variant_string(isolate, "__godotType"),
        make_v8_native_variant_string(isolate, entry.name),
        static_cast<v8::PropertyAttribute>(
            v8::ReadOnly | v8::DontDelete | v8::DontEnum));
    constructor_template->PrototypeTemplate()->Set(
        make_v8_native_variant_prototype_marker_key(isolate),
        v8::True(isolate),
        static_cast<v8::PropertyAttribute>(
            v8::ReadOnly | v8::DontDelete | v8::DontEnum));
    if (entry.has_container_helpers &&
        !install_v8_native_variant_container_methods(
            state,
            isolate,
            constructor_template->PrototypeTemplate(),
            entry.type)) {
      clear_v8_native_container_factory_state(state);
      return false;
    }
    if (!entry.has_container_helpers) {
      constructor_template->PrototypeTemplate()->Set(
          make_v8_native_variant_string(isolate, "dispose"),
          v8::FunctionTemplate::New(
              isolate,
              v8_native_variant_dispose_callback,
              v8::External::New(isolate, state)),
          static_cast<v8::PropertyAttribute>(
              v8::ReadOnly | v8::DontDelete | v8::DontEnum));
    }
    v8::Local<v8::Function> factory;
    if (!constructor_template->GetFunction(context).ToLocal(&factory) ||
        !factory_registry->DefineOwnProperty(
            context,
            make_v8_native_variant_string(isolate, entry.name),
            factory,
            static_cast<v8::PropertyAttribute>(
                v8::ReadOnly | v8::DontDelete | v8::DontEnum)).FromMaybe(false)) {
      clear_v8_native_container_factory_state(state);
      return false;
    }
    const v8::Local<v8::String> prototype_name =
        make_v8_native_variant_string(isolate, "prototype");
    v8::Local<v8::Value> prototype;
    if (!factory->Get(context, prototype_name).ToLocal(&prototype) ||
        !prototype->IsObject() ||
        !factory->DefineOwnProperty(
            context,
            prototype_name,
            prototype,
            static_cast<v8::PropertyAttribute>(
                v8::ReadOnly | v8::DontDelete | v8::DontEnum)).FromMaybe(false)) {
      clear_v8_native_container_factory_state(state);
      return false;
    }
    pending_factories[size_t(entry.type)] = factory;
    pending_prototypes[size_t(entry.type)] = prototype.As<v8::Object>();
    factory_index += 1;
  }
  if (!factory_registry
           ->SetIntegrityLevel(context, v8::IntegrityLevel::kFrozen)
           .FromMaybe(false)) {
    clear_v8_native_container_factory_state(state);
    return false;
  }
  const v8::Local<v8::String> property =
      make_v8_native_container_factory_prop_key(isolate);
  if (!context->Global()->DefineOwnProperty(
      context,
      property,
      factory_registry,
      static_cast<v8::PropertyAttribute>(
          v8::ReadOnly | v8::DontDelete | v8::DontEnum)).FromMaybe(false)) {
    clear_v8_native_container_factory_state(state);
    return false;
  }

  for (const NativeBuiltinTypeEntry &entry : NATIVE_BUILTIN_TYPES) {
    V8NativeContainerFactoryBinding &binding =
        state->container_factory_bindings[size_t(entry.type)];
    binding.state = state;
    binding.type = entry.type;
    binding.name = entry.name;
    binding.requires_initializer = entry.requires_initializer;
    binding.has_container_helpers = entry.has_container_helpers;
    state->container_factories[size_t(entry.type)].Reset(
        isolate,
        pending_factories[size_t(entry.type)]);
    state->container_instance_templates[size_t(entry.type)].Reset(
        isolate,
        pending_instance_templates[size_t(entry.type)]);
    state->container_prototypes[size_t(entry.type)].Reset(
        isolate,
        pending_prototypes[size_t(entry.type)]);
  }
  state->container_factory_registry.Reset(isolate, factory_registry);
  state->container_factory_active = true;
  return true;
}

bool uninstall_v8_native_container_factory(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context) {
  if (state == nullptr || isolate == nullptr || context.IsEmpty()) return false;
  const v8::Local<v8::String> property =
      make_v8_native_container_factory_prop_key(isolate);
  v8::Local<v8::Value> installed;
  if (!state->container_factory_registry.IsEmpty()) {
    if (!context->Global()->Get(context, property).ToLocal(&installed)) {
      return false;
    }
    if (!installed->StrictEquals(state->container_factory_registry.Get(isolate))) {
      return false;
    }
  }
  state->container_factory_active = false;
  return true;
}

bool initialize_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant value) {
  if (state == nullptr || isolate == nullptr || registry == nullptr ||
      object.IsEmpty() || object->InternalFieldCount() != 2 ||
      state->registry != registry) {
    if (isolate != nullptr) {
      throw_v8_native_variant_error(
          isolate,
          "JSB_RUNTIME_MISMATCH",
          "Native Variant wrapper state is unavailable.");
    }
    return false;
  }

  JsBradgeNativeVariantArena *arena = &registry->native_variants();
  JsBradgeNativeVariantRecord *record = arena->allocate(std::move(value));
  if (record == nullptr) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "Native Variant record allocation failed.");
    return false;
  }
  state->has_allocated_wrappers = true;
#if JSBRADGE_NATIVE_VARIANT_VALUE_FAST
  bool backing_store_owned_by_v8 = false;
  if (install_v8_native_variant_backing_store(
          state,
          isolate,
          object,
          record,
          backing_store_owned_by_v8)) {
    return true;
  }
  // If a BackingStore was handed to V8, its deleter is now the sole owner of
  // the pending release.  Otherwise this is still an unpublished record and
  // can be cancelled synchronously.
  if (!backing_store_owned_by_v8) {
    arena->cancel_unpublished_record(record);
  }
  throw_v8_native_variant_error(
      isolate,
      "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
      "Native Variant backing-store installation failed.");
  return false;
#else
  V8NativeVariantLifetimeToken *lifetime =
      watch_v8_native_variant_wrapper(
          state,
          isolate,
          object,
          record);
  if (lifetime == nullptr) {
    arena->cancel_unpublished_record(record);
    throw_v8_native_variant_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "Native Variant weak lifetime allocation failed.");
    return false;
  }

  object->SetAlignedPointerInInternalField(0, record);
  object->SetInternalField(
      1,
      state->active_lifetime_marker.Get(isolate));
  bool lifetime_installed = true;
#ifdef DEBUG_ENABLED
  if (state->force_lifetime_install_failure) {
    lifetime_installed = false;
    if (state->inject_pending_exception_on_lifetime_failure) {
      isolate->ThrowException(v8::Exception::Error(
          make_v8_native_variant_string(
              isolate,
              "JSB_TEST_PENDING_LIFETIME_INSTALL_EXCEPTION")));
    }
  }
#endif
  if (!lifetime_installed) {
    dispose_v8_native_variant_wrapper(
        state,
        isolate,
        object,
        record);
    if (!isolate->HasPendingException()) {
      throw_v8_native_variant_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "Native Variant lifetime property installation failed.");
    }
    return false;
  }
  return true;
#endif
}

v8::MaybeLocal<v8::Object> make_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    Variant value) {
  if (state == nullptr || isolate == nullptr || context.IsEmpty() ||
      registry == nullptr || state->registry != registry) {
    if (isolate != nullptr) {
      throw_v8_native_variant_error(
          isolate,
          "JSB_RUNTIME_MISMATCH",
          "Native Variant wrapper state is unavailable.");
    }
    return v8::MaybeLocal<v8::Object>();
  }
  const size_t type_index = size_t(value.get_type());
  if (type_index >= state->container_factories.size() ||
      state->container_factories[type_index].IsEmpty() ||
      state->container_instance_templates[type_index].IsEmpty() ||
      state->container_prototypes[type_index].IsEmpty()) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Native Variant type has no direct container constructor.");
    return v8::MaybeLocal<v8::Object>();
  }
  v8::Local<v8::Object> object;
  const v8::Local<v8::Object> expected_prototype =
      state->container_prototypes[type_index].Get(isolate);
  if (!state->container_instance_templates[type_index]
           .Get(isolate)
           ->NewInstance(context)
           .ToLocal(&object) ||
      (!object->GetPrototypeV2()->StrictEquals(expected_prototype) &&
       !object->SetPrototype(context, expected_prototype).FromMaybe(false))) {
    if (!isolate->HasPendingException()) {
      throw_v8_native_variant_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "Native Variant internal materialization failed.");
    }
    return v8::MaybeLocal<v8::Object>();
  }
  if (!initialize_v8_native_variant_wrapper(
          state, isolate, registry, object, std::move(value))) {
    return v8::MaybeLocal<v8::Object>();
  }
  return object;
}

bool is_v8_native_variant_wrapper(v8::Local<v8::Object> object) {
  return !object.IsEmpty() &&
      object->InternalFieldCount() == 2 &&
      object->GetInternalField(1).As<v8::Value>()->IsExternal();
}

JsBradgeNativeVariantRecord *require_v8_native_variant(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type) {
  if (!is_v8_native_variant_wrapper(object)) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Expected a branded native Variant wrapper.");
    return nullptr;
  }

  JsBradgeNativeVariantRecord *record =
      static_cast<JsBradgeNativeVariantRecord *>(
          object->GetAlignedPointerFromInternalField(0));
  if (registry == nullptr) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Native Variant registry is unavailable.");
    return nullptr;
  }
  if (record == nullptr) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Native Variant wrapper has been disposed.");
    return nullptr;
  }
  if (!registry->native_variants().owns_record(record) ||
      record->registry != registry ||
      record->runtime_id !=
          registry->native_variants().owner_thread_runtime_id()) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Native Variant record is not owned by this runtime.");
    return nullptr;
  }
  if (!record->active) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Native Variant wrapper has been disposed.");
    return nullptr;
  }
  if (expected_type != V8_NATIVE_VARIANT_ANY_TYPE &&
      record->value.get_type() != expected_type) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Native Variant type does not match the requested operation.");
    return nullptr;
  }
  return record;
}

JsBradgeNativeVariantRecord *require_v8_native_variant_callback(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type) {
  if (!is_v8_native_variant_wrapper(object)) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Expected a branded native Variant callback receiver.");
    return nullptr;
  }
  return require_trusted_v8_native_variant_callback(
      isolate, registry, object, expected_type);
}

JsBradgeNativeVariantRecord *require_trusted_v8_native_variant_callback(
    v8::Isolate *isolate,
    JsBradgeTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type) {
  JsBradgeNativeVariantRecord *record =
      static_cast<JsBradgeNativeVariantRecord *>(
          object->GetAlignedPointerFromInternalField(0));
  if (registry == nullptr) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Native Variant callback registry is unavailable.");
    return nullptr;
  }
  if (record == nullptr) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Native Variant callback receiver has been disposed.");
    return nullptr;
  }
  if (record->registry != registry ||
      record->runtime_id !=
          registry->native_variants().owner_thread_runtime_id()) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Native Variant callback receiver is not owned by this runtime.");
    return nullptr;
  }
  if (!record->active) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Native Variant callback receiver has been disposed.");
    return nullptr;
  }
  if (expected_type != V8_NATIVE_VARIANT_ANY_TYPE &&
      record->value.get_type() != expected_type) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Native Variant callback receiver type does not match.");
    return nullptr;
  }
  return record;
}

#ifdef DEBUG_ENABLED
Dictionary prepare_v8_native_variant_teardown_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry,
    int wrapper_count) {
  Dictionary report;
  if (state == nullptr || isolate == nullptr || context.IsEmpty() || registry == nullptr ||
      wrapper_count <= 0) {
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_FIXTURE_UNAVAILABLE";
    return report;
  }

  JsBradgeNativeVariantArena &arena = registry->native_variants();
  const Dictionary initial = arena.snapshot();
  const int64_t active_before = snapshot_count(initial, "activeRecordCount");
  bool wrappers_created = true;
  {
    v8::HandleScope fixture_scope(isolate);
    v8::Local<v8::Array> wrappers = v8::Array::New(isolate, wrapper_count);
    for (int index = 0; index < wrapper_count; index += 1) {
      Array value;
      value.push_back(index);
      v8::Local<v8::Object> wrapper;
      if (!make_v8_native_variant_wrapper(
              state,
              isolate,
              context,
              registry,
              value).ToLocal(&wrapper) ||
          !wrappers->Set(context, index, wrapper).FromMaybe(false)) {
        wrappers_created = false;
        break;
      }
    }
    if (wrappers_created) {
      wrappers_created = context->Global()->Set(
          context,
          make_v8_native_variant_string(
              isolate,
              "__jsbradgeNativeVariantLifetimeTeardownFixture"),
          wrappers).FromMaybe(false);
    }
  }

  const Dictionary before_teardown = arena.snapshot();
  wrappers_created = wrappers_created &&
      snapshot_count(before_teardown, "activeRecordCount") ==
          active_before + wrapper_count;
  report["ok"] = wrappers_created;
  report["wrapperCount"] = wrapper_count;
  report["beforeTeardown"] = before_teardown;
  return report;
}

Dictionary run_v8_native_variant_lifetime_self_test(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    JsBradgeTypedBindingRegistry *registry) {
  Dictionary report;
  if (state == nullptr || isolate == nullptr || context.IsEmpty() || registry == nullptr) {
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_FIXTURE_UNAVAILABLE";
    return report;
  }

  bool non_configurable_global_install_rejected = false;
  bool mid_install_failure_leaves_no_state = false;
  bool uninstall_preserves_state = false;
  bool factory_deactivate_reinstall_identity_stable = false;
  bool inactive_factory_rejected = false;
  bool reactivated_factory_usable = false;
  bool old_initializer_brand_remains_usable = false;
  {
    v8::HandleScope probe_scope(isolate);
    const v8::Local<v8::String> factory_property =
        make_v8_native_container_factory_prop_key(isolate);

    V8NativeVariantWrapperState *locked_global_state =
        create_v8_native_variant_wrapper_state(isolate, registry);
    v8::Local<v8::Context> locked_global_context =
        v8::Context::New(isolate);
    if (locked_global_state != nullptr && !locked_global_context.IsEmpty()) {
      v8::Context::Scope locked_global_scope(locked_global_context);
      const bool property_locked =
          locked_global_context->Global()->DefineOwnProperty(
              locked_global_context,
              factory_property,
               v8::Object::New(isolate),
               static_cast<v8::PropertyAttribute>(
                   v8::ReadOnly | v8::DontDelete | v8::DontEnum)).FromMaybe(false);
      non_configurable_global_install_rejected = property_locked &&
          !install_v8_native_container_factory(
              locked_global_state,
              isolate,
              locked_global_context) &&
          v8_native_container_factory_state_is_empty(locked_global_state);
    }
    dispose_v8_native_variant_wrapper_state(locked_global_state);

    V8NativeVariantWrapperState *mid_install_state =
        create_v8_native_variant_wrapper_state(isolate, registry);
    v8::Local<v8::Context> mid_install_context =
        v8::Context::New(isolate);
    if (mid_install_state != nullptr && !mid_install_context.IsEmpty()) {
      v8::Context::Scope mid_install_scope(mid_install_context);
      mid_install_state->force_factory_install_failure_after = 6;
      const bool install_rejected =
          !install_v8_native_container_factory(
              mid_install_state,
              isolate,
              mid_install_context);
      mid_install_state->force_factory_install_failure_after = -1;
      mid_install_failure_leaves_no_state = install_rejected &&
          !mid_install_context->Global()->HasOwnProperty(
              mid_install_context,
              factory_property).FromMaybe(true) &&
          v8_native_container_factory_state_is_empty(mid_install_state);
    }
    dispose_v8_native_variant_wrapper_state(mid_install_state);

    V8NativeVariantWrapperState *delete_failure_state =
        create_v8_native_variant_wrapper_state(isolate, registry);
    v8::Local<v8::Context> delete_failure_context =
        v8::Context::New(isolate);
    if (delete_failure_state != nullptr && !delete_failure_context.IsEmpty()) {
      v8::Context::Scope delete_failure_scope(delete_failure_context);
      const bool installed = install_v8_native_container_factory(
          delete_failure_state,
          isolate,
          delete_failure_context);
      v8::Local<v8::Object> original_registry;
      v8::Local<v8::Function> original_factory;
      v8::Local<v8::Function> old_array_initializer;
      bool captured_identity = false;
      if (installed) {
        original_registry =
            delete_failure_state->container_factory_registry.Get(isolate);
        original_factory =
            delete_failure_state->container_factories[size_t(Variant::ARRAY)]
                .Get(isolate);
        captured_identity = !original_registry.IsEmpty() &&
            !original_factory.IsEmpty() &&
            v8::Function::New(
                delete_failure_context,
                v8_probe_array_initializer)
                .ToLocal(&old_array_initializer);
      }
      const bool deactivated = captured_identity &&
          uninstall_v8_native_container_factory(
              delete_failure_state,
              isolate,
              delete_failure_context);
      uninstall_preserves_state = deactivated &&
          !v8_native_container_factory_state_is_empty(delete_failure_state);
      if (deactivated) {
        v8::TryCatch inactive_try_catch(isolate);
        v8::Local<v8::Object> unexpected_instance;
        inactive_factory_rejected =
            !original_factory
                 ->NewInstance(delete_failure_context)
                 .ToLocal(&unexpected_instance) &&
            exception_has_code(
                isolate,
                inactive_try_catch,
                "JSB_RUNTIME_MISMATCH");
        inactive_try_catch.Reset();
      }
      const bool reinstalled = deactivated &&
          install_v8_native_container_factory(
              delete_failure_state,
              isolate,
              delete_failure_context);
      v8::Local<v8::Value> reinstalled_registry;
      factory_deactivate_reinstall_identity_stable = reinstalled &&
          delete_failure_context->Global()
              ->Get(
                  delete_failure_context,
                  factory_property)
              .ToLocal(&reinstalled_registry) &&
          reinstalled_registry->StrictEquals(original_registry) &&
          delete_failure_state->container_factories[size_t(Variant::ARRAY)]
              .Get(isolate)
              ->StrictEquals(original_factory);
      if (factory_deactivate_reinstall_identity_stable &&
          !old_array_initializer.IsEmpty()) {
        v8::HandleScope initializer_scope(isolate);
        v8::TryCatch initializer_try_catch(isolate);
        v8::Local<v8::Object> instance;
        v8::Local<v8::Value> initialized;
        if (original_factory
                ->NewInstance(delete_failure_context)
                .ToLocal(&instance)) {
          v8::Local<v8::Value> initializer_args[] = {
              instance,
              v8::Integer::New(isolate, 73)};
          JsBradgeNativeVariantRecord *initialized_record = nullptr;
          old_initializer_brand_remains_usable = old_array_initializer
                  ->Call(
                      delete_failure_context,
                      v8::Undefined(isolate),
                      2,
                      initializer_args)
                  .ToLocal(&initialized) &&
              !initializer_try_catch.HasCaught() &&
              (initialized_record = require_v8_native_variant(
                   isolate,
                   delete_failure_state->registry,
                   instance,
                   Variant::ARRAY)) != nullptr &&
              Array(initialized_record->value).size() == 1 &&
              int64_t(Array(initialized_record->value)[0]) == 73 &&
              call_wrapper_dispose(
                  isolate,
                  delete_failure_context,
                  instance);
        }
      }
      if (factory_deactivate_reinstall_identity_stable) {
        v8::HandleScope reactivated_scope(isolate);
        v8::TryCatch reactivated_try_catch(isolate);
        v8::Local<v8::Object> instance;
        reactivated_factory_usable = original_factory
            ->NewInstance(delete_failure_context)
            .ToLocal(&instance) &&
            !reactivated_try_catch.HasCaught() &&
            is_v8_native_variant_wrapper(instance) &&
            call_wrapper_dispose(
                isolate,
                delete_failure_context,
                instance);
      }
      if (reactivated_factory_usable) {
        reactivated_factory_usable =
            force_v8_native_variant_gc(isolate, registry);
      }
    }
    dispose_v8_native_variant_wrapper_state(delete_failure_state);
  }

  JsBradgeNativeVariantArena &arena = registry->native_variants();
  const Dictionary initial_snapshot = arena.snapshot();
  const bool initially_clean = snapshot_has_no_reserved_records(initial_snapshot);
  bool correct_type_unwrap = false;
  bool any_type_unwrap = false;
  bool repeat_dispose_rejected = false;
  bool explicit_dispose_recycles_immediately = false;
  bool disposed_wrapper_tombstone_stable = false;
  bool live_record_preserved_during_gc = false;
  bool wrong_object_rejected = false;
  bool wrong_type_rejected = false;
  bool foreign_runtime_rejected = false;
  bool lifetime_state_hidden = false;
  bool lifetime_install_failure_single_release = false;
  bool pending_exception_preserved = false;

  const Dictionary before_pair = arena.snapshot();
  {
    v8::HandleScope pair_scope(isolate);
    JsBradgeNativeVariantRecord *first_record = nullptr;
    uint32_t first_generation = 0;
    int64_t free_before_dispose = -1;
    Dictionary after_dispose;
    {
      v8::HandleScope first_scope(isolate);
      Array first_value;
      first_value.push_back(int64_t(1));
      v8::Local<v8::Object> first;
      if (make_v8_native_variant_wrapper(
              state,
              isolate,
              context,
              registry,
              first_value).ToLocal(&first)) {
        first_record = require_v8_native_variant(
            isolate,
            registry,
            first,
            Variant::ARRAY);
        JsBradgeNativeVariantRecord *any_record = require_v8_native_variant(
            isolate,
            registry,
            first,
            V8_NATIVE_VARIANT_ANY_TYPE);
        if (first_record != nullptr) {
          first_generation = first_record->generation;
          correct_type_unwrap = first_record->value.get_type() == Variant::ARRAY;
          any_type_unwrap = any_record == first_record;
        }

        {
          v8::TryCatch try_catch(isolate);
          JsBradgeNativeVariantRecord *wrong_type = require_v8_native_variant(
              isolate,
              registry,
              first,
              Variant::DICTIONARY);
          wrong_type_rejected = wrong_type == nullptr &&
              exception_has_code(isolate, try_catch, "JSB_TYPE_MISMATCH");
          try_catch.Reset();
        }
        {
          v8::TryCatch try_catch(isolate);
          v8::Local<v8::Object> plain_object = v8::Object::New(isolate);
          JsBradgeNativeVariantRecord *wrong_object = require_v8_native_variant(
              isolate,
              registry,
              plain_object,
              Variant::ARRAY);
          wrong_object_rejected = wrong_object == nullptr &&
              exception_has_code(isolate, try_catch, "JSB_TYPE_MISMATCH");
          try_catch.Reset();
        }
        {
          JsBradgeTypedBindingRegistry foreign_registry;
          v8::TryCatch try_catch(isolate);
          JsBradgeNativeVariantRecord *foreign = require_v8_native_variant(
              isolate,
              &foreign_registry,
              first,
              Variant::ARRAY);
          foreign_runtime_rejected = foreign == nullptr &&
              exception_has_code(isolate, try_catch, "JSB_RUNTIME_MISMATCH");
          try_catch.Reset();
          foreign_registry.teardown_native_variants();
        }
        lifetime_state_hidden = wrapper_has_no_public_lifetime_property(
            isolate,
            context,
            first);

        free_before_dispose = snapshot_count(arena.snapshot(), "freeRecordCount");
        const bool first_disposed = call_wrapper_dispose(isolate, context, first);
        after_dispose = arena.snapshot();
        repeat_dispose_rejected = call_wrapper_dispose(
            isolate,
            context,
            first,
            "JSB_OBJECT_DISPOSED");
        explicit_dispose_recycles_immediately = first_disposed &&
            first_record != nullptr &&
            !first_record->active &&
            !first_record->awaiting_gc_release &&
            first_record->generation ==
                (first_generation == UINT32_MAX ? 1 : first_generation + 1) &&
            snapshot_count(after_dispose, "freeRecordCount") ==
                free_before_dispose + 1;
      }
    }

    Dictionary second_value;
    second_value["value"] = int64_t(2);
    v8::Local<v8::Object> second;
    if (make_v8_native_variant_wrapper(
            state,
            isolate,
            context,
            registry,
            second_value).ToLocal(&second)) {
      JsBradgeNativeVariantRecord *second_record = require_v8_native_variant(
          isolate,
          registry,
          second,
          Variant::DICTIONARY);
      const uint32_t second_generation =
          second_record == nullptr ? 0 : second_record->generation;
      explicit_dispose_recycles_immediately =
          explicit_dispose_recycles_immediately &&
          second_record == first_record &&
          second_record != nullptr &&
          second_record->active;

      bool disposed_wrapper_collected = false;
      for (int attempt = 0; attempt < 8 && !disposed_wrapper_collected; attempt += 1) {
        isolate->LowMemoryNotification();
        isolate->PerformMicrotaskCheckpoint();
        if (registry->native_variant_safepoint() != JSB_NATIVE_VARIANT_OK) break;
        const Dictionary snapshot = arena.snapshot();
        disposed_wrapper_collected =
            snapshot_count(snapshot, "activeRecordCount") == 1 &&
            snapshot_count(snapshot, "pendingGcReleaseCount") == 0 &&
            snapshot_count(snapshot, "awaitingGcReleaseCount") == 0 &&
            snapshot_count(snapshot, "reservedRecordCount") == 1;
      }
      JsBradgeNativeVariantRecord *second_after_gc = require_v8_native_variant(
          isolate,
          registry,
          second,
          Variant::DICTIONARY);
      disposed_wrapper_tombstone_stable = disposed_wrapper_collected &&
          repeat_dispose_rejected;
      live_record_preserved_during_gc = disposed_wrapper_collected &&
          second_after_gc == second_record &&
          second_record != nullptr &&
          second_record->active &&
          second_record->generation == second_generation &&
          Dictionary(second_record->value).get("value", 0) == Variant(int64_t(2));
      call_wrapper_dispose(isolate, context, second);
    }
  }

  const bool pair_gc_drained = force_v8_native_variant_gc(isolate, registry);
  const Dictionary after_pair_gc = arena.snapshot();
  const int64_t pair_request_delta =
      snapshot_count(after_pair_gc, "gcReleaseRequestCount") -
      snapshot_count(before_pair, "gcReleaseRequestCount");
  const int64_t pair_direct_recycle_delta =
      snapshot_count(after_pair_gc, "gcDirectRecycleCount") -
      snapshot_count(before_pair, "gcDirectRecycleCount");
  const int64_t pair_enqueue_delta =
      snapshot_count(after_pair_gc, "gcEnqueueCount") -
      snapshot_count(before_pair, "gcEnqueueCount");
  const int64_t pair_drained_delta =
      snapshot_count(after_pair_gc, "drainedRecordCount") -
      snapshot_count(before_pair, "drainedRecordCount");
  disposed_wrapper_tombstone_stable = disposed_wrapper_tombstone_stable &&
      pair_gc_drained &&
      pair_request_delta == 0 &&
      pair_direct_recycle_delta == 0 &&
      pair_enqueue_delta == 0 &&
      pair_drained_delta == 0 &&
      snapshot_count(after_pair_gc, "explicitDisposeCount") -
          snapshot_count(before_pair, "explicitDisposeCount") == 2 &&
      snapshot_count(after_pair_gc, "explicitRecycledRecordCount") -
          snapshot_count(before_pair, "explicitRecycledRecordCount") == 2;

  const auto run_lifetime_install_failure = [&](bool inject_pending_exception) {
    const Dictionary before_failure = arena.snapshot();
    bool rejected_with_expected_exception = false;
    {
      v8::HandleScope failure_scope(isolate);
      v8::TryCatch try_catch(isolate);
      state->force_lifetime_install_failure = true;
      state->inject_pending_exception_on_lifetime_failure = inject_pending_exception;
      Array failed_value;
      failed_value.push_back(String("lifetime-install-failure"));
      const v8::MaybeLocal<v8::Object> failed = make_v8_native_variant_wrapper(
          state,
          isolate,
          context,
          registry,
          failed_value);
      state->force_lifetime_install_failure = false;
      state->inject_pending_exception_on_lifetime_failure = false;
      rejected_with_expected_exception = failed.IsEmpty() && exception_has_code(
          isolate,
          try_catch,
          inject_pending_exception
              ? "JSB_TEST_PENDING_LIFETIME_INSTALL_EXCEPTION"
              : "JSB_NATIVE_VALUE_ALLOCATION_FAILED");
      try_catch.Reset();
    }
    const bool gc_drained = force_v8_native_variant_gc(isolate, registry);
    const Dictionary after_failure = arena.snapshot();
    return rejected_with_expected_exception && gc_drained &&
        snapshot_has_no_reserved_records(after_failure) &&
        snapshot_count(after_failure, "explicitDisposeCount") -
            snapshot_count(before_failure, "explicitDisposeCount") == 1 &&
        snapshot_count(after_failure, "explicitRecycledRecordCount") -
            snapshot_count(before_failure, "explicitRecycledRecordCount") == 1 &&
        snapshot_count(after_failure, "gcReleaseRequestCount") -
            snapshot_count(before_failure, "gcReleaseRequestCount") == 0 &&
        snapshot_count(after_failure, "gcDirectRecycleCount") -
            snapshot_count(before_failure, "gcDirectRecycleCount") == 0 &&
        snapshot_count(after_failure, "gcEnqueueCount") -
            snapshot_count(before_failure, "gcEnqueueCount") == 0 &&
        snapshot_count(after_failure, "drainedRecordCount") -
            snapshot_count(before_failure, "drainedRecordCount") == 0;
  };
  lifetime_install_failure_single_release = run_lifetime_install_failure(false);
  pending_exception_preserved = run_lifetime_install_failure(true);

  constexpr int64_t stress_wrapper_target = 100000;
  constexpr int64_t stress_batch_size = 1000;
  int64_t stress_wrapper_count = 0;
  bool stress_calls_passed = true;
  const Dictionary stress_before = arena.snapshot();
  for (int64_t batch = 0;
       batch < stress_wrapper_target / stress_batch_size && stress_calls_passed;
       batch += 1) {
    {
      v8::HandleScope batch_scope(isolate);
      for (int64_t index = 0; index < stress_batch_size; index += 1) {
        Array stress_value;
        stress_value.push_back(batch * stress_batch_size + index);
        v8::Local<v8::Object> wrapper;
        if (!make_v8_native_variant_wrapper(
                state,
                isolate,
                context,
                registry,
                stress_value).ToLocal(&wrapper) ||
            !call_wrapper_dispose(isolate, context, wrapper)) {
          stress_calls_passed = false;
          break;
        }
        stress_wrapper_count += 1;
      }
    }
    if (stress_calls_passed &&
        !force_v8_native_variant_gc(isolate, registry)) {
      stress_calls_passed = false;
    }
  }
  const Dictionary stress_after = arena.snapshot();
  const bool stress_zero_leak = stress_calls_passed &&
      stress_wrapper_count == stress_wrapper_target &&
      snapshot_has_no_reserved_records(stress_after) &&
      snapshot_count(stress_after, "gcReleaseRequestCount") -
          snapshot_count(stress_before, "gcReleaseRequestCount") == 0 &&
      snapshot_count(stress_after, "gcDirectRecycleCount") -
          snapshot_count(stress_before, "gcDirectRecycleCount") == 0 &&
      snapshot_count(stress_after, "gcEnqueueCount") -
          snapshot_count(stress_before, "gcEnqueueCount") == 0 &&
      snapshot_count(stress_after, "drainedRecordCount") -
          snapshot_count(stress_before, "drainedRecordCount") == 0 &&
      snapshot_count(stress_after, "explicitDisposeCount") -
          snapshot_count(stress_before, "explicitDisposeCount") ==
              stress_wrapper_target &&
      snapshot_count(stress_after, "explicitRecycledRecordCount") -
          snapshot_count(stress_before, "explicitRecycledRecordCount") ==
              stress_wrapper_target;

  constexpr int64_t active_gc_wrapper_target = 10000;
  constexpr int64_t active_gc_batch_size = 1000;
  int64_t active_gc_wrapper_count = 0;
  bool active_gc_batches_passed = true;
  const Dictionary active_gc_before = arena.snapshot();
  for (int64_t batch = 0;
       batch < active_gc_wrapper_target / active_gc_batch_size &&
           active_gc_batches_passed;
       batch += 1) {
    const Dictionary batch_before = arena.snapshot();
    {
      v8::HandleScope batch_scope(isolate);
      for (int64_t index = 0; index < active_gc_batch_size; index += 1) {
        Array active_gc_value;
        active_gc_value.push_back(batch * active_gc_batch_size + index);
        v8::Local<v8::Object> wrapper;
        if (!make_v8_native_variant_wrapper(
                state,
                isolate,
                context,
                registry,
                active_gc_value).ToLocal(&wrapper)) {
          active_gc_batches_passed = false;
          break;
        }
        active_gc_wrapper_count += 1;
      }
    }
    if (!active_gc_batches_passed ||
        !force_v8_native_variant_gc(isolate, registry)) {
      active_gc_batches_passed = false;
      break;
    }
    const Dictionary batch_after = arena.snapshot();
    active_gc_batches_passed =
        snapshot_has_no_reserved_records(batch_after) &&
        snapshot_count(batch_after, "gcReleaseRequestCount") -
            snapshot_count(batch_before, "gcReleaseRequestCount") ==
                active_gc_batch_size &&
        snapshot_count(batch_after, "gcDirectRecycleCount") -
            snapshot_count(batch_before, "gcDirectRecycleCount") == 0 &&
        snapshot_count(batch_after, "gcEnqueueCount") -
            snapshot_count(batch_before, "gcEnqueueCount") ==
                active_gc_batch_size &&
        snapshot_count(batch_after, "drainedRecordCount") -
            snapshot_count(batch_before, "drainedRecordCount") ==
                active_gc_batch_size;
  }
  const Dictionary active_gc_after = arena.snapshot();
  const bool active_gc_deleter_exactly_once =
      active_gc_batches_passed &&
      active_gc_wrapper_count == active_gc_wrapper_target &&
      snapshot_count(active_gc_after, "gcReleaseRequestCount") -
          snapshot_count(active_gc_before, "gcReleaseRequestCount") ==
              active_gc_wrapper_target &&
      snapshot_count(active_gc_after, "gcDirectRecycleCount") -
          snapshot_count(active_gc_before, "gcDirectRecycleCount") == 0 &&
      snapshot_count(active_gc_after, "gcEnqueueCount") -
          snapshot_count(active_gc_before, "gcEnqueueCount") ==
              active_gc_wrapper_target &&
      snapshot_count(active_gc_after, "drainedRecordCount") -
          snapshot_count(active_gc_before, "drainedRecordCount") ==
              active_gc_wrapper_target;
  const bool active_gc_zero_leak = active_gc_deleter_exactly_once &&
      snapshot_has_no_reserved_records(active_gc_after) &&
      snapshot_count(active_gc_after, "explicitDisposeCount") ==
          snapshot_count(active_gc_before, "explicitDisposeCount");

  constexpr int64_t active_packed_gc_wrapper_target = 10000;
  constexpr int64_t active_packed_gc_batch_size = 1000;
  int64_t active_packed_gc_wrapper_count = 0;
  bool active_packed_gc_batches_passed = true;
  const Dictionary active_packed_gc_before = arena.snapshot();
  for (int64_t batch = 0;
       batch < active_packed_gc_wrapper_target / active_packed_gc_batch_size &&
           active_packed_gc_batches_passed;
       batch += 1) {
    const Dictionary batch_before = arena.snapshot();
    {
      v8::HandleScope batch_scope(isolate);
      for (int64_t index = 0; index < active_packed_gc_batch_size; index += 1) {
        PackedByteArray active_packed_gc_value;
        active_packed_gc_value.push_back(uint8_t(
            (batch * active_packed_gc_batch_size + index) & 0xff));
        v8::Local<v8::Object> wrapper;
        if (!make_v8_native_variant_wrapper(
                state,
                isolate,
                context,
                registry,
                active_packed_gc_value).ToLocal(&wrapper)) {
          active_packed_gc_batches_passed = false;
          break;
        }
        active_packed_gc_wrapper_count += 1;
      }
    }
    if (!active_packed_gc_batches_passed ||
        !force_v8_native_variant_gc(isolate, registry)) {
      active_packed_gc_batches_passed = false;
      break;
    }
    const Dictionary batch_after = arena.snapshot();
    active_packed_gc_batches_passed =
        snapshot_has_no_reserved_records(batch_after) &&
        snapshot_count(batch_after, "gcReleaseRequestCount") -
            snapshot_count(batch_before, "gcReleaseRequestCount") ==
                active_packed_gc_batch_size &&
        snapshot_count(batch_after, "gcDirectRecycleCount") -
            snapshot_count(batch_before, "gcDirectRecycleCount") ==
                active_packed_gc_batch_size &&
        snapshot_count(batch_after, "gcEnqueueCount") -
            snapshot_count(batch_before, "gcEnqueueCount") == 0 &&
        snapshot_count(batch_after, "drainedRecordCount") -
            snapshot_count(batch_before, "drainedRecordCount") == 0 &&
        snapshot_count(batch_after, "outstandingBackingStoreCount") == 0;
  }
  const Dictionary active_packed_gc_after = arena.snapshot();
  const bool active_packed_gc_direct_recycle =
      active_packed_gc_batches_passed &&
      active_packed_gc_wrapper_count == active_packed_gc_wrapper_target &&
      snapshot_count(active_packed_gc_after, "gcReleaseRequestCount") -
          snapshot_count(active_packed_gc_before, "gcReleaseRequestCount") ==
              active_packed_gc_wrapper_target &&
      snapshot_count(active_packed_gc_after, "gcDirectRecycleCount") -
          snapshot_count(active_packed_gc_before, "gcDirectRecycleCount") ==
              active_packed_gc_wrapper_target &&
      snapshot_count(active_packed_gc_after, "gcEnqueueCount") -
          snapshot_count(active_packed_gc_before, "gcEnqueueCount") == 0 &&
      snapshot_count(active_packed_gc_after, "drainedRecordCount") -
          snapshot_count(active_packed_gc_before, "drainedRecordCount") == 0 &&
      snapshot_count(active_packed_gc_after, "explicitDisposeCount") ==
          snapshot_count(active_packed_gc_before, "explicitDisposeCount") &&
      snapshot_count(active_packed_gc_after, "outstandingBackingStoreCount") == 0 &&
      snapshot_has_no_reserved_records(active_packed_gc_after);

  const Dictionary teardown_fixture = prepare_v8_native_variant_teardown_fixture(
      state,
      isolate,
      context,
      registry,
      4);
  const bool teardown_wrappers_created = bool(Variant(
      teardown_fixture.get("ok", false)));
  const Dictionary before_teardown = teardown_fixture.get(
      "beforeTeardown",
      Dictionary());

  report["correctTypeUnwrap"] = correct_type_unwrap;
  report["anyTypeUnwrap"] = any_type_unwrap;
  report["repeatDisposeRejected"] = repeat_dispose_rejected;
  report["explicitDisposeRecyclesImmediately"] = explicit_dispose_recycles_immediately;
  report["disposedWrapperTombstoneStable"] = disposed_wrapper_tombstone_stable;
  report["liveRecordPreservedDuringGc"] = live_record_preserved_during_gc;
  report["wrongObjectRejected"] = wrong_object_rejected;
  report["wrongTypeRejected"] = wrong_type_rejected;
  report["foreignRuntimeRejected"] = foreign_runtime_rejected;
  report["lifetimeStateHidden"] = lifetime_state_hidden;
  report["lifetimeInstallFailureSingleRelease"] = lifetime_install_failure_single_release;
  report["pendingExceptionPreserved"] = pending_exception_preserved;
  report["nonConfigurableGlobalInstallRejected"] =
      non_configurable_global_install_rejected;
  report["midInstallFailureLeavesNoState"] =
      mid_install_failure_leaves_no_state;
  report["uninstallPreservesState"] = uninstall_preserves_state;
  report["factoryDeactivateReinstallIdentityStable"] =
      factory_deactivate_reinstall_identity_stable;
  report["inactiveFactoryRejected"] = inactive_factory_rejected;
  report["reactivatedFactoryUsable"] = reactivated_factory_usable;
  report["oldInitializerBrandRemainsUsable"] =
      old_initializer_brand_remains_usable;
  report["stressWrapperCount"] = stress_wrapper_count;
  report["stressZeroLeak"] = stress_zero_leak;
  report["activeGcWrapperCount"] = active_gc_wrapper_count;
  report["activeGcZeroLeak"] = active_gc_zero_leak;
  report["activeGcDeleterExactlyOnce"] = active_gc_deleter_exactly_once;
  report["activePackedGcWrapperCount"] = active_packed_gc_wrapper_count;
  report["activePackedGcDirectRecycle"] = active_packed_gc_direct_recycle;
  report["teardownWrappersCreated"] = teardown_wrappers_created;
  report["beforeTeardown"] = before_teardown;
  report["stressArena"] = stress_after;
  report["activeGcArena"] = active_gc_after;
  report["activePackedGcArena"] = active_packed_gc_after;
  report["ok"] = initially_clean &&
      correct_type_unwrap &&
      any_type_unwrap &&
      repeat_dispose_rejected &&
      explicit_dispose_recycles_immediately &&
      disposed_wrapper_tombstone_stable &&
      live_record_preserved_during_gc &&
      wrong_object_rejected &&
      wrong_type_rejected &&
      foreign_runtime_rejected &&
      lifetime_state_hidden &&
      lifetime_install_failure_single_release &&
      pending_exception_preserved &&
      non_configurable_global_install_rejected &&
      mid_install_failure_leaves_no_state &&
      uninstall_preserves_state &&
      factory_deactivate_reinstall_identity_stable &&
      inactive_factory_rejected &&
      reactivated_factory_usable &&
      old_initializer_brand_remains_usable &&
      stress_zero_leak &&
      active_gc_zero_leak &&
      active_gc_deleter_exactly_once &&
      active_packed_gc_direct_recycle &&
      teardown_wrappers_created;
  return report;
}
#endif

} // namespace godot

#endif
