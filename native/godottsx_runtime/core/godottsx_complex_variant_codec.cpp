#include "godottsx_complex_variant_codec.h"

namespace godot {

bool GodotTSXComplexVariantCodec::is_complex_variant(const Variant &value) {
  switch (value.get_type()) {
    case Variant::ARRAY:
    case Variant::DICTIONARY:
    case Variant::CALLABLE:
    case Variant::SIGNAL:
    case Variant::RID:
    case Variant::PACKED_BYTE_ARRAY:
    case Variant::PACKED_FLOAT32_ARRAY:
    case Variant::PACKED_FLOAT64_ARRAY:
    case Variant::PACKED_INT32_ARRAY:
    case Variant::PACKED_INT64_ARRAY:
    case Variant::PACKED_STRING_ARRAY:
    case Variant::PACKED_VECTOR2_ARRAY:
    case Variant::PACKED_VECTOR3_ARRAY:
    case Variant::PACKED_VECTOR4_ARRAY:
    case Variant::PACKED_COLOR_ARRAY:
    case Variant::QUATERNION:
    case Variant::BASIS:
    case Variant::TRANSFORM3D:
      return true;
    default:
      return false;
  }
}

GodotTSXComplexVariantKind GodotTSXComplexVariantCodec::kind_from_variant(const Variant &value) {
  switch (value.get_type()) {
    case Variant::ARRAY:
      return GodotTSXComplexVariantKind::ARRAY;
    case Variant::DICTIONARY:
      return GodotTSXComplexVariantKind::DICTIONARY;
    case Variant::CALLABLE:
      return GodotTSXComplexVariantKind::CALLABLE;
    case Variant::SIGNAL:
      return GodotTSXComplexVariantKind::SIGNAL;
    case Variant::RID:
      return GodotTSXComplexVariantKind::RID;
    case Variant::PACKED_BYTE_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_BYTE_ARRAY;
    case Variant::PACKED_FLOAT32_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_FLOAT32_ARRAY;
    case Variant::PACKED_FLOAT64_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_FLOAT64_ARRAY;
    case Variant::PACKED_INT32_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_INT32_ARRAY;
    case Variant::PACKED_INT64_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_INT64_ARRAY;
    case Variant::PACKED_STRING_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_STRING_ARRAY;
    case Variant::PACKED_VECTOR2_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_VECTOR2_ARRAY;
    case Variant::PACKED_VECTOR3_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_VECTOR3_ARRAY;
    case Variant::PACKED_VECTOR4_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_VECTOR4_ARRAY;
    case Variant::PACKED_COLOR_ARRAY:
      return GodotTSXComplexVariantKind::PACKED_COLOR_ARRAY;
    case Variant::QUATERNION:
      return GodotTSXComplexVariantKind::QUATERNION;
    case Variant::BASIS:
      return GodotTSXComplexVariantKind::BASIS;
    case Variant::TRANSFORM3D:
      return GodotTSXComplexVariantKind::TRANSFORM3D;
    default:
      return GodotTSXComplexVariantKind::ARRAY;
  }
}

const char *GodotTSXComplexVariantCodec::kind_name(GodotTSXComplexVariantKind kind) {
  switch (kind) {
    case GodotTSXComplexVariantKind::ARRAY:
      return "ARRAY";
    case GodotTSXComplexVariantKind::DICTIONARY:
      return "DICTIONARY";
    case GodotTSXComplexVariantKind::CALLABLE:
      return "CALLABLE";
    case GodotTSXComplexVariantKind::SIGNAL:
      return "SIGNAL";
    case GodotTSXComplexVariantKind::RID:
      return "RID";
    case GodotTSXComplexVariantKind::PACKED_BYTE_ARRAY:
      return "PACKED_BYTE_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_FLOAT32_ARRAY:
      return "PACKED_FLOAT32_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_FLOAT64_ARRAY:
      return "PACKED_FLOAT64_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_INT32_ARRAY:
      return "PACKED_INT32_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_INT64_ARRAY:
      return "PACKED_INT64_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_STRING_ARRAY:
      return "PACKED_STRING_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_VECTOR2_ARRAY:
      return "PACKED_VECTOR2_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_VECTOR3_ARRAY:
      return "PACKED_VECTOR3_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_VECTOR4_ARRAY:
      return "PACKED_VECTOR4_ARRAY";
    case GodotTSXComplexVariantKind::PACKED_COLOR_ARRAY:
      return "PACKED_COLOR_ARRAY";
    case GodotTSXComplexVariantKind::QUATERNION:
      return "QUATERNION";
    case GodotTSXComplexVariantKind::BASIS:
      return "BASIS";
    case GodotTSXComplexVariantKind::TRANSFORM3D:
      return "TRANSFORM3D";
    default:
      return "UNKNOWN";
  }
}

} // namespace godot
