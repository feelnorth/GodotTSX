#include "jsbradge_runtime_payload_store.h"

#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/object.hpp>

namespace godot {

static const char *OBJECT_REF_KIND = "ObjectRef";
JsBradgeRuntimePayloadStore::~JsBradgeRuntimePayloadStore() {
  clear();
}

Dictionary JsBradgeRuntimePayloadStore::register_object(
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

  Entry entry;
  entry.object_id = ObjectID(object->get_instance_id());
  entry.kind = OBJECT_REF_KIND;
  entry.type_hint = type_hint.is_empty() ? object->get_class() : type_hint;
  // Variant 负责 RefCounted 的暂存引用；非 RefCounted 只保存 ObjectID，
  // 由 Godot 自身 ObjectDB 判断对象是否仍存活。
  if (Object::cast_to<RefCounted>(object) != nullptr) {
    entry.retained_value = object;
  }

  const String handle = allocate_handle(preferred_handle);
  entries.insert(handle, entry);
  return make_object_ref(handle, object, entry.type_hint);
}

Object *JsBradgeRuntimePayloadStore::resolve_object(const String &handle) const {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr || entry->kind != OBJECT_REF_KIND ||
      !entry->object_id.is_valid()) {
    return nullptr;
  }

  return ObjectDB::get_instance(static_cast<uint64_t>(entry->object_id));
}

bool JsBradgeRuntimePayloadStore::has_handle(const String &handle) const {
  return entries.has(handle);
}

bool JsBradgeRuntimePayloadStore::release_handle(const String &handle) {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr) {
    return false;
  }

  entries.erase(handle);
  return true;
}

String JsBradgeRuntimePayloadStore::find_object_handle(Object *object) const {
  if (object == nullptr) {
    return String();
  }

  const ObjectID object_id = ObjectID(object->get_instance_id());
  for (const KeyValue<String, Entry> &item : entries) {
    const Entry &entry = item.value;
    if (entry.kind == OBJECT_REF_KIND && entry.object_id == object_id && is_object_entry_valid(entry)) {
      return item.key;
    }
  }
  return String();
}

Dictionary JsBradgeRuntimePayloadStore::make_object_ref(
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

Dictionary JsBradgeRuntimePayloadStore::get_store_stats() const {
  int64_t object_count = 0;
  int64_t valid_object_count = 0;

  for (const KeyValue<String, Entry> &item : entries) {
    const Entry &entry = item.value;
    if (entry.kind == OBJECT_REF_KIND) {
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

void JsBradgeRuntimePayloadStore::clear() {
  entries.clear();
}

String JsBradgeRuntimePayloadStore::allocate_handle(const String &preferred_handle) {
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

const JsBradgeRuntimePayloadStore::Entry *JsBradgeRuntimePayloadStore::get_entry(const String &handle) const {
  return entries.getptr(handle);
}

bool JsBradgeRuntimePayloadStore::is_object_entry_valid(const Entry &entry) const {
  return entry.kind == OBJECT_REF_KIND &&
         entry.object_id.is_valid() &&
         ObjectDB::get_instance(static_cast<uint64_t>(entry.object_id)) != nullptr;
}

Dictionary JsBradgeRuntimePayloadStore::make_ref(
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
