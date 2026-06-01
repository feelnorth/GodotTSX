#include "jsbradge_script_metadata.h"

#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

namespace {
String value_after_prefix(const String &line, const String &prefix) {
  return line.substr(prefix.length()).strip_edges();
}
} // namespace

JsBradgeScriptMetadata parse_jsbradge_script_metadata(const String &source) {
  JsBradgeScriptMetadata metadata;
  PackedStringArray lines = source.split("\n");
  for (int i = 0; i < lines.size(); i += 1) {
    const String line = lines[i].strip_edges();
    if (!line.begins_with("// @jsbradge ")) {
      continue;
    }

    const String directive = line.substr(String("// @jsbradge ").length()).strip_edges();
    if (directive.begins_with("class ")) {
      metadata.class_name = value_after_prefix(directive, "class ");
      continue;
    }
    if (directive.begins_with("manifest ")) {
      metadata.bundle_manifest_path = value_after_prefix(directive, "manifest ");
      continue;
    }
    if (directive.begins_with("runtime ")) {
      metadata.runtime_path = value_after_prefix(directive, "runtime ");
      continue;
    }
    if (directive.begins_with("autoProcess ")) {
      const String auto_process = value_after_prefix(directive, "autoProcess ");
      if (auto_process == "true") {
        metadata.auto_process = true;
      } else if (auto_process == "false") {
        metadata.auto_process = false;
      } else if (metadata.error.is_empty()) {
        metadata.error = "jsbradge_auto_process_invalid";
      }
    }
  }

  if (metadata.class_name.is_empty() && metadata.error.is_empty()) {
    metadata.error = "jsbradge_class_missing";
  }
  return metadata;
}

} // namespace godot
