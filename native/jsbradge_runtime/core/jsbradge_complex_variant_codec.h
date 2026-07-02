#pragma once

#include <godot_cpp/variant/variant.hpp>

#include <cstdint>

namespace godot {

enum class JsBradgeComplexVariantKind : uint32_t {
  ARRAY = 100,
  DICTIONARY = 101,
  CALLABLE = 102,
  SIGNAL = 103,
  RID = 104,
  PACKED_FLOAT32_ARRAY = 110,
  PACKED_FLOAT64_ARRAY = 111,
  PACKED_INT32_ARRAY = 112,
  PACKED_VECTOR2_ARRAY = 113,
  PACKED_VECTOR3_ARRAY = 114,
  PACKED_COLOR_ARRAY = 115,
  QUATERNION = 120,
  BASIS = 121,
  TRANSFORM3D = 122,
};

class JsBradgeComplexVariantCodec {
public:
  static bool is_complex_variant(const Variant &value);
  static JsBradgeComplexVariantKind kind_from_variant(const Variant &value);
  static const char *kind_name(JsBradgeComplexVariantKind kind);
};

} // namespace godot
