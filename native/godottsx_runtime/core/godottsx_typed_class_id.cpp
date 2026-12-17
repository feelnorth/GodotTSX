#include "godottsx_typed_class_id.h"

#include "godottsx_public_gdextension.h"
#include "../generated/godot_typed_binding_ids.h"
#include "../generated/godot_typed_bindings.h"

#include <godot_cpp/classes/class_db_singleton.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/string_name.hpp>

#include <array>

namespace godot {

namespace {

void record_generated_typed_class_id(const GodotTSXGeneratedTypedClassInfo &info, void *user_data) {
  HashMap<String, uint32_t> *class_ids = static_cast<HashMap<String, uint32_t> *>(user_data);
  if (class_ids == nullptr || info.name == nullptr || info.name[0] == '\0' || info.class_id == 0) {
    return;
  }
  class_ids->insert(String(info.name), info.class_id);
}

HashMap<String, uint32_t> &generated_typed_class_ids() {
  static HashMap<String, uint32_t> class_ids;
  static bool initialized = false;
  if (!initialized) {
    visit_generated_godot_typed_classes(record_generated_typed_class_id, &class_ids);
    initialized = true;
  }
  return class_ids;
}

} // namespace

uint32_t godottsx_generated_typed_class_id_for_name(const String &class_name) {
  if (class_name.is_empty()) {
    return JSB_CLASS_OBJECT;
  }
  uint32_t *class_id = generated_typed_class_ids().getptr(class_name);
  return class_id == nullptr ? uint32_t(0) : *class_id;
}

uint32_t godottsx_typed_class_id_for_object(Object *object) {
  if (object == nullptr) {
    return JSB_CLASS_OBJECT;
  }

#if GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED
  alignas(StringName) unsigned char raw_class_name[sizeof(StringName)];
  if (object->_owner != nullptr &&
      godottsx_public_object_get_class_name(object->_owner, raw_class_name)) {
    StringName &resolved_sn = *reinterpret_cast<StringName *>(raw_class_name);
    struct ScopedStringNameDestroy {
      StringName &ref;
      ~ScopedStringNameDestroy() { ref.~StringName(); }
    } destroy_guard{resolved_sn};
    const uintptr_t sn_key =
        *reinterpret_cast<const uintptr_t *>(resolved_sn._native_ptr());
    if (sn_key != 0) {
      struct ClassIdCacheSlot {
        uintptr_t sn_key;
        uint32_t class_id;
      };
#if defined(_MSC_VER)
      __declspec(thread) static ClassIdCacheSlot cache[64];
#else
      thread_local ClassIdCacheSlot cache[64]{};
#endif
      const size_t base = (((sn_key >> 4) ^ (sn_key >> 12)) & 31u) * 2u;
      if (cache[base].sn_key == sn_key) {
        return cache[base].class_id;
      }
      if (cache[base + 1].sn_key == sn_key) {
        return cache[base + 1].class_id;
      }
      const uint32_t class_id =
          godottsx_generated_typed_class_id_for_name(String(resolved_sn));
      if (class_id != 0) {
        cache[base + 1] = cache[base];
        cache[base] = {sn_key, class_id};
        return class_id;
      }
    }
  }
#endif

  const String cls_name = object->get_class();
  uint32_t class_id = godottsx_generated_typed_class_id_for_name(cls_name);
  if (class_id != 0) {
    return class_id;
  }
  ClassDBSingleton *cdb = ClassDBSingleton::get_singleton();
  if (cdb != nullptr) {
    StringName cur(cls_name);
    for (int depth = 0; depth < 16 && !cur.is_empty(); ++depth) {
      cur = cdb->get_parent_class(cur);
      if (cur.is_empty()) {
        break;
      }
      class_id = godottsx_generated_typed_class_id_for_name(String(cur));
      if (class_id != 0) {
        return class_id;
      }
    }
  }
  return JSB_CLASS_OBJECT;
}

} // namespace godot
