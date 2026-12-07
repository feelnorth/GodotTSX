#include "godottsx_typed_value_codec.h"

namespace godot {

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Vector2 &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::VECTOR2;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Vector2i &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::VECTOR2I;
  encoded.integer_components[0] = value.x;
  encoded.integer_components[1] = value.y;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Vector3 &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::VECTOR3;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  encoded.real_components[2] = value.z;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Vector3i &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::VECTOR3I;
  encoded.integer_components[0] = value.x;
  encoded.integer_components[1] = value.y;
  encoded.integer_components[2] = value.z;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Vector4 &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::VECTOR4;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  encoded.real_components[2] = value.z;
  encoded.real_components[3] = value.w;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Vector4i &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::VECTOR4I;
  encoded.integer_components[0] = value.x;
  encoded.integer_components[1] = value.y;
  encoded.integer_components[2] = value.z;
  encoded.integer_components[3] = value.w;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Quaternion &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::QUATERNION;
  encoded.real_components[0] = value.x;
  encoded.real_components[1] = value.y;
  encoded.real_components[2] = value.z;
  encoded.real_components[3] = value.w;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Plane &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::PLANE;
  encoded.real_components[0] = value.normal.x;
  encoded.real_components[1] = value.normal.y;
  encoded.real_components[2] = value.normal.z;
  encoded.real_components[3] = value.d;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Basis &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::BASIS;
  for (int column = 0; column < 3; column += 1) {
    const Vector3 component = value.get_column(column);
    encoded.real_components[column * 3] = component.x;
    encoded.real_components[column * 3 + 1] = component.y;
    encoded.real_components[column * 3 + 2] = component.z;
  }
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Transform2D &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::TRANSFORM2D;
  encoded.real_components[0] = value[0].x;
  encoded.real_components[1] = value[0].y;
  encoded.real_components[2] = value[1].x;
  encoded.real_components[3] = value[1].y;
  encoded.real_components[4] = value.get_origin().x;
  encoded.real_components[5] = value.get_origin().y;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Transform3D &value) {
  GodotTSXTypedFlatValue encoded = encode(value.basis);
  encoded.kind = GodotTSXTypedFlatValueKind::TRANSFORM3D;
  encoded.real_components[9] = value.origin.x;
  encoded.real_components[10] = value.origin.y;
  encoded.real_components[11] = value.origin.z;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Rect2 &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::RECT2;
  encoded.real_components[0] = value.position.x;
  encoded.real_components[1] = value.position.y;
  encoded.real_components[2] = value.size.x;
  encoded.real_components[3] = value.size.y;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Rect2i &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::RECT2I;
  encoded.integer_components[0] = value.position.x;
  encoded.integer_components[1] = value.position.y;
  encoded.integer_components[2] = value.size.x;
  encoded.integer_components[3] = value.size.y;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const AABB &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::AABB;
  encoded.real_components[0] = value.position.x;
  encoded.real_components[1] = value.position.y;
  encoded.real_components[2] = value.position.z;
  encoded.real_components[3] = value.size.x;
  encoded.real_components[4] = value.size.y;
  encoded.real_components[5] = value.size.z;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Color &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::COLOR;
  encoded.real_components[0] = value.r;
  encoded.real_components[1] = value.g;
  encoded.real_components[2] = value.b;
  encoded.real_components[3] = value.a;
  return encoded;
}

GodotTSXTypedFlatValue GodotTSXTypedFlatValueCodec::encode(const Projection &value) {
  GodotTSXTypedFlatValue encoded;
  encoded.kind = GodotTSXTypedFlatValueKind::PROJECTION;
  for (int column = 0; column < 4; column += 1) {
    encoded.real_components[column * 4] = value[column].x;
    encoded.real_components[column * 4 + 1] = value[column].y;
    encoded.real_components[column * 4 + 2] = value[column].z;
    encoded.real_components[column * 4 + 3] = value[column].w;
  }
  return encoded;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Vector2 &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::VECTOR2) return false;
  out_value = Vector2(value.real_components[0], value.real_components[1]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Vector2i &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::VECTOR2I) return false;
  out_value = Vector2i(value.integer_components[0], value.integer_components[1]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Vector3 &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::VECTOR3) return false;
  out_value = Vector3(value.real_components[0], value.real_components[1], value.real_components[2]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Vector3i &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::VECTOR3I) return false;
  out_value = Vector3i(value.integer_components[0], value.integer_components[1], value.integer_components[2]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Vector4 &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::VECTOR4) return false;
  out_value = Vector4(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Vector4i &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::VECTOR4I) return false;
  out_value = Vector4i(value.integer_components[0], value.integer_components[1], value.integer_components[2], value.integer_components[3]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Quaternion &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::QUATERNION) return false;
  out_value = Quaternion(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Plane &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::PLANE) return false;
  out_value = Plane(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      value.real_components[3]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Basis &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::BASIS) return false;
  out_value = Basis(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      Vector3(value.real_components[3], value.real_components[4], value.real_components[5]),
      Vector3(value.real_components[6], value.real_components[7], value.real_components[8]));
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Transform2D &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::TRANSFORM2D) return false;
  out_value = Transform2D(
      Vector2(value.real_components[0], value.real_components[1]),
      Vector2(value.real_components[2], value.real_components[3]),
      Vector2(value.real_components[4], value.real_components[5]));
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Transform3D &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::TRANSFORM3D) return false;
  const Basis basis(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      Vector3(value.real_components[3], value.real_components[4], value.real_components[5]),
      Vector3(value.real_components[6], value.real_components[7], value.real_components[8]));
  out_value = Transform3D(
      basis,
      Vector3(value.real_components[9], value.real_components[10], value.real_components[11]));
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Rect2 &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::RECT2) return false;
  out_value = Rect2(
      Vector2(value.real_components[0], value.real_components[1]),
      Vector2(value.real_components[2], value.real_components[3]));
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Rect2i &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::RECT2I) return false;
  out_value = Rect2i(
      Vector2i(value.integer_components[0], value.integer_components[1]),
      Vector2i(value.integer_components[2], value.integer_components[3]));
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, AABB &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::AABB) return false;
  out_value = AABB(
      Vector3(value.real_components[0], value.real_components[1], value.real_components[2]),
      Vector3(value.real_components[3], value.real_components[4], value.real_components[5]));
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Color &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::COLOR) return false;
  out_value = Color(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]);
  return true;
}

bool GodotTSXTypedFlatValueCodec::decode(const GodotTSXTypedFlatValue &value, Projection &out_value) {
  if (value.kind != GodotTSXTypedFlatValueKind::PROJECTION) return false;
  out_value = Projection(
      Vector4(value.real_components[0], value.real_components[1], value.real_components[2], value.real_components[3]),
      Vector4(value.real_components[4], value.real_components[5], value.real_components[6], value.real_components[7]),
      Vector4(value.real_components[8], value.real_components[9], value.real_components[10], value.real_components[11]),
      Vector4(value.real_components[12], value.real_components[13], value.real_components[14], value.real_components[15]));
  return true;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_bool(bool value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::BOOL;
  encoded.bool_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_int(int64_t value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::INT;
  encoded.int_value = value;
  encoded.float_value = double(value);
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_float(double value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::FLOAT;
  encoded.float_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_string(const String &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::STRING;
  encoded.string_value = value;
  return encoded;
}

bool GodotTSXTypedValueCodec::encode_packed_array_snapshot(
    GodotTSXPackedArrayKind kind,
    const Array &values,
    GodotTSXTypedValue &out_value) {
  Variant::Type element_type = Variant::NIL;
  switch (kind) {
    case GodotTSXPackedArrayKind::BYTE:
    case GodotTSXPackedArrayKind::INT32:
    case GodotTSXPackedArrayKind::INT64:
      element_type = Variant::INT;
      break;
    case GodotTSXPackedArrayKind::FLOAT32:
    case GodotTSXPackedArrayKind::FLOAT64:
      element_type = Variant::FLOAT;
      break;
    case GodotTSXPackedArrayKind::STRING:
      element_type = Variant::STRING;
      break;
    case GodotTSXPackedArrayKind::VECTOR2:
      element_type = Variant::VECTOR2;
      break;
    case GodotTSXPackedArrayKind::VECTOR3:
      element_type = Variant::VECTOR3;
      break;
    case GodotTSXPackedArrayKind::VECTOR4:
      element_type = Variant::VECTOR4;
      break;
    case GodotTSXPackedArrayKind::COLOR:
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
    case GodotTSXPackedArrayKind::BYTE: {
      PackedByteArray packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, uint8_t(int64_t(values[index])));
      out_value = encode_packed_byte_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::INT32: {
      PackedInt32Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, int32_t(int64_t(values[index])));
      out_value = encode_packed_int32_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::INT64: {
      PackedInt64Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, int64_t(values[index]));
      out_value = encode_packed_int64_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::FLOAT32: {
      PackedFloat32Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, float(double(values[index])));
      out_value = encode_packed_float32_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::FLOAT64: {
      PackedFloat64Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, double(values[index]));
      out_value = encode_packed_float64_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::STRING: {
      PackedStringArray packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, String(values[index]));
      out_value = encode_packed_string_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::VECTOR2: {
      PackedVector2Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, Vector2(values[index]));
      out_value = encode_packed_vector2_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::VECTOR3: {
      PackedVector3Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, Vector3(values[index]));
      out_value = encode_packed_vector3_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::VECTOR4: {
      PackedVector4Array packed;
      packed.resize(values.size());
      for (int64_t index = 0; index < values.size(); index += 1) packed.set(index, Vector4(values[index]));
      out_value = encode_packed_vector4_array(packed);
      return true;
    }
    case GodotTSXPackedArrayKind::COLOR: {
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

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_vector2(const Vector2 &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::VECTOR2;
  encoded.vector2.x = value.x;
  encoded.vector2.y = value.y;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_vector2i(const Vector2i &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::VECTOR2I;
  encoded.vector2i.x = value.x;
  encoded.vector2i.y = value.y;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_vector3(const Vector3 &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::VECTOR3;
  encoded.vector3.x = value.x;
  encoded.vector3.y = value.y;
  encoded.vector3.z = value.z;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_vector3i(const Vector3i &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::VECTOR3I;
  encoded.vector3i.x = value.x;
  encoded.vector3i.y = value.y;
  encoded.vector3i.z = value.z;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_vector4(const Vector4 &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::VECTOR4;
  encoded.vector4.x = value.x;
  encoded.vector4.y = value.y;
  encoded.vector4.z = value.z;
  encoded.vector4.w = value.w;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_vector4i(const Vector4i &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::VECTOR4I;
  encoded.vector4i.x = value.x;
  encoded.vector4i.y = value.y;
  encoded.vector4i.z = value.z;
  encoded.vector4i.w = value.w;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_quaternion(const Quaternion &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::QUATERNION;
  encoded.quaternion.x = value.x;
  encoded.quaternion.y = value.y;
  encoded.quaternion.z = value.z;
  encoded.quaternion.w = value.w;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_plane(const Plane &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PLANE;
  encoded.plane.normal = GodotTSXTypedVector3{value.normal.x, value.normal.y, value.normal.z};
  encoded.plane.d = value.d;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_basis(const Basis &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::BASIS;
  const Vector3 x = value.get_column(0);
  const Vector3 y = value.get_column(1);
  const Vector3 z = value.get_column(2);
  encoded.basis.x = GodotTSXTypedVector3{x.x, x.y, x.z};
  encoded.basis.y = GodotTSXTypedVector3{y.x, y.y, y.z};
  encoded.basis.z = GodotTSXTypedVector3{z.x, z.y, z.z};
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_transform2d(const Transform2D &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::TRANSFORM2D;
  encoded.transform2d.x = GodotTSXTypedVector2{value[0].x, value[0].y};
  encoded.transform2d.y = GodotTSXTypedVector2{value[1].x, value[1].y};
  const Vector2 origin = value.get_origin();
  encoded.transform2d.origin = GodotTSXTypedVector2{origin.x, origin.y};
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_transform3d(const Transform3D &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::TRANSFORM3D;
  const GodotTSXTypedValue basis_value = encode_basis(value.basis);
  encoded.transform3d.basis = basis_value.basis;
  encoded.transform3d.origin = GodotTSXTypedVector3{value.origin.x, value.origin.y, value.origin.z};
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_rect2(const Rect2 &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::RECT2;
  encoded.rect2.position = GodotTSXTypedVector2{value.position.x, value.position.y};
  encoded.rect2.size = GodotTSXTypedVector2{value.size.x, value.size.y};
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_rect2i(const Rect2i &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::RECT2I;
  encoded.rect2i.position = GodotTSXTypedVector2i{value.position.x, value.position.y};
  encoded.rect2i.size = GodotTSXTypedVector2i{value.size.x, value.size.y};
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_aabb(const AABB &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::AABB;
  encoded.aabb.position = GodotTSXTypedVector3{value.position.x, value.position.y, value.position.z};
  encoded.aabb.size = GodotTSXTypedVector3{value.size.x, value.size.y, value.size.z};
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_color(const Color &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::COLOR;
  encoded.color.r = value.r;
  encoded.color.g = value.g;
  encoded.color.b = value.b;
  encoded.color.a = value.a;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_projection(const Projection &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PROJECTION;
  encoded.projection.x = GodotTSXTypedVector4{value[0].x, value[0].y, value[0].z, value[0].w};
  encoded.projection.y = GodotTSXTypedVector4{value[1].x, value[1].y, value[1].z, value[1].w};
  encoded.projection.z = GodotTSXTypedVector4{value[2].x, value[2].y, value[2].z, value[2].w};
  encoded.projection.w = GodotTSXTypedVector4{value[3].x, value[3].y, value[3].z, value[3].w};
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_rid(const RID &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::RID;
  encoded.rid_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_byte_array(const PackedByteArray &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_BYTE_ARRAY;
  encoded.packed_byte_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_int32_array(const PackedInt32Array &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_INT32_ARRAY;
  encoded.packed_int32_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_int64_array(const PackedInt64Array &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_INT64_ARRAY;
  encoded.packed_int64_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_float32_array(const PackedFloat32Array &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_FLOAT32_ARRAY;
  encoded.packed_float32_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_float64_array(const PackedFloat64Array &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_FLOAT64_ARRAY;
  encoded.packed_float64_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_string_array(const PackedStringArray &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_STRING_ARRAY;
  encoded.packed_string_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_vector2_array(const PackedVector2Array &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_VECTOR2_ARRAY;
  encoded.packed_vector2_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_vector3_array(const PackedVector3Array &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_VECTOR3_ARRAY;
  encoded.packed_vector3_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_vector4_array(const PackedVector4Array &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_VECTOR4_ARRAY;
  encoded.packed_vector4_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_packed_color_array(const PackedColorArray &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::PACKED_COLOR_ARRAY;
  encoded.packed_color_array_value = value;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_object(uint32_t class_id, uint64_t object_handle) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::OBJECT;
  encoded.object_class_id = class_id;
  encoded.object_handle = object_handle;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_object_pointer(
    uint32_t class_id,
    Object *object_ptr) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::OBJECT;
  encoded.object_class_id = class_id;
  encoded.object_ptr = object_ptr;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_engine_object_pointer(
    uint32_t class_id,
    GodotTSXEngineObjectV1 engine_object_ptr) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::OBJECT;
  encoded.object_class_id = class_id;
  encoded.engine_object_ptr = engine_object_ptr;
  return encoded;
}

GodotTSXTypedValue GodotTSXTypedValueCodec::encode_variant(const Variant &value) {
  GodotTSXTypedValue encoded;
  encoded.kind = GodotTSXTypedValueKind::VARIANT;
  encoded.variant_value = value;
  return encoded;
}

bool GodotTSXTypedValueCodec::decode_bool(const GodotTSXTypedValue &value, bool &out_value) {
  if (value.kind != GodotTSXTypedValueKind::BOOL) {
    return false;
  }

  out_value = value.bool_value;
  return true;
}

bool GodotTSXTypedValueCodec::decode_int(const GodotTSXTypedValue &value, int64_t &out_value) {
  if (value.kind != GodotTSXTypedValueKind::INT) {
    return false;
  }

  out_value = value.int_value;
  return true;
}

bool GodotTSXTypedValueCodec::decode_float(const GodotTSXTypedValue &value, double &out_value) {
  if (value.kind == GodotTSXTypedValueKind::FLOAT) {
    out_value = value.float_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::INT) {
    out_value = double(value.int_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_string(const GodotTSXTypedValue &value, String &out_value) {
  if (value.kind != GodotTSXTypedValueKind::STRING) {
    return false;
  }

  out_value = value.string_value;
  return true;
}

bool GodotTSXTypedValueCodec::decode_vector2(const GodotTSXTypedValue &value, Vector2 &out_value) {
  if (value.kind != GodotTSXTypedValueKind::VECTOR2) {
    return false;
  }

  out_value = Vector2(value.vector2.x, value.vector2.y);
  return true;
}

bool GodotTSXTypedValueCodec::decode_vector2i(const GodotTSXTypedValue &value, Vector2i &out_value) {
  if (value.kind != GodotTSXTypedValueKind::VECTOR2I) {
    return false;
  }

  out_value = Vector2i(value.vector2i.x, value.vector2i.y);
  return true;
}

bool GodotTSXTypedValueCodec::decode_vector3(const GodotTSXTypedValue &value, Vector3 &out_value) {
  if (value.kind != GodotTSXTypedValueKind::VECTOR3) {
    return false;
  }

  out_value = Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
  return true;
}

bool GodotTSXTypedValueCodec::decode_vector3i(const GodotTSXTypedValue &value, Vector3i &out_value) {
  if (value.kind != GodotTSXTypedValueKind::VECTOR3I) {
    return false;
  }

  out_value = Vector3i(value.vector3i.x, value.vector3i.y, value.vector3i.z);
  return true;
}

bool GodotTSXTypedValueCodec::decode_vector4(const GodotTSXTypedValue &value, Vector4 &out_value) {
  if (value.kind != GodotTSXTypedValueKind::VECTOR4) {
    return false;
  }

  out_value = Vector4(value.vector4.x, value.vector4.y, value.vector4.z, value.vector4.w);
  return true;
}

bool GodotTSXTypedValueCodec::decode_vector4i(const GodotTSXTypedValue &value, Vector4i &out_value) {
  if (value.kind != GodotTSXTypedValueKind::VECTOR4I) {
    return false;
  }

  out_value = Vector4i(value.vector4i.x, value.vector4i.y, value.vector4i.z, value.vector4i.w);
  return true;
}

bool GodotTSXTypedValueCodec::decode_quaternion(const GodotTSXTypedValue &value, Quaternion &out_value) {
  if (value.kind != GodotTSXTypedValueKind::QUATERNION) {
    return false;
  }

  out_value = Quaternion(value.quaternion.x, value.quaternion.y, value.quaternion.z, value.quaternion.w);
  return true;
}

bool GodotTSXTypedValueCodec::decode_plane(const GodotTSXTypedValue &value, Plane &out_value) {
  if (value.kind != GodotTSXTypedValueKind::PLANE) {
    return false;
  }

  out_value = Plane(Vector3(value.plane.normal.x, value.plane.normal.y, value.plane.normal.z), value.plane.d);
  return true;
}

bool GodotTSXTypedValueCodec::decode_basis(const GodotTSXTypedValue &value, Basis &out_value) {
  if (value.kind != GodotTSXTypedValueKind::BASIS) {
    return false;
  }

  out_value = Basis(
      Vector3(value.basis.x.x, value.basis.x.y, value.basis.x.z),
      Vector3(value.basis.y.x, value.basis.y.y, value.basis.y.z),
      Vector3(value.basis.z.x, value.basis.z.y, value.basis.z.z));
  return true;
}

bool GodotTSXTypedValueCodec::decode_transform2d(const GodotTSXTypedValue &value, Transform2D &out_value) {
  if (value.kind != GodotTSXTypedValueKind::TRANSFORM2D) {
    return false;
  }

  out_value = Transform2D(
      Vector2(value.transform2d.x.x, value.transform2d.x.y),
      Vector2(value.transform2d.y.x, value.transform2d.y.y),
      Vector2(value.transform2d.origin.x, value.transform2d.origin.y));
  return true;
}

bool GodotTSXTypedValueCodec::decode_transform3d(const GodotTSXTypedValue &value, Transform3D &out_value) {
  if (value.kind != GodotTSXTypedValueKind::TRANSFORM3D) {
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

bool GodotTSXTypedValueCodec::decode_rect2(const GodotTSXTypedValue &value, Rect2 &out_value) {
  if (value.kind != GodotTSXTypedValueKind::RECT2) {
    return false;
  }

  out_value = Rect2(
      Vector2(value.rect2.position.x, value.rect2.position.y),
      Vector2(value.rect2.size.x, value.rect2.size.y));
  return true;
}

bool GodotTSXTypedValueCodec::decode_rect2i(const GodotTSXTypedValue &value, Rect2i &out_value) {
  if (value.kind != GodotTSXTypedValueKind::RECT2I) {
    return false;
  }

  out_value = Rect2i(
      Vector2i(value.rect2i.position.x, value.rect2i.position.y),
      Vector2i(value.rect2i.size.x, value.rect2i.size.y));
  return true;
}

bool GodotTSXTypedValueCodec::decode_aabb(const GodotTSXTypedValue &value, AABB &out_value) {
  if (value.kind != GodotTSXTypedValueKind::AABB) {
    return false;
  }

  out_value = AABB(
      Vector3(value.aabb.position.x, value.aabb.position.y, value.aabb.position.z),
      Vector3(value.aabb.size.x, value.aabb.size.y, value.aabb.size.z));
  return true;
}

bool GodotTSXTypedValueCodec::decode_color(const GodotTSXTypedValue &value, Color &out_value) {
  if (value.kind != GodotTSXTypedValueKind::COLOR) {
    return false;
  }

  out_value = Color(value.color.r, value.color.g, value.color.b, value.color.a);
  return true;
}

bool GodotTSXTypedValueCodec::decode_projection(const GodotTSXTypedValue &value, Projection &out_value) {
  if (value.kind != GodotTSXTypedValueKind::PROJECTION) {
    return false;
  }

  out_value = Projection(
      Vector4(value.projection.x.x, value.projection.x.y, value.projection.x.z, value.projection.x.w),
      Vector4(value.projection.y.x, value.projection.y.y, value.projection.y.z, value.projection.y.w),
      Vector4(value.projection.z.x, value.projection.z.y, value.projection.z.z, value.projection.z.w),
      Vector4(value.projection.w.x, value.projection.w.y, value.projection.w.z, value.projection.w.w));
  return true;
}

bool GodotTSXTypedValueCodec::decode_rid(const GodotTSXTypedValue &value, RID &out_value) {
  if (value.kind == GodotTSXTypedValueKind::RID) {
    out_value = value.rid_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::RID) {
    out_value = RID(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_byte_array(const GodotTSXTypedValue &value, PackedByteArray &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_BYTE_ARRAY) {
    out_value = value.packed_byte_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_BYTE_ARRAY) {
    out_value = PackedByteArray(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_int32_array(const GodotTSXTypedValue &value, PackedInt32Array &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_INT32_ARRAY) {
    out_value = value.packed_int32_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_INT32_ARRAY) {
    out_value = PackedInt32Array(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_int64_array(const GodotTSXTypedValue &value, PackedInt64Array &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_INT64_ARRAY) {
    out_value = value.packed_int64_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_INT64_ARRAY) {
    out_value = PackedInt64Array(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_float32_array(const GodotTSXTypedValue &value, PackedFloat32Array &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_FLOAT32_ARRAY) {
    out_value = value.packed_float32_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_FLOAT32_ARRAY) {
    out_value = PackedFloat32Array(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_float64_array(const GodotTSXTypedValue &value, PackedFloat64Array &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_FLOAT64_ARRAY) {
    out_value = value.packed_float64_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_FLOAT64_ARRAY) {
    out_value = PackedFloat64Array(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_string_array(const GodotTSXTypedValue &value, PackedStringArray &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_STRING_ARRAY) {
    out_value = value.packed_string_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_STRING_ARRAY) {
    out_value = PackedStringArray(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_vector2_array(const GodotTSXTypedValue &value, PackedVector2Array &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_VECTOR2_ARRAY) {
    out_value = value.packed_vector2_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_VECTOR2_ARRAY) {
    out_value = PackedVector2Array(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_vector3_array(const GodotTSXTypedValue &value, PackedVector3Array &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_VECTOR3_ARRAY) {
    out_value = value.packed_vector3_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_VECTOR3_ARRAY) {
    out_value = PackedVector3Array(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_vector4_array(const GodotTSXTypedValue &value, PackedVector4Array &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_VECTOR4_ARRAY) {
    out_value = value.packed_vector4_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_VECTOR4_ARRAY) {
    out_value = PackedVector4Array(value.variant_value);
    return true;
  }
  return false;
}

bool GodotTSXTypedValueCodec::decode_packed_color_array(const GodotTSXTypedValue &value, PackedColorArray &out_value) {
  if (value.kind == GodotTSXTypedValueKind::PACKED_COLOR_ARRAY) {
    out_value = value.packed_color_array_value;
    return true;
  }
  if (value.kind == GodotTSXTypedValueKind::VARIANT && value.variant_value.get_type() == Variant::PACKED_COLOR_ARRAY) {
    out_value = PackedColorArray(value.variant_value);
    return true;
  }
  return false;
}

Variant GodotTSXTypedValueCodec::to_variant(const GodotTSXTypedValue &value) {
  switch (value.kind) {
    case GodotTSXTypedValueKind::BOOL:
      return Variant(value.bool_value);
    case GodotTSXTypedValueKind::INT:
      return Variant(value.int_value);
    case GodotTSXTypedValueKind::FLOAT:
      return Variant(value.float_value);
    case GodotTSXTypedValueKind::STRING:
      return Variant(value.string_value);
    case GodotTSXTypedValueKind::VECTOR2:
      return Vector2(value.vector2.x, value.vector2.y);
    case GodotTSXTypedValueKind::VECTOR2I:
      return Vector2i(value.vector2i.x, value.vector2i.y);
    case GodotTSXTypedValueKind::VECTOR3:
      return Vector3(value.vector3.x, value.vector3.y, value.vector3.z);
    case GodotTSXTypedValueKind::VECTOR3I:
      return Vector3i(value.vector3i.x, value.vector3i.y, value.vector3i.z);
    case GodotTSXTypedValueKind::VECTOR4:
      return Vector4(value.vector4.x, value.vector4.y, value.vector4.z, value.vector4.w);
    case GodotTSXTypedValueKind::VECTOR4I:
      return Vector4i(value.vector4i.x, value.vector4i.y, value.vector4i.z, value.vector4i.w);
    case GodotTSXTypedValueKind::QUATERNION:
      return Quaternion(value.quaternion.x, value.quaternion.y, value.quaternion.z, value.quaternion.w);
    case GodotTSXTypedValueKind::PLANE:
      return Plane(Vector3(value.plane.normal.x, value.plane.normal.y, value.plane.normal.z), value.plane.d);
    case GodotTSXTypedValueKind::BASIS:
      return Basis(
          Vector3(value.basis.x.x, value.basis.x.y, value.basis.x.z),
          Vector3(value.basis.y.x, value.basis.y.y, value.basis.y.z),
          Vector3(value.basis.z.x, value.basis.z.y, value.basis.z.z));
    case GodotTSXTypedValueKind::TRANSFORM2D:
      return Transform2D(
          Vector2(value.transform2d.x.x, value.transform2d.x.y),
          Vector2(value.transform2d.y.x, value.transform2d.y.y),
          Vector2(value.transform2d.origin.x, value.transform2d.origin.y));
    case GodotTSXTypedValueKind::TRANSFORM3D:
      return Transform3D(
          Basis(
              Vector3(value.transform3d.basis.x.x, value.transform3d.basis.x.y, value.transform3d.basis.x.z),
              Vector3(value.transform3d.basis.y.x, value.transform3d.basis.y.y, value.transform3d.basis.y.z),
              Vector3(value.transform3d.basis.z.x, value.transform3d.basis.z.y, value.transform3d.basis.z.z)),
          Vector3(value.transform3d.origin.x, value.transform3d.origin.y, value.transform3d.origin.z));
    case GodotTSXTypedValueKind::RECT2:
      return Rect2(
          Vector2(value.rect2.position.x, value.rect2.position.y),
          Vector2(value.rect2.size.x, value.rect2.size.y));
    case GodotTSXTypedValueKind::RECT2I:
      return Rect2i(
          Vector2i(value.rect2i.position.x, value.rect2i.position.y),
          Vector2i(value.rect2i.size.x, value.rect2i.size.y));
    case GodotTSXTypedValueKind::AABB:
      return AABB(
          Vector3(value.aabb.position.x, value.aabb.position.y, value.aabb.position.z),
          Vector3(value.aabb.size.x, value.aabb.size.y, value.aabb.size.z));
    case GodotTSXTypedValueKind::COLOR:
      return Color(value.color.r, value.color.g, value.color.b, value.color.a);
    case GodotTSXTypedValueKind::PROJECTION:
      return Projection(
          Vector4(value.projection.x.x, value.projection.x.y, value.projection.x.z, value.projection.x.w),
          Vector4(value.projection.y.x, value.projection.y.y, value.projection.y.z, value.projection.y.w),
          Vector4(value.projection.z.x, value.projection.z.y, value.projection.z.z, value.projection.z.w),
          Vector4(value.projection.w.x, value.projection.w.y, value.projection.w.z, value.projection.w.w));
    case GodotTSXTypedValueKind::RID:
      return Variant(value.rid_value);
    case GodotTSXTypedValueKind::PACKED_BYTE_ARRAY:
      return Variant(value.packed_byte_array_value);
    case GodotTSXTypedValueKind::PACKED_INT32_ARRAY:
      return Variant(value.packed_int32_array_value);
    case GodotTSXTypedValueKind::PACKED_INT64_ARRAY:
      return Variant(value.packed_int64_array_value);
    case GodotTSXTypedValueKind::PACKED_FLOAT32_ARRAY:
      return Variant(value.packed_float32_array_value);
    case GodotTSXTypedValueKind::PACKED_FLOAT64_ARRAY:
      return Variant(value.packed_float64_array_value);
    case GodotTSXTypedValueKind::PACKED_STRING_ARRAY:
      return Variant(value.packed_string_array_value);
    case GodotTSXTypedValueKind::PACKED_VECTOR2_ARRAY:
      return Variant(value.packed_vector2_array_value);
    case GodotTSXTypedValueKind::PACKED_VECTOR3_ARRAY:
      return Variant(value.packed_vector3_array_value);
    case GodotTSXTypedValueKind::PACKED_VECTOR4_ARRAY:
      return Variant(value.packed_vector4_array_value);
    case GodotTSXTypedValueKind::PACKED_COLOR_ARRAY:
      return Variant(value.packed_color_array_value);
    case GodotTSXTypedValueKind::VARIANT:
      return value.variant_value;
    case GodotTSXTypedValueKind::OBJECT:
    case GodotTSXTypedValueKind::NIL:
    default:
      return Variant();
  }
}

bool GodotTSXTypedValueCodec::from_variant(const Variant &value, GodotTSXTypedValue &out_value) {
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
      out_value = GodotTSXTypedValue();
      return false;
    default:
      out_value = encode_variant(value);
      return true;
  }
}

} // namespace godot
