#pragma once

#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector3.hpp>

#include <cstdint>

namespace godot {

enum class JsBradgeTypedValueKind {
  NIL = 0,
  BOOL,
  INT,
  FLOAT,
  STRING,
  VECTOR2,
  VECTOR3,
  COLOR,
  OBJECT,
  VARIANT,
};

struct JsBradgeTypedVector2 {
  real_t x = 0.0;
  real_t y = 0.0;
};

struct JsBradgeTypedVector3 {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
};

struct JsBradgeTypedColor {
  real_t r = 0.0;
  real_t g = 0.0;
  real_t b = 0.0;
  real_t a = 1.0;
};

struct JsBradgeTypedValue {
  JsBradgeTypedValueKind kind = JsBradgeTypedValueKind::NIL;
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
  String string_value;
  JsBradgeTypedVector2 vector2;
  JsBradgeTypedVector3 vector3;
  JsBradgeTypedColor color;
  uint32_t object_class_id = 0;
  uint64_t object_handle = 0;
  Variant variant_value;
};

class JsBradgeTypedValueCodec {
public:
  static JsBradgeTypedValue encode_bool(bool value);
  static JsBradgeTypedValue encode_int(int64_t value);
  static JsBradgeTypedValue encode_float(double value);
  static JsBradgeTypedValue encode_string(const String &value);
  static JsBradgeTypedValue encode_vector2(const Vector2 &value);
  static JsBradgeTypedValue encode_vector3(const Vector3 &value);
  static JsBradgeTypedValue encode_color(const Color &value);
  static JsBradgeTypedValue encode_object(uint32_t class_id, uint64_t object_handle);
  static JsBradgeTypedValue encode_variant(const Variant &value);
  static bool decode_bool(const JsBradgeTypedValue &value, bool &out_value);
  static bool decode_int(const JsBradgeTypedValue &value, int64_t &out_value);
  static bool decode_float(const JsBradgeTypedValue &value, double &out_value);
  static bool decode_string(const JsBradgeTypedValue &value, String &out_value);
  static bool decode_vector2(const JsBradgeTypedValue &value, Vector2 &out_value);
  static bool decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value);
  static bool decode_color(const JsBradgeTypedValue &value, Color &out_value);
  static Variant to_variant(const JsBradgeTypedValue &value);
  static bool from_variant(const Variant &value, JsBradgeTypedValue &out_value);
};

} // namespace godot
