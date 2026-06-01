#pragma once

#include "jsbradge_script.h"
#include "jsbradge_script_metadata.h"

#include <gdextension_interface.h>
#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeScriptInstance {
public:
  JsBradgeScriptInstance(Object *owner, Ref<JsBradgeScript> script);
  ~JsBradgeScriptInstance();

  static GDExtensionScriptInstanceInfo3 *get_script_instance_info();
  static void *create(Object *owner, JsBradgeScript *script);

  void dispatch(const String &type, const Dictionary &payload);
  Node *resolve_runtime_node() const;

  Object *owner = nullptr;
  Ref<JsBradgeScript> script;
  JsBradgeScriptMetadata metadata;
  String handle;
  bool registered = false;
};

} // namespace godot
