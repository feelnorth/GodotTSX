#include "jsbradge_script.h"

#include "jsbradge_script_instance.h"
#include "jsbradge_script_language.h"

#include <godot_cpp/classes/script_language.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/property_info.hpp>

namespace godot {

namespace {

Variant::Type variant_type_for_jsbradge_export(const String &type) {
  if (type == "number" || type == "float") {
    return Variant::FLOAT;
  }
  if (type == "int") {
    return Variant::INT;
  }
  if (type == "boolean" || type == "bool") {
    return Variant::BOOL;
  }
  if (type == "string") {
    return Variant::STRING;
  }
  return Variant::NIL;
}

TypedArray<Dictionary> exports_to_property_list(const Vector<JsBradgeScriptExportMetadata> &exports) {
  TypedArray<Dictionary> properties;
  for (int64_t index = 0; index < exports.size(); index += 1) {
    const JsBradgeScriptExportMetadata &export_metadata = exports[index];
    const uint32_t usage = export_metadata.usage == 0 ? PROPERTY_USAGE_DEFAULT : export_metadata.usage;
    PropertyInfo info(
        variant_type_for_jsbradge_export(export_metadata.type),
        StringName(export_metadata.name),
        export_metadata.property_hint,
        export_metadata.hint_string,
        usage);
    properties.push_back(Dictionary(info));
  }
  return properties;
}

} // namespace

void JsBradgeScript::_bind_methods() {
  ClassDB::bind_method(D_METHOD("set_source_path", "path"), &JsBradgeScript::set_source_path);
  ClassDB::bind_method(D_METHOD("get_source_path"), &JsBradgeScript::get_source_path);
}

bool JsBradgeScript::_editor_can_reload_from_file() { return true; }

bool JsBradgeScript::_can_instantiate() const { return metadata.error.is_empty(); }

Ref<Script> JsBradgeScript::_get_base_script() const { return Ref<Script>(); }

StringName JsBradgeScript::_get_global_name() const { return StringName(metadata.class_name); }

bool JsBradgeScript::_inherits_script(const Ref<Script> &) const { return false; }

StringName JsBradgeScript::_get_instance_base_type() const { return "Node"; }

void *JsBradgeScript::_instance_create(Object *for_object) const {
  return JsBradgeScriptInstance::create(for_object, const_cast<JsBradgeScript *>(this));
}

void *JsBradgeScript::_placeholder_instance_create(Object *) const { return nullptr; }

bool JsBradgeScript::_instance_has(Object *) const { return false; }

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

StringName JsBradgeScript::_get_doc_class_name() const { return StringName(metadata.class_name); }

TypedArray<Dictionary> JsBradgeScript::_get_documentation() const { return {}; }

ScriptLanguage *JsBradgeScript::_get_language() const {
  return JsBradgeScriptLanguage::get_singleton();
}

bool JsBradgeScript::_has_method(const StringName &method) const {
  return method == StringName("_ready") || method == StringName("_process") ||
      method == StringName("_physics_process") || method == StringName("_exit_tree");
}

bool JsBradgeScript::_has_static_method(const StringName &) const { return false; }

Variant JsBradgeScript::_get_script_method_argument_count(const StringName &method) const {
  if (method == StringName("_process") || method == StringName("_physics_process")) {
    return 1;
  }
  if (_has_method(method)) {
    return 0;
  }
  return Variant();
}

Dictionary JsBradgeScript::_get_method_info(const StringName &method) const {
  Dictionary info;
  if (_has_method(method)) {
    info["name"] = method;
  }
  return info;
}

bool JsBradgeScript::_is_tool() const { return false; }

bool JsBradgeScript::_is_valid() const { return metadata.error.is_empty(); }

bool JsBradgeScript::_is_abstract() const { return false; }

bool JsBradgeScript::_has_script_signal(const StringName &) const { return false; }

TypedArray<Dictionary> JsBradgeScript::_get_script_signal_list() const { return {}; }

bool JsBradgeScript::_has_property_default_value(const StringName &property) const {
  return has_exported_property(property);
}

Variant JsBradgeScript::_get_property_default_value(const StringName &property) const {
  for (int64_t index = 0; index < metadata.exports.size(); index += 1) {
    const JsBradgeScriptExportMetadata &export_metadata = metadata.exports[index];
    if (StringName(export_metadata.name) == property) {
      return export_metadata.default_value;
    }
  }
  return Variant();
}

void JsBradgeScript::_update_exports() {}

TypedArray<Dictionary> JsBradgeScript::_get_script_method_list() const { return {}; }

TypedArray<Dictionary> JsBradgeScript::_get_script_property_list() const {
  return exports_to_property_list(metadata.exports);
}

int32_t JsBradgeScript::_get_member_line(const StringName &) const { return -1; }

Dictionary JsBradgeScript::_get_constants() const { return {}; }

TypedArray<StringName> JsBradgeScript::_get_members() const { return {}; }

bool JsBradgeScript::_is_placeholder_fallback_enabled() const { return false; }

Variant JsBradgeScript::_get_rpc_config() const { return Variant(); }

void JsBradgeScript::set_source_path(const String &path) { source_path = path; }

String JsBradgeScript::get_source_path() const { return source_path; }

JsBradgeScriptMetadata JsBradgeScript::get_metadata() const { return metadata; }

bool JsBradgeScript::has_exported_property(const StringName &property) const {
  for (int64_t index = 0; index < metadata.exports.size(); index += 1) {
    if (StringName(metadata.exports[index].name) == property) {
      return true;
    }
  }
  return false;
}

} // namespace godot
