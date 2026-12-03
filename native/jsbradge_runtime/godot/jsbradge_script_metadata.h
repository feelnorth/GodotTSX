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

struct JsBradgeScriptMetadata {
  String class_name;
  String bundle_manifest_path;
  String runtime_path;
  bool auto_process = true;
  bool has_process_hook = true;
  bool has_physics_process_hook = true;
  bool has_input_hook = false;
  bool is_commercial = false;
  PackedStringArray lifecycle;
  String owner;
  Vector<JsBradgeScriptExportMetadata> exports;
  String error;
};

JsBradgeScriptMetadata parse_jsbradge_script_metadata(const String &source);
void validate_jsbradge_commercial_script_metadata(JsBradgeScriptMetadata &metadata);

} // namespace godot
