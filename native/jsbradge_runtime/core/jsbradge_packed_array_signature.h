#pragma once

#include <godot_cpp/variant/variant.hpp>

#include <cstdint>

namespace godot {

enum class JsBradgePackedArrayKind : uint8_t {
  NONE = 0,
  BYTE = 1,
  INT32 = 2,
  INT64 = 3,
  FLOAT32 = 4,
  FLOAT64 = 5,
  STRING = 6,
  VECTOR2 = 7,
  VECTOR3 = 8,
  VECTOR4 = 9,
  COLOR = 10,
  INVALID = 15,
};

static constexpr int JSBRADGE_PACKED_ARRAY_SIGNATURE_BITS = 4;
static constexpr int JSBRADGE_PACKED_ARRAY_SIGNATURE_MAX_ARGS = 16;

inline JsBradgePackedArrayKind jsbradge_normalize_packed_array_kind(uint8_t value) {
  if (value <= static_cast<uint8_t>(JsBradgePackedArrayKind::COLOR)) {
    return static_cast<JsBradgePackedArrayKind>(value);
  }
  return JsBradgePackedArrayKind::INVALID;
}

inline JsBradgePackedArrayKind jsbradge_packed_array_kind_at(uint64_t signature, int argument_index) {
  if (argument_index < 0 || argument_index >= JSBRADGE_PACKED_ARRAY_SIGNATURE_MAX_ARGS) {
    return JsBradgePackedArrayKind::INVALID;
  }
  const uint64_t value = (signature >> (argument_index * JSBRADGE_PACKED_ARRAY_SIGNATURE_BITS)) & UINT64_C(0x0f);
  return jsbradge_normalize_packed_array_kind(static_cast<uint8_t>(value));
}

inline Variant::Type jsbradge_packed_array_variant_type(JsBradgePackedArrayKind kind) {
  switch (kind) {
    case JsBradgePackedArrayKind::BYTE:
      return Variant::PACKED_BYTE_ARRAY;
    case JsBradgePackedArrayKind::INT32:
      return Variant::PACKED_INT32_ARRAY;
    case JsBradgePackedArrayKind::INT64:
      return Variant::PACKED_INT64_ARRAY;
    case JsBradgePackedArrayKind::FLOAT32:
      return Variant::PACKED_FLOAT32_ARRAY;
    case JsBradgePackedArrayKind::FLOAT64:
      return Variant::PACKED_FLOAT64_ARRAY;
    case JsBradgePackedArrayKind::STRING:
      return Variant::PACKED_STRING_ARRAY;
    case JsBradgePackedArrayKind::VECTOR2:
      return Variant::PACKED_VECTOR2_ARRAY;
    case JsBradgePackedArrayKind::VECTOR3:
      return Variant::PACKED_VECTOR3_ARRAY;
    case JsBradgePackedArrayKind::VECTOR4:
      return Variant::PACKED_VECTOR4_ARRAY;
    case JsBradgePackedArrayKind::COLOR:
      return Variant::PACKED_COLOR_ARRAY;
    default:
      return Variant::NIL;
  }
}

inline bool jsbradge_is_packed_array_variant_type(Variant::Type type) {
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

inline bool jsbradge_is_readonly_array_packed_kind(JsBradgePackedArrayKind kind) {
  return kind == JsBradgePackedArrayKind::STRING ||
      kind == JsBradgePackedArrayKind::VECTOR2 ||
      kind == JsBradgePackedArrayKind::VECTOR3 ||
      kind == JsBradgePackedArrayKind::VECTOR4 ||
      kind == JsBradgePackedArrayKind::COLOR;
}

} // namespace godot
