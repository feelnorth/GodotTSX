#include "godottsx_runtime_payload_store.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/object.hpp>

namespace godot {

static const char *OBJECT_REF_KIND = "ObjectRef";
GodotTSXRuntimePayloadStore::~GodotTSXRuntimePayloadStore() {
  clear();
}

Dictionary GodotTSXRuntimePayloadStore::register_object(
    const String &preferred_handle,
    Object *object,
    const String &type_hint) {
  if (object == nullptr) {
    return make_object_ref(preferred_handle, nullptr, type_hint);
  }

  const String existing_handle = find_object_handle(object);
  if (!existing_handle.is_empty()) {
    return make_object_ref(existing_handle, object, type_hint);
  }

  if (object_ref_kind.is_empty()) {
    object_ref_kind = OBJECT_REF_KIND;
  }
  Entry entry;
  entry.object_id = ObjectID(object->get_instance_id());
  entry.is_object_ref = true;
  entry.type_hint = type_hint.is_empty() ? object->get_class() : type_hint;
  // Variant 负责 RefCounted 的暂存引用；非 RefCounted 只保存 ObjectID，
  // 由 Godot 自身 ObjectDB 判断对象是否仍存活。
  if (Object::cast_to<RefCounted>(object) != nullptr) {
    entry.retained_value = std::make_shared<Variant>(object);
  }

  const String handle = allocate_handle(preferred_handle);
  const String resolved_hint = entry.type_hint;
  const uint64_t raw_id = static_cast<uint64_t>(entry.object_id);
  entries.insert(handle, std::move(entry));
  object_id_to_handle.insert(raw_id, handle);
  return make_object_ref(handle, object, resolved_hint);
}

bool GodotTSXRuntimePayloadStore::register_object_fast(
    const String &preferred_handle,
    Object *object,
    uint64_t known_object_id,
    const String &type_hint,
    bool known_non_ref_counted,
    String &out_handle) {
  if (object == nullptr) {
    out_handle = String();
    return false;
  }
  const uint64_t raw_id = known_object_id != 0 ? known_object_id : object->get_instance_id();
  if (const String *mapped = object_id_to_handle.getptr(raw_id)) {
    const Entry *existing = get_entry(*mapped);
    if (existing != nullptr && existing->is_object_ref &&
        static_cast<uint64_t>(existing->object_id) == raw_id &&
        is_object_entry_valid(*existing)) {
      out_handle = *mapped;
      return true;
    }
  }
  Entry entry;
  entry.object_id = ObjectID(raw_id);
  entry.is_object_ref = true;
  entry.type_hint = type_hint.is_empty() ? object->get_class() : type_hint;
  if (!known_non_ref_counted && Object::cast_to<RefCounted>(object) != nullptr) {
    entry.retained_value = std::make_shared<Variant>(object);
  }
  out_handle = allocate_handle(preferred_handle);
  entries.insert(out_handle, std::move(entry));
  object_id_to_handle.insert(raw_id, out_handle);
  return true;
}

Object *GodotTSXRuntimePayloadStore::resolve_object(const String &handle) const {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr || !entry->is_object_ref ||
      !entry->object_id.is_valid()) {
    return nullptr;
  }

  return ObjectDB::get_instance(static_cast<uint64_t>(entry->object_id));
}

bool GodotTSXRuntimePayloadStore::has_handle(const String &handle) const {
  return entries.has(handle);
}

bool GodotTSXRuntimePayloadStore::release_handle(const String &handle) {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr) {
    return false;
  }
  const uint64_t raw_id = static_cast<uint64_t>(entry->object_id);
  const String *mapped = object_id_to_handle.getptr(raw_id);
  if (mapped != nullptr && *mapped == handle) {
    object_id_to_handle.erase(raw_id);
  }

  entries.erase(handle);
  return true;
}

String GodotTSXRuntimePayloadStore::find_object_handle(Object *object) const {
  if (object == nullptr) {
    return String();
  }

  const uint64_t raw_id = object->get_instance_id();
  const String *mapped = object_id_to_handle.getptr(raw_id);
  if (mapped != nullptr) {
    const Entry *entry = get_entry(*mapped);
    if (entry != nullptr && entry->is_object_ref &&
        static_cast<uint64_t>(entry->object_id) == raw_id &&
        is_object_entry_valid(*entry)) {
      return *mapped;
    }
  }
  return String();
}

Dictionary GodotTSXRuntimePayloadStore::make_object_ref(
    const String &handle,
    Object *object,
    const String &type_hint) const {
  const bool valid = object != nullptr;
  const String resolved_type = type_hint.is_empty() && object != nullptr ? object->get_class() : type_hint;
  Dictionary ref = make_ref(OBJECT_REF_KIND, handle, resolved_type, valid, valid);
  if (object != nullptr) {
    ref["objectId"] = static_cast<int64_t>(static_cast<uint64_t>(ObjectID(object->get_instance_id())));
  }
  return ref;
}

Dictionary GodotTSXRuntimePayloadStore::get_store_stats() const {
  int64_t object_count = 0;
  int64_t valid_object_count = 0;

  for (const KeyValue<String, Entry> &item : entries) {
    const Entry &entry = item.value;
    if (entry.is_object_ref) {
      object_count += 1;
      if (is_object_entry_valid(entry)) {
        valid_object_count += 1;
      }
    }
  }

  Dictionary stats;
  stats["total"] = static_cast<int64_t>(entries.size());
  stats["objectCount"] = object_count;
  stats["validObjectCount"] = valid_object_count;
  stats["nextHandleId"] = static_cast<int64_t>(next_handle_id);
  return stats;
}

void GodotTSXRuntimePayloadStore::clear() {
  entries.clear();
  object_id_to_handle.clear();
}

String GodotTSXRuntimePayloadStore::allocate_handle(const String &preferred_handle) {
  if (!preferred_handle.is_empty() && !entries.has(preferred_handle)) {
    return preferred_handle;
  }

  while (true) {
    const String handle = String("native_") + String::num_int64(static_cast<int64_t>(next_handle_id));
    next_handle_id += 1;
    if (!entries.has(handle)) {
      return handle;
    }
  }
}

const GodotTSXRuntimePayloadStore::Entry *GodotTSXRuntimePayloadStore::get_entry(const String &handle) const {
  return entries.getptr(handle);
}

bool GodotTSXRuntimePayloadStore::is_object_entry_valid(const Entry &entry) const {
  return entry.is_object_ref &&
         entry.object_id.is_valid() &&
         ObjectDB::get_instance(static_cast<uint64_t>(entry.object_id)) != nullptr;
}

Dictionary GodotTSXRuntimePayloadStore::make_ref(
    const String &godot_type,
    const String &handle,
    const String &type_hint,
    bool valid,
    bool ok) const {
  Dictionary ref;
  ref["__godotType"] = godot_type;
  ref["handle"] = handle;
  ref["type"] = type_hint;
  if (godot_type == OBJECT_REF_KIND) {
    ref["className"] = type_hint;
  }
  ref["valid"] = valid;
  ref["ok"] = ok;
  return ref;
}

} // namespace godot
