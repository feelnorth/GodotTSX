#include "web_compact_bindings.h"

#include "../backends/javascriptcore/javascriptcore_typed_bindings.h"
#include "../backends/quickjs/quickjs_runtime.h"
#include "../backends/v8/v8_typed_bindings.h"
#include "../core/godottsx_typed_class_id.h"
#include "../core/unsupported_native_runtime_backend.h"
#include "../generated/godot_ptrcall_bindings.h"
#include "../generated/godot_typed_binding_ids.h"
#include "../generated/godot_typed_bindings.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/engine_ptrcall.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/godot.hpp>
#include <godot_cpp/variant/aabb.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/basis.hpp>
#include <godot_cpp/variant/callable.hpp>
#include <godot_cpp/variant/color.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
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
#include <godot_cpp/variant/signal.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/transform2d.hpp>
#include <godot_cpp/variant/transform3d.hpp>
#include <godot_cpp/variant/utility_functions.hpp>
#include <godot_cpp/variant/vector2.hpp>
#include <godot_cpp/variant/vector2i.hpp>
#include <godot_cpp/variant/vector3.hpp>
#include <godot_cpp/variant/vector3i.hpp>
#include <godot_cpp/variant/vector4.hpp>
#include <godot_cpp/variant/vector4i.hpp>

#include <array>
#include <cstdint>

namespace godot {

namespace {

enum WebCompactTypeTag : uint8_t {
  WEB_TYPE_VOID = 0,
  WEB_TYPE_VARIANT = 1,
  WEB_TYPE_BOOL = 2,
  WEB_TYPE_INT = 3,
  WEB_TYPE_FLOAT = 4,
  WEB_TYPE_STRING = 5,
  WEB_TYPE_STRING_NAME = 6,
  WEB_TYPE_NODE_PATH = 7,
  WEB_TYPE_VECTOR2 = 8,
  WEB_TYPE_VECTOR2I = 9,
  WEB_TYPE_RECT2 = 10,
  WEB_TYPE_RECT2I = 11,
  WEB_TYPE_VECTOR3 = 12,
  WEB_TYPE_VECTOR3I = 13,
  WEB_TYPE_TRANSFORM2D = 14,
  WEB_TYPE_VECTOR4 = 15,
  WEB_TYPE_VECTOR4I = 16,
  WEB_TYPE_PLANE = 17,
  WEB_TYPE_QUATERNION = 18,
  WEB_TYPE_AABB = 19,
  WEB_TYPE_BASIS = 20,
  WEB_TYPE_TRANSFORM3D = 21,
  WEB_TYPE_PROJECTION = 22,
  WEB_TYPE_COLOR = 23,
  WEB_TYPE_RID = 24,
  WEB_TYPE_CALLABLE = 25,
  WEB_TYPE_SIGNAL = 26,
  WEB_TYPE_DICTIONARY = 27,
  WEB_TYPE_ARRAY = 28,
  WEB_TYPE_PACKED_BYTE_ARRAY = 29,
  WEB_TYPE_PACKED_INT32_ARRAY = 30,
  WEB_TYPE_PACKED_INT64_ARRAY = 31,
  WEB_TYPE_PACKED_FLOAT32_ARRAY = 32,
  WEB_TYPE_PACKED_FLOAT64_ARRAY = 33,
  WEB_TYPE_PACKED_STRING_ARRAY = 34,
  WEB_TYPE_PACKED_VECTOR2_ARRAY = 35,
  WEB_TYPE_PACKED_VECTOR3_ARRAY = 36,
  WEB_TYPE_PACKED_VECTOR4_ARRAY = 37,
  WEB_TYPE_PACKED_COLOR_ARRAY = 38,
  WEB_TYPE_OBJECT = 39,
};

constexpr uint8_t kWebClassFlagConstructible = 1u << 0;
constexpr uint8_t kWebClassFlagSingleton = 1u << 1;

constexpr uint8_t kWebArgFlagMutableContainer = 1u << 1;
constexpr uint8_t kWebArgFlagRefCountedObject = 1u << 2;

constexpr uint8_t kWebMethodFlagStatic = 1u << 0;
constexpr uint8_t kWebMethodFlagVararg = 1u << 1;
constexpr uint8_t kWebMethodFlagUseVariantCallv = 1u << 2;
constexpr uint8_t kWebMethodFlagObjectReturningVariant = 1u << 3;
constexpr uint8_t kWebMethodFlagDeferredQueueFree = 1u << 4;

constexpr uint8_t kWebPropFlagReadonly = 1u << 0;
constexpr uint8_t kWebPropFlagUseFallback = 1u << 1;
constexpr uint8_t kWebPropFlagHasIndex = 1u << 2;
constexpr uint8_t kWebPropFlagValueRefCounted = 1u << 3;

struct WebCompactClassInfo {
  uint32_t class_id;
  uint32_t parent_class_id;
  uint32_t name_offset;
  uint8_t flags;
};

struct WebCompactArgSpec {
  uint32_t expected_class_id;
  uint8_t type_tag;
  uint8_t flags;
};

struct WebCompactMethodInfo {
  uint32_t declaring_class_id;
  uint32_t method_id;
  uint32_t method_hash;
  uint32_t class_name_offset;
  uint32_t method_name_offset;
  uint32_t args_offset;
  uint32_t return_class_id;
  uint8_t arg_count;
  uint8_t required_arg_count;
  uint8_t return_type_tag;
  uint8_t flags;
};

struct WebCompactPropertyInfo {
  uint32_t declaring_class_id;
  uint32_t property_id;
  uint32_t property_name_offset;
  uint32_t getter_class_name_offset;
  uint32_t getter_name_offset;
  uint32_t getter_hash;
  uint32_t setter_class_name_offset;
  uint32_t setter_name_offset;
  uint32_t setter_hash;
  uint32_t value_class_id;
  int32_t property_index;
  uint8_t value_type_tag;
  uint8_t flags;
};

struct WebCompactSignalInfo {
  uint32_t declaring_class_id;
  uint32_t signal_id;
  uint32_t signal_name_offset;
  uint16_t arg_count;
  uint16_t reserved;
};

static bool web_decode_bool(const GodotTSXTypedValue &value, bool &out_value) {
  return GodotTSXTypedValueCodec::decode_bool(value, out_value);
}

static bool web_decode_int(const GodotTSXTypedValue &value, int64_t &out_value) {
  return GodotTSXTypedValueCodec::decode_int(value, out_value);
}

static bool web_decode_float(const GodotTSXTypedValue &value, double &out_value) {
  return GodotTSXTypedValueCodec::decode_float(value, out_value);
}

static bool web_decode_string(const GodotTSXTypedValue &value, String &out_value) {
  return GodotTSXTypedValueCodec::decode_string(value, out_value);
}

static bool web_decode_string_name(const GodotTSXTypedValue &value, StringName &out_value) {
  String text;
  if (!web_decode_string(value, text)) return false;
  out_value = StringName(text);
  return true;
}

static bool web_decode_node_path(const GodotTSXTypedValue &value, NodePath &out_value) {
  String text;
  if (!web_decode_string(value, text)) return false;
  out_value = NodePath(text);
  return true;
}

static bool web_decode_variant(const GodotTSXTypedValue &value, Variant &out_value) {
  if (value.kind == GodotTSXTypedValueKind::OBJECT) return false;
  out_value = GodotTSXTypedValueCodec::to_variant(value);
  return true;
}

static bool web_decode_object(
    const GodotTSXValidatedObjectCall &validated,
    int argument_index,
    const GodotTSXTypedValue &value,
    Object *&out_value) {
  if (value.kind == GodotTSXTypedValueKind::NIL) {
    out_value = nullptr;
    return true;
  }
  if (value.kind != GodotTSXTypedValueKind::OBJECT ||
      argument_index < 0 || argument_index >= GODOTTSX_TYPED_MAX_ARGS) {
    return false;
  }
  const GodotTSXValidatedObject &argument = validated.arguments[argument_index];
  if (!argument.resolved) return false;
  out_value = argument.native_ptr;
  return out_value != nullptr;
}

static bool web_decode_variant_with_objects(
    const GodotTSXValidatedObjectCall &validated,
    int argument_index,
    const GodotTSXTypedValue &value,
    Variant &out_value) {
  if (value.kind != GodotTSXTypedValueKind::OBJECT) {
    return web_decode_variant(value, out_value);
  }
  Object *object = nullptr;
  if (!web_decode_object(validated, argument_index, value, object)) return false;
  out_value = object;
  return true;
}

static constexpr int GODOTTSX_WEB_UTILITY_VARARG_MAX_ARGS = 16;

static bool web_decode_vararg_variants_with_objects(
    const GodotTSXValidatedObjectCall &validated,
    const GodotTSXTypedValue *args,
    int arg_count,
    Variant *out_values) {
  if (arg_count < 0 || arg_count > GODOTTSX_WEB_UTILITY_VARARG_MAX_ARGS) return false;
  for (int index = 0; index < arg_count; ++index) {
    if (!web_decode_variant_with_objects(validated, index, args[index], out_values[index])) {
      return false;
    }
  }
  return true;
}

static bool web_decode_packed_byte_array(
    const GodotTSXTypedValue &value,
    PackedByteArray &out_value) {
  return GodotTSXTypedValueCodec::decode_packed_byte_array(value, out_value);
}

static GodotTSXTypedCallResult make_web_utility_type_mismatch() {
  GodotTSXTypedCallResult result;
  result.error = GodotTSXTypedError::JSB_TYPE_MISMATCH;
  result.message = "Utility function argument type mismatch.";
  return result;
}

#include "web_compact_bindings_data.inc"

GDExtensionMethodBindPtr s_web_method_bind_cache[kWebCompactMethodCount] = {};
GDExtensionMethodBindPtr s_web_prop_getter_cache[kWebCompactPropertyCount] = {};
GDExtensionMethodBindPtr s_web_prop_setter_cache[kWebCompactPropertyCount] = {};

inline const char *web_string(uint32_t offset) {
  return reinterpret_cast<const char *>(kWebCompactStringPool + offset);
}

GodotTSXTypedCallResult make_web_typed_error(GodotTSXTypedError error) {
  GodotTSXTypedCallResult result;
  result.error = error;
  result.message = GodotTSXTypedHandleStore::error_message(error);
  return result;
}

const WebCompactClassInfo *find_web_class(uint32_t class_id) {
  if (class_id == 0) return nullptr;
  uint32_t lo = 0;
  uint32_t hi = kWebCompactClassCount;
  while (lo < hi) {
    const uint32_t mid = lo + (hi - lo) / 2u;
    const uint32_t mid_id = kWebCompactClasses[mid].class_id;
    if (mid_id < class_id) {
      lo = mid + 1u;
    } else if (mid_id > class_id) {
      hi = mid;
    } else {
      return &kWebCompactClasses[mid];
    }
  }
  return nullptr;
}

const WebCompactMethodInfo *find_web_declared_method(
    uint32_t declaring_class_id,
    uint32_t method_id,
    uint32_t &out_index) {
  uint32_t lo = 0;
  uint32_t hi = kWebCompactMethodCount;
  while (lo < hi) {
    const uint32_t mid = lo + (hi - lo) / 2u;
    const WebCompactMethodInfo &entry = kWebCompactMethods[mid];
    if (entry.declaring_class_id < declaring_class_id ||
        (entry.declaring_class_id == declaring_class_id && entry.method_id < method_id)) {
      lo = mid + 1u;
    } else if (entry.declaring_class_id > declaring_class_id ||
               (entry.declaring_class_id == declaring_class_id && entry.method_id > method_id)) {
      hi = mid;
    } else {
      out_index = mid;
      return &entry;
    }
  }
  return nullptr;
}

const WebCompactMethodInfo *resolve_web_method(
    uint32_t class_id,
    uint32_t method_id,
    uint32_t &out_index) {
  uint32_t cur = class_id;
  while (cur != 0) {
    const WebCompactMethodInfo *found = find_web_declared_method(cur, method_id, out_index);
    if (found != nullptr) return found;
    const WebCompactClassInfo *cls = find_web_class(cur);
    if (cls == nullptr) break;
    cur = cls->parent_class_id;
  }
  return nullptr;
}

const WebCompactPropertyInfo *find_web_declared_property(
    uint32_t declaring_class_id,
    uint32_t property_id,
    uint32_t &out_index) {
  uint32_t lo = 0;
  uint32_t hi = kWebCompactPropertyCount;
  while (lo < hi) {
    const uint32_t mid = lo + (hi - lo) / 2u;
    const WebCompactPropertyInfo &entry = kWebCompactProperties[mid];
    if (entry.declaring_class_id < declaring_class_id ||
        (entry.declaring_class_id == declaring_class_id && entry.property_id < property_id)) {
      lo = mid + 1u;
    } else if (entry.declaring_class_id > declaring_class_id ||
               (entry.declaring_class_id == declaring_class_id && entry.property_id > property_id)) {
      hi = mid;
    } else {
      out_index = mid;
      return &entry;
    }
  }
  return nullptr;
}

const WebCompactPropertyInfo *resolve_web_property(
    uint32_t class_id,
    uint32_t property_id,
    uint32_t &out_index) {
  uint32_t cur = class_id;
  while (cur != 0) {
    const WebCompactPropertyInfo *found = find_web_declared_property(cur, property_id, out_index);
    if (found != nullptr) return found;
    const WebCompactClassInfo *cls = find_web_class(cur);
    if (cls == nullptr) break;
    cur = cls->parent_class_id;
  }
  return nullptr;
}

const WebCompactSignalInfo *resolve_web_signal(uint32_t class_id, uint32_t signal_id) {
  uint32_t cur = class_id;
  while (cur != 0) {
    uint32_t lo = 0;
    uint32_t hi = kWebCompactSignalCount;
    while (lo < hi) {
      const uint32_t mid = lo + (hi - lo) / 2u;
      const WebCompactSignalInfo &entry = kWebCompactSignals[mid];
      if (entry.declaring_class_id < cur ||
          (entry.declaring_class_id == cur && entry.signal_id < signal_id)) {
        lo = mid + 1u;
      } else if (entry.declaring_class_id > cur ||
                 (entry.declaring_class_id == cur && entry.signal_id > signal_id)) {
        hi = mid;
      } else {
        return &entry;
      }
    }
    const WebCompactClassInfo *cls = find_web_class(cur);
    if (cls == nullptr) break;
    cur = cls->parent_class_id;
  }
  return nullptr;
}

bool validate_web_object_args_not_disposed(
    GodotTSXTypedBindingRegistry &registry,
    const GodotTSXTypedValue *args,
    int arg_count) {
  if (arg_count < 0 || arg_count > GODOTTSX_TYPED_MAX_ARGS || (arg_count > 0 && args == nullptr)) {
    return false;
  }
  for (int i = 0; i < arg_count; ++i) {
    if (args[i].kind != GodotTSXTypedValueKind::OBJECT) continue;
    if (args[i].object_handle == 0) continue;
    Object *obj = registry.resolve_object_ptr(args[i].object_handle, args[i].object_class_id);
    if (obj == nullptr) return false;
  }
  return true;
}

bool decode_web_typed_value_to_variant(
    GodotTSXTypedBindingRegistry &registry,
    const GodotTSXTypedValue &value,
    uint8_t type_tag,
    uint32_t expected_class_id,
    bool allow_null_object,
    Variant &out_variant) {
  switch (type_tag) {
    case WEB_TYPE_VARIANT: {
      if (value.kind == GodotTSXTypedValueKind::OBJECT) {
        if (value.object_handle == 0) {
          out_variant = Variant(static_cast<Object *>(nullptr));
          return true;
        }
        Object *obj = registry.resolve_object_ptr(value.object_handle, value.object_class_id);
        if (obj == nullptr) return false;
        out_variant = Variant(obj);
        return true;
      }
      out_variant = GodotTSXTypedValueCodec::to_variant(value);
      return true;
    }
    case WEB_TYPE_BOOL: {
      bool v = false;
      if (!GodotTSXTypedValueCodec::decode_bool(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_INT: {
      int64_t v = 0;
      if (!GodotTSXTypedValueCodec::decode_int(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_FLOAT: {
      double v = 0.0;
      if (!GodotTSXTypedValueCodec::decode_float(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_STRING: {
      String v;
      if (!GodotTSXTypedValueCodec::decode_string(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_STRING_NAME: {
      String v;
      if (!GodotTSXTypedValueCodec::decode_string(value, v)) return false;
      out_variant = Variant(StringName(v));
      return true;
    }
    case WEB_TYPE_NODE_PATH: {
      String v;
      if (!GodotTSXTypedValueCodec::decode_string(value, v)) return false;
      out_variant = Variant(NodePath(v));
      return true;
    }
    case WEB_TYPE_VECTOR2: {
      Vector2 v;
      if (!GodotTSXTypedValueCodec::decode_vector2(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_VECTOR2I: {
      Vector2i v;
      if (!GodotTSXTypedValueCodec::decode_vector2i(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_RECT2: {
      Rect2 v;
      if (!GodotTSXTypedValueCodec::decode_rect2(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_RECT2I: {
      Rect2i v;
      if (!GodotTSXTypedValueCodec::decode_rect2i(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_VECTOR3: {
      Vector3 v;
      if (!GodotTSXTypedValueCodec::decode_vector3(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_VECTOR3I: {
      Vector3i v;
      if (!GodotTSXTypedValueCodec::decode_vector3i(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_TRANSFORM2D: {
      Transform2D v;
      if (!GodotTSXTypedValueCodec::decode_transform2d(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_VECTOR4: {
      Vector4 v;
      if (!GodotTSXTypedValueCodec::decode_vector4(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_VECTOR4I: {
      Vector4i v;
      if (!GodotTSXTypedValueCodec::decode_vector4i(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_PLANE: {
      Plane v;
      if (!GodotTSXTypedValueCodec::decode_plane(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_QUATERNION: {
      Quaternion v;
      if (!GodotTSXTypedValueCodec::decode_quaternion(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_AABB: {
      AABB v;
      if (!GodotTSXTypedValueCodec::decode_aabb(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_BASIS: {
      Basis v;
      if (!GodotTSXTypedValueCodec::decode_basis(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_TRANSFORM3D: {
      Transform3D v;
      if (!GodotTSXTypedValueCodec::decode_transform3d(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_PROJECTION: {
      Projection v;
      if (!GodotTSXTypedValueCodec::decode_projection(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_COLOR: {
      Color v;
      if (!GodotTSXTypedValueCodec::decode_color(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_RID: {
      RID v;
      if (!GodotTSXTypedValueCodec::decode_rid(value, v)) return false;
      out_variant = Variant(v);
      return true;
    }
    case WEB_TYPE_CALLABLE: {
      const Variant v = GodotTSXTypedValueCodec::to_variant(value);
      if (v.get_type() != Variant::CALLABLE) return false;
      out_variant = v;
      return true;
    }
    case WEB_TYPE_SIGNAL: {
      const Variant v = GodotTSXTypedValueCodec::to_variant(value);
      if (v.get_type() != Variant::SIGNAL) return false;
      out_variant = v;
      return true;
    }
    case WEB_TYPE_DICTIONARY: {
      const Variant v = GodotTSXTypedValueCodec::to_variant(value);
      if (v.get_type() != Variant::DICTIONARY) return false;
      out_variant = v;
      return true;
    }
    case WEB_TYPE_ARRAY: {
      const Variant v = GodotTSXTypedValueCodec::to_variant(value);
      if (v.get_type() != Variant::ARRAY) return false;
      out_variant = v;
      return true;
    }
    case WEB_TYPE_PACKED_BYTE_ARRAY:
    case WEB_TYPE_PACKED_INT32_ARRAY:
    case WEB_TYPE_PACKED_INT64_ARRAY:
    case WEB_TYPE_PACKED_FLOAT32_ARRAY:
    case WEB_TYPE_PACKED_FLOAT64_ARRAY:
    case WEB_TYPE_PACKED_STRING_ARRAY:
    case WEB_TYPE_PACKED_VECTOR2_ARRAY:
    case WEB_TYPE_PACKED_VECTOR3_ARRAY:
    case WEB_TYPE_PACKED_VECTOR4_ARRAY:
    case WEB_TYPE_PACKED_COLOR_ARRAY: {
      const Variant v = GodotTSXTypedValueCodec::to_variant(value);
      Variant::Type expected_vtype = Variant::NIL;
      switch (type_tag) {
        case WEB_TYPE_PACKED_BYTE_ARRAY: expected_vtype = Variant::PACKED_BYTE_ARRAY; break;
        case WEB_TYPE_PACKED_INT32_ARRAY: expected_vtype = Variant::PACKED_INT32_ARRAY; break;
        case WEB_TYPE_PACKED_INT64_ARRAY: expected_vtype = Variant::PACKED_INT64_ARRAY; break;
        case WEB_TYPE_PACKED_FLOAT32_ARRAY: expected_vtype = Variant::PACKED_FLOAT32_ARRAY; break;
        case WEB_TYPE_PACKED_FLOAT64_ARRAY: expected_vtype = Variant::PACKED_FLOAT64_ARRAY; break;
        case WEB_TYPE_PACKED_STRING_ARRAY: expected_vtype = Variant::PACKED_STRING_ARRAY; break;
        case WEB_TYPE_PACKED_VECTOR2_ARRAY: expected_vtype = Variant::PACKED_VECTOR2_ARRAY; break;
        case WEB_TYPE_PACKED_VECTOR3_ARRAY: expected_vtype = Variant::PACKED_VECTOR3_ARRAY; break;
        case WEB_TYPE_PACKED_VECTOR4_ARRAY: expected_vtype = Variant::PACKED_VECTOR4_ARRAY; break;
        case WEB_TYPE_PACKED_COLOR_ARRAY: expected_vtype = Variant::PACKED_COLOR_ARRAY; break;
        default: break;
      }
      if (v.get_type() != expected_vtype) return false;
      out_variant = v;
      return true;
    }
    case WEB_TYPE_OBJECT: {
      if (value.kind == GodotTSXTypedValueKind::NIL) {
        if (!allow_null_object) return false;
        out_variant = Variant(static_cast<Object *>(nullptr));
        return true;
      }
      if (value.kind != GodotTSXTypedValueKind::OBJECT || value.object_handle == 0) {
        return false;
      }
      Object *obj = registry.resolve_object_ptr(value.object_handle, value.object_class_id);
      if (obj == nullptr) return false;
      const uint32_t actual_class_id = value.object_class_id != 0
          ? value.object_class_id
          : godottsx_typed_class_id_for_object(obj);
      if (expected_class_id != 0 &&
          !registry.is_typed_object_compatible(obj, actual_class_id, expected_class_id)) {
        return false;
      }
      out_variant = Variant(obj);
      return true;
    }
    default:
      return false;
  }
}

GodotTSXTypedCallResult encode_web_return_variant(
    const Variant &ret,
    uint8_t return_type_tag,
    uint32_t return_class_id,
    bool object_returning_variant) {
  if (return_type_tag == WEB_TYPE_VOID) {
    return GodotTSXTypedCallResult();
  }
  if (object_returning_variant || return_type_tag == WEB_TYPE_OBJECT ||
      ret.get_type() == Variant::OBJECT) {
    Object *typed_ret = ret;
    GodotTSXTypedCallResult result;
    result.value.kind = GodotTSXTypedReturnKind::OBJECT_POINTER;
    const uint32_t resolved_class_id = typed_ret == nullptr
        ? return_class_id
        : godottsx_typed_class_id_for_object(typed_ret);
    result.value.typed = GodotTSXTypedValueCodec::encode_object_pointer(resolved_class_id, typed_ret);
    if (typed_ret != nullptr &&
        generated_godot_typed_class_compatibility(resolved_class_id, JSB_CLASS_REFCOUNTED) == 1) {
      result.value.object_lifetime_guard = Ref<RefCounted>(static_cast<RefCounted *>(typed_ret));
    }
    return result;
  }
  if (ret.get_type() == Variant::NIL) {
    return GodotTSXTypedCallResult();
  }
  GodotTSXTypedCallResult result;
  result.value.kind = GodotTSXTypedReturnKind::VARIANT_SLOW_PATH;
  result.value.variant_slow_path = ret;
  return result;
}

bool variant_matches_web_cell_kind(const Variant &value, uint32_t kind) {
  if (kind == JSB_VARIANT_CELL_KIND_ARRAY) return value.get_type() == Variant::ARRAY;
  if (kind == JSB_VARIANT_CELL_KIND_DICTIONARY) return value.get_type() == Variant::DICTIONARY;
  if (kind == JSB_VARIANT_CELL_KIND_PACKED_ARRAY) {
    return value.get_type() >= Variant::PACKED_BYTE_ARRAY &&
        value.get_type() <= Variant::PACKED_VECTOR4_ARRAY;
  }
  return kind == JSB_VARIANT_CELL_KIND_VARIANT;
}

bool same_web_cell_handle(
    const GodotTSXVariantCellHandle &a,
    const GodotTSXVariantCellHandle &b) {
  return a.runtime_id == b.runtime_id &&
      a.slot == b.slot &&
      a.generation == b.generation &&
      a.kind == b.kind;
}

GodotTSXTypedCallResult commit_web_output_mutations(
    GodotTSXTypedBindingRegistry &registry,
    GodotTSXTypedCallFrame &frame) {
  std::array<bool, GODOTTSX_TYPED_MAX_ARGS> seen = {};
  for (int i = 0; i < frame.mutation_size(); ++i) {
    const GodotTSXTypedMutationRecordV2 &mutation = frame.mutations()[i];
    if (mutation.argument_index >= uint32_t(frame.size()) || seen[mutation.argument_index]) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    seen[mutation.argument_index] = true;
    const GodotTSXTypedArgDescriptorV2 *src = frame.descriptor(int(mutation.argument_index));
    if (src == nullptr ||
        (src->flags & GODOTTSX_TYPED_ARG_OUTPUT) == 0 ||
        (src->flags & GODOTTSX_TYPED_ARG_HANDLE) == 0 ||
        !same_web_cell_handle(src->handle, mutation.value.handle)) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    const Variant staged = GodotTSXTypedValueCodec::to_variant(mutation.value.value);
    if (!variant_matches_web_cell_kind(staged, src->handle.kind)) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    for (int prev = 0; prev < i; ++prev) {
      const GodotTSXTypedMutationRecordV2 &cand = frame.mutations()[prev];
      if (!same_web_cell_handle(cand.value.handle, mutation.value.handle)) continue;
      const Variant prev_val = GodotTSXTypedValueCodec::to_variant(cand.value.value);
      const bool same_val = (prev_val.get_type() == staged.get_type() &&
                             staged.get_type() >= Variant::PACKED_BYTE_ARRAY &&
                             staged.get_type() <= Variant::PACKED_VECTOR4_ARRAY)
          ? (prev_val == staged)
          : UtilityFunctions::is_same(prev_val, staged);
      if (!same_val) {
        GodotTSXTypedCallResult err;
        err.error = GodotTSXTypedError::JSB_MUTATION_ALIAS_CONFLICT;
        err.message = "JSB_MUTATION_ALIAS_CONFLICT";
        return err;
      }
    }
  }
  for (int i = 0; i < frame.size(); ++i) {
    const GodotTSXTypedArgDescriptorV2 *src = frame.descriptor(i);
    if (src != nullptr && (src->flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0 && !seen[size_t(i)]) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  }
  for (int i = 0; i < frame.mutation_size(); ++i) {
    const GodotTSXTypedMutationRecordV2 &mutation = frame.mutations()[i];
    bool dup = false;
    for (int prev = 0; prev < i; ++prev) {
      if (same_web_cell_handle(frame.mutations()[prev].value.handle, mutation.value.handle)) {
        dup = true;
        break;
      }
    }
    if (dup) continue;
    const Variant staged = GodotTSXTypedValueCodec::to_variant(mutation.value.value);
    const GodotTSXVariantCellError write_err =
        registry.variant_cells().write(mutation.value.handle, staged);
    if (write_err != JSB_VARIANT_CELL_OK) {
      return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
    }
  }
  return GodotTSXTypedCallResult();
}

UnsupportedNativeRuntimeBackend &web_unsupported_quickjs_backend() {
  static UnsupportedNativeRuntimeBackend stub("quickjs-ng", "web_host_jsvm_only");
  return stub;
}

} // namespace

// --- QuickJsRuntime 最小空壳实现（Web 宿主 JSVM 永不内嵌 QuickJS 引擎） ---
QuickJsRuntime::QuickJsRuntime() = default;
QuickJsRuntime::~QuickJsRuntime() = default;
bool QuickJsRuntime::initialize() { return false; }
bool QuickJsRuntime::install_typed_godot_bindings(GodotTSXTypedBindingRegistry *) { return false; }
bool QuickJsRuntime::dispose_typed_godot_bindings(GodotTSXTypedBindingRegistry *) { return true; }
Dictionary QuickJsRuntime::get_backend_descriptor() const {
  return web_unsupported_quickjs_backend().get_backend_descriptor();
}
String QuickJsRuntime::evaluate(const String &s, const String &f) {
  return web_unsupported_quickjs_backend().evaluate(s, f);
}
Dictionary QuickJsRuntime::evaluate_checked(const String &s, const String &f) {
  return web_unsupported_quickjs_backend().evaluate_checked(s, f);
}
Dictionary QuickJsRuntime::call_function(const String &fn, const Dictionary &p) {
  return web_unsupported_quickjs_backend().call_function(fn, p);
}
Dictionary QuickJsRuntime::set_global_json(const String &n, const Dictionary &v) {
  return web_unsupported_quickjs_backend().set_global_json(n, v);
}
Dictionary QuickJsRuntime::get_last_error() const {
  return web_unsupported_quickjs_backend().get_last_error();
}
void QuickJsRuntime::register_source_map(const Dictionary &) {}
void QuickJsRuntime::clear_source_maps() {}
void QuickJsRuntime::inject_console_capture() {}
Array QuickJsRuntime::drain_console_entries() { return Array(); }
Dictionary QuickJsRuntime::enable_debug_hook() {
  return web_unsupported_quickjs_backend().enable_debug_hook();
}
Dictionary QuickJsRuntime::disable_debug_hook() {
  return web_unsupported_quickjs_backend().disable_debug_hook();
}
Array QuickJsRuntime::drain_debug_hook_events() { return Array(); }
Dictionary QuickJsRuntime::set_debug_hook_breakpoint(const Dictionary &bp) {
  return web_unsupported_quickjs_backend().set_debug_hook_breakpoint(bp);
}
Dictionary QuickJsRuntime::clear_debug_hook_breakpoint(const Dictionary &bp) {
  return web_unsupported_quickjs_backend().clear_debug_hook_breakpoint(bp);
}
void QuickJsRuntime::clear_debug_hook_breakpoints() {}
Dictionary QuickJsRuntime::step_debug_hook() {
  return web_unsupported_quickjs_backend().step_debug_hook();
}
Dictionary QuickJsRuntime::step_debug_hook_source_line(const Dictionary &o) {
  return web_unsupported_quickjs_backend().step_debug_hook_source_line(o);
}
void QuickJsRuntime::reset_debug_hook_turn_state() {}
Dictionary QuickJsRuntime::resolve_source_location_to_generated(const Dictionary &loc) const {
  return web_unsupported_quickjs_backend().resolve_source_location_to_generated(loc);
}
Dictionary QuickJsRuntime::get_last_debug_hook_pause() const { return Dictionary(); }
void QuickJsRuntime::clear_last_debug_hook_pause() {}
void QuickJsRuntime::clear_debug_hook_pause_state() {}
void QuickJsRuntime::run_gc() {}
Dictionary QuickJsRuntime::get_runtime_stats() const {
  Dictionary stats;
  stats["initialized"] = false;
  return stats;
}
Dictionary QuickJsRuntime::get_memory_usage() const { return Dictionary(); }
void QuickJsRuntime::dispose() {}

// --- 生成层公共入口符号兼容实现 ---
void visit_generated_godot_typed_classes(
    GodotTSXGeneratedTypedClassVisitor visitor,
    void *user_data) {
  if (visitor == nullptr) return;
  for (uint32_t i = 0; i < kWebCompactClassCount; ++i) {
    const WebCompactClassInfo &c = kWebCompactClasses[i];
    GodotTSXGeneratedTypedClassInfo info;
    info.name = web_string(c.name_offset);
    info.class_id = c.class_id;
    info.constructible = (c.flags & kWebClassFlagConstructible) != 0;
    info.direct_constructor = nullptr;
    visitor(info, user_data);
  }
}

uint32_t generated_godot_typed_parent_class_id(uint32_t class_id) {
  const WebCompactClassInfo *c = find_web_class(class_id);
  return c == nullptr ? 0u : c->parent_class_id;
}

int generated_godot_typed_class_compatibility(uint32_t class_id, uint32_t ancestor_class_id) {
  if (find_web_class(class_id) == nullptr || find_web_class(ancestor_class_id) == nullptr) {
    return -1;
  }
  uint32_t cur = class_id;
  while (cur != 0) {
    if (cur == ancestor_class_id) return 1;
    const WebCompactClassInfo *c = find_web_class(cur);
    if (c == nullptr) break;
    cur = c->parent_class_id;
  }
  return 0;
}

uint32_t generated_godot_typed_signal_callback_identity(uint32_t signal_id) {
  return signal_id;
}

void visit_generated_godot_typed_methods(GodotTSXGeneratedTypedMethodVisitor, void *) {}
void visit_generated_godot_typed_methods_for_class(uint32_t, GodotTSXGeneratedTypedMethodVisitor, void *) {}
void visit_generated_godot_typed_properties(GodotTSXGeneratedTypedPropertyVisitor, void *) {}
void visit_generated_godot_typed_properties_for_class(uint32_t, GodotTSXGeneratedTypedPropertyVisitor, void *) {}
void visit_generated_godot_typed_signals(GodotTSXGeneratedTypedSignalVisitor, void *) {}
void visit_generated_godot_typed_signals_for_class(uint32_t, GodotTSXGeneratedTypedSignalVisitor, void *) {}

Object *jsb_typed_direct_construct_Node() {
  return memnew(Node);
}

GodotTSXTypedCallResult jsb_typed_construct_Node(GodotTSXTypedHandleStore &store) {
  Object *object = memnew(Node);
  const uint64_t handle = store.bind_object(object, JSB_CLASS_NODE, true);
  if (handle == 0) {
    memdelete(object);
    return make_web_typed_error(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED);
  }
  GodotTSXTypedCallResult result;
  result.value.kind = GodotTSXTypedReturnKind::OBJECT_HANDLE;
  result.value.typed = GodotTSXTypedValueCodec::encode_object(JSB_CLASS_NODE, handle);
  return result;
}

void register_generated_godot_typed_bindings(GodotTSXTypedBindingRegistry &registry) {
  for (uint32_t i = 0; i < kWebCompactClassCount; ++i) {
    const WebCompactClassInfo &c = kWebCompactClasses[i];
    registry.register_typed_class(c.class_id, c.parent_class_id, web_string(c.name_offset));
  }
}

void register_generated_godot_ptrcall_bindings(GodotTSXTypedBindingRegistry &registry) {
  register_web_compact_utility_functions(registry);
}

// --- Web 紧凑动态表分发实现 ---
GodotTSXTypedCallResult web_compact_call_constructor(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id) {
  const WebCompactClassInfo *cls = find_web_class(class_id);
  if (cls == nullptr || (cls->flags & kWebClassFlagConstructible) == 0) {
    return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  }
  const StringName class_sn(web_string(cls->name_offset));
  GDExtensionObjectPtr raw_owner =
      ::godot::gdextension_interface::classdb_construct_object2(class_sn._native_ptr());
  if (raw_owner == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED);
  }
  Object *object = ::godot::internal::get_object_instance_binding(raw_owner);
  if (object == nullptr) {
    ::godot::gdextension_interface::object_destroy(raw_owner);
    return make_web_typed_error(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED);
  }
  object->notification(Object::NOTIFICATION_POSTINITIALIZE);
  const uint64_t handle = registry.bind_object(object, class_id, true);
  if (handle == 0) {
    memdelete(object);
    return make_web_typed_error(GodotTSXTypedError::JSB_HANDLE_ALLOCATION_FAILED);
  }
  GodotTSXTypedCallResult result;
  result.value.kind = GodotTSXTypedReturnKind::OBJECT_HANDLE;
  result.value.typed = GodotTSXTypedValueCodec::encode_object(class_id, handle);
  return result;
}

GodotTSXTypedCallResult web_compact_call_method(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    GodotTSXTypedCallFrame &frame,
    GodotTSXTypedMethodCallKind call_kind) {
  frame.clear_mutations();
  const GodotTSXTypedValue *raw_args = frame.data();
  const int arg_count = frame.size();

  Object *receiver = nullptr;
  if (call_kind == GodotTSXTypedMethodCallKind::INSTANCE) {
    if (object_handle == 0) {
      return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
    }
    receiver = registry.resolve_object_ptr(object_handle, class_id);
    if (receiver == nullptr || receiver->_owner == nullptr) {
      return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
    }
  } else if (object_handle != 0) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }

  if (!validate_web_object_args_not_disposed(registry, raw_args, arg_count)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }

  const bool has_outputs = frame.has_output_descriptors();
  if (has_outputs) {
    for (int i = 0; i < arg_count; ++i) {
      const GodotTSXTypedArgDescriptorV2 *desc = frame.descriptor(i);
      if (desc == nullptr || (desc->flags & GODOTTSX_TYPED_ARG_OUTPUT) == 0) continue;
      if ((desc->flags & GODOTTSX_TYPED_ARG_HANDLE) == 0 || !desc->handle.is_valid()) {
        return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
      }
      Variant current;
      const GodotTSXVariantCellError cell_err = registry.variant_cells().read(desc->handle, current);
      if (cell_err != JSB_VARIANT_CELL_OK) {
        return make_web_typed_error(
            cell_err == JSB_VARIANT_CELL_WRONG_KIND
                ? GodotTSXTypedError::JSB_TYPE_MISMATCH
                : GodotTSXTypedError::JSB_OBJECT_DISPOSED);
      }
      if (!variant_matches_web_cell_kind(current, desc->handle.kind)) {
        return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
      }
    }
  }

  const WebCompactClassInfo *target_cls = find_web_class(class_id);
  if (target_cls == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  }
  uint32_t method_index = 0;
  const WebCompactMethodInfo *method = resolve_web_method(class_id, method_id, method_index);
  if (method == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  }

  const bool is_static = (method->flags & kWebMethodFlagStatic) != 0;
  GDExtensionObjectPtr target_owner = nullptr;
  if (call_kind == GodotTSXTypedMethodCallKind::STATIC) {
    if (!is_static || method->declaring_class_id != class_id) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  } else if (call_kind == GodotTSXTypedMethodCallKind::SINGLETON) {
    if (is_static || (target_cls->flags & kWebClassFlagSingleton) == 0) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    const StringName singleton_sn(web_string(target_cls->name_offset));
    target_owner = ::godot::gdextension_interface::global_get_singleton(singleton_sn._native_ptr());
    if (target_owner == nullptr) {
      return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
    }
  } else {
    if (is_static) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    if (!registry.is_typed_object_compatible(receiver, class_id, method->declaring_class_id)) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    if ((method->flags & kWebMethodFlagDeferredQueueFree) != 0) {
      if (arg_count != 0 || has_outputs) {
        return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
      }
      // Match native desktop/mobile Node::queue_free() semantics: defer deletion until end-of-frame
      // without prematurely invalidating the handle while remaining frame ticks / _exit_tree run.
      static_cast<Node *>(receiver)->queue_free();
      return GodotTSXTypedCallResult();
    }
    target_owner = receiver->_owner;
  }

  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  if (is_vararg) {
    if (arg_count < int(method->required_arg_count) || arg_count > GODOTTSX_TYPED_MAX_ARGS) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  } else if (arg_count < int(method->required_arg_count) || arg_count > int(method->arg_count)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }

  Variant variant_args[GODOTTSX_TYPED_MAX_ARGS];
  for (int i = 0; i < arg_count; ++i) {
    uint8_t tag = WEB_TYPE_VARIANT;
    uint32_t expected_cls_id = 0;
    bool allow_null_obj = true;
    bool mutable_container = false;
    if (i < int(method->arg_count)) {
      const WebCompactArgSpec &spec = kWebCompactArgs[method->args_offset + uint32_t(i)];
      tag = spec.type_tag;
      expected_cls_id = spec.expected_class_id;
      allow_null_obj = (spec.flags & kWebArgFlagRefCountedObject) != 0 || i >= int(method->required_arg_count);
      mutable_container = (spec.flags & kWebArgFlagMutableContainer) != 0;
    }
    const GodotTSXTypedArgDescriptorV2 *desc = frame.descriptor(i);
    if (desc != nullptr && (desc->flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0 && !mutable_container &&
        (method->flags & kWebMethodFlagUseVariantCallv) == 0) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    if (!decode_web_typed_value_to_variant(
            registry, raw_args[i], tag, expected_cls_id, allow_null_obj, variant_args[i])) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  }

  Variant ret;
  if ((method->flags & kWebMethodFlagUseVariantCallv) != 0) {
    Object *callv_target = receiver != nullptr
        ? receiver
        : (target_owner != nullptr ? ::godot::internal::get_object_instance_binding(target_owner) : nullptr);
    if (callv_target == nullptr) {
      return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
    }
    Array callv_args;
    callv_args.resize(arg_count);
    for (int i = 0; i < arg_count; ++i) {
      callv_args[i] = variant_args[i];
    }
    ret = callv_target->callv(StringName(web_string(method->method_name_offset)), callv_args);
  } else {
    GDExtensionMethodBindPtr mb = s_web_method_bind_cache[method_index];
    if (mb == nullptr) {
      const StringName cls_sn(web_string(method->class_name_offset));
      const StringName m_sn(web_string(method->method_name_offset));
      mb = ::godot::gdextension_interface::classdb_get_method_bind(
          cls_sn._native_ptr(), m_sn._native_ptr(), method->method_hash);
      s_web_method_bind_cache[method_index] = mb;
    }
    if (mb == nullptr) {
      return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
    }
    GDExtensionConstVariantPtr arg_ptrs[GODOTTSX_TYPED_MAX_ARGS];
    for (int i = 0; i < arg_count; ++i) {
      arg_ptrs[i] = &variant_args[i];
    }
    GDExtensionCallError call_error = {};
    ::godot::gdextension_interface::object_method_bind_call(
        mb,
        target_owner,
        arg_count > 0 ? arg_ptrs : nullptr,
        arg_count,
        &ret,
        &call_error);
    if (call_error.error != GDEXTENSION_CALL_OK) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  }

  registry.note_generated_method_dispatch();
  GodotTSXTypedCallResult result = encode_web_return_variant(
      ret,
      method->return_type_tag,
      method->return_class_id,
      (method->flags & kWebMethodFlagObjectReturningVariant) != 0);

  if (has_outputs) {
    for (int i = 0; i < arg_count; ++i) {
      const GodotTSXTypedArgDescriptorV2 *desc = frame.descriptor(i);
      if (desc != nullptr && (desc->flags & GODOTTSX_TYPED_ARG_OUTPUT) != 0) {
        if (!frame.stage_mutation(i, variant_args[i])) {
          frame.clear_mutations();
          return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
        }
      }
    }
    GodotTSXTypedCallResult commit_res = commit_web_output_mutations(registry, frame);
    if (commit_res.error != GodotTSXTypedError::OK) {
      frame.clear_mutations();
      return commit_res;
    }
  }
  return result;
}

GodotTSXTypedCallResult web_compact_call_property_get(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle) {
  if (object_handle == 0) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  Object *receiver = registry.resolve_object_ptr(object_handle, class_id);
  if (receiver == nullptr || receiver->_owner == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  uint32_t prop_index = 0;
  const WebCompactPropertyInfo *prop = resolve_web_property(class_id, property_id, prop_index);
  if (prop == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  }
  if (!registry.is_typed_object_compatible(receiver, class_id, prop->declaring_class_id)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }

  Variant ret;
  if ((prop->flags & kWebPropFlagUseFallback) != 0) {
    ret = receiver->get(StringName(web_string(prop->property_name_offset)));
  } else {
    GDExtensionMethodBindPtr mb = s_web_prop_getter_cache[prop_index];
    if (mb == nullptr) {
      const StringName cls_sn(web_string(prop->getter_class_name_offset));
      const StringName m_sn(web_string(prop->getter_name_offset));
      mb = ::godot::gdextension_interface::classdb_get_method_bind(
          cls_sn._native_ptr(), m_sn._native_ptr(), prop->getter_hash);
      s_web_prop_getter_cache[prop_index] = mb;
    }
    if (mb == nullptr) {
      return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
    }
    const bool has_idx = (prop->flags & kWebPropFlagHasIndex) != 0;
    Variant idx_var;
    GDExtensionConstVariantPtr arg_ptrs[1] = {};
    if (has_idx) {
      idx_var = Variant(int64_t(prop->property_index));
      arg_ptrs[0] = &idx_var;
    }
    GDExtensionCallError call_error = {};
    ::godot::gdextension_interface::object_method_bind_call(
        mb,
        receiver->_owner,
        has_idx ? arg_ptrs : nullptr,
        has_idx ? 1 : 0,
        &ret,
        &call_error);
    if (call_error.error != GDEXTENSION_CALL_OK) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  }
  registry.note_generated_property_dispatch();
  return encode_web_return_variant(ret, prop->value_type_tag, prop->value_class_id, false);
}

GodotTSXTypedCallResult web_compact_call_property_set(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count) {
  if (object_handle == 0) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  Object *receiver = registry.resolve_object_ptr(object_handle, class_id);
  if (receiver == nullptr || receiver->_owner == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  if (!validate_web_object_args_not_disposed(registry, args, arg_count)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  uint32_t prop_index = 0;
  const WebCompactPropertyInfo *prop = resolve_web_property(class_id, property_id, prop_index);
  if (prop == nullptr || (prop->flags & kWebPropFlagReadonly) != 0) {
    return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  }
  if (!registry.is_typed_object_compatible(receiver, class_id, prop->declaring_class_id)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
  if (arg_count != 1 || args == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }

  Variant prop_val;
  const bool allow_null_obj = (prop->flags & kWebPropFlagValueRefCounted) != 0 ||
      (prop->flags & kWebPropFlagUseFallback) != 0 ||
      prop->value_type_tag == WEB_TYPE_OBJECT;
  if (!decode_web_typed_value_to_variant(
          registry, args[0], prop->value_type_tag, prop->value_class_id, allow_null_obj, prop_val)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }

  if ((prop->flags & kWebPropFlagUseFallback) != 0) {
    receiver->set(StringName(web_string(prop->property_name_offset)), prop_val);
  } else {
    GDExtensionMethodBindPtr mb = s_web_prop_setter_cache[prop_index];
    if (mb == nullptr) {
      const StringName cls_sn(web_string(prop->setter_class_name_offset));
      const StringName m_sn(web_string(prop->setter_name_offset));
      mb = ::godot::gdextension_interface::classdb_get_method_bind(
          cls_sn._native_ptr(), m_sn._native_ptr(), prop->setter_hash);
      s_web_prop_setter_cache[prop_index] = mb;
    }
    if (mb == nullptr) {
      return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
    }
    const bool has_idx = (prop->flags & kWebPropFlagHasIndex) != 0;
    Variant idx_var;
    GDExtensionConstVariantPtr arg_ptrs[2] = {};
    if (has_idx) {
      idx_var = Variant(int64_t(prop->property_index));
      arg_ptrs[0] = &idx_var;
      arg_ptrs[1] = &prop_val;
    } else {
      arg_ptrs[0] = &prop_val;
    }
    Variant ignored_ret;
    GDExtensionCallError call_error = {};
    ::godot::gdextension_interface::object_method_bind_call(
        mb,
        receiver->_owner,
        arg_ptrs,
        has_idx ? 2 : 1,
        &ignored_ret,
        &call_error);
    if (call_error.error != GDEXTENSION_CALL_OK) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
  }
  registry.note_generated_property_dispatch();
  return GodotTSXTypedCallResult();
}

GodotTSXTypedCallResult web_compact_call_signal_connect(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t signal_id,
    uint64_t object_handle,
    const GodotTSXTypedValue *args,
    int arg_count) {
  if (object_handle == 0) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  Object *receiver = registry.resolve_object_ptr(object_handle, class_id);
  if (receiver == nullptr || receiver->_owner == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  if (!validate_web_object_args_not_disposed(registry, args, arg_count)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_OBJECT_DISPOSED);
  }
  const WebCompactSignalInfo *sig = resolve_web_signal(class_id, signal_id);
  if (sig == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  }
  if (!registry.is_typed_object_compatible(receiver, class_id, sig->declaring_class_id)) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
  if (arg_count != 1 || args == nullptr) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
  const StringName signal_sn(web_string(sig->signal_name_offset));
  Variant cb_var;
  if (decode_web_typed_value_to_variant(registry, args[0], WEB_TYPE_VARIANT, 0, true, cb_var) &&
      cb_var.get_type() == Variant::CALLABLE) {
    const Callable callable = cb_var;
    if (!callable.is_valid()) {
      return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
    }
    const Error connect_err = receiver->connect(signal_sn, callable);
    if (connect_err == OK ||
        (connect_err == ERR_INVALID_PARAMETER && receiver->is_connected(signal_sn, callable))) {
      return GodotTSXTypedCallResult();
    }
    return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
  }

  String callback_id;
  if (!GodotTSXTypedValueCodec::decode_string(args[0], callback_id) || callback_id.is_empty()) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
  return registry.method_plan_handle_store().connect_signal(
      receiver, signal_sn, callback_id, int64_t(sig->arg_count));
}

bool dispose_v8_typed_godot_bindings(GodotTSXTypedBindingRegistry *, V8TypedObjectArena *) {
  return true;
}

bool drain_v8_function_callable_cleanup(GodotTSXTypedBindingRegistry *) {
  return true;
}

void dispose_javascriptcore_typed_godot_bindings(GodotTSXTypedBindingRegistry *) {}

} // namespace godot
