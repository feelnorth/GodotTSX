#include "web_compact_bindings.h"
#include "godottsx_typed_abi_v2.h"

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
#include <cstring>
#include <new>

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

struct WebCachedAsciiStringNameSlot {
  uint32_t hash;
  uint8_t len;
  bool valid;
  char bytes[64];
  alignas(StringName) uint8_t value_storage[sizeof(StringName)];
};

constexpr uint32_t kWebCachedSnSlots = 64u;
WebCachedAsciiStringNameSlot s_web_cached_sn_slots[kWebCachedSnSlots] = {};

inline StringName resolve_cached_utf8_string_name(const char *ptr, uint32_t len) {
  if (len == 0 || ptr == nullptr) {
    return StringName();
  }
  if (len <= 64u) {
    uint32_t h = 2166136261u;
    bool ascii = true;
    for (uint32_t i = 0; i < len; ++i) {
      const uint8_t c = static_cast<uint8_t>(ptr[i]);
      if (c >= 0x80u) {
        ascii = false;
        break;
      }
      h ^= c;
      h *= 16777619u;
    }
    if (ascii) {
      WebCachedAsciiStringNameSlot &slot = s_web_cached_sn_slots[h & (kWebCachedSnSlots - 1u)];
      StringName *slot_sn = reinterpret_cast<StringName *>(slot.value_storage);
      if (slot.valid && slot.hash == h && slot.len == len && std::memcmp(slot.bytes, ptr, len) == 0) {
        return *slot_sn;
      }
      String s = String::utf8(ptr, static_cast<int64_t>(len));
      StringName sn(s);
      if (slot.valid) {
        *slot_sn = sn;
      } else {
        new (slot.value_storage) StringName(sn);
        slot.valid = true;
      }
      slot.hash = h;
      slot.len = static_cast<uint8_t>(len);
      std::memcpy(slot.bytes, ptr, len);
      return sn;
    }
  }
  return StringName(String::utf8(ptr, static_cast<int64_t>(len)));
}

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

struct WebResolveCacheSlot {
  uint32_t class_id;
  uint32_t member_id;
  uint32_t index;
};

constexpr uint32_t kWebResolveCacheSize = 256u;
WebResolveCacheSlot s_web_method_resolve_cache[kWebResolveCacheSize] = {};
WebResolveCacheSlot s_web_prop_resolve_cache[kWebResolveCacheSize] = {};

inline uint32_t web_resolve_cache_hash(uint32_t class_id, uint32_t member_id) {
  return ((class_id * 2654435761u) ^ (member_id * 2246822519u)) & (kWebResolveCacheSize - 1u);
}

const WebCompactMethodInfo *resolve_web_method(
    uint32_t class_id,
    uint32_t method_id,
    uint32_t &out_index) {
  if (class_id != 0) {
    WebResolveCacheSlot &slot = s_web_method_resolve_cache[web_resolve_cache_hash(class_id, method_id)];
    if (slot.class_id == class_id && slot.member_id == method_id) {
      out_index = slot.index;
      return &kWebCompactMethods[slot.index];
    }
    uint32_t cur = class_id;
    while (cur != 0) {
      const WebCompactMethodInfo *found = find_web_declared_method(cur, method_id, out_index);
      if (found != nullptr) {
        slot.class_id = class_id;
        slot.member_id = method_id;
        slot.index = out_index;
        return found;
      }
      const WebCompactClassInfo *cls = find_web_class(cur);
      if (cls == nullptr) break;
      cur = cls->parent_class_id;
    }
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
  if (class_id != 0) {
    WebResolveCacheSlot &slot = s_web_prop_resolve_cache[web_resolve_cache_hash(class_id, property_id)];
    if (slot.class_id == class_id && slot.member_id == property_id) {
      out_index = slot.index;
      return &kWebCompactProperties[slot.index];
    }
    uint32_t cur = class_id;
    while (cur != 0) {
      const WebCompactPropertyInfo *found = find_web_declared_property(cur, property_id, out_index);
      if (found != nullptr) {
        slot.class_id = class_id;
        slot.member_id = property_id;
        slot.index = out_index;
        return found;
      }
      const WebCompactClassInfo *cls = find_web_class(cur);
      if (cls == nullptr) break;
      cur = cls->parent_class_id;
    }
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
    uint32_t resolved_class_id = typed_ret == nullptr
        ? return_class_id
        : godottsx_typed_class_id_for_object(typed_ret);
    if (resolved_class_id == 0) {
      resolved_class_id = return_class_id != 0 ? return_class_id : JSB_CLASS_OBJECT;
    }
    result.value.typed = GodotTSXTypedValueCodec::encode_object_pointer(resolved_class_id, typed_ret);
    if (typed_ret != nullptr &&
        (generated_godot_typed_class_compatibility(resolved_class_id, JSB_CLASS_REFCOUNTED) == 1 ||
         Object::cast_to<RefCounted>(typed_ret) != nullptr)) {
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
  bool used_direct_mb = false;
  if ((method->flags & kWebMethodFlagUseVariantCallv) == 0 || method->method_hash != 0) {
    GDExtensionMethodBindPtr mb = s_web_method_bind_cache[method_index];
    if (mb == nullptr && method->method_hash != 0) {
      const StringName cls_sn(web_string(method->class_name_offset));
      const StringName m_sn(web_string(method->method_name_offset));
      mb = ::godot::gdextension_interface::classdb_get_method_bind(
          cls_sn._native_ptr(), m_sn._native_ptr(), method->method_hash);
      s_web_method_bind_cache[method_index] = mb;
    }
    if (mb != nullptr) {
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
      used_direct_mb = true;
    } else if ((method->flags & kWebMethodFlagUseVariantCallv) == 0) {
      return make_web_typed_error(GodotTSXTypedError::JSB_METHOD_NOT_BOUND);
    }
  }
  if (!used_direct_mb) {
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

GodotTSXTypedCallResult web_compact_call_signal_disconnect(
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
    if (receiver->is_connected(signal_sn, callable)) {
      receiver->disconnect(signal_sn, callable);
    }
    return GodotTSXTypedCallResult();
  }

  String callback_id;
  if (!GodotTSXTypedValueCodec::decode_string(args[0], callback_id) || callback_id.is_empty()) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
  return registry.method_plan_handle_store().disconnect_signal(
      receiver, signal_sn, callback_id, int64_t(sig->arg_count));
}

GodotTSXTypedCallResult web_compact_call_signal_is_connected(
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
    GodotTSXTypedCallResult res;
    res.value.kind = GodotTSXTypedReturnKind::BOOL;
    res.value.typed = GodotTSXTypedValueCodec::encode_bool(receiver->is_connected(signal_sn, callable));
    return res;
  }

  String callback_id;
  if (!GodotTSXTypedValueCodec::decode_string(args[0], callback_id) || callback_id.is_empty()) {
    return make_web_typed_error(GodotTSXTypedError::JSB_TYPE_MISMATCH);
  }
  return registry.method_plan_handle_store().is_signal_connected(
      receiver, signal_sn, callback_id, int64_t(sig->arg_count));
}

bool dispose_v8_typed_godot_bindings(GodotTSXTypedBindingRegistry *, V8TypedObjectArena *) {
  return true;
}

bool drain_v8_function_callable_cleanup(GodotTSXTypedBindingRegistry *) {
  return true;
}

void dispose_javascriptcore_typed_godot_bindings(GodotTSXTypedBindingRegistry *) {}

void web_compact_clear_cached_string_names() {
  for (uint32_t i = 0; i < kWebCachedSnSlots; ++i) {
    if (s_web_cached_sn_slots[i].valid) {
      reinterpret_cast<StringName *>(s_web_cached_sn_slots[i].value_storage)->~StringName();
      s_web_cached_sn_slots[i].valid = false;
      s_web_cached_sn_slots[i].len = 0;
      s_web_cached_sn_slots[i].hash = 0;
    }
  }
}

GodotTSXTypedCallResult web_compact_encode_slow_return(
    const Variant &ret,
    uint8_t return_type_tag,
    uint32_t return_class_id,
    bool object_returning_variant) {
  return encode_web_return_variant(ret, return_type_tag, return_class_id, object_returning_variant);
}

static inline int32_t write_fast_string_to_buf(
    const String &s,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id) {
  if (str_buf != nullptr && str_buf_size > 0) {
    const GDExtensionInt utf8_len = ::godot::gdextension_interface::string_to_utf8_chars(
        s._native_ptr(),
        reinterpret_cast<char *>(str_buf),
        static_cast<GDExtensionInt>(str_buf_size));
    if (utf8_len >= 0 && static_cast<uint32_t>(utf8_len) <= str_buf_size) {
      out_f64[0] = static_cast<double>(utf8_len);
      return 11; // JSB_FAST_RET_STRING
    }
  } else if (s.is_empty()) {
    out_f64[0] = 0.0;
    return 11; // JSB_FAST_RET_STRING
  }
  if (out_slow_variant != nullptr) *out_slow_variant = Variant(s);
  if (out_slow_type_tag != nullptr) *out_slow_type_tag = WEB_TYPE_STRING;
  if (out_slow_class_id != nullptr) *out_slow_class_id = 0;
  return kWebFastRetSlowVariant;
}

int32_t web_compact_fast_get_prop(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id) {
  if (object_handle == 0) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  Object *receiver = registry.resolve_object_ptr(object_handle, class_id);
  if (receiver == nullptr || receiver->_owner == nullptr) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  uint32_t prop_index = 0;
  const WebCompactPropertyInfo *prop = resolve_web_property(class_id, property_id, prop_index);
  if (prop == nullptr) {
    return JSB_TYPED_ABI_METHOD_FAILED;
  }
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  if (!registry.is_typed_object_compatible(receiver, class_id, prop->declaring_class_id)) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
#endif
  if ((prop->flags & (kWebPropFlagUseFallback | kWebPropFlagHasIndex)) != 0) {
    return kWebFastRetNeedSlowPath;
  }
  GDExtensionMethodBindPtr mb = s_web_prop_getter_cache[prop_index];
  if (mb == nullptr) {
    const StringName cls_sn(web_string(prop->getter_class_name_offset));
    const StringName m_sn(web_string(prop->getter_name_offset));
    mb = ::godot::gdextension_interface::classdb_get_method_bind(
        cls_sn._native_ptr(), m_sn._native_ptr(), prop->getter_hash);
    s_web_prop_getter_cache[prop_index] = mb;
  }
  if (mb == nullptr) {
    return JSB_TYPED_ABI_METHOD_FAILED;
  }

  switch (prop->value_type_tag) {
    case WEB_TYPE_BOOL: {
      const bool v = ::godot::internal::_call_native_mb_ret<bool>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      out_f64[0] = v ? 1.0 : 0.0;
      return 1;
    }
    case WEB_TYPE_INT: {
      const int64_t v = ::godot::internal::_call_native_mb_ret<int64_t>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      if (v >= -0x1fffffffffffffLL && v <= 0x1fffffffffffffLL) {
        out_f64[0] = static_cast<double>(v);
        return 2;
      }
      if (out_slow_variant != nullptr) *out_slow_variant = Variant(v);
      if (out_slow_type_tag != nullptr) *out_slow_type_tag = WEB_TYPE_INT;
      if (out_slow_class_id != nullptr) *out_slow_class_id = 0;
      return kWebFastRetSlowVariant;
    }
    case WEB_TYPE_FLOAT: {
      const double v = ::godot::internal::_call_native_mb_ret<double>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      out_f64[0] = v;
      return 3;
    }
    case WEB_TYPE_VECTOR2: {
      const Vector2 v = ::godot::internal::_call_native_mb_ret<Vector2>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      out_f64[0] = v.x;
      out_f64[1] = v.y;
      return 4;
    }
    case WEB_TYPE_VECTOR3: {
      const Vector3 v = ::godot::internal::_call_native_mb_ret<Vector3>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      out_f64[0] = v.x;
      out_f64[1] = v.y;
      out_f64[2] = v.z;
      return 5;
    }
    case WEB_TYPE_VECTOR4: {
      const Vector4 v = ::godot::internal::_call_native_mb_ret<Vector4>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      out_f64[0] = v.x;
      out_f64[1] = v.y;
      out_f64[2] = v.z;
      out_f64[3] = v.w;
      return 8;
    }
    case WEB_TYPE_QUATERNION: {
      const Quaternion v = ::godot::internal::_call_native_mb_ret<Quaternion>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      out_f64[0] = v.x;
      out_f64[1] = v.y;
      out_f64[2] = v.z;
      out_f64[3] = v.w;
      return 9;
    }
    case WEB_TYPE_COLOR: {
      const Color v = ::godot::internal::_call_native_mb_ret<Color>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      out_f64[0] = v.r;
      out_f64[1] = v.g;
      out_f64[2] = v.b;
      out_f64[3] = v.a;
      return 10;
    }
    case WEB_TYPE_STRING: {
      const String s = ::godot::internal::_call_native_mb_ret<String>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      return write_fast_string_to_buf(s, out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    case WEB_TYPE_STRING_NAME: {
      const StringName sn = ::godot::internal::_call_native_mb_ret<StringName>(mb, receiver->_owner);
      const String s(sn);
      registry.note_generated_property_dispatch();
      return write_fast_string_to_buf(s, out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    case WEB_TYPE_OBJECT: {
      if ((prop->flags & kWebPropFlagValueRefCounted) != 0) {
        return kWebFastRetNeedSlowPath;
      }
      Object *obj = ::godot::internal::_call_native_mb_ret_obj<Object>(mb, receiver->_owner);
      registry.note_generated_property_dispatch();
      if (obj == nullptr) {
        return 0;
      }
      const uint32_t cid = godottsx_typed_class_id_for_object(obj);
      const uint64_t h = registry.bind_object(obj, cid, false);
      if (h == 0) {
        return 0;
      }
      out_f64[0] = static_cast<double>(uint32_t(h));
      out_f64[1] = static_cast<double>(uint32_t(h >> 32u));
      out_f64[2] = static_cast<double>(cid);
      return 6;
    }
    default:
      return kWebFastRetNeedSlowPath;
  }
}

int32_t web_compact_fast_call_str_obj(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const char *str_ptr,
    uint32_t str_len,
    uint32_t arg_class_id,
    uint64_t arg_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var) {
  if (object_handle == 0) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  Object *receiver = registry.resolve_object_ptr(object_handle, class_id);
  if (receiver == nullptr || receiver->_owner == nullptr) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  Object *arg_obj = nullptr;
  if (arg_handle != 0) {
    arg_obj = registry.resolve_object_ptr(arg_handle, arg_class_id);
    if (arg_obj == nullptr) {
      return JSB_TYPED_ABI_OBJECT_DISPOSED;
    }
  }
  uint32_t method_index = 0;
  const WebCompactMethodInfo *method = resolve_web_method(class_id, method_id, method_index);
  if (method == nullptr) {
    return JSB_TYPED_ABI_METHOD_FAILED;
  }
  if ((method->flags & kWebMethodFlagStatic) != 0) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  if (!registry.is_typed_object_compatible(receiver, class_id, method->declaring_class_id)) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
#endif
  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  if (is_vararg) {
    if (2 < int(method->required_arg_count)) {
      return JSB_TYPED_ABI_TYPE_MISMATCH;
    }
  } else if (2 < int(method->required_arg_count) || 2 > int(method->arg_count)) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }

  uint8_t tag0 = WEB_TYPE_VARIANT;
  if (0 < int(method->arg_count)) {
    tag0 = kWebCompactArgs[method->args_offset].type_tag;
  }
  Variant v0;
  if (tag0 == WEB_TYPE_STRING_NAME) {
    v0 = resolve_cached_utf8_string_name(str_ptr, str_len);
  } else if (tag0 == WEB_TYPE_STRING || tag0 == WEB_TYPE_VARIANT) {
    v0 = str_len > 0 && str_ptr != nullptr ? String::utf8(str_ptr, static_cast<int64_t>(str_len)) : String();
  } else if (tag0 == WEB_TYPE_NODE_PATH) {
    v0 = NodePath(str_len > 0 && str_ptr != nullptr ? String::utf8(str_ptr, static_cast<int64_t>(str_len)) : String());
  } else {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }

  uint8_t tag1 = WEB_TYPE_VARIANT;
  uint32_t expected_cls1 = 0;
  bool allow_null1 = true;
  if (1 < int(method->arg_count)) {
    const WebCompactArgSpec &spec1 = kWebCompactArgs[method->args_offset + 1u];
    tag1 = spec1.type_tag;
    expected_cls1 = spec1.expected_class_id;
    allow_null1 = (spec1.flags & kWebArgFlagRefCountedObject) != 0 || 1 >= int(method->required_arg_count);
  }
  Variant v1;
  if (tag1 == WEB_TYPE_VARIANT) {
    v1 = arg_obj;
  } else if (tag1 == WEB_TYPE_OBJECT) {
    if (arg_obj == nullptr) {
      if (!allow_null1) {
        return JSB_TYPED_ABI_TYPE_MISMATCH;
      }
      v1 = Variant();
    } else {
      if (expected_cls1 != 0 && !registry.is_typed_object_compatible(arg_obj, arg_class_id, expected_cls1)) {
        return JSB_TYPED_ABI_TYPE_MISMATCH;
      }
      v1 = arg_obj;
    }
  } else {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }

  Variant ret;
  bool used_direct_mb = false;
  if ((method->flags & kWebMethodFlagUseVariantCallv) == 0 || method->method_hash != 0) {
    GDExtensionMethodBindPtr mb = s_web_method_bind_cache[method_index];
    if (mb == nullptr && method->method_hash != 0) {
      const StringName cls_sn(web_string(method->class_name_offset));
      const StringName m_sn(web_string(method->method_name_offset));
      mb = ::godot::gdextension_interface::classdb_get_method_bind(
          cls_sn._native_ptr(), m_sn._native_ptr(), method->method_hash);
      s_web_method_bind_cache[method_index] = mb;
    }
    if (mb != nullptr) {
      GDExtensionConstVariantPtr arg_ptrs[2] = { &v0, &v1 };
      GDExtensionCallError call_error = {};
      ::godot::gdextension_interface::object_method_bind_call(
          mb, receiver->_owner, arg_ptrs, 2, &ret, &call_error);
      if (call_error.error != GDEXTENSION_CALL_OK) {
        return JSB_TYPED_ABI_TYPE_MISMATCH;
      }
      used_direct_mb = true;
    } else if ((method->flags & kWebMethodFlagUseVariantCallv) == 0) {
      return JSB_TYPED_ABI_METHOD_FAILED;
    }
  }
  if (!used_direct_mb) {
    Array callv_args;
    callv_args.resize(2);
    callv_args[0] = v0;
    callv_args[1] = v1;
    ret = receiver->callv(StringName(web_string(method->method_name_offset)), callv_args);
  }

  registry.note_generated_method_dispatch();
  switch (method->return_type_tag) {
    case WEB_TYPE_VOID:
      return 0;
    case WEB_TYPE_BOOL:
      out_f64[0] = bool(ret) ? 1.0 : 0.0;
      return 1;
    case WEB_TYPE_INT: {
      const int64_t iv = int64_t(ret);
      if (iv >= -0x1fffffffffffffLL && iv <= 0x1fffffffffffffLL) {
        out_f64[0] = static_cast<double>(iv);
        return 2;
      }
      break;
    }
    case WEB_TYPE_FLOAT:
      out_f64[0] = double(ret);
      return 3;
    case WEB_TYPE_STRING:
    case WEB_TYPE_STRING_NAME: {
      const String s = ret;
      return write_fast_string_to_buf(s, out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    default:
      break;
  }
  if (out_slow_variant != nullptr) *out_slow_variant = ret;
  if (out_slow_type_tag != nullptr) *out_slow_type_tag = method->return_type_tag;
  if (out_slow_class_id != nullptr) *out_slow_class_id = method->return_class_id;
  if (out_slow_obj_ret_var != nullptr) *out_slow_obj_ret_var = (method->flags & kWebMethodFlagObjectReturningVariant) != 0;
  return kWebFastRetSlowVariant;
}

static inline int32_t resolve_fast_prop_setter(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    Object *&out_receiver,
    const WebCompactPropertyInfo *&out_prop,
    GDExtensionMethodBindPtr &out_mb) {
  if (object_handle == 0) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  Object *receiver = registry.resolve_object_ptr(object_handle, class_id);
  if (receiver == nullptr || receiver->_owner == nullptr) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  uint32_t prop_index = 0;
  const WebCompactPropertyInfo *prop = resolve_web_property(class_id, property_id, prop_index);
  if (prop == nullptr || (prop->flags & kWebPropFlagReadonly) != 0) {
    return JSB_TYPED_ABI_METHOD_FAILED;
  }
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  if (!registry.is_typed_object_compatible(receiver, class_id, prop->declaring_class_id)) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
#endif
  if ((prop->flags & (kWebPropFlagUseFallback | kWebPropFlagHasIndex)) != 0) {
    return kWebFastRetNeedSlowPath;
  }
  GDExtensionMethodBindPtr mb = s_web_prop_setter_cache[prop_index];
  if (mb == nullptr) {
    const StringName cls_sn(web_string(prop->setter_class_name_offset));
    const StringName m_sn(web_string(prop->setter_name_offset));
    mb = ::godot::gdextension_interface::classdb_get_method_bind(
        cls_sn._native_ptr(), m_sn._native_ptr(), prop->setter_hash);
    s_web_prop_setter_cache[prop_index] = mb;
  }
  if (mb == nullptr) {
    return JSB_TYPED_ABI_METHOD_FAILED;
  }
  out_receiver = receiver;
  out_prop = prop;
  out_mb = mb;
  return JSB_TYPED_ABI_OK;
}

int32_t web_compact_fast_set_bool(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    bool value) {
  Object *receiver = nullptr;
  const WebCompactPropertyInfo *prop = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_prop_setter(registry, class_id, property_id, object_handle, receiver, prop, mb);
  if (st != JSB_TYPED_ABI_OK) return st;
  if (prop->value_type_tag != WEB_TYPE_BOOL) {
    return kWebFastRetNeedSlowPath;
  }
  uint8_t enc = 0;
  PtrToArg<bool>::encode(value, &enc);
  ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &enc);
  registry.note_generated_property_dispatch();
  return JSB_TYPED_ABI_OK;
}

int32_t web_compact_fast_set_number(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double value,
    bool is_int) {
  Object *receiver = nullptr;
  const WebCompactPropertyInfo *prop = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_prop_setter(registry, class_id, property_id, object_handle, receiver, prop, mb);
  if (st != JSB_TYPED_ABI_OK) return st;
  if (prop->value_type_tag == WEB_TYPE_FLOAT) {
    double enc = value;
    ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &enc);
    registry.note_generated_property_dispatch();
    return JSB_TYPED_ABI_OK;
  }
  if (prop->value_type_tag == WEB_TYPE_INT && is_int) {
    int64_t enc = static_cast<int64_t>(value);
    ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &enc);
    registry.note_generated_property_dispatch();
    return JSB_TYPED_ABI_OK;
  }
  return kWebFastRetNeedSlowPath;
}

int32_t web_compact_fast_set_vec2(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double x,
    double y) {
  Object *receiver = nullptr;
  const WebCompactPropertyInfo *prop = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_prop_setter(registry, class_id, property_id, object_handle, receiver, prop, mb);
  if (st != JSB_TYPED_ABI_OK) return st;
  if (prop->value_type_tag != WEB_TYPE_VECTOR2) {
    return kWebFastRetNeedSlowPath;
  }
  const Vector2 v(x, y);
  ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &v);
  registry.note_generated_property_dispatch();
  return JSB_TYPED_ABI_OK;
}

int32_t web_compact_fast_set_vec3(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double x,
    double y,
    double z) {
  Object *receiver = nullptr;
  const WebCompactPropertyInfo *prop = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_prop_setter(registry, class_id, property_id, object_handle, receiver, prop, mb);
  if (st != JSB_TYPED_ABI_OK) return st;
  if (prop->value_type_tag != WEB_TYPE_VECTOR3) {
    return kWebFastRetNeedSlowPath;
  }
  const Vector3 v(x, y, z);
  ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &v);
  registry.note_generated_property_dispatch();
  return JSB_TYPED_ABI_OK;
}

int32_t web_compact_fast_set_vec4(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    double a,
    double b,
    double c,
    double d,
    int32_t kind) {
  Object *receiver = nullptr;
  const WebCompactPropertyInfo *prop = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_prop_setter(registry, class_id, property_id, object_handle, receiver, prop, mb);
  if (st != JSB_TYPED_ABI_OK) return st;
  if (kind == 1 && prop->value_type_tag == WEB_TYPE_QUATERNION) {
    const Quaternion q(a, b, c, d);
    ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &q);
    registry.note_generated_property_dispatch();
    return JSB_TYPED_ABI_OK;
  }
  if (kind == 2 && prop->value_type_tag == WEB_TYPE_COLOR) {
    const Color col(a, b, c, d);
    ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &col);
    registry.note_generated_property_dispatch();
    return JSB_TYPED_ABI_OK;
  }
  if (kind == 0 && prop->value_type_tag == WEB_TYPE_VECTOR4) {
    const Vector4 v(a, b, c, d);
    ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &v);
    registry.note_generated_property_dispatch();
    return JSB_TYPED_ABI_OK;
  }
  return kWebFastRetNeedSlowPath;
}

int32_t web_compact_fast_set_str(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    const char *str_ptr,
    uint32_t str_len) {
  Object *receiver = nullptr;
  const WebCompactPropertyInfo *prop = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_prop_setter(registry, class_id, property_id, object_handle, receiver, prop, mb);
  if (st != JSB_TYPED_ABI_OK) return st;
  if (prop->value_type_tag == WEB_TYPE_STRING) {
    const String s = str_len > 0 && str_ptr != nullptr ? String::utf8(str_ptr, static_cast<int64_t>(str_len)) : String();
    ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &s);
    registry.note_generated_property_dispatch();
    return JSB_TYPED_ABI_OK;
  }
  if (prop->value_type_tag == WEB_TYPE_STRING_NAME) {
    const StringName sn = resolve_cached_utf8_string_name(str_ptr, str_len);
    ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &sn);
    registry.note_generated_property_dispatch();
    return JSB_TYPED_ABI_OK;
  }
  return kWebFastRetNeedSlowPath;
}

int32_t web_compact_fast_set_obj(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t property_id,
    uint64_t object_handle,
    uint32_t arg_class_id,
    uint64_t arg_handle) {
  Object *receiver = nullptr;
  const WebCompactPropertyInfo *prop = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_prop_setter(registry, class_id, property_id, object_handle, receiver, prop, mb);
  if (st != JSB_TYPED_ABI_OK) return st;
  if (prop->value_type_tag != WEB_TYPE_OBJECT || (prop->flags & kWebPropFlagValueRefCounted) != 0) {
    return kWebFastRetNeedSlowPath;
  }
  Object *arg_obj = nullptr;
  if (arg_handle != 0) {
    arg_obj = registry.resolve_object_ptr(arg_handle, arg_class_id);
    if (arg_obj == nullptr) {
      return JSB_TYPED_ABI_OBJECT_DISPOSED;
    }
    const uint32_t actual_class_id = arg_class_id != 0
        ? arg_class_id
        : godottsx_typed_class_id_for_object(arg_obj);
    if (prop->value_class_id != 0 &&
        !registry.is_typed_object_compatible(arg_obj, actual_class_id, prop->value_class_id)) {
      return JSB_TYPED_ABI_TYPE_MISMATCH;
    }
  }
  GDExtensionObjectPtr arg_owner = arg_obj != nullptr ? arg_obj->_owner : nullptr;
  ::godot::internal::_call_native_mb_no_ret(mb, receiver->_owner, &arg_owner);
  registry.note_generated_property_dispatch();
  return JSB_TYPED_ABI_OK;
}

static inline int32_t resolve_fast_instance_method(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    int argc,
    Object *&out_receiver,
    const WebCompactMethodInfo *&out_method,
    GDExtensionMethodBindPtr &out_mb) {
  if (object_handle == 0) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  Object *receiver = registry.resolve_object_ptr(object_handle, class_id);
  if (receiver == nullptr || receiver->_owner == nullptr) {
    return JSB_TYPED_ABI_OBJECT_DISPOSED;
  }
  uint32_t method_index = 0;
  const WebCompactMethodInfo *method = resolve_web_method(class_id, method_id, method_index);
  if (method == nullptr) {
    return JSB_TYPED_ABI_METHOD_FAILED;
  }
  if ((method->flags & kWebMethodFlagStatic) != 0) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  if (!registry.is_typed_object_compatible(receiver, class_id, method->declaring_class_id)) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
#endif
  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  if (is_vararg) {
    if (argc < int(method->required_arg_count)) {
      return JSB_TYPED_ABI_TYPE_MISMATCH;
    }
  } else if (argc < int(method->required_arg_count) || argc > int(method->arg_count)) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
  if ((method->flags & kWebMethodFlagUseVariantCallv) != 0 && method->method_hash == 0) {
    return kWebFastRetNeedSlowPath;
  }
  GDExtensionMethodBindPtr mb = s_web_method_bind_cache[method_index];
  if (mb == nullptr && method->method_hash != 0) {
    const StringName cls_sn(web_string(method->class_name_offset));
    const StringName m_sn(web_string(method->method_name_offset));
    mb = ::godot::gdextension_interface::classdb_get_method_bind(
        cls_sn._native_ptr(), m_sn._native_ptr(), method->method_hash);
    s_web_method_bind_cache[method_index] = mb;
  }
  if (mb == nullptr) {
    return (method->flags & kWebMethodFlagUseVariantCallv) != 0
        ? kWebFastRetNeedSlowPath
        : JSB_TYPED_ABI_METHOD_FAILED;
  }
  out_receiver = receiver;
  out_method = method;
  out_mb = mb;
  return JSB_TYPED_ABI_OK;
}

static inline bool web_method_can_ptrcall_return(const WebCompactMethodInfo *method) {
  if ((method->flags & kWebMethodFlagObjectReturningVariant) != 0) {
    return false;
  }
  switch (method->return_type_tag) {
    case WEB_TYPE_VOID:
    case WEB_TYPE_BOOL:
    case WEB_TYPE_INT:
    case WEB_TYPE_FLOAT:
    case WEB_TYPE_VECTOR2:
    case WEB_TYPE_VECTOR3:
    case WEB_TYPE_VECTOR4:
    case WEB_TYPE_QUATERNION:
    case WEB_TYPE_COLOR:
    case WEB_TYPE_STRING:
    case WEB_TYPE_STRING_NAME:
      return true;
    case WEB_TYPE_OBJECT:
      return method->return_class_id != 0 &&
          method->return_class_id != JSB_CLASS_OBJECT &&
          generated_godot_typed_class_compatibility(method->return_class_id, JSB_CLASS_REFCOUNTED) == 0;
    default:
      return false;
  }
}

static int32_t invoke_web_fast_ptrcall_return(
    GodotTSXTypedBindingRegistry &registry,
    const WebCompactMethodInfo *method,
    GDExtensionMethodBindPtr mb,
    GDExtensionObjectPtr owner,
    const GDExtensionConstTypePtr *arg_ptrs,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id) {
  switch (method->return_type_tag) {
    case WEB_TYPE_VOID:
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, nullptr);
      registry.note_generated_method_dispatch();
      return 0;
    case WEB_TYPE_BOOL: {
      uint8_t ret = 0;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      out_f64[0] = ret != 0 ? 1.0 : 0.0;
      return 1;
    }
    case WEB_TYPE_INT: {
      int64_t ret = 0;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      if (ret >= -0x1fffffffffffffLL && ret <= 0x1fffffffffffffLL) {
        out_f64[0] = static_cast<double>(ret);
        return 2;
      }
      if (out_slow_variant != nullptr) *out_slow_variant = Variant(ret);
      if (out_slow_type_tag != nullptr) *out_slow_type_tag = WEB_TYPE_INT;
      if (out_slow_class_id != nullptr) *out_slow_class_id = 0;
      return kWebFastRetSlowVariant;
    }
    case WEB_TYPE_FLOAT: {
      double ret = 0.0;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      out_f64[0] = ret;
      return 3;
    }
    case WEB_TYPE_VECTOR2: {
      Vector2 ret;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      out_f64[0] = ret.x;
      out_f64[1] = ret.y;
      return 4;
    }
    case WEB_TYPE_VECTOR3: {
      Vector3 ret;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      out_f64[0] = ret.x;
      out_f64[1] = ret.y;
      out_f64[2] = ret.z;
      return 5;
    }
    case WEB_TYPE_VECTOR4: {
      Vector4 ret;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      out_f64[0] = ret.x;
      out_f64[1] = ret.y;
      out_f64[2] = ret.z;
      out_f64[3] = ret.w;
      return 8;
    }
    case WEB_TYPE_QUATERNION: {
      Quaternion ret;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      out_f64[0] = ret.x;
      out_f64[1] = ret.y;
      out_f64[2] = ret.z;
      out_f64[3] = ret.w;
      return 9;
    }
    case WEB_TYPE_COLOR: {
      Color ret;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      out_f64[0] = ret.r;
      out_f64[1] = ret.g;
      out_f64[2] = ret.b;
      out_f64[3] = ret.a;
      return 10;
    }
    case WEB_TYPE_STRING: {
      String ret;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      return write_fast_string_to_buf(
          ret, out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    case WEB_TYPE_STRING_NAME: {
      StringName ret;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &ret);
      registry.note_generated_method_dispatch();
      return write_fast_string_to_buf(
          String(ret), out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    case WEB_TYPE_OBJECT: {
      GodotObject *raw = nullptr;
      ::godot::gdextension_interface::object_method_bind_ptrcall(mb, owner, arg_ptrs, &raw);
      registry.note_generated_method_dispatch();
      if (raw == nullptr) {
        return kWebFastRetNullObject;
      }
      Object *obj = reinterpret_cast<Object *>(::godot::internal::get_object_instance_binding(raw));
      if (obj == nullptr) {
        return kWebFastRetNullObject;
      }
      const uint32_t cid = godottsx_typed_class_id_for_object(obj);
      const uint64_t h = registry.bind_object(obj, cid, false);
      if (h == 0) {
        return kWebFastRetNullObject;
      }
      out_f64[0] = static_cast<double>(uint32_t(h));
      out_f64[1] = static_cast<double>(uint32_t(h >> 32u));
      out_f64[2] = static_cast<double>(cid);
      return 6;
    }
    default:
      return kWebFastRetNeedSlowPath;
  }
}

static int32_t encode_web_fast_variant_call_return(
    GodotTSXTypedBindingRegistry &registry,
    const WebCompactMethodInfo *method,
    const Variant &ret,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var) {
  registry.note_generated_method_dispatch();
  switch (method->return_type_tag) {
    case WEB_TYPE_VOID:
      return 0;
    case WEB_TYPE_BOOL:
      out_f64[0] = bool(ret) ? 1.0 : 0.0;
      return 1;
    case WEB_TYPE_INT: {
      const int64_t iv = int64_t(ret);
      if (iv >= -0x1fffffffffffffLL && iv <= 0x1fffffffffffffLL) {
        out_f64[0] = static_cast<double>(iv);
        return 2;
      }
      break;
    }
    case WEB_TYPE_FLOAT:
      out_f64[0] = double(ret);
      return 3;
    case WEB_TYPE_VECTOR2: {
      const Vector2 v = ret;
      out_f64[0] = v.x;
      out_f64[1] = v.y;
      return 4;
    }
    case WEB_TYPE_VECTOR3: {
      const Vector3 v = ret;
      out_f64[0] = v.x;
      out_f64[1] = v.y;
      out_f64[2] = v.z;
      return 5;
    }
    case WEB_TYPE_COLOR: {
      const Color c = ret;
      out_f64[0] = c.r;
      out_f64[1] = c.g;
      out_f64[2] = c.b;
      out_f64[3] = c.a;
      return 10;
    }
    case WEB_TYPE_STRING:
    case WEB_TYPE_STRING_NAME: {
      const String s = ret;
      return write_fast_string_to_buf(
          s, out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    case WEB_TYPE_OBJECT: {
      Object *obj = ret;
      if (obj == nullptr) {
        return kWebFastRetNullObject;
      }
      const uint32_t cid = godottsx_typed_class_id_for_object(obj);
      const uint64_t h = registry.bind_object(obj, cid, false);
      if (h == 0) {
        return kWebFastRetNullObject;
      }
      out_f64[0] = static_cast<double>(uint32_t(h));
      out_f64[1] = static_cast<double>(uint32_t(h >> 32u));
      out_f64[2] = static_cast<double>(cid);
      return 6;
    }
    default:
      break;
  }
  if (out_slow_variant != nullptr) *out_slow_variant = ret;
  if (out_slow_type_tag != nullptr) *out_slow_type_tag = method->return_type_tag;
  if (out_slow_class_id != nullptr) *out_slow_class_id = method->return_class_id;
  if (out_slow_obj_ret_var != nullptr) {
    *out_slow_obj_ret_var = (method->flags & kWebMethodFlagObjectReturningVariant) != 0;
  }
  return kWebFastRetSlowVariant;
}

int32_t web_compact_fast_call_0(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var) {
  Object *receiver = nullptr;
  const WebCompactMethodInfo *method = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_instance_method(
      registry, class_id, method_id, object_handle, 0, receiver, method, mb);
  if (st != JSB_TYPED_ABI_OK) return st;

  if ((method->flags & kWebMethodFlagDeferredQueueFree) != 0) {
    static_cast<Node *>(receiver)->queue_free();
    return 0;
  }

  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  if (!is_vararg && method->arg_count == 0 && web_method_can_ptrcall_return(method)) {
    return invoke_web_fast_ptrcall_return(
        registry, method, mb, receiver->_owner, nullptr,
        out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
  }

  Variant ret;
  GDExtensionCallError call_error = {};
  ::godot::gdextension_interface::object_method_bind_call(
      mb, receiver->_owner, nullptr, 0, &ret, &call_error);
  if (call_error.error != GDEXTENSION_CALL_OK) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
  return encode_web_fast_variant_call_return(
      registry, method, ret, out_f64, str_buf, str_buf_size,
      out_slow_variant, out_slow_type_tag, out_slow_class_id, out_slow_obj_ret_var);
}

int32_t web_compact_fast_call_1_num(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double value,
    bool is_bool,
    bool is_int,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var) {
  Object *receiver = nullptr;
  const WebCompactMethodInfo *method = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_instance_method(
      registry, class_id, method_id, object_handle, 1, receiver, method, mb);
  if (st != JSB_TYPED_ABI_OK) return st;

  const uint8_t tag0 = method->arg_count >= 1
      ? kWebCompactArgs[method->args_offset].type_tag
      : WEB_TYPE_VARIANT;
  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  const bool exact_ptrcall = !is_vararg && method->arg_count == 1 && web_method_can_ptrcall_return(method);

  if (exact_ptrcall) {
    if (tag0 == WEB_TYPE_BOOL && is_bool) {
      uint8_t enc = 0;
      PtrToArg<bool>::encode(value != 0.0, &enc);
      const GDExtensionConstTypePtr arg_ptrs[1] = { &enc };
      return invoke_web_fast_ptrcall_return(
          registry, method, mb, receiver->_owner, arg_ptrs,
          out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    if (tag0 == WEB_TYPE_FLOAT && !is_bool) {
      double enc = value;
      const GDExtensionConstTypePtr arg_ptrs[1] = { &enc };
      return invoke_web_fast_ptrcall_return(
          registry, method, mb, receiver->_owner, arg_ptrs,
          out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    if (tag0 == WEB_TYPE_INT && is_int && !is_bool) {
      int64_t enc = static_cast<int64_t>(value);
      const GDExtensionConstTypePtr arg_ptrs[1] = { &enc };
      return invoke_web_fast_ptrcall_return(
          registry, method, mb, receiver->_owner, arg_ptrs,
          out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
  }

  Variant v0;
  if (tag0 == WEB_TYPE_BOOL) {
    if (!is_bool) return kWebFastRetNeedSlowPath;
    v0 = Variant(value != 0.0);
  } else if (tag0 == WEB_TYPE_FLOAT) {
    if (is_bool) return kWebFastRetNeedSlowPath;
    v0 = Variant(value);
  } else if (tag0 == WEB_TYPE_INT) {
    if (is_bool || !is_int) return kWebFastRetNeedSlowPath;
    v0 = Variant(static_cast<int64_t>(value));
  } else if (tag0 == WEB_TYPE_VARIANT) {
    if (is_bool) v0 = Variant(value != 0.0);
    else if (is_int) v0 = Variant(static_cast<int64_t>(value));
    else v0 = Variant(value);
  } else {
    return kWebFastRetNeedSlowPath;
  }

  Variant ret;
  GDExtensionConstVariantPtr arg_ptrs[1] = { &v0 };
  GDExtensionCallError call_error = {};
  ::godot::gdextension_interface::object_method_bind_call(
      mb, receiver->_owner, arg_ptrs, 1, &ret, &call_error);
  if (call_error.error != GDEXTENSION_CALL_OK) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
  return encode_web_fast_variant_call_return(
      registry, method, ret, out_f64, str_buf, str_buf_size,
      out_slow_variant, out_slow_type_tag, out_slow_class_id, out_slow_obj_ret_var);
}

int32_t web_compact_fast_call_1_str(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    const char *str_ptr,
    uint32_t str_len,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var) {
  Object *receiver = nullptr;
  const WebCompactMethodInfo *method = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_instance_method(
      registry, class_id, method_id, object_handle, 1, receiver, method, mb);
  if (st != JSB_TYPED_ABI_OK) return st;

  const uint8_t tag0 = method->arg_count >= 1
      ? kWebCompactArgs[method->args_offset].type_tag
      : WEB_TYPE_VARIANT;
  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  const bool exact_ptrcall = !is_vararg && method->arg_count == 1 && web_method_can_ptrcall_return(method);

  if (exact_ptrcall) {
    if (tag0 == WEB_TYPE_STRING_NAME) {
      const StringName sn = resolve_cached_utf8_string_name(str_ptr, str_len);
      const GDExtensionConstTypePtr arg_ptrs[1] = { &sn };
      return invoke_web_fast_ptrcall_return(
          registry, method, mb, receiver->_owner, arg_ptrs,
          out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    if (tag0 == WEB_TYPE_STRING) {
      const String s = str_len > 0 && str_ptr != nullptr
          ? String::utf8(str_ptr, static_cast<int64_t>(str_len))
          : String();
      const GDExtensionConstTypePtr arg_ptrs[1] = { &s };
      return invoke_web_fast_ptrcall_return(
          registry, method, mb, receiver->_owner, arg_ptrs,
          out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
    if (tag0 == WEB_TYPE_NODE_PATH) {
      const NodePath np(str_len > 0 && str_ptr != nullptr
          ? String::utf8(str_ptr, static_cast<int64_t>(str_len))
          : String());
      const GDExtensionConstTypePtr arg_ptrs[1] = { &np };
      return invoke_web_fast_ptrcall_return(
          registry, method, mb, receiver->_owner, arg_ptrs,
          out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
    }
  }

  Variant v0;
  if (tag0 == WEB_TYPE_STRING_NAME) {
    v0 = resolve_cached_utf8_string_name(str_ptr, str_len);
  } else if (tag0 == WEB_TYPE_STRING || tag0 == WEB_TYPE_VARIANT) {
    v0 = str_len > 0 && str_ptr != nullptr
        ? String::utf8(str_ptr, static_cast<int64_t>(str_len))
        : String();
  } else if (tag0 == WEB_TYPE_NODE_PATH) {
    v0 = NodePath(str_len > 0 && str_ptr != nullptr
        ? String::utf8(str_ptr, static_cast<int64_t>(str_len))
        : String());
  } else {
    return kWebFastRetNeedSlowPath;
  }

  Variant ret;
  GDExtensionConstVariantPtr arg_ptrs[1] = { &v0 };
  GDExtensionCallError call_error = {};
  ::godot::gdextension_interface::object_method_bind_call(
      mb, receiver->_owner, arg_ptrs, 1, &ret, &call_error);
  if (call_error.error != GDEXTENSION_CALL_OK) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
  return encode_web_fast_variant_call_return(
      registry, method, ret, out_f64, str_buf, str_buf_size,
      out_slow_variant, out_slow_type_tag, out_slow_class_id, out_slow_obj_ret_var);
}

int32_t web_compact_fast_call_1_vec2_void(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double x,
    double y) {
  Object *receiver = nullptr;
  const WebCompactMethodInfo *method = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_instance_method(
      registry, class_id, method_id, object_handle, 1, receiver, method, mb);
  if (st != JSB_TYPED_ABI_OK) return st;

  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  const uint8_t tag0 = method->arg_count >= 1
      ? kWebCompactArgs[method->args_offset].type_tag
      : WEB_TYPE_VARIANT;
  // Validate fixed 1-arg Vector2 -> void contract strictly BEFORE invoking Godot (zero engine calls on mismatch, zero retry).
  if (is_vararg ||
      method->arg_count != 1 ||
      method->required_arg_count != 1 ||
      tag0 != WEB_TYPE_VECTOR2 ||
      method->return_type_tag != WEB_TYPE_VOID) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }

  const Vector2 v(x, y);
  const GDExtensionConstTypePtr arg_ptrs[1] = { &v };
  ::godot::gdextension_interface::object_method_bind_ptrcall(
      mb, receiver->_owner, arg_ptrs, nullptr);
  return JSB_TYPED_ABI_OK;
}

int32_t web_compact_fast_call_1_vec3(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    double x,
    double y,
    double z,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var) {
  Object *receiver = nullptr;
  const WebCompactMethodInfo *method = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_instance_method(
      registry, class_id, method_id, object_handle, 1, receiver, method, mb);
  if (st != JSB_TYPED_ABI_OK) return st;

  const uint8_t tag0 = method->arg_count >= 1
      ? kWebCompactArgs[method->args_offset].type_tag
      : WEB_TYPE_VARIANT;
  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  if (!is_vararg && method->arg_count == 1 && tag0 == WEB_TYPE_VECTOR3 &&
      web_method_can_ptrcall_return(method)) {
    const Vector3 v(x, y, z);
    const GDExtensionConstTypePtr arg_ptrs[1] = { &v };
    return invoke_web_fast_ptrcall_return(
        registry, method, mb, receiver->_owner, arg_ptrs,
        out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
  }
  if (tag0 != WEB_TYPE_VECTOR3 && tag0 != WEB_TYPE_VARIANT) {
    return kWebFastRetNeedSlowPath;
  }

  Variant v0 = Vector3(x, y, z);
  Variant ret;
  GDExtensionConstVariantPtr arg_ptrs[1] = { &v0 };
  GDExtensionCallError call_error = {};
  ::godot::gdextension_interface::object_method_bind_call(
      mb, receiver->_owner, arg_ptrs, 1, &ret, &call_error);
  if (call_error.error != GDEXTENSION_CALL_OK) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
  return encode_web_fast_variant_call_return(
      registry, method, ret, out_f64, str_buf, str_buf_size,
      out_slow_variant, out_slow_type_tag, out_slow_class_id, out_slow_obj_ret_var);
}

int32_t web_compact_fast_call_1_obj(
    GodotTSXTypedBindingRegistry &registry,
    uint32_t class_id,
    uint32_t method_id,
    uint64_t object_handle,
    uint32_t arg_class_id,
    uint64_t arg_handle,
    double *out_f64,
    uint8_t *str_buf,
    uint32_t str_buf_size,
    Variant *out_slow_variant,
    uint8_t *out_slow_type_tag,
    uint32_t *out_slow_class_id,
    bool *out_slow_obj_ret_var) {
  Object *receiver = nullptr;
  const WebCompactMethodInfo *method = nullptr;
  GDExtensionMethodBindPtr mb = nullptr;
  const int32_t st = resolve_fast_instance_method(
      registry, class_id, method_id, object_handle, 1, receiver, method, mb);
  if (st != JSB_TYPED_ABI_OK) return st;

  Object *arg_obj = nullptr;
  if (arg_handle != 0) {
    arg_obj = registry.resolve_object_ptr(arg_handle, arg_class_id);
    if (arg_obj == nullptr) {
      return JSB_TYPED_ABI_OBJECT_DISPOSED;
    }
  }

  uint8_t tag0 = WEB_TYPE_VARIANT;
  uint32_t expected_cls0 = 0;
  bool allow_null0 = true;
  bool arg0_is_ref_counted = false;
  if (method->arg_count >= 1) {
    const WebCompactArgSpec &spec0 = kWebCompactArgs[method->args_offset];
    tag0 = spec0.type_tag;
    expected_cls0 = spec0.expected_class_id;
    arg0_is_ref_counted = (spec0.flags & kWebArgFlagRefCountedObject) != 0;
    allow_null0 = arg0_is_ref_counted || 0 >= int(method->required_arg_count);
  }
  if (tag0 == WEB_TYPE_OBJECT) {
    if (arg_obj == nullptr) {
      if (!allow_null0) return JSB_TYPED_ABI_TYPE_MISMATCH;
    } else {
      const uint32_t actual_cid = arg_class_id != 0
          ? arg_class_id
          : godottsx_typed_class_id_for_object(arg_obj);
      if (expected_cls0 != 0 && !registry.is_typed_object_compatible(arg_obj, actual_cid, expected_cls0)) {
        return JSB_TYPED_ABI_TYPE_MISMATCH;
      }
    }
  } else if (tag0 != WEB_TYPE_VARIANT) {
    return kWebFastRetNeedSlowPath;
  }

  const bool is_vararg = (method->flags & kWebMethodFlagVararg) != 0;
  if (!is_vararg && method->arg_count == 1 && tag0 == WEB_TYPE_OBJECT && !arg0_is_ref_counted &&
      web_method_can_ptrcall_return(method)) {
    GDExtensionObjectPtr arg_owner = arg_obj != nullptr ? arg_obj->_owner : nullptr;
    const GDExtensionConstTypePtr arg_ptrs[1] = { &arg_owner };
    return invoke_web_fast_ptrcall_return(
        registry, method, mb, receiver->_owner, arg_ptrs,
        out_f64, str_buf, str_buf_size, out_slow_variant, out_slow_type_tag, out_slow_class_id);
  }

  Variant v0 = arg_obj != nullptr ? Variant(arg_obj) : Variant();
  Variant ret;
  GDExtensionConstVariantPtr arg_ptrs[1] = { &v0 };
  GDExtensionCallError call_error = {};
  ::godot::gdextension_interface::object_method_bind_call(
      mb, receiver->_owner, arg_ptrs, 1, &ret, &call_error);
  if (call_error.error != GDEXTENSION_CALL_OK) {
    return JSB_TYPED_ABI_TYPE_MISMATCH;
  }
  return encode_web_fast_variant_call_return(
      registry, method, ret, out_f64, str_buf, str_buf_size,
      out_slow_variant, out_slow_type_tag, out_slow_class_id, out_slow_obj_ret_var);
}

} // namespace godot
