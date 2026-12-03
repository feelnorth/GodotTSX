#ifndef JSBRADGE_BUILTIN_TAG_H
#define JSBRADGE_BUILTIN_TAG_H

#include <array>
#include <cstdint>
#include <string_view>

namespace godot {

enum class JsBradgeBuiltinTag : uint8_t {
  UNKNOWN = 0,
  VECTOR2I,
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
  PROJECTION,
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
};

struct JsBradgeBuiltinTagEntry {
  std::u32string_view value;
  JsBradgeBuiltinTag tag;
};

inline constexpr std::array<JsBradgeBuiltinTagEntry, 23> JSBRADGE_BUILTIN_TAGS{{
    {U"Vector2i", JsBradgeBuiltinTag::VECTOR2I},
    {U"Vector3i", JsBradgeBuiltinTag::VECTOR3I},
    {U"Vector4", JsBradgeBuiltinTag::VECTOR4},
    {U"Vector4i", JsBradgeBuiltinTag::VECTOR4I},
    {U"Quaternion", JsBradgeBuiltinTag::QUATERNION},
    {U"Plane", JsBradgeBuiltinTag::PLANE},
    {U"Basis", JsBradgeBuiltinTag::BASIS},
    {U"Transform2D", JsBradgeBuiltinTag::TRANSFORM2D},
    {U"Transform3D", JsBradgeBuiltinTag::TRANSFORM3D},
    {U"Rect2", JsBradgeBuiltinTag::RECT2},
    {U"Rect2i", JsBradgeBuiltinTag::RECT2I},
    {U"AABB", JsBradgeBuiltinTag::AABB},
    {U"Projection", JsBradgeBuiltinTag::PROJECTION},
    {U"PackedByteArray", JsBradgeBuiltinTag::PACKED_BYTE_ARRAY},
    {U"PackedInt32Array", JsBradgeBuiltinTag::PACKED_INT32_ARRAY},
    {U"PackedInt64Array", JsBradgeBuiltinTag::PACKED_INT64_ARRAY},
    {U"PackedFloat32Array", JsBradgeBuiltinTag::PACKED_FLOAT32_ARRAY},
    {U"PackedFloat64Array", JsBradgeBuiltinTag::PACKED_FLOAT64_ARRAY},
    {U"PackedStringArray", JsBradgeBuiltinTag::PACKED_STRING_ARRAY},
    {U"PackedVector2Array", JsBradgeBuiltinTag::PACKED_VECTOR2_ARRAY},
    {U"PackedVector3Array", JsBradgeBuiltinTag::PACKED_VECTOR3_ARRAY},
    {U"PackedVector4Array", JsBradgeBuiltinTag::PACKED_VECTOR4_ARRAY},
    {U"PackedColorArray", JsBradgeBuiltinTag::PACKED_COLOR_ARRAY},
}};

inline constexpr JsBradgeBuiltinTag classify_jsbradge_builtin_tag(
    std::u32string_view value) noexcept {
  for (const JsBradgeBuiltinTagEntry &entry : JSBRADGE_BUILTIN_TAGS) {
    if (value.size() != entry.value.size()) continue;
    bool equal = true;
    for (std::size_t index = 0; index < value.size(); ++index) {
      if (value[index] != entry.value[index]) {
        equal = false;
        break;
      }
    }
    if (equal) return entry.tag;
  }
  return JsBradgeBuiltinTag::UNKNOWN;
}

inline constexpr bool jsbradge_builtin_tag_uses_native_codec(
    JsBradgeBuiltinTag tag) noexcept {
  switch (tag) {
    case JsBradgeBuiltinTag::VECTOR2I:
    case JsBradgeBuiltinTag::VECTOR3I:
    case JsBradgeBuiltinTag::VECTOR4:
    case JsBradgeBuiltinTag::VECTOR4I:
    case JsBradgeBuiltinTag::QUATERNION:
    case JsBradgeBuiltinTag::PLANE:
    case JsBradgeBuiltinTag::BASIS:
    case JsBradgeBuiltinTag::TRANSFORM2D:
    case JsBradgeBuiltinTag::TRANSFORM3D:
    case JsBradgeBuiltinTag::RECT2:
    case JsBradgeBuiltinTag::RECT2I:
    case JsBradgeBuiltinTag::AABB:
    case JsBradgeBuiltinTag::PROJECTION:
      return true;
    default:
      return false;
  }
}

}  // namespace godot

#endif  // JSBRADGE_BUILTIN_TAG_H
