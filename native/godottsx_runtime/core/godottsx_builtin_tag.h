#ifndef GODOTTSX_BUILTIN_TAG_H
#define GODOTTSX_BUILTIN_TAG_H

#include <array>
#include <cstdint>
#include <string_view>

namespace godot {

enum class GodotTSXBuiltinTag : uint8_t {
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

struct GodotTSXBuiltinTagEntry {
  std::u32string_view value;
  GodotTSXBuiltinTag tag;
};

inline constexpr std::array<GodotTSXBuiltinTagEntry, 23> GODOTTSX_BUILTIN_TAGS{{
    {U"Vector2i", GodotTSXBuiltinTag::VECTOR2I},
    {U"Vector3i", GodotTSXBuiltinTag::VECTOR3I},
    {U"Vector4", GodotTSXBuiltinTag::VECTOR4},
    {U"Vector4i", GodotTSXBuiltinTag::VECTOR4I},
    {U"Quaternion", GodotTSXBuiltinTag::QUATERNION},
    {U"Plane", GodotTSXBuiltinTag::PLANE},
    {U"Basis", GodotTSXBuiltinTag::BASIS},
    {U"Transform2D", GodotTSXBuiltinTag::TRANSFORM2D},
    {U"Transform3D", GodotTSXBuiltinTag::TRANSFORM3D},
    {U"Rect2", GodotTSXBuiltinTag::RECT2},
    {U"Rect2i", GodotTSXBuiltinTag::RECT2I},
    {U"AABB", GodotTSXBuiltinTag::AABB},
    {U"Projection", GodotTSXBuiltinTag::PROJECTION},
    {U"PackedByteArray", GodotTSXBuiltinTag::PACKED_BYTE_ARRAY},
    {U"PackedInt32Array", GodotTSXBuiltinTag::PACKED_INT32_ARRAY},
    {U"PackedInt64Array", GodotTSXBuiltinTag::PACKED_INT64_ARRAY},
    {U"PackedFloat32Array", GodotTSXBuiltinTag::PACKED_FLOAT32_ARRAY},
    {U"PackedFloat64Array", GodotTSXBuiltinTag::PACKED_FLOAT64_ARRAY},
    {U"PackedStringArray", GodotTSXBuiltinTag::PACKED_STRING_ARRAY},
    {U"PackedVector2Array", GodotTSXBuiltinTag::PACKED_VECTOR2_ARRAY},
    {U"PackedVector3Array", GodotTSXBuiltinTag::PACKED_VECTOR3_ARRAY},
    {U"PackedVector4Array", GodotTSXBuiltinTag::PACKED_VECTOR4_ARRAY},
    {U"PackedColorArray", GodotTSXBuiltinTag::PACKED_COLOR_ARRAY},
}};

inline constexpr GodotTSXBuiltinTag classify_godottsx_builtin_tag(
    std::u32string_view value) noexcept {
  for (const GodotTSXBuiltinTagEntry &entry : GODOTTSX_BUILTIN_TAGS) {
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
  return GodotTSXBuiltinTag::UNKNOWN;
}

inline constexpr bool godottsx_builtin_tag_uses_native_codec(
    GodotTSXBuiltinTag tag) noexcept {
  switch (tag) {
    case GodotTSXBuiltinTag::VECTOR2I:
    case GodotTSXBuiltinTag::VECTOR3I:
    case GodotTSXBuiltinTag::VECTOR4:
    case GodotTSXBuiltinTag::VECTOR4I:
    case GodotTSXBuiltinTag::QUATERNION:
    case GodotTSXBuiltinTag::PLANE:
    case GodotTSXBuiltinTag::BASIS:
    case GodotTSXBuiltinTag::TRANSFORM2D:
    case GodotTSXBuiltinTag::TRANSFORM3D:
    case GodotTSXBuiltinTag::RECT2:
    case GodotTSXBuiltinTag::RECT2I:
    case GodotTSXBuiltinTag::AABB:
    case GodotTSXBuiltinTag::PROJECTION:
      return true;
    default:
      return false;
  }
}

}  // namespace godot

#endif  // GODOTTSX_BUILTIN_TAG_H
