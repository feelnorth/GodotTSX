#pragma once

#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

// 冷路径 payload 暂存，只把脚本逻辑句柄关联到可重新物化的 Godot 值。
// 它不是 V8 Object identity/lifetime backend，不拥有 native 对象销毁权。
class JsBradgeRuntimePayloadStore {
public:
  JsBradgeRuntimePayloadStore() = default;
  ~JsBradgeRuntimePayloadStore();

  Dictionary register_object(
      const String &preferred_handle,
      Object *object,
      const String &type_hint = String());
  Object *resolve_object(const String &handle) const;
  bool has_handle(const String &handle) const;
  bool release_handle(const String &handle);
  String find_object_handle(Object *object) const;

  Dictionary make_object_ref(
      const String &handle,
      Object *object,
      const String &type_hint = String()) const;
  Dictionary get_store_stats() const;
  void clear();

private:
  struct Entry {
    ObjectID object_id;
    Variant retained_value;
    String kind;
    String type_hint;
  };

  String allocate_handle(const String &preferred_handle);
  const Entry *get_entry(const String &handle) const;
  bool is_object_entry_valid(const Entry &entry) const;
  Dictionary make_ref(
      const String &godot_type,
      const String &handle,
      const String &type_hint,
      bool valid,
      bool ok) const;

  HashMap<String, Entry> entries;
  uint64_t next_handle_id = 1;
};

} // namespace godot
