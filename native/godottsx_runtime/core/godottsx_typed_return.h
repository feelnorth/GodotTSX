#pragma once

#include "godottsx_typed_value_codec.h"

#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/classes/ref_counted.hpp>

#include <cstdint>

namespace godot {

enum class GodotTSXTypedReturnKind : uint32_t {
  NIL = 0,
  BOOL = 1,
  INT = 2,
  FLOAT = 3,
  STRING = 4,
  VECTOR2 = 19,
  VECTOR3 = 20,
  COLOR = 21,
  VECTOR4 = 22,
  QUATERNION = 23,
  BASIS = 24,
  TRANSFORM3D = 25,
  RECT2 = 26,
  VECTOR2I = 27,
  VECTOR3I = 28,
  VECTOR4I = 29,
  OBJECT_HANDLE = 30,
  RECT2I = 31,
  AABB = 32,
  PLANE = 33,
  TRANSFORM2D = 34,
  PROJECTION = 35,
  RID = 36,
  PACKED_BYTE_ARRAY = 37,
  PACKED_INT32_ARRAY = 38,
  PACKED_INT64_ARRAY = 39,
  PACKED_FLOAT32_ARRAY = 40,
  PACKED_FLOAT64_ARRAY = 41,
  PACKED_STRING_ARRAY = 42,
  PACKED_VECTOR2_ARRAY = 43,
  PACKED_VECTOR3_ARRAY = 44,
  PACKED_COLOR_ARRAY = 45,
  PACKED_VECTOR4_ARRAY = 46,
  OBJECT_POINTER = 47,
  VARIANT_SLOW_PATH = 99,
};

struct GodotTSXTypedReturnValue {
  GodotTSXTypedReturnKind kind = GodotTSXTypedReturnKind::NIL;
  GodotTSXTypedValue typed;
  Ref<RefCounted> object_lifetime_guard;
  Variant variant_slow_path;
};

} // namespace godot
