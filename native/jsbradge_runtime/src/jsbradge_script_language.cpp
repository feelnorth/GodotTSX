#include "jsbradge_script_language.h"

#include "jsbradge_script.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void JsBradgeScriptLanguage::_bind_methods() {}

String JsBradgeScriptLanguage::_get_name() const { return "JsBradgeTS"; }

String JsBradgeScriptLanguage::_get_type() const { return "JsBradgeScript"; }

String JsBradgeScriptLanguage::_get_extension() const { return "ts"; }

PackedStringArray JsBradgeScriptLanguage::_get_recognized_extensions() const {
  PackedStringArray extensions;
  extensions.push_back("ts");
  extensions.push_back("js");
  return extensions;
}

Object *JsBradgeScriptLanguage::_create_script() const {
  return memnew(JsBradgeScript);
}

Dictionary JsBradgeScriptLanguage::_validate(const String &script, const String &path, bool, bool, bool, bool) const {
  Dictionary result;
  const bool valid = script.contains("@jsbradge class");
  result["valid"] = valid;
  result["path"] = path;
  if (!valid) {
    PackedStringArray errors;
    errors.push_back("jsbradge_class_missing");
    result["errors"] = errors;
  }
  return result;
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::get_singleton() {
  return singleton;
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::get_or_create_singleton() {
  if (singleton == nullptr) {
    singleton = memnew(JsBradgeScriptLanguage);
    Engine::get_singleton()->register_script_language(singleton);
  }
  return singleton;
}

void JsBradgeScriptLanguage::delete_singleton() {
  if (singleton != nullptr) {
    Engine::get_singleton()->unregister_script_language(singleton);
    memdelete(singleton);
    singleton = nullptr;
  }
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::singleton = nullptr;

} // namespace godot
