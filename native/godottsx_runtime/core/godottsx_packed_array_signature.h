#pragma once

#include <godot_cpp/variant/variant.hpp>

#include <cstdint>

namespace godot {

enum class GodotTSXPackedArrayKind : uint8_t {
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

static constexpr int GODOTTSX_PACKED_ARRAY_SIGNATURE_BITS = 4;
static constexpr int GODOTTSX_PACKED_ARRAY_SIGNATURE_MAX_ARGS = 16;

inline GodotTSXPackedArrayKind godottsx_normalize_packed_array_kind(uint8_t value) {
  if (value <= static_cast<uint8_t>(GodotTSXPackedArrayKind::COLOR)) {
    return static_cast<GodotTSXPackedArrayKind>(value);
  }
  return GodotTSXPackedArrayKind::INVALID;
}

inline GodotTSXPackedArrayKind godottsx_packed_array_kind_at(uint64_t signature, int argument_index) {
  if (argument_index < 0 || argument_index >= GODOTTSX_PACKED_ARRAY_SIGNATURE_MAX_ARGS) {
    return GodotTSXPackedArrayKind::INVALID;
  }
  const uint64_t value = (signature >> (argument_index * GODOTTSX_PACKED_ARRAY_SIGNATURE_BITS)) & UINT64_C(0x0f);
  return godottsx_normalize_packed_array_kind(static_cast<uint8_t>(value));
}

inline Variant::Type godottsx_packed_array_variant_type(GodotTSXPackedArrayKind kind) {
  switch (kind) {
    case GodotTSXPackedArrayKind::BYTE:
      return Variant::PACKED_BYTE_ARRAY;
    case GodotTSXPackedArrayKind::INT32:
      return Variant::PACKED_INT32_ARRAY;
    case GodotTSXPackedArrayKind::INT64:
      return Variant::PACKED_INT64_ARRAY;
    case GodotTSXPackedArrayKind::FLOAT32:
      return Variant::PACKED_FLOAT32_ARRAY;
    case GodotTSXPackedArrayKind::FLOAT64:
      return Variant::PACKED_FLOAT64_ARRAY;
    case GodotTSXPackedArrayKind::STRING:
      return Variant::PACKED_STRING_ARRAY;
    case GodotTSXPackedArrayKind::VECTOR2:
      return Variant::PACKED_VECTOR2_ARRAY;
    case GodotTSXPackedArrayKind::VECTOR3:
      return Variant::PACKED_VECTOR3_ARRAY;
    case GodotTSXPackedArrayKind::VECTOR4:
      return Variant::PACKED_VECTOR4_ARRAY;
    case GodotTSXPackedArrayKind::COLOR:
      return Variant::PACKED_COLOR_ARRAY;
    default:
      return Variant::NIL;
  }
}

inline bool godottsx_is_packed_array_variant_type(Variant::Type type) {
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

inline bool godottsx_is_readonly_array_packed_kind(GodotTSXPackedArrayKind kind) {
  return kind == GodotTSXPackedArrayKind::STRING ||
      kind == GodotTSXPackedArrayKind::VECTOR2 ||
      kind == GodotTSXPackedArrayKind::VECTOR3 ||
      kind == GodotTSXPackedArrayKind::VECTOR4 ||
      kind == GodotTSXPackedArrayKind::COLOR;
}

} // namespace godot
