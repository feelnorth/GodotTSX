#include "v8_native_variant_wrapper.h"
#include "v8_native_variant_container_methods.h"
#include "v8_string_conversion.h"
#include "../../core/godottsx_bundle_crypto.h"

#if defined(GODOTTSX_WITH_V8)

#include <array>
#include <atomic>
#include <cstddef>
#include <cstdint>
#include <cstdlib>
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

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
std::atomic<int> g_v8_nv_bigint_instance_type{-1};
std::atomic<int> g_fast_nv_wrapper_layout_state{0};
std::atomic<int> g_fast_nv_external_instance_type{-1};
std::atomic<int> g_fast_nv_external_value_offset{-1};
#endif

namespace v8_nw_detail {}
using namespace v8_nw_detail;
namespace v8_nw_detail {

char v8_native_variant_disposed_lifetime_sentinel = 0;

void *v8_native_variant_disposed_lifetime_tag() {
  return &v8_native_variant_disposed_lifetime_sentinel;
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
#if defined(_MSC_VER)
#pragma code_seg(push, ".text$zz")
#endif
_NO_INLINE_ void ensure_fast_nv_wrapper_layout_verified(
    v8::Isolate *isolate,
    v8::Local<v8::Object> sample,
    void *expected_slot0,
    void *expected_slot1_ext_value) noexcept {
  if (g_fast_nv_wrapper_layout_state.load(std::memory_order_acquire) != 0 ||
      isolate == nullptr || sample.IsEmpty() || expected_slot0 == nullptr ||
      expected_slot1_ext_value == nullptr) {
    return;
  }
#if !GODOTTSX_SHIPPING
  if (const char *force_fail = std::getenv("JSB_TEST_FORCE_V8_CALIBRATION_FAIL");
      force_fail != nullptr && force_fail[0] == '1' && force_fail[1] == '\0') {
    g_fast_nv_wrapper_layout_state.store(-1, std::memory_order_release);
    return;
  }
#endif
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (context.IsEmpty()) return;
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  constexpr uint8_t kExactTwoEmbedderWords = static_cast<uint8_t>(
      (I::kJSAPIObjectWithEmbedderSlotsHeaderSize + 2 * I::kEmbedderDataSlotSize) /
      v8::internal::kApiTaggedSize);
  const auto matches_exact_two = [kExactTwoEmbedderWords](v8::Local<v8::Object> obj_local) -> bool {
    const A obj = v8::internal::ValueHelper::ValueAsAddress(*obj_local);
    if (!I::HasHeapObjectTag(obj)) return false;
    const A map = I::LoadMap(obj);
    if (map == v8::internal::kNullAddress) return false;
    const int instance_type = I::ReadRawField<uint16_t>(map, I::kMapInstanceTypeOffset);
    if (instance_type < I::kFirstJSApiObjectType ||
        instance_type > I::kLastJSApiObjectType) {
      return false;
    }
    const uint8_t instance_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize);
    const uint8_t inobj_start_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize + 1);
    return instance_words >= kExactTwoEmbedderWords &&
        inobj_start_words == kExactTwoEmbedderWords;
  };
  v8::HandleScope scope(isolate);
  v8::Local<v8::Object> plain_obj = v8::Object::New(isolate);
  v8::Local<v8::ObjectTemplate> tpl1 = v8::ObjectTemplate::New(isolate);
  tpl1->SetInternalFieldCount(1);
  v8::Local<v8::ObjectTemplate> tpl2 = v8::ObjectTemplate::New(isolate);
  tpl2->SetInternalFieldCount(2);
  v8::Local<v8::ObjectTemplate> tpl3 = v8::ObjectTemplate::New(isolate);
  tpl3->SetInternalFieldCount(3);
  v8::Local<v8::Object> obj1;
  v8::Local<v8::Object> obj2;
  v8::Local<v8::Object> obj3;
  v8::Local<v8::External> disposed_ext =
      v8::External::New(isolate, v8_native_variant_disposed_lifetime_tag());
  v8::Local<v8::BigInt> sample_bigint = v8::BigInt::New(isolate, 0);
  v8::Local<v8::Number> sample_number = v8::Number::New(isolate, 1.5);
  if (plain_obj.IsEmpty() || disposed_ext.IsEmpty() ||
      sample_bigint.IsEmpty() || sample_number.IsEmpty() ||
      !tpl1->NewInstance(context).ToLocal(&obj1) ||
      !tpl2->NewInstance(context).ToLocal(&obj2) ||
      !tpl3->NewInstance(context).ToLocal(&obj3)) {
    g_fast_nv_wrapper_layout_state.store(-1, std::memory_order_release);
    return;
  }
  obj2->SetInternalField(1, v8::Integer::NewFromUnsigned(isolate, 7u));
  const A raw_obj2 = v8::internal::ValueHelper::ValueAsAddress(*obj2);
  const A raw_obj2_slot1 = I::ReadRawField<A>(
      raw_obj2, I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize);
  const A raw_sample = v8::internal::ValueHelper::ValueAsAddress(*sample);
  const void *raw_slot0 = reinterpret_cast<void *>(
      I::ReadRawField<A>(raw_sample, I::kJSAPIObjectWithEmbedderSlotsHeaderSize));
  const A raw_slot1 = I::ReadRawField<A>(
      raw_sample, I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize);
  const A raw_disposed_ext = v8::internal::ValueHelper::ValueAsAddress(*disposed_ext);
  const A raw_plain = v8::internal::ValueHelper::ValueAsAddress(*plain_obj);
  const int ext_type = (I::HasHeapObjectTag(raw_disposed_ext))
      ? I::GetInstanceType(raw_disposed_ext)
      : -1;
  const bool verified =
      !matches_exact_two(plain_obj) &&
      !matches_exact_two(obj1) &&
      matches_exact_two(obj2) &&
      !I::HasHeapObjectTag(raw_obj2_slot1) &&
      !matches_exact_two(obj3) &&
      matches_exact_two(sample) &&
      raw_slot0 == expected_slot0 &&
      ext_type >= I::kFirstNonstringType &&
      ext_type != I::kOddballType &&
      I::HasHeapObjectTag(raw_slot1) &&
      I::GetInstanceType(raw_slot1) == ext_type &&
      I::HasHeapObjectTag(raw_disposed_ext) &&
      I::GetInstanceType(raw_plain) != ext_type &&
      disposed_ext->IsExternal() &&
      !plain_obj->IsExternal() &&
      !obj2->IsExternal();
  if (verified) {
    int ext_off = -1;
    const uintptr_t expected_a = reinterpret_cast<uintptr_t>(expected_slot1_ext_value);
    const uintptr_t expected_b =
        reinterpret_cast<uintptr_t>(v8_native_variant_disposed_lifetime_tag());
    for (int off : {
             1 * v8::internal::kApiTaggedSize,
             2 * v8::internal::kApiTaggedSize,
             3 * v8::internal::kApiTaggedSize,
             4 * v8::internal::kApiTaggedSize }) {
      if (I::ReadRawField<uintptr_t>(raw_slot1, off) == expected_a &&
          I::ReadRawField<uintptr_t>(raw_disposed_ext, off) == expected_b) {
        ext_off = (ext_off == -1) ? off : -2;
      }
    }
    g_fast_nv_external_instance_type.store(ext_type, std::memory_order_release);
    if (ext_off > 0) {
      g_fast_nv_external_value_offset.store(ext_off, std::memory_order_release);
    }
    const A raw_bi = v8::internal::ValueHelper::ValueAsAddress(*sample_bigint);
    const A raw_num = v8::internal::ValueHelper::ValueAsAddress(*sample_number);
    const int bi_type = I::HasHeapObjectTag(raw_bi) ? I::GetInstanceType(raw_bi) : -1;
    const int num_type = I::HasHeapObjectTag(raw_num) ? I::GetInstanceType(raw_num) : -1;
    const int plain_type = I::HasHeapObjectTag(raw_plain) ? I::GetInstanceType(raw_plain) : -1;
    if (bi_type >= I::kFirstNonstringType &&
        bi_type != I::kOddballType &&
        bi_type != ext_type &&
        bi_type != num_type &&
        bi_type != plain_type &&
        sample_bigint->IsBigInt() &&
        !sample_number->IsBigInt() &&
        !plain_obj->IsBigInt() &&
        !disposed_ext->IsBigInt()) {
      g_v8_nv_bigint_instance_type.store(bi_type, std::memory_order_release);
    }
  }
  g_fast_nv_wrapper_layout_state.store(verified ? 1 : -1, std::memory_order_release);
}
#if defined(_MSC_VER)
#pragma code_seg(pop)
#endif

_FORCE_INLINE_ int check_v8_nv_wrapper_exact_two_fields_fast(
    v8::Local<v8::Object> object) noexcept {
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  constexpr uint8_t kExactTwoEmbedderWords = static_cast<uint8_t>(
      (I::kJSAPIObjectWithEmbedderSlotsHeaderSize + 2 * I::kEmbedderDataSlotSize) /
      v8::internal::kApiTaggedSize);
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
  if (V8_UNLIKELY(!I::HasHeapObjectTag(obj))) return 0;
  const A map = I::LoadMap(obj);
  if (V8_UNLIKELY(map == v8::internal::kNullAddress)) return 0;
  const int instance_type = I::ReadRawField<uint16_t>(map, I::kMapInstanceTypeOffset);
  if (V8_LIKELY(instance_type >= I::kFirstJSApiObjectType &&
                instance_type <= I::kLastJSApiObjectType)) {
    const uint8_t instance_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize);
    const uint8_t inobj_start_words = I::ReadRawField<uint8_t>(map, v8::internal::kApiTaggedSize + 1);
    return (instance_words >= kExactTwoEmbedderWords &&
            inobj_start_words == kExactTwoEmbedderWords) ? 1 : 0;
  }
  return instance_type == I::kJSSpecialApiObjectType ? -1 : 0;
}

_FORCE_INLINE_ int check_v8_nv_wrapper_brand_fast(
    v8::Local<v8::Object> object) noexcept {
  const int fields_check = check_v8_nv_wrapper_exact_two_fields_fast(object);
  if (V8_UNLIKELY(fields_check <= 0)) return fields_check;
  const int ext_type = g_fast_nv_external_instance_type.load(std::memory_order_relaxed);
  if (V8_UNLIKELY(ext_type < 0)) return -1;
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
  const A raw_slot1 = I::ReadRawField<A>(
      obj, I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize);
  return (I::HasHeapObjectTag(raw_slot1) &&
          I::GetInstanceType(raw_slot1) == ext_type) ? 1 : 0;
}

_FORCE_INLINE_ GodotTSXNativeVariantRecord *read_nv_wrapper_slot0_fast(
    v8::Local<v8::Object> object) {
  if (V8_LIKELY(is_v8_nv_wrapper_fast_ready() && !object.IsEmpty())) {
    using A = v8::internal::Address;
    using I = v8::internal::Internals;
    const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
    if (V8_LIKELY(I::HasHeapObjectTag(obj))) {
      const A map = I::LoadMap(obj);
      if (V8_LIKELY(map != v8::internal::kNullAddress)) {
        const int instance_type = I::ReadRawField<uint16_t>(map, I::kMapInstanceTypeOffset);
        if (V8_LIKELY(instance_type >= I::kFirstJSApiObjectType &&
                      instance_type <= I::kLastJSApiObjectType)) {
          return reinterpret_cast<GodotTSXNativeVariantRecord *>(
              I::ReadRawField<A>(obj, I::kJSAPIObjectWithEmbedderSlotsHeaderSize));
        }
      }
    }
  }
  return static_cast<GodotTSXNativeVariantRecord *>(
      object->GetAlignedPointerFromInternalField(0));
}

_FORCE_INLINE_ int check_nv_wrapper_slot0_and_slot1_state_fast(
    v8::Local<v8::Object> object,
    const void *expected_record,
    const void *expected_state) noexcept {
  if (V8_UNLIKELY(!is_v8_nv_wrapper_fast_ready())) return -1;
  const int ext_off = g_fast_nv_external_value_offset.load(std::memory_order_relaxed);
  if (V8_UNLIKELY(ext_off <= 0)) return -1;
  const int fields_check = check_v8_nv_wrapper_exact_two_fields_fast(object);
  if (V8_UNLIKELY(fields_check <= 0)) return fields_check;
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
  if (reinterpret_cast<const void *>(
          I::ReadRawField<A>(obj, I::kJSAPIObjectWithEmbedderSlotsHeaderSize)) !=
      expected_record) {
    return 0;
  }
  const int ext_type = g_fast_nv_external_instance_type.load(std::memory_order_relaxed);
  if (V8_UNLIKELY(ext_type < 0)) return -1;
  const A raw_slot1 = I::ReadRawField<A>(
      obj, I::kJSAPIObjectWithEmbedderSlotsHeaderSize + I::kEmbedderDataSlotSize);
  if (!I::HasHeapObjectTag(raw_slot1) ||
      I::GetInstanceType(raw_slot1) != ext_type) {
    return 0;
  }
  return reinterpret_cast<const void *>(
      I::ReadRawField<uintptr_t>(raw_slot1, ext_off)) == expected_state ? 1 : 0;
}

_FORCE_INLINE_ bool write_nv_wrapper_slot0_fast(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    void *ptr) noexcept {
  if (V8_UNLIKELY(!is_v8_nv_wrapper_fast_ready() || isolate == nullptr ||
                  object.IsEmpty() ||
                  (reinterpret_cast<uintptr_t>(ptr) & uintptr_t(1)) != 0)) {
    return false;
  }
  if (V8_UNLIKELY(check_v8_nv_wrapper_exact_two_fields_fast(object) != 1)) {
    return false;
  }
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*object);
  constexpr int kSlot0Off = I::kJSAPIObjectWithEmbedderSlotsHeaderSize;
  const A old0 = I::ReadRawField<A>(obj, kSlot0Off);
  if (V8_UNLIKELY(I::HasHeapObjectTag(old0) &&
                  old0 != I::GetRoot(isolate, I::kUndefinedValueRootIndex))) {
    return false;
  }
  *reinterpret_cast<A *>(obj - v8::internal::kHeapObjectTag + kSlot0Off) =
      reinterpret_cast<A>(ptr);
  return true;
}
#endif

_FORCE_INLINE_ bool try_write_nv_wrapper_slot0_fast(
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    void *ptr) noexcept {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  return write_nv_wrapper_slot0_fast(isolate, object, ptr);
#else
  (void)isolate;
  (void)object;
  (void)ptr;
  return false;
#endif
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
void init_v8_native_variant_fast_cache(V8NativeVariantFastCache *cache) {
  if (cache == nullptr) return;
  cache->l1_count = 0;
  cache->l1_next = 0;
  cache->variant_data_offset = 0;
  cache->scratch_nil = Variant();
  cache->scratch_key_int = Variant(int64_t(0));
  cache->scratch_key_int_ptr = VariantInternal::get_int(&cache->scratch_key_int);
  cache->scratch_val_int = Variant(int64_t(0));
  cache->scratch_val_int_ptr = VariantInternal::get_int(&cache->scratch_val_int);
  cache->scratch_val_float = Variant(0.0);
  cache->scratch_val_float_ptr =
      VariantInternal::get_float(&cache->scratch_val_float);
  cache->scratch_val_bool = Variant(false);
  cache->scratch_val_bool_ptr =
      VariantInternal::get_bool(&cache->scratch_val_bool);
  cache->scratch_key_string = Variant(String());
  cache->scratch_key_string_ptr =
      VariantInternal::get_string(&cache->scratch_key_string);
  cache->scratch_val_string = Variant(String());
  cache->scratch_val_string_ptr =
      VariantInternal::get_string(&cache->scratch_val_string);
#if !GODOTTSX_SHIPPING
  if (const char *force_fail = std::getenv("JSB_TEST_FORCE_V8_CALIBRATION_FAIL");
      force_fail != nullptr && force_fail[0] == '1' && force_fail[1] == '\0') {
    return;
  }
#endif
  const auto offset_of = [](const Variant &v, const void *payload) -> ptrdiff_t {
    if (payload == nullptr) return -1;
    const ptrdiff_t diff =
        reinterpret_cast<const uint8_t *>(payload) -
        reinterpret_cast<const uint8_t *>(v._native_ptr());
    if (diff <= 0 || diff >= static_cast<ptrdiff_t>(sizeof(Variant)) ||
        (diff & 7) != 0) {
      return -1;
    }
    return diff;
  };
  Variant probe_str(String("a"));
  Variant probe_arr((Array()));
  Variant probe_dict((Dictionary()));
  const ptrdiff_t off_int = offset_of(cache->scratch_val_int, cache->scratch_val_int_ptr);
  const ptrdiff_t off_flt = offset_of(cache->scratch_val_float, cache->scratch_val_float_ptr);
  const ptrdiff_t off_bool = offset_of(cache->scratch_val_bool, cache->scratch_val_bool_ptr);
  const ptrdiff_t off_str = offset_of(probe_str, VariantInternal::get_string(&probe_str));
  const ptrdiff_t off_arr = offset_of(probe_arr, VariantInternal::get_array(&probe_arr));
  const ptrdiff_t off_dict = offset_of(probe_dict, VariantInternal::get_dictionary(&probe_dict));
  const auto type_matches = [](const Variant &v, Variant::Type expected) -> bool {
    return v.get_type() == expected &&
        *reinterpret_cast<const uint32_t *>(v._native_ptr()) ==
            static_cast<uint32_t>(expected);
  };
  if (off_int > 0 && off_int == off_flt && off_int == off_bool &&
      off_int == off_str && off_int == off_arr && off_int == off_dict &&
      type_matches(cache->scratch_nil, Variant::NIL) &&
      type_matches(cache->scratch_val_int, Variant::INT) &&
      type_matches(cache->scratch_val_float, Variant::FLOAT) &&
      type_matches(cache->scratch_val_bool, Variant::BOOL) &&
      type_matches(probe_str, Variant::STRING) &&
      type_matches(probe_arr, Variant::ARRAY) &&
      type_matches(probe_dict, Variant::DICTIONARY)) {
    cache->variant_data_offset = off_int;
  }
}

void clear_v8_native_variant_fast_cache(V8NativeVariantFastCache *cache) {
  if (cache == nullptr) return;
  for (auto &entry : cache->l1) {
    entry.key.Reset();
    entry.value = Variant();
  }
  cache->l1_count = 0;
  cache->l1_next = 0;
  cache->variant_data_offset = 0;
  cache->scratch_nil = Variant();
  cache->scratch_key_int = Variant();
  cache->scratch_key_int_ptr = nullptr;
  cache->scratch_val_int = Variant();
  cache->scratch_val_int_ptr = nullptr;
  cache->scratch_val_float = Variant();
  cache->scratch_val_float_ptr = nullptr;
  cache->scratch_val_bool = Variant();
  cache->scratch_val_bool_ptr = nullptr;
  cache->scratch_key_string = Variant();
  cache->scratch_key_string_ptr = nullptr;
  cache->scratch_val_string = Variant();
  cache->scratch_val_string_ptr = nullptr;
}
#endif

v8::Local<v8::String> make_v8_native_variant_string(
    v8::Isolate *isolate,
    const char *value) {
  return v8::String::NewFromUtf8(
      isolate,
      value,
      v8::NewStringType::kNormal).ToLocalChecked();
}

v8::Local<v8::String> make_v8_native_container_factory_prop_key(v8::Isolate *isolate) {
  JSB_SCOPED_OBF_STR(k_key, "__godottsxNativeContainerFactoriesV2", 0x52a2b301u);
  return make_v8_native_variant_string(isolate, k_key.c_str());
}

v8::Local<v8::String> make_v8_native_container_initializer_prop_key(v8::Isolate *isolate) {
  JSB_SCOPED_OBF_STR(k_key, "__godottsxNativeContainerInitializersV2", 0x52a2b302u);
  return make_v8_native_variant_string(isolate, k_key.c_str());
}

v8::Local<v8::String> make_v8_native_variant_prototype_marker_key(v8::Isolate *isolate) {
  JSB_SCOPED_OBF_STR(k_key, "__godottsxNativeVariantPrototypeV2", 0x52a2b303u);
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
    GodotTSXTypedBindingRegistry *registry) {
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

} // namespace v8_nw_detail

struct V8NativeContainerFactoryBinding {
  V8NativeVariantWrapperState *state = nullptr;
  Variant::Type type = Variant::NIL;
  const char *name = nullptr;
  bool requires_initializer = false;
  bool has_container_helpers = false;
};

struct V8NativeVariantLifetimeToken {
  V8NativeVariantWrapperState *state = nullptr;
  GodotTSXNativeVariantRecord *record = nullptr;
  uint64_t release_id = 0;
  v8::Global<v8::Object> wrapper;
  V8NativeVariantLifetimeToken *previous = nullptr;
  V8NativeVariantLifetimeToken *next = nullptr;
};

struct V8NativeVariantWrapperState {
  bool has_allocated_wrappers = false;
  GodotTSXTypedBindingRegistry *registry = nullptr;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  V8NativeVariantFastCache fast_cache;
#endif
  // These two External values are created once per runtime.  Wrapper
  // instances only publish one of the shared markers; the record keeps the
  // owner-thread token back pointer used to validate the live wrapper.
  v8::Global<v8::External> active_lifetime_marker;
  v8::Global<v8::External> disposed_lifetime_marker;
#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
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
  std::array<v8::Global<v8::Object>, Variant::VARIANT_MAX>
      container_boilerplates;
  v8::Global<v8::Object> container_factory_registry;
  V8NativeVariantLifetimeToken *lifetime_tokens = nullptr;
  // Explicitly disposed wrappers no longer own a weak handle, but their
  // small lifetime token can be reused by the next wrapper. The pool is
  // owner-thread-only; live weak callbacks still delete their token directly.
  std::vector<V8NativeVariantLifetimeToken *> free_lifetime_tokens;
  uint64_t lifetime_token_count = 0;
  bool container_factory_active = false;
  bool container_boilerplate_clone_disabled = false;
#ifdef DEBUG_ENABLED
  bool force_lifetime_install_failure = false;
  bool inject_pending_exception_on_lifetime_failure = false;
  int force_factory_install_failure_after = -1;
#endif
};
static_assert(offsetof(V8NativeVariantWrapperState, has_allocated_wrappers) == 0,
    "has_allocated_wrappers must remain at offset 0 for inline safepoint check");
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
static_assert(offsetof(V8NativeVariantWrapperState, registry) == sizeof(void *),
    "registry must remain at sizeof(void*) for inline fast callback access");
static_assert(offsetof(V8NativeVariantWrapperState, fast_cache) == 2 * sizeof(void *),
    "fast_cache must remain at 2*sizeof(void*) for inline fast callback access");

static void insert_v8_string_variant_l1(
    V8NativeVariantFastCache *cache,
    v8::Isolate *isolate,
    v8::Local<v8::String> flat_intern_key,
    const Variant &value) {
  const size_t idx = cache->l1_next++ & (V8NativeVariantFastCache::kL1Slots - 1);
  if (cache->l1_count < V8NativeVariantFastCache::kL1Slots) {
    cache->l1_count += 1;
  }
  auto &l1_slot = cache->l1[idx];
  l1_slot.key.Reset(isolate, flat_intern_key);
  l1_slot.value = value;
#if GODOTTSX_ENABLE_TEST_PROBES
  const auto *wrapper_state = reinterpret_cast<const V8NativeVariantWrapperState *>(
      reinterpret_cast<const uint8_t *>(cache) -
      offsetof(V8NativeVariantWrapperState, fast_cache));
  if (wrapper_state->registry != nullptr) {
    l1_slot.direct_eligible =
        wrapper_state->registry->last_v8_string_input_was_direct_for_test();
  }
#endif
}

const Variant *resolve_v8_string_variant_slow(
    V8NativeVariantFastCache *cache,
    v8::Isolate *isolate,
    v8::Local<v8::String> str,
    bool is_key_slot,
    bool allow_populate,
    std::optional<Variant> &out_local_fallback) {
  if (V8_UNLIKELY(cache == nullptr || isolate == nullptr || str.IsEmpty())) {
    if (isolate != nullptr && !str.IsEmpty()) {
      out_local_fallback.emplace(read_v8_primitive_string(isolate, str));
      return &(*out_local_fallback);
    }
    return nullptr;
  }
  if (allow_populate &&
      is_v8_flat_internalized_short_string_fast(isolate, str)) {
    const size_t idx =
        cache->l1_next++ & (V8NativeVariantFastCache::kL1Slots - 1);
    if (cache->l1_count < V8NativeVariantFastCache::kL1Slots) {
      cache->l1_count += 1;
    }
    auto &l1_slot = cache->l1[idx];
    l1_slot.key.Reset(isolate, str);
    l1_slot.value = Variant(read_v8_primitive_string(isolate, str));
#if GODOTTSX_ENABLE_TEST_PROBES
    const auto *wrapper_state = reinterpret_cast<const V8NativeVariantWrapperState *>(
        reinterpret_cast<const uint8_t *>(cache) -
        offsetof(V8NativeVariantWrapperState, fast_cache));
    if (wrapper_state->registry != nullptr) {
      l1_slot.direct_eligible =
          wrapper_state->registry->last_v8_string_input_was_direct_for_test();
    }
#endif
    return &l1_slot.value;
  }
  const int length = str->Length();
  String *scratch_ptr = is_key_slot ? cache->scratch_key_string_ptr
                                    : cache->scratch_val_string_ptr;
  if (V8_LIKELY(length <= 256 && scratch_ptr != nullptr)) {
    const v8::internal::Address raw =
        v8::internal::ValueHelper::ValueAsAddress(*str);
    const int inst_type = v8::internal::Internals::GetInstanceType(raw);
    read_v8_primitive_string_into_fast(isolate, str, inst_type, *scratch_ptr);
    return is_key_slot ? &cache->scratch_key_string : &cache->scratch_val_string;
  }
  out_local_fallback.emplace(read_v8_primitive_string(isolate, str));
  return &(*out_local_fallback);
}

void populate_v8_string_variant_cache_slow(
    V8NativeVariantFastCache *cache,
    v8::Isolate *isolate,
    v8::Local<v8::String> str,
    const Variant &value) {
  if (cache == nullptr || isolate == nullptr || str.IsEmpty()) return;
  if (!is_v8_flat_internalized_short_string_fast(isolate, str)) return;
  insert_v8_string_variant_l1(cache, isolate, str, value);
}
#endif

#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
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
  GodotTSXNativeVariantRecord *record =
      static_cast<GodotTSXNativeVariantRecord *>(deleter_data);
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
  GodotTSXNativeVariantRecord *record = token->record;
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
    GodotTSXNativeVariantRecord *record) {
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
  GodotTSXNativeVariantRecord *record = token->record;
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
    GodotTSXNativeVariantRecord *record = token->record;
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
    GodotTSXNativeVariantRecord *record) {
  if (state == nullptr || object.IsEmpty() || record == nullptr) {
    return nullptr;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  const int fast_check = check_nv_wrapper_slot0_and_slot1_state_fast(object, record, state);
  if (V8_LIKELY(fast_check >= 0)) {
    if (V8_UNLIKELY(fast_check == 0)) return nullptr;
    V8NativeVariantLifetimeToken *token =
        static_cast<V8NativeVariantLifetimeToken *>(record->lifetime_token);
    if (token == nullptr || token->state != state || token->record != record ||
        token->release_id == 0) {
      return nullptr;
    }
    return token;
  }
#endif
  if (object->InternalFieldCount() != 2 ||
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
    GodotTSXNativeVariantRecord *record) {
  if (state == nullptr || isolate == nullptr || object.IsEmpty() ||
      record == nullptr || state->registry == nullptr) {
    return false;
  }
#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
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
      const GodotTSXNativeVariantError error =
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
  const GodotTSXNativeVariantError error =
      state->registry->native_variants().dispose_and_recycle(
          record,
          token->release_id);
  if (error != JSB_NATIVE_VARIANT_OK) {
    record->lifetime_token = token;
    return false;
  }
  unwatch_v8_native_variant_wrapper(token);
  if (V8_UNLIKELY(!try_write_nv_wrapper_slot0_fast(isolate, object, nullptr))) {
    object->SetAlignedPointerInInternalField(0, nullptr);
  }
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
  for (v8::Global<v8::Object> &boilerplate : state->container_boilerplates) {
    boilerplate.Reset();
  }
  for (V8NativeContainerFactoryBinding &binding :
       state->container_factory_bindings) {
    binding = V8NativeContainerFactoryBinding();
  }
  state->container_factory_registry.Reset();
  state->container_factory_active = false;
  state->container_boilerplate_clone_disabled = false;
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
  for (const v8::Global<v8::Object> &boilerplate :
       state->container_boilerplates) {
    if (!boilerplate.IsEmpty()) return false;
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
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant value);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
bool initialize_v8_native_variant_wrapper_empty(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type type);
#endif

#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
bool install_v8_native_variant_backing_store(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Object> object,
    GodotTSXNativeVariantRecord *record,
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
#if GODOTTSX_NATIVE_CALL_SPEED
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
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  if (!initialize_v8_native_variant_wrapper_empty(
          state,
          isolate,
          state->registry,
          args.This(),
          type)) {
    return;
  }
#else
  if (!initialize_v8_native_variant_wrapper(
          state,
          isolate,
          state->registry,
          args.This(),
          make_empty_native_builtin(type))) {
    return;
  }
#endif
  if (args.Length() == 0 || !binding->requires_initializer) {
    args.GetReturnValue().Set(args.This());
    return;
  }

  GodotTSXNativeVariantRecord *record =
      static_cast<GodotTSXNativeVariantRecord *>(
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
#if GODOTTSX_NATIVE_CALL_SPEED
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
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry(state);
  // The callback is installed only on the native-container prototype, but
  // the public receiver still needs the wrapper-brand check.  Once that
  // shape is proven, speed builds can use the callback-trusted record path
  // and avoid the arena ownership-table lookup done by the generic route.
  // The trusted helper retains registry, runtime-id, active-state, and type
  // checks; compact builds keep the original full lookup.
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXNativeVariantRecord *record =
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
  GodotTSXNativeVariantRecord *record = require_v8_native_variant(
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
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  args.GetReturnValue().SetUndefined();
#else
  args.GetReturnValue().Set(v8::Undefined(isolate));
#endif
}

V8NativeVariantWrapperState *create_v8_native_variant_wrapper_state(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry) {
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
#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
  state->backing_store_private.Reset(isolate, v8::Private::New(isolate));
#endif
  if (state->active_lifetime_marker.IsEmpty() ||
      state->disposed_lifetime_marker.IsEmpty()
#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
      || state->backing_store_private.IsEmpty()
#endif
      ) {
    return nullptr;
  }
  state->free_lifetime_tokens.reserve(256);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  init_v8_native_variant_fast_cache(&state->fast_cache);
#endif
  return state.release();
}

void dispose_v8_native_variant_wrapper_state(
  V8NativeVariantWrapperState *state) {
  if (state == nullptr) return;
  release_all_v8_native_variant_watchers(state);
  clear_v8_native_container_factory_state(state);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  clear_v8_native_variant_fast_cache(&state->fast_cache);
#endif
  state->active_lifetime_marker.Reset();
  state->disposed_lifetime_marker.Reset();
#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
  state->backing_store_private.Reset();
#endif
  for (V8NativeVariantLifetimeToken *token : state->free_lifetime_tokens) {
    delete token;
  }
  state->free_lifetime_tokens.clear();
  delete state;
}

GodotTSXTypedBindingRegistry *get_v8_native_variant_wrapper_registry(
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
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant value) {
  bool valid_field_count = false;
  if (!object.IsEmpty()) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    if (V8_LIKELY(is_v8_nv_wrapper_fast_ready())) {
      const int fast_fc = check_v8_nv_wrapper_exact_two_fields_fast(object);
      valid_field_count = (fast_fc >= 0) ? (fast_fc == 1) : (object->InternalFieldCount() == 2);
    } else
#endif
    {
      valid_field_count = object->InternalFieldCount() == 2;
    }
  }
  if (state == nullptr || isolate == nullptr || registry == nullptr ||
      !valid_field_count ||
      state->registry != registry) {
    if (isolate != nullptr) {
      throw_v8_native_variant_error(
          isolate,
          "JSB_RUNTIME_MISMATCH",
          "Native Variant wrapper state is unavailable.");
    }
    return false;
  }

  GodotTSXNativeVariantArena *arena = &registry->native_variants();
  GodotTSXNativeVariantRecord *record = arena->allocate(std::move(value));
  if (record == nullptr) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "Native Variant record allocation failed.");
    return false;
  }
  state->has_allocated_wrappers = true;
#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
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

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  if (V8_UNLIKELY(!write_nv_wrapper_slot0_fast(isolate, object, record))) {
    object->SetAlignedPointerInInternalField(0, record);
  }
#else
  object->SetAlignedPointerInInternalField(0, record);
#endif
  object->SetInternalField(
      1,
      state->active_lifetime_marker.Get(isolate));
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  if (V8_UNLIKELY(g_fast_nv_wrapper_layout_state.load(std::memory_order_relaxed) == 0)) {
    ensure_fast_nv_wrapper_layout_verified(isolate, object, record, state);
  }
#endif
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

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
bool initialize_v8_native_variant_wrapper_empty(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type type) {
  bool valid_field_count = false;
  if (!object.IsEmpty()) {
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    if (V8_LIKELY(is_v8_nv_wrapper_fast_ready())) {
      const int fast_fc = check_v8_nv_wrapper_exact_two_fields_fast(object);
      valid_field_count =
          (fast_fc >= 0) ? (fast_fc == 1) : (object->InternalFieldCount() == 2);
    } else
#endif
    {
      valid_field_count = object->InternalFieldCount() == 2;
    }
  }
  if (state == nullptr || isolate == nullptr || registry == nullptr ||
      !valid_field_count || state->registry != registry) {
    if (isolate != nullptr) {
      throw_v8_native_variant_error(
          isolate,
          "JSB_RUNTIME_MISMATCH",
          "Native Variant wrapper state is unavailable.");
    }
    return false;
  }

  GodotTSXNativeVariantArena *arena = &registry->native_variants();
  GodotTSXNativeVariantRecord *record = arena->allocate_empty_builtin(type);
  if (V8_UNLIKELY(record == nullptr)) {
    record = arena->allocate(make_empty_native_builtin(type));
  }
  if (V8_UNLIKELY(record == nullptr)) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "Native Variant record allocation failed.");
    return false;
  }
  state->has_allocated_wrappers = true;
#if GODOTTSX_NATIVE_VARIANT_VALUE_FAST
  bool backing_store_owned_by_v8 = false;
  if (install_v8_native_variant_backing_store(
          state, isolate, object, record, backing_store_owned_by_v8)) {
    return true;
  }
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
      watch_v8_native_variant_wrapper(state, isolate, object, record);
  if (V8_UNLIKELY(lifetime == nullptr)) {
    arena->cancel_unpublished_record(record);
    throw_v8_native_variant_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "Native Variant weak lifetime allocation failed.");
    return false;
  }
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  if (V8_UNLIKELY(!write_nv_wrapper_slot0_fast(isolate, object, record))) {
    object->SetAlignedPointerInInternalField(0, record);
  }
#else
  object->SetAlignedPointerInInternalField(0, record);
#endif
  object->SetInternalField(1, state->active_lifetime_marker.Get(isolate));
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  if (V8_UNLIKELY(g_fast_nv_wrapper_layout_state.load(std::memory_order_relaxed) == 0)) {
    ensure_fast_nv_wrapper_layout_verified(isolate, object, record, state);
  }
#endif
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
  if (V8_UNLIKELY(!lifetime_installed)) {
    dispose_v8_native_variant_wrapper(state, isolate, object, record);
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
#endif

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
_NO_INLINE_ v8::Local<v8::Object> clone_v8_native_variant_boilerplate_zr(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    size_t type_index,
    v8::Local<v8::Object> expected_prototype) {
  if (state->container_boilerplate_clone_disabled) return v8::Local<v8::Object>();
  if (!state->container_boilerplates[type_index].IsEmpty()) {
    return state->container_boilerplates[type_index].Get(isolate)->Clone(isolate);
  }
  v8::Local<v8::Object> boilerplate;
  if (state->container_instance_templates[type_index]
          .Get(isolate)
          ->NewInstance(context)
          .ToLocal(&boilerplate) &&
      (boilerplate->GetPrototypeV2()->StrictEquals(expected_prototype) ||
       boilerplate->SetPrototype(context, expected_prototype).FromMaybe(false))) {
    v8::Local<v8::Object> probe_clone = boilerplate->Clone(isolate);
    if (!probe_clone.IsEmpty() &&
        probe_clone->InternalFieldCount() == 2 &&
        probe_clone->GetPrototypeV2()->StrictEquals(expected_prototype)) {
      state->container_boilerplates[type_index].Reset(isolate, boilerplate);
      return probe_clone;
    }
    state->container_boilerplate_clone_disabled = true;
    return boilerplate;
  }
  return v8::Local<v8::Object>();
}
#endif

v8::MaybeLocal<v8::Object> make_v8_native_variant_wrapper(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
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
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  object = clone_v8_native_variant_boilerplate_zr(
      state, isolate, context, type_index, expected_prototype);
  if (object.IsEmpty())
#endif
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
  if (object.IsEmpty()) return false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  if (V8_LIKELY(is_v8_nv_wrapper_fast_ready())) {
    const int fast_res = check_v8_nv_wrapper_brand_fast(object);
    if (V8_LIKELY(fast_res >= 0)) return fast_res == 1;
  }
#endif
  return object->InternalFieldCount() == 2 &&
      object->GetInternalField(1).As<v8::Value>()->IsExternal();
}

GodotTSXNativeVariantRecord *require_v8_native_variant(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type) {
  if (!is_v8_native_variant_wrapper(object)) {
    throw_v8_native_variant_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Expected a branded native Variant wrapper.");
    return nullptr;
  }

  GodotTSXNativeVariantRecord *record =
      static_cast<GodotTSXNativeVariantRecord *>(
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

GodotTSXNativeVariantRecord *require_v8_native_variant_callback(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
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

GodotTSXNativeVariantRecord *require_trusted_v8_native_variant_callback(
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> object,
    Variant::Type expected_type) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  GodotTSXNativeVariantRecord *record = read_nv_wrapper_slot0_fast(object);
#else
  GodotTSXNativeVariantRecord *record =
      static_cast<GodotTSXNativeVariantRecord *>(
          object->GetAlignedPointerFromInternalField(0));
#endif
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
    GodotTSXTypedBindingRegistry *registry,
    int wrapper_count) {
  Dictionary report;
  if (state == nullptr || isolate == nullptr || context.IsEmpty() || registry == nullptr ||
      wrapper_count <= 0) {
    report["ok"] = false;
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_FIXTURE_UNAVAILABLE";
    return report;
  }

  GodotTSXNativeVariantArena &arena = registry->native_variants();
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
              "__godottsxNativeVariantLifetimeTeardownFixture"),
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
    GodotTSXTypedBindingRegistry *registry) {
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
          GodotTSXNativeVariantRecord *initialized_record = nullptr;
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

  GodotTSXNativeVariantArena &arena = registry->native_variants();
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
    GodotTSXNativeVariantRecord *first_record = nullptr;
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
        GodotTSXNativeVariantRecord *any_record = require_v8_native_variant(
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
          GodotTSXNativeVariantRecord *wrong_type = require_v8_native_variant(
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
          GodotTSXNativeVariantRecord *wrong_object = require_v8_native_variant(
              isolate,
              registry,
              plain_object,
              Variant::ARRAY);
          wrong_object_rejected = wrong_object == nullptr &&
              exception_has_code(isolate, try_catch, "JSB_TYPE_MISMATCH");
          try_catch.Reset();
        }
        {
          GodotTSXTypedBindingRegistry foreign_registry;
          v8::TryCatch try_catch(isolate);
          GodotTSXNativeVariantRecord *foreign = require_v8_native_variant(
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
      GodotTSXNativeVariantRecord *second_record = require_v8_native_variant(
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
      GodotTSXNativeVariantRecord *second_after_gc = require_v8_native_variant(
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

#if !GODOTTSX_SHIPPING
void get_v8_external_layout_calibration_for_diagnostics(
    int &out_state,
    int &out_instance_type,
    int &out_value_offset) noexcept {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  out_state = g_fast_nv_wrapper_layout_state.load(std::memory_order_acquire);
  out_instance_type = g_fast_nv_external_instance_type.load(std::memory_order_acquire);
  out_value_offset = g_fast_nv_external_value_offset.load(std::memory_order_acquire);
#else
  out_state = 0;
  out_instance_type = -1;
  out_value_offset = -1;
#endif
}
#endif

} // namespace godot

#endif
