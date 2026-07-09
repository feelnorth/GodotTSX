#include "jsbradge_complex_variant_codec.h"

namespace godot {

bool JsBradgeComplexVariantCodec::is_complex_variant(const Variant &value) {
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

JsBradgeComplexVariantKind JsBradgeComplexVariantCodec::kind_from_variant(const Variant &value) {
  switch (value.get_type()) {
    case Variant::ARRAY:
      return JsBradgeComplexVariantKind::ARRAY;
    case Variant::DICTIONARY:
      return JsBradgeComplexVariantKind::DICTIONARY;
    case Variant::CALLABLE:
      return JsBradgeComplexVariantKind::CALLABLE;
    case Variant::SIGNAL:
      return JsBradgeComplexVariantKind::SIGNAL;
    case Variant::RID:
      return JsBradgeComplexVariantKind::RID;
    case Variant::PACKED_BYTE_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_BYTE_ARRAY;
    case Variant::PACKED_FLOAT32_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_FLOAT32_ARRAY;
    case Variant::PACKED_FLOAT64_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_FLOAT64_ARRAY;
    case Variant::PACKED_INT32_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_INT32_ARRAY;
    case Variant::PACKED_INT64_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_INT64_ARRAY;
    case Variant::PACKED_STRING_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_STRING_ARRAY;
    case Variant::PACKED_VECTOR2_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_VECTOR2_ARRAY;
    case Variant::PACKED_VECTOR3_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_VECTOR3_ARRAY;
    case Variant::PACKED_VECTOR4_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_VECTOR4_ARRAY;
    case Variant::PACKED_COLOR_ARRAY:
      return JsBradgeComplexVariantKind::PACKED_COLOR_ARRAY;
    case Variant::QUATERNION:
      return JsBradgeComplexVariantKind::QUATERNION;
    case Variant::BASIS:
      return JsBradgeComplexVariantKind::BASIS;
    case Variant::TRANSFORM3D:
      return JsBradgeComplexVariantKind::TRANSFORM3D;
    default:
      return JsBradgeComplexVariantKind::ARRAY;
  }
}

const char *JsBradgeComplexVariantCodec::kind_name(JsBradgeComplexVariantKind kind) {
  switch (kind) {
    case JsBradgeComplexVariantKind::ARRAY:
      return "ARRAY";
    case JsBradgeComplexVariantKind::DICTIONARY:
      return "DICTIONARY";
    case JsBradgeComplexVariantKind::CALLABLE:
      return "CALLABLE";
    case JsBradgeComplexVariantKind::SIGNAL:
      return "SIGNAL";
    case JsBradgeComplexVariantKind::RID:
      return "RID";
    case JsBradgeComplexVariantKind::PACKED_BYTE_ARRAY:
      return "PACKED_BYTE_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_FLOAT32_ARRAY:
      return "PACKED_FLOAT32_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_FLOAT64_ARRAY:
      return "PACKED_FLOAT64_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_INT32_ARRAY:
      return "PACKED_INT32_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_INT64_ARRAY:
      return "PACKED_INT64_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_STRING_ARRAY:
      return "PACKED_STRING_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_VECTOR2_ARRAY:
      return "PACKED_VECTOR2_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_VECTOR3_ARRAY:
      return "PACKED_VECTOR3_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_VECTOR4_ARRAY:
      return "PACKED_VECTOR4_ARRAY";
    case JsBradgeComplexVariantKind::PACKED_COLOR_ARRAY:
      return "PACKED_COLOR_ARRAY";
    case JsBradgeComplexVariantKind::QUATERNION:
      return "QUATERNION";
    case JsBradgeComplexVariantKind::BASIS:
      return "BASIS";
    case JsBradgeComplexVariantKind::TRANSFORM3D:
      return "TRANSFORM3D";
    default:
      return "UNKNOWN";
  }
}

} // namespace godot
