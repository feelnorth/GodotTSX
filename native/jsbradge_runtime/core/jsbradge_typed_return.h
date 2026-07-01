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
  OBJECT_HANDLE = 30,
  VARIANT_SLOW_PATH = 99,
};

struct JsBradgeTypedReturnValue {
  JsBradgeTypedReturnKind kind = JsBradgeTypedReturnKind::NIL;
  JsBradgeTypedValue typed;
  Variant variant_slow_path;
};

} // namespace godot
