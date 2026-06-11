#include "native_godot_object_store.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/core/object.hpp>

namespace godot {

static const char *OBJECT_REF_KIND = "ObjectRef";
static const char *VARIANT_REF_KIND = "VariantRef";

NativeGodotObjectStore::~NativeGodotObjectStore() {
  clear();
}

Dictionary NativeGodotObjectStore::register_object(
    const String &preferred_handle,
    Object *object,
    const String &type_hint,
    bool owned_by_store) {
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
  entry.owned_by_store = owned_by_store;
  retain_ref_counted_object(object, entry);

  const String handle = allocate_handle(preferred_handle);
  entries.insert(handle, entry);
  return make_object_ref(handle, object, entry.type_hint);
}

Dictionary NativeGodotObjectStore::register_variant(
    const String &preferred_handle,
    const Variant &value,
    const String &type_hint) {
  Entry entry;
  entry.retained_value = value;
  entry.kind = VARIANT_REF_KIND;
  entry.type_hint = type_hint.is_empty() ? Variant::get_type_name(value.get_type()) : type_hint;

  const String handle = allocate_handle(preferred_handle);
  entries.insert(handle, entry);
  return make_variant_ref(handle, value, entry.type_hint);
}

Object *NativeGodotObjectStore::resolve_object(const String &handle) const {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr || entry->kind != OBJECT_REF_KIND || !entry->object_id.is_valid()) {
    return nullptr;
  }

  return ObjectDB::get_instance(static_cast<uint64_t>(entry->object_id));
}

Variant NativeGodotObjectStore::resolve_variant(const String &handle) const {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr || entry->kind != VARIANT_REF_KIND) {
    return Variant();
  }

  return entry->retained_value;
}

bool NativeGodotObjectStore::has_handle(const String &handle) const {
  return entries.has(handle);
}

bool NativeGodotObjectStore::is_valid(const String &handle) const {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr) {
    return false;
  }

  if (entry->kind == OBJECT_REF_KIND) {
    return is_object_entry_valid(*entry);
  }

  if (entry->kind == VARIANT_REF_KIND) {
    return is_variant_entry_valid(*entry);
  }

  return false;
}

bool NativeGodotObjectStore::release_handle(const String &handle) {
  const Entry *entry = get_entry(handle);
  if (entry == nullptr) {
    return false;
  }

  release_entry(*entry);
  entries.erase(handle);
  return true;
}

String NativeGodotObjectStore::find_object_handle(Object *object) const {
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

Dictionary NativeGodotObjectStore::make_object_ref(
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

Dictionary NativeGodotObjectStore::make_variant_ref(
    const String &handle,
    const Variant &value,
    const String &type_hint) const {
  const String resolved_type = type_hint.is_empty() ? Variant::get_type_name(value.get_type()) : type_hint;
  return make_ref(VARIANT_REF_KIND, handle, resolved_type, true, true);
}

Dictionary NativeGodotObjectStore::get_store_stats() const {
  int64_t object_count = 0;
  int64_t variant_count = 0;
  int64_t owned_object_count = 0;
  int64_t valid_object_count = 0;

  for (const KeyValue<String, Entry> &item : entries) {
    const Entry &entry = item.value;
    if (entry.kind == OBJECT_REF_KIND) {
      object_count += 1;
      if (entry.owned_by_store) {
        owned_object_count += 1;
      }
      if (is_object_entry_valid(entry)) {
        valid_object_count += 1;
      }
    } else if (entry.kind == VARIANT_REF_KIND) {
      variant_count += 1;
    }
  }

  Dictionary stats;
  stats["total"] = static_cast<int64_t>(entries.size());
  stats["objectCount"] = object_count;
  stats["variantCount"] = variant_count;
  stats["ownedObjectCount"] = owned_object_count;
  stats["validObjectCount"] = valid_object_count;
  stats["nextHandleId"] = static_cast<int64_t>(next_handle_id);
  return stats;
}

void NativeGodotObjectStore::clear() {
  Vector<String> handles;
  for (const KeyValue<String, Entry> &item : entries) {
    handles.push_back(item.key);
  }

  for (int64_t index = 0; index < static_cast<int64_t>(handles.size()); index += 1) {
    release_handle(handles[index]);
  }
}

String NativeGodotObjectStore::allocate_handle(const String &preferred_handle) {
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

const NativeGodotObjectStore::Entry *NativeGodotObjectStore::get_entry(const String &handle) const {
  return entries.getptr(handle);
}

NativeGodotObjectStore::Entry *NativeGodotObjectStore::get_entry(const String &handle) {
  return entries.getptr(handle);
}

bool NativeGodotObjectStore::is_object_entry_valid(const Entry &entry) const {
  return entry.kind == OBJECT_REF_KIND &&
         entry.object_id.is_valid() &&
         ObjectDB::get_instance(static_cast<uint64_t>(entry.object_id)) != nullptr;
}

bool NativeGodotObjectStore::is_variant_entry_valid(const Entry &entry) const {
  return entry.kind == VARIANT_REF_KIND;
}

Dictionary NativeGodotObjectStore::make_ref(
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

void NativeGodotObjectStore::retain_ref_counted_object(Object *object, Entry &entry) const {
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted == nullptr) {
    return;
  }

  ref_counted->reference();
  entry.retained_value = object;
}

void NativeGodotObjectStore::release_entry(const Entry &entry) {
  if (entry.kind != OBJECT_REF_KIND || !entry.object_id.is_valid()) {
    return;
  }

  Object *object = ObjectDB::get_instance(static_cast<uint64_t>(entry.object_id));
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted != nullptr) {
    if (ref_counted->unreference()) {
      memdelete(ref_counted);
    }
  } else if (object != nullptr) {
    if (entry.owned_by_store) {
      memdelete(object);
    }
  }
}

} // namespace godot
