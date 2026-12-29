#include "v8_native_variant_container_methods.h"

#if defined(GODOTTSX_WITH_V8)

#include "v8_native_variant_wrapper.h"
#include "v8_string_conversion.h"
#include "v8_typed_bindings.h"

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_color_array.hpp>
#include <godot_cpp/variant/packed_float32_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_int64_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/packed_vector2_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_vector4_array.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/utility_functions.hpp>
#include <godot_cpp/variant/variant_internal.hpp>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <limits>
#include <string>
#include <utility>
#include <vector>

namespace godot {

namespace v8_cm_detail {}
using namespace v8_cm_detail;
namespace v8_cm_detail {

constexpr int64_t GODOTTSX_MAX_SAFE_INTEGER = 9007199254740991LL;
constexpr size_t GODOTTSX_VARIANT_SNAPSHOT_MAX_DEPTH = 64;
constexpr size_t GODOTTSX_VARIANT_SNAPSHOT_MAX_NODES = 4096;

v8::Local<v8::String> make_string(v8::Isolate *isolate, const char *value) {
  return v8::String::NewFromUtf8(
      isolate,
      value,
      v8::NewStringType::kInternalized).ToLocalChecked();
}

void throw_container_error(
    v8::Isolate *isolate,
    const char *code,
    const char *message) {
  if (isolate->HasPendingException()) return;
  const std::string text =
      std::string("JSB_TYPED_BINDING_CALLBACK_FAILED:") + code + ":" + message;
  isolate->ThrowException(v8::Exception::TypeError(
      v8::String::NewFromUtf8(
          isolate,
          text.c_str(),
          v8::NewStringType::kNormal).ToLocalChecked()));
}

V8NativeVariantWrapperState *callback_state(v8::Local<v8::Value> data) {
  return data->IsExternal()
      ? static_cast<V8NativeVariantWrapperState *>(
            data.As<v8::External>()->Value())
      : nullptr;
}

GodotTSXTypedBindingRegistry *callback_registry(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8NativeVariantWrapperState **out_state = nullptr
#endif
    ) {
  V8NativeVariantWrapperState *state = callback_state(data);
#if GODOTTSX_NATIVE_CALL_SPEED
  // Share only this callback's private metadata decode, never receiver liveness.
  if (out_state != nullptr) *out_state = state;
#endif
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry(state);
  if (registry == nullptr) {
    throw_container_error(
        isolate,
        "JSB_RUNTIME_MISMATCH",
        "Native Variant wrapper runtime state is unavailable.");
  }
  return registry;
}

bool is_packed_type(Variant::Type type) {
  switch (type) {
    case Variant::PACKED_BYTE_ARRAY:
    case Variant::PACKED_INT32_ARRAY:
    case Variant::PACKED_INT64_ARRAY:
    case Variant::PACKED_FLOAT32_ARRAY:
    case Variant::PACKED_FLOAT64_ARRAY:
    case Variant::PACKED_STRING_ARRAY:
    case Variant::PACKED_VECTOR2_ARRAY:
    case Variant::PACKED_VECTOR3_ARRAY:
    case Variant::PACKED_VECTOR4_ARRAY:
    case Variant::PACKED_COLOR_ARRAY:
      return true;
    default:
      return false;
  }
}

bool is_container_type(Variant::Type type) {
  return type == Variant::ARRAY || type == Variant::DICTIONARY ||
      is_packed_type(type);
}

const char *godot_type_name(Variant::Type type) {
  switch (type) {
    case Variant::ARRAY: return "Array";
    case Variant::DICTIONARY: return "Dictionary";
    case Variant::PACKED_BYTE_ARRAY: return "PackedByteArray";
    case Variant::PACKED_INT32_ARRAY: return "PackedInt32Array";
    case Variant::PACKED_INT64_ARRAY: return "PackedInt64Array";
    case Variant::PACKED_FLOAT32_ARRAY: return "PackedFloat32Array";
    case Variant::PACKED_FLOAT64_ARRAY: return "PackedFloat64Array";
    case Variant::PACKED_STRING_ARRAY: return "PackedStringArray";
    case Variant::PACKED_VECTOR2_ARRAY: return "PackedVector2Array";
    case Variant::PACKED_VECTOR3_ARRAY: return "PackedVector3Array";
    case Variant::PACKED_VECTOR4_ARRAY: return "PackedVector4Array";
    case Variant::PACKED_COLOR_ARRAY: return "PackedColorArray";
    default: return nullptr;
  }
}

GodotTSXNativeVariantRecord *require_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    v8::Local<v8::Object> receiver,
    GodotTSXTypedBindingRegistry **out_registry = nullptr,
    Variant::Type *out_type = nullptr
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8NativeVariantWrapperState **out_state = nullptr
#endif
    ) {
  GodotTSXTypedBindingRegistry *registry = callback_registry(isolate, data
#if GODOTTSX_NATIVE_CALL_SPEED
      , out_state
#endif
      );
  if (registry == nullptr) return nullptr;
  if (out_registry != nullptr) *out_registry = registry;
  GodotTSXNativeVariantRecord *record = require_v8_native_variant_callback(
      isolate,
      registry,
      receiver,
      V8_NATIVE_VARIANT_ANY_TYPE);
  if (record == nullptr) return nullptr;
  const Variant::Type type = record->value.get_type();
  if (!is_container_type(type)) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Native Variant wrapper is not a supported container.");
    return nullptr;
  }
  if (out_type != nullptr) *out_type = type;
  return record;
}

Variant::Type container_type_in_input_segment(
    GodotTSXNativeVariantRecord *record, Variant::Type admitted_type) {
#if GODOTTSX_NATIVE_CALL_SPEED
  return admitted_type;
#else
  return record->value.get_type();
#endif
}

GodotTSXNativeVariantRecord *require_typed_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Value> data,
    v8::Local<v8::Object> receiver,
    Variant::Type expected_type,
    GodotTSXTypedBindingRegistry **out_registry = nullptr
#if GODOTTSX_NATIVE_CALL_SPEED
    , V8NativeVariantWrapperState **out_state = nullptr
#endif
    ) {
  GodotTSXTypedBindingRegistry *registry = callback_registry(isolate, data
#if GODOTTSX_NATIVE_CALL_SPEED
      , out_state
#endif
      );
  if (registry == nullptr) return nullptr;
  if (out_registry != nullptr) *out_registry = registry;
  return require_v8_native_variant_callback(
      isolate,
      registry,
      receiver,
      expected_type);
}

#if GODOTTSX_NATIVE_CALL_SPEED
v8::Local<v8::Object> resolve_explicit_native_receiver(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    int &argument_offset,
    bool &shape_validated) {
  argument_offset = 0;
  shape_validated = is_v8_native_variant_wrapper(args.This());
  if (shape_validated) return args.This();
  if (args.Length() > 0 && args[0]->IsObject()) {
    v8::Local<v8::Object> explicit_receiver = args[0].As<v8::Object>();
    if (is_v8_native_variant_wrapper(explicit_receiver)) {
      argument_offset = 1;
      shape_validated = true;
      return explicit_receiver;
    }
  }
  return args.This();
}

GodotTSXNativeVariantRecord *require_mutating_receiver(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    Variant::Type expected_type,
    int &argument_offset,
    GodotTSXTypedBindingRegistry **out_registry = nullptr,
    Variant::Type *out_type = nullptr) {
  bool shape_validated = false;
  v8::Local<v8::Object> receiver = resolve_explicit_native_receiver(
      args, argument_offset, shape_validated);
  v8::Isolate *isolate = args.GetIsolate();
  // No user code/argument conversion occurs between shape selection and this
  // validation. Shape is NOT a lifetime proof: keep the existing record checks.
  GodotTSXTypedBindingRegistry *registry = callback_registry(isolate, args.Data());
  if (registry == nullptr) return nullptr;
  if (out_registry != nullptr) *out_registry = registry;
  GodotTSXNativeVariantRecord *record = shape_validated
      ? require_trusted_v8_native_variant_callback(isolate, registry, receiver, expected_type)
      : require_v8_native_variant_callback(isolate, registry, receiver, expected_type);
  if (record == nullptr) return nullptr;
  if (expected_type == V8_NATIVE_VARIANT_ANY_TYPE) {
    const Variant::Type type = record->value.get_type();
    if (!is_container_type(type)) {
      throw_container_error(isolate, "JSB_TYPE_MISMATCH",
          "Native Variant wrapper is not a supported container.");
      return nullptr;
    }
    if (out_type != nullptr) *out_type = type;
  }
  return record;
}
#else
v8::Local<v8::Object> resolve_explicit_native_receiver(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    int &argument_offset) {
  argument_offset = 0;
  if (is_v8_native_variant_wrapper(args.This())) return args.This();
  if (args.Length() > 0 && args[0]->IsObject()) {
    v8::Local<v8::Object> explicit_receiver = args[0].As<v8::Object>();
    if (is_v8_native_variant_wrapper(explicit_receiver)) {
      argument_offset = 1;
      return explicit_receiver;
    }
  }
  return args.This();
}
#endif

bool read_index(
    v8::Isolate *isolate,
    const v8::FunctionCallbackInfo<v8::Value> &args,
    int64_t size,
    int64_t &out_index,
    int argument_offset = 0) {
  if (args.Length() <= argument_offset) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Container index must be a signed integer.");
    return false;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  const v8::Local<v8::Value> idx_val = args[argument_offset];
  const v8::internal::Address raw_idx =
      v8::internal::ValueHelper::ValueAsAddress(*idx_val);
  if (V8_LIKELY(!v8::internal::Internals::HasHeapObjectTag(raw_idx))) {
    out_index = int64_t(v8::internal::Internals::SmiValue(raw_idx));
  } else {
    if (!idx_val->IsInt32()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Container index must be a signed integer.");
      return false;
    }
    out_index = int64_t(idx_val.As<v8::Int32>()->Value());
  }
#else
  if (!args[argument_offset]->IsInt32()) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Container index must be a signed integer.");
    return false;
  }
  out_index = int64_t(args[argument_offset].As<v8::Int32>()->Value());
#endif
  if (out_index < 0 || out_index >= size) {
    throw_container_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "Container index is out of range.");
    return false;
  }
  return true;
}

bool convert_variant_argument(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    V8NativeVariantInput &out_value) {
  if (v8_value_to_godot_variant_input(
          isolate,
          context,
          registry,
          value,
          out_value)) {
    return true;
  }
  throw_container_error(
      isolate,
      "JSB_TYPE_MISMATCH",
      "Value cannot be converted to a Godot Variant.");
  return false;
}

bool validate_container_receiver_after_input(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    GodotTSXTypedBindingRegistry *registry,
    GodotTSXNativeVariantRecord *record,
    int argument_offset,
    v8::Local<v8::Value> input) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  const v8::internal::Address raw_in =
      v8::internal::ValueHelper::ValueAsAddress(*input);
  if (!v8::internal::Internals::HasHeapObjectTag(raw_in) ||
      v8::internal::Internals::GetInstanceType(raw_in) <
          v8::internal::Internals::kFirstNonstringType) {
    return true;
  }
#endif
  // Primitive conversion cannot call a JS getter. Object conversion can dispose
  // the receiver and recycle its record even while this callback is on stack.
  if (!input->IsObject()) return true;
  v8::Local<v8::Object> receiver = argument_offset == 0
      ? args.This() : args[0].As<v8::Object>();
  GodotTSXNativeVariantRecord *current = require_v8_native_variant_callback(
      args.GetIsolate(), registry, receiver, V8_NATIVE_VARIANT_ANY_TYPE);
  if (current == nullptr) return false;
  if (current != record) {
    throw_container_error(args.GetIsolate(), "JSB_OBJECT_DISPOSED",
        "Native container receiver changed during input conversion.");
    return false;
  }
  return true;
}

bool convert_variant_argument_for_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    V8NativeVariantInput &out_value,
    const v8::FunctionCallbackInfo<v8::Value> &args,
    GodotTSXNativeVariantRecord *record,
    int argument_offset) {
  return convert_variant_argument(isolate, context, registry, value, out_value) &&
      validate_container_receiver_after_input(
          args, registry, record, argument_offset, value);
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
_FORCE_INLINE_ bool is_v8_smi_or_string_fast(v8::Local<v8::Value> value) noexcept {
#if !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  const v8::internal::Address raw =
      v8::internal::ValueHelper::ValueAsAddress(*value);
  return !v8::internal::Internals::HasHeapObjectTag(raw) ||
      v8::internal::Internals::GetInstanceType(raw) <
          v8::internal::Internals::kFirstNonstringType;
#else
  (void)value;
  return false;
#endif
}
#endif

v8::MaybeLocal<v8::Value> public_variant_value(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value) {
  v8::Local<v8::Value> scalar_value;
  if (try_godot_scalar_variant_to_v8_value(
          isolate, context, value, scalar_value)) {
    return scalar_value;
  }
  if (context.IsEmpty()) context = isolate->GetCurrentContext();
  if (is_container_type(value.get_type())) {
    v8::Local<v8::Object> wrapper;
    if (!make_v8_native_variant_wrapper(
            state,
            isolate,
            context,
            registry,
            value).ToLocal(&wrapper)) {
      return v8::MaybeLocal<v8::Value>();
    }
    return wrapper;
  }
  return godot_variant_to_v8_value(
      isolate,
      context,
      registry,
      value);
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
_NO_INLINE_ void set_public_variant_return(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    v8::ReturnValue<v8::Value> return_value) {
  switch (*reinterpret_cast<const uint32_t *>(value._native_ptr())) {
    case Variant::NIL:
      return_value.SetUndefined();
      return;
    case Variant::BOOL:
      return_value.Set(*VariantInternal::get_bool(&value));
      return;
    case Variant::INT: {
      const int64_t iv = *VariantInternal::get_int(&value);
      if (V8_LIKELY(iv >= int64_t(std::numeric_limits<int32_t>::min()) &&
                    iv <= int64_t(std::numeric_limits<int32_t>::max()))) {
        return_value.Set(static_cast<int32_t>(iv));
        return;
      }
      break;
    }
    case Variant::FLOAT:
      return_value.Set(*VariantInternal::get_float(&value));
      return;
    case Variant::STRING:
      return_value.Set(make_v8_string(isolate, *VariantInternal::get_string(&value)));
      return;
    default:
      break;
  }
  if (context.IsEmpty()) context = isolate->GetCurrentContext();
  v8::Local<v8::Value> result;
  if (public_variant_value(state, isolate, context, registry, value).ToLocal(&result)) {
    return_value.Set(result);
  }
}
#endif

bool is_lossless_dictionary_key_type(const Variant &key) {
  switch (key.get_type()) {
    case Variant::NIL:
    case Variant::BOOL:
    case Variant::INT:
    case Variant::FLOAT:
    case Variant::STRING:
    case Variant::STRING_NAME:
    case Variant::NODE_PATH:
    case Variant::VECTOR2:
    case Variant::VECTOR2I:
    case Variant::RECT2:
    case Variant::RECT2I:
    case Variant::VECTOR3:
    case Variant::VECTOR3I:
    case Variant::TRANSFORM2D:
    case Variant::VECTOR4:
    case Variant::VECTOR4I:
    case Variant::PLANE:
    case Variant::QUATERNION:
    case Variant::AABB:
    case Variant::BASIS:
    case Variant::TRANSFORM3D:
    case Variant::PROJECTION:
    case Variant::COLOR:
    case Variant::ARRAY:
    case Variant::DICTIONARY:
    case Variant::PACKED_BYTE_ARRAY:
    case Variant::PACKED_INT32_ARRAY:
    case Variant::PACKED_INT64_ARRAY:
    case Variant::PACKED_FLOAT32_ARRAY:
    case Variant::PACKED_FLOAT64_ARRAY:
    case Variant::PACKED_STRING_ARRAY:
    case Variant::PACKED_VECTOR2_ARRAY:
    case Variant::PACKED_VECTOR3_ARRAY:
    case Variant::PACKED_VECTOR4_ARRAY:
    case Variant::PACKED_COLOR_ARRAY:
      return true;
    case Variant::OBJECT: {
      Object *object = key;
      return object != nullptr;
    }
    default:
      return false;
  }
}

v8::MaybeLocal<v8::Value> public_dictionary_key_value(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &key) {
  if (!is_lossless_dictionary_key_type(key)) {
    throw_container_error(
        isolate,
        "JSB_UNSUPPORTED_VARIANT_KEY_TYPE",
        "Dictionary key has no lossless public V8 representation.");
    return v8::MaybeLocal<v8::Value>();
  }
  return public_variant_value(state, isolate, context, registry, key);
}

struct PackedInput {
  int64_t integer = 0;
  double number = 0.0;
  String string;
  Vector2 vector2;
  Vector3 vector3;
  Vector4 vector4;
  Color color;
};

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
template <Variant::Type ExpectedType>
struct TypedPackedInput {
  int64_t integer = 0;
};
template <>
struct TypedPackedInput<Variant::PACKED_FLOAT32_ARRAY> {
  double number = 0.0;
};
template <>
struct TypedPackedInput<Variant::PACKED_FLOAT64_ARRAY> {
  double number = 0.0;
};
template <>
struct TypedPackedInput<Variant::PACKED_STRING_ARRAY> {
  String string;
};
template <>
struct TypedPackedInput<Variant::PACKED_VECTOR2_ARRAY> {
  Vector2 vector2;
};
template <>
struct TypedPackedInput<Variant::PACKED_VECTOR3_ARRAY> {
  Vector3 vector3;
};
template <>
struct TypedPackedInput<Variant::PACKED_VECTOR4_ARRAY> {
  Vector4 vector4;
};
template <>
struct TypedPackedInput<Variant::PACKED_COLOR_ARRAY> {
  Color color;
};
#endif

bool read_int64(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    int64_t &out_value) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
  const v8::internal::Address raw =
      v8::internal::ValueHelper::ValueAsAddress(*value);
  if (!v8::internal::Internals::HasHeapObjectTag(raw)) {
    out_value = int64_t(v8::internal::Internals::SmiValue(raw));
    return true;
  }
  const int bi_type = g_v8_nv_bigint_instance_type.load(std::memory_order_relaxed);
  const bool is_bigint = bi_type >= 0
      ? (v8::internal::Internals::GetInstanceType(raw) == bi_type)
      : value->IsBigInt();
  if (V8_LIKELY(is_bigint)) {
    bool lossless = false;
    out_value = value.As<v8::BigInt>()->Int64Value(&lossless);
    if (!lossless) {
      throw_container_error(
          isolate,
          "JSB_OUT_OF_RANGE",
          "PackedInt64Array bigint is outside the signed 64-bit range.");
    }
    return lossless;
  }
#else
  if (value->IsBigInt()) {
    bool lossless = false;
    out_value = value.As<v8::BigInt>()->Int64Value(&lossless);
    if (!lossless) {
      throw_container_error(
          isolate,
          "JSB_OUT_OF_RANGE",
          "PackedInt64Array bigint is outside the signed 64-bit range.");
    }
    return lossless;
  }
#endif
  if (!value->IsNumber()) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedInt64Array element must be bigint or a safe integer number.");
    return false;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  (void)context;
  const double number = value.As<v8::Number>()->Value();
#else
  const double number = value->NumberValue(context).FromMaybe(
      std::numeric_limits<double>::quiet_NaN());
#endif
  if (!std::isfinite(number) || std::trunc(number) != number ||
      std::abs(number) > double(GODOTTSX_MAX_SAFE_INTEGER)) {
    throw_container_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "PackedInt64Array number must be a safe integer.");
    return false;
  }
  out_value = int64_t(number);
  return true;
}

bool convert_packed_input(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    Variant::Type type,
    v8::Local<v8::Value> value,
    PackedInput &out_value) {
  if (type == Variant::PACKED_BYTE_ARRAY ||
      type == Variant::PACKED_INT32_ARRAY) {
    if (!value->IsNumber()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Packed integer array element must be a number.");
      return false;
    }
    const double number = value->NumberValue(context).FromMaybe(
        std::numeric_limits<double>::quiet_NaN());
    const bool in_range = type == Variant::PACKED_BYTE_ARRAY
        ? number >= 0.0 &&
            number <= double(std::numeric_limits<uint8_t>::max())
        : number >= double(std::numeric_limits<int32_t>::min()) &&
            number <= double(std::numeric_limits<int32_t>::max());
    if (!std::isfinite(number) || std::trunc(number) != number ||
        !in_range) {
      throw_container_error(
          isolate,
          "JSB_OUT_OF_RANGE",
          "Packed integer array element is outside its exact range.");
      return false;
    }
    out_value.integer = int64_t(number);
    return true;
  }
  if (type == Variant::PACKED_INT64_ARRAY) {
    return read_int64(isolate, context, value, out_value.integer);
  }
  if (type == Variant::PACKED_FLOAT32_ARRAY ||
      type == Variant::PACKED_FLOAT64_ARRAY) {
    if (!value->IsNumber()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Packed float array element must be a number.");
      return false;
    }
    out_value.number = value.As<v8::Number>()->Value();
    return true;
  }
  if (type == Variant::PACKED_STRING_ARRAY) {
    if (!value->IsString()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "PackedStringArray element must be a string.");
      return false;
    }
    out_value.string = read_v8_primitive_string(isolate, value.As<v8::String>());
    return true;
  }

  (void)registry;
  switch (type) {
    case Variant::PACKED_VECTOR2_ARRAY:
      if (decode_v8_typed_vector2(
              isolate, context, value, out_value.vector2)) return true;
      break;
    case Variant::PACKED_VECTOR3_ARRAY:
      if (decode_v8_typed_vector3(
              isolate, context, value, out_value.vector3)) return true;
      break;
    case Variant::PACKED_VECTOR4_ARRAY:
      if (decode_v8_typed_vector4(
              isolate, context, value, out_value.vector4)) return true;
      break;
    case Variant::PACKED_COLOR_ARRAY:
      if (decode_v8_typed_color(
              isolate, context, value, out_value.color)) return true;
      break;
    default:
      break;
  }
  throw_container_error(
      isolate,
      "JSB_TYPE_MISMATCH",
      "Packed vector or color element has the wrong Godot type.");
  return false;
}

int64_t packed_size(const Variant &value) {
  switch (value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY: return VariantInternal::get_byte_array(&value)->size();
    case Variant::PACKED_INT32_ARRAY: return VariantInternal::get_int32_array(&value)->size();
    case Variant::PACKED_INT64_ARRAY: return VariantInternal::get_int64_array(&value)->size();
    case Variant::PACKED_FLOAT32_ARRAY: return VariantInternal::get_float32_array(&value)->size();
    case Variant::PACKED_FLOAT64_ARRAY: return VariantInternal::get_float64_array(&value)->size();
    case Variant::PACKED_STRING_ARRAY: return VariantInternal::get_string_array(&value)->size();
    case Variant::PACKED_VECTOR2_ARRAY: return VariantInternal::get_vector2_array(&value)->size();
    case Variant::PACKED_VECTOR3_ARRAY: return VariantInternal::get_vector3_array(&value)->size();
    case Variant::PACKED_VECTOR4_ARRAY: return VariantInternal::get_vector4_array(&value)->size();
    case Variant::PACKED_COLOR_ARRAY: return VariantInternal::get_color_array(&value)->size();
    default: return -1;
  }
}

bool convert_packed_input_for_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    Variant::Type type,
    v8::Local<v8::Value> value,
    PackedInput &out_value,
    const v8::FunctionCallbackInfo<v8::Value> &args,
    GodotTSXNativeVariantRecord *record,
    int argument_offset) {
  return convert_packed_input(isolate, context, registry, type, value, out_value) &&
      validate_container_receiver_after_input(
          args, registry, record, argument_offset, value);
}

v8::MaybeLocal<v8::Value> packed_get(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value,
    int64_t index) {
  switch (value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY:
      return v8::Integer::New(
          isolate,
          int32_t(VariantInternal::get_byte_array(&value)->get(index)));
    case Variant::PACKED_INT32_ARRAY:
      return v8::Integer::New(
          isolate,
          int32_t(VariantInternal::get_int32_array(&value)->get(index)));
    case Variant::PACKED_INT64_ARRAY:
      return v8::BigInt::New(
          isolate,
          VariantInternal::get_int64_array(&value)->get(index));
    case Variant::PACKED_FLOAT32_ARRAY:
      return v8::Number::New(
          isolate,
          VariantInternal::get_float32_array(&value)->get(index));
    case Variant::PACKED_FLOAT64_ARRAY:
      return v8::Number::New(
          isolate,
          VariantInternal::get_float64_array(&value)->get(index));
    case Variant::PACKED_STRING_ARRAY:
      return make_v8_string(
          isolate,
          VariantInternal::get_string_array(&value)->get(index));
    case Variant::PACKED_VECTOR2_ARRAY:
      return encode_v8_typed_vector2(
          isolate,
          context,
          VariantInternal::get_vector2_array(&value)->get(index));
    case Variant::PACKED_VECTOR3_ARRAY:
      return encode_v8_typed_vector3(
          isolate,
          context,
          VariantInternal::get_vector3_array(&value)->get(index));
    case Variant::PACKED_VECTOR4_ARRAY:
      return encode_v8_typed_vector4(
          isolate,
          context,
          VariantInternal::get_vector4_array(&value)->get(index));
    case Variant::PACKED_COLOR_ARRAY:
      return encode_v8_typed_color(
          isolate,
          context,
          VariantInternal::get_color_array(&value)->get(index));
    default:
      return v8::MaybeLocal<v8::Value>();
  }
}

bool packed_set(
    GodotTSXNativeVariantRecord *record,
    int64_t index,
    const PackedInput &input) {
  switch (record->value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY: {
      VariantInternal::get_byte_array(&record->value)->set(index, input.integer);
      return true;
    }
    case Variant::PACKED_INT32_ARRAY: {
      VariantInternal::get_int32_array(&record->value)->set(index, input.integer);
      return true;
    }
    case Variant::PACKED_INT64_ARRAY: {
      VariantInternal::get_int64_array(&record->value)->set(index, input.integer);
      return true;
    }
    case Variant::PACKED_FLOAT32_ARRAY: {
      VariantInternal::get_float32_array(&record->value)->set(index, input.number);
      return true;
    }
    case Variant::PACKED_FLOAT64_ARRAY: {
      VariantInternal::get_float64_array(&record->value)->set(index, input.number);
      return true;
    }
    case Variant::PACKED_STRING_ARRAY: {
      VariantInternal::get_string_array(&record->value)->set(index, input.string);
      return true;
    }
    case Variant::PACKED_VECTOR2_ARRAY: {
      VariantInternal::get_vector2_array(&record->value)->set(index, input.vector2);
      return true;
    }
    case Variant::PACKED_VECTOR3_ARRAY: {
      VariantInternal::get_vector3_array(&record->value)->set(index, input.vector3);
      return true;
    }
    case Variant::PACKED_VECTOR4_ARRAY: {
      VariantInternal::get_vector4_array(&record->value)->set(index, input.vector4);
      return true;
    }
    case Variant::PACKED_COLOR_ARRAY: {
      VariantInternal::get_color_array(&record->value)->set(index, input.color);
      return true;
    }
    default:
      return false;
  }
}

template <typename PackedArray, typename Getter>
bool push_all(
    PackedArray *value,
    const std::vector<PackedInput> &inputs,
    Getter getter) {
  if (value == nullptr) return false;
  for (const PackedInput &input : inputs) {
    const int64_t size_before = value->size();
    value->push_back(getter(input));
    if (value->size() != size_before + 1) return false;
  }
  return true;
}

bool packed_push_all(
    GodotTSXNativeVariantRecord *record,
    const std::vector<PackedInput> &inputs) {
  switch (record->value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY:
      return push_all(VariantInternal::get_byte_array(&record->value), inputs, [](const PackedInput &v) { return v.integer; });
    case Variant::PACKED_INT32_ARRAY:
      return push_all(VariantInternal::get_int32_array(&record->value), inputs, [](const PackedInput &v) { return v.integer; });
    case Variant::PACKED_INT64_ARRAY:
      return push_all(VariantInternal::get_int64_array(&record->value), inputs, [](const PackedInput &v) { return v.integer; });
    case Variant::PACKED_FLOAT32_ARRAY:
      return push_all(VariantInternal::get_float32_array(&record->value), inputs, [](const PackedInput &v) { return v.number; });
    case Variant::PACKED_FLOAT64_ARRAY:
      return push_all(VariantInternal::get_float64_array(&record->value), inputs, [](const PackedInput &v) { return v.number; });
    case Variant::PACKED_STRING_ARRAY:
      return push_all(VariantInternal::get_string_array(&record->value), inputs, [](const PackedInput &v) { return v.string; });
    case Variant::PACKED_VECTOR2_ARRAY:
      return push_all(VariantInternal::get_vector2_array(&record->value), inputs, [](const PackedInput &v) { return v.vector2; });
    case Variant::PACKED_VECTOR3_ARRAY:
      return push_all(VariantInternal::get_vector3_array(&record->value), inputs, [](const PackedInput &v) { return v.vector3; });
    case Variant::PACKED_VECTOR4_ARRAY:
      return push_all(VariantInternal::get_vector4_array(&record->value), inputs, [](const PackedInput &v) { return v.vector4; });
    case Variant::PACKED_COLOR_ARRAY:
      return push_all(VariantInternal::get_color_array(&record->value), inputs, [](const PackedInput &v) { return v.color; });
    default:
      return false;
  }
}

bool packed_push_one(
    GodotTSXNativeVariantRecord *record,
    const PackedInput &input) {
  switch (record->value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY:
      VariantInternal::get_byte_array(&record->value)->push_back(input.integer);
      return true;
    case Variant::PACKED_INT32_ARRAY:
      VariantInternal::get_int32_array(&record->value)->push_back(input.integer);
      return true;
    case Variant::PACKED_INT64_ARRAY:
      VariantInternal::get_int64_array(&record->value)->push_back(input.integer);
      return true;
    case Variant::PACKED_FLOAT32_ARRAY:
      VariantInternal::get_float32_array(&record->value)->push_back(input.number);
      return true;
    case Variant::PACKED_FLOAT64_ARRAY:
      VariantInternal::get_float64_array(&record->value)->push_back(input.number);
      return true;
    case Variant::PACKED_STRING_ARRAY:
      VariantInternal::get_string_array(&record->value)->push_back(input.string);
      return true;
    case Variant::PACKED_VECTOR2_ARRAY:
      VariantInternal::get_vector2_array(&record->value)->push_back(input.vector2);
      return true;
    case Variant::PACKED_VECTOR3_ARRAY:
      VariantInternal::get_vector3_array(&record->value)->push_back(input.vector3);
      return true;
    case Variant::PACKED_VECTOR4_ARRAY:
      VariantInternal::get_vector4_array(&record->value)->push_back(input.vector4);
      return true;
    case Variant::PACKED_COLOR_ARRAY:
      VariantInternal::get_color_array(&record->value)->push_back(input.color);
      return true;
    default:
      return false;
  }
}

void packed_clear(GodotTSXNativeVariantRecord *record) {
  switch (record->value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY: VariantInternal::get_byte_array(&record->value)->clear(); return;
    case Variant::PACKED_INT32_ARRAY: VariantInternal::get_int32_array(&record->value)->clear(); return;
    case Variant::PACKED_INT64_ARRAY: VariantInternal::get_int64_array(&record->value)->clear(); return;
    case Variant::PACKED_FLOAT32_ARRAY: VariantInternal::get_float32_array(&record->value)->clear(); return;
    case Variant::PACKED_FLOAT64_ARRAY: VariantInternal::get_float64_array(&record->value)->clear(); return;
    case Variant::PACKED_STRING_ARRAY: VariantInternal::get_string_array(&record->value)->clear(); return;
    case Variant::PACKED_VECTOR2_ARRAY: VariantInternal::get_vector2_array(&record->value)->clear(); return;
    case Variant::PACKED_VECTOR3_ARRAY: VariantInternal::get_vector3_array(&record->value)->clear(); return;
    case Variant::PACKED_VECTOR4_ARRAY: VariantInternal::get_vector4_array(&record->value)->clear(); return;
    case Variant::PACKED_COLOR_ARRAY: VariantInternal::get_color_array(&record->value)->clear(); return;
    default:
      return;
  }
}

template <Variant::Type ExpectedType>
constexpr bool is_supported_packed_type() {
  return ExpectedType == Variant::PACKED_BYTE_ARRAY ||
      ExpectedType == Variant::PACKED_INT32_ARRAY ||
      ExpectedType == Variant::PACKED_INT64_ARRAY ||
      ExpectedType == Variant::PACKED_FLOAT32_ARRAY ||
      ExpectedType == Variant::PACKED_FLOAT64_ARRAY ||
      ExpectedType == Variant::PACKED_STRING_ARRAY ||
      ExpectedType == Variant::PACKED_VECTOR2_ARRAY ||
      ExpectedType == Variant::PACKED_VECTOR3_ARRAY ||
      ExpectedType == Variant::PACKED_VECTOR4_ARRAY ||
      ExpectedType == Variant::PACKED_COLOR_ARRAY;
}

template <Variant::Type ExpectedType>
auto packed_array_typed(Variant *value) {
  static_assert(is_supported_packed_type<ExpectedType>());
  if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY) {
    return VariantInternal::get_byte_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_INT32_ARRAY) {
    return VariantInternal::get_int32_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_INT64_ARRAY) {
    return VariantInternal::get_int64_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_FLOAT32_ARRAY) {
    return VariantInternal::get_float32_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
    return VariantInternal::get_float64_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
    return VariantInternal::get_string_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
    return VariantInternal::get_vector2_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
    return VariantInternal::get_vector3_array(value);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
    return VariantInternal::get_vector4_array(value);
  } else {
    return VariantInternal::get_color_array(value);
  }
}

template <Variant::Type ExpectedType>
auto packed_array_typed(const Variant *value) {
  return packed_array_typed<ExpectedType>(const_cast<Variant *>(value));
}

template <Variant::Type ExpectedType>
int64_t packed_size_typed(const Variant &value) {
  const auto *array = packed_array_typed<ExpectedType>(&value);
  return array == nullptr ? -1 : array->size();
}

template <Variant::Type ExpectedType>
v8::MaybeLocal<v8::Value> packed_get_typed(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value,
    int64_t index) {
  const auto *array = packed_array_typed<ExpectedType>(&value);
  if (array == nullptr) return v8::MaybeLocal<v8::Value>();
  if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY ||
                ExpectedType == Variant::PACKED_INT32_ARRAY) {
    return v8::Integer::New(isolate, int32_t(array->get(index)));
  } else if constexpr (ExpectedType == Variant::PACKED_INT64_ARRAY) {
    return v8::BigInt::New(isolate, array->get(index));
  } else if constexpr (ExpectedType == Variant::PACKED_FLOAT32_ARRAY ||
                       ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
    return v8::Number::New(isolate, array->get(index));
  } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
    return make_v8_string(isolate, array->get(index));
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
    return encode_v8_typed_vector2(isolate, context, array->get(index));
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
    return encode_v8_typed_vector3(isolate, context, array->get(index));
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
    return encode_v8_typed_vector4(isolate, context, array->get(index));
  } else {
    return encode_v8_typed_color(isolate, context, array->get(index));
  }
}

template <Variant::Type ExpectedType, typename InputT = PackedInput>
bool convert_packed_input_typed(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    InputT &out_value) {
  (void)registry;
  if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    const v8::internal::Address raw =
        v8::internal::ValueHelper::ValueAsAddress(*value);
    if (V8_LIKELY(!v8::internal::Internals::HasHeapObjectTag(raw))) {
      const int smi = v8::internal::Internals::SmiValue(raw);
      if (V8_LIKELY(smi >= 0 && smi <= 255)) {
        out_value.integer = int64_t(smi);
        return true;
      }
      throw_container_error(
          isolate,
          "JSB_OUT_OF_RANGE",
          "Packed integer array element is outside its exact range.");
      return false;
    }
#endif
    if (value->IsUint32()) {
      const uint32_t integer = value.As<v8::Uint32>()->Value();
      if (integer <= uint32_t(std::numeric_limits<uint8_t>::max())) {
        out_value.integer = int64_t(integer);
        return true;
      }
    }
    if (!value->IsNumber()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Packed integer array element must be a number.");
      return false;
    }
    const double number = value.As<v8::Number>()->Value();
    if (std::isfinite(number) && std::trunc(number) == number &&
        number >= 0.0 &&
        number <= double(std::numeric_limits<uint8_t>::max())) {
      out_value.integer = int64_t(number);
      return true;
    }
    throw_container_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "Packed integer array element is outside its exact range.");
    return false;
  } else if constexpr (ExpectedType == Variant::PACKED_INT32_ARRAY) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    const v8::internal::Address raw =
        v8::internal::ValueHelper::ValueAsAddress(*value);
    if (V8_LIKELY(!v8::internal::Internals::HasHeapObjectTag(raw))) {
      out_value.integer = int64_t(v8::internal::Internals::SmiValue(raw));
      return true;
    }
#endif
    if (value->IsInt32()) {
      out_value.integer = int64_t(value.As<v8::Int32>()->Value());
      return true;
    }
    if (!value->IsNumber()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Packed integer array element must be a number.");
      return false;
    }
    const double number = value.As<v8::Number>()->Value();
    if (std::isfinite(number) && std::trunc(number) == number &&
        number >= double(std::numeric_limits<int32_t>::min()) &&
        number <= double(std::numeric_limits<int32_t>::max())) {
      out_value.integer = int64_t(number);
      return true;
    }
    throw_container_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "Packed integer array element is outside its exact range.");
    return false;
  } else if constexpr (ExpectedType == Variant::PACKED_INT64_ARRAY) {
    return read_int64(isolate, context, value, out_value.integer);
  } else if constexpr (
      ExpectedType == Variant::PACKED_FLOAT32_ARRAY ||
      ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    const v8::internal::Address raw =
        v8::internal::ValueHelper::ValueAsAddress(*value);
    if (!v8::internal::Internals::HasHeapObjectTag(raw)) {
      out_value.number = double(v8::internal::Internals::SmiValue(raw));
      return true;
    }
#endif
    if (!value->IsNumber()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Packed float array element must be a number.");
      return false;
    }
    out_value.number = value.As<v8::Number>()->Value();
    return true;
  } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    const v8::internal::Address raw =
        v8::internal::ValueHelper::ValueAsAddress(*value);
    if (V8_UNLIKELY(!v8::internal::Internals::HasHeapObjectTag(raw) ||
                    v8::internal::Internals::GetInstanceType(raw) >=
                        v8::internal::Internals::kFirstNonstringType)) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "PackedStringArray element must be a string.");
      return false;
    }
#else
    if (!value->IsString()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "PackedStringArray element must be a string.");
      return false;
    }
#endif
    out_value.string = read_v8_primitive_string(isolate, value.As<v8::String>());
    return true;
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
    if (decode_v8_typed_vector2(
            isolate, context, value, out_value.vector2)) return true;
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
    if (decode_v8_typed_vector3(
            isolate, context, value, out_value.vector3)) return true;
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
    if (decode_v8_typed_vector4(
            isolate, context, value, out_value.vector4)) return true;
  } else if constexpr (ExpectedType == Variant::PACKED_COLOR_ARRAY) {
    if (decode_v8_typed_color(
            isolate, context, value, out_value.color)) return true;
  }
  throw_container_error(
      isolate,
      "JSB_TYPE_MISMATCH",
      "Packed vector or color element has the wrong Godot type.");
  return false;
}

template <Variant::Type ExpectedType>
constexpr bool packed_input_accepts_js_object() noexcept {
  return ExpectedType == Variant::PACKED_VECTOR2_ARRAY ||
      ExpectedType == Variant::PACKED_VECTOR3_ARRAY ||
      ExpectedType == Variant::PACKED_VECTOR4_ARRAY ||
      ExpectedType == Variant::PACKED_COLOR_ARRAY;
}

template <Variant::Type ExpectedType, typename InputT = PackedInput>
bool convert_packed_input_typed_for_receiver(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    InputT &out_value,
    const v8::FunctionCallbackInfo<v8::Value> &args,
    GodotTSXNativeVariantRecord *record,
    int argument_offset) {
  if constexpr (!packed_input_accepts_js_object<ExpectedType>()) {
    // Primitive PackedArray elements (number, bigint, string) are validated
    // strictly as primitives inside convert_packed_input_typed and cannot
    // execute user JS or invalidate the container receiver.
    return convert_packed_input_typed<ExpectedType>(
        isolate, context, registry, value, out_value);
  }
  return convert_packed_input_typed<ExpectedType>(
             isolate, context, registry, value, out_value) &&
      validate_container_receiver_after_input(
          args, registry, record, argument_offset, value);
}

template <Variant::Type ExpectedType, typename ArrayT, typename InputT = PackedInput>
bool packed_set_array_typed(
    ArrayT *array,
    int64_t index,
    const InputT &input) {
  if (array == nullptr) return false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  if (auto *ptr = array->ptrw(); V8_LIKELY(ptr != nullptr)) {
    if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY) {
      ptr[index] = static_cast<uint8_t>(input.integer);
    } else if constexpr (ExpectedType == Variant::PACKED_INT32_ARRAY) {
      ptr[index] = static_cast<int32_t>(input.integer);
    } else if constexpr (ExpectedType == Variant::PACKED_INT64_ARRAY) {
      ptr[index] = input.integer;
    } else if constexpr (ExpectedType == Variant::PACKED_FLOAT32_ARRAY) {
      ptr[index] = static_cast<float>(input.number);
    } else if constexpr (ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
      ptr[index] = input.number;
    } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
      ptr[index] = input.string;
    } else if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
      ptr[index] = input.vector2;
    } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
      ptr[index] = input.vector3;
    } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
      ptr[index] = input.vector4;
    } else {
      ptr[index] = input.color;
    }
    return true;
  }
#endif
  if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY ||
                ExpectedType == Variant::PACKED_INT32_ARRAY ||
                ExpectedType == Variant::PACKED_INT64_ARRAY) {
    array->set(index, input.integer);
  } else if constexpr (ExpectedType == Variant::PACKED_FLOAT32_ARRAY ||
                       ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
    array->set(index, input.number);
  } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
    array->set(index, input.string);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
    array->set(index, input.vector2);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
    array->set(index, input.vector3);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
    array->set(index, input.vector4);
  } else {
    array->set(index, input.color);
  }
  return true;
}

template <Variant::Type ExpectedType, typename InputT = PackedInput>
bool packed_set_typed(
    GodotTSXNativeVariantRecord *record,
    int64_t index,
    const InputT &input) {
  return packed_set_array_typed<ExpectedType>(
      packed_array_typed<ExpectedType>(&record->value), index, input);
}

template <Variant::Type ExpectedType, typename InputT = PackedInput>
bool packed_push_one_typed(
    GodotTSXNativeVariantRecord *record,
    const InputT &input,
    int64_t *out_new_size = nullptr) {
  auto *array = packed_array_typed<ExpectedType>(&record->value);
  if (array == nullptr) return false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  bool failed = false;
  if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY ||
                ExpectedType == Variant::PACKED_INT32_ARRAY ||
                ExpectedType == Variant::PACKED_INT64_ARRAY) {
    failed = array->push_back(input.integer);
  } else if constexpr (ExpectedType == Variant::PACKED_FLOAT32_ARRAY ||
                       ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
    failed = array->push_back(input.number);
  } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
    failed = array->push_back(input.string);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
    failed = array->push_back(input.vector2);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
    failed = array->push_back(input.vector3);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
    failed = array->push_back(input.vector4);
  } else {
    failed = array->push_back(input.color);
  }
  if (V8_UNLIKELY(failed)) return false;
  if (out_new_size != nullptr) {
    *out_new_size = array->size();
  }
  return true;
#else
  const int64_t size_before = array->size();
  if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY ||
                ExpectedType == Variant::PACKED_INT32_ARRAY ||
                ExpectedType == Variant::PACKED_INT64_ARRAY) {
    array->push_back(input.integer);
  } else if constexpr (ExpectedType == Variant::PACKED_FLOAT32_ARRAY ||
                       ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
    array->push_back(input.number);
  } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
    array->push_back(input.string);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
    array->push_back(input.vector2);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
    array->push_back(input.vector3);
  } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
    array->push_back(input.vector4);
  } else {
    array->push_back(input.color);
  }
  const int64_t size_after = array->size();
  if (out_new_size != nullptr) *out_new_size = size_after;
  return size_after == size_before + 1;
#endif
}

template <Variant::Type ExpectedType>
bool packed_push_all_typed(
    GodotTSXNativeVariantRecord *record,
    const std::vector<PackedInput> &inputs) {
  for (const PackedInput &input : inputs) {
    if (!packed_push_one_typed<ExpectedType>(record, input)) return false;
  }
  return true;
}

template <Variant::Type ExpectedType>
void packed_clear_typed(GodotTSXNativeVariantRecord *record) {
  auto *array = packed_array_typed<ExpectedType>(&record->value);
  if (array != nullptr) array->clear();
}

Variant packed_duplicate(const Variant &value) {
  switch (value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY: return PackedByteArray(value).duplicate();
    case Variant::PACKED_INT32_ARRAY: return PackedInt32Array(value).duplicate();
    case Variant::PACKED_INT64_ARRAY: return PackedInt64Array(value).duplicate();
    case Variant::PACKED_FLOAT32_ARRAY: return PackedFloat32Array(value).duplicate();
    case Variant::PACKED_FLOAT64_ARRAY: return PackedFloat64Array(value).duplicate();
    case Variant::PACKED_STRING_ARRAY: return PackedStringArray(value).duplicate();
    case Variant::PACKED_VECTOR2_ARRAY: return PackedVector2Array(value).duplicate();
    case Variant::PACKED_VECTOR3_ARRAY: return PackedVector3Array(value).duplicate();
    case Variant::PACKED_VECTOR4_ARRAY: return PackedVector4Array(value).duplicate();
    case Variant::PACKED_COLOR_ARRAY: return PackedColorArray(value).duplicate();
    default: return Variant();
  }
}

const char *snapshot_constructor(Variant::Type type) {
  switch (type) {
    case Variant::PACKED_BYTE_ARRAY: return "Uint8Array";
    case Variant::PACKED_INT32_ARRAY: return "Int32Array";
    case Variant::PACKED_INT64_ARRAY: return "BigInt64Array";
    case Variant::PACKED_FLOAT32_ARRAY: return "Float32Array";
    case Variant::PACKED_FLOAT64_ARRAY: return "Float64Array";
    default: return nullptr;
  }
}

bool extract_numeric_packed_raw_bytes(
    const Variant &value,
    const void *&out_ptr,
    size_t &out_elem_count,
    size_t &out_elem_bytes) {
  static_assert(sizeof(uint8_t) == 1 && sizeof(int32_t) == 4 && sizeof(int64_t) == 8 &&
                sizeof(float) == 4 && sizeof(double) == 8);
  switch (value.get_type()) {
    case Variant::PACKED_BYTE_ARRAY: {
      const PackedByteArray *arr = VariantInternal::get_byte_array(&value);
      if (arr == nullptr) return false;
      out_elem_count = static_cast<size_t>(std::max<int64_t>(0, arr->size()));
      out_elem_bytes = sizeof(uint8_t);
      out_ptr = out_elem_count > 0 ? arr->ptr() : nullptr;
      return true;
    }
    case Variant::PACKED_INT32_ARRAY: {
      const PackedInt32Array *arr = VariantInternal::get_int32_array(&value);
      if (arr == nullptr) return false;
      out_elem_count = static_cast<size_t>(std::max<int64_t>(0, arr->size()));
      out_elem_bytes = sizeof(int32_t);
      out_ptr = out_elem_count > 0 ? arr->ptr() : nullptr;
      return true;
    }
    case Variant::PACKED_INT64_ARRAY: {
      const PackedInt64Array *arr = VariantInternal::get_int64_array(&value);
      if (arr == nullptr) return false;
      out_elem_count = static_cast<size_t>(std::max<int64_t>(0, arr->size()));
      out_elem_bytes = sizeof(int64_t);
      out_ptr = out_elem_count > 0 ? arr->ptr() : nullptr;
      return true;
    }
    case Variant::PACKED_FLOAT32_ARRAY: {
      const PackedFloat32Array *arr = VariantInternal::get_float32_array(&value);
      if (arr == nullptr) return false;
      out_elem_count = static_cast<size_t>(std::max<int64_t>(0, arr->size()));
      out_elem_bytes = sizeof(float);
      out_ptr = out_elem_count > 0 ? arr->ptr() : nullptr;
      return true;
    }
    case Variant::PACKED_FLOAT64_ARRAY: {
      const PackedFloat64Array *arr = VariantInternal::get_float64_array(&value);
      if (arr == nullptr) return false;
      out_elem_count = static_cast<size_t>(std::max<int64_t>(0, arr->size()));
      out_elem_bytes = sizeof(double);
      out_ptr = out_elem_count > 0 ? arr->ptr() : nullptr;
      return true;
    }
    default:
      return false;
  }
}

v8::MaybeLocal<v8::Value> packed_snapshot(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    const Variant &value) {
  const char *constructor_name = snapshot_constructor(value.get_type());
  if (constructor_name != nullptr) {
    v8::Local<v8::Value> constructor_value;
    if (!context->Global()->Get(
            context,
            make_string(isolate, constructor_name)).ToLocal(&constructor_value) ||
        !constructor_value->IsFunction()) {
      throw_container_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "PackedArray snapshot constructor is unavailable.");
      return v8::MaybeLocal<v8::Value>();
    }
    const void *raw_ptr = nullptr;
    size_t elem_count = 0;
    size_t elem_bytes = 0;
    if (!extract_numeric_packed_raw_bytes(value, raw_ptr, elem_count, elem_bytes) ||
        elem_count > std::numeric_limits<size_t>::max() / elem_bytes) {
      throw_container_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "PackedArray snapshot size overflow.");
      return v8::MaybeLocal<v8::Value>();
    }
    const size_t byte_len = elem_count * elem_bytes;
    v8::Local<v8::ArrayBuffer> ab;
    if (byte_len > 0) {
      std::unique_ptr<v8::BackingStore> store = v8::ArrayBuffer::NewBackingStore(
          isolate,
          byte_len,
          v8::BackingStoreInitializationMode::kUninitialized,
          v8::BackingStoreOnFailureMode::kReturnNull);
      if (!store || store->Data() == nullptr) {
        throw_container_error(
            isolate,
            "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
            "PackedArray snapshot BackingStore allocation failed.");
        return v8::MaybeLocal<v8::Value>();
      }
      if (raw_ptr != nullptr) {
        std::memcpy(store->Data(), raw_ptr, byte_len);
      }
      ab = v8::ArrayBuffer::New(isolate, std::move(store));
    } else {
      ab = v8::ArrayBuffer::New(isolate, 0);
    }
    v8::Local<v8::Value> argv[] = {
      ab,
      v8::Integer::NewFromUnsigned(isolate, 0),
      v8::Number::New(isolate, static_cast<double>(elem_count)),
    };
    v8::Local<v8::Object> snapshot;
    if (!constructor_value.As<v8::Function>()->NewInstance(
            context,
            3,
            argv).ToLocal(&snapshot)) {
      return v8::MaybeLocal<v8::Value>();
    }
    return snapshot;
  }

  const int64_t size = packed_size(value);
  v8::Local<v8::Array> values = v8::Array::New(isolate, int(size));
  for (int64_t index = 0; index < size; index += 1) {
    v8::Local<v8::Value> item;
    if (!packed_get(
            isolate,
            context,
            value,
            index).ToLocal(&item) ||
        !values->Set(
            context,
            uint32_t(index),
            item).FromMaybe(false)) {
      return v8::MaybeLocal<v8::Value>();
    }
  }
  return values;
}

struct SnapshotContext {
  size_t depth = 0;
  size_t visited_nodes = 0;
  std::vector<Variant> active_path;
};

class SnapshotPathGuard {
 public:
  SnapshotPathGuard(SnapshotContext &context, const Variant &value)
      : context_(context) {
    context_.active_path.push_back(value);
    context_.depth += 1;
  }

  ~SnapshotPathGuard() {
    context_.depth -= 1;
    context_.active_path.pop_back();
  }

 private:
  SnapshotContext &context_;
};

bool consume_snapshot_node(
    v8::Isolate *isolate,
    SnapshotContext &snapshot_context) {
  if (snapshot_context.depth > GODOTTSX_VARIANT_SNAPSHOT_MAX_DEPTH ||
      snapshot_context.visited_nodes >= GODOTTSX_VARIANT_SNAPSHOT_MAX_NODES) {
    throw_container_error(
        isolate,
        "JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED",
        "Variant snapshot exceeded its depth or visited-node budget.");
    return false;
  }
  snapshot_context.visited_nodes += 1;
  return true;
}

v8::MaybeLocal<v8::Value> snapshot_value(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    SnapshotContext &snapshot_context,
    bool dictionary_key = false) {
  if (!consume_snapshot_node(isolate, snapshot_context)) {
    return v8::MaybeLocal<v8::Value>();
  }
  if (dictionary_key) {
    return public_dictionary_key_value(
        state, isolate, context, registry, value);
  }
  if (value.get_type() == Variant::ARRAY ||
      value.get_type() == Variant::DICTIONARY) {
    for (const Variant &active : snapshot_context.active_path) {
      if (UtilityFunctions::is_same(active, value)) {
        throw_container_error(
            isolate,
            "JSB_CYCLIC_VARIANT_SNAPSHOT",
            "Array or Dictionary snapshot contains a cyclic reference.");
        return v8::MaybeLocal<v8::Value>();
      }
    }
    SnapshotPathGuard path_guard(snapshot_context, value);
    if (value.get_type() == Variant::ARRAY) {
      const Array array = value;
      v8::Local<v8::Array> snapshot =
          v8::Array::New(isolate, int(array.size()));
      for (int64_t index = 0; index < array.size(); index += 1) {
        v8::Local<v8::Value> item;
        if (!snapshot_value(
                state,
                isolate,
                context,
                registry,
                array.get(index),
                snapshot_context).ToLocal(&item) ||
            !snapshot->Set(
                context,
                uint32_t(index),
                item).FromMaybe(false)) {
          return v8::MaybeLocal<v8::Value>();
        }
      }
      return snapshot;
    }

    const Dictionary dictionary = value;
    const Array keys = dictionary.keys();
    v8::Local<v8::Array> snapshot =
        v8::Array::New(isolate, int(keys.size()));
    for (int64_t index = 0; index < keys.size(); index += 1) {
      const Variant &key = keys[index];
      v8::Local<v8::Value> key_value;
      v8::Local<v8::Value> item_value;
      if (!snapshot_value(
              state,
              isolate,
              context,
              registry,
              key,
              snapshot_context,
              true).ToLocal(&key_value) ||
          !snapshot_value(
              state,
              isolate,
              context,
              registry,
              dictionary[key],
              snapshot_context).ToLocal(&item_value)) {
        return v8::MaybeLocal<v8::Value>();
      }
      v8::Local<v8::Array> pair = v8::Array::New(isolate, 2);
      if (!pair->Set(context, 0, key_value).FromMaybe(false) ||
          !pair->Set(context, 1, item_value).FromMaybe(false) ||
          !snapshot->Set(
              context,
              uint32_t(index),
              pair).FromMaybe(false)) {
        return v8::MaybeLocal<v8::Value>();
      }
    }
    return snapshot;
  }
  return public_variant_value(
      state,
      isolate,
      context,
      registry,
      value);
}

void length_callback(
    v8::Local<v8::Name> property,
    const v8::PropertyCallbackInfo<v8::Value> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, info.Data(), info.This());
  if (record == nullptr) return;
  int64_t size = -1;
  if (record->value.get_type() == Variant::ARRAY) {
    const Array *array = VariantInternal::get_array(&record->value);
    size = array == nullptr ? -1 : array->size();
  } else if (is_packed_type(record->value.get_type())) {
    size = packed_size(record->value);
  }
  if (size < 0) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "length is only available on Array and PackedArray wrappers.");
    return;
  }
  info.GetReturnValue().Set(v8::Number::New(isolate, double(size)));
}

void array_length_callback(
    v8::Local<v8::Name> property,
    const v8::PropertyCallbackInfo<v8::Value> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, info.Data(), info.This(), Variant::ARRAY);
  if (record == nullptr) return;
  const Array *array = VariantInternal::get_array(&record->value);
  if (array == nullptr) return;
  info.GetReturnValue().Set(v8::Number::New(isolate, double(array->size())));
}

void array_get_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
  V8NativeVariantWrapperState *state = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), Variant::ARRAY, &registry, &state);
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), Variant::ARRAY, &registry);
#endif
  if (record == nullptr) return;
  const Array *array = VariantInternal::get_array(&record->value);
  if (array == nullptr) return;
  int64_t index = -1;
  if (!read_index(isolate, args, array->size(), index)) return;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  set_public_variant_return(
      state, isolate, context, registry, (*array)[index], args.GetReturnValue());
#else
  v8::Local<v8::Value> result;
  if (public_variant_value(
          state,
          isolate,
          context,
          registry,
          (*array)[index]).ToLocal(&result)) {
    args.GetReturnValue().Set(result);
  }
#endif
}

void array_set_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#endif
  int argument_offset = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, Variant::ARRAY, argument_offset, &registry);
#else
  v8::Local<v8::Object> receiver =
      resolve_explicit_native_receiver(args, argument_offset);
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), receiver, Variant::ARRAY, &registry);
#endif
  if (record == nullptr) return;
  if (args.Length() < argument_offset + 2) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Array.set requires an index and a value.");
    return;
  }
  Array *array = VariantInternal::get_array(&record->value);
  if (array == nullptr) return;
  int64_t index = -1;
  V8NativeVariantInput converted;
  if (!read_index(isolate, args, array->size(), index, argument_offset) ||
      !convert_variant_argument_for_receiver(
          isolate,
          context,
          registry,
          args[argument_offset + 1],
          converted,
          args,
          record,
          argument_offset)) {
    return;
  }
  if (
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
      !is_v8_smi_or_string_fast(args[argument_offset + 1]) &&
#endif
      args[argument_offset + 1]->IsObject() &&
      !read_index(isolate, args, array->size(), index, argument_offset)) return;
  array->set(index, converted.value());
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  args.GetReturnValue().SetUndefined();
#else
  args.GetReturnValue().Set(v8::Undefined(isolate));
#endif
}

void array_push_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#endif
  int argument_offset = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, Variant::ARRAY, argument_offset, &registry);
#else
  v8::Local<v8::Object> receiver =
      resolve_explicit_native_receiver(args, argument_offset);
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), receiver, Variant::ARRAY, &registry);
#endif
  if (record == nullptr) return;
  const int argument_count = args.Length() - argument_offset;
  if (argument_count == 1) {
    V8NativeVariantInput item;
    if (!convert_variant_argument_for_receiver(
            isolate,
            context,
            registry,
            args[argument_offset],
            item,
            args,
            record,
            argument_offset)) {
      return;
    }
    Array *array = VariantInternal::get_array(&record->value);
    if (array == nullptr) return;
    array->push_back(item.value());
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    const int64_t new_size = array->size();
    if (V8_LIKELY(new_size <= int64_t(std::numeric_limits<int32_t>::max()))) {
      args.GetReturnValue().Set(static_cast<int32_t>(new_size));
    } else {
      args.GetReturnValue().Set(v8::Number::New(isolate, double(new_size)));
    }
#else
    args.GetReturnValue().Set(v8::Number::New(isolate, double(array->size())));
#endif
    return;
  }
  std::vector<Variant> converted;
  converted.reserve(size_t(argument_count));
  for (int index = 0; index < argument_count; index += 1) {
    V8NativeVariantInput item;
    if (!convert_variant_argument_for_receiver(
            isolate,
            context,
            registry,
            args[index + argument_offset],
            item,
            args,
            record,
            argument_offset)) {
      return;
    }
    converted.push_back(item.value());
  }
  Array *array = VariantInternal::get_array(&record->value);
  if (array == nullptr) return;
  for (const Variant &item : converted) array->push_back(item);
  args.GetReturnValue().Set(v8::Number::New(isolate, double(array->size())));
}

void array_clear_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_NATIVE_CALL_SPEED
  int argument_offset = 0;
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, Variant::ARRAY, argument_offset);
#else
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), Variant::ARRAY);
#endif
  if (record == nullptr) return;
  Array *array = VariantInternal::get_array(&record->value);
  if (array == nullptr) return;
  array->clear();
  args.GetReturnValue().Set(v8::Undefined(isolate));
}

void array_erase_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  int argument_offset = 0;
  GodotTSXTypedBindingRegistry *registry = nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, Variant::ARRAY, argument_offset, &registry);
#else
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), Variant::ARRAY, &registry);
#endif
  if (record == nullptr) return;
  if (args.Length() < argument_offset + 1) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Array.erase requires a value.");
    return;
  }
  V8NativeVariantInput value;
  if (!convert_variant_argument_for_receiver(
          isolate,
          context,
          registry,
          args[argument_offset],
          value,
          args,
          record,
          argument_offset)) {
    return;
  }
  Array *array = VariantInternal::get_array(&record->value);
  if (array == nullptr) return;
  const bool erased = array->find(value.value()) >= 0;
  if (erased) array->erase(value.value());
  args.GetReturnValue().Set(v8::Undefined(isolate));
}

template <Variant::Type ExpectedType>
void packed_length_callback(
    v8::Local<v8::Name> property,
    const v8::PropertyCallbackInfo<v8::Value> &info) {
  (void)property;
  v8::Isolate *isolate = info.GetIsolate();
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, info.Data(), info.This(), ExpectedType);
  if (record == nullptr) return;
  const int64_t size = packed_size_typed<ExpectedType>(record->value);
  if (size < 0) return;
  info.GetReturnValue().Set(v8::Number::New(isolate, double(size)));
}

template <Variant::Type ExpectedType>
void packed_get_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), ExpectedType);
  if (record == nullptr) return;
  const auto *array = packed_array_typed<ExpectedType>(&record->value);
  if (array == nullptr) return;
  const int64_t size = array->size();
  int64_t index = -1;
  if (!read_index(isolate, args, size, index)) return;
  const auto *ptr = array->ptr();
  if constexpr (ExpectedType == Variant::PACKED_BYTE_ARRAY ||
                ExpectedType == Variant::PACKED_INT32_ARRAY) {
    args.GetReturnValue().Set(
        int32_t(V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index)));
  } else if constexpr (ExpectedType == Variant::PACKED_INT64_ARRAY) {
    args.GetReturnValue().Set(v8::BigInt::New(
        isolate, V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index)));
  } else if constexpr (ExpectedType == Variant::PACKED_FLOAT32_ARRAY ||
                       ExpectedType == Variant::PACKED_FLOAT64_ARRAY) {
    args.GetReturnValue().Set(
        double(V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index)));
  } else if constexpr (ExpectedType == Variant::PACKED_STRING_ARRAY) {
    args.GetReturnValue().Set(make_v8_string(
        isolate, V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index)));
  } else {
    v8::Local<v8::Context> context = isolate->GetCurrentContext();
    v8::Local<v8::Value> result;
    if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY) {
      if (encode_v8_typed_vector2(
              isolate, context, V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index))
              .ToLocal(&result)) {
        args.GetReturnValue().Set(result);
      }
    } else if constexpr (ExpectedType == Variant::PACKED_VECTOR3_ARRAY) {
      if (encode_v8_typed_vector3(
              isolate, context, V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index))
              .ToLocal(&result)) {
        args.GetReturnValue().Set(result);
      }
    } else if constexpr (ExpectedType == Variant::PACKED_VECTOR4_ARRAY) {
      if (encode_v8_typed_vector4(
              isolate, context, V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index))
              .ToLocal(&result)) {
        args.GetReturnValue().Set(result);
      }
    } else {
      if (encode_v8_typed_color(
              isolate, context, V8_LIKELY(ptr != nullptr) ? ptr[index] : array->get(index))
              .ToLocal(&result)) {
        args.GetReturnValue().Set(result);
      }
    }
  }
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), ExpectedType);
  if (record == nullptr) return;
  const int64_t size = packed_size_typed<ExpectedType>(record->value);
  int64_t index = -1;
  if (!read_index(isolate, args, size, index)) return;
  v8::Local<v8::Value> result;
  if (packed_get_typed<ExpectedType>(
          isolate,
          context,
          record->value,
          index).ToLocal(&result)) {
    args.GetReturnValue().Set(result);
  }
#endif
}

template <Variant::Type ExpectedType>
void packed_set_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
  if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY ||
                ExpectedType == Variant::PACKED_VECTOR3_ARRAY ||
                ExpectedType == Variant::PACKED_VECTOR4_ARRAY ||
                ExpectedType == Variant::PACKED_COLOR_ARRAY) {
    context = isolate->GetCurrentContext();
  }
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#endif
  int argument_offset = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, ExpectedType, argument_offset, &registry);
#else
  v8::Local<v8::Object> receiver =
      resolve_explicit_native_receiver(args, argument_offset);
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), receiver, ExpectedType, &registry);
#endif
  if (record == nullptr) return;
  if (args.Length() < argument_offset + 2) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.set requires an index and a value.");
    return;
  }
  auto *array = packed_array_typed<ExpectedType>(&record->value);
  const int64_t size = array == nullptr ? -1 : array->size();
  int64_t index = -1;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  TypedPackedInput<ExpectedType> converted;
#else
  PackedInput converted;
#endif
  if (!read_index(isolate, args, size, index, argument_offset) ||
      !convert_packed_input_typed_for_receiver<ExpectedType>(
          isolate,
          context,
          registry,
          args[argument_offset + 1],
          converted,
          args,
          record,
          argument_offset)) {
    return;
  }
  if constexpr (packed_input_accepts_js_object<ExpectedType>()) {
    if (
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
        !is_v8_smi_or_string_fast(args[argument_offset + 1]) &&
#endif
        args[argument_offset + 1]->IsObject() &&
        !read_index(isolate, args, packed_size_typed<ExpectedType>(record->value),
            index, argument_offset)) return;
    if (!packed_set_typed<ExpectedType>(record, index, converted)) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "PackedArray.set received an unsupported container type.");
      return;
    }
  } else if (!packed_set_array_typed<ExpectedType>(array, index, converted)) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.set received an unsupported container type.");
    return;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  args.GetReturnValue().SetUndefined();
#else
  args.GetReturnValue().Set(v8::Undefined(isolate));
#endif
}

template <Variant::Type ExpectedType>
void packed_push_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
  if constexpr (ExpectedType == Variant::PACKED_VECTOR2_ARRAY ||
                ExpectedType == Variant::PACKED_VECTOR3_ARRAY ||
                ExpectedType == Variant::PACKED_VECTOR4_ARRAY ||
                ExpectedType == Variant::PACKED_COLOR_ARRAY) {
    context = isolate->GetCurrentContext();
  }
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#endif
  int argument_offset = 0;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, ExpectedType, argument_offset, &registry);
#else
  v8::Local<v8::Object> receiver =
      resolve_explicit_native_receiver(args, argument_offset);
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), receiver, ExpectedType, &registry);
#endif
  if (record == nullptr) return;
  const int argument_count = args.Length() - argument_offset;
  if (argument_count == 1) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    TypedPackedInput<ExpectedType> item;
#else
    PackedInput item;
#endif
    if (!convert_packed_input_typed_for_receiver<ExpectedType>(
            isolate,
            context,
            registry,
            args[argument_offset],
            item,
            args,
            record,
            argument_offset)) {
      return;
    }
    int64_t new_size = 0;
    if (!packed_push_one_typed<ExpectedType>(record, item, &new_size)) {
      throw_container_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "PackedArray.push could not append its value.");
      return;
    }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    if (V8_LIKELY(new_size <= int64_t(std::numeric_limits<int32_t>::max()))) {
      args.GetReturnValue().Set(static_cast<int32_t>(new_size));
    } else {
      args.GetReturnValue().Set(v8::Number::New(isolate, double(new_size)));
    }
#else
    args.GetReturnValue().Set(v8::Number::New(isolate, double(new_size)));
#endif
    return;
  }
  std::vector<PackedInput> converted;
  converted.reserve(size_t(argument_count));
  for (int index = 0; index < argument_count; index += 1) {
    PackedInput item;
    if (!convert_packed_input_typed_for_receiver<ExpectedType>(
            isolate,
            context,
            registry,
            args[index + argument_offset],
            item,
            args,
            record,
            argument_offset)) {
      return;
    }
    converted.push_back(item);
  }
  if (!packed_push_all_typed<ExpectedType>(record, converted)) {
    throw_container_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "PackedArray.push could not append all values.");
    return;
  }
  args.GetReturnValue().Set(
      v8::Number::New(
          isolate, double(packed_size_typed<ExpectedType>(record->value))));
}

template <Variant::Type ExpectedType>
void packed_clear_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_NATIVE_CALL_SPEED
  int argument_offset = 0;
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, ExpectedType, argument_offset);
#else
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), args.This(), ExpectedType);
#endif
  if (record == nullptr) return;
  packed_clear_typed<ExpectedType>(record);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  args.GetReturnValue().SetUndefined();
#else
  args.GetReturnValue().Set(v8::Undefined(isolate));
#endif
}

template <Variant::Type ExpectedType>
struct PackedBulkTypedArrayTraits {
  static constexpr bool kSupported = false;
  static constexpr size_t kElementBytes = 0;
  static constexpr size_t kComponentStride = 1;
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_BYTE_ARRAY> {
  static constexpr bool kSupported = true;
  static constexpr size_t kElementBytes = sizeof(uint8_t);
  static constexpr size_t kComponentStride = 1;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsUint8Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Uint8Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_INT32_ARRAY> {
  static constexpr bool kSupported = true;
  static constexpr size_t kElementBytes = sizeof(int32_t);
  static constexpr size_t kComponentStride = 1;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsInt32Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Int32Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_INT64_ARRAY> {
  static constexpr bool kSupported = true;
  static constexpr size_t kElementBytes = sizeof(int64_t);
  static constexpr size_t kComponentStride = 1;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsBigInt64Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::BigInt64Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_FLOAT32_ARRAY> {
  static constexpr bool kSupported = true;
  static constexpr size_t kElementBytes = sizeof(float);
  static constexpr size_t kComponentStride = 1;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsFloat32Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Float32Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_FLOAT64_ARRAY> {
  static constexpr bool kSupported = true;
  static constexpr size_t kElementBytes = sizeof(double);
  static constexpr size_t kComponentStride = 1;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsFloat64Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Float64Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_VECTOR2_ARRAY> {
  static constexpr bool kSupported = (sizeof(Vector2) == 2 * sizeof(float));
  static constexpr size_t kElementBytes = sizeof(float);
  static constexpr size_t kComponentStride = 2;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsFloat32Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Float32Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_VECTOR3_ARRAY> {
  static constexpr bool kSupported = (sizeof(Vector3) == 3 * sizeof(float));
  static constexpr size_t kElementBytes = sizeof(float);
  static constexpr size_t kComponentStride = 3;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsFloat32Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Float32Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_VECTOR4_ARRAY> {
  static constexpr bool kSupported = (sizeof(Vector4) == 4 * sizeof(float));
  static constexpr size_t kElementBytes = sizeof(float);
  static constexpr size_t kComponentStride = 4;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsFloat32Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Float32Array::New(buf, 0, len);
  }
};

template <>
struct PackedBulkTypedArrayTraits<Variant::PACKED_COLOR_ARRAY> {
  static constexpr bool kSupported = (sizeof(Color) == 4 * sizeof(float));
  static constexpr size_t kElementBytes = sizeof(float);
  static constexpr size_t kComponentStride = 4;
  static bool matches_view(v8::Local<v8::Value> val) { return !val.IsEmpty() && val->IsFloat32Array(); }
  template <typename BufferHandle>
  static v8::Local<v8::TypedArray> new_view(BufferHandle buf, size_t len) {
    return v8::Float32Array::New(buf, 0, len);
  }
};

v8::MaybeLocal<v8::Object> lookup_intrinsic_typed_array_prototype(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context) {
  v8::TryCatch try_catch(isolate);
  v8::Local<v8::ArrayBuffer> dummy_ab = v8::ArrayBuffer::New(isolate, 0);
  v8::Local<v8::Uint8Array> dummy_u8 = v8::Uint8Array::New(dummy_ab, 0, 0);
  v8::Local<v8::Value> u8_proto = dummy_u8->GetPrototype();
  if (u8_proto.IsEmpty() || !u8_proto->IsObject()) {
    try_catch.Reset();
    return v8::MaybeLocal<v8::Object>();
  }
  v8::Local<v8::Value> ta_proto = u8_proto.As<v8::Object>()->GetPrototype();
  if (ta_proto.IsEmpty() || !ta_proto->IsObject()) {
    try_catch.Reset();
    return v8::MaybeLocal<v8::Object>();
  }
  return ta_proto.As<v8::Object>();
}

bool validate_container_typed_array_view(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::TypedArray> view) {
  V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate);
  v8::Local<v8::Function> values_fn =
      arena != nullptr ? arena->typed_array_values() : v8::Local<v8::Function>();
  if (values_fn.IsEmpty()) {
    v8::TryCatch lookup_catch(isolate);
    v8::Local<v8::Object> ta_proto;
    v8::Local<v8::Value> raw_values;
    if (!lookup_intrinsic_typed_array_prototype(isolate, context).ToLocal(&ta_proto) ||
        !ta_proto->Get(context, make_string(isolate, "values")).ToLocal(&raw_values) ||
        !raw_values->IsFunction()) {
      lookup_catch.Reset();
      return false;
    }
    values_fn = raw_values.As<v8::Function>();
    if (arena != nullptr) {
      arena->cache_typed_array_values(values_fn);
    }
  }
  v8::TryCatch call_catch(isolate);
  v8::Local<v8::Value> iter;
  if (!values_fn->Call(context, view, 0, nullptr).ToLocal(&iter)) {
    call_catch.Reset();
    return false;
  }
  return true;
}

bool resolve_container_typed_array_writable_ptr(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::TypedArray> view,
    uint8_t *&out_ptr,
    size_t &out_elem_len,
    size_t &out_byte_len) {
  out_ptr = nullptr;
  out_elem_len = 0;
  out_byte_len = 0;
  if (!validate_container_typed_array_view(isolate, context, view)) {
    return false;
  }
  v8::TryCatch try_catch(isolate);
  v8::Local<v8::Object> ta_proto;
  v8::Local<v8::Value> desc_val;
  if (!lookup_intrinsic_typed_array_prototype(isolate, context).ToLocal(&ta_proto) ||
      !ta_proto->GetOwnPropertyDescriptor(context, make_string(isolate, "buffer")).ToLocal(&desc_val) ||
      !desc_val->IsObject()) {
    try_catch.Reset();
    return false;
  }
  v8::Local<v8::Value> getter_val;
  if (!desc_val.As<v8::Object>()->Get(context, make_string(isolate, "get")).ToLocal(&getter_val) ||
      !getter_val->IsFunction()) {
    try_catch.Reset();
    return false;
  }
  v8::Local<v8::Value> buf_val;
  if (!getter_val.As<v8::Function>()->Call(context, view, 0, nullptr).ToLocal(&buf_val)) {
    try_catch.Reset();
    return false;
  }
  uint8_t *base_bytes = nullptr;
  size_t buf_byte_len = 0;
  if (buf_val->IsArrayBuffer()) {
    v8::Local<v8::ArrayBuffer> ab = buf_val.As<v8::ArrayBuffer>();
    if (ab->WasDetached()) return false;
    base_bytes = static_cast<uint8_t *>(ab->Data());
    buf_byte_len = ab->ByteLength();
  } else if (buf_val->IsSharedArrayBuffer()) {
    v8::Local<v8::SharedArrayBuffer> sab = buf_val.As<v8::SharedArrayBuffer>();
    base_bytes = static_cast<uint8_t *>(sab->Data());
    buf_byte_len = sab->ByteLength();
  } else {
    return false;
  }
  const size_t byte_offset = view->ByteOffset();
  const size_t byte_len = view->ByteLength();
  if (byte_offset > buf_byte_len || byte_len > buf_byte_len - byte_offset) {
    return false;
  }
  out_elem_len = view->Length();
  out_byte_len = byte_len;
  out_ptr = base_bytes != nullptr ? (base_bytes + byte_offset) : nullptr;
  return true;
}

v8::Local<v8::Object> resolve_packed_bulk_receiver(
    const v8::FunctionCallbackInfo<v8::Value> &args,
    int &out_arg_offset) {
  out_arg_offset = 0;
  if (is_v8_native_variant_wrapper(args.This())) {
    return args.This();
  }
  if (args.Length() > 0 && args[0]->IsObject()) {
    v8::Local<v8::Object> candidate = args[0].As<v8::Object>();
    if (is_v8_native_variant_wrapper(candidate)) {
      out_arg_offset = 1;
      return candidate;
    }
  }
  return args.This();
}

template <Variant::Type ExpectedType, bool SharedBacking>
void packed_export_typed_array_impl(const v8::FunctionCallbackInfo<v8::Value> &args) {
  using Traits = PackedBulkTypedArrayTraits<ExpectedType>;
  static_assert(Traits::kSupported);
  v8::Isolate *isolate = args.GetIsolate();
  int arg_offset = 0;
  v8::Local<v8::Object> receiver = resolve_packed_bulk_receiver(args, arg_offset);
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), receiver, ExpectedType);
  if (record == nullptr) return;

  const auto *array = packed_array_typed<ExpectedType>(
      static_cast<const Variant *>(&record->value));
  if (array == nullptr) return;
  const size_t godot_len = static_cast<size_t>(std::max<int64_t>(0, array->size()));
  if (godot_len > std::numeric_limits<size_t>::max() / (Traits::kComponentStride * Traits::kElementBytes)) {
    throw_container_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "PackedArray TypedArray size overflow.");
    return;
  }
  const size_t typed_len = godot_len * Traits::kComponentStride;
  const size_t byte_len = typed_len * Traits::kElementBytes;
  const void *src_ptr = godot_len > 0 ? static_cast<const void *>(array->ptr()) : nullptr;

  if constexpr (SharedBacking) {
    v8::Local<v8::SharedArrayBuffer> sab;
    if (byte_len > 0) {
      std::unique_ptr<v8::BackingStore> store = v8::SharedArrayBuffer::NewBackingStore(
          isolate,
          byte_len,
          v8::BackingStoreInitializationMode::kUninitialized,
          v8::BackingStoreOnFailureMode::kReturnNull);
      if (!store || store->Data() == nullptr) {
        throw_container_error(
            isolate,
            "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
            "PackedArray SharedArrayBuffer allocation failed.");
        return;
      }
      if (src_ptr != nullptr) {
        std::memcpy(store->Data(), src_ptr, byte_len);
      }
      sab = v8::SharedArrayBuffer::New(isolate, std::move(store));
    } else {
      sab = v8::SharedArrayBuffer::New(isolate, 0);
    }
    args.GetReturnValue().Set(Traits::new_view(sab, typed_len));
  } else {
    v8::Local<v8::ArrayBuffer> ab;
    if (byte_len > 0) {
      std::unique_ptr<v8::BackingStore> store = v8::ArrayBuffer::NewBackingStore(
          isolate,
          byte_len,
          v8::BackingStoreInitializationMode::kUninitialized,
          v8::BackingStoreOnFailureMode::kReturnNull);
      if (!store || store->Data() == nullptr) {
        throw_container_error(
            isolate,
            "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
            "PackedArray ArrayBuffer allocation failed.");
        return;
      }
      if (src_ptr != nullptr) {
        std::memcpy(store->Data(), src_ptr, byte_len);
      }
      ab = v8::ArrayBuffer::New(isolate, std::move(store));
    } else {
      ab = v8::ArrayBuffer::New(isolate, 0);
    }
    args.GetReturnValue().Set(Traits::new_view(ab, typed_len));
  }
}

template <Variant::Type ExpectedType>
void packed_to_typed_array_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  packed_export_typed_array_impl<ExpectedType, false>(args);
}

template <Variant::Type ExpectedType>
void packed_to_shared_typed_array_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  packed_export_typed_array_impl<ExpectedType, true>(args);
}

template <Variant::Type ExpectedType>
void packed_copy_to_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  using Traits = PackedBulkTypedArrayTraits<ExpectedType>;
  static_assert(Traits::kSupported);
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  int arg_offset = 0;
  v8::Local<v8::Object> receiver = resolve_packed_bulk_receiver(args, arg_offset);
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), receiver, ExpectedType, &registry);
  if (record == nullptr) return;

  if (args.Length() <= arg_offset || !Traits::matches_view(args[arg_offset])) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.copyTo requires a matching destination TypedArray.");
    return;
  }

  size_t dst_elem_offset = 0;
  if (args.Length() > arg_offset + 1 && !args[arg_offset + 1]->IsUndefined()) {
    if (!args[arg_offset + 1]->IsNumber()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "PackedArray.copyTo targetOffset must be an integer.");
      return;
    }
    const double raw_offset = args[arg_offset + 1].As<v8::Number>()->Value();
    if (!std::isfinite(raw_offset) || std::trunc(raw_offset) != raw_offset ||
        raw_offset < 0.0 || raw_offset > static_cast<double>(GODOTTSX_MAX_SAFE_INTEGER)) {
      throw_container_error(
          isolate,
          "JSB_OUT_OF_RANGE",
          "PackedArray.copyTo targetOffset is out of range.");
      return;
    }
    dst_elem_offset = static_cast<size_t>(raw_offset);
  }

  v8::Local<v8::TypedArray> dst_view = args[arg_offset].As<v8::TypedArray>();
  uint8_t *dst_base_ptr = nullptr;
  size_t dst_elem_len = 0;
  size_t dst_byte_len = 0;
  if (!resolve_container_typed_array_writable_ptr(
          isolate, context, dst_view, dst_base_ptr, dst_elem_len, dst_byte_len)) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.copyTo destination TypedArray buffer is detached or out of bounds.");
    return;
  }

  GodotTSXNativeVariantRecord *verified_record = require_v8_native_variant_callback(
      isolate, registry, receiver, ExpectedType);
  if (verified_record == nullptr) return;
  if (verified_record != record) {
    throw_container_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Native container receiver changed during copyTo validation.");
    return;
  }

  const auto *array = packed_array_typed<ExpectedType>(
      static_cast<const Variant *>(&record->value));
  if (array == nullptr) return;
  const size_t godot_len = static_cast<size_t>(std::max<int64_t>(0, array->size()));
  const size_t src_typed_len = godot_len * Traits::kComponentStride;
  if (dst_elem_offset > dst_elem_len || src_typed_len > dst_elem_len - dst_elem_offset) {
    throw_container_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "PackedArray.copyTo destination TypedArray is too small.");
    return;
  }
  const size_t copy_bytes = src_typed_len * Traits::kElementBytes;
  if (copy_bytes > 0) {
    const void *src_ptr = static_cast<const void *>(array->ptr());
    if (src_ptr == nullptr || dst_base_ptr == nullptr) {
      throw_container_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "PackedArray.copyTo encountered an invalid buffer pointer.");
      return;
    }
    std::memcpy(dst_base_ptr + dst_elem_offset * Traits::kElementBytes, src_ptr, copy_bytes);
  }
  args.GetReturnValue().Set(v8::Number::New(isolate, static_cast<double>(src_typed_len)));
}

template <Variant::Type ExpectedType>
void packed_copy_from_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  using Traits = PackedBulkTypedArrayTraits<ExpectedType>;
  static_assert(Traits::kSupported);
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  int arg_offset = 0;
  v8::Local<v8::Object> receiver = resolve_packed_bulk_receiver(args, arg_offset);
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_typed_receiver(
      isolate, args.Data(), receiver, ExpectedType, &registry);
  if (record == nullptr) return;

  if (args.Length() <= arg_offset || !Traits::matches_view(args[arg_offset])) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.copyFrom requires a matching source TypedArray.");
    return;
  }

  v8::Local<v8::TypedArray> src_view = args[arg_offset].As<v8::TypedArray>();
  if (!validate_container_typed_array_view(isolate, context, src_view)) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.copyFrom source TypedArray buffer is detached or out of bounds.");
    return;
  }

  GodotTSXNativeVariantRecord *verified_record = require_v8_native_variant_callback(
      isolate, registry, receiver, ExpectedType);
  if (verified_record == nullptr) return;
  if (verified_record != record) {
    throw_container_error(
        isolate,
        "JSB_OBJECT_DISPOSED",
        "Native container receiver changed during copyFrom validation.");
    return;
  }

  const size_t src_elem_len = src_view->Length();
  const size_t src_byte_len = src_view->ByteLength();
  if (src_elem_len > std::numeric_limits<size_t>::max() / Traits::kElementBytes ||
      src_byte_len != src_elem_len * Traits::kElementBytes) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.copyFrom source TypedArray length is invalid.");
    return;
  }
  if (src_elem_len % Traits::kComponentStride != 0) {
    throw_container_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "PackedArray.copyFrom Float32Array length must be a multiple of component stride.");
    return;
  }
  const size_t new_godot_count = src_elem_len / Traits::kComponentStride;
  if (new_godot_count > static_cast<size_t>(std::numeric_limits<int32_t>::max())) {
    throw_container_error(
        isolate,
        "JSB_OUT_OF_RANGE",
        "PackedArray.copyFrom element count exceeds maximum PackedArray capacity.");
    return;
  }

  auto *array = packed_array_typed<ExpectedType>(&record->value);
  if (array == nullptr) return;
  const int64_t target_size = static_cast<int64_t>(new_godot_count);
  if (array->size() != target_size) {
    if (array->resize(target_size) != OK) {
      throw_container_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "PackedArray.copyFrom failed to resize native buffer.");
      return;
    }
  }
  if (src_byte_len > 0) {
    void *dst_ptr = static_cast<void *>(array->ptrw());
    if (dst_ptr == nullptr || src_view->CopyContents(dst_ptr, src_byte_len) != src_byte_len) {
      throw_container_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "PackedArray.copyFrom failed to copy TypedArray contents.");
      return;
    }
  }
  args.GetReturnValue().Set(receiver);
}

void get_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
  V8NativeVariantWrapperState *state = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  Variant::Type admitted_type = Variant::NIL;
  GodotTSXNativeVariantRecord *record = require_receiver(
      isolate, args.Data(), args.This(), &registry, &admitted_type, &state);
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  Variant::Type admitted_type = Variant::NIL;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry, &admitted_type);
#endif
  if (record == nullptr) return;
  if (container_type_in_input_segment(record, admitted_type) == Variant::ARRAY) {
    const Array *array = VariantInternal::get_array(&record->value);
    if (array == nullptr) return;
    int64_t index = -1;
    if (!read_index(isolate, args, array->size(), index)) return;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    set_public_variant_return(
        state, isolate, context, registry, (*array)[index], args.GetReturnValue());
#else
    v8::Local<v8::Value> result;
    if (public_variant_value(
            state,
            isolate,
            context,
            registry,
            (*array)[index]).ToLocal(&result)) {
      args.GetReturnValue().Set(result);
    }
#endif
    return;
  }
  if (container_type_in_input_segment(record, admitted_type) == Variant::DICTIONARY) {
    if (args.Length() < 1) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Dictionary.get requires a key.");
      return;
    }
    V8NativeVariantInput key;
    if (!convert_variant_argument_for_receiver(
            isolate,
            context,
            registry,
            args[0],
            key,
            args,
            record,
            0)) {
      return;
    }
    V8NativeVariantInput default_value;
    if (args.Length() > 1 && !convert_variant_argument_for_receiver(
            isolate,
            context,
            registry,
            args[1],
            default_value,
            args,
            record,
            0)) {
      return;
    }
    if (args.Length() <= 1) default_value.ensure_default();
    const Dictionary *dictionary = VariantInternal::get_dictionary(&record->value);
    if (dictionary == nullptr) return;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    set_public_variant_return(
        state,
        isolate,
        context,
        registry,
        dictionary->get(key.value(), default_value.value()),
        args.GetReturnValue());
#else
    v8::Local<v8::Value> result;
    if (public_variant_value(
            state,
            isolate,
            context,
            registry,
            dictionary->get(key.value(), default_value.value())).ToLocal(&result)) {
      args.GetReturnValue().Set(result);
    }
#endif
    return;
  }
  const int64_t size = packed_size(record->value);
  int64_t index = -1;
  if (!read_index(isolate, args, size, index)) return;
  if (context.IsEmpty()) context = isolate->GetCurrentContext();
  v8::Local<v8::Value> result;
  if (packed_get(
          isolate,
          context,
          record->value,
          index).ToLocal(&result)) {
    args.GetReturnValue().Set(result);
  }
}

void set_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#endif
  int argument_offset = 0;
  Variant::Type admitted_type = Variant::NIL;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_mutating_receiver(args, V8_NATIVE_VARIANT_ANY_TYPE, argument_offset, &registry, &admitted_type);
#else
  v8::Local<v8::Object> receiver =
      resolve_explicit_native_receiver(args, argument_offset);
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), receiver, &registry, &admitted_type);
#endif
  if (record == nullptr) return;
  if (args.Length() < argument_offset + 2) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Container.set requires a key or index and a value.");
    return;
  }
  if (container_type_in_input_segment(record, admitted_type) == Variant::ARRAY) {
    Array *array = VariantInternal::get_array(&record->value);
    if (array == nullptr) return;
    int64_t index = -1;
    V8NativeVariantInput converted;
    if (!read_index(isolate, args, array->size(), index, argument_offset) ||
        !convert_variant_argument_for_receiver(
            isolate,
            context,
            registry,
            args[argument_offset + 1],
            converted,
            args,
            record,
            argument_offset)) {
      return;
    }
    if (
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
        !is_v8_smi_or_string_fast(args[argument_offset + 1]) &&
#endif
        args[argument_offset + 1]->IsObject() &&
        !read_index(isolate, args, array->size(), index, argument_offset)) return;
    array->set(index, converted.value());
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    args.GetReturnValue().SetUndefined();
#else
    args.GetReturnValue().Set(v8::Undefined(isolate));
#endif
    return;
  }
  if (container_type_in_input_segment(record, admitted_type) == Variant::DICTIONARY) {
    V8NativeVariantInput key;
    V8NativeVariantInput converted;
    if (!convert_variant_argument_for_receiver(
            isolate,
            context,
            registry,
            args[argument_offset],
            key,
            args,
            record,
            argument_offset) ||
        !convert_variant_argument_for_receiver(
            isolate,
            context,
            registry,
            args[argument_offset + 1],
            converted,
            args,
            record,
            argument_offset)) {
      return;
    }
    Dictionary *dictionary = VariantInternal::get_dictionary(&record->value);
    if (dictionary == nullptr) return;
    const bool assigned = dictionary->set(key.value(), converted.value());
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
    args.GetReturnValue().Set(assigned);
#else
    args.GetReturnValue().Set(v8::Boolean::New(isolate, assigned));
#endif
    return;
  }
  const int64_t size = packed_size(record->value);
  int64_t index = -1;
  PackedInput converted;
  if (context.IsEmpty()) context = isolate->GetCurrentContext();
  if (!read_index(isolate, args, size, index, argument_offset) ||
      !convert_packed_input_for_receiver(
          isolate,
          context,
          registry,
          container_type_in_input_segment(record, admitted_type),
          args[argument_offset + 1],
          converted,
          args,
          record,
          argument_offset)) {
    return;
  }
  if (args[argument_offset + 1]->IsObject() &&
      !read_index(isolate, args, packed_size(record->value), index,
          argument_offset)) return;
  if (!packed_set(record, index, converted)) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "PackedArray.set received an unsupported container type.");
    return;
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  args.GetReturnValue().SetUndefined();
#else
  args.GetReturnValue().Set(v8::Undefined(isolate));
#endif
}

void push_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  GodotTSXTypedBindingRegistry *registry = nullptr;
  Variant::Type admitted_type = Variant::NIL;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry, &admitted_type);
  if (record == nullptr) return;
  if (container_type_in_input_segment(record, admitted_type) == Variant::ARRAY) {
    if (args.Length() == 1) {
      V8NativeVariantInput item;
      if (!convert_variant_argument_for_receiver(
              isolate,
              context,
              registry,
              args[0],
              item,
              args,
              record,
              0)) {
        return;
      }
      Array *array = VariantInternal::get_array(&record->value);
      if (array == nullptr) return;
      array->push_back(item.value());
      args.GetReturnValue().Set(v8::Number::New(isolate, double(array->size())));
      return;
    }
    std::vector<Variant> converted;
    converted.reserve(size_t(args.Length()));
    for (int index = 0; index < args.Length(); index += 1) {
      V8NativeVariantInput item;
      if (!convert_variant_argument_for_receiver(
              isolate,
              context,
              registry,
              args[index],
              item,
              args,
              record,
              0)) {
        return;
      }
      converted.push_back(item.value());
    }
    Array *array = VariantInternal::get_array(&record->value);
    if (array == nullptr) return;
    for (const Variant &item : converted) array->push_back(item);
    args.GetReturnValue().Set(v8::Number::New(isolate, double(array->size())));
    return;
  }
  if (!is_packed_type(container_type_in_input_segment(record, admitted_type))) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "push is only available on Array and PackedArray wrappers.");
    return;
  }
  if (args.Length() == 1) {
    PackedInput item;
    if (!convert_packed_input_for_receiver(
            isolate,
            context,
            registry,
            container_type_in_input_segment(record, admitted_type),
            args[0],
            item,
            args,
            record,
            0)) {
      return;
    }
    if (!packed_push_one(record, item)) {
      throw_container_error(
          isolate,
          "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
          "PackedArray.push could not append its value.");
      return;
    }
    args.GetReturnValue().Set(
        v8::Number::New(isolate, double(packed_size(record->value))));
    return;
  }
  std::vector<PackedInput> converted;
  converted.reserve(size_t(args.Length()));
  for (int index = 0; index < args.Length(); index += 1) {
    PackedInput item;
    if (!convert_packed_input_for_receiver(
            isolate,
            context,
            registry,
            container_type_in_input_segment(record, admitted_type),
            args[index],
            item,
            args,
            record,
            0)) {
      return;
    }
    converted.push_back(item);
  }
  if (!packed_push_all(record, converted)) {
    throw_container_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "PackedArray.push could not append all values.");
    return;
  }
  args.GetReturnValue().Set(
      v8::Number::New(isolate, double(packed_size(record->value))));
}

void clear_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  Variant::Type admitted_type = Variant::NIL;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), nullptr, &admitted_type);
  if (record == nullptr) return;
  if (container_type_in_input_segment(record, admitted_type) == Variant::ARRAY) {
    Array *array = VariantInternal::get_array(&record->value);
    if (array != nullptr) array->clear();
  } else if (container_type_in_input_segment(record, admitted_type) == Variant::DICTIONARY) {
    Dictionary *dictionary = VariantInternal::get_dictionary(&record->value);
    if (dictionary != nullptr) dictionary->clear();
  } else {
    packed_clear(record);
  }
  args.GetReturnValue().Set(v8::Undefined(isolate));
}

void has_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#endif
  GodotTSXTypedBindingRegistry *registry = nullptr;
  Variant::Type admitted_type = Variant::NIL;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry, &admitted_type);
  if (record == nullptr) return;
  if (container_type_in_input_segment(record, admitted_type) != Variant::DICTIONARY || args.Length() < 1) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "Dictionary.has requires a Dictionary wrapper and a key.");
    return;
  }
  V8NativeVariantInput key;
  if (!convert_variant_argument_for_receiver(
          isolate,
          context,
          registry,
          args[0],
          key,
          args,
          record,
          0)) {
    return;
  }
  const Dictionary *dictionary = VariantInternal::get_dictionary(&record->value);
  if (dictionary == nullptr) return;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  args.GetReturnValue().Set(dictionary->has(key.value()));
#else
  args.GetReturnValue().Set(
      v8::Boolean::New(isolate, dictionary->has(key.value())));
#endif
}

void erase_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  v8::Local<v8::Context> context;
#else
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#endif
  int argument_offset = 0;
  Variant::Type admitted_type = Variant::NIL;
  GodotTSXTypedBindingRegistry *registry = nullptr;
#if GODOTTSX_NATIVE_CALL_SPEED
  GodotTSXNativeVariantRecord *record = require_mutating_receiver(
      args, V8_NATIVE_VARIANT_ANY_TYPE, argument_offset, &registry, &admitted_type);
#else
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry, &admitted_type);
#endif
  if (record == nullptr) return;
  const Variant::Type type = container_type_in_input_segment(record, admitted_type);
  if ((type != Variant::ARRAY && type != Variant::DICTIONARY) ||
      args.Length() < argument_offset + 1) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "erase requires an Array value or Dictionary key.");
    return;
  }
  V8NativeVariantInput key;
  if (!convert_variant_argument_for_receiver(
          isolate,
          context,
          registry,
          args[argument_offset],
          key,
          args,
          record,
          argument_offset)) {
    return;
  }
  bool erased = false;
  if (type == Variant::ARRAY) {
    Array *array = VariantInternal::get_array(&record->value);
    if (array == nullptr) return;
    // Keep the boolean result aligned with Typed ABI v2 when no value matches.
    erased = array->find(key.value()) >= 0;
    if (erased) array->erase(key.value());
  } else {
    Dictionary *dictionary = VariantInternal::get_dictionary(&record->value);
    if (dictionary == nullptr) return;
    erased = dictionary->erase(key.value());
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  args.GetReturnValue().Set(erased);
#else
  args.GetReturnValue().Set(v8::Boolean::New(isolate, erased));
#endif
}

v8::MaybeLocal<v8::Array> dictionary_pairs(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Dictionary &dictionary) {
  const Array keys = dictionary.keys();
  v8::Local<v8::Array> pairs = v8::Array::New(isolate, int(keys.size()));
  for (int64_t index = 0; index < keys.size(); index += 1) {
    const Variant &key = keys[index];
    v8::Local<v8::Value> key_value;
    v8::Local<v8::Value> item_value;
    if (!public_dictionary_key_value(
            state,
            isolate,
            context,
            registry,
            key).ToLocal(&key_value) ||
        !public_variant_value(
            state,
            isolate,
            context,
            registry,
            dictionary[key]).ToLocal(&item_value)) {
      return v8::MaybeLocal<v8::Array>();
    }
    v8::Local<v8::Array> pair = v8::Array::New(isolate, 2);
    if (!pair->Set(context, 0, key_value).FromMaybe(false) ||
        !pair->Set(context, 1, item_value).FromMaybe(false) ||
        !pairs->Set(context, uint32_t(index), pair).FromMaybe(false)) {
      return v8::MaybeLocal<v8::Array>();
    }
  }
  return pairs;
}

void entries_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#if GODOTTSX_NATIVE_CALL_SPEED
  V8NativeVariantWrapperState *state = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_receiver(
      isolate, args.Data(), args.This(), &registry, nullptr, &state);
#else
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry);
#endif
  if (record == nullptr) return;
  if (record->value.get_type() != Variant::DICTIONARY) {
    throw_container_error(
        isolate,
        "JSB_TYPE_MISMATCH",
        "entries is only available on Dictionary wrappers.");
    return;
  }
  const Dictionary *dictionary = VariantInternal::get_dictionary(&record->value);
  if (dictionary == nullptr) return;
  v8::Local<v8::Array> pairs;
  if (!dictionary_pairs(
          state,
          isolate,
          context,
          registry,
          *dictionary).ToLocal(&pairs)) {
    return;
  }
  v8::Local<v8::Value> iterator_method;
  if (!pairs->Get(
          context,
          v8::Symbol::GetIterator(isolate)).ToLocal(&iterator_method) ||
      !iterator_method->IsFunction()) {
    throw_container_error(
        isolate,
        "JSB_NATIVE_VALUE_ALLOCATION_FAILED",
        "Dictionary.entries iterator is unavailable.");
    return;
  }
  v8::Local<v8::Value> iterator;
  if (iterator_method.As<v8::Function>()->Call(
          context,
          pairs,
          0,
          nullptr).ToLocal(&iterator)) {
    args.GetReturnValue().Set(iterator);
  }
}

void duplicate_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#if GODOTTSX_NATIVE_CALL_SPEED
  V8NativeVariantWrapperState *state = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_receiver(
      isolate, args.Data(), args.This(), &registry, nullptr, &state);
#else
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry);
#endif
  if (record == nullptr) return;
  bool deep = false;
  if (!is_packed_type(record->value.get_type()) && args.Length() > 0) {
    if (!args[0]->IsBoolean()) {
      throw_container_error(
          isolate,
          "JSB_TYPE_MISMATCH",
          "Array or Dictionary duplicate deep flag must be boolean.");
      return;
    }
    deep = args[0]->BooleanValue(isolate);
  }
  Variant duplicate;
  if (record->value.get_type() == Variant::ARRAY) {
    const Array *array = VariantInternal::get_array(&record->value);
    if (array == nullptr) return;
    duplicate = array->duplicate(deep);
  } else if (record->value.get_type() == Variant::DICTIONARY) {
    const Dictionary *dictionary = VariantInternal::get_dictionary(&record->value);
    if (dictionary == nullptr) return;
    duplicate = dictionary->duplicate(deep);
  } else {
    duplicate = packed_duplicate(record->value);
  }
  v8::Local<v8::Object> wrapper;
  if (make_v8_native_variant_wrapper(
          state,
          isolate,
          context,
          registry,
          duplicate).ToLocal(&wrapper)) {
    args.GetReturnValue().Set(wrapper);
  }
}

void snapshot_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
#if GODOTTSX_NATIVE_CALL_SPEED
  V8NativeVariantWrapperState *state = nullptr;
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record = require_receiver(
      isolate, args.Data(), args.This(), &registry, nullptr, &state);
#else
  V8NativeVariantWrapperState *state = callback_state(args.Data());
  GodotTSXTypedBindingRegistry *registry = nullptr;
  GodotTSXNativeVariantRecord *record =
      require_receiver(isolate, args.Data(), args.This(), &registry);
#endif
  if (record == nullptr) return;
  v8::Local<v8::Value> snapshot;
  if (is_packed_type(record->value.get_type())) {
    if (packed_snapshot(
            isolate,
            context,
            record->value).ToLocal(&snapshot)) {
      args.GetReturnValue().Set(snapshot);
    }
    return;
  }
  SnapshotContext snapshot_context;
  if (snapshot_value(
          state,
          isolate,
          context,
          registry,
          record->value,
          snapshot_context).ToLocal(&snapshot)) {
    args.GetReturnValue().Set(snapshot);
  }
}

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
_FORCE_INLINE_ const Variant *try_convert_primitive_to_fast_variant(
    V8NativeVariantFastCache *cache,
    v8::Isolate *isolate,
    v8::Local<v8::Value> value,
    bool is_key_slot,
    bool allow_str_populate,
    std::optional<Variant> &str_fallback) {
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  const A raw = v8::internal::ValueHelper::ValueAsAddress(*value);
  if (!I::HasHeapObjectTag(raw)) {
    int64_t *int_ptr = is_key_slot ? cache->scratch_key_int_ptr : cache->scratch_val_int_ptr;
    if (V8_UNLIKELY(int_ptr == nullptr)) return nullptr;
    *int_ptr = static_cast<int64_t>(I::SmiValue(raw));
    return is_key_slot ? &cache->scratch_key_int : &cache->scratch_val_int;
  }
  const int inst_type = I::GetInstanceType(raw);
  if (inst_type < I::kFirstNonstringType) {
    v8::Local<v8::String> str = value.As<v8::String>();
    if (g_v8_string_shape_state_pub.load(std::memory_order_relaxed) == 1) {
      const bool flat_intern =
          (inst_type & 0x07) == g_v8_string_shape_seq_rep_tag_pub &&
          (inst_type & g_v8_string_shape_not_internalized_mask_pub) == 0;
      if (flat_intern) {
#if GODOTTSX_ENABLE_TEST_PROBES
        bool l1_direct_eligible = true;
        if (const Variant *hit = try_lookup_v8_string_variant_l1_fast(cache, str, &l1_direct_eligible);
            V8_LIKELY(hit != nullptr)) {
          if (auto *arena = V8TypedObjectArena::from_isolate(isolate)) {
            if (auto *registry = arena->binding_registry()) {
              registry->note_v8_string_input(l1_direct_eligible);
            }
          }
          return hit;
        }
#else
        if (const Variant *hit = try_lookup_v8_string_variant_l1_fast(cache, str);
            V8_LIKELY(hit != nullptr)) {
          return hit;
        }
#endif
      } else {
        String *scratch_ptr = is_key_slot ? cache->scratch_key_string_ptr
                                          : cache->scratch_val_string_ptr;
        if (V8_LIKELY(scratch_ptr != nullptr && str->Length() <= 256)) {
          read_v8_primitive_string_into_fast(isolate, str, inst_type, *scratch_ptr);
          return is_key_slot ? &cache->scratch_key_string
                             : &cache->scratch_val_string;
        }
      }
    } else {
#if GODOTTSX_ENABLE_TEST_PROBES
      bool l1_direct_eligible = true;
      if (const Variant *hit =
              try_lookup_v8_string_variant_l1_fast(cache, str, &l1_direct_eligible);
          V8_LIKELY(hit != nullptr)) {
        if (auto *arena = V8TypedObjectArena::from_isolate(isolate)) {
          if (auto *registry = arena->binding_registry()) {
            registry->note_v8_string_input(l1_direct_eligible);
          }
        }
        return hit;
      }
#else
      if (const Variant *hit =
              try_lookup_v8_string_variant_l1_fast(cache, str);
          V8_LIKELY(hit != nullptr)) {
        return hit;
      }
#endif
    }
    return resolve_v8_string_variant_slow(
        cache, isolate, str, is_key_slot, allow_str_populate, str_fallback);
  }
  if (inst_type == I::kOddballType) {
    if (value->IsNullOrUndefined()) {
      return &cache->scratch_nil;
    }
    if (!is_key_slot && value->IsBoolean() &&
        V8_LIKELY(cache->scratch_val_bool_ptr != nullptr)) {
      *cache->scratch_val_bool_ptr = value->IsTrue();
      return &cache->scratch_val_bool;
    }
    return nullptr;
  }
  if (!is_key_slot && value->IsNumber()) {
    const double number = value.As<v8::Number>()->Value();
    if (std::isfinite(number) && std::trunc(number) == number) {
      if (V8_UNLIKELY(std::abs(number) > double(GODOTTSX_MAX_SAFE_INTEGER) ||
                      cache->scratch_val_int_ptr == nullptr)) {
        return nullptr;
      }
      *cache->scratch_val_int_ptr = static_cast<int64_t>(number);
      return &cache->scratch_val_int;
    }
    if (V8_UNLIKELY(cache->scratch_val_float_ptr == nullptr)) return nullptr;
    *cache->scratch_val_float_ptr = number;
    return &cache->scratch_val_float;
  }
  return nullptr;
}

_FORCE_INLINE_ void set_public_variant_return_inline(
    V8NativeVariantWrapperState *state,
    const V8NativeVariantFastCache *cache,
    v8::Isolate *isolate,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    v8::ReturnValue<v8::Value> return_value) {
  switch (fast_variant_type(cache, value)) {
    case Variant::NIL:
      return_value.SetUndefined();
      return;
    case Variant::BOOL:
      return_value.Set(*fast_variant_payload_ptr<bool>(cache, &value));
      return;
    case Variant::INT: {
      const int64_t iv = *fast_variant_payload_ptr<int64_t>(cache, &value);
      if (V8_LIKELY(iv >= int64_t(std::numeric_limits<int32_t>::min()) &&
                    iv <= int64_t(std::numeric_limits<int32_t>::max()))) {
        return_value.Set(static_cast<int32_t>(iv));
        return;
      }
      break;
    }
    case Variant::FLOAT:
      return_value.Set(*fast_variant_payload_ptr<double>(cache, &value));
      return;
    case Variant::STRING: {
      const String *str = fast_variant_payload_ptr<String>(cache, &value);
      if (V8_UNLIKELY(str == nullptr || str->is_empty())) {
        return_value.SetEmptyString();
        return;
      }
      return_value.Set(make_v8_string(isolate, *str));
      return;
    }
    default:
      break;
  }
  set_public_variant_return(
      state, isolate, v8::Local<v8::Context>(), registry, value, return_value);
}

void array_length_fast_callback(
    v8::Local<v8::Name> property,
    const v8::PropertyCallbackInfo<v8::Value> &info) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(info.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, info.This(), registry, Variant::ARRAY);
  if (V8_UNLIKELY(record == nullptr)) {
    array_length_callback(property, info);
    return;
  }
  const Array *array = fast_variant_payload_ptr<Array>(cache, &record->value);
  if (V8_UNLIKELY(array == nullptr)) return;
  const int64_t size = array->size();
  if (V8_LIKELY(size <= int64_t(std::numeric_limits<int32_t>::max()))) {
    info.GetReturnValue().Set(static_cast<int32_t>(size));
  } else {
    info.GetReturnValue().Set(v8::Number::New(info.GetIsolate(), double(size)));
  }
}

void array_get_fast_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::ARRAY);
  if (V8_LIKELY(record != nullptr && args.Length() >= 1)) {
    const v8::internal::Address raw_idx =
        v8::internal::ValueHelper::ValueAsAddress(*args[0]);
    if (V8_LIKELY(!v8::internal::Internals::HasHeapObjectTag(raw_idx))) {
      const int64_t index = int64_t(v8::internal::Internals::SmiValue(raw_idx));
      const Array *array = fast_variant_payload_ptr<Array>(cache, &record->value);
      if (V8_LIKELY(array != nullptr && index >= 0)) {
        const Variant *elem = reinterpret_cast<const Variant *>(
            ::godot::gdextension_interface::array_operator_index_const(
                array->_native_ptr(), index));
        if (V8_LIKELY(elem != nullptr)) {
          set_public_variant_return_inline(
              state, cache, args.GetIsolate(), registry, *elem,
              args.GetReturnValue());
          return;
        }
      }
    }
  }
  array_get_callback(args);
}

void array_set_fast_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::ARRAY);
  if (V8_LIKELY(record != nullptr && args.Length() >= 2)) {
    const v8::internal::Address raw_idx =
        v8::internal::ValueHelper::ValueAsAddress(*args[0]);
    if (V8_LIKELY(!v8::internal::Internals::HasHeapObjectTag(raw_idx))) {
      const int64_t index = int64_t(v8::internal::Internals::SmiValue(raw_idx));
      Array *array = fast_variant_payload_ptr<Array>(cache, &record->value);
      if (V8_LIKELY(array != nullptr && index >= 0 && index < array->size())) {
        std::optional<Variant> str_fallback;
        const Variant *val = try_convert_primitive_to_fast_variant(
            cache, args.GetIsolate(), args[1], false, true, str_fallback);
        if (V8_LIKELY(val != nullptr)) {
          array->set(index, *val);
          args.GetReturnValue().SetUndefined();
          return;
        }
      }
    }
  }
  array_set_callback(args);
}

void array_push_fast_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::ARRAY);
  if (V8_LIKELY(record != nullptr && args.Length() == 1)) {
    std::optional<Variant> str_fallback;
    const Variant *val = try_convert_primitive_to_fast_variant(
        cache, args.GetIsolate(), args[0], false, true, str_fallback);
    if (V8_LIKELY(val != nullptr)) {
      Array *array = fast_variant_payload_ptr<Array>(cache, &record->value);
      if (V8_LIKELY(array != nullptr)) {
        array->push_back(*val);
        const int64_t new_size = array->size();
        if (V8_LIKELY(new_size <= int64_t(std::numeric_limits<int32_t>::max()))) {
          args.GetReturnValue().Set(static_cast<int32_t>(new_size));
        } else {
          args.GetReturnValue().Set(
              v8::Number::New(args.GetIsolate(), double(new_size)));
        }
        return;
      }
    }
  }
  array_push_callback(args);
}

void array_clear_fast_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::ARRAY);
  if (V8_UNLIKELY(record == nullptr)) {
    array_clear_callback(args);
    return;
  }
  Array *array = fast_variant_payload_ptr<Array>(cache, &record->value);
  if (V8_LIKELY(array != nullptr)) array->clear();
  args.GetReturnValue().SetUndefined();
}

void dictionary_get_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::DICTIONARY);
  const int argc = args.Length();
  if (V8_LIKELY(record != nullptr && (argc == 1 || argc == 2))) {
    v8::Isolate *isolate = args.GetIsolate();
    std::optional<Variant> key_fallback;
    const Variant *key = try_convert_primitive_to_fast_variant(
        cache, isolate, args[0], true, true, key_fallback);
    if (V8_LIKELY(key != nullptr)) {
      std::optional<Variant> def_fallback;
      const Variant *def_val = &cache->scratch_nil;
      if (argc == 2) {
        def_val = try_convert_primitive_to_fast_variant(
            cache, isolate, args[1], false, false, def_fallback);
      }
      if (V8_LIKELY(def_val != nullptr)) {
        const Dictionary *dictionary =
            fast_variant_payload_ptr<Dictionary>(cache, &record->value);
        if (V8_LIKELY(dictionary != nullptr)) {
          const Variant result = dictionary->get(*key, *def_val);
          set_public_variant_return_inline(
              state, cache, isolate, registry, result, args.GetReturnValue());
          return;
        }
      }
    }
  }
  get_callback(args);
}

void dictionary_set_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::DICTIONARY);
  if (V8_LIKELY(record != nullptr && args.Length() >= 2)) {
    v8::Isolate *isolate = args.GetIsolate();
    std::optional<Variant> key_fallback;
    const Variant *key = try_convert_primitive_to_fast_variant(
        cache, isolate, args[0], true, true, key_fallback);
    if (V8_LIKELY(key != nullptr)) {
      std::optional<Variant> val_fallback;
      const Variant *val = try_convert_primitive_to_fast_variant(
          cache, isolate, args[1], false, false, val_fallback);
      if (V8_LIKELY(val != nullptr)) {
        Dictionary *dictionary =
            fast_variant_payload_ptr<Dictionary>(cache, &record->value);
        if (V8_LIKELY(dictionary != nullptr)) {
          const bool assigned = dictionary->set(*key, *val);
          if (V8_UNLIKELY(val == &cache->scratch_val_string &&
                          g_v8_string_shape_state_pub.load(std::memory_order_relaxed) == 1)) {
            const v8::internal::Address raw_val =
                v8::internal::ValueHelper::ValueAsAddress(*args[1]);
            const int vt = v8::internal::Internals::GetInstanceType(raw_val);
            if ((vt & 0x07) == g_v8_string_shape_seq_rep_tag_pub &&
                (vt & g_v8_string_shape_not_internalized_mask_pub) == 0) {
              populate_v8_string_variant_cache_slow(
                  cache, isolate, args[1].As<v8::String>(), *val);
            }
          }
          args.GetReturnValue().Set(assigned);
          return;
        }
      }
    }
  }
  set_callback(args);
}

void dictionary_has_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::DICTIONARY);
  if (V8_LIKELY(record != nullptr && args.Length() >= 1)) {
    std::optional<Variant> key_fallback;
    const Variant *key = try_convert_primitive_to_fast_variant(
        cache, args.GetIsolate(), args[0], true, true, key_fallback);
    if (V8_LIKELY(key != nullptr)) {
      const Dictionary *dictionary =
          fast_variant_payload_ptr<Dictionary>(cache, &record->value);
      if (V8_LIKELY(dictionary != nullptr)) {
        args.GetReturnValue().Set(dictionary->has(*key));
        return;
      }
    }
  }
  has_callback(args);
}

void dictionary_erase_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::DICTIONARY);
  if (V8_LIKELY(record != nullptr && args.Length() >= 1)) {
    std::optional<Variant> key_fallback;
    const Variant *key = try_convert_primitive_to_fast_variant(
        cache, args.GetIsolate(), args[0], true, true, key_fallback);
    if (V8_LIKELY(key != nullptr)) {
      Dictionary *dictionary =
          fast_variant_payload_ptr<Dictionary>(cache, &record->value);
      if (V8_LIKELY(dictionary != nullptr)) {
        args.GetReturnValue().Set(dictionary->erase(*key));
        return;
      }
    }
  }
  erase_callback(args);
}

void dictionary_clear_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  auto *state = static_cast<V8NativeVariantWrapperState *>(
      extract_v8_external_value_fast(args.Data()));
  GodotTSXTypedBindingRegistry *registry =
      get_v8_native_variant_wrapper_registry_fast(state);
  V8NativeVariantFastCache *cache = get_v8_native_variant_fast_cache(state);
  GodotTSXNativeVariantRecord *record = try_require_v8_native_variant_fast(
      cache, args.This(), registry, Variant::DICTIONARY);
  if (V8_UNLIKELY(record == nullptr)) {
    clear_callback(args);
    return;
  }
  Dictionary *dictionary =
      fast_variant_payload_ptr<Dictionary>(cache, &record->value);
  if (V8_LIKELY(dictionary != nullptr)) dictionary->clear();
  args.GetReturnValue().SetUndefined();
}
#endif

void set_method(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::ObjectTemplate> object_template,
    const char *name,
    v8::FunctionCallback callback) {
  object_template->Set(
      make_string(isolate, name),
      v8::FunctionTemplate::New(
          isolate,
          callback,
          v8::External::New(isolate, state)),
      static_cast<v8::PropertyAttribute>(
          v8::ReadOnly | v8::DontDelete | v8::DontEnum));
}

template <Variant::Type ExpectedType>
void install_packed_methods_for_type(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::ObjectTemplate> object_template) {
  set_method(
      state, isolate, object_template, "get", packed_get_callback<ExpectedType>);
  set_method(
      state, isolate, object_template, "set", packed_set_callback<ExpectedType>);
  set_method(
      state, isolate, object_template, "push", packed_push_callback<ExpectedType>);
  set_method(
      state, isolate, object_template, "clear", packed_clear_callback<ExpectedType>);
  if constexpr (PackedBulkTypedArrayTraits<ExpectedType>::kSupported) {
    set_method(
        state, isolate, object_template, "toTypedArray", packed_to_typed_array_callback<ExpectedType>);
    set_method(
        state, isolate, object_template, "toSharedTypedArray", packed_to_shared_typed_array_callback<ExpectedType>);
    set_method(
        state, isolate, object_template, "copyTo", packed_copy_to_callback<ExpectedType>);
    set_method(
        state, isolate, object_template, "copyFrom", packed_copy_from_callback<ExpectedType>);
  }
  object_template->SetNativeDataProperty(
      make_string(isolate, "length"),
      packed_length_callback<ExpectedType>,
      nullptr,
      v8::External::New(isolate, state),
      v8::ReadOnly);
}

#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
bool exception_has_code(
    v8::Isolate *isolate,
    v8::TryCatch &try_catch,
    const char *code) {
  if (!try_catch.HasCaught()) return false;
  const v8::String::Utf8Value text(isolate, try_catch.Exception());
  return *text != nullptr && std::string(*text).find(code) != std::string::npos;
}

bool call_method(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    const char *name,
    int argc,
    v8::Local<v8::Value> *argv,
    v8::Local<v8::Value> &out_value,
    const char *expected_error = nullptr) {
  v8::TryCatch try_catch(isolate);
  v8::Local<v8::Value> method;
  if (!object->Get(context, make_string(isolate, name)).ToLocal(&method) ||
      !method->IsFunction()) {
    return false;
  }
  const bool called = method.As<v8::Function>()->Call(
      context,
      object,
      argc,
      argv).ToLocal(&out_value);
  if (expected_error == nullptr) return called && !try_catch.HasCaught();
  return !called && exception_has_code(isolate, try_catch, expected_error);
}

bool read_length(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object,
    int64_t expected) {
  v8::Local<v8::Value> length;
  return object->Get(
             context,
             make_string(isolate, "length")).ToLocal(&length) &&
      length->IsNumber() &&
      int64_t(length.As<v8::Number>()->Value()) == expected;
}

bool dispose_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object) {
  v8::Local<v8::Value> ignored;
  return call_method(
      isolate,
      context,
      object,
      "dispose",
      0,
      nullptr,
      ignored);
}

bool no_reserved_records(const Dictionary &snapshot) {
  return int64_t(snapshot.get("activeRecordCount", -1)) == 0 &&
      int64_t(snapshot.get("pendingGcReleaseCount", -1)) == 0 &&
      int64_t(snapshot.get("awaitingGcReleaseCount", -1)) == 0 &&
      int64_t(snapshot.get("reservedRecordCount", -1)) == 0;
}

int64_t fixture_arena_count(
    const Dictionary &snapshot,
    const char *key) {
  return int64_t(snapshot.get(key, -1));
}

bool make_fixture_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    v8::Local<v8::Value> &out_value) {
  return godot_variant_to_v8_value(
      isolate,
      context,
      registry,
      value).ToLocal(&out_value);
}

bool fixture_number_matches(
    v8::Local<v8::Value> value,
    double expected,
    double relative_tolerance,
    double absolute_tolerance);

bool fixture_value_matches(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> value,
    const Variant &expected) {
  if (expected.get_type() == Variant::FLOAT) {
    return fixture_number_matches(
        value, double(expected), 0.0, 0.0);
  }
  if (expected.get_type() == Variant::VECTOR2) {
    Vector2 actual;
    const Vector2 wanted = expected;
    return decode_v8_typed_vector2(isolate, context, value, actual) &&
        actual.x == wanted.x && actual.y == wanted.y;
  }
  if (expected.get_type() == Variant::VECTOR3) {
    Vector3 actual;
    const Vector3 wanted = expected;
    return decode_v8_typed_vector3(isolate, context, value, actual) &&
        actual.x == wanted.x && actual.y == wanted.y &&
        actual.z == wanted.z;
  }
  if (expected.get_type() == Variant::VECTOR4) {
    Vector4 actual;
    const Vector4 wanted = expected;
    return decode_v8_typed_vector4(isolate, context, value, actual) &&
        actual.x == wanted.x && actual.y == wanted.y &&
        actual.z == wanted.z && actual.w == wanted.w;
  }
  if (expected.get_type() == Variant::COLOR) {
    Color actual;
    const Color wanted = expected;
    return decode_v8_typed_color(isolate, context, value, actual) &&
        actual.r == wanted.r && actual.g == wanted.g &&
        actual.b == wanted.b && actual.a == wanted.a;
  }
  if (expected.get_type() == Variant::INT && value->IsBigInt()) {
    bool lossless = false;
    const int64_t actual = value.As<v8::BigInt>()->Int64Value(&lossless);
    return lossless && actual == int64_t(expected);
  }
  Variant actual;
  return v8_value_to_godot_variant(
             isolate,
             context,
             registry,
             value,
             actual) &&
      actual == expected;
}

bool dispose_object(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Object> object);

bool run_string_encoding_round_trip_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &out_ascii,
    bool &out_chinese,
    bool &out_non_bmp,
    bool &out_empty,
    bool &out_long) {
  out_ascii = false;
  out_chinese = false;
  out_non_bmp = false;
  out_empty = false;
  out_long = false;

  String long_value;
  for (int index = 0; index < 128; index += 1) {
    long_value += String(U"ab\u4E2D\U0001F680");
  }
  const std::array<String, 5> expected = {
      String(U"ascii-latin1"),
      String(U"\u4E2D\u6587\u5B57\u7B26\u4E32"),
      String(U"emoji-\U0001F680-\U0001F3C0"),
      String(),
      long_value,
  };
  Array source;
  for (const String &item : expected) source.push_back(item);

  v8::HandleScope scope(isolate);
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state, isolate, context, registry, source).ToLocal(&wrapper)) {
    return false;
  }

  std::array<bool, 5> matched = {false, false, false, false, false};
  for (size_t index = 0; index < expected.size(); index += 1) {
    v8::Local<v8::Value> output;
    v8::Local<v8::Value> arguments[] = {
        v8::Int32::New(isolate, static_cast<int32_t>(index))};
    matched[index] = call_method(
        isolate, context, wrapper, "get", 1, arguments, output) &&
        fixture_value_matches(
            isolate, context, registry, output, expected[index]);
  }
  out_ascii = matched[0];
  out_chinese = matched[1];
  out_non_bmp = matched[2];
  out_empty = matched[3];
  out_long = matched[4];
  return out_ascii && out_chinese && out_non_bmp && out_empty && out_long &&
      dispose_object(isolate, context, wrapper);
}

bool fixture_number_matches(
    v8::Local<v8::Value> value,
    double expected,
    double relative_tolerance,
    double absolute_tolerance) {
  if (!value->IsNumber()) return false;
  const double actual = value.As<v8::Number>()->Value();
  if (std::isnan(expected)) return std::isnan(actual);
  if (std::isinf(expected)) {
    return std::isinf(actual) && std::signbit(actual) == std::signbit(expected);
  }
  if (!std::isfinite(actual)) return false;
  const double tolerance = std::max(
      absolute_tolerance,
      std::abs(expected) * relative_tolerance);
  return std::abs(actual - expected) <= tolerance;
}

bool fixture_snapshot_has_length(
    v8::Local<v8::Value> value,
    size_t expected) {
  if (value->IsArray()) {
    return value.As<v8::Array>()->Length() == expected;
  }
  return value->IsTypedArray() &&
      value.As<v8::TypedArray>()->Length() == expected;
}

bool fixture_array_item(
    v8::Local<v8::Context> context,
    v8::Local<v8::Array> array,
    uint32_t index,
    v8::Local<v8::Value> &out_value) {
  return index < array->Length() &&
      array->Get(context, index).ToLocal(&out_value);
}

bool fixture_indexed_item(
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> collection,
    uint32_t index,
    v8::Local<v8::Value> &out_value) {
  if (collection->IsArray()) {
    return fixture_array_item(
        context, collection.As<v8::Array>(), index, out_value);
  }
  if (!collection->IsTypedArray() ||
      index >= collection.As<v8::TypedArray>()->Length()) {
    return false;
  }
  return collection.As<v8::Object>()->Get(
      context, index).ToLocal(&out_value);
}

bool fixture_snapshot_matches_values(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> snapshot,
    const std::vector<Variant> &expected) {
  if (!fixture_snapshot_has_length(snapshot, expected.size())) return false;
  for (size_t index = 0; index < expected.size(); index += 1) {
    v8::Local<v8::Value> item;
    if (!fixture_indexed_item(
            context, snapshot, uint32_t(index), item) ||
        !fixture_value_matches(
            isolate, context, registry, item, expected[index])) {
      return false;
    }
  }
  return true;
}

bool fixture_dictionary_pair_matches(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> pair_value,
    const Variant &expected_key,
    const Variant &expected_value) {
  if (!pair_value->IsArray()) return false;
  v8::Local<v8::Array> pair = pair_value.As<v8::Array>();
  v8::Local<v8::Value> key;
  v8::Local<v8::Value> value;
  return pair->Length() == 2 &&
      fixture_array_item(context, pair, 0, key) &&
      fixture_array_item(context, pair, 1, value) &&
      fixture_value_matches(
          isolate, context, registry, key, expected_key) &&
      fixture_value_matches(
          isolate, context, registry, value, expected_value);
}

bool fixture_iterator_next_pair_matches(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> iterator_value,
    const Variant &expected_key,
    const Variant &expected_value) {
  if (!iterator_value->IsObject()) return false;
  v8::Local<v8::Object> iterator = iterator_value.As<v8::Object>();
  v8::Local<v8::Value> next_value;
  if (!iterator->Get(
          context, make_string(isolate, "next")).ToLocal(&next_value) ||
      !next_value->IsFunction()) {
    return false;
  }
  v8::Local<v8::Value> result_value;
  if (!next_value.As<v8::Function>()->Call(
          context, iterator, 0, nullptr).ToLocal(&result_value) ||
      !result_value->IsObject()) {
    return false;
  }
  v8::Local<v8::Object> result = result_value.As<v8::Object>();
  v8::Local<v8::Value> done;
  v8::Local<v8::Value> pair;
  return result->Get(
             context, make_string(isolate, "done")).ToLocal(&done) &&
      done->IsFalse() &&
      result->Get(
          context, make_string(isolate, "value")).ToLocal(&pair) &&
      fixture_dictionary_pair_matches(
          isolate,
          context,
          registry,
          pair,
          expected_key,
          expected_value);
}

bool dispose_fixture_objects(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    std::vector<v8::Local<v8::Object>> &objects) {
  bool disposed = true;
  for (auto iterator = objects.rbegin(); iterator != objects.rend(); ++iterator) {
    disposed = dispose_object(isolate, context, *iterator) && disposed;
  }
  objects.clear();
  return disposed;
}

bool run_array_value_semantics_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &nested_snapshot_contents) {
  v8::HandleScope scope(isolate);
  nested_snapshot_contents = false;
  Array child;
  child.push_back(int64_t(40));
  Array source;
  source.push_back(int64_t(10));
  source.push_back(child);
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state, isolate, context, registry, source).ToLocal(&wrapper)) {
    return false;
  }

  v8::Local<v8::Value> output;
  v8::Local<v8::Value> first[] = {v8::Int32::New(isolate, 0)};
  v8::Local<v8::Value> third[] = {v8::Int32::New(isolate, 2)};
  v8::Local<v8::Value> set_args[] = {
    v8::Int32::New(isolate, 0), v8::Int32::New(isolate, 20)};
  v8::Local<v8::Value> push_args[] = {v8::Int32::New(isolate, 30)};
  bool values_ok = read_length(isolate, context, wrapper, 2) &&
      call_method(isolate, context, wrapper, "get", 1, first, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(10)) &&
      call_method(isolate, context, wrapper, "set", 2, set_args, output) &&
      read_length(isolate, context, wrapper, 2) &&
      call_method(isolate, context, wrapper, "get", 1, first, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(20)) &&
      call_method(isolate, context, wrapper, "push", 1, push_args, output) &&
      output->IsNumber() && output.As<v8::Number>()->Value() == 3.0 &&
      read_length(isolate, context, wrapper, 3) &&
      call_method(isolate, context, wrapper, "get", 1, third, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(30));

  v8::Local<v8::Value> snapshot;
  v8::Local<v8::Value> first_snapshot;
  v8::Local<v8::Value> nested_snapshot;
  v8::Local<v8::Value> nested_value;
  v8::Local<v8::Value> third_snapshot;
  nested_snapshot_contents = values_ok &&
      call_method(
          isolate, context, wrapper, "snapshot", 0, nullptr, snapshot) &&
      snapshot->IsArray() && snapshot.As<v8::Array>()->Length() == 3 &&
      fixture_array_item(
          context, snapshot.As<v8::Array>(), 0, first_snapshot) &&
      fixture_value_matches(
          isolate, context, registry, first_snapshot, int64_t(20)) &&
      fixture_array_item(
          context, snapshot.As<v8::Array>(), 1, nested_snapshot) &&
      nested_snapshot->IsArray() &&
      fixture_array_item(
          context, nested_snapshot.As<v8::Array>(), 0, nested_value) &&
      fixture_value_matches(
          isolate, context, registry, nested_value, int64_t(40)) &&
      fixture_array_item(
          context, snapshot.As<v8::Array>(), 2, third_snapshot) &&
      fixture_value_matches(
          isolate, context, registry, third_snapshot, int64_t(30));

  const bool cleared = call_method(
      isolate, context, wrapper, "clear", 0, nullptr, output) &&
      read_length(isolate, context, wrapper, 0);
  return values_ok && nested_snapshot_contents && cleared &&
      dispose_object(isolate, context, wrapper);
}

bool run_array_duplicate_semantics_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry) {
  v8::HandleScope scope(isolate);
  Array child;
  child.push_back(int64_t(1));
  Array source;
  source.push_back(child);
  std::vector<v8::Local<v8::Object>> objects;
  v8::Local<v8::Object> original;
  if (!make_v8_native_variant_wrapper(
          state, isolate, context, registry, source).ToLocal(&original)) {
    return false;
  }
  objects.push_back(original);

  v8::Local<v8::Value> shallow_value;
  v8::Local<v8::Value> deep_value;
  v8::Local<v8::Value> shallow_arg[] = {v8::False(isolate)};
  v8::Local<v8::Value> deep_arg[] = {v8::True(isolate)};
  bool ok = call_method(
      isolate, context, original, "duplicate", 1, shallow_arg, shallow_value) &&
      shallow_value->IsObject() && call_method(
      isolate, context, original, "duplicate", 1, deep_arg, deep_value) &&
      deep_value->IsObject();
  if (!ok) return dispose_fixture_objects(isolate, context, objects) && false;
  v8::Local<v8::Object> shallow = shallow_value.As<v8::Object>();
  v8::Local<v8::Object> deep = deep_value.As<v8::Object>();
  objects.push_back(shallow);
  objects.push_back(deep);

  v8::Local<v8::Value> zero[] = {v8::Int32::New(isolate, 0)};
  v8::Local<v8::Value> shallow_child_value;
  v8::Local<v8::Value> deep_child_value;
  ok = call_method(
      isolate, context, shallow, "get", 1, zero, shallow_child_value) &&
      shallow_child_value->IsObject() && call_method(
      isolate, context, deep, "get", 1, zero, deep_child_value) &&
      deep_child_value->IsObject();
  if (!ok) return dispose_fixture_objects(isolate, context, objects) && false;
  v8::Local<v8::Object> shallow_child = shallow_child_value.As<v8::Object>();
  v8::Local<v8::Object> deep_child = deep_child_value.As<v8::Object>();
  objects.push_back(shallow_child);
  objects.push_back(deep_child);

  v8::Local<v8::Value> output;
  v8::Local<v8::Value> shallow_set[] = {
    v8::Int32::New(isolate, 0), v8::Int32::New(isolate, 5)};
  v8::Local<v8::Value> deep_set[] = {
    v8::Int32::New(isolate, 0), v8::Int32::New(isolate, 7)};
  ok = call_method(
      isolate, context, shallow_child, "set", 2, shallow_set, output) &&
      call_method(
          isolate, context, shallow_child, "get", 1, zero, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(5));

  v8::Local<v8::Value> original_child_value;
  if (ok) {
    ok = call_method(
        isolate, context, original, "get", 1, zero, original_child_value) &&
        original_child_value->IsObject();
  }
  if (ok) {
    v8::Local<v8::Object> original_child = original_child_value.As<v8::Object>();
    objects.push_back(original_child);
    ok = call_method(
        isolate, context, original_child, "get", 1, zero, output) &&
        fixture_value_matches(
            isolate, context, registry, output, int64_t(5));
  }
  ok = ok && call_method(
      isolate, context, deep_child, "set", 2, deep_set, output) &&
      call_method(isolate, context, deep_child, "get", 1, zero, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(7));

  v8::Local<v8::Value> original_snapshot;
  v8::Local<v8::Value> deep_snapshot;
  v8::Local<v8::Value> original_nested;
  v8::Local<v8::Value> deep_nested;
  v8::Local<v8::Value> original_item;
  v8::Local<v8::Value> deep_item;
  ok = ok && call_method(
      isolate, context, original, "snapshot", 0, nullptr, original_snapshot) &&
      original_snapshot->IsArray() && fixture_array_item(
      context, original_snapshot.As<v8::Array>(), 0, original_nested) &&
      original_nested->IsArray() && fixture_array_item(
      context, original_nested.As<v8::Array>(), 0, original_item) &&
      fixture_value_matches(
          isolate, context, registry, original_item, int64_t(5)) &&
      call_method(isolate, context, deep, "snapshot", 0, nullptr, deep_snapshot) &&
      deep_snapshot->IsArray() && fixture_array_item(
      context, deep_snapshot.As<v8::Array>(), 0, deep_nested) &&
      deep_nested->IsArray() && fixture_array_item(
      context, deep_nested.As<v8::Array>(), 0, deep_item) &&
      fixture_value_matches(
          isolate, context, registry, deep_item, int64_t(7));
  return dispose_fixture_objects(isolate, context, objects) && ok;
}

bool fixture_nested_dictionary_snapshot_matches(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Value> snapshot,
    int64_t expected) {
  if (!snapshot->IsArray() || snapshot.As<v8::Array>()->Length() != 1) {
    return false;
  }
  v8::Local<v8::Value> outer_pair;
  v8::Local<v8::Value> outer_key;
  v8::Local<v8::Value> nested_snapshot;
  v8::Local<v8::Value> inner_pair;
  return fixture_array_item(
      context, snapshot.As<v8::Array>(), 0, outer_pair) &&
      outer_pair->IsArray() && fixture_array_item(
      context, outer_pair.As<v8::Array>(), 0, outer_key) &&
      fixture_value_matches(
          isolate, context, registry, outer_key, String("child")) &&
      fixture_array_item(
          context, outer_pair.As<v8::Array>(), 1, nested_snapshot) &&
      nested_snapshot->IsArray() && fixture_array_item(
      context, nested_snapshot.As<v8::Array>(), 0, inner_pair) &&
      fixture_dictionary_pair_matches(
          isolate,
          context,
          registry,
          inner_pair,
          String("value"),
          expected);
}

bool run_dictionary_value_semantics_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &entries_snapshot_contents) {
  v8::HandleScope scope(isolate);
  entries_snapshot_contents = false;
  Dictionary source;
  source["a"] = int64_t(1);
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state, isolate, context, registry, source).ToLocal(&wrapper)) {
    return false;
  }

  v8::Local<v8::Value> output;
  v8::Local<v8::Value> key_a[] = {make_string(isolate, "a")};
  v8::Local<v8::Value> key_b[] = {make_string(isolate, "b")};
  v8::Local<v8::Value> set_b[] = {
    make_string(isolate, "b"), v8::Int32::New(isolate, 2)};
  bool values_ok = call_method(
      isolate, context, wrapper, "get", 1, key_a, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(1)) &&
      call_method(isolate, context, wrapper, "has", 1, key_a, output) &&
      output->IsTrue() &&
      call_method(isolate, context, wrapper, "set", 2, set_b, output) &&
      call_method(isolate, context, wrapper, "get", 1, key_b, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(2)) &&
      call_method(isolate, context, wrapper, "has", 1, key_b, output) &&
      output->IsTrue() &&
      call_method(isolate, context, wrapper, "erase", 1, key_a, output) &&
      output->IsTrue() &&
      call_method(isolate, context, wrapper, "has", 1, key_a, output) &&
      output->IsFalse() &&
      call_method(isolate, context, wrapper, "get", 1, key_a, output) &&
      output->IsUndefined();

  v8::Local<v8::Value> entries;
  v8::Local<v8::Value> snapshot;
  entries_snapshot_contents = values_ok && call_method(
      isolate, context, wrapper, "entries", 0, nullptr, entries) &&
      fixture_iterator_next_pair_matches(
          isolate,
          context,
          registry,
          entries,
          String("b"),
          int64_t(2)) &&
      call_method(
          isolate, context, wrapper, "snapshot", 0, nullptr, snapshot) &&
      snapshot->IsArray() && snapshot.As<v8::Array>()->Length() == 1;
  v8::Local<v8::Value> pair;
  entries_snapshot_contents = entries_snapshot_contents &&
      fixture_array_item(context, snapshot.As<v8::Array>(), 0, pair) &&
      fixture_dictionary_pair_matches(
          isolate,
          context,
          registry,
          pair,
          String("b"),
          int64_t(2));

  const bool cleared = call_method(
      isolate, context, wrapper, "clear", 0, nullptr, output) &&
      call_method(isolate, context, wrapper, "has", 1, key_b, output) &&
      output->IsFalse() &&
      call_method(isolate, context, wrapper, "get", 1, key_b, output) &&
      output->IsUndefined() &&
      call_method(
          isolate, context, wrapper, "snapshot", 0, nullptr, output) &&
      output->IsArray() && output.As<v8::Array>()->Length() == 0;
  return values_ok && entries_snapshot_contents && cleared &&
      dispose_object(isolate, context, wrapper);
}

bool run_dictionary_duplicate_semantics_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry) {
  v8::HandleScope scope(isolate);
  Dictionary child;
  child["value"] = int64_t(1);
  Dictionary source;
  source["child"] = child;
  std::vector<v8::Local<v8::Object>> objects;
  v8::Local<v8::Object> original;
  if (!make_v8_native_variant_wrapper(
          state, isolate, context, registry, source).ToLocal(&original)) {
    return false;
  }
  objects.push_back(original);

  v8::Local<v8::Value> shallow_value;
  v8::Local<v8::Value> deep_value;
  v8::Local<v8::Value> shallow_arg[] = {v8::False(isolate)};
  v8::Local<v8::Value> deep_arg[] = {v8::True(isolate)};
  bool ok = call_method(
      isolate, context, original, "duplicate", 1, shallow_arg, shallow_value) &&
      shallow_value->IsObject() && call_method(
      isolate, context, original, "duplicate", 1, deep_arg, deep_value) &&
      deep_value->IsObject();
  if (!ok) return dispose_fixture_objects(isolate, context, objects) && false;
  v8::Local<v8::Object> shallow = shallow_value.As<v8::Object>();
  v8::Local<v8::Object> deep = deep_value.As<v8::Object>();
  objects.push_back(shallow);
  objects.push_back(deep);

  v8::Local<v8::Value> child_key[] = {make_string(isolate, "child")};
  v8::Local<v8::Value> value_key[] = {make_string(isolate, "value")};
  v8::Local<v8::Value> shallow_child_value;
  v8::Local<v8::Value> deep_child_value;
  ok = call_method(
      isolate, context, shallow, "get", 1, child_key, shallow_child_value) &&
      shallow_child_value->IsObject() && call_method(
      isolate, context, deep, "get", 1, child_key, deep_child_value) &&
      deep_child_value->IsObject();
  if (!ok) return dispose_fixture_objects(isolate, context, objects) && false;
  v8::Local<v8::Object> shallow_child = shallow_child_value.As<v8::Object>();
  v8::Local<v8::Object> deep_child = deep_child_value.As<v8::Object>();
  objects.push_back(shallow_child);
  objects.push_back(deep_child);

  v8::Local<v8::Value> output;
  v8::Local<v8::Value> shallow_set[] = {
    make_string(isolate, "value"), v8::Int32::New(isolate, 5)};
  v8::Local<v8::Value> deep_set[] = {
    make_string(isolate, "value"), v8::Int32::New(isolate, 7)};
  ok = call_method(
      isolate, context, shallow_child, "set", 2, shallow_set, output) &&
      call_method(
          isolate, context, shallow_child, "get", 1, value_key, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(5));

  v8::Local<v8::Value> original_child_value;
  if (ok) {
    ok = call_method(
        isolate, context, original, "get", 1, child_key, original_child_value) &&
        original_child_value->IsObject();
  }
  if (ok) {
    v8::Local<v8::Object> original_child = original_child_value.As<v8::Object>();
    objects.push_back(original_child);
    ok = call_method(
        isolate, context, original_child, "get", 1, value_key, output) &&
        fixture_value_matches(
            isolate, context, registry, output, int64_t(5));
  }
  ok = ok && call_method(
      isolate, context, deep_child, "set", 2, deep_set, output) &&
      call_method(isolate, context, deep_child, "get", 1, value_key, output) &&
      fixture_value_matches(
          isolate, context, registry, output, int64_t(7));

  v8::Local<v8::Value> original_snapshot;
  v8::Local<v8::Value> deep_snapshot;
  ok = ok && call_method(
      isolate, context, original, "snapshot", 0, nullptr, original_snapshot) &&
      fixture_nested_dictionary_snapshot_matches(
          isolate, context, registry, original_snapshot, 5) &&
      call_method(isolate, context, deep, "snapshot", 0, nullptr, deep_snapshot) &&
      fixture_nested_dictionary_snapshot_matches(
          isolate, context, registry, deep_snapshot, 7);
  return dispose_fixture_objects(isolate, context, objects) && ok;
}

struct PackedFixtureCase {
  Variant source;
  Variant initial_value;
  Variant set_value;
  Variant push_value;
  Variant duplicate_value;
};

bool run_packed_value_semantics_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const std::vector<PackedFixtureCase> &fixtures,
    bool &duplicate_isolated,
    bool &snapshot_contents,
    bool &vector_components,
    Dictionary &case_results) {
  duplicate_isolated = true;
  snapshot_contents = true;
  vector_components = true;
  bool all_values = fixtures.size() == 10;
  for (const PackedFixtureCase &fixture : fixtures) {
    v8::HandleScope scope(isolate);
    const Variant::Type type = fixture.source.get_type();
    const char *type_name = godot_type_name(type);
    Dictionary case_result;
    std::vector<v8::Local<v8::Object>> objects;
    v8::Local<v8::Object> original;
    if (!make_v8_native_variant_wrapper(
            state,
            isolate,
            context,
            registry,
            fixture.source).ToLocal(&original)) {
      all_values = false;
      duplicate_isolated = false;
      snapshot_contents = false;
      case_result["ok"] = false;
      case_result["wrapperCreated"] = false;
      if (type_name != nullptr) case_results[type_name] = case_result;
      continue;
    }
    objects.push_back(original);

    v8::Local<v8::Value> output;
    v8::Local<v8::Value> set_value;
    v8::Local<v8::Value> push_value;
    v8::Local<v8::Value> duplicate_value;
    v8::Local<v8::Value> first[] = {v8::Int32::New(isolate, 0)};
    v8::Local<v8::Value> second[] = {v8::Int32::New(isolate, 1)};
    bool values_ok = read_length(isolate, context, original, 1) &&
        call_method(isolate, context, original, "get", 1, first, output) &&
        fixture_value_matches(
            isolate, context, registry, output, fixture.initial_value) &&
        make_fixture_value(
            isolate, context, registry, fixture.set_value, set_value) &&
        make_fixture_value(
            isolate, context, registry, fixture.push_value, push_value) &&
        make_fixture_value(
            isolate,
            context,
            registry,
            fixture.duplicate_value,
            duplicate_value);
    v8::Local<v8::Value> set_args[] = {
      v8::Int32::New(isolate, 0), set_value};
    v8::Local<v8::Value> push_args[] = {push_value};
    values_ok = values_ok && call_method(
        isolate, context, original, "set", 2, set_args, output) &&
        call_method(isolate, context, original, "get", 1, first, output) &&
        fixture_value_matches(
            isolate, context, registry, output, fixture.set_value) &&
        call_method(isolate, context, original, "push", 1, push_args, output) &&
        output->IsNumber() && output.As<v8::Number>()->Value() == 2.0 &&
        read_length(isolate, context, original, 2) &&
        call_method(isolate, context, original, "get", 1, second, output) &&
        fixture_value_matches(
            isolate, context, registry, output, fixture.push_value);

    const std::vector<Variant> expected = {
      fixture.set_value,
      fixture.push_value,
    };
    v8::Local<v8::Value> snapshot;
    const bool snapshot_ok = values_ok && call_method(
        isolate, context, original, "snapshot", 0, nullptr, snapshot) &&
        fixture_snapshot_matches_values(
            isolate, context, registry, snapshot, expected);
    snapshot_contents = snapshot_contents && snapshot_ok;

    v8::Local<v8::Value> duplicate_result;
    const bool duplicate_created = snapshot_ok && call_method(
        isolate,
        context,
        original,
        "duplicate",
        0,
        nullptr,
        duplicate_result) && duplicate_result->IsObject();
    bool duplicate_snapshot = false;
    bool duplicate_set = false;
    bool duplicate_read = false;
    bool duplicate_value_matches = false;
    bool duplicate_mutation = false;
    bool original_isolated = false;
    v8::Local<v8::Object> duplicate;
    if (duplicate_created) {
      duplicate = duplicate_result.As<v8::Object>();
      objects.push_back(duplicate);
      duplicate_snapshot = read_length(isolate, context, duplicate, 2) &&
          call_method(
              isolate,
              context,
              duplicate,
              "snapshot",
              0,
              nullptr,
              output) && fixture_snapshot_matches_values(
              isolate, context, registry, output, expected);
    }
    v8::Local<v8::Value> duplicate_set_args[] = {
      v8::Int32::New(isolate, 0), duplicate_value};
    duplicate_set = duplicate_snapshot && call_method(
        isolate,
        context,
        duplicate,
        "set",
        2,
        duplicate_set_args,
        output);
    duplicate_read = duplicate_set && call_method(
        isolate, context, duplicate, "get", 1, first, output);
    duplicate_value_matches = duplicate_read && fixture_value_matches(
        isolate, context, registry, output, fixture.duplicate_value);
    duplicate_mutation = duplicate_set && duplicate_read &&
        duplicate_value_matches;
    original_isolated = duplicate_mutation && call_method(
        isolate, context, original, "get", 1, first, output) &&
        fixture_value_matches(
            isolate, context, registry, output, fixture.set_value);
    const bool duplicate_ok = duplicate_created && duplicate_snapshot &&
        duplicate_mutation && original_isolated;
    duplicate_isolated = duplicate_isolated && duplicate_ok;

    if (type == Variant::PACKED_VECTOR2_ARRAY ||
        type == Variant::PACKED_VECTOR3_ARRAY ||
        type == Variant::PACKED_VECTOR4_ARRAY ||
        type == Variant::PACKED_COLOR_ARRAY) {
      vector_components = vector_components && values_ok &&
          snapshot_ok && duplicate_ok;
    }
    const bool cleared = call_method(
        isolate, context, original, "clear", 0, nullptr, output) &&
        read_length(isolate, context, original, 0);
    const bool disposed = dispose_fixture_objects(
        isolate, context, objects);
    case_result["wrapperCreated"] = true;
    case_result["values"] = values_ok;
    case_result["snapshot"] = snapshot_ok;
    case_result["duplicateCreated"] = duplicate_created;
    case_result["duplicateSnapshot"] = duplicate_snapshot;
    case_result["duplicateSet"] = duplicate_set;
    case_result["duplicateRead"] = duplicate_read;
    case_result["duplicateValueMatches"] = duplicate_value_matches;
    case_result["duplicateMutation"] = duplicate_mutation;
    case_result["originalIsolated"] = original_isolated;
    case_result["cleared"] = cleared;
    case_result["disposed"] = disposed;
    case_result["ok"] = values_ok && snapshot_ok &&
        duplicate_ok && cleared && disposed;
    if (type_name != nullptr) case_results[type_name] = case_result;
    all_values = all_values && values_ok && snapshot_ok &&
        duplicate_ok && cleared && disposed;
  }
  return all_values && duplicate_isolated &&
      snapshot_contents && vector_components;
}

bool run_float_boundary_case(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &source,
    const std::vector<double> &expected,
    double relative_tolerance,
    double absolute_tolerance) {
  v8::HandleScope scope(isolate);
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state, isolate, context, registry, source).ToLocal(&wrapper)) {
    return false;
  }
  std::vector<v8::Local<v8::Value>> push_values;
  push_values.reserve(expected.size());
  for (double value : expected) {
    push_values.push_back(v8::Number::New(isolate, value));
  }
  v8::Local<v8::Value> output;
  bool ok = call_method(
      isolate,
      context,
      wrapper,
      "push",
      int(push_values.size()),
      push_values.data(),
      output) && output->IsNumber() &&
      size_t(output.As<v8::Number>()->Value()) == expected.size() &&
      read_length(isolate, context, wrapper, int64_t(expected.size()));
  for (size_t index = 0; ok && index < expected.size(); index += 1) {
    v8::Local<v8::Value> at[] = {v8::Int32::New(isolate, int32_t(index))};
    ok = call_method(
        isolate, context, wrapper, "get", 1, at, output) &&
        fixture_number_matches(
            output,
            expected[index],
            relative_tolerance,
            absolute_tolerance);
  }
  v8::Local<v8::Value> snapshot;
  ok = ok && call_method(
      isolate, context, wrapper, "snapshot", 0, nullptr, snapshot) &&
      fixture_snapshot_has_length(snapshot, expected.size());
  for (size_t index = 0; ok && index < expected.size(); index += 1) {
    v8::Local<v8::Value> item;
    ok = fixture_indexed_item(
        context, snapshot, uint32_t(index), item) &&
        fixture_number_matches(
            item,
            expected[index],
            relative_tolerance,
            absolute_tolerance);
  }
  return dispose_object(isolate, context, wrapper) && ok;
}

bool run_float32_boundary_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry) {
  const std::vector<double> expected = {
    double(float(0.0)),
    double(float(-1.25)),
    double(std::numeric_limits<float>::min()),
    double(std::numeric_limits<float>::denorm_min()),
    double(std::numeric_limits<float>::max()),
  };
  return run_float_boundary_case(
      state,
      isolate,
      context,
      registry,
      PackedFloat32Array(),
      expected,
      double(std::numeric_limits<float>::epsilon()) * 4.0,
      double(std::numeric_limits<float>::denorm_min()) * 0.5);
}

bool run_float64_boundary_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry) {
  const std::vector<double> expected = {
    0.0,
    -1.25,
    std::numeric_limits<double>::min(),
    std::numeric_limits<double>::denorm_min(),
    std::numeric_limits<double>::max(),
  };
  return run_float_boundary_case(
      state,
      isolate,
      context,
      registry,
      PackedFloat64Array(),
      expected,
      std::numeric_limits<double>::epsilon() * 4.0,
      0.0);
}

bool run_float_special_value_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry) {
  const std::vector<double> expected = {
    std::numeric_limits<double>::quiet_NaN(),
    std::numeric_limits<double>::infinity(),
    -std::numeric_limits<double>::infinity(),
  };
  return run_float_boundary_case(
      state,
      isolate,
      context,
      registry,
      PackedFloat32Array(),
      expected,
      0.0,
      0.0) && run_float_boundary_case(
      state,
      isolate,
      context,
      registry,
      PackedFloat64Array(),
      expected,
      0.0,
      0.0);
}

enum class InvalidTypedInputKind {
  WRONG_TAG,
  MISSING_FIELD,
  POSITIVE_INFINITY,
  NAN_VALUE,
};

bool fixture_rejects_invalid_typed_input(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> wrapper,
    const Variant &valid_value,
    const char *component,
    InvalidTypedInputKind kind) {
  v8::Local<v8::Value> candidate;
  if (!make_fixture_value(
          isolate, context, registry, valid_value, candidate) ||
      !candidate->IsObject()) {
    return false;
  }
  v8::Local<v8::Object> object = candidate.As<v8::Object>();
  bool mutated = false;
  switch (kind) {
    case InvalidTypedInputKind::WRONG_TAG:
      mutated = object->Set(
          context,
          make_string(isolate, "__godotType"),
          make_string(isolate, "WrongTypedValue")).FromMaybe(false);
      break;
    case InvalidTypedInputKind::MISSING_FIELD:
      mutated = object->Delete(
          context, make_string(isolate, component)).FromMaybe(false);
      break;
    case InvalidTypedInputKind::POSITIVE_INFINITY:
      mutated = object->Set(
          context,
          make_string(isolate, component),
          v8::Number::New(
              isolate, std::numeric_limits<double>::infinity())).FromMaybe(false);
      break;
    case InvalidTypedInputKind::NAN_VALUE:
      mutated = object->Set(
          context,
          make_string(isolate, component),
          v8::Number::New(
              isolate,
              std::numeric_limits<double>::quiet_NaN())).FromMaybe(false);
      break;
  }
  if (!mutated) return false;
  v8::Local<v8::Value> output;
  v8::Local<v8::Value> push_args[] = {object};
  return call_method(
      isolate,
      context,
      wrapper,
      "push",
      1,
      push_args,
      output,
      "JSB_TYPE_MISMATCH");
}

bool run_typed_vector_color_validation_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry) {
  struct ValidationCase {
    Variant source;
    Variant valid_value;
    const char *component = nullptr;
  };
  const std::vector<ValidationCase> fixtures = {
    {PackedVector2Array(), Vector2(1, 2), "y"},
    {PackedVector3Array(), Vector3(1, 2, 3), "z"},
    {PackedVector4Array(), Vector4(1, 2, 3, 4), "w"},
    {PackedColorArray(), Color(0.1, 0.2, 0.3, 0.4), "a"},
  };
  bool all_rejected = true;
  for (const ValidationCase &fixture : fixtures) {
    v8::HandleScope scope(isolate);
    v8::Local<v8::Object> wrapper;
    if (!make_v8_native_variant_wrapper(
            state,
            isolate,
            context,
            registry,
            fixture.source).ToLocal(&wrapper)) {
      all_rejected = false;
      continue;
    }
    const bool rejected = fixture_rejects_invalid_typed_input(
        isolate,
        context,
        registry,
        wrapper,
        fixture.valid_value,
        fixture.component,
        InvalidTypedInputKind::WRONG_TAG) &&
        fixture_rejects_invalid_typed_input(
            isolate,
            context,
            registry,
            wrapper,
            fixture.valid_value,
            fixture.component,
            InvalidTypedInputKind::MISSING_FIELD) &&
        fixture_rejects_invalid_typed_input(
            isolate,
            context,
            registry,
            wrapper,
            fixture.valid_value,
            fixture.component,
            InvalidTypedInputKind::POSITIVE_INFINITY) &&
        fixture_rejects_invalid_typed_input(
            isolate,
            context,
            registry,
            wrapper,
            fixture.valid_value,
            fixture.component,
            InvalidTypedInputKind::NAN_VALUE) &&
        read_length(isolate, context, wrapper, 0);
    all_rejected = dispose_object(isolate, context, wrapper) &&
        rejected && all_rejected;
  }
  return all_rejected;
}

Variant make_nested_godot_array(size_t depth) {
  Variant nested = int64_t(7);
  for (size_t index = 0; index < depth; index += 1) {
    Array parent;
    parent.push_back(nested);
    nested = parent;
  }
  return nested;
}

bool snapshot_fixture_value(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    const Variant &value,
    const char *expected_error = nullptr) {
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state, isolate, context, registry, value).ToLocal(&wrapper)) {
    return false;
  }
  v8::Local<v8::Value> output;
  const bool called = call_method(
      isolate,
      context,
      wrapper,
      "snapshot",
      0,
      nullptr,
      output,
      expected_error);
  return dispose_object(isolate, context, wrapper) && called;
}

bool run_snapshot_budget_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &depth_limit_rejected,
    bool &node_limit_rejected,
    bool &shared_dag_allowed) {
  v8::HandleScope scope(isolate);
  const bool depth_below_limit = snapshot_fixture_value(
      state,
      isolate,
      context,
      registry,
      make_nested_godot_array(GODOTTSX_VARIANT_SNAPSHOT_MAX_DEPTH));
  depth_limit_rejected = snapshot_fixture_value(
      state,
      isolate,
      context,
      registry,
      make_nested_godot_array(GODOTTSX_VARIANT_SNAPSHOT_MAX_DEPTH + 1),
      "JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED");

  Array wide;
  for (size_t index = 0;
       index < GODOTTSX_VARIANT_SNAPSHOT_MAX_NODES;
       index += 1) {
    wide.push_back(int64_t(index));
  }
  node_limit_rejected = snapshot_fixture_value(
      state,
      isolate,
      context,
      registry,
      wide,
      "JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED");

  Array shared;
  shared.push_back(int64_t(11));
  Array dag;
  dag.push_back(shared);
  dag.push_back(shared);
  v8::Local<v8::Object> wrapper;
  shared_dag_allowed = make_v8_native_variant_wrapper(
      state, isolate, context, registry, dag).ToLocal(&wrapper);
  if (shared_dag_allowed) {
    v8::Local<v8::Value> snapshot;
    v8::Local<v8::Value> left;
    v8::Local<v8::Value> right;
    v8::Local<v8::Value> left_item;
    v8::Local<v8::Value> right_item;
    shared_dag_allowed = call_method(
        isolate, context, wrapper, "snapshot", 0, nullptr, snapshot) &&
        snapshot->IsArray() &&
        fixture_array_item(context, snapshot.As<v8::Array>(), 0, left) &&
        fixture_array_item(context, snapshot.As<v8::Array>(), 1, right) &&
        left->IsArray() && right->IsArray() &&
        fixture_array_item(context, left.As<v8::Array>(), 0, left_item) &&
        fixture_array_item(context, right.As<v8::Array>(), 0, right_item) &&
        fixture_value_matches(
            isolate, context, registry, left_item, int64_t(11)) &&
        fixture_value_matches(
            isolate, context, registry, right_item, int64_t(11));
    shared_dag_allowed = dispose_object(isolate, context, wrapper) &&
        shared_dag_allowed;
  }
  return depth_below_limit;
}

v8::Local<v8::Value> make_nested_v8_array(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    size_t depth) {
  v8::Local<v8::Value> nested = v8::Int32::New(isolate, 7);
  for (size_t index = 0; index < depth; index += 1) {
    v8::Local<v8::Array> parent = v8::Array::New(isolate, 1);
    if (!parent->Set(context, 0, nested).FromMaybe(false)) {
      return v8::Undefined(isolate);
    }
    nested = parent;
  }
  return nested;
}

bool wrapper_array_first_matches(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::Object> wrapper,
    const Variant &expected) {
  v8::Local<v8::Value> output;
  v8::Local<v8::Value> index[] = {v8::Int32::New(isolate, 0)};
  return call_method(
      isolate, context, wrapper, "get", 1, index, output) &&
      fixture_value_matches(
          isolate, context, registry, output, expected);
}

bool run_input_cycle_atomicity_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &array_set_atomic,
    bool &dictionary_set_atomic,
    bool &mutual_input_rejected,
    bool &depth_below_limit,
    bool &depth_limit_rejected,
    bool &node_limit_rejected,
    bool &shared_dag_allowed) {
  v8::HandleScope scope(isolate);
  Array source;
  source.push_back(int64_t(10));
  v8::Local<v8::Object> array_wrapper;
  if (!make_v8_native_variant_wrapper(
          state,
          isolate,
          context,
          registry,
          source).ToLocal(&array_wrapper)) {
    return false;
  }

  v8::Local<v8::Array> self = v8::Array::New(isolate, 1);
  if (!self->Set(context, 0, self).FromMaybe(false)) return false;
  v8::Local<v8::Value> output;
  v8::Local<v8::Value> self_arg[] = {self};
  const bool array_push_atomic = call_method(
      isolate,
      context,
      array_wrapper,
      "push",
      1,
      self_arg,
      output,
      "JSB_CYCLIC_VARIANT_INPUT") &&
      read_length(isolate, context, array_wrapper, 1) &&
      wrapper_array_first_matches(
          isolate, context, registry, array_wrapper, int64_t(10));

  v8::Local<v8::Value> set_self_args[] = {
    v8::Int32::New(isolate, 0), self};
  array_set_atomic = call_method(
      isolate,
      context,
      array_wrapper,
      "set",
      2,
      set_self_args,
      output,
      "JSB_CYCLIC_VARIANT_INPUT") &&
      read_length(isolate, context, array_wrapper, 1) &&
      wrapper_array_first_matches(
          isolate, context, registry, array_wrapper, int64_t(10));

  v8::Local<v8::Array> left = v8::Array::New(isolate, 1);
  v8::Local<v8::Array> right = v8::Array::New(isolate, 1);
  if (!left->Set(context, 0, right).FromMaybe(false) ||
      !right->Set(context, 0, left).FromMaybe(false)) {
    return false;
  }
  v8::Local<v8::Value> mutual_arg[] = {left};
  mutual_input_rejected = call_method(
      isolate,
      context,
      array_wrapper,
      "push",
      1,
      mutual_arg,
      output,
      "JSB_CYCLIC_VARIANT_INPUT") &&
      read_length(isolate, context, array_wrapper, 1) &&
      wrapper_array_first_matches(
          isolate, context, registry, array_wrapper, int64_t(10));

  v8::Local<v8::Value> below = make_nested_v8_array(
      isolate, context, GODOTTSX_VARIANT_INPUT_MAX_DEPTH);
  v8::Local<v8::Value> below_arg[] = {below};
  depth_below_limit = call_method(
      isolate,
      context,
      array_wrapper,
      "push",
      1,
      below_arg,
      output) &&
      read_length(isolate, context, array_wrapper, 2);

  v8::Local<v8::Value> above = make_nested_v8_array(
      isolate, context, GODOTTSX_VARIANT_INPUT_MAX_DEPTH + 1);
  v8::Local<v8::Value> above_arg[] = {above};
  depth_limit_rejected = call_method(
      isolate,
      context,
      array_wrapper,
      "push",
      1,
      above_arg,
      output,
      "JSB_VARIANT_INPUT_LIMIT_EXCEEDED") &&
      read_length(isolate, context, array_wrapper, 2);

  v8::Local<v8::Array> wide = v8::Array::New(
      isolate, int(GODOTTSX_VARIANT_INPUT_MAX_NODES));
  bool wide_created = true;
  for (size_t index = 0;
       index < GODOTTSX_VARIANT_INPUT_MAX_NODES;
       index += 1) {
    wide_created = wide->Set(
        context,
        uint32_t(index),
        v8::Int32::New(isolate, int32_t(index))).FromMaybe(false) &&
        wide_created;
  }
  v8::Local<v8::Value> wide_arg[] = {wide};
  node_limit_rejected = wide_created && call_method(
      isolate,
      context,
      array_wrapper,
      "push",
      1,
      wide_arg,
      output,
      "JSB_VARIANT_INPUT_LIMIT_EXCEEDED") &&
      read_length(isolate, context, array_wrapper, 2);

  v8::Local<v8::Array> child = v8::Array::New(isolate, 1);
  v8::Local<v8::Array> dag = v8::Array::New(isolate, 2);
  shared_dag_allowed = child->Set(
      context, 0, v8::Int32::New(isolate, 23)).FromMaybe(false) &&
      dag->Set(context, 0, child).FromMaybe(false) &&
      dag->Set(context, 1, child).FromMaybe(false);
  v8::Local<v8::Value> dag_arg[] = {dag};
  shared_dag_allowed = shared_dag_allowed && call_method(
      isolate, context, array_wrapper, "push", 1, dag_arg, output) &&
      read_length(isolate, context, array_wrapper, 3);
  if (shared_dag_allowed) {
    v8::Local<v8::Value> third_arg[] = {v8::Int32::New(isolate, 2)};
    v8::Local<v8::Value> dag_wrapper_value;
    shared_dag_allowed = call_method(
        isolate,
        context,
        array_wrapper,
        "get",
        1,
        third_arg,
        dag_wrapper_value) &&
        dag_wrapper_value->IsObject();
    if (shared_dag_allowed) {
      v8::Local<v8::Object> dag_wrapper = dag_wrapper_value.As<v8::Object>();
      v8::Local<v8::Value> snapshot;
      shared_dag_allowed = call_method(
          isolate,
          context,
          dag_wrapper,
          "snapshot",
          0,
          nullptr,
          snapshot) &&
          snapshot->IsArray() &&
          snapshot.As<v8::Array>()->Length() == 2;
      shared_dag_allowed = dispose_object(
          isolate, context, dag_wrapper) && shared_dag_allowed;
    }
  }

  Dictionary dictionary_source;
  dictionary_source["stable"] = int64_t(5);
  v8::Local<v8::Object> dictionary_wrapper;
  dictionary_set_atomic = make_v8_native_variant_wrapper(
      state,
      isolate,
      context,
      registry,
      dictionary_source).ToLocal(&dictionary_wrapper);
  if (dictionary_set_atomic) {
    v8::Local<v8::Object> cyclic_object = v8::Object::New(isolate);
    dictionary_set_atomic = cyclic_object->Set(
        context,
        make_string(isolate, "self"),
        cyclic_object).FromMaybe(false);
    v8::Local<v8::Value> set_args[] = {
      make_string(isolate, "bad"), cyclic_object};
    v8::Local<v8::Value> bad_key[] = {make_string(isolate, "bad")};
    v8::Local<v8::Value> stable_key[] = {make_string(isolate, "stable")};
    dictionary_set_atomic = dictionary_set_atomic && call_method(
        isolate,
        context,
        dictionary_wrapper,
        "set",
        2,
        set_args,
        output,
        "JSB_CYCLIC_VARIANT_INPUT") &&
        call_method(
            isolate,
            context,
            dictionary_wrapper,
            "has",
            1,
            bad_key,
            output) && output->IsFalse() &&
        call_method(
            isolate,
            context,
            dictionary_wrapper,
            "get",
            1,
            stable_key,
            output) && fixture_value_matches(
            isolate, context, registry, output, int64_t(5));
    dictionary_set_atomic = dispose_object(
        isolate, context, dictionary_wrapper) && dictionary_set_atomic;
  }

  const bool disposed = dispose_object(
      isolate, context, array_wrapper);
  return disposed && array_push_atomic;
}

bool fixture_read_godot_type(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> value,
    String &out_type) {
  if (!value->IsObject()) return false;
  v8::Local<v8::Value> type_value;
  if (!value.As<v8::Object>()->Get(
          context,
          make_string(isolate, "__godotType")).ToLocal(&type_value) ||
      !type_value->IsString()) {
    return false;
  }
  const v8::String::Utf8Value text(isolate, type_value);
  if (*text == nullptr) return false;
  out_type = String::utf8(*text);
  return true;
}

bool run_dictionary_key_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &node_path_round_trip,
    bool &unsupported_key_rejected) {
  v8::HandleScope scope(isolate);
  Dictionary source;
  source[StringName("alpha")] = int64_t(101);
  source[NodePath("root/child")] = int64_t(202);
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state,
          isolate,
          context,
          registry,
          source).ToLocal(&wrapper)) {
    return false;
  }
  v8::Local<v8::Value> snapshot;
  bool string_name_round_trip = call_method(
      isolate, context, wrapper, "snapshot", 0, nullptr, snapshot) &&
      snapshot->IsArray() && snapshot.As<v8::Array>()->Length() == 2;
  node_path_round_trip = string_name_round_trip;
  bool saw_string_name = false;
  bool saw_node_path = false;
  for (uint32_t index = 0;
       string_name_round_trip && node_path_round_trip && index < 2;
       index += 1) {
    v8::Local<v8::Value> pair_value;
    v8::Local<v8::Value> key_value;
    v8::Local<v8::Value> expected_value;
    if (!fixture_array_item(
            context,
            snapshot.As<v8::Array>(),
            index,
            pair_value) ||
        !pair_value->IsArray() ||
        !fixture_array_item(
            context, pair_value.As<v8::Array>(), 0, key_value)) {
      string_name_round_trip = false;
      node_path_round_trip = false;
      break;
    }
    String godot_type;
    if (!fixture_read_godot_type(
            isolate, context, key_value, godot_type)) {
      string_name_round_trip = false;
      node_path_round_trip = false;
      break;
    }
    const int64_t expected = godot_type == "StringName" ? 101 : 202;
    if (godot_type != "StringName" && godot_type != "NodePath") {
      string_name_round_trip = false;
      node_path_round_trip = false;
      break;
    }
    v8::Local<v8::Value> key_arg[] = {key_value};
    bool round_trip = call_method(
        isolate,
        context,
        wrapper,
        "has",
        1,
        key_arg,
        expected_value) && expected_value->IsTrue() &&
        call_method(
            isolate,
            context,
            wrapper,
            "get",
            1,
            key_arg,
            expected_value) && fixture_value_matches(
            isolate,
            context,
            registry,
            expected_value,
            expected) &&
        call_method(
            isolate,
            context,
            wrapper,
            "erase",
            1,
            key_arg,
            expected_value) && expected_value->IsTrue();
    if (godot_type == "StringName") {
      saw_string_name = true;
      string_name_round_trip = string_name_round_trip && round_trip;
    } else {
      saw_node_path = true;
      node_path_round_trip = node_path_round_trip && round_trip;
    }
  }
  string_name_round_trip = string_name_round_trip && saw_string_name;
  node_path_round_trip = node_path_round_trip && saw_node_path;
  const bool supported_disposed = dispose_object(
      isolate, context, wrapper);

  Dictionary unsupported;
  unsupported[RID()] = int64_t(1);
  unsupported[Callable()] = int64_t(2);
  v8::Local<v8::Object> unsupported_wrapper;
  unsupported_key_rejected = unsupported.size() == 2 &&
      make_v8_native_variant_wrapper(
          state,
          isolate,
          context,
          registry,
          unsupported).ToLocal(&unsupported_wrapper);
  if (unsupported_key_rejected) {
    v8::Local<v8::Value> output;
    unsupported_key_rejected = call_method(
        isolate,
        context,
        unsupported_wrapper,
        "entries",
        0,
        nullptr,
        output,
        "JSB_UNSUPPORTED_VARIANT_KEY_TYPE") &&
        call_method(
            isolate,
            context,
            unsupported_wrapper,
            "snapshot",
            0,
            nullptr,
            output,
            "JSB_UNSUPPORTED_VARIANT_KEY_TYPE");
    unsupported_key_rejected = dispose_object(
        isolate, context, unsupported_wrapper) &&
        unsupported_key_rejected;
  }
  return supported_disposed && string_name_round_trip;
}

bool run_generic_int64_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &input_validation,
    bool &dictionary_key_round_trip) {
  v8::HandleScope scope(isolate);
  v8::Local<v8::Object> wrapper;
  if (!make_v8_native_variant_wrapper(
          state,
          isolate,
          context,
          registry,
          Array()).ToLocal(&wrapper)) {
    return false;
  }
  v8::Local<v8::Value> boundary_args[] = {
    v8::BigInt::New(isolate, std::numeric_limits<int64_t>::min()),
    v8::BigInt::New(isolate, std::numeric_limits<int64_t>::max()),
    v8::Number::New(isolate, double(-GODOTTSX_MAX_SAFE_INTEGER)),
    v8::Number::New(isolate, double(GODOTTSX_MAX_SAFE_INTEGER)),
  };
  v8::Local<v8::Value> output;
  bool boundaries = call_method(
      isolate,
      context,
      wrapper,
      "push",
      4,
      boundary_args,
      output) && read_length(isolate, context, wrapper, 4);
  const std::vector<int64_t> expected_boundaries = {
    std::numeric_limits<int64_t>::min(),
    std::numeric_limits<int64_t>::max(),
    -GODOTTSX_MAX_SAFE_INTEGER,
    GODOTTSX_MAX_SAFE_INTEGER,
  };
  for (size_t index = 0;
       boundaries && index < expected_boundaries.size();
       index += 1) {
    v8::Local<v8::Value> at[] = {
      v8::Int32::New(isolate, int32_t(index))};
    boundaries = call_method(
        isolate, context, wrapper, "get", 1, at, output) &&
        fixture_value_matches(
            isolate,
            context,
            registry,
            output,
            expected_boundaries[index]);
    if (index < 2) {
      boundaries = boundaries && output->IsBigInt();
    } else {
      boundaries = boundaries && output->IsNumber();
    }
  }

  v8::Local<v8::Value> unsafe_positive[] = {
    v8::Number::New(isolate, double(GODOTTSX_MAX_SAFE_INTEGER) + 1.0)};
  v8::Local<v8::Value> unsafe_negative[] = {
    v8::Number::New(isolate, -double(GODOTTSX_MAX_SAFE_INTEGER) - 1.0)};
  const uint64_t positive_two_to_63 = uint64_t(1) << 63;
  const uint64_t negative_below_int64 = positive_two_to_63 + 1;
  v8::Local<v8::BigInt> bigint_above;
  v8::Local<v8::BigInt> bigint_below;
  const bool made_out_of_range_bigints = v8::BigInt::NewFromWords(
      context, 0, 1, &positive_two_to_63).ToLocal(&bigint_above) &&
      v8::BigInt::NewFromWords(
          context, 1, 1, &negative_below_int64).ToLocal(&bigint_below);
  bool unsafe_rejected = call_method(
      isolate,
      context,
      wrapper,
      "push",
      1,
      unsafe_positive,
      output,
      "JSB_OUT_OF_RANGE") &&
      call_method(
          isolate,
          context,
          wrapper,
          "push",
          1,
          unsafe_negative,
          output,
          "JSB_OUT_OF_RANGE");
  if (made_out_of_range_bigints) {
    v8::Local<v8::Value> above_arg[] = {bigint_above};
    v8::Local<v8::Value> below_arg[] = {bigint_below};
    unsafe_rejected = unsafe_rejected && call_method(
        isolate,
        context,
        wrapper,
        "push",
        1,
        above_arg,
        output,
        "JSB_OUT_OF_RANGE") &&
        call_method(
            isolate,
            context,
            wrapper,
            "push",
            1,
            below_arg,
            output,
            "JSB_OUT_OF_RANGE");
  } else {
    unsafe_rejected = false;
  }

  const std::vector<double> non_integer_numbers = {
    std::numeric_limits<double>::quiet_NaN(),
    std::numeric_limits<double>::infinity(),
    -std::numeric_limits<double>::infinity(),
    1.5,
  };
  std::vector<v8::Local<v8::Value>> float_args;
  for (double number : non_integer_numbers) {
    float_args.push_back(v8::Number::New(isolate, number));
  }
  bool float_preserved = call_method(
      isolate,
      context,
      wrapper,
      "push",
      int(float_args.size()),
      float_args.data(),
      output) && read_length(isolate, context, wrapper, 8);
  for (size_t index = 0;
       float_preserved && index < non_integer_numbers.size();
       index += 1) {
    v8::Local<v8::Value> at[] = {
      v8::Int32::New(isolate, int32_t(index + 4))};
    float_preserved = call_method(
        isolate, context, wrapper, "get", 1, at, output) &&
        fixture_number_matches(
            output, non_integer_numbers[index], 0.0, 0.0);
  }
  input_validation = unsafe_rejected && float_preserved &&
      read_length(isolate, context, wrapper, 8);
  const bool array_disposed = dispose_object(
      isolate, context, wrapper);

  v8::Local<v8::Object> dictionary_wrapper;
  dictionary_key_round_trip = make_v8_native_variant_wrapper(
      state,
      isolate,
      context,
      registry,
      Dictionary()).ToLocal(&dictionary_wrapper);
  if (dictionary_key_round_trip) {
    v8::Local<v8::Value> big_key = v8::BigInt::New(
        isolate, std::numeric_limits<int64_t>::max());
    v8::Local<v8::Value> set_args[] = {
      big_key, v8::Int32::New(isolate, 77)};
    dictionary_key_round_trip = call_method(
        isolate,
        context,
        dictionary_wrapper,
        "set",
        2,
        set_args,
        output) && call_method(
        isolate,
        context,
        dictionary_wrapper,
        "snapshot",
        0,
        nullptr,
        output) && output->IsArray() &&
        output.As<v8::Array>()->Length() == 1;
    v8::Local<v8::Value> pair;
    v8::Local<v8::Value> round_trip_key;
    dictionary_key_round_trip = dictionary_key_round_trip &&
        fixture_array_item(
            context, output.As<v8::Array>(), 0, pair) &&
        pair->IsArray() && fixture_array_item(
            context, pair.As<v8::Array>(), 0, round_trip_key) &&
        round_trip_key->IsBigInt();
    if (dictionary_key_round_trip) {
      v8::Local<v8::Value> key_arg[] = {round_trip_key};
      dictionary_key_round_trip = call_method(
          isolate,
          context,
          dictionary_wrapper,
          "has",
          1,
          key_arg,
          output) && output->IsTrue() &&
          call_method(
              isolate,
              context,
              dictionary_wrapper,
              "get",
              1,
              key_arg,
              output) && fixture_value_matches(
              isolate, context, registry, output, int64_t(77)) &&
          call_method(
              isolate,
              context,
              dictionary_wrapper,
              "erase",
              1,
              key_arg,
              output) && output->IsTrue();
    }
    dictionary_key_round_trip = dispose_object(
        isolate, context, dictionary_wrapper) &&
        dictionary_key_round_trip;
  }
  return array_disposed && boundaries;
}

bool run_variadic_push_atomicity_fixture(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    bool &byte_atomic,
    bool &vector_atomic,
    bool &generic_vector_finite_validation) {
  v8::HandleScope scope(isolate);
  v8::Local<v8::Value> output;

  Array array_source;
  array_source.push_back(int64_t(1));
  v8::Local<v8::Object> array_wrapper;
  bool array_atomic = make_v8_native_variant_wrapper(
      state,
      isolate,
      context,
      registry,
      array_source).ToLocal(&array_wrapper);
  if (array_atomic) {
    v8::Local<v8::Array> cyclic = v8::Array::New(isolate, 1);
    array_atomic = cyclic->Set(
        context, 0, cyclic).FromMaybe(false);
    v8::Local<v8::Value> args[] = {
      v8::Int32::New(isolate, 2), cyclic};
    array_atomic = array_atomic && call_method(
        isolate,
        context,
        array_wrapper,
        "push",
        2,
        args,
        output,
        "JSB_CYCLIC_VARIANT_INPUT") &&
        read_length(isolate, context, array_wrapper, 1) &&
        wrapper_array_first_matches(
            isolate, context, registry, array_wrapper, int64_t(1));
    array_atomic = dispose_object(
        isolate, context, array_wrapper) && array_atomic;
  }

  PackedByteArray byte_source;
  byte_source.push_back(1);
  v8::Local<v8::Object> byte_wrapper;
  byte_atomic = make_v8_native_variant_wrapper(
      state,
      isolate,
      context,
      registry,
      byte_source).ToLocal(&byte_wrapper);
  if (byte_atomic) {
    v8::Local<v8::Value> args[] = {
      v8::Int32::New(isolate, 2),
      v8::Int32::New(isolate, -1),
    };
    byte_atomic = call_method(
        isolate,
        context,
        byte_wrapper,
        "push",
        2,
        args,
        output,
        "JSB_OUT_OF_RANGE") &&
        read_length(isolate, context, byte_wrapper, 1) &&
        wrapper_array_first_matches(
            isolate, context, registry, byte_wrapper, int64_t(1));
    byte_atomic = dispose_object(
        isolate, context, byte_wrapper) && byte_atomic;
  }

  PackedVector2Array vector_source;
  vector_source.push_back(Vector2(1, 2));
  v8::Local<v8::Object> vector_wrapper;
  vector_atomic = make_v8_native_variant_wrapper(
      state,
      isolate,
      context,
      registry,
      vector_source).ToLocal(&vector_wrapper);
  if (vector_atomic) {
    v8::Local<v8::Value> valid;
    v8::Local<v8::Value> invalid;
    vector_atomic = make_fixture_value(
        isolate,
        context,
        registry,
        Vector2(3, 4),
        valid) && make_fixture_value(
        isolate,
        context,
        registry,
        Vector2(5, 6),
        invalid) && invalid->IsObject();
    if (vector_atomic) {
      vector_atomic = invalid.As<v8::Object>()->Set(
          context,
          make_string(isolate, "x"),
          v8::Number::New(
              isolate,
              std::numeric_limits<double>::infinity())).FromMaybe(false);
    }
    v8::Local<v8::Value> args[] = {valid, invalid};
    vector_atomic = vector_atomic && call_method(
        isolate,
        context,
        vector_wrapper,
        "push",
        2,
        args,
        output,
        "JSB_TYPE_MISMATCH") &&
        read_length(isolate, context, vector_wrapper, 1) &&
        wrapper_array_first_matches(
            isolate,
            context,
            registry,
            vector_wrapper,
            Vector2(1, 2));
    vector_atomic = dispose_object(
        isolate, context, vector_wrapper) && vector_atomic;
  }

  v8::Local<v8::Object> generic_wrapper;
  generic_vector_finite_validation = make_v8_native_variant_wrapper(
      state,
      isolate,
      context,
      registry,
      Array()).ToLocal(&generic_wrapper);
  const std::vector<std::pair<Variant, const char *>> typed_values = {
    {Vector2(1, 2), "x"},
    {Vector3(1, 2, 3), "y"},
    {Vector4(1, 2, 3, 4), "z"},
    {Color(0.1, 0.2, 0.3, 0.4), "a"},
  };
  for (const std::pair<Variant, const char *> &fixture : typed_values) {
    generic_vector_finite_validation =
        generic_vector_finite_validation &&
        fixture_rejects_invalid_typed_input(
            isolate,
            context,
            registry,
            generic_wrapper,
            fixture.first,
            fixture.second,
            InvalidTypedInputKind::POSITIVE_INFINITY) &&
        fixture_rejects_invalid_typed_input(
            isolate,
            context,
            registry,
            generic_wrapper,
            fixture.first,
            fixture.second,
            InvalidTypedInputKind::NAN_VALUE) &&
        read_length(isolate, context, generic_wrapper, 0);
  }
  generic_vector_finite_validation = dispose_object(
      isolate, context, generic_wrapper) &&
      generic_vector_finite_validation;

  return array_atomic;
}
#endif

} // namespace v8_cm_detail

bool install_v8_native_variant_container_methods(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::ObjectTemplate> object_template,
    Variant::Type type) {
  const char *type_name = godot_type_name(type);
  if (state == nullptr || isolate == nullptr || object_template.IsEmpty() ||
      type_name == nullptr) {
    return false;
  }
  object_template->Set(
      make_string(isolate, "__godotType"),
      make_string(isolate, type_name));
  set_method(state, isolate, object_template, "duplicate", duplicate_callback);
  set_method(state, isolate, object_template, "snapshot", snapshot_callback);
  set_method(
      state,
      isolate,
      object_template,
      "dispose",
      v8_native_variant_dispose_callback);
  if (type == Variant::ARRAY) {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    set_method(state, isolate, object_template, "get", array_get_fast_callback);
    set_method(state, isolate, object_template, "set", array_set_fast_callback);
    set_method(state, isolate, object_template, "push", array_push_fast_callback);
    set_method(state, isolate, object_template, "clear", array_clear_fast_callback);
    set_method(state, isolate, object_template, "erase", array_erase_callback);
    object_template->SetNativeDataProperty(
        make_string(isolate, "length"),
        array_length_fast_callback,
        nullptr,
        v8::External::New(isolate, state),
        v8::ReadOnly);
#else
    set_method(state, isolate, object_template, "get", array_get_callback);
    set_method(state, isolate, object_template, "set", array_set_callback);
    set_method(state, isolate, object_template, "push", array_push_callback);
    set_method(state, isolate, object_template, "clear", array_clear_callback);
    set_method(state, isolate, object_template, "erase", array_erase_callback);
    object_template->SetNativeDataProperty(
        make_string(isolate, "length"),
        array_length_callback,
        nullptr,
        v8::External::New(isolate, state),
        v8::ReadOnly);
#endif
  } else if (is_packed_type(type)) {
    switch (type) {
      case Variant::PACKED_BYTE_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_BYTE_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_INT32_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_INT32_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_INT64_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_INT64_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_FLOAT32_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_FLOAT32_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_FLOAT64_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_FLOAT64_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_STRING_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_STRING_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_VECTOR2_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_VECTOR2_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_VECTOR3_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_VECTOR3_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_VECTOR4_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_VECTOR4_ARRAY>(
            state, isolate, object_template);
        break;
      case Variant::PACKED_COLOR_ARRAY:
        install_packed_methods_for_type<Variant::PACKED_COLOR_ARRAY>(
            state, isolate, object_template);
        break;
      default:
        return false;
    }
  } else {
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && !defined(V8_ENABLE_CHECKS) && !defined(V8_COMPRESS_POINTERS) && !defined(V8_ENABLE_SANDBOX)
    if (type == Variant::DICTIONARY) {
      set_method(state, isolate, object_template, "get", dictionary_get_callback);
      set_method(state, isolate, object_template, "set", dictionary_set_callback);
      set_method(state, isolate, object_template, "clear", dictionary_clear_callback);
      set_method(state, isolate, object_template, "has", dictionary_has_callback);
      set_method(state, isolate, object_template, "erase", dictionary_erase_callback);
      set_method(state, isolate, object_template, "entries", entries_callback);
    } else
#endif
    {
      set_method(state, isolate, object_template, "get", get_callback);
      set_method(state, isolate, object_template, "set", set_callback);
      set_method(state, isolate, object_template, "clear", clear_callback);
      set_method(state, isolate, object_template, "has", has_callback);
      set_method(state, isolate, object_template, "erase", erase_callback);
      set_method(state, isolate, object_template, "entries", entries_callback);
    }
  }
  return true;
}

#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
Dictionary run_v8_native_variant_container_self_test(
    V8NativeVariantWrapperState *state,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    int stress_wrapper_count) {
  Dictionary report;
  report["ok"] = false;
  report["cycleErrorCode"] = "JSB_CYCLIC_VARIANT_SNAPSHOT";
  report["snapshotLimitErrorCode"] =
      "JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED";
  report["inputCycleErrorCode"] = "JSB_CYCLIC_VARIANT_INPUT";
  report["inputLimitErrorCode"] = "JSB_VARIANT_INPUT_LIMIT_EXCEEDED";
  report["unsupportedKeyErrorCode"] =
      "JSB_UNSUPPORTED_VARIANT_KEY_TYPE";
  report["stressRequestedWrapperCount"] = stress_wrapper_count;
  if (state == nullptr || isolate == nullptr || context.IsEmpty() ||
      registry == nullptr || stress_wrapper_count != 100000) {
    report["errorCode"] = "JSB_V8_NATIVE_VARIANT_CONTAINER_FIXTURE_UNAVAILABLE";
    return report;
  }

  bool mutator_registry_checks = false;
  {
    v8::HandleScope scope(isolate);
    GodotTSXTypedBindingRegistry foreign_registry;
    V8NativeVariantWrapperState *foreign_state =
        create_v8_native_variant_wrapper_state(isolate, &foreign_registry);
    v8::Local<v8::Object> wrapper;
    if (foreign_state != nullptr && make_v8_native_variant_wrapper(
            state, isolate, context, registry, Array()).ToLocal(&wrapper)) {
      const auto rejected = [&](v8::Local<v8::Value> data,
                                v8::Local<v8::Object> receiver) {
        v8::TryCatch caught(isolate);
        v8::Local<v8::Function> callback;
        v8::Local<v8::Value> ignored;
        return v8::Function::New(context, array_push_callback, data).ToLocal(&callback) &&
            !callback->Call(context, receiver, 0, nullptr).ToLocal(&ignored) &&
            exception_has_code(isolate, caught, "JSB_RUNTIME_MISMATCH");
      };
      // Actual foreign callback registry, not a forged lifetime/identity token.
      mutator_registry_checks = rejected(v8::External::New(isolate, foreign_state), wrapper) &&
          rejected(v8::Undefined(isolate), v8::Object::New(isolate));
      mutator_registry_checks = dispose_object(isolate, context, wrapper) && mutator_registry_checks;
    }
    dispose_v8_native_variant_wrapper_state(foreign_state);
    foreign_registry.teardown_native_variants();
  }
  report["mutatorRegistryChecks"] = mutator_registry_checks;

  bool array_methods = false;
  bool dictionary_methods = false;
  bool packed_methods = true;
  bool packed_set_push_methods = true;
  bool int32_boundaries = false;
  bool int64_boundaries = false;
  bool int64_input_validation = false;
  bool range_errors = false;
  bool type_errors = false;
  bool strict_packed_type_errors = false;
  bool nested_array_alias = false;
  bool nested_array_alias_observed_by_wrapper = false;
  bool nested_dictionary_alias = false;
  bool nested_dictionary_alias_observed_by_wrapper = false;
  bool shallow_duplicate_alias = false;
  bool deep_duplicate_isolation = false;
  bool self_cycle_rejected = false;
  bool mutual_cycle_rejected = false;
  bool ordinary_nested_snapshot = false;
  bool ordinary_nested_snapshot_contents = false;
  bool disposed_rejected = false;
  bool string_ascii_round_trip = false;
  bool string_chinese_round_trip = false;
  bool string_non_bmp_round_trip = false;
  bool string_empty_round_trip = false;
  bool string_long_round_trip = false;
  const bool string_encoding_round_trip = run_string_encoding_round_trip_fixture(
      state,
      isolate,
      context,
      registry,
      string_ascii_round_trip,
      string_chinese_round_trip,
      string_non_bmp_round_trip,
      string_empty_round_trip,
      string_long_round_trip);
  bool array_nested_snapshot_contents = false;
  bool array_value_semantics = run_array_value_semantics_fixture(
      state,
      isolate,
      context,
      registry,
      array_nested_snapshot_contents);
  bool array_duplicate_semantics = run_array_duplicate_semantics_fixture(
      state, isolate, context, registry);
  bool dictionary_entries_snapshot_contents = false;
  bool dictionary_value_semantics = run_dictionary_value_semantics_fixture(
      state,
      isolate,
      context,
      registry,
      dictionary_entries_snapshot_contents);
  bool dictionary_duplicate_semantics =
      run_dictionary_duplicate_semantics_fixture(
          state, isolate, context, registry);
  bool byte_boundaries = false;
  bool snapshot_depth_limit_rejected = false;
  bool snapshot_node_limit_rejected = false;
  bool snapshot_shared_dag_allowed = false;
  bool snapshot_depth_below_limit = run_snapshot_budget_fixture(
      state,
      isolate,
      context,
      registry,
      snapshot_depth_limit_rejected,
      snapshot_node_limit_rejected,
      snapshot_shared_dag_allowed);
  bool cyclic_array_set_atomic = false;
  bool cyclic_dictionary_set_atomic = false;
  bool cyclic_mutual_input_rejected = false;
  bool input_depth_below_limit = false;
  bool input_depth_limit_rejected = false;
  bool input_node_limit_rejected = false;
  bool input_shared_dag_allowed = false;
  bool cyclic_array_push_atomic = run_input_cycle_atomicity_fixture(
      state,
      isolate,
      context,
      registry,
      cyclic_array_set_atomic,
      cyclic_dictionary_set_atomic,
      cyclic_mutual_input_rejected,
      input_depth_below_limit,
      input_depth_limit_rejected,
      input_node_limit_rejected,
      input_shared_dag_allowed);
  bool dictionary_node_path_key_round_trip = false;
  bool unsupported_dictionary_key_rejected = false;
  bool dictionary_string_name_key_round_trip = run_dictionary_key_fixture(
      state,
      isolate,
      context,
      registry,
      dictionary_node_path_key_round_trip,
      unsupported_dictionary_key_rejected);
  bool generic_int_input_validation = false;
  bool dictionary_int64_key_round_trip = false;
  bool generic_int64_boundaries = run_generic_int64_fixture(
      state,
      isolate,
      context,
      registry,
      generic_int_input_validation,
      dictionary_int64_key_round_trip);
  bool variadic_byte_push_atomic = false;
  bool variadic_vector_push_atomic = false;
  bool generic_vector_finite_validation = false;
  bool variadic_array_push_atomic = run_variadic_push_atomicity_fixture(
      state,
      isolate,
      context,
      registry,
      variadic_byte_push_atomic,
      variadic_vector_push_atomic,
      generic_vector_finite_validation);

  {
    v8::HandleScope scope(isolate);
    Array source;
    source.push_back(int64_t(1));
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, source).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      v8::Local<v8::Value> get_args[] = {v8::Int32::New(isolate, 0)};
      v8::Local<v8::Value> set_args[] = {
        v8::Int32::New(isolate, 0), v8::Int32::New(isolate, 2)};
      v8::Local<v8::Value> push_args[] = {v8::Int32::New(isolate, 3)};
      const bool methods = read_length(isolate, context, wrapper, 1) &&
          call_method(isolate, context, wrapper, "get", 1, get_args, output) &&
          call_method(isolate, context, wrapper, "set", 2, set_args, output) &&
          call_method(isolate, context, wrapper, "push", 1, push_args, output) &&
          output->IsNumber() && output.As<v8::Number>()->Value() == 2.0 &&
          call_method(isolate, context, wrapper, "snapshot", 0, nullptr, output) &&
          output->IsArray() &&
          call_method(isolate, context, wrapper, "duplicate", 0, nullptr, output) &&
          output->IsObject() &&
          call_method(isolate, context, wrapper, "clear", 0, nullptr, output) &&
          read_length(isolate, context, wrapper, 0);
      if (output->IsObject() && is_v8_native_variant_wrapper(output.As<v8::Object>())) {
        dispose_object(isolate, context, output.As<v8::Object>());
      }
      array_methods = methods && dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    Dictionary source;
    source["a"] = int64_t(1);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, source).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      v8::Local<v8::Value> key[] = {make_string(isolate, "a")};
      v8::Local<v8::Value> set_args[] = {
        make_string(isolate, "b"), v8::Int32::New(isolate, 2)};
      const bool methods =
          call_method(isolate, context, wrapper, "get", 1, key, output) &&
          call_method(isolate, context, wrapper, "has", 1, key, output) &&
          output->IsTrue() &&
          call_method(isolate, context, wrapper, "set", 2, set_args, output) &&
          call_method(isolate, context, wrapper, "entries", 0, nullptr, output) &&
          output->IsObject() &&
          call_method(isolate, context, wrapper, "duplicate", 0, nullptr, output) &&
          output->IsObject();
      if (output->IsObject() && is_v8_native_variant_wrapper(output.As<v8::Object>())) {
        dispose_object(isolate, context, output.As<v8::Object>());
      }
      const bool erased =
          call_method(isolate, context, wrapper, "erase", 1, key, output) &&
          output->IsTrue() &&
          call_method(isolate, context, wrapper, "snapshot", 0, nullptr, output) &&
          output->IsArray() &&
          call_method(isolate, context, wrapper, "clear", 0, nullptr, output);
      dictionary_methods = methods && erased &&
          dispose_object(isolate, context, wrapper);
    }
  }

  std::vector<Variant> packed_values;
  std::vector<Variant> packed_set_values;
  std::vector<Variant> packed_push_values;
  PackedByteArray byte_values; byte_values.push_back(1); packed_values.push_back(byte_values);
  packed_set_values.push_back(int64_t(0)); packed_push_values.push_back(int64_t(255));
  PackedInt32Array int32_values; int32_values.push_back(-1); packed_values.push_back(int32_values);
  packed_set_values.push_back(int64_t(std::numeric_limits<int32_t>::min()));
  packed_push_values.push_back(int64_t(std::numeric_limits<int32_t>::max()));
  PackedInt64Array int64_values; int64_values.push_back(std::numeric_limits<int64_t>::min()); packed_values.push_back(int64_values);
  packed_set_values.push_back(int64_t(std::numeric_limits<int64_t>::min()));
  packed_push_values.push_back(int64_t(std::numeric_limits<int64_t>::max()));
  PackedFloat32Array float32_values; float32_values.push_back(1.25); packed_values.push_back(float32_values);
  packed_set_values.push_back(3.5); packed_push_values.push_back(-4.25);
  PackedFloat64Array float64_values; float64_values.push_back(2.5); packed_values.push_back(float64_values);
  packed_set_values.push_back(5.5); packed_push_values.push_back(-6.25);
  PackedStringArray string_values; string_values.push_back("a"); packed_values.push_back(string_values);
  packed_set_values.push_back("set"); packed_push_values.push_back("push");
  PackedVector2Array vector2_values; vector2_values.push_back(Vector2(1, 2)); packed_values.push_back(vector2_values);
  packed_set_values.push_back(Vector2(3, 4)); packed_push_values.push_back(Vector2(5, 6));
  PackedVector3Array vector3_values; vector3_values.push_back(Vector3(1, 2, 3)); packed_values.push_back(vector3_values);
  packed_set_values.push_back(Vector3(4, 5, 6)); packed_push_values.push_back(Vector3(7, 8, 9));
  PackedVector4Array vector4_values; vector4_values.push_back(Vector4(1, 2, 3, 4)); packed_values.push_back(vector4_values);
  packed_set_values.push_back(Vector4(5, 6, 7, 8)); packed_push_values.push_back(Vector4(9, 10, 11, 12));
  PackedColorArray color_values; color_values.push_back(Color(1, 0, 0, 1)); packed_values.push_back(color_values);
  packed_set_values.push_back(Color(0, 1, 0, 1)); packed_push_values.push_back(Color(0, 0, 1, 1));
  const std::vector<PackedFixtureCase> packed_fixtures = {
    {byte_values, int64_t(1), int64_t(0), int64_t(255), int64_t(17)},
    {int32_values,
     int64_t(-1),
     int64_t(std::numeric_limits<int32_t>::min()),
     int64_t(std::numeric_limits<int32_t>::max()),
     int64_t(17)},
    {int64_values,
     int64_t(std::numeric_limits<int64_t>::min()),
     int64_t(std::numeric_limits<int64_t>::min()),
     int64_t(std::numeric_limits<int64_t>::max()),
     int64_t(GODOTTSX_MAX_SAFE_INTEGER)},
    {float32_values, 1.25, -2.5, 3.5, 0.0},
    {float64_values, 2.5, -5.5, 6.25, 0.0},
    {string_values, String("a"), String("set"), String("push"), String("copy")},
    {vector2_values,
     Vector2(1, 2),
     Vector2(3, 4),
     Vector2(5, 6),
     Vector2(7, 8)},
    {vector3_values,
     Vector3(1, 2, 3),
     Vector3(4, 5, 6),
     Vector3(7, 8, 9),
     Vector3(10, 11, 12)},
    {vector4_values,
     Vector4(1, 2, 3, 4),
     Vector4(5, 6, 7, 8),
     Vector4(9, 10, 11, 12),
     Vector4(13, 14, 15, 16)},
    {color_values,
     Color(1, 0, 0, 1),
     Color(0, 1, 0, 0.25),
     Color(0, 0, 1, 0.5),
     Color(0.25, 0.5, 0.75, 1)},
  };
  bool packed_duplicate_isolation = false;
  bool packed_snapshot_contents = false;
  bool vector_color_components = false;
  Dictionary packed_case_results;
  bool packed_value_semantics = run_packed_value_semantics_fixture(
      state,
      isolate,
      context,
      registry,
      packed_fixtures,
      packed_duplicate_isolation,
      packed_snapshot_contents,
      vector_color_components,
      packed_case_results);
  bool float32_boundaries = run_float32_boundary_fixture(
      state, isolate, context, registry);
  bool float64_boundaries = run_float64_boundary_fixture(
      state, isolate, context, registry);
  bool float_special_values = run_float_special_value_fixture(
      state, isolate, context, registry);
  bool typed_vector_color_validation =
      run_typed_vector_color_validation_fixture(
          state, isolate, context, registry);
  for (size_t fixture_index = 0; fixture_index < packed_values.size(); fixture_index += 1) {
    v8::HandleScope scope(isolate);
    v8::Local<v8::Object> wrapper;
    if (!make_v8_native_variant_wrapper(
            state,
            isolate,
            context,
            registry,
            packed_values[fixture_index]).ToLocal(&wrapper)) {
      packed_methods = false;
      packed_set_push_methods = false;
      continue;
    }
    v8::Local<v8::Value> output;
    v8::Local<v8::Value> set_value;
    v8::Local<v8::Value> push_value;
    const bool inputs = make_fixture_value(
        isolate,
        context,
        registry,
        packed_set_values[fixture_index],
        set_value) && make_fixture_value(
        isolate,
        context,
        registry,
        packed_push_values[fixture_index],
        push_value);
    v8::Local<v8::Value> first[] = {v8::Int32::New(isolate, 0)};
    v8::Local<v8::Value> second[] = {v8::Int32::New(isolate, 1)};
    v8::Local<v8::Value> set_args[] = {
      v8::Int32::New(isolate, 0), set_value};
    v8::Local<v8::Value> push_args[] = {push_value};
    const bool initial_length = read_length(isolate, context, wrapper, 1);
    const bool set_ok = inputs && initial_length &&
        call_method(isolate, context, wrapper, "set", 2, set_args, output) &&
        call_method(isolate, context, wrapper, "get", 1, first, output) &&
        fixture_value_matches(
            isolate,
            context,
            registry,
            output,
            packed_set_values[fixture_index]);
    const bool push_called = set_ok && call_method(
        isolate,
        context,
        wrapper,
        "push",
        1,
        push_args,
        output);
    const bool push_length = push_called && output->IsNumber() &&
        output.As<v8::Number>()->Value() == 2.0;
    const bool push_read = push_length && call_method(
        isolate,
        context,
        wrapper,
        "get",
        1,
        second,
        output);
    const bool push_matches = push_read && fixture_value_matches(
        isolate,
        context,
        registry,
        output,
        packed_push_values[fixture_index]);
    const bool push_ok = push_called && push_length && push_read && push_matches;
    if (packed_values[fixture_index].get_type() == Variant::PACKED_INT32_ARRAY) {
      int32_boundaries = set_ok && push_ok;
    }
    const bool methods = set_ok && push_ok &&
        read_length(isolate, context, wrapper, 2) &&
        call_method(isolate, context, wrapper, "snapshot", 0, nullptr, output) &&
        fixture_snapshot_has_length(output, 2) &&
        call_method(isolate, context, wrapper, "duplicate", 0, nullptr, output) &&
        output->IsObject();
    if (!output.IsEmpty() && output->IsObject() &&
        is_v8_native_variant_wrapper(output.As<v8::Object>())) {
      dispose_object(isolate, context, output.As<v8::Object>());
    }
    packed_set_push_methods = packed_set_push_methods && set_ok && push_ok;
    packed_methods = packed_methods && methods &&
        call_method(isolate, context, wrapper, "clear", 0, nullptr, output) &&
        read_length(isolate, context, wrapper, 0) &&
        dispose_object(isolate, context, wrapper);
  }

  {
    v8::HandleScope scope(isolate);
    PackedInt64Array source;
    source.push_back(0);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, source).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      v8::Local<v8::Value> first[] = {v8::Int32::New(isolate, 0)};
      v8::Local<v8::Value> second[] = {v8::Int32::New(isolate, 1)};
      v8::Local<v8::Value> third[] = {v8::Int32::New(isolate, 2)};
      v8::Local<v8::Value> set_min[] = {
        v8::Int32::New(isolate, 0),
        v8::BigInt::New(isolate, std::numeric_limits<int64_t>::min())};
      v8::Local<v8::Value> push_max[] = {
        v8::BigInt::New(isolate, std::numeric_limits<int64_t>::max())};
      v8::Local<v8::Value> push_safe_number[] = {
        v8::Number::New(isolate, double(GODOTTSX_MAX_SAFE_INTEGER))};
      v8::Local<v8::Value> push_unsafe_number[] = {
        v8::Number::New(isolate, double(GODOTTSX_MAX_SAFE_INTEGER) + 1.0)};
      const bool set_min_ok =
          call_method(isolate, context, wrapper, "set", 2, set_min, output) &&
          call_method(isolate, context, wrapper, "get", 1, first, output) &&
          fixture_value_matches(
              isolate,
              context,
              registry,
              output,
              int64_t(std::numeric_limits<int64_t>::min()));
      const bool push_max_ok = set_min_ok &&
          call_method(isolate, context, wrapper, "push", 1, push_max, output) &&
          call_method(isolate, context, wrapper, "get", 1, second, output) &&
          fixture_value_matches(
              isolate,
              context,
              registry,
              output,
              int64_t(std::numeric_limits<int64_t>::max()));
      const bool safe_number_ok = push_max_ok &&
          call_method(
              isolate,
              context,
              wrapper,
              "push",
              1,
              push_safe_number,
              output) &&
          call_method(isolate, context, wrapper, "get", 1, third, output) &&
          fixture_value_matches(
              isolate,
              context,
              registry,
              output,
              int64_t(GODOTTSX_MAX_SAFE_INTEGER));
      const bool unsafe_number_rejected = call_method(
          isolate,
          context,
          wrapper,
          "push",
          1,
          push_unsafe_number,
          output,
          "JSB_OUT_OF_RANGE");
      const uint64_t positive_two_to_63 = uint64_t(1) << 63;
      v8::Local<v8::BigInt> out_of_range_bigint;
      const bool made_out_of_range_bigint = v8::BigInt::NewFromWords(
          context,
          0,
          1,
          &positive_two_to_63).ToLocal(&out_of_range_bigint);
      bool out_of_range_bigint_rejected = false;
      if (made_out_of_range_bigint) {
        v8::Local<v8::Value> push_out_of_range_bigint[] = {
          out_of_range_bigint};
        out_of_range_bigint_rejected = call_method(
            isolate,
            context,
            wrapper,
            "push",
            1,
            push_out_of_range_bigint,
            output,
            "JSB_OUT_OF_RANGE");
      }
      int64_boundaries = set_min_ok && push_max_ok;
      int64_input_validation = int64_boundaries && safe_number_ok &&
          unsafe_number_rejected && out_of_range_bigint_rejected;
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    PackedByteArray source; source.push_back(1);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, source).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      v8::Local<v8::Value> underflow[] = {v8::Int32::New(isolate, -1)};
      v8::Local<v8::Value> bad_range[] = {v8::Int32::New(isolate, 256)};
      v8::Local<v8::Value> fractional[] = {v8::Number::New(isolate, 1.5)};
      v8::Local<v8::Value> bad_type[] = {make_string(isolate, "bad")};
      v8::Local<v8::Value> bad_index[] = {v8::Int32::New(isolate, 2)};
      byte_boundaries =
          call_method(isolate, context, wrapper, "push", 1, underflow, output, "JSB_OUT_OF_RANGE") &&
          call_method(isolate, context, wrapper, "push", 1, bad_range, output, "JSB_OUT_OF_RANGE") &&
          call_method(isolate, context, wrapper, "push", 1, fractional, output, "JSB_OUT_OF_RANGE") &&
          read_length(isolate, context, wrapper, 1);
      range_errors = byte_boundaries &&
          call_method(isolate, context, wrapper, "get", 1, bad_index, output, "JSB_OUT_OF_RANGE");
      type_errors = call_method(
          isolate, context, wrapper, "push", 1, bad_type, output, "JSB_TYPE_MISMATCH");
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    PackedInt32Array source; source.push_back(0);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, source).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      v8::Local<v8::Value> below_min[] = {
        v8::Number::New(
            isolate,
            double(std::numeric_limits<int32_t>::min()) - 1.0)};
      v8::Local<v8::Value> above_max[] = {
        v8::Number::New(
            isolate,
            double(std::numeric_limits<int32_t>::max()) + 1.0)};
      range_errors = range_errors &&
          call_method(
              isolate,
              context,
              wrapper,
              "push",
              1,
              below_min,
              output,
              "JSB_OUT_OF_RANGE") &&
          call_method(
              isolate,
              context,
              wrapper,
              "push",
              1,
              above_max,
              output,
              "JSB_OUT_OF_RANGE");
      dispose_object(isolate, context, wrapper);
    } else {
      range_errors = false;
    }
  }

  strict_packed_type_errors = true;
  for (const Variant &source : packed_values) {
    v8::HandleScope scope(isolate);
    Variant invalid = String("bad");
    switch (source.get_type()) {
      case Variant::PACKED_STRING_ARRAY:
        invalid = int64_t(1);
        break;
      case Variant::PACKED_VECTOR2_ARRAY:
        invalid = Vector3(1, 2, 3);
        break;
      case Variant::PACKED_VECTOR3_ARRAY:
        invalid = Vector2(1, 2);
        break;
      case Variant::PACKED_VECTOR4_ARRAY:
        invalid = Color(1, 0, 0, 1);
        break;
      case Variant::PACKED_COLOR_ARRAY:
        invalid = Vector4(1, 2, 3, 4);
        break;
      default:
        break;
    }
    v8::Local<v8::Object> wrapper;
    v8::Local<v8::Value> invalid_value;
    v8::Local<v8::Value> output;
    const bool rejected = make_v8_native_variant_wrapper(
        state,
        isolate,
        context,
        registry,
        source).ToLocal(&wrapper) &&
        make_fixture_value(
            isolate,
            context,
            registry,
            invalid,
            invalid_value);
    if (rejected) {
      v8::Local<v8::Value> push_invalid[] = {invalid_value};
      strict_packed_type_errors = strict_packed_type_errors && call_method(
          isolate,
          context,
          wrapper,
          "push",
          1,
          push_invalid,
          output,
          "JSB_TYPE_MISMATCH");
      dispose_object(isolate, context, wrapper);
    } else {
      strict_packed_type_errors = false;
    }
  }
  type_errors = type_errors && strict_packed_type_errors;

  {
    v8::HandleScope scope(isolate);
    Array child; child.push_back(int64_t(1));
    Array parent; parent.push_back(child);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, parent).ToLocal(&wrapper)) {
      v8::Local<v8::Value> child_value;
      v8::Local<v8::Value> index[] = {v8::Int32::New(isolate, 0)};
      if (call_method(isolate, context, wrapper, "get", 1, index, child_value) &&
          child_value->IsObject()) {
        v8::Local<v8::Object> child_wrapper = child_value.As<v8::Object>();
        v8::Local<v8::Value> output;
        v8::Local<v8::Value> set_args[] = {
          v8::Int32::New(isolate, 0), v8::Int32::New(isolate, 9)};
        nested_array_alias =
            call_method(isolate, context, child_wrapper, "set", 2, set_args, output) &&
            int64_t(Array(parent[0]).get(0)) == 9;
        v8::Local<v8::Value> fresh_child_value;
        if (nested_array_alias && call_method(
                isolate,
                context,
                wrapper,
                "get",
                1,
                index,
                fresh_child_value) &&
            fresh_child_value->IsObject()) {
          v8::Local<v8::Object> fresh_child = fresh_child_value.As<v8::Object>();
          v8::Local<v8::Value> observed;
          const bool get_observed = call_method(
              isolate,
              context,
              fresh_child,
              "get",
              1,
              index,
              observed) && fixture_value_matches(
              isolate,
              context,
              registry,
              observed,
              int64_t(9));
          v8::Local<v8::Value> snapshot;
          bool snapshot_observed = call_method(
              isolate,
              context,
              wrapper,
              "snapshot",
              0,
              nullptr,
              snapshot) && snapshot->IsArray();
          v8::Local<v8::Value> nested_snapshot;
          v8::Local<v8::Value> nested_item;
          snapshot_observed = snapshot_observed && fixture_array_item(
              context,
              snapshot.As<v8::Array>(),
              0,
              nested_snapshot) && nested_snapshot->IsArray() &&
              fixture_array_item(
                  context,
                  nested_snapshot.As<v8::Array>(),
                  0,
                  nested_item) && fixture_value_matches(
                  isolate,
                  context,
                  registry,
                  nested_item,
                  int64_t(9));
          nested_array_alias_observed_by_wrapper =
              get_observed && snapshot_observed;
          dispose_object(isolate, context, fresh_child);
        }
        dispose_object(isolate, context, child_wrapper);
      }
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    Dictionary child; child["value"] = int64_t(1);
    Dictionary parent; parent["child"] = child;
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, parent).ToLocal(&wrapper)) {
      v8::Local<v8::Value> child_value;
      v8::Local<v8::Value> key[] = {make_string(isolate, "child")};
      if (call_method(isolate, context, wrapper, "get", 1, key, child_value) &&
          child_value->IsObject()) {
        v8::Local<v8::Object> child_wrapper = child_value.As<v8::Object>();
        v8::Local<v8::Value> output;
        v8::Local<v8::Value> set_args[] = {
          make_string(isolate, "value"), v8::Int32::New(isolate, 8)};
        nested_dictionary_alias =
            call_method(isolate, context, child_wrapper, "set", 2, set_args, output) &&
            int64_t(Dictionary(parent["child"])["value"]) == 8;
        v8::Local<v8::Value> fresh_child_value;
        if (nested_dictionary_alias && call_method(
                isolate,
                context,
                wrapper,
                "get",
                1,
                key,
                fresh_child_value) &&
            fresh_child_value->IsObject()) {
          v8::Local<v8::Object> fresh_child = fresh_child_value.As<v8::Object>();
          v8::Local<v8::Value> value_key[] = {make_string(isolate, "value")};
          v8::Local<v8::Value> observed;
          const bool get_observed = call_method(
              isolate,
              context,
              fresh_child,
              "get",
              1,
              value_key,
              observed) && fixture_value_matches(
              isolate,
              context,
              registry,
              observed,
              int64_t(8));
          v8::Local<v8::Value> snapshot;
          bool snapshot_observed = call_method(
              isolate,
              context,
              wrapper,
              "snapshot",
              0,
              nullptr,
              snapshot) && snapshot->IsArray();
          v8::Local<v8::Value> parent_pair;
          v8::Local<v8::Value> parent_key;
          v8::Local<v8::Value> child_snapshot;
          v8::Local<v8::Value> child_pair;
          v8::Local<v8::Value> child_key;
          v8::Local<v8::Value> child_item;
          snapshot_observed = snapshot_observed && fixture_array_item(
              context,
              snapshot.As<v8::Array>(),
              0,
              parent_pair) && parent_pair->IsArray() &&
              fixture_array_item(
                  context,
                  parent_pair.As<v8::Array>(),
                  0,
                  parent_key) && fixture_value_matches(
                  isolate,
                  context,
                  registry,
                  parent_key,
                  String("child")) && fixture_array_item(
                  context,
                  parent_pair.As<v8::Array>(),
                  1,
                  child_snapshot) && child_snapshot->IsArray() &&
              fixture_array_item(
                  context,
                  child_snapshot.As<v8::Array>(),
                  0,
                  child_pair) && child_pair->IsArray() &&
              fixture_array_item(
                  context,
                  child_pair.As<v8::Array>(),
                  0,
                  child_key) && fixture_value_matches(
                  isolate,
                  context,
                  registry,
                  child_key,
                  String("value")) && fixture_array_item(
                  context,
                  child_pair.As<v8::Array>(),
                  1,
                  child_item) && fixture_value_matches(
                  isolate,
                  context,
                  registry,
                  child_item,
                  int64_t(8));
          nested_dictionary_alias_observed_by_wrapper =
              get_observed && snapshot_observed;
          dispose_object(isolate, context, fresh_child);
        }
        dispose_object(isolate, context, child_wrapper);
      }
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    Array child; child.push_back(int64_t(1));
    Array parent; parent.push_back(child);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, parent).ToLocal(&wrapper)) {
      v8::Local<v8::Value> shallow_value;
      v8::Local<v8::Value> deep_value;
      v8::Local<v8::Value> deep_arg[] = {v8::True(isolate)};
      if (call_method(isolate, context, wrapper, "duplicate", 0, nullptr, shallow_value) &&
          shallow_value->IsObject() &&
          call_method(isolate, context, wrapper, "duplicate", 1, deep_arg, deep_value) &&
          deep_value->IsObject()) {
        v8::Local<v8::Value> index[] = {v8::Int32::New(isolate, 0)};
        v8::Local<v8::Value> shallow_child;
        v8::Local<v8::Value> deep_child;
        call_method(isolate, context, shallow_value.As<v8::Object>(), "get", 1, index, shallow_child);
        call_method(isolate, context, deep_value.As<v8::Object>(), "get", 1, index, deep_child);
        if (shallow_child->IsObject() && deep_child->IsObject()) {
          v8::Local<v8::Value> output;
          v8::Local<v8::Value> shallow_set[] = {
            v8::Int32::New(isolate, 0), v8::Int32::New(isolate, 5)};
          shallow_duplicate_alias =
              call_method(isolate, context, shallow_child.As<v8::Object>(), "set", 2, shallow_set, output) &&
              int64_t(Array(parent[0]).get(0)) == 5;
          v8::Local<v8::Value> deep_set[] = {
            v8::Int32::New(isolate, 0), v8::Int32::New(isolate, 7)};
          deep_duplicate_isolation =
              call_method(isolate, context, deep_child.As<v8::Object>(), "set", 2, deep_set, output) &&
              int64_t(Array(parent[0]).get(0)) == 5;
          dispose_object(isolate, context, shallow_child.As<v8::Object>());
          dispose_object(isolate, context, deep_child.As<v8::Object>());
        }
        dispose_object(isolate, context, shallow_value.As<v8::Object>());
        dispose_object(isolate, context, deep_value.As<v8::Object>());
      }
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    Array nested; Dictionary item; item["value"] = int64_t(3); nested.push_back(item);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, nested).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      ordinary_nested_snapshot =
          call_method(isolate, context, wrapper, "snapshot", 0, nullptr, output) &&
          output->IsArray();
      v8::Local<v8::Value> dictionary_snapshot;
      v8::Local<v8::Value> pair;
      v8::Local<v8::Value> key;
      v8::Local<v8::Value> item_value;
      ordinary_nested_snapshot_contents = ordinary_nested_snapshot &&
          fixture_array_item(
              context,
              output.As<v8::Array>(),
              0,
              dictionary_snapshot) && dictionary_snapshot->IsArray() &&
          fixture_array_item(
              context,
              dictionary_snapshot.As<v8::Array>(),
              0,
              pair) && pair->IsArray() &&
          fixture_array_item(
              context,
              pair.As<v8::Array>(),
              0,
              key) && fixture_value_matches(
              isolate,
              context,
              registry,
              key,
              String("value")) && fixture_array_item(
              context,
              pair.As<v8::Array>(),
              1,
              item_value) && fixture_value_matches(
              isolate,
              context,
              registry,
              item_value,
              int64_t(3));
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    Array self; self.push_back(self);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, self).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      self_cycle_rejected = call_method(
          isolate, context, wrapper, "snapshot", 0, nullptr, output, "JSB_CYCLIC_VARIANT_SNAPSHOT");
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    Array left; Array right; left.push_back(right); right.push_back(left);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, left).ToLocal(&wrapper)) {
      v8::Local<v8::Value> output;
      mutual_cycle_rejected = call_method(
          isolate, context, wrapper, "snapshot", 0, nullptr, output, "JSB_CYCLIC_VARIANT_SNAPSHOT");
      dispose_object(isolate, context, wrapper);
    }
  }

  {
    v8::HandleScope scope(isolate);
    v8::Local<v8::Object> wrapper;
    if (make_v8_native_variant_wrapper(
            state, isolate, context, registry, Array()).ToLocal(&wrapper) &&
        dispose_object(isolate, context, wrapper)) {
      v8::TryCatch try_catch(isolate);
      v8::Local<v8::Value> ignored;
      const bool read = wrapper->Get(
          context,
          make_string(isolate, "length")).ToLocal(&ignored);
      disposed_rejected = !read &&
          exception_has_code(isolate, try_catch, "JSB_OBJECT_DISPOSED");
    }
  }

  Dictionary stress_before;
  bool stress_before_clean = false;
  for (int attempt = 0; attempt < 32; attempt += 1) {
    isolate->LowMemoryNotification();
    isolate->PerformMicrotaskCheckpoint();
    if (registry->native_variant_safepoint() != JSB_NATIVE_VARIANT_OK) break;
    stress_before = registry->native_variants().snapshot();
    if (no_reserved_records(stress_before)) {
      stress_before_clean = true;
      break;
    }
  }

  bool stress_methods = stress_before_clean;
  int64_t stress_successful_wrapper_count = 0;
  for (int index = 0; index < stress_wrapper_count; index += 1) {
    v8::HandleScope iteration_scope(isolate);
    v8::Local<v8::Object> wrapper;
    if (!make_v8_native_variant_wrapper(
            state, isolate, context, registry, Array()).ToLocal(&wrapper)) {
      stress_methods = false;
      break;
    }
    v8::Local<v8::Value> output;
    v8::Local<v8::Value> value[] = {v8::Int32::New(isolate, index)};
    v8::Local<v8::Value> at_zero[] = {v8::Int32::New(isolate, 0)};
    if (!call_method(isolate, context, wrapper, "push", 1, value, output) ||
        !call_method(isolate, context, wrapper, "get", 1, at_zero, output) ||
        !dispose_object(isolate, context, wrapper)) {
      stress_methods = false;
      break;
    }
    stress_successful_wrapper_count += 1;
  }

  bool stress_zero_leak = false;
  Dictionary stress_after;
  for (int attempt = 0; attempt < 32; attempt += 1) {
    isolate->LowMemoryNotification();
    isolate->PerformMicrotaskCheckpoint();
    if (registry->native_variant_safepoint() != JSB_NATIVE_VARIANT_OK) break;
    stress_after = registry->native_variants().snapshot();
    if (no_reserved_records(stress_after)) {
      stress_zero_leak = true;
      break;
    }
  }
  const int64_t stress_allocation_delta =
      fixture_arena_count(stress_after, "recordAllocationCount") -
      fixture_arena_count(stress_before, "recordAllocationCount");
  const int64_t stress_reuse_delta =
      fixture_arena_count(stress_after, "recordReuseCount") -
      fixture_arena_count(stress_before, "recordReuseCount");
  const int64_t stress_allocation_or_reuse_delta =
      stress_allocation_delta + stress_reuse_delta;
  const int64_t stress_explicit_dispose_delta =
      fixture_arena_count(stress_after, "explicitDisposeCount") -
      fixture_arena_count(stress_before, "explicitDisposeCount");
  const int64_t stress_explicit_recycled_record_delta =
      fixture_arena_count(stress_after, "explicitRecycledRecordCount") -
      fixture_arena_count(stress_before, "explicitRecycledRecordCount");
  const int64_t stress_gc_release_request_delta =
      fixture_arena_count(stress_after, "gcReleaseRequestCount") -
      fixture_arena_count(stress_before, "gcReleaseRequestCount");
  const int64_t stress_record_release_delta =
      fixture_arena_count(stress_after, "recordReleaseCount") -
      fixture_arena_count(stress_before, "recordReleaseCount");
  const int64_t stress_gc_direct_recycle_delta =
      fixture_arena_count(stress_after, "gcDirectRecycleCount") -
      fixture_arena_count(stress_before, "gcDirectRecycleCount");
  const int64_t stress_gc_enqueue_delta =
      fixture_arena_count(stress_after, "gcEnqueueCount") -
      fixture_arena_count(stress_before, "gcEnqueueCount");
  const int64_t stress_drained_record_delta =
      fixture_arena_count(stress_after, "drainedRecordCount") -
      fixture_arena_count(stress_before, "drainedRecordCount");
  const int64_t stress_outstanding_backing_store_count =
      fixture_arena_count(stress_after, "outstandingBackingStoreCount");
  const bool stress_delta_exact =
      stress_successful_wrapper_count == stress_wrapper_count &&
      stress_allocation_or_reuse_delta == stress_wrapper_count &&
      stress_explicit_dispose_delta == stress_wrapper_count &&
      stress_explicit_recycled_record_delta == stress_wrapper_count &&
      stress_gc_release_request_delta == 0 &&
      stress_record_release_delta == stress_wrapper_count &&
      stress_gc_direct_recycle_delta == 0 &&
      stress_gc_enqueue_delta == 0 &&
      stress_drained_record_delta == 0 &&
      stress_outstanding_backing_store_count == 0;

  report["arrayMethods"] = array_methods;
  report["dictionaryMethods"] = dictionary_methods;
  report["packedMethods"] = packed_methods;
  report["packedSetPushMethods"] = packed_set_push_methods;
  report["arrayValueSemantics"] = array_value_semantics;
  report["arrayNestedSnapshotContents"] = array_nested_snapshot_contents;
  report["arrayDuplicateSemantics"] = array_duplicate_semantics;
  report["dictionaryValueSemantics"] = dictionary_value_semantics;
  report["dictionaryEntriesSnapshotContents"] =
      dictionary_entries_snapshot_contents;
  report["dictionaryDuplicateSemantics"] = dictionary_duplicate_semantics;
  report["packedValueSemantics"] = packed_value_semantics;
  report["packedDuplicateIsolation"] = packed_duplicate_isolation;
  report["packedSnapshotContents"] = packed_snapshot_contents;
  report["packedCaseResults"] = packed_case_results;
  report["byteBoundaries"] = byte_boundaries;
  report["int32Boundaries"] = int32_boundaries;
  report["int64Boundaries"] = int64_boundaries;
  report["int64InputValidation"] = int64_input_validation;
  report["float32Boundaries"] = float32_boundaries;
  report["float64Boundaries"] = float64_boundaries;
  report["floatSpecialValues"] = float_special_values;
  report["vectorColorComponents"] = vector_color_components;
  report["typedVectorColorValidation"] = typed_vector_color_validation;
  report["rangeErrors"] = range_errors;
  report["typeErrors"] = type_errors;
  report["strictPackedTypeErrors"] = strict_packed_type_errors;
  report["nestedArrayAlias"] = nested_array_alias;
  report["nestedArrayAliasObservedByWrapper"] =
      nested_array_alias_observed_by_wrapper;
  report["nestedDictionaryAlias"] = nested_dictionary_alias;
  report["nestedDictionaryAliasObservedByWrapper"] =
      nested_dictionary_alias_observed_by_wrapper;
  report["shallowDuplicateAlias"] = shallow_duplicate_alias;
  report["deepDuplicateIsolation"] = deep_duplicate_isolation;
  report["selfCycleRejected"] = self_cycle_rejected;
  report["mutualCycleRejected"] = mutual_cycle_rejected;
  report["snapshotDepthBelowLimit"] = snapshot_depth_below_limit;
  report["snapshotDepthLimitRejected"] = snapshot_depth_limit_rejected;
  report["snapshotNodeLimitRejected"] = snapshot_node_limit_rejected;
  report["snapshotSharedDagAllowed"] = snapshot_shared_dag_allowed;
  report["cyclicArrayPushAtomic"] = cyclic_array_push_atomic;
  report["cyclicArraySetAtomic"] = cyclic_array_set_atomic;
  report["cyclicDictionarySetAtomic"] = cyclic_dictionary_set_atomic;
  report["cyclicMutualInputRejected"] = cyclic_mutual_input_rejected;
  report["inputDepthBelowLimit"] = input_depth_below_limit;
  report["inputDepthLimitRejected"] = input_depth_limit_rejected;
  report["inputNodeLimitRejected"] = input_node_limit_rejected;
  report["inputSharedDagAllowed"] = input_shared_dag_allowed;
  report["dictionaryStringNameKeyRoundTrip"] =
      dictionary_string_name_key_round_trip;
  report["dictionaryNodePathKeyRoundTrip"] =
      dictionary_node_path_key_round_trip;
  report["unsupportedDictionaryKeyRejected"] =
      unsupported_dictionary_key_rejected;
  report["genericInt64Boundaries"] = generic_int64_boundaries;
  report["genericIntInputValidation"] = generic_int_input_validation;
  report["dictionaryInt64KeyRoundTrip"] =
      dictionary_int64_key_round_trip;
  report["genericVectorFiniteValidation"] =
      generic_vector_finite_validation;
  report["variadicArrayPushAtomic"] = variadic_array_push_atomic;
  report["variadicBytePushAtomic"] = variadic_byte_push_atomic;
  report["variadicVectorPushAtomic"] = variadic_vector_push_atomic;
  report["ordinaryNestedSnapshot"] = ordinary_nested_snapshot;
  report["ordinaryNestedSnapshotContents"] =
      ordinary_nested_snapshot_contents;
  report["disposedRejected"] = disposed_rejected;
  report["stringEncodingRoundTrip"] = string_encoding_round_trip;
  report["stringAsciiRoundTrip"] = string_ascii_round_trip;
  report["stringChineseRoundTrip"] = string_chinese_round_trip;
  report["stringNonBmpRoundTrip"] = string_non_bmp_round_trip;
  report["stringEmptyRoundTrip"] = string_empty_round_trip;
  report["stringLongRoundTrip"] = string_long_round_trip;
  report["stressWrapperCount"] = stress_successful_wrapper_count;
  report["stressBefore"] = stress_before;
  report["stressAfter"] = stress_after;
  report["stressAllocationDelta"] = stress_allocation_delta;
  report["stressReuseDelta"] = stress_reuse_delta;
  report["stressAllocationOrReuseDelta"] =
      stress_allocation_or_reuse_delta;
  report["stressExplicitDisposeDelta"] = stress_explicit_dispose_delta;
  report["stressExplicitRecycledRecordDelta"] =
      stress_explicit_recycled_record_delta;
  report["stressGcReleaseRequestDelta"] =
      stress_gc_release_request_delta;
  report["stressRecordReleaseDelta"] = stress_record_release_delta;
  report["stressGcDirectRecycleDelta"] =
      stress_gc_direct_recycle_delta;
  report["stressGcEnqueueDelta"] = stress_gc_enqueue_delta;
  report["stressDrainedRecordDelta"] = stress_drained_record_delta;
  report["stressDeltaExact"] = stress_delta_exact;
  report["stressZeroLeak"] = stress_zero_leak && stress_delta_exact;
  report["arena"] = stress_after;
  const bool method_matrix_complete = array_methods && dictionary_methods &&
      packed_methods && packed_set_push_methods && array_value_semantics &&
      array_nested_snapshot_contents && array_duplicate_semantics &&
      dictionary_value_semantics && dictionary_entries_snapshot_contents &&
      dictionary_duplicate_semantics && packed_value_semantics &&
      packed_duplicate_isolation && packed_snapshot_contents;
  report["methodMatrixComplete"] = method_matrix_complete;
  report["ok"] = mutator_registry_checks && method_matrix_complete && array_value_semantics &&
      array_duplicate_semantics && dictionary_value_semantics &&
      dictionary_duplicate_semantics && packed_value_semantics &&
      float32_boundaries && float64_boundaries && float_special_values &&
      typed_vector_color_validation && vector_color_components &&
      byte_boundaries && int32_boundaries &&
      int64_boundaries && int64_input_validation && range_errors &&
      type_errors && strict_packed_type_errors && nested_array_alias &&
      nested_array_alias_observed_by_wrapper && nested_dictionary_alias &&
      nested_dictionary_alias_observed_by_wrapper && shallow_duplicate_alias &&
      deep_duplicate_isolation && self_cycle_rejected &&
      mutual_cycle_rejected && ordinary_nested_snapshot &&
      snapshot_depth_below_limit && snapshot_depth_limit_rejected &&
      snapshot_node_limit_rejected && snapshot_shared_dag_allowed &&
      cyclic_array_push_atomic && cyclic_array_set_atomic &&
      cyclic_dictionary_set_atomic && cyclic_mutual_input_rejected &&
      input_depth_below_limit && input_depth_limit_rejected &&
      input_node_limit_rejected && input_shared_dag_allowed &&
      dictionary_string_name_key_round_trip &&
      dictionary_node_path_key_round_trip &&
      unsupported_dictionary_key_rejected && generic_int64_boundaries &&
      generic_int_input_validation && dictionary_int64_key_round_trip &&
      generic_vector_finite_validation && variadic_array_push_atomic &&
      variadic_byte_push_atomic && variadic_vector_push_atomic &&
      ordinary_nested_snapshot_contents &&
      disposed_rejected && string_encoding_round_trip &&
      stress_methods && stress_zero_leak &&
      stress_delta_exact;
  return report;
}
#endif

#if GODOTTSX_ENABLE_TEST_PROBES
bool check_v8_packed_string_input_for_test(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    GodotTSXTypedBindingRegistry *registry,
    v8::Local<v8::String> value,
    const String &expected) {
  PackedInput general;
  PackedInput typed;
  return convert_packed_input(isolate, context, registry, Variant::PACKED_STRING_ARRAY, value, general) &&
      convert_packed_input_typed<Variant::PACKED_STRING_ARRAY>(isolate, context, registry, value, typed) &&
      general.string == expected && typed.string == expected;
}
#endif

} // namespace godot
#endif
