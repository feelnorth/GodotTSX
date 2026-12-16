#include <godot_cpp/variant/utility_functions.hpp>
#include "godottsx_script.h"

#include "../core/godottsx_build_config.h"
#include "../core/godottsx_bundle_crypto.h"
#include "godottsx_script_instance.h"
#include "godottsx_script_language.h"

#include <godot_cpp/classes/script_language.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/property_info.hpp>

namespace godot {

namespace {

Variant::Type variant_type_for_godottsx_export(const GodotTSXScriptExportMetadata &export_metadata) {
  const String &type = export_metadata.type;
  if (type == "number" || type == "float" || type == "range") return Variant::FLOAT;
  if (type == "int" || type == "enum") return Variant::INT;
  if (type == "boolean" || type == "bool") return Variant::BOOL;
  if (type == "string" || type == "multiline" || type == "file") return Variant::STRING;
  if (type == "StringName") return Variant::STRING_NAME;
  if (type == "NodePath") return Variant::NODE_PATH;
  if (type == "Vector2") return Variant::VECTOR2;
  if (type == "Vector2i") return Variant::VECTOR2I;
  if (type == "Vector3") return Variant::VECTOR3;
  if (type == "Vector3i") return Variant::VECTOR3I;
  if (type == "Vector4") return Variant::VECTOR4;
  if (type == "Color") return Variant::COLOR;
  if (type == "Rect2") return Variant::RECT2;
  if (type == "Rect2i") return Variant::RECT2I;
  if (type == "Array") return Variant::ARRAY;
  if (type == "Dictionary") return Variant::DICTIONARY;
  if (export_metadata.property_hint == PROPERTY_HINT_RESOURCE_TYPE) return Variant::OBJECT;
  return Variant::NIL;
}

void assign_type_and_hint_for_signal(const String &raw_type, Variant::Type &out_vtype, PropertyHint &out_hint, String &out_hint_str) {
  const String spec = raw_type.strip_edges();
  out_hint = PROPERTY_HINT_NONE;
  out_hint_str = "";
  if (spec == "number" || spec == "float") { out_vtype = Variant::FLOAT; return; }
  if (spec == "int") { out_vtype = Variant::INT; return; }
  if (spec == "boolean" || spec == "bool") { out_vtype = Variant::BOOL; return; }
  if (spec == "string") { out_vtype = Variant::STRING; return; }
  if (spec == "StringName") { out_vtype = Variant::STRING_NAME; return; }
  if (spec == "NodePath") { out_vtype = Variant::NODE_PATH; return; }
  if (spec == "Vector2") { out_vtype = Variant::VECTOR2; return; }
  if (spec == "Vector2i") { out_vtype = Variant::VECTOR2I; return; }
  if (spec == "Vector3") { out_vtype = Variant::VECTOR3; return; }
  if (spec == "Vector3i") { out_vtype = Variant::VECTOR3I; return; }
  if (spec == "Vector4") { out_vtype = Variant::VECTOR4; return; }
  if (spec == "Color") { out_vtype = Variant::COLOR; return; }
  if (spec == "Rect2") { out_vtype = Variant::RECT2; return; }
  if (spec == "Rect2i") { out_vtype = Variant::RECT2I; return; }
  if (spec == "Array") { out_vtype = Variant::ARRAY; return; }
  if (spec == "Dictionary") { out_vtype = Variant::DICTIONARY; return; }
  out_vtype = Variant::NIL;
}

TypedArray<Dictionary> exports_to_property_list(const Vector<GodotTSXScriptExportMetadata> &exports) {
  TypedArray<Dictionary> properties;
  for (int64_t index = 0; index < exports.size(); index += 1) {
    const GodotTSXScriptExportMetadata &export_metadata = exports[index];
    const uint32_t usage = export_metadata.usage == 0 ? PROPERTY_USAGE_DEFAULT : export_metadata.usage;
    PropertyInfo info(
        variant_type_for_godottsx_export(export_metadata),
        StringName(export_metadata.name),
        export_metadata.property_hint,
        export_metadata.hint_string,
        usage);
    properties.push_back(Dictionary(info));
  }
  return properties;
}

bool line_contains_ts_method(const String &line, const String &method) {
  const String trimmed = line.strip_edges();
  const String compact_call = method + String("(");
  const String spaced_call = method + String(" (");
  const String async_prefix = String("async ") + method;
  return trimmed.find(compact_call) >= 0 || trimmed.find(spaced_call) >= 0 ||
      trimmed.find(async_prefix + String("(")) >= 0 || trimmed.find(async_prefix + String(" (")) >= 0;
}

Dictionary make_method_info(const StringName &name, int32_t line) {
  Dictionary result;
  result["name"] = name;
  result["line"] = int64_t(line);
  return result;
}

} // namespace

void GodotTSXScript::_bind_methods() {
#if GODOTTSX_ENABLE_TEST_PROBES
  ClassDB::bind_method(D_METHOD("get_frame_notification_dispatches"), &GodotTSXScript::get_frame_notification_dispatches);
#endif
#if !GODOTTSX_SHIPPING
  ClassDB::bind_method(D_METHOD("set_source_path", "path"), &GodotTSXScript::set_source_path);
  ClassDB::bind_method(D_METHOD("get_source_path"), &GodotTSXScript::get_source_path);
  ClassDB::bind_method(D_METHOD("get_source_member_lines"), &GodotTSXScript::get_source_member_lines);
  ClassDB::bind_method(
      D_METHOD("export_protected_metadata_dictionary"),
      &GodotTSXScript::export_protected_metadata_dictionary);
#endif
}

bool GodotTSXScript::_editor_can_reload_from_file() { return true; }

bool GodotTSXScript::_can_instantiate() const { return metadata.error.is_empty(); }

Ref<Script> GodotTSXScript::_get_base_script() const { return Ref<Script>(); }

StringName GodotTSXScript::_get_global_name() const { return StringName(metadata.class_name); }

bool GodotTSXScript::_inherits_script(const Ref<Script> &) const { return false; }

StringName GodotTSXScript::_get_instance_base_type() const {
  return metadata.base_type.is_empty() ? StringName("Node") : StringName(metadata.base_type);
}

void *GodotTSXScript::_instance_create(Object *for_object) const {
  return GodotTSXScriptInstance::create(for_object, const_cast<GodotTSXScript *>(this));
}

void *GodotTSXScript::_placeholder_instance_create(Object *) const { return nullptr; }

bool GodotTSXScript::_instance_has(Object *) const { return false; }

bool GodotTSXScript::_has_source_code() const { return true; }

String GodotTSXScript::_get_source_code() const { return source_code; }

void GodotTSXScript::_set_source_code(const String &code) {
  protected_stub = false;
  source_code = code;
  replace_metadata(parse_godottsx_script_metadata(source_code, source_path));
  if (!metadata.error.is_empty() && !source_path.is_empty()) UtilityFunctions::push_error(metadata.error);
  has_cached_runtime_node_path = false;
  confirmed_canonical_runtime_id = 0;
  collect_source_member_lines();
  refresh_cached_commercial_diagnostic();
}

void GodotTSXScript::set_protected_metadata(const GodotTSXScriptMetadata &meta) {
  protected_stub = true;
  source_code = String();
  replace_metadata(meta);
  has_cached_runtime_node_path = false;
  confirmed_canonical_runtime_id = 0;
  source_member_lines.clear();
  refresh_cached_commercial_diagnostic();
}

#if !GODOTTSX_SHIPPING
Dictionary GodotTSXScript::export_protected_metadata_dictionary() const {
  Dictionary dict;
  dict["owner"] = metadata.owner;
  dict["className"] = metadata.class_name;
  dict["baseType"] = metadata.base_type;
  dict["bundleManifestPath"] = metadata.bundle_manifest_path;
  dict["runtimePath"] = metadata.runtime_path;
  dict["autoProcess"] = metadata.auto_process;
  dict["isTool"] = metadata.is_tool;
  dict["hasProcessHook"] = metadata.has_process_hook;
  dict["hasPhysicsProcessHook"] = metadata.has_physics_process_hook;
  dict["hasInputHook"] = metadata.has_input_hook;
  dict["isCommercial"] = metadata.is_commercial;

  Array lc;
  for (int64_t i = 0; i < metadata.lifecycle.size(); ++i) {
    lc.push_back(metadata.lifecycle[i]);
  }
  dict["lifecycle"] = lc;

  Array exps;
  for (int64_t i = 0; i < metadata.exports.size(); ++i) {
    const GodotTSXScriptExportMetadata &em = metadata.exports[i];
    Dictionary ed;
    ed["name"] = em.name;
    ed["type"] = em.type;
    if (em.default_value.get_type() != Variant::NIL) {
      ed["defaultValue"] = em.default_value;
    }
    ed["propertyHint"] = int64_t(em.property_hint);
    ed["hintString"] = em.hint_string;
    ed["usage"] = int64_t(em.usage);
    exps.push_back(ed);
  }
  dict["exports"] = exps;

  Array sigs;
  for (int64_t i = 0; i < metadata.signals.size(); ++i) {
    const GodotTSXScriptSignalMetadata &sm = metadata.signals[i];
    Dictionary sd;
    sd["name"] = sm.name;
    sd["line"] = int64_t(sm.line);
    Array sargs;
    for (int64_t j = 0; j < sm.args.size(); ++j) {
      Dictionary ad;
      ad["name"] = sm.args[j].name;
      ad["type"] = sm.args[j].type;
      sargs.push_back(ad);
    }
    sd["args"] = sargs;
    sigs.push_back(sd);
  }
  dict["signals"] = sigs;

  Array methods;
  for (int64_t i = 0; i < metadata.custom_methods.size(); ++i) {
    const GodotTSXScriptMethodMetadata &mm = metadata.custom_methods[i];
    Dictionary md;
    md["name"] = mm.name;
    md["argCount"] = int64_t(mm.arg_count);
    md["line"] = int64_t(mm.line);
    methods.push_back(md);
  }
  dict["customMethods"] = methods;
  return dict;
}
#endif

Error GodotTSXScript::_reload(bool) {
  if (protected_stub) {
    return metadata.error.is_empty() ? OK : ERR_PARSE_ERROR;
  }
  replace_metadata(parse_godottsx_script_metadata(source_code, source_path));
  if (!metadata.error.is_empty() && !source_path.is_empty()) UtilityFunctions::push_error(metadata.error);
  has_cached_runtime_node_path = false;
  confirmed_canonical_runtime_id = 0;
  collect_source_member_lines();
  refresh_cached_commercial_diagnostic();
  return metadata.error.is_empty() ? OK : ERR_PARSE_ERROR;
}

StringName GodotTSXScript::_get_doc_class_name() const { return StringName(metadata.class_name); }

TypedArray<Dictionary> GodotTSXScript::_get_documentation() const { return {}; }

ScriptLanguage *GodotTSXScript::_get_language() const {
  return GodotTSXScriptLanguage::get_singleton();
}

bool GodotTSXScript::_has_method(const StringName &method) const {
  if (const GodotTSXScriptLanguage *lang = GodotTSXScriptLanguage::get_singleton()) {
    const uintptr_t m_ptr = *reinterpret_cast<const uintptr_t *>(method._native_ptr());
    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_input._native_ptr())) {
      return metadata.has_input_hook;
    }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_RUNTIME_VARIANT_V8
    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_process._native_ptr())) {
      return metadata.has_process_hook;
    }
    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_physics_process._native_ptr())) {
      return metadata.has_physics_process_hook;
    }
    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_ready._native_ptr()) ||
        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_exit_tree._native_ptr())) return true;
#else
    if (m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_ready._native_ptr()) ||
        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_process._native_ptr()) ||
        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_physics_process._native_ptr()) ||
        m_ptr == *reinterpret_cast<const uintptr_t *>(lang->sn_exit_tree._native_ptr())) {
      return true;
    }
#endif
  } else {
    if (method == StringName("_input")) return metadata.has_input_hook;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_RUNTIME_VARIANT_V8
    if (method == StringName("_process")) return metadata.has_process_hook;
    if (method == StringName("_physics_process")) return metadata.has_physics_process_hook;
    if (method == StringName("_ready") || method == StringName("_exit_tree")) return true;
#else
    if (method == StringName("_ready") || method == StringName("_process") ||
        method == StringName("_physics_process") || method == StringName("_exit_tree")) {
      return true;
    }
#endif
  }
  if (!metadata.custom_methods.is_empty()) {
    const String target_name(method);
    if (!target_name.is_empty() && target_name[0] != '_') {
      for (int64_t i = 0; i < metadata.custom_methods.size(); i += 1) {
        if (metadata.custom_methods[i].name == target_name) {
          return true;
        }
      }
    }
  }
  return false;
}

bool GodotTSXScript::_has_static_method(const StringName &) const { return false; }

Variant GodotTSXScript::_get_script_method_argument_count(const StringName &method) const {
  if (const GodotTSXScriptLanguage *lang = GodotTSXScriptLanguage::get_singleton()) {
    if (method == lang->sn_process || method == lang->sn_physics_process) {
      return 1;
    }
  } else if (method == StringName("_process") || method == StringName("_physics_process")) {
    return 1;
  }
  if (!metadata.custom_methods.is_empty()) {
    const String target_name(method);
    for (int64_t i = 0; i < metadata.custom_methods.size(); i += 1) {
      if (metadata.custom_methods[i].name == target_name) {
        return int64_t(metadata.custom_methods[i].arg_count);
      }
    }
  }
  if (_has_method(method)) {
    return 0;
  }
  return Variant();
}

Dictionary GodotTSXScript::_get_method_info(const StringName &method) const {
  Dictionary info;
  if (!metadata.custom_methods.is_empty()) {
    const String target_name(method);
    for (int64_t i = 0; i < metadata.custom_methods.size(); i += 1) {
      if (metadata.custom_methods[i].name == target_name) {
        Array args_arr;
        for (int32_t a = 0; a < metadata.custom_methods[i].arg_count; a += 1) {
          args_arr.push_back(Dictionary(PropertyInfo(Variant::NIL, StringName(String("arg") + String::num_int64(a)))));
        }
        info["name"] = method;
        info["args"] = args_arr;
        info["default_args"] = Array();
        info["flags"] = int64_t(METHOD_FLAG_NORMAL);
        info["return"] = Dictionary(PropertyInfo(Variant::NIL, ""));
        return info;
      }
    }
  }
  if (_has_method(method)) {
    info["name"] = method;
  }
  return info;
}

bool GodotTSXScript::_is_tool() const { return metadata.is_tool; }

bool GodotTSXScript::_is_valid() const { return metadata.error.is_empty(); }

bool GodotTSXScript::_is_abstract() const { return false; }

bool GodotTSXScript::_has_script_signal(const StringName &signal) const {
  const String target_name(signal);
  for (int64_t index = 0; index < metadata.signals.size(); index += 1) {
    if (metadata.signals[index].name == target_name) {
      return true;
    }
  }
  return false;
}

TypedArray<Dictionary> GodotTSXScript::_get_script_signal_list() const {
  TypedArray<Dictionary> result;
  for (int64_t index = 0; index < metadata.signals.size(); index += 1) {
    const GodotTSXScriptSignalMetadata &sig = metadata.signals[index];
    Array args_arr;
    for (int64_t a = 0; a < sig.args.size(); a += 1) {
      Variant::Type arg_vtype = Variant::NIL;
      PropertyHint arg_hint = PROPERTY_HINT_NONE;
      String arg_hint_str;
      assign_type_and_hint_for_signal(sig.args[a].type, arg_vtype, arg_hint, arg_hint_str);
      PropertyInfo pinfo(
          arg_vtype,
          StringName(sig.args[a].name),
          arg_hint,
          arg_hint_str,
          PROPERTY_USAGE_DEFAULT);
      args_arr.push_back(Dictionary(pinfo));
    }
    Dictionary info;
    info["name"] = sig.name;
    info["args"] = args_arr;
    info["default_args"] = Array();
    info["flags"] = int64_t(METHOD_FLAG_NORMAL);
    info["id"] = int64_t(index);
    info["return"] = Dictionary(PropertyInfo(Variant::NIL, ""));
    result.push_back(info);
  }
  return result;
}

bool GodotTSXScript::_has_property_default_value(const StringName &property) const {
  return has_exported_property(property);
}

Variant GodotTSXScript::_get_property_default_value(const StringName &property) const {
  const auto *entry = find_export(property);
  return entry != nullptr ? entry->default_value : Variant();
}

void GodotTSXScript::_update_exports() {}

TypedArray<Dictionary> GodotTSXScript::_get_script_method_list() const {
  TypedArray<Dictionary> methods;
  static const char *method_names[] = {"start", "update", "physicsUpdate", "input", "dispose"};
  for (int64_t index = 0; index < 5; index += 1) {
    const StringName method_name(method_names[index]);
    if (source_member_lines.has(method_name)) {
      methods.push_back(make_method_info(method_name, int32_t(int64_t(source_member_lines.get(method_name, -1)))));
    }
  }
  for (int64_t m = 0; m < metadata.custom_methods.size(); m += 1) {
    const GodotTSXScriptMethodMetadata &cm = metadata.custom_methods[m];
    Array args_arr;
    for (int32_t a = 0; a < cm.arg_count; a += 1) {
      args_arr.push_back(Dictionary(PropertyInfo(Variant::NIL, StringName(String("arg") + String::num_int64(a)))));
    }
    Dictionary info = make_method_info(StringName(cm.name), cm.line);
    info["args"] = args_arr;
    info["default_args"] = Array();
    info["flags"] = int64_t(METHOD_FLAG_NORMAL);
    info["return"] = Dictionary(PropertyInfo(Variant::NIL, ""));
    methods.push_back(info);
  }
  return methods;
}

TypedArray<Dictionary> GodotTSXScript::_get_script_property_list() const {
  return exports_to_property_list(metadata.exports);
}

int32_t GodotTSXScript::_get_member_line(const StringName &member) const {
  if (!source_member_lines.has(member)) {
    return -1;
  }
  return int32_t(int64_t(source_member_lines.get(member, -1)));
}

Dictionary GodotTSXScript::_get_constants() const { return {}; }

TypedArray<StringName> GodotTSXScript::_get_members() const {
  TypedArray<StringName> members;
  Array keys = source_member_lines.keys();
  for (int64_t index = 0; index < keys.size(); index += 1) {
    members.push_back(StringName(String(keys[index])));
  }
  return members;
}

bool GodotTSXScript::_is_placeholder_fallback_enabled() const { return false; }

Variant GodotTSXScript::_get_rpc_config() const { return Variant(); }

void GodotTSXScript::set_source_path(const String &path) {
  source_path = path;
  refresh_cached_commercial_diagnostic();
}

String GodotTSXScript::get_source_path() const { return source_path; }

void GodotTSXScript::set_source_code(const String &code) { _set_source_code(code); }

GodotTSXScriptMetadata GodotTSXScript::get_metadata() const { return metadata; }

Dictionary GodotTSXScript::get_source_member_lines() const {
  return source_member_lines.duplicate(true);
}

bool GodotTSXScript::has_exported_property(const StringName &property) const {
  return export_indices.has(property);
}

const GodotTSXScriptExportMetadata *GodotTSXScript::find_export(const StringName &name) const {
  const auto *index = export_indices.getptr(name);
  return index != nullptr ? &metadata.exports[*index] : nullptr;
}

GodotTSXScript::~GodotTSXScript() {
  for (const auto &entry : list_borrows) {
    internal::free_c_property_list(const_cast<GDExtensionPropertyInfo *>(entry.first));
  }
}

bool GodotTSXScript::copy_export_default(const StringName &name, Variant &value) const {
  std::lock_guard<std::mutex> lock(export_list_mutex);
  const auto *entry = find_export(name);
  if (!entry) return false;
  value = entry->default_value;
  return true;
}

void GodotTSXScript::replace_metadata(GodotTSXScriptMetadata updated) {
  std::lock_guard<std::mutex> lock(export_list_mutex);
  metadata = std::move(updated);
  if (current_export_list != nullptr && list_borrows.at(current_export_list) == 0) {
    list_borrows.erase(current_export_list);
    internal::free_c_property_list(current_export_list);
  }
  current_export_list = nullptr;
  export_indices.clear();
  for (int32_t i = 0; i < metadata.exports.size(); ++i) {
    auto &entry = metadata.exports.write[i];
    entry.variant_type = variant_type_for_godottsx_export(entry);
    export_indices.insert(StringName(entry.name), i);
  }
}

const GDExtensionPropertyInfo *GodotTSXScript::borrow_export_list(uint32_t *count) {
  std::lock_guard<std::mutex> lock(export_list_mutex);
  if (count != nullptr) *count = static_cast<uint32_t>(metadata.exports.size());
  if (metadata.exports.is_empty()) return nullptr;
  if (current_export_list == nullptr) {
    auto *properties = memnew(List<PropertyInfo>);
    for (const auto &entry : metadata.exports) {
      properties->push_back(PropertyInfo(entry.variant_type, StringName(entry.name),
          entry.property_hint, entry.hint_string, entry.usage));
    }
    current_export_list = internal::create_c_property_list(properties, nullptr);
  }
  ++list_borrows[current_export_list];
  return current_export_list;
}

void GodotTSXScript::release_export_list(const GDExtensionPropertyInfo *list) {
  if (list == nullptr) return;
  std::lock_guard<std::mutex> lock(export_list_mutex);
  auto it = list_borrows.find(list);
  if (it == list_borrows.end()) return;
  if (--it->second == 0 && list != current_export_list) {
    internal::free_c_property_list(const_cast<GDExtensionPropertyInfo *>(list));
    list_borrows.erase(it);
  }
}

void GodotTSXScript::collect_source_member_lines() {
  source_member_lines.clear();
#if !GODOTTSX_SHIPPING
  PackedStringArray lines = source_code.split("\n");
  for (int64_t index = 0; index < lines.size(); index += 1) {
    const String line = lines[index].strip_edges();
    const int64_t editor_line = index + 1;
    if ((line.begins_with("@gdclass") || line.begins_with("export class ") || line.begins_with("export default class ")) &&
        !metadata.class_name.is_empty() && !source_member_lines.has(StringName(metadata.class_name))) {
      source_member_lines[StringName(metadata.class_name)] = editor_line;
    }
    if (line.begins_with("@gdexport")) {
      String decl_line = line;
      if (index + 1 < lines.size()) {
        const String next_trimmed = lines[index + 1].strip_edges();
        if (!next_trimmed.begins_with("@") && !next_trimmed.is_empty()) {
          decl_line = next_trimmed;
        }
      }
      for (int64_t export_index = 0; export_index < metadata.exports.size(); export_index += 1) {
        const String &exp_name = metadata.exports[export_index].name;
        if (!exp_name.is_empty() && (decl_line.contains(exp_name) || line.contains(exp_name))) {
          source_member_lines[StringName(exp_name)] = editor_line;
        }
      }
    }
    if (line_contains_ts_method(line, "_notification")) source_member_lines[StringName("_notification")] = editor_line;
    if ((metadata.explicit_manifest && line_contains_ts_method(line, "start")) || line_contains_ts_method(line, "_ready")) {
      source_member_lines[StringName("start")] = editor_line;
    }
    if ((metadata.explicit_manifest && line_contains_ts_method(line, "update")) || line_contains_ts_method(line, "_process")) {
      source_member_lines[StringName("update")] = editor_line;
    }
    if ((metadata.explicit_manifest && line_contains_ts_method(line, "physicsUpdate")) || line_contains_ts_method(line, "_physics_process")) {
      source_member_lines[StringName("physicsUpdate")] = editor_line;
    }
    if ((metadata.explicit_manifest && line_contains_ts_method(line, "input")) || line_contains_ts_method(line, "_input")) {
      source_member_lines[StringName("input")] = editor_line;
    }
    if ((metadata.explicit_manifest && line_contains_ts_method(line, "dispose")) || line_contains_ts_method(line, "_exit_tree")) {
      source_member_lines[StringName("dispose")] = editor_line;
    }
  }
  for (int64_t s = 0; s < metadata.signals.size(); s += 1) {
    const GodotTSXScriptSignalMetadata &sig = metadata.signals[s];
    if (!sig.name.is_empty() && sig.line > 0) {
      source_member_lines[StringName(sig.name)] = int64_t(sig.line);
    }
  }
  for (int64_t m = 0; m < metadata.custom_methods.size(); m += 1) {
    const GodotTSXScriptMethodMetadata &cm = metadata.custom_methods[m];
    if (!cm.name.is_empty() && cm.line > 0) {
      source_member_lines[StringName(cm.name)] = int64_t(cm.line);
    }
  }
#endif
}

void GodotTSXScript::refresh_cached_commercial_diagnostic() {
  cached_commercial_diagnostic.clear();
  cached_commercial_diagnostic["className"] = metadata.class_name;
  cached_commercial_diagnostic[jsb_key_source_path()] = source_path;
  cached_commercial_diagnostic[jsb_key_manifest_path()] = metadata.bundle_manifest_path;
  cached_commercial_diagnostic["owner"] = metadata.owner;

  ascii_handle_prefix.clear();
  const int64_t cname_len = metadata.class_name.length();
  if (cname_len > 0 && cname_len <= 96) {
    const char32_t *src = metadata.class_name.ptr();
    std::string prefix;
    prefix.resize(static_cast<size_t>(cname_len + 1));
    bool all_ascii = true;
    for (int64_t i = 0; i < cname_len; ++i) {
      const char32_t c = src[i];
      if (c == 0 || c >= 0x80) {
        all_ascii = false;
        break;
      }
      prefix[static_cast<size_t>(i)] = static_cast<char>(c);
    }
    if (all_ascii) {
      prefix[static_cast<size_t>(cname_len)] = '_';
      ascii_handle_prefix = std::move(prefix);
    }
  }
}

} // namespace godot
