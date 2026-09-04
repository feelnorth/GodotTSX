#pragma once

#include "jsbradge_script.h"
#include "jsbradge_script_metadata.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/core/object_id.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <cstdint>

namespace godot {

enum class JsBradgeLifecycleMethodId : uint32_t {
  READY = 1,
  PROCESS = 2,
  PHYSICS_PROCESS = 3,
  INPUT = 4,
  EXIT_TREE = 5,
};

class JsBradgeScriptInstance {
public:
  JsBradgeScriptInstance(Object *owner, Ref<JsBradgeScript> script);
  ~JsBradgeScriptInstance();

  static GDExtensionScriptInstanceInfo3 *get_script_instance_info();
  static void *create(Object *owner, JsBradgeScript *script);

  void dispatch_typed_lifecycle(JsBradgeLifecycleMethodId method_id, const Variant **args, int arg_count);
  Node *resolve_runtime_node() const;
  Node *resolve_cached_runtime_node() const;
  bool set_exported_property(const String &name, const Variant &value);
  bool get_exported_property(const String &name, Variant *value) const;

  Object *owner = nullptr;
  Ref<JsBradgeScript> script;
  JsBradgeScriptMetadata metadata;
  String handle;
  Dictionary exported_properties;
  mutable ObjectID runtime_object_id;
  bool active_in_tree = false;
  bool runtime_record_registered = false;
  mutable bool runtime_missing_reported = false;
};

} // namespace godot
