#pragma once

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/templates/vector.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstdint>

namespace godot {

class NativeGodotObjectStore {
public:
  NativeGodotObjectStore() = default;
  ~NativeGodotObjectStore();

  Dictionary register_object(
      const String &preferred_handle,
      Object *object,
      const String &type_hint = String(),
      bool owned_by_store = false);
  Dictionary register_variant(
      const String &preferred_handle,
      const Variant &value,
      const String &type_hint = String());

  Object *resolve_object(const String &handle) const;
  Variant resolve_variant(const String &handle) const;
  bool has_handle(const String &handle) const;
  bool is_valid(const String &handle) const;
  bool release_handle(const String &handle);
  String find_object_handle(Object *object) const;

  Dictionary make_object_ref(
      const String &handle,
      Object *object,
      const String &type_hint = String()) const;
  Dictionary make_variant_ref(
      const String &handle,
      const Variant &value,
      const String &type_hint = String()) const;
  Dictionary get_store_stats() const;
  void clear();

private:
  struct Entry {
    ObjectID object_id;
    Variant retained_value;
    String kind;
    String type_hint;
    bool owned_by_store = false;
  };

  String allocate_handle(const String &preferred_handle);
  const Entry *get_entry(const String &handle) const;
  Entry *get_entry(const String &handle);
  bool is_object_entry_valid(const Entry &entry) const;
  bool is_variant_entry_valid(const Entry &entry) const;
  void retain_ref_counted_object(Object *object, Entry &entry) const;
  Dictionary make_ref(
      const String &godot_type,
      const String &handle,
      const String &type_hint,
      bool valid,
      bool ok) const;
  void release_entry(const Entry &entry);

  HashMap<String, Entry> entries;
  uint64_t next_handle_id = 1;
};

} // namespace godot
