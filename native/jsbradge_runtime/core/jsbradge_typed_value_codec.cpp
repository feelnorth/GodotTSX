#include "jsbradge_typed_value_codec.h"

namespace godot {

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Vector2 &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::VECTOR2;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Vector2i &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::VECTOR2I;
  encoded.integer_components[0] = value.x;
  encoded.integer_components[1] = value.y;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Vector3 &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::VECTOR3;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  encoded.real_components[2] = value.z;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Vector3i &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::VECTOR3I;
  encoded.integer_components[0] = value.x;
  encoded.integer_components[1] = value.y;
  encoded.integer_components[2] = value.z;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Vector4 &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::VECTOR4;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  encoded.real_components[2] = value.z;
  encoded.real_components[3] = value.w;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Vector4i &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::VECTOR4I;
  encoded.integer_components[0] = value.x;
  encoded.integer_components[1] = value.y;
  encoded.integer_components[2] = value.z;
  encoded.integer_components[3] = value.w;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Quaternion &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::QUATERNION;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  encoded.real_components[2] = value.z;
  encoded.real_components[3] = value.w;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Plane &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::PLANE;
  encoded.real_components[0] = value.normal.x;
  encoded.real_components[1] = value.normal.y;
  encoded.real_components[2] = value.normal.z;
  encoded.real_components[3] = value.d;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Basis &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::BASIS;
  for (int column = 0; column < 3; column += 1) {
    const Vector3 component = value.get_column(column);
    encoded.real_components[column * 3] = component.x;
    encoded.real_components[column * 3 + 1] = component.y;
    encoded.real_components[column * 3 + 2] = component.z;
  }
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Transform2D &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::TRANSFORM2D;
  encoded.real_components[0] = value[0].x;
  encoded.real_components[1] = value[0].y;
  encoded.real_components[2] = value[1].x;
  encoded.real_components[3] = value[1].y;
  encoded.real_components[4] = value.get_origin().x;
  encoded.real_components[5] = value.get_origin().y;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Transform3D &value) {
  JsBradgeTypedFlatValue encoded = encode(value.basis);
  encoded.kind = JsBradgeTypedFlatValueKind::TRANSFORM3D;
  encoded.real_components[9] = value.origin.x;
  encoded.real_components[10] = value.origin.y;
  encoded.real_components[11] = value.origin.z;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Rect2 &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::RECT2;
  encoded.real_components[0] = value.position.x;
  encoded.real_components[1] = value.position.y;
  encoded.real_components[2] = value.size.x;
  encoded.real_components[3] = value.size.y;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Rect2i &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::RECT2I;
  encoded.integer_components[0] = value.position.x;
  encoded.integer_components[1] = value.position.y;
  encoded.integer_components[2] = value.size.x;
  encoded.integer_components[3] = value.size.y;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const AABB &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::AABB;
  encoded.real_components[0] = value.position.x;
  encoded.real_components[1] = value.position.y;
  encoded.real_components[2] = value.position.z;
  encoded.real_components[3] = value.size.x;
  encoded.real_components[4] = value.size.y;
  encoded.real_components[5] = value.size.z;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Color &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::COLOR;
  encoded.real_components[0] = value.r;
  encoded.real_components[1] = value.g;
  encoded.real_components[2] = value.b;
  encoded.real_components[3] = value.a;
  return encoded;
}

JsBradgeTypedFlatValue JsBradgeTypedFlatValueCodec::encode(const Projection &value) {
  JsBradgeTypedFlatValue encoded;
  encoded.kind = JsBradgeTypedFlatValueKind::PROJECTION;
  for (int column = 0; column < 4; column += 1) {
    encoded.real_components[column * 4] = value[column].x;
    encoded.real_components[column * 4 + 1] = value[column].y;
    encoded.real_components[column * 4 + 2] = value[column].z;
    encoded.real_components[column * 4 + 3] = value[column].w;
  }
  return encoded;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Vector2 &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::VECTOR2) return false;
  out_value = Vector2(value.real_components[0], value.real_components[1]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Vector2i &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::VECTOR2I) return false;
  out_value = Vector2i(value.integer_components[0], value.integer_components[1]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Vector3 &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::VECTOR3) return false;
  out_value = Vector3(value.real_components[0], value.real_components[1], value.real_components[2]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Vector3i &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::VECTOR3I) return false;
  out_value = Vector3i(value.integer_components[0], value.integer_components[1], value.integer_components[2]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Vector4 &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::VECTOR4) return false;
  out_value = Vector4(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Vector4i &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::VECTOR4I) return false;
  out_value = Vector4i(value.integer_components[0], value.integer_components[1], value.integer_components[2], value.integer_components[3]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Quaternion &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::QUATERNION) return false;
  out_value = Quaternion(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Plane &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::PLANE) return false;
  out_value = Plane(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      value.real_components[3]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Basis &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::BASIS) return false;
  out_value = Basis(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      Vector3(value.real_components[3], value.real_components[4], value.real_components[5]),
      Vector3(value.real_components[6], value.real_components[7], value.real_components[8]));
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Transform2D &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::TRANSFORM2D) return false;
  out_value = Transform2D(
      Vector2(value.real_components[0], value.real_components[1]),
      Vector2(value.real_components[2], value.real_components[3]),
      Vector2(value.real_components[4], value.real_components[5]));
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Transform3D &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::TRANSFORM3D) return false;
  const Basis basis(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      Vector3(value.real_components[3], value.real_components[4], value.real_components[5]),
      Vector3(value.real_components[6], value.real_components[7], value.real_components[8]));
  out_value = Transform3D(
      basis,
      Vector3(value.real_components[9], value.real_components[10], value.real_components[11]));
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Rect2 &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::RECT2) return false;
  out_value = Rect2(
      Vector2(value.real_components[0], value.real_components[1]),
      Vector2(value.real_components[2], value.real_components[3]));
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Rect2i &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::RECT2I) return false;
  out_value = Rect2i(
      Vector2i(value.integer_components[0], value.integer_components[1]),
      Vector2i(value.integer_components[2], value.integer_components[3]));
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, AABB &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::AABB) return false;
  out_value = AABB(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      Vector3(value.real_components[3], value.real_components[4], value.real_components[5]));
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Color &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::COLOR) return false;
  out_value = Color(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]);
  return true;
}

bool JsBradgeTypedFlatValueCodec::decode(const JsBradgeTypedFlatValue &value, Projection &out_value) {
  if (value.kind != JsBradgeTypedFlatValueKind::PROJECTION) return false;
  out_value = Projection(
      Vector4(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]),
      Vector4(value.real_components[4], value.real_components[5], value.real_components[6], value.real_components[7]),
      Vector4(value.real_components[8], value.real_components[9], value.real_components[10], value.real_components[11]),
      Vector4(value.real_components[12], value.real_components[13], value.real_components[14], value.real_components[15]));
  return true;
}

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

bool JsBradgeTypedValueCodec::encode_packed_array_snapshot(
    JsBradgePackedArrayKind kind,
    const Array &values,
    JsBradgeTypedValue &out_value) {
  Variant::Type element_type = Variant::NIL;
  switch (kind) {
    case JsBradgePackedArrayKind::BYTE:
    case JsBradgePackedArrayKind::INT32:
    case JsBradgePackedArrayKind::INT64:
      element_type = Variant::INT;
      break;
    case JsBradgePackedArrayKind::FLOAT32:
    case JsBradgePackedArrayKind::FLOAT64:
      element_type = Variant::FLOAT;
      break;
    case JsBradgePackedArrayKind::STRING:
      element_type = Variant::STRING;
      break;
    case JsBradgePackedArrayKind::VECTOR2:
      element_type = Variant::VECTOR2;
      break;
    case JsBradgePackedArrayKind::VECTOR3:
      element_type = Variant::VECTOR3;
      break;
    case JsBradgePackedArrayKind::VECTOR4:
      element_type = Variant::VECTOR4;
      break;
    case JsBradgePackedArrayKind::COLOR:
      element_type = Variant::COLOR;
      break;
    default:
      return false;
  }
  for (int64_t index = 0; index < values.size(); index += 1) {
    if (Variant(values[index]).get_type() != element_type) {
      return false;
    }
  }

  switch (kind) {
    case JsBradgePackedArrayKind::BYTE: {
      PackedByteArray packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, uint8_t(int64_t(values[index])));
      out_value = encode_packed_byte_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::INT32: {
      PackedInt32Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, int32_t(int64_t(values[index])));
      out_value = encode_packed_int32_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::INT64: {
      PackedInt64Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, int64_t(values[index]));
      out_value = encode_packed_int64_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::FLOAT32: {
      PackedFloat32Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, float(double(values[index])));
      out_value = encode_packed_float32_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::FLOAT64: {
      PackedFloat64Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, double(values[index]));
      out_value = encode_packed_float64_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::STRING: {
      PackedStringArray packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, String(values[index]));
      out_value = encode_packed_string_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::VECTOR2: {
      PackedVector2Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, Vector2(values[index]));
      out_value = encode_packed_vector2_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::VECTOR3: {
      PackedVector3Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, Vector3(values[index]));
      out_value = encode_packed_vector3_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::VECTOR4: {
      PackedVector4Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, Vector4(values[index]));
      out_value = encode_packed_vector4_array(packed);
      return true;
    }
    case JsBradgePackedArrayKind::COLOR: {
      PackedColorArray packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, Color(values[index]));
      out_value = encode_packed_color_array(packed);
      return true;
    }
    default:
      return false;
  }
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector2(const Vector2 &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR2;
  encoded.vector2.x = value.x;
  encoded.vector2.y = value.y;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector2i(const Vector2i &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR2I;
  encoded.vector2i.x = value.x;
  encoded.vector2i.y = value.y;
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

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector3i(const Vector3i &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR3I;
  encoded.vector3i.x = value.x;
  encoded.vector3i.y = value.y;
  encoded.vector3i.z = value.z;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector4(const Vector4 &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR4;
  encoded.vector4.x = value.x;
  encoded.vector4.y = value.y;
  encoded.vector4.z = value.z;
  encoded.vector4.w = value.w;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_vector4i(const Vector4i &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::VECTOR4I;
  encoded.vector4i.x = value.x;
  encoded.vector4i.y = value.y;
  encoded.vector4i.z = value.z;
  encoded.vector4i.w = value.w;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_quaternion(const Quaternion &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::QUATERNION;
  encoded.quaternion.x = value.x;
  encoded.quaternion.y = value.y;
  encoded.quaternion.z = value.z;
  encoded.quaternion.w = value.w;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_plane(const Plane &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PLANE;
  encoded.plane.normal = JsBradgeTypedVector3{value.normal.x, value.normal.y, value.normal.z};
  encoded.plane.d = value.d;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_basis(const Basis &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::BASIS;
  const Vector3 x = value.get_column(0);
  const Vector3 y = value.get_column(1);
  const Vector3 z = value.get_column(2);
  encoded.basis.x = JsBradgeTypedVector3{x.x, x.y, x.z};
  encoded.basis.y = JsBradgeTypedVector3{y.x, y.y, y.z};
  encoded.basis.z = JsBradgeTypedVector3{z.x, z.y, z.z};
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_transform2d(const Transform2D &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::TRANSFORM2D;
  encoded.transform2d.x = JsBradgeTypedVector2{value[0].x, value[0].y};
  encoded.transform2d.y = JsBradgeTypedVector2{value[1].x, value[1].y};
  const Vector2 origin = value.get_origin();
  encoded.transform2d.origin = JsBradgeTypedVector2{origin.x, origin.y};
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_transform3d(const Transform3D &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::TRANSFORM3D;
  const JsBradgeTypedValue basis_value = encode_basis(value.basis);
  encoded.transform3d.basis = basis_value.basis;
  encoded.transform3d.origin = JsBradgeTypedVector3{value.origin.x, value.origin.y, value.origin.z};
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_rect2(const Rect2 &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::RECT2;
  encoded.rect2.position = JsBradgeTypedVector2{value.position.x, value.position.y};
  encoded.rect2.size = JsBradgeTypedVector2{value.size.x, value.size.y};
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_rect2i(const Rect2i &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::RECT2I;
  encoded.rect2i.position = JsBradgeTypedVector2i{value.position.x, value.position.y};
  encoded.rect2i.size = JsBradgeTypedVector2i{value.size.x, value.size.y};
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_aabb(const AABB &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::AABB;
  encoded.aabb.position = JsBradgeTypedVector3{value.position.x, value.position.y, value.position.z};
  encoded.aabb.size = JsBradgeTypedVector3{value.size.x, value.size.y, value.size.z};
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

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_projection(const Projection &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PROJECTION;
  encoded.projection.x = JsBradgeTypedVector4{value[0].x, value[0].y, value[0].z, value[0].w};
  encoded.projection.y = JsBradgeTypedVector4{value[1].x, value[1].y, value[1].z, value[1].w};
  encoded.projection.z = JsBradgeTypedVector4{value[2].x, value[2].y, value[2].z, value[2].w};
  encoded.projection.w = JsBradgeTypedVector4{value[3].x, value[3].y, value[3].z, value[3].w};
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_rid(const RID &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::RID;
  encoded.rid_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_byte_array(const PackedByteArray &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_BYTE_ARRAY;
  encoded.packed_byte_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_int32_array(const PackedInt32Array &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_INT32_ARRAY;
  encoded.packed_int32_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_int64_array(const PackedInt64Array &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_INT64_ARRAY;
  encoded.packed_int64_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_float32_array(const PackedFloat32Array &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_FLOAT32_ARRAY;
  encoded.packed_float32_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_float64_array(const PackedFloat64Array &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_FLOAT64_ARRAY;
  encoded.packed_float64_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_string_array(const PackedStringArray &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_STRING_ARRAY;
  encoded.packed_string_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_vector2_array(const PackedVector2Array &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_VECTOR2_ARRAY;
  encoded.packed_vector2_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_vector3_array(const PackedVector3Array &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_VECTOR3_ARRAY;
  encoded.packed_vector3_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_vector4_array(const PackedVector4Array &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_VECTOR4_ARRAY;
  encoded.packed_vector4_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_packed_color_array(const PackedColorArray &value) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::PACKED_COLOR_ARRAY;
  encoded.packed_color_array_value = value;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_object(uint32_t class_id, uint64_t object_handle) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::OBJECT;
  encoded.object_class_id = class_id;
  encoded.object_handle = object_handle;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_object_pointer(
    uint32_t class_id,
    Object *object_ptr) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::OBJECT;
  encoded.object_class_id = class_id;
  encoded.object_ptr = object_ptr;
  return encoded;
}

JsBradgeTypedValue JsBradgeTypedValueCodec::encode_engine_object_pointer(
    uint32_t class_id,
    JsBradgeEngineObjectV1 engine_object_ptr) {
  JsBradgeTypedValue encoded;
  encoded.kind = JsBradgeTypedValueKind::OBJECT;
  encoded.object_class_id = class_id;
  encoded.engine_object_ptr = engine_object_ptr;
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

bool JsBradgeTypedValueCodec::decode_vector2i(const JsBradgeTypedValue &value, Vector2i &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR2I) {
    return false;
  }

  out_value = Vector2i(value.vector2i.x, value.vector2i.y);
  return true;
}

bool JsBradgeTypedValueCodec::decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR3) {
    return false;
  }

  out_value = Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
  return true;
}

bool JsBradgeTypedValueCodec::decode_vector3i(const JsBradgeTypedValue &value, Vector3i &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR3I) {
    return false;
  }

  out_value = Vector3i(value.vector3i.x, value.vector3i.y, value.vector3i.z);
  return true;
}

bool JsBradgeTypedValueCodec::decode_vector4(const JsBradgeTypedValue &value, Vector4 &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR4) {
    return false;
  }

  out_value = Vector4(value.vector4.x, value.vector4.y, value.vector4.z, value.vector4.w);
  return true;
}

bool JsBradgeTypedValueCodec::decode_vector4i(const JsBradgeTypedValue &value, Vector4i &out_value) {
  if (value.kind != JsBradgeTypedValueKind::VECTOR4I) {
    return false;
  }

  out_value = Vector4i(value.vector4i.x, value.vector4i.y, value.vector4i.z, value.vector4i.w);
  return true;
}

bool JsBradgeTypedValueCodec::decode_quaternion(const JsBradgeTypedValue &value, Quaternion &out_value) {
  if (value.kind != JsBradgeTypedValueKind::QUATERNION) {
    return false;
  }

  out_value = Quaternion(value.quaternion.x, value.quaternion.y, value.quaternion.z, value.quaternion.w);
  return true;
}

bool JsBradgeTypedValueCodec::decode_plane(const JsBradgeTypedValue &value, Plane &out_value) {
  if (value.kind != JsBradgeTypedValueKind::PLANE) {
    return false;
  }

  out_value = Plane(Vector3(value.plane.normal.x, value.plane.normal.y, value.plane.normal.z), value.plane.d);
  return true;
}

bool JsBradgeTypedValueCodec::decode_basis(const JsBradgeTypedValue &value, Basis &out_value) {
  if (value.kind != JsBradgeTypedValueKind::BASIS) {
    return false;
  }

  out_value = Basis(
      Vector3(value.basis.x.x, value.basis.x.y, value.basis.x.z),
      Vector3(value.basis.y.x, value.basis.y.y, value.basis.y.z),
      Vector3(value.basis.z.x, value.basis.z.y, value.basis.z.z));
  return true;
}

bool JsBradgeTypedValueCodec::decode_transform2d(const JsBradgeTypedValue &value, Transform2D &out_value) {
  if (value.kind != JsBradgeTypedValueKind::TRANSFORM2D) {
    return false;
  }

  out_value = Transform2D(
      Vector2(value.transform2d.x.x, value.transform2d.x.y),
      Vector2(value.transform2d.y.x, value.transform2d.y.y),
      Vector2(value.transform2d.origin.x, value.transform2d.origin.y));
  return true;
}

bool JsBradgeTypedValueCodec::decode_transform3d(const JsBradgeTypedValue &value, Transform3D &out_value) {
  if (value.kind != JsBradgeTypedValueKind::TRANSFORM3D) {
    return false;
  }

  const Basis basis(
      Vector3(value.transform3d.basis.x.x, value.transform3d.basis.x.y, value.transform3d.basis.x.z),
      Vector3(value.transform3d.basis.y.x, value.transform3d.basis.y.y, value.transform3d.basis.y.z),
      Vector3(value.transform3d.basis.z.x, value.transform3d.basis.z.y, value.transform3d.basis.z.z));
  const Vector3 origin(value.transform3d.origin.x, value.transform3d.origin.y, value.transform3d.origin.z);
  out_value = Transform3D(basis, origin);
  return true;
}

bool JsBradgeTypedValueCodec::decode_rect2(const JsBradgeTypedValue &value, Rect2 &out_value) {
  if (value.kind != JsBradgeTypedValueKind::RECT2) {
    return false;
  }

  out_value = Rect2(
      Vector2(value.rect2.position.x, value.rect2.position.y),
      Vector2(value.rect2.size.x, value.rect2.size.y));
  return true;
}

bool JsBradgeTypedValueCodec::decode_rect2i(const JsBradgeTypedValue &value, Rect2i &out_value) {
  if (value.kind != JsBradgeTypedValueKind::RECT2I) {
    return false;
  }

  out_value = Rect2i(
      Vector2i(value.rect2i.position.x, value.rect2i.position.y),
      Vector2i(value.rect2i.size.x, value.rect2i.size.y));
  return true;
}

bool JsBradgeTypedValueCodec::decode_aabb(const JsBradgeTypedValue &value, AABB &out_value) {
  if (value.kind != JsBradgeTypedValueKind::AABB) {
    return false;
  }

  out_value = AABB(
      Vector3(value.aabb.position.x, value.aabb.position.y, value.aabb.position.z),
      Vector3(value.aabb.size.x, value.aabb.size.y, value.aabb.size.z));
  return true;
}

bool JsBradgeTypedValueCodec::decode_color(const JsBradgeTypedValue &value, Color &out_value) {
  if (value.kind != JsBradgeTypedValueKind::COLOR) {
    return false;
  }

  out_value = Color(value.color.r, value.color.g, value.color.b, value.color.a);
  return true;
}

bool JsBradgeTypedValueCodec::decode_projection(const JsBradgeTypedValue &value, Projection &out_value) {
  if (value.kind != JsBradgeTypedValueKind::PROJECTION) {
    return false;
  }

  out_value = Projection(
      Vector4(value.projection.x.x, value.projection.x.y, value.projection.x.z, value.projection.x.w),
      Vector4(value.projection.y.x, value.projection.y.y, value.projection.y.z, value.projection.y.w),
      Vector4(value.projection.z.x, value.projection.z.y, value.projection.z.z, value.projection.z.w),
      Vector4(value.projection.w.x, value.projection.w.y, value.projection.w.z, value.projection.w.w));
  return true;
}

bool JsBradgeTypedValueCodec::decode_rid(const JsBradgeTypedValue &value, RID &out_value) {
  if (value.kind == JsBradgeTypedValueKind::RID) {
    out_value = value.rid_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::RID) {
    out_value = RID(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_byte_array(const JsBradgeTypedValue &value, PackedByteArray &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_BYTE_ARRAY) {
    out_value = value.packed_byte_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_BYTE_ARRAY) {
    out_value = PackedByteArray(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_int32_array(const JsBradgeTypedValue &value, PackedInt32Array &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_INT32_ARRAY) {
    out_value = value.packed_int32_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_INT32_ARRAY) {
    out_value = PackedInt32Array(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_int64_array(const JsBradgeTypedValue &value, PackedInt64Array &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_INT64_ARRAY) {
    out_value = value.packed_int64_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_INT64_ARRAY) {
    out_value = PackedInt64Array(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_float32_array(const JsBradgeTypedValue &value, PackedFloat32Array &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_FLOAT32_ARRAY) {
    out_value = value.packed_float32_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_FLOAT32_ARRAY) {
    out_value = PackedFloat32Array(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_float64_array(const JsBradgeTypedValue &value, PackedFloat64Array &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_FLOAT64_ARRAY) {
    out_value = value.packed_float64_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_FLOAT64_ARRAY) {
    out_value = PackedFloat64Array(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_string_array(const JsBradgeTypedValue &value, PackedStringArray &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_STRING_ARRAY) {
    out_value = value.packed_string_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_STRING_ARRAY) {
    out_value = PackedStringArray(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_vector2_array(const JsBradgeTypedValue &value, PackedVector2Array &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_VECTOR2_ARRAY) {
    out_value = value.packed_vector2_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_VECTOR2_ARRAY) {
    out_value = PackedVector2Array(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_vector3_array(const JsBradgeTypedValue &value, PackedVector3Array &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_VECTOR3_ARRAY) {
    out_value = value.packed_vector3_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_VECTOR3_ARRAY) {
    out_value = PackedVector3Array(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_vector4_array(const JsBradgeTypedValue &value, PackedVector4Array &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_VECTOR4_ARRAY) {
    out_value = value.packed_vector4_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_VECTOR4_ARRAY) {
    out_value = PackedVector4Array(value.variant_value);
    return true;
  }
  return false;
}

bool JsBradgeTypedValueCodec::decode_packed_color_array(const JsBradgeTypedValue &value, PackedColorArray &out_value) {
  if (value.kind == JsBradgeTypedValueKind::PACKED_COLOR_ARRAY) {
    out_value = value.packed_color_array_value;
    return true;
  }
  if (value.kind == JsBradgeTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_COLOR_ARRAY) {
    out_value = PackedColorArray(value.variant_value);
    return true;
  }
  return false;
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
    case JsBradgeTypedValueKind::VECTOR2I:
      return Vector2i(value.vector2i.x, value.vector2i.y);
    case JsBradgeTypedValueKind::VECTOR3:
      return Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
    case JsBradgeTypedValueKind::VECTOR3I:
      return Vector3i(value.vector3i.x, value.vector3i.y, value.vector3i.z);
    case JsBradgeTypedValueKind::VECTOR4:
      return Vector4(value.vector4.x, value.vector4.y, value.vector4.z, value.vector4.w);
    case JsBradgeTypedValueKind::VECTOR4I:
      return Vector4i(value.vector4i.x, value.vector4i.y, value.vector4i.z, value.vector4i.w);
    case JsBradgeTypedValueKind::QUATERNION:
      return Quaternion(value.quaternion.x, value.quaternion.y, value.quaternion.z, value.quaternion.w);
    case JsBradgeTypedValueKind::PLANE:
      return Plane(Vector3(value.plane.normal.x, value.plane.normal.y, value.plane.normal.z), value.plane.d);
    case JsBradgeTypedValueKind::BASIS:
      return Basis(
          Vector3(value.basis.x.x, value.basis.x.y, value.basis.x.z),
          Vector3(value.basis.y.x, value.basis.y.y, value.basis.y.z),
          Vector3(value.basis.z.x, value.basis.z.y, value.basis.z.z));
    case JsBradgeTypedValueKind::TRANSFORM2D:
      return Transform2D(
          Vector2(value.transform2d.x.x, value.transform2d.x.y),
          Vector2(value.transform2d.y.x, value.transform2d.y.y),
          Vector2(value.transform2d.origin.x, value.transform2d.origin.y));
    case JsBradgeTypedValueKind::TRANSFORM3D:
      return Transform3D(
          Basis(
              Vector3(value.transform3d.basis.x.x, value.transform3d.basis.x.y, value.transform3d.basis.x.z),
              Vector3(value.transform3d.basis.y.x, value.transform3d.basis.y.y, value.transform3d.basis.y.z),
              Vector3(value.transform3d.basis.z.x, value.transform3d.basis.z.y, value.transform3d.basis.z.z)),
          Vector3(value.transform3d.origin.x, value.transform3d.origin.y, value.transform3d.origin.z));
    case JsBradgeTypedValueKind::RECT2:
      return Rect2(
          Vector2(value.rect2.position.x, value.rect2.position.y),
          Vector2(value.rect2.size.x, value.rect2.size.y));
    case JsBradgeTypedValueKind::RECT2I:
      return Rect2i(
          Vector2i(value.rect2i.position.x, value.rect2i.position.y),
          Vector2i(value.rect2i.size.x, value.rect2i.size.y));
    case JsBradgeTypedValueKind::AABB:
      return AABB(
          Vector3(value.aabb.position.x, value.aabb.position.y, value.aabb.position.z),
          Vector3(value.aabb.size.x, value.aabb.size.y, value.aabb.size.z));
    case JsBradgeTypedValueKind::COLOR:
      return Color(value.color.r, value.color.g, value.color.b, value.color.a);
    case JsBradgeTypedValueKind::PROJECTION:
      return Projection(
          Vector4(value.projection.x.x, value.projection.x.y, value.projection.x.z, value.projection.x.w),
          Vector4(value.projection.y.x, value.projection.y.y, value.projection.y.z, value.projection.y.w),
          Vector4(value.projection.z.x, value.projection.z.y, value.projection.z.z, value.projection.z.w),
          Vector4(value.projection.w.x, value.projection.w.y, value.projection.w.z, value.projection.w.w));
    case JsBradgeTypedValueKind::RID:
      return Variant(value.rid_value);
    case JsBradgeTypedValueKind::PACKED_BYTE_ARRAY:
      return Variant(value.packed_byte_array_value);
    case JsBradgeTypedValueKind::PACKED_INT32_ARRAY:
      return Variant(value.packed_int32_array_value);
    case JsBradgeTypedValueKind::PACKED_INT64_ARRAY:
      return Variant(value.packed_int64_array_value);
    case JsBradgeTypedValueKind::PACKED_FLOAT32_ARRAY:
      return Variant(value.packed_float32_array_value);
    case JsBradgeTypedValueKind::PACKED_FLOAT64_ARRAY:
      return Variant(value.packed_float64_array_value);
    case JsBradgeTypedValueKind::PACKED_STRING_ARRAY:
      return Variant(value.packed_string_array_value);
    case JsBradgeTypedValueKind::PACKED_VECTOR2_ARRAY:
      return Variant(value.packed_vector2_array_value);
    case JsBradgeTypedValueKind::PACKED_VECTOR3_ARRAY:
      return Variant(value.packed_vector3_array_value);
    case JsBradgeTypedValueKind::PACKED_VECTOR4_ARRAY:
      return Variant(value.packed_vector4_array_value);
    case JsBradgeTypedValueKind::PACKED_COLOR_ARRAY:
      return Variant(value.packed_color_array_value);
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
    case Variant::VECTOR2I:
      out_value = encode_vector2i(Vector2i(value));
      return true;
    case Variant::VECTOR3:
      out_value = encode_vector3(Vector3(value));
      return true;
    case Variant::VECTOR3I:
      out_value = encode_vector3i(Vector3i(value));
      return true;
    case Variant::VECTOR4:
      out_value = encode_vector4(Vector4(value));
      return true;
    case Variant::VECTOR4I:
      out_value = encode_vector4i(Vector4i(value));
      return true;
    case Variant::QUATERNION:
      out_value = encode_quaternion(Quaternion(value));
      return true;
    case Variant::PLANE:
      out_value = encode_plane(Plane(value));
      return true;
    case Variant::BASIS:
      out_value = encode_basis(Basis(value));
      return true;
    case Variant::TRANSFORM2D:
      out_value = encode_transform2d(Transform2D(value));
      return true;
    case Variant::TRANSFORM3D:
      out_value = encode_transform3d(Transform3D(value));
      return true;
    case Variant::RECT2:
      out_value = encode_rect2(Rect2(value));
      return true;
    case Variant::RECT2I:
      out_value = encode_rect2i(Rect2i(value));
      return true;
    case Variant::AABB:
      out_value = encode_aabb(AABB(value));
      return true;
    case Variant::COLOR:
      out_value = encode_color(Color(value));
      return true;
    case Variant::PROJECTION:
      out_value = encode_projection(Projection(value));
      return true;
    case Variant::RID:
      out_value = encode_rid(RID(value));
      return true;
    case Variant::PACKED_BYTE_ARRAY:
      out_value = encode_packed_byte_array(PackedByteArray(value));
      return true;
    case Variant::PACKED_INT32_ARRAY:
      out_value = encode_packed_int32_array(PackedInt32Array(value));
      return true;
    case Variant::PACKED_INT64_ARRAY:
      out_value = encode_packed_int64_array(PackedInt64Array(value));
      return true;
    case Variant::PACKED_FLOAT32_ARRAY:
      out_value = encode_packed_float32_array(PackedFloat32Array(value));
      return true;
    case Variant::PACKED_FLOAT64_ARRAY:
      out_value = encode_packed_float64_array(PackedFloat64Array(value));
      return true;
    case Variant::PACKED_STRING_ARRAY:
      out_value = encode_packed_string_array(PackedStringArray(value));
      return true;
    case Variant::PACKED_VECTOR2_ARRAY:
      out_value = encode_packed_vector2_array(PackedVector2Array(value));
      return true;
    case Variant::PACKED_VECTOR3_ARRAY:
      out_value = encode_packed_vector3_array(PackedVector3Array(value));
      return true;
    case Variant::PACKED_VECTOR4_ARRAY:
      out_value = encode_packed_vector4_array(PackedVector4Array(value));
      return true;
    case Variant::PACKED_COLOR_ARRAY:
      out_value = encode_packed_color_array(PackedColorArray(value));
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
