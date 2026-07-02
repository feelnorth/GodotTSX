#include "jsbradge_typed_value_codec.h"

namespace godot {

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_bool(bool value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::BOOL;
  encoded.bool_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_int(int64_t value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::INT;
  encoded.int_value = value;
  encoded.float_value = double(value);
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_float(double value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::FLOAT;
  encoded.float_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_string(const String &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::STRING;
  encoded.string_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector2(const Vector2 &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR2;
  encoded.vector2.x = value.x;
  encoded.vector2.y = value.y;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector3(const Vector3 &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR3;
  encoded.vector3.x = value.x;
  encoded.vector3.y = value.y;
  encoded.vector3.z = value.z;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_color(const Color &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::COLOR;
  encoded.color.r = value.r;
  encoded.color.g = value.g;
  encoded.color.b = value.b;
  encoded.color.a = value.a;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_object(uint32_t class_id, uint64_t object_handle) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::OBJECT;
  encoded.object_class_id = class_id;
  encoded.object_handle = object_handle;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_variant(const Variant &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VARIANT;
  encoded.variant_value = value;
  return encoded;
}

bool JsBradgeTypedValueCodec::decode_bool(const JsBradgeTypedValue &value, bool &out_value) {
  if (value.kind != JsBradgeTypedValueKind::BOOL) {
    return false;
  }

  out_value = value.bool_value;
  return true;
}

bool JsBradgeTypedValueCodec::decode_int(const JsBradgeTypedValue &value, int64_t &out_value) {
  if (value.kind != JsBradgeTypedValueKind::INT) {
    return false;
  }

  out_value = value.int_value;
  return true;
}

bool JsBradgeTypedValueCodec::decode_float(const JsBradgeTypedValue &value, double &out_value) {
  if (value.kind == JsBradgeTypedValueKind::FLOAT) {
    out_value = value.float_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::INT) {
    out_value = double(value.int_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_string(const JsBradgeTypedValue &value, String &out_value) {
  if (value.kind != JsBradgeTypedValueKind::STRING) {
    return false;
  }

  out_value = value.string_value;
  return true;
}

bool JsBradgeTypedValueCodec::decode_vector2(const JsBradgeTypedValue &value, Vector2 &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR2) {
    return false;
  }

  out_value = Vector2(value.vector2.x, value.vector2.y);
  return true;
}

bool JsBradgeTypedValueCodec::decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR3) {
    return false;
  }

  out_value = Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
  return true;
}

bool JsBradgeTypedValueCodec::decode_color(const JsBradgeTypedValue &value, Color &out_value) {
  if (value.kind != JsBradgeTypedValueKind::COLOR) {
    return false;
  }

  out_value = Color(value.color.r, value.color.g, value.color.b, value.color.a);
  return true;
}

Variant JsBradgeTypedValueCodec::to_variant(const JsBradgeTypedValue &value) {
  switch (value.kind) {
    case JsBradgeTypedValueKind::BOOL:
      return Variant(value.bool_value);
    case JsBradgeTypedValueKind::INT:
      return Variant(value.int_value);
    case JsBradgeTypedValueKind::FLOAT:
      return Variant(value.float_value);
    case JsBradgeTypedValueKind::STRING:
      return Variant(value.string_value);
    case JsBradgeTypedValueKind::VECTOR2:
      return Vector2(value.vector2.x, value.vector2.y);
    case JsBradgeTypedValueKind::VECTOR3:
      return Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
    case JsBradgeTypedValueKind::COLOR:
      return Color(value.color.r, value.color.g, value.color.b, value.color.a);
    case JsBradgeTypedValueKind::VARIANT:
      return value.variant_value;
    case JsBradgeTypedValueKind::OBJECT:
    case JsBradgeTypedValueKind::NIL:
    default:
      return Variant();
  }
}

bool JsBradgeTypedValueCodec::from_variant(const Variant &value, JsBradgeTypedValue &out_value) {
  switch (value.get_type()) {
    case Variant::BOOL:
      out_value = encode_bool(bool(value));
      return true;
    case Variant::INT:
      out_value = encode_int(int64_t(value));
      return true;
    case Variant::FLOAT:
      out_value = encode_float(double(value));
      return true;
    case Variant::STRING:
    case Variant::STRING_NAME:
    case Variant::NODE_PATH:
      out_value = encode_string(String(value));
      return true;
    case Variant::VECTOR2:
      out_value = encode_vector2(Vector2(value));
      return true;
    case Variant::VECTOR3:
      out_value = encode_vector3(Vector3(value));
      return true;
    case Variant::COLOR:
      out_value = encode_color(Color(value));
      return true;
    case Variant::NIL:
      out_value = JsBradgeTypedValue();
      return false;
    default:
      out_value = encode_variant(value);
      return true;
  }
}

} // namespace godot
