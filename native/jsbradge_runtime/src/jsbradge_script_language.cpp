#include "jsbradge_script_language.h"

#include "jsbradge_script.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void JsBradgeScriptLanguage::_bind_methods() {}

void JsBradgeScriptLanguage::_init() {}

String JsBradgeScriptLanguage::_get_name() const { return "JsBradgeTS"; }

String JsBradgeScriptLanguage::_get_type() const { return "JsBradgeScript"; }

String JsBradgeScriptLanguage::_get_extension() const { return "ts"; }

void JsBradgeScriptLanguage::_finish() {}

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

String JsBradgeScriptLanguage::_debug_get_error() const { return ""; }

int32_t JsBradgeScriptLanguage::_debug_get_stack_level_count() const { return 0; }

int32_t JsBradgeScriptLanguage::_debug_get_stack_level_line(int32_t) const { return 0; }

String JsBradgeScriptLanguage::_debug_get_stack_level_function(int32_t) const { return ""; }

String JsBradgeScriptLanguage::_debug_get_stack_level_source(int32_t) const { return ""; }

Dictionary JsBradgeScriptLanguage::_debug_get_stack_level_locals(int32_t, int32_t, int32_t) { return {}; }

Dictionary JsBradgeScriptLanguage::_debug_get_stack_level_members(int32_t, int32_t, int32_t) { return {}; }

void *JsBradgeScriptLanguage::_debug_get_stack_level_instance(int32_t) { return nullptr; }

Dictionary JsBradgeScriptLanguage::_debug_get_globals(int32_t, int32_t) { return {}; }

String JsBradgeScriptLanguage::_debug_parse_stack_level_expression(int32_t, const String &, int32_t, int32_t) {
  return "";
}

TypedArray<Dictionary> JsBradgeScriptLanguage::_debug_get_current_stack_info() { return {}; }

void JsBradgeScriptLanguage::_reload_all_scripts() {}

void JsBradgeScriptLanguage::_reload_scripts(const Array &, bool) {}

void JsBradgeScriptLanguage::_reload_tool_script(const Ref<Script> &, bool) {}

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_public_functions() const { return {}; }

Dictionary JsBradgeScriptLanguage::_get_public_constants() const { return {}; }

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_public_annotations() const { return {}; }

void JsBradgeScriptLanguage::_thread_enter() {}

void JsBradgeScriptLanguage::_thread_exit() {}

void JsBradgeScriptLanguage::_profiling_start() {}

void JsBradgeScriptLanguage::_profiling_stop() {}

void JsBradgeScriptLanguage::_profiling_set_save_native_calls(bool) {}

void JsBradgeScriptLanguage::_frame() {}

bool JsBradgeScriptLanguage::_handles_global_class_type(const String &) const { return false; }

Dictionary JsBradgeScriptLanguage::_get_global_class_name(const String &) const { return {}; }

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
