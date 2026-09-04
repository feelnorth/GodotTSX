#pragma once

#include "jsbradge_engine_object_host_abi.h"

#include "jsbradge_packed_array_signature.h"

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_color_array.hpp>
#include <godot_cpp/variant/packed_float32_array.hpp>
#include <godot_cpp/variant/packed_float64_array.hpp>
#include <godot_cpp/variant/packed_int32_array.hpp>
#include <godot_cpp/variant/packed_int64_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/packed_vector2_array.hpp>
#include <godot_cpp/variant/packed_vector3_array.hpp>
#include <godot_cpp/variant/packed_vector4_array.hpp>
#include <godot_cpp/variant/plane.hpp>
#include <godot_cpp/variant/projection.hpp>
#include <godot_cpp/variant/quaternion.hpp>
#include <godot_cpp/variant/rect2.hpp>
#include <godot_cpp/variant/rect2i.hpp>
#include <godot_cpp/variant/rid.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <cstdint>

namespace godot {

class Object;

enum class JsBradgeTypedFlatValueKind : uint8_t {
  NONE = 0,
  VECTOR2,
  VECTOR2I,
  VECTOR3,
  VECTOR3I,
  VECTOR4,
  VECTOR4I,
  QUATERNION,
  PLANE,
  BASIS,
  TRANSFORM2D,
  TRANSFORM3D,
  RECT2,
  RECT2I,
  AABB,
  COLOR,
  PROJECTION,
};

struct JsBradgeTypedFlatValue {
  JsBradgeTypedFlatValueKind kind = JsBradgeTypedFlatValueKind::NONE;
  double real_components[16] = {};
  int64_t integer_components[4] = {};
};

class JsBradgeTypedFlatValueCodec {
public:
  static JsBradgeTypedFlatValue encode(const Vector2 &value);
  static JsBradgeTypedFlatValue encode(const Vector2i &value);
  static JsBradgeTypedFlatValue encode(const Vector3 &value);
  static JsBradgeTypedFlatValue encode(const Vector3i &value);
  static JsBradgeTypedFlatValue encode(const Vector4 &value);
  static JsBradgeTypedFlatValue encode(const Vector4i &value);
  static JsBradgeTypedFlatValue encode(const Quaternion &value);
  static JsBradgeTypedFlatValue encode(const Plane &value);
  static JsBradgeTypedFlatValue encode(const Basis &value);
  static JsBradgeTypedFlatValue encode(const Transform2D &value);
  static JsBradgeTypedFlatValue encode(const Transform3D &value);
  static JsBradgeTypedFlatValue encode(const Rect2 &value);
  static JsBradgeTypedFlatValue encode(const Rect2i &value);
  static JsBradgeTypedFlatValue encode(const AABB &value);
  static JsBradgeTypedFlatValue encode(const Color &value);
  static JsBradgeTypedFlatValue encode(const Projection &value);

  static bool decode(const JsBradgeTypedFlatValue &value, Vector2 &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Vector2i &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Vector3 &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Vector3i &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Vector4 &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Vector4i &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Quaternion &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Plane &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Basis &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Transform2D &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Transform3D &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Rect2 &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Rect2i &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, AABB &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Color &out_value);
  static bool decode(const JsBradgeTypedFlatValue &value, Projection &out_value);
};

enum class JsBradgeTypedValueKind {
  NIL = 0,
  BOOL,
  INT,
  FLOAT,
  STRING,
  VECTOR2,
  VECTOR2I,
  VECTOR3,
  VECTOR3I,
  VECTOR4,
  VECTOR4I,
  QUATERNION,
  PLANE,
  BASIS,
  TRANSFORM2D,
  TRANSFORM3D,
  RECT2,
  RECT2I,
  AABB,
  COLOR,
  PROJECTION,
  RID,
  PACKED_BYTE_ARRAY,
  PACKED_INT32_ARRAY,
  PACKED_INT64_ARRAY,
  PACKED_FLOAT32_ARRAY,
  PACKED_FLOAT64_ARRAY,
  PACKED_STRING_ARRAY,
  PACKED_VECTOR2_ARRAY,
  PACKED_VECTOR3_ARRAY,
  PACKED_VECTOR4_ARRAY,
  PACKED_COLOR_ARRAY,
  OBJECT,
  VARIANT,
};

struct JsBradgeTypedVector2 {
  real_t x = 0.0;
  real_t y = 0.0;
};

struct JsBradgeTypedVector2i {
  int32_t x = 0;
  int32_t y = 0;
};

struct JsBradgeTypedVector3 {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
};

struct JsBradgeTypedVector3i {
  int32_t x = 0;
  int32_t y = 0;
  int32_t z = 0;
};

struct JsBradgeTypedVector4 {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
  real_t w = 0.0;
};

struct JsBradgeTypedVector4i {
  int32_t x = 0;
  int32_t y = 0;
  int32_t z = 0;
  int32_t w = 0;
};

struct JsBradgeTypedQuaternion {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
  real_t w = 1.0;
};

struct JsBradgeTypedBasis {
  JsBradgeTypedVector3 x;
  JsBradgeTypedVector3 y;
  JsBradgeTypedVector3 z;
};

struct JsBradgeTypedPlane {
  JsBradgeTypedVector3 normal;
  real_t d = 0.0;
};

struct JsBradgeTypedTransform2D {
  JsBradgeTypedVector2 x;
  JsBradgeTypedVector2 y;
  JsBradgeTypedVector2 origin;
};

struct JsBradgeTypedTransform3D {
  JsBradgeTypedBasis basis;
  JsBradgeTypedVector3 origin;
};

struct JsBradgeTypedRect2 {
  JsBradgeTypedVector2 position;
  JsBradgeTypedVector2 size;
};

struct JsBradgeTypedRect2i {
  JsBradgeTypedVector2i position;
  JsBradgeTypedVector2i size;
};

struct JsBradgeTypedAABB {
  JsBradgeTypedVector3 position;
  JsBradgeTypedVector3 size;
};

struct JsBradgeTypedColor {
  real_t r = 0.0;
  real_t g = 0.0;
  real_t b = 0.0;
  real_t a = 1.0;
};

struct JsBradgeTypedProjection {
  JsBradgeTypedVector4 x;
  JsBradgeTypedVector4 y;
  JsBradgeTypedVector4 z;
  JsBradgeTypedVector4 w;
};

struct JsBradgeTypedValue {
  JsBradgeTypedValueKind kind = JsBradgeTypedValueKind::NIL;
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
  String string_value;
  JsBradgeTypedVector2 vector2;
  JsBradgeTypedVector2i vector2i;
  JsBradgeTypedVector3 vector3;
  JsBradgeTypedVector3i vector3i;
  JsBradgeTypedVector4 vector4;
  JsBradgeTypedVector4i vector4i;
  JsBradgeTypedQuaternion quaternion;
  JsBradgeTypedPlane plane;
  JsBradgeTypedBasis basis;
  JsBradgeTypedTransform2D transform2d;
  JsBradgeTypedTransform3D transform3d;
  JsBradgeTypedRect2 rect2;
  JsBradgeTypedRect2i rect2i;
  JsBradgeTypedAABB aabb;
  JsBradgeTypedColor color;
  JsBradgeTypedProjection projection;
  RID rid_value;
  PackedByteArray packed_byte_array_value;
  PackedInt32Array packed_int32_array_value;
  PackedInt64Array packed_int64_array_value;
  PackedFloat32Array packed_float32_array_value;
  PackedFloat64Array packed_float64_array_value;
  PackedStringArray packed_string_array_value;
  PackedVector2Array packed_vector2_array_value;
  PackedVector3Array packed_vector3_array_value;
  PackedVector4Array packed_vector4_array_value;
  PackedColorArray packed_color_array_value;
  uint32_t object_class_id = 0;
  uint64_t object_handle = 0;
  Object *object_ptr = nullptr;
  JsBradgeEngineObjectV1 engine_object_ptr = nullptr;
  Variant variant_value;
};

class JsBradgeTypedValueCodec {
public:
  static JsBradgeTypedValue encode_bool(bool value);
  static JsBradgeTypedValue encode_int(int64_t value);
  static JsBradgeTypedValue encode_float(double value);
  static JsBradgeTypedValue encode_string(const String &value);
  static JsBradgeTypedValue encode_vector2(const Vector2 &value);
  static JsBradgeTypedValue encode_vector2i(const Vector2i &value);
  static JsBradgeTypedValue encode_vector3(const Vector3 &value);
  static JsBradgeTypedValue encode_vector3i(const Vector3i &value);
  static JsBradgeTypedValue encode_vector4(const Vector4 &value);
  static JsBradgeTypedValue encode_vector4i(const Vector4i &value);
  static JsBradgeTypedValue encode_quaternion(const Quaternion &value);
  static JsBradgeTypedValue encode_plane(const Plane &value);
  static JsBradgeTypedValue encode_basis(const Basis &value);
  static JsBradgeTypedValue encode_transform2d(const Transform2D &value);
  static JsBradgeTypedValue encode_transform3d(const Transform3D &value);
  static JsBradgeTypedValue encode_rect2(const Rect2 &value);
  static JsBradgeTypedValue encode_rect2i(const Rect2i &value);
  static JsBradgeTypedValue encode_aabb(const AABB &value);
  static JsBradgeTypedValue encode_color(const Color &value);
  static JsBradgeTypedValue encode_projection(const Projection &value);
  static JsBradgeTypedValue encode_rid(const RID &value);
  static JsBradgeTypedValue encode_packed_byte_array(const PackedByteArray &value);
  static JsBradgeTypedValue encode_packed_int32_array(const PackedInt32Array &value);
  static JsBradgeTypedValue encode_packed_int64_array(const PackedInt64Array &value);
  static JsBradgeTypedValue encode_packed_float32_array(const PackedFloat32Array &value);
  static JsBradgeTypedValue encode_packed_float64_array(const PackedFloat64Array &value);
  static JsBradgeTypedValue encode_packed_string_array(const PackedStringArray &value);
  static JsBradgeTypedValue encode_packed_vector2_array(const PackedVector2Array &value);
  static JsBradgeTypedValue encode_packed_vector3_array(const PackedVector3Array &value);
  static JsBradgeTypedValue encode_packed_vector4_array(const PackedVector4Array &value);
  static JsBradgeTypedValue encode_packed_color_array(const PackedColorArray &value);
  static bool encode_packed_array_snapshot(
      JsBradgePackedArrayKind kind,
      const Array &values,
      JsBradgeTypedValue &out_value);
  static JsBradgeTypedValue encode_object(uint32_t class_id, uint64_t object_handle);
  static JsBradgeTypedValue encode_object_pointer(uint32_t class_id, Object *object_ptr);
  static JsBradgeTypedValue encode_engine_object_pointer(
      uint32_t class_id,
      JsBradgeEngineObjectV1 engine_object_ptr);
  static JsBradgeTypedValue encode_variant(const Variant &value);
  static bool decode_bool(const JsBradgeTypedValue &value, bool &out_value);
  static bool decode_int(const JsBradgeTypedValue &value, int64_t &out_value);
  static bool decode_float(const JsBradgeTypedValue &value, double &out_value);
  static bool decode_string(const JsBradgeTypedValue &value, String &out_value);
  static bool decode_vector2(const JsBradgeTypedValue &value, Vector2 &out_value);
  static bool decode_vector2i(const JsBradgeTypedValue &value, Vector2i &out_value);
  static bool decode_vector3(const JsBradgeTypedValue &value, Vector3 &out_value);
  static bool decode_vector3i(const JsBradgeTypedValue &value, Vector3i &out_value);
  static bool decode_vector4(const JsBradgeTypedValue &value, Vector4 &out_value);
  static bool decode_vector4i(const JsBradgeTypedValue &value, Vector4i &out_value);
  static bool decode_quaternion(const JsBradgeTypedValue &value, Quaternion &out_value);
  static bool decode_plane(const JsBradgeTypedValue &value, Plane &out_value);
  static bool decode_basis(const JsBradgeTypedValue &value, Basis &out_value);
  static bool decode_transform2d(const JsBradgeTypedValue &value, Transform2D &out_value);
  static bool decode_transform3d(const JsBradgeTypedValue &value, Transform3D &out_value);
  static bool decode_rect2(const JsBradgeTypedValue &value, Rect2 &out_value);
  static bool decode_rect2i(const JsBradgeTypedValue &value, Rect2i &out_value);
  static bool decode_aabb(const JsBradgeTypedValue &value, AABB &out_value);
  static bool decode_color(const JsBradgeTypedValue &value, Color &out_value);
  static bool decode_projection(const JsBradgeTypedValue &value, Projection &out_value);
  static bool decode_rid(const JsBradgeTypedValue &value, RID &out_value);
  static bool decode_packed_byte_array(const JsBradgeTypedValue &value, PackedByteArray &out_value);
  static bool decode_packed_int32_array(const JsBradgeTypedValue &value, PackedInt32Array &out_value);
  static bool decode_packed_int64_array(const JsBradgeTypedValue &value, PackedInt64Array &out_value);
  static bool decode_packed_float32_array(const JsBradgeTypedValue &value, PackedFloat32Array &out_value);
  static bool decode_packed_float64_array(const JsBradgeTypedValue &value, PackedFloat64Array &out_value);
  static bool decode_packed_string_array(const JsBradgeTypedValue &value, PackedStringArray &out_value);
  static bool decode_packed_vector2_array(const JsBradgeTypedValue &value, PackedVector2Array &out_value);
  static bool decode_packed_vector3_array(const JsBradgeTypedValue &value, PackedVector3Array &out_value);
  static bool decode_packed_vector4_array(const JsBradgeTypedValue &value, PackedVector4Array &out_value);
  static bool decode_packed_color_array(const JsBradgeTypedValue &value, PackedColorArray &out_value);
  static Variant to_variant(const JsBradgeTypedValue &value);
  static bool from_variant(const Variant &value, JsBradgeTypedValue &out_value);
};

} // namespace godot
