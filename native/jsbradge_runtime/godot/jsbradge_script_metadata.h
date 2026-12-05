#pragma once

#include <godot_cpp/classes/global_constants.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/templates/vector.hpp>

namespace godot {

struct JsBradgeScriptExportMetadata {
  String name;
  String type;
  Variant default_value;
  PropertyHint property_hint = PROPERTY_HINT_NONE;
  String hint_string;
  uint32_t usage = PROPERTY_USAGE_DEFAULT;
};

struct JsBradgeScriptSignalArg {
  String name;
  String type;
};

struct JsBradgeScriptSignalMetadata {
  String name;
  Vector<JsBradgeScriptSignalArg> args;
  int32_t line = 0;
};

struct JsBradgeScriptMethodMetadata {
  String name;
  int32_t arg_count = 0;
  int32_t line = 0;
};

struct JsBradgeScriptMetadata {
  String class_name;
  String base_type;
  String bundle_manifest_path;
  String runtime_path;
  bool auto_process = true;
  bool is_tool = false;
  bool has_process_hook = true;
  bool has_physics_process_hook = true;
  bool has_input_hook = false;
  bool is_commercial = false;
  PackedStringArray lifecycle;
  String owner;
  Vector<JsBradgeScriptExportMetadata> exports;
  Vector<JsBradgeScriptSignalMetadata> signals;
  Vector<JsBradgeScriptMethodMetadata> custom_methods;
  String error;
};

JsBradgeScriptMetadata parse_jsbradge_script_metadata(const String &source);
void validate_jsbradge_commercial_script_metadata(JsBradgeScriptMetadata &metadata);

} // namespace godot
