#pragma once

#include <godot_cpp/variant/string.hpp>

namespace godot {

struct JsBradgeScriptMetadata {
  String class_name;
  String bundle_manifest_path;
  String runtime_path;
  String error;
  bool auto_process = true;
};

JsBradgeScriptMetadata parse_jsbradge_script_metadata(const String &source);

} // namespace godot
