#pragma once

#include <godot_cpp/classes/global_constants.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>
#include <godot_cpp/templates/vector.hpp>

namespace godot {

struct GodotTSXScriptExportMetadata {
  String name;
  String type;
  Variant::Type variant_type = Variant::NIL;
  Variant default_value;
  PropertyHint property_hint = PROPERTY_HINT_NONE;
  String hint_string;
  uint32_t usage = PROPERTY_USAGE_DEFAULT;
};

struct GodotTSXScriptSignalArg {
  String name;
  String type;
};

struct GodotTSXScriptSignalMetadata {
  String name;
  Vector<GodotTSXScriptSignalArg> args;
  int32_t line = 0;
};

struct GodotTSXScriptMethodMetadata {
  String name;
  int32_t arg_count = 0;
  int32_t line = 0;
};

struct GodotTSXScriptMetadata {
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
  bool explicit_manifest = false;
  PackedStringArray lifecycle;
  String owner;
  Vector<GodotTSXScriptExportMetadata> exports;
  Vector<GodotTSXScriptSignalMetadata> signals;
  Vector<GodotTSXScriptMethodMetadata> custom_methods;
  String error;
  int32_t error_line = 1;
};

GodotTSXScriptMetadata parse_godottsx_script_metadata(const String &source, const String &source_path = String());
void validate_godottsx_commercial_script_metadata(GodotTSXScriptMetadata &metadata);

} // namespace godot
