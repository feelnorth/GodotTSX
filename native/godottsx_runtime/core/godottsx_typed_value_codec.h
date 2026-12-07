#pragma once

#include "godottsx_engine_object_host_abi.h"

#include "godottsx_packed_array_signature.h"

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

enum class GodotTSXTypedFlatValueKind : uint8_t {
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

struct GodotTSXTypedFlatValue {
  GodotTSXTypedFlatValueKind kind = GodotTSXTypedFlatValueKind::NONE;
  double real_components[16] = {};
  int64_t integer_components[4] = {};
};

class GodotTSXTypedFlatValueCodec {
public:
  static GodotTSXTypedFlatValue encode(const Vector2 &value);
  static GodotTSXTypedFlatValue encode(const Vector2i &value);
  static GodotTSXTypedFlatValue encode(const Vector3 &value);
  static GodotTSXTypedFlatValue encode(const Vector3i &value);
  static GodotTSXTypedFlatValue encode(const Vector4 &value);
  static GodotTSXTypedFlatValue encode(const Vector4i &value);
  static GodotTSXTypedFlatValue encode(const Quaternion &value);
  static GodotTSXTypedFlatValue encode(const Plane &value);
  static GodotTSXTypedFlatValue encode(const Basis &value);
  static GodotTSXTypedFlatValue encode(const Transform2D &value);
  static GodotTSXTypedFlatValue encode(const Transform3D &value);
  static GodotTSXTypedFlatValue encode(const Rect2 &value);
  static GodotTSXTypedFlatValue encode(const Rect2i &value);
  static GodotTSXTypedFlatValue encode(const AABB &value);
  static GodotTSXTypedFlatValue encode(const Color &value);
  static GodotTSXTypedFlatValue encode(const Projection &value);

  static bool decode(const GodotTSXTypedFlatValue &value, Vector2 &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Vector2i &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Vector3 &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Vector3i &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Vector4 &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Vector4i &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Quaternion &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Plane &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Basis &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Transform2D &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Transform3D &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Rect2 &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Rect2i &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, AABB &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Color &out_value);
  static bool decode(const GodotTSXTypedFlatValue &value, Projection &out_value);
};

enum class GodotTSXTypedValueKind {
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

struct GodotTSXTypedVector2 {
  real_t x = 0.0;
  real_t y = 0.0;
};

struct GodotTSXTypedVector2i {
  int32_t x = 0;
  int32_t y = 0;
};

struct GodotTSXTypedVector3 {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
};

struct GodotTSXTypedVector3i {
  int32_t x = 0;
  int32_t y = 0;
  int32_t z = 0;
};

struct GodotTSXTypedVector4 {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
  real_t w = 0.0;
};

struct GodotTSXTypedVector4i {
  int32_t x = 0;
  int32_t y = 0;
  int32_t z = 0;
  int32_t w = 0;
};

struct GodotTSXTypedQuaternion {
  real_t x = 0.0;
  real_t y = 0.0;
  real_t z = 0.0;
  real_t w = 1.0;
};

struct GodotTSXTypedBasis {
  GodotTSXTypedVector3 x;
  GodotTSXTypedVector3 y;
  GodotTSXTypedVector3 z;
};

struct GodotTSXTypedPlane {
  GodotTSXTypedVector3 normal;
  real_t d = 0.0;
};

struct GodotTSXTypedTransform2D {
  GodotTSXTypedVector2 x;
  GodotTSXTypedVector2 y;
  GodotTSXTypedVector2 origin;
};

struct GodotTSXTypedTransform3D {
  GodotTSXTypedBasis basis;
  GodotTSXTypedVector3 origin;
};

struct GodotTSXTypedRect2 {
  GodotTSXTypedVector2 position;
  GodotTSXTypedVector2 size;
};

struct GodotTSXTypedRect2i {
  GodotTSXTypedVector2i position;
  GodotTSXTypedVector2i size;
};

struct GodotTSXTypedAABB {
  GodotTSXTypedVector3 position;
  GodotTSXTypedVector3 size;
};

struct GodotTSXTypedColor {
  real_t r = 0.0;
  real_t g = 0.0;
  real_t b = 0.0;
  real_t a = 1.0;
};

struct GodotTSXTypedProjection {
  GodotTSXTypedVector4 x;
  GodotTSXTypedVector4 y;
  GodotTSXTypedVector4 z;
  GodotTSXTypedVector4 w;
};

struct GodotTSXTypedValue {
  GodotTSXTypedValueKind kind = GodotTSXTypedValueKind::NIL;
  bool bool_value = false;
  int64_t int_value = 0;
  double float_value = 0.0;
  String string_value;
  GodotTSXTypedVector2 vector2;
  GodotTSXTypedVector2i vector2i;
  GodotTSXTypedVector3 vector3;
  GodotTSXTypedVector3i vector3i;
  GodotTSXTypedVector4 vector4;
  GodotTSXTypedVector4i vector4i;
  GodotTSXTypedQuaternion quaternion;
  GodotTSXTypedPlane plane;
  GodotTSXTypedBasis basis;
  GodotTSXTypedTransform2D transform2d;
  GodotTSXTypedTransform3D transform3d;
  GodotTSXTypedRect2 rect2;
  GodotTSXTypedRect2i rect2i;
  GodotTSXTypedAABB aabb;
  GodotTSXTypedColor color;
  GodotTSXTypedProjection projection;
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
  GodotTSXEngineObjectV1 engine_object_ptr = nullptr;
  Variant variant_value;
};

class GodotTSXTypedValueCodec {
public:
  static GodotTSXTypedValue encode_bool(bool value);
  static GodotTSXTypedValue encode_int(int64_t value);
  static GodotTSXTypedValue encode_float(double value);
  static GodotTSXTypedValue encode_string(const String &value);
  static GodotTSXTypedValue encode_vector2(const Vector2 &value);
  static GodotTSXTypedValue encode_vector2i(const Vector2i &value);
  static GodotTSXTypedValue encode_vector3(const Vector3 &value);
  static GodotTSXTypedValue encode_vector3i(const Vector3i &value);
  static GodotTSXTypedValue encode_vector4(const Vector4 &value);
  static GodotTSXTypedValue encode_vector4i(const Vector4i &value);
  static GodotTSXTypedValue encode_quaternion(const Quaternion &value);
  static GodotTSXTypedValue encode_plane(const Plane &value);
  static GodotTSXTypedValue encode_basis(const Basis &value);
  static GodotTSXTypedValue encode_transform2d(const Transform2D &value);
  static GodotTSXTypedValue encode_transform3d(const Transform3D &value);
  static GodotTSXTypedValue encode_rect2(const Rect2 &value);
  static GodotTSXTypedValue encode_rect2i(const Rect2i &value);
  static GodotTSXTypedValue encode_aabb(const AABB &value);
  static GodotTSXTypedValue encode_color(const Color &value);
  static GodotTSXTypedValue encode_projection(const Projection &value);
  static GodotTSXTypedValue encode_rid(const RID &value);
  static GodotTSXTypedValue encode_packed_byte_array(const PackedByteArray &value);
  static GodotTSXTypedValue encode_packed_int32_array(const PackedInt32Array &value);
  static GodotTSXTypedValue encode_packed_int64_array(const PackedInt64Array &value);
  static GodotTSXTypedValue encode_packed_float32_array(const PackedFloat32Array &value);
  static GodotTSXTypedValue encode_packed_float64_array(const PackedFloat64Array &value);
  static GodotTSXTypedValue encode_packed_string_array(const PackedStringArray &value);
  static GodotTSXTypedValue encode_packed_vector2_array(const PackedVector2Array &value);
  static GodotTSXTypedValue encode_packed_vector3_array(const PackedVector3Array &value);
  static GodotTSXTypedValue encode_packed_vector4_array(const PackedVector4Array &value);
  static GodotTSXTypedValue encode_packed_color_array(const PackedColorArray &value);
  static bool encode_packed_array_snapshot(
      GodotTSXPackedArrayKind kind,
      const Array &values,
      GodotTSXTypedValue &out_value);
  static GodotTSXTypedValue encode_object(uint32_t class_id, uint64_t object_handle);
  static GodotTSXTypedValue encode_object_pointer(uint32_t class_id, Object *object_ptr);
  static GodotTSXTypedValue encode_engine_object_pointer(
      uint32_t class_id,
      GodotTSXEngineObjectV1 engine_object_ptr);
  static GodotTSXTypedValue encode_variant(const Variant &value);
  static bool decode_bool(const GodotTSXTypedValue &value, bool &out_value);
  static bool decode_int(const GodotTSXTypedValue &value, int64_t &out_value);
  static bool decode_float(const GodotTSXTypedValue &value, double &out_value);
  static bool decode_string(const GodotTSXTypedValue &value, String &out_value);
  static bool decode_vector2(const GodotTSXTypedValue &value, Vector2 &out_value);
  static bool decode_vector2i(const GodotTSXTypedValue &value, Vector2i &out_value);
  static bool decode_vector3(const GodotTSXTypedValue &value, Vector3 &out_value);
  static bool decode_vector3i(const GodotTSXTypedValue &value, Vector3i &out_value);
  static bool decode_vector4(const GodotTSXTypedValue &value, Vector4 &out_value);
  static bool decode_vector4i(const GodotTSXTypedValue &value, Vector4i &out_value);
  static bool decode_quaternion(const GodotTSXTypedValue &value, Quaternion &out_value);
  static bool decode_plane(const GodotTSXTypedValue &value, Plane &out_value);
  static bool decode_basis(const GodotTSXTypedValue &value, Basis &out_value);
  static bool decode_transform2d(const GodotTSXTypedValue &value, Transform2D &out_value);
  static bool decode_transform3d(const GodotTSXTypedValue &value, Transform3D &out_value);
  static bool decode_rect2(const GodotTSXTypedValue &value, Rect2 &out_value);
  static bool decode_rect2i(const GodotTSXTypedValue &value, Rect2i &out_value);
  static bool decode_aabb(const GodotTSXTypedValue &value, AABB &out_value);
  static bool decode_color(const GodotTSXTypedValue &value, Color &out_value);
  static bool decode_projection(const GodotTSXTypedValue &value, Projection &out_value);
  static bool decode_rid(const GodotTSXTypedValue &value, RID &out_value);
  static bool decode_packed_byte_array(const GodotTSXTypedValue &value, PackedByteArray &out_value);
  static bool decode_packed_int32_array(const GodotTSXTypedValue &value, PackedInt32Array &out_value);
  static bool decode_packed_int64_array(const GodotTSXTypedValue &value, PackedInt64Array &out_value);
  static bool decode_packed_float32_array(const GodotTSXTypedValue &value, PackedFloat32Array &out_value);
  static bool decode_packed_float64_array(const GodotTSXTypedValue &value, PackedFloat64Array &out_value);
  static bool decode_packed_string_array(const GodotTSXTypedValue &value, PackedStringArray &out_value);
  static bool decode_packed_vector2_array(const GodotTSXTypedValue &value, PackedVector2Array &out_value);
  static bool decode_packed_vector3_array(const GodotTSXTypedValue &value, PackedVector3Array &out_value);
  static bool decode_packed_vector4_array(const GodotTSXTypedValue &value, PackedVector4Array &out_value);
  static bool decode_packed_color_array(const GodotTSXTypedValue &value, PackedColorArray &out_value);
  static Variant to_variant(const GodotTSXTypedValue &value);
  static bool from_variant(const Variant &value, GodotTSXTypedValue &out_value);
};

} // namespace godot
