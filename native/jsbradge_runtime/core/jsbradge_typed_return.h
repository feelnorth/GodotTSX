#pragma once

#include "jsbradge_typed_value_codec.h"

#include <cstdint>

namespace godot {

enum class JsBradgeTypedReturnKind : uint32_t {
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
  VARIANT_SLOW_PATH = 99,
};

struct JsBradgeTypedReturnValue {
  JsBradgeTypedReturnKind kind = JsBradgeTypedReturnKind::NIL;
  JsBradgeTypedValue typed;
  Variant variant_slow_path;
};

} // namespace godot
