#include "jsbradge_script.h"

#include "jsbradge_script_instance.h"
#include "jsbradge_script_language.h"

#include <godot_cpp/classes/script_language.hpp>
#include <godot_cpp/core/class_db.hpp>

namespace godot {

void JsBradgeScript::_bind_methods() {
  ClassDB::bind_method(D_METHOD("set_source_path", "path"), &JsBradgeScript::set_source_path);
  ClassDB::bind_method(D_METHOD("get_source_path"), &JsBradgeScript::get_source_path);
}

bool JsBradgeScript::_can_instantiate() const { return metadata.error.is_empty(); }

StringName JsBradgeScript::_get_instance_base_type() const { return "Node"; }

void *JsBradgeScript::_instance_create(Object *for_object) const {
  return JsBradgeScriptInstance::create(for_object, const_cast<JsBradgeScript *>(this));
}

bool JsBradgeScript::_has_source_code() const { return true; }

String JsBradgeScript::_get_source_code() const { return source_code; }

void JsBradgeScript::_set_source_code(const String &code) {
  source_code = code;
  metadata = parse_jsbradge_script_metadata(source_code);
}

Error JsBradgeScript::_reload(bool) {
  metadata = parse_jsbradge_script_metadata(source_code);
  return metadata.error.is_empty() ? OK : ERR_PARSE_ERROR;
}

ScriptLanguage *JsBradgeScript::_get_language() const {
  return JsBradgeScriptLanguage::get_singleton();
}

bool JsBradgeScript::_is_valid() const { return metadata.error.is_empty(); }

void JsBradgeScript::set_source_path(const String &path) { source_path = path; }

String JsBradgeScript::get_source_path() const { return source_path; }

JsBradgeScriptMetadata JsBradgeScript::get_metadata() const { return metadata; }

} // namespace godot
