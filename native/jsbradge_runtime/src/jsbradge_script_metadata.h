#pragma once

#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

struct JsBradgeScriptExport {
  String name;
  String type;
};

struct JsBradgeScriptMetadata {
  String class_name;
  String bundle_manifest_path;
  String runtime_path;
  bool auto_process = true;
  PackedStringArray lifecycle;
  String owner;
  Array exports;
  String error;
};

JsBradgeScriptMetadata parse_jsbradge_script_metadata(const String &source);
void validate_jsbradge_commercial_script_metadata(JsBradgeScriptMetadata &metadata);

} // namespace godot
