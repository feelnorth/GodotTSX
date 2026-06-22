#pragma once

#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/vector3.hpp>

#include <cstdint>

namespace godot {

enum class JsBradgeTypedValueKind {
  NIL = 0,
  BOOL,
  INT,
  FLOAT,
  STRING,
  VECTOR3,
  OBJECT,
};

struct JsBradgeTypedVector3 {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
};

struct JsBradgeTypedValue {
  JsBradgeTypedValueKind kind = JsBradgeTypedValueKind::NIL;
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
  String string_value;
  JsBradgeTypedVector3 vector3;
  uint32_t object_class_id = 0;
  uint64_t object_handle = 0;
};

class JsBradgeTypedValueCodec {
public:
  static JsBradgeTypedValue encode_bool(bool value);
  static JsBradgeTypedValue encode_int(int64_t value);
  static JsBradgeTypedValue encode_float(double value);
  static JsBradgeTypedValue encode_string(const String &value);
  static JsBradgeTypedValue encode_vector3(const Vector3 &value);
  static JsBradgeTypedValue encode_object(uint32_t class_id, uint64_t object_handle);
  static bool decode_bool(const JsBradgeTypedValue &value, bool &out_value);
  static bool decode_int(const JsBradgeTypedValue &value, int64_t &out_value);
  static bool decode_float(const JsBradgeTypedValue &value, double &out_value);
  static bool decode_string(const JsBradgeTypedValue &value, String &out_value);
  static bool decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value);
  static Variant to_variant(const JsBradgeTypedValue &value);
  static bool from_variant(const Variant &value, JsBradgeTypedValue &out_value);
};

} // namespace godot
