#include "native_godot_object_store.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/classes/resource.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/core/object.hpp>

namespace godot {

static const char *OBJECT_REF_KIND = "ObjectRef";
static const char *VARIANT_REF_KIND = "VariantRef";
static const char *JSBRADGE_OBJECT_DISPOSED = "jsbradge_object_disposed";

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
  entry.ownership = owned_by_store ? JsBradgeObjectOwnership::JS_OWNED : JsBradgeObjectOwnership::GODOT_OWNED;
  if (Object::cast_to<RefCounted>(object) != nullptr) {
    entry.ownership = JsBradgeObjectOwnership::REF_COUNTED;
  }
  Node *node = Object::cast_to<Node>(object);
  if (!owned_by_store && node != nullptr && node->is_inside_tree()) {
    entry.ownership = JsBradgeObjectOwnership::SCENE_TREE_OWNED;
  }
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
  if (entry == nullptr || entry->kind != OBJECT_REF_KIND || !entry->valid || !entry->object_id.is_valid()) {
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

  release_entry(*entry, false);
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

NativeGodotObjectEntry NativeGodotObjectStore::bind_new_object(uint32_t class_id, Object *object) {
  return bind_object(class_id, object, JsBradgeObjectOwnership::JS_OWNED);
}

NativeGodotObjectEntry NativeGodotObjectStore::bind_existing_object(uint32_t class_id, Object *object) {
  JsBradgeObjectOwnership ownership = JsBradgeObjectOwnership::GODOT_OWNED;
  if (Object::cast_to<RefCounted>(object) != nullptr) {
    ownership = JsBradgeObjectOwnership::REF_COUNTED;
  } else {
    Node *node = Object::cast_to<Node>(object);
    if (node != nullptr && node->is_inside_tree()) {
      ownership = JsBradgeObjectOwnership::SCENE_TREE_OWNED;
    }
  }
  return bind_object(class_id, object, ownership);
}

Object *NativeGodotObjectStore::resolve_object(uint64_t handle, uint32_t expected_class_id, uint32_t generation) const {
  const NativeObjectRecord *record = object_entries.getptr(handle);
  if (record == nullptr || !record->entry.valid || record->entry.generation != generation) {
    return nullptr;
  }
  if (expected_class_id != 0 && record->entry.class_id != expected_class_id) {
    return nullptr;
  }
  if (!record->entry.object_id.is_valid()) {
    return nullptr;
  }

  return ObjectDB::get_instance(static_cast<uint64_t>(record->entry.object_id));
}

bool NativeGodotObjectStore::mark_scene_tree_owned(uint64_t handle) {
  NativeObjectRecord *record = object_entries.getptr(handle);
  if (record == nullptr || !record->entry.valid) {
    return false;
  }
  record->entry.ownership = JsBradgeObjectOwnership::SCENE_TREE_OWNED;
  return true;
}

bool NativeGodotObjectStore::release_object(uint64_t handle, bool queue_free) {
  NativeObjectRecord *record = object_entries.getptr(handle);
  if (record == nullptr || !record->entry.valid) {
    return false;
  }

  release_record(*record, queue_free);
  record->entry.generation += 1;
  record->entry.valid = false;
  record->retained_value = Variant();
  return true;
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
  stats["lifetimeObjectCount"] = static_cast<int64_t>(object_entries.size());
  return stats;
}

Dictionary NativeGodotObjectStore::get_lifetime_report() const {
  int64_t valid_count = 0;
  int64_t disposed_count = 0;
  int64_t js_owned_count = 0;
  int64_t scene_tree_owned_count = 0;
  int64_t ref_counted_count = 0;

  for (const KeyValue<uint64_t, NativeObjectRecord> &item : object_entries) {
    const NativeGodotObjectEntry &entry = item.value.entry;
    if (entry.valid) {
      valid_count += 1;
    } else {
      disposed_count += 1;
    }
    if (entry.ownership == JsBradgeObjectOwnership::JS_OWNED) {
      js_owned_count += 1;
    } else if (entry.ownership == JsBradgeObjectOwnership::SCENE_TREE_OWNED) {
      scene_tree_owned_count += 1;
    } else if (entry.ownership == JsBradgeObjectOwnership::REF_COUNTED) {
      ref_counted_count += 1;
    }
  }

  Dictionary report;
  report["total"] = static_cast<int64_t>(object_entries.size());
  report["valid"] = valid_count;
  report["disposed"] = disposed_count;
  report["jsOwned"] = js_owned_count;
  report["sceneTreeOwned"] = scene_tree_owned_count;
  report["refCounted"] = ref_counted_count;
  report["disposedError"] = JSBRADGE_OBJECT_DISPOSED;
  report["nextHandleId"] = static_cast<int64_t>(next_object_handle_id);
  return report;
}

void NativeGodotObjectStore::clear() {
  Vector<String> handles;
  for (const KeyValue<String, Entry> &item : entries) {
    handles.push_back(item.key);
  }

  for (int64_t index = 0; index < static_cast<int64_t>(handles.size()); index += 1) {
    release_handle(handles[index]);
  }

  Vector<uint64_t> object_handles;
  for (const KeyValue<uint64_t, NativeObjectRecord> &item : object_entries) {
    object_handles.push_back(item.key);
  }

  for (int64_t index = 0; index < static_cast<int64_t>(object_handles.size()); index += 1) {
    release_object(object_handles[index], false);
    object_entries.erase(object_handles[index]);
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
         entry.valid &&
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

NativeGodotObjectEntry NativeGodotObjectStore::bind_object(
    uint32_t class_id,
    Object *object,
    JsBradgeObjectOwnership ownership) {
  NativeGodotObjectEntry empty;
  if (object == nullptr) {
    return empty;
  }

  NativeObjectRecord record;
  record.entry.handle = next_object_handle_id;
  record.entry.class_id = class_id;
  record.entry.generation = next_object_generation;
  record.entry.object_id = ObjectID(object->get_instance_id());
  record.entry.ownership = ownership;
  record.entry.valid = true;

  if (Object::cast_to<RefCounted>(object) != nullptr) {
    record.entry.ownership = JsBradgeObjectOwnership::REF_COUNTED;
    retain_ref_counted_object(object, record);
  }

  const uint64_t handle = record.entry.handle;
  next_object_handle_id += 1;
  next_object_generation += 1;
  object_entries.insert(handle, record);
  return record.entry;
}

void NativeGodotObjectStore::retain_ref_counted_object(Object *object, NativeObjectRecord &record) const {
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted == nullptr) {
    return;
  }

  ref_counted->reference();
  record.retained_value = object;
}

void NativeGodotObjectStore::release_entry(const Entry &entry, bool queue_free) {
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
    Node *node = Object::cast_to<Node>(object);
    if (queue_free && node != nullptr) {
      node->queue_free();
    } else if (entry.ownership == JsBradgeObjectOwnership::JS_OWNED && (node == nullptr || !node->is_inside_tree())) {
      memdelete(object);
    }
  }
}

void NativeGodotObjectStore::release_record(NativeObjectRecord &record, bool queue_free) {
  if (!record.entry.object_id.is_valid()) {
    return;
  }

  Object *object = ObjectDB::get_instance(static_cast<uint64_t>(record.entry.object_id));
  RefCounted *ref_counted = Object::cast_to<RefCounted>(object);
  if (ref_counted != nullptr) {
    if (ref_counted->unreference()) {
      memdelete(ref_counted);
    }
    return;
  }

  if (object == nullptr) {
    return;
  }

  Node *node = Object::cast_to<Node>(object);
  if (queue_free && node != nullptr) {
    node->queue_free();
    return;
  }

  if (record.entry.ownership == JsBradgeObjectOwnership::JS_OWNED && (node == nullptr || !node->is_inside_tree())) {
    memdelete(object);
  }
}

} // namespace godot
