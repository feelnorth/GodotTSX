#pragma once

#include "../../core/godottsx_typed_binding_registry.h"

#if defined(GODOTTSX_WITH_V8)
#include <atomic>
#include <v8.h>

#ifndef GODOTTSX_NATIVE_VARIANT_VALUE_FAST
#define GODOTTSX_NATIVE_VARIANT_VALUE_FAST 0
#endif

namespace godot {

struct V8NativeVariantWrapperState;
static constexpr Variant::Type V8_NATIVE_VARIANT_ANY_TYPE = Variant::VARIANT_MAX;

V8NativeVariantWrapperState *create_v8_native_variant_wrapper_state(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry);
void dispose_v8_native_variant_wrapper_state(V8NativeVariantWrapperState *state);
GodotTSXTypedBindingRegistry *get_v8_native_variant_wrapper_registry(
    V8NativeVariantWrapperState *state);
inline bool has_allocated_v8_native_variant_wrappers(
    const V8NativeVariantWrapperState *state) noexcept {
  return state != nullptr && *reinterpret_cast<const bool *>(state);
}
bool install_v8_native_container_factory(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context);
bool uninstall_v8_native_container_factory(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context);

void v8_native_variant_dispose_callback(
    const v8::FunctionCallbackInfo<v8::Value> &args);

v8::MaybeLocal<v8::Object> make_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    Variant value);

bool is_v8_native_variant_wrapper(v8::Local<v8::Object> object);

GodotTSXNativeVariantRecord *require_v8_native_variant(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);
GodotTSXNativeVariantRecord *require_v8_native_variant_callback(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);
GodotTSXNativeVariantRecord *require_trusted_v8_native_variant_callback(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type);

#ifdef DEBUG_ENABLED
Dictionary run_v8_native_variant_lifetime_self_test(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry);
Dictionary prepare_v8_native_variant_teardown_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    int wrapper_count);
#endif

#if !GODOTTSX_SHIPPING
void get_v8_external_layout_calibration_for_diagnostics(
    int &out_state,
    int &out_instance_type,
    int &out_value_offset) noexcept;
#endif

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
#include <godot_cpp/variant/variant_internal.hpp>
#include <array>
#include <cstddef>
#include <cstdint>
#include <optional>

extern std::atomic<int> g_v8_nv_bigint_instance_type;
extern std::atomic<int> g_fast_nv_wrapper_layout_state;
extern std::atomic<int> g_fast_nv_external_instance_type;
extern std::atomic<int> g_fast_nv_external_value_offset;

struct V8NativeVariantStringCacheEntry {
  v8::Global<v8::String> key;
  Variant value;
#if GODOTTSX_ENABLE_TEST_PROBES
  bool direct_eligible = true;
#endif
};

struct V8NativeVariantFastCache {
  static constexpr size_t kL1Slots = 16;
  std::array<V8NativeVariantStringCacheEntry, kL1Slots> l1;
  uint8_t l1_count = 0;
  uint8_t l1_next = 0;
  ptrdiff_t variant_data_offset = 0;
  Variant scratch_nil;
  Variant scratch_key_int;
  int64_t *scratch_key_int_ptr = nullptr;
  Variant scratch_val_int;
  int64_t *scratch_val_int_ptr = nullptr;
  Variant scratch_val_float;
  double *scratch_val_float_ptr = nullptr;
  Variant scratch_val_bool;
  bool *scratch_val_bool_ptr = nullptr;
  Variant scratch_key_string;
  String *scratch_key_string_ptr = nullptr;
  Variant scratch_val_string;
  String *scratch_val_string_ptr = nullptr;
};

_FORCE_INLINE_ bool is_v8_nv_wrapper_fast_ready() noexcept {
  return g_fast_nv_wrapper_layout_state.load(std::memory_order_relaxed) == 1;
}

_FORCE_INLINE_ void *extract_v8_external_value_fast(
    v8::Local<v8::Value> data) noexcept {
  if (V8_UNLIKELY(!is_v8_nv_wrapper_fast_ready() || data.IsEmpty())) {
    return nullptr;
  }
  const int ext_type =
      g_fast_nv_external_instance_type.load(std::memory_order_relaxed);
  const int ext_off =
      g_fast_nv_external_value_offset.load(std::memory_order_relaxed);
  if (V8_UNLIKELY(ext_type < 0 || ext_off <= 0)) return nullptr;
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  const A raw = v8::internal::ValueHelper::ValueAsAddress(*data);
  if (V8_UNLIKELY(!I::HasHeapObjectTag(raw) ||
                  I::GetInstanceType(raw) != ext_type)) {
    return nullptr;
  }
  return reinterpret_cast<void *>(I::ReadRawField<uintptr_t>(raw, ext_off));
}

_FORCE_INLINE_ GodotTSXTypedBindingRegistry *
get_v8_native_variant_wrapper_registry_fast(
    V8NativeVariantWrapperState *state) noexcept {
  return state == nullptr
      ? nullptr
      : *reinterpret_cast<GodotTSXTypedBindingRegistry *const *>(
            reinterpret_cast<const uint8_t *>(state) + sizeof(void *));
}

_FORCE_INLINE_ V8NativeVariantFastCache *get_v8_native_variant_fast_cache(
    V8NativeVariantWrapperState *state) noexcept {
  return state == nullptr
      ? nullptr
      : reinterpret_cast<V8NativeVariantFastCache *>(
            reinterpret_cast<uint8_t *>(state) + 2 * sizeof(void *));
}

_FORCE_INLINE_ uint32_t fast_variant_type(
    const V8NativeVariantFastCache *cache,
    const Variant &value) noexcept {
  if (V8_LIKELY(cache != nullptr && cache->variant_data_offset > 0)) {
    return *reinterpret_cast<const uint32_t *>(value._native_ptr());
  }
  return static_cast<uint32_t>(value.get_type());
}

template <typename T>
_FORCE_INLINE_ T *fast_variant_payload_ptr(
    const V8NativeVariantFastCache *cache,
    Variant *value) noexcept {
  if (V8_LIKELY(cache != nullptr && cache->variant_data_offset > 0)) {
    return reinterpret_cast<T *>(
        reinterpret_cast<uint8_t *>(value->_native_ptr()) +
        cache->variant_data_offset);
  }
  return VariantInternal::get_internal_value<T>(value);
}

template <typename T>
_FORCE_INLINE_ const T *fast_variant_payload_ptr(
    const V8NativeVariantFastCache *cache,
    const Variant *value) noexcept {
  if (V8_LIKELY(cache != nullptr && cache->variant_data_offset > 0)) {
    return reinterpret_cast<const T *>(
        reinterpret_cast<const uint8_t *>(value->_native_ptr()) +
        cache->variant_data_offset);
  }
  return VariantInternal::get_internal_value<T>(value);
}

_FORCE_INLINE_ GodotTSXNativeVariantRecord *try_require_v8_native_variant_fast(
    const V8NativeVariantFastCache *cache,
    v8::Local<v8::Object> object,
    GodotTSXTypedBindingRegistry *registry,
    Variant::Type expected_type) noexcept {
  if (V8_UNLIKELY(!is_v8_nv_wrapper_fast_ready() || object.IsEmpty() ||
                  registry == nullptr)) {
    return nullptr;
  }
  const int ext_type =
      g_fast_nv_external_instance_type.load(std::memory_order_relaxed);
  if (V8_UNLIKELY(ext_type < 0)) return nullptr;
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  constexpr uint8_t kExactTwoEmbedderWords = static_cast<uint8_t>(
      (I::kJSAPIObjectWithEmbedderSlotsHeaderSize +
       2 * I::kEmbedderDataSlotSize) /
      v8::internal::kApiTaggedSize);
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
  if (V8_UNLIKELY(!I::HasHeapObjectTag(obj))) return nullptr;
  const A map = I::LoadMap(obj);
  if (V8_UNLIKELY(map == v8::internal::kNullAddress)) return nullptr;
  const int instance_type =
      I::ReadRawField<uint16_t>(map, I::kMapInstanceTypeOffset);
  if (V8_UNLIKELY(instance_type < I::kFirstJSApiObjectType ||
                  instance_type > I::kLastJSApiObjectType)) {
    return nullptr;
  }
  const uint8_t instance_words =
      I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize);
  const uint8_t inobj_start_words =
      I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize + 1);
  if (V8_UNLIKELY(instance_words < kExactTwoEmbedderWords ||
                  inobj_start_words != kExactTwoEmbedderWords)) {
    return nullptr;
  }
  const A raw_slot1 = I::ReadRawField<A>(
      obj,
      I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize);
  if (V8_UNLIKELY(!I::HasHeapObjectTag(raw_slot1) ||
                  I::GetInstanceType(raw_slot1) != ext_type)) {
    return nullptr;
  }
  GodotTSXNativeVariantRecord *record =
      reinterpret_cast<GodotTSXNativeVariantRecord *>(I::ReadRawField<A>(
          obj, I::kJSAPIObjectWithEmbedderSlotsHeaderSize));
  if (V8_UNLIKELY(record == nullptr || record->registry != registry ||
                  record->runtime_id !=
                      registry->native_variants().owner_thread_runtime_id() ||
                  !record->active)) {
    return nullptr;
  }
  if (expected_type != V8_NATIVE_VARIANT_ANY_TYPE &&
      fast_variant_type(cache, record->value) !=
          static_cast<uint32_t>(expected_type)) {
    return nullptr;
  }
  return record;
}

_FORCE_INLINE_ const Variant *try_lookup_v8_string_variant_l1_fast(
    const V8NativeVariantFastCache *cache,
    v8::Local<v8::String> str
#if GODOTTSX_ENABLE_TEST_PROBES
    , bool *out_direct_eligible = nullptr
#endif
    ) noexcept {
  if (V8_UNLIKELY(cache == nullptr || cache->l1_count == 0 || str.IsEmpty())) {
    return nullptr;
  }
  const size_t limit = cache->l1_count;
  for (size_t i = 0; i < limit; ++i) {
    const auto &entry = cache->l1[i];
    if (!entry.key.IsEmpty() && entry.key == str) {
#if GODOTTSX_ENABLE_TEST_PROBES
      if (out_direct_eligible != nullptr) {
        *out_direct_eligible = entry.direct_eligible;
      }
#endif
      return &entry.value;
    }
  }
  return nullptr;
}

const Variant *resolve_v8_string_variant_slow(
    V8NativeVariantFastCache *cache,
    v8::Isolate *isolate,
    v8::Local<v8::String> str,
    bool is_key_slot,
    bool allow_populate,
    std::optional<Variant> &out_local_fallback);
void populate_v8_string_variant_cache_slow(
    V8NativeVariantFastCache *cache,
    v8::Isolate *isolate,
    v8::Local<v8::String> str,
    const Variant &value);
#endif

} // namespace godot
#endif
