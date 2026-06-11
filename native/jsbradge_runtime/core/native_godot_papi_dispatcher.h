#pragma once

#include "native_godot_object_store.h"
#include "native_godot_variant_codec.h"

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/scene_tree.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstdint>

namespace godot {

class NativeGodotPapiDispatcher {
public:
  NativeGodotPapiDispatcher();

  void set_owner(Node *owner);
  Dictionary dispatch_api_call(const String &op, const Dictionary &params);
  Dictionary get_dispatcher_stats() const;
  void reset_dispatcher_stats();
  void clear();

private:
  Node *owner = nullptr;
  NativeGodotObjectStore object_store;
  NativeGodotVariantCodec variant_codec;
  uint64_t dispatch_count = 0;
  uint64_t failed_dispatch_count = 0;
  uint64_t total_dispatch_usec = 0;
  uint64_t max_dispatch_usec = 0;

  Dictionary ok(const String &op, const Variant &value = Variant());
  Dictionary fail(const String &op, const String &code, const String &message, const Dictionary &context = Dictionary());
  Dictionary make_snapshot() const;
  Dictionary make_error_context(const String &op, const Dictionary &params, Object *target = nullptr) const;
  bool object_has_property(Object *target, const String &property_name) const;
  String get_handle_param(const Dictionary &params, const String &primary_key, const String &fallback_key = String()) const;
  Object *resolve_object_param(const Dictionary &params, const String &primary_key, const String &fallback_key = String()) const;
  Dictionary dispatch_node_get(const Dictionary &params);
  Dictionary dispatch_node_get_child(const Dictionary &params);
  Dictionary dispatch_node_get_parent(const Dictionary &params);
  Dictionary dispatch_node_get_tree(const Dictionary &params);
  Dictionary dispatch_class_create(const Dictionary &params);
  Dictionary dispatch_object_get(const Dictionary &params);
  Dictionary dispatch_object_set(const Dictionary &params);
  Dictionary dispatch_object_call(const Dictionary &params);
  Dictionary dispatch_object_is_valid(const Dictionary &params);
  Dictionary dispatch_object_release(const Dictionary &params);
  Dictionary dispatch_resource_load(const Dictionary &params);
  Dictionary dispatch_scene_instantiate(const Dictionary &params);
  Dictionary dispatch_scene_change_to_file(const Dictionary &params);
  Dictionary dispatch_scene_reload_current(const Dictionary &params);
  Dictionary dispatch_singleton_get(const Dictionary &params);
};

} // namespace godot
