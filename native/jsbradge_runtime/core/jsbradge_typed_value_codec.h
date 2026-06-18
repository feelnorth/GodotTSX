#pragma once

#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector3.hpp>

namespace godot {

enum class JsBradgeTypedValueKind {
  NIL = 0,
  VECTOR3,
};

struct JsBradgeTypedVector3 {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
};

struct JsBradgeTypedValue {
  JsBradgeTypedValueKind kind = JsBradgeTypedValueKind::NIL;
  JsBradgeTypedVector3 vector3;
};

class JsBradgeTypedValueCodec {
public:
  static JsBradgeTypedValue encode_vector3(const Vector3 &value);
  static bool decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value);
  static Variant to_variant(const JsBradgeTypedValue &value);
  static bool from_variant(const Variant &value, JsBradgeTypedValue &out_value);
};

} // namespace godot
