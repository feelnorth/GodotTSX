#pragma once

#include <godot_cpp/variant/variant.hpp>

#include <cstdint>

namespace godot {

enum class GodotTSXComplexVariantKind : uint32_t {
  ARRAY = 100,
  DICTIONARY = 101,
  CALLABLE = 102,
  SIGNAL = 103,
  RID = 104,
  PACKED_BYTE_ARRAY = 109,
  PACKED_FLOAT32_ARRAY = 110,
  PACKED_FLOAT64_ARRAY = 111,
  PACKED_INT32_ARRAY = 112,
  PACKED_VECTOR2_ARRAY = 113,
  PACKED_VECTOR3_ARRAY = 114,
  PACKED_COLOR_ARRAY = 115,
  PACKED_INT64_ARRAY = 116,
  PACKED_STRING_ARRAY = 117,
  PACKED_VECTOR4_ARRAY = 118,
  QUATERNION = 120,
  BASIS = 121,
  TRANSFORM3D = 122,
};

class GodotTSXComplexVariantCodec {
public:
  static bool is_complex_variant(const Variant &value);
  static GodotTSXComplexVariantKind kind_from_variant(const Variant &value);
  static const char *kind_name(GodotTSXComplexVariantKind kind);
};

} // namespace godot
