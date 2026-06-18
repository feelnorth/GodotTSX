#include "jsbradge_typed_value_codec.h"

namespace godot {

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector3(const Vector3 &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR3;
  encoded.vector3.x = value.x;
  encoded.vector3.y = value.y;
  encoded.vector3.z = value.z;
  return encoded;
}

bool JsBradgeTypedValueCodec::decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR3) {
    return false;
  }

  out_value = Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
  return true;
}

Variant JsBradgeTypedValueCodec::to_variant(const JsBradgeTypedValue &value) {
  switch (value.kind) {
    case JsBradgeTypedValueKind::VECTOR3:
      return Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
    case JsBradgeTypedValueKind::NIL:
    default:
      return Variant();
  }
}

bool JsBradgeTypedValueCodec::from_variant(const Variant &value, JsBradgeTypedValue &out_value) {
  if (value.get_type() != Variant::VECTOR3) {
    out_value = JsBradgeTypedValue();
    return false;
  }

  out_value = encode_vector3(Vector3(value));
  return true;
}

} // namespace godot
