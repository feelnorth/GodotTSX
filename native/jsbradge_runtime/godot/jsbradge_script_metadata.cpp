#include "jsbradge_script_metadata.h"

#include <godot_cpp/variant/variant.hpp>

namespace godot {

namespace {
String value_after_prefix(const String &line, const String &prefix) {
  return line.substr(prefix.length()).strip_edges();
}

bool is_allowed_lifecycle(const String &value) {
  return value == "start" || value == "update" || value == "physics_update" || value == "input" || value == "dispose";
}

bool is_valid_export_name(const String &value) {
  if (value.is_empty()) {
    return false;
  }

  const char32_t first = value[0];
  if (!((first >= 'A' && first <= 'Z') || (first >= 'a' && first <= 'z') || first == '_')) {
    return false;
  }

  for (int i = 1; i < value.length(); i += 1) {
    const char32_t ch = value[i];
    if (!((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || ch == '_')) {
      return false;
    }
  }
  return true;
}

PackedStringArray parse_lifecycle(const String &value, String &error) {
  PackedStringArray lifecycle;
  if (value.is_empty()) {
    return lifecycle;
  }

  PackedStringArray parts = value.split(",");
  for (int i = 0; i < parts.size(); i += 1) {
    const String item = parts[i].strip_edges();
    if (item.is_empty() || !is_allowed_lifecycle(item)) {
      if (error.is_empty()) {
        error = "jsbradge_lifecycle_invalid";
      }
      continue;
    }
    lifecycle.append(item);
  }
  return lifecycle;
}

Variant parse_export_default_value(const String &type, const String &value, bool has_default) {
  if (!has_default) {
    if (type == "number" || type == "float") {
      return 0.0;
    }
    if (type == "int") {
      return int64_t(0);
    }
    if (type == "boolean" || type == "bool") {
      return false;
    }
    if (type == "string") {
      return String();
    }
    return Variant();
  }
  const String trimmed = value.strip_edges();
  if (type == "number" || type == "float") {
    return trimmed.to_float();
  }
  if (type == "int") {
    return int64_t(trimmed.to_int());
  }
  if (type == "boolean" || type == "bool") {
    return trimmed == "true";
  }
  if (type == "string") {
    return trimmed;
  }
  return trimmed;
}

Vector<JsBradgeScriptExportMetadata> parse_exports(const String &value, String &error) {
  // Parser fixture: speed:number=4.5,enabled:boolean=true,title:string=Player
  Vector<JsBradgeScriptExportMetadata> exports;
  if (value.is_empty()) {
    return exports;
  }

  PackedStringArray parts = value.split(",");
  for (int i = 0; i < parts.size(); i += 1) {
    const String item = parts[i].strip_edges();

    PackedStringArray pair = item.split(":", false, 1);
    const String name = pair.size() > 0 ? pair[0].strip_edges() : "";
    String type_and_default = pair.size() > 1 && !pair[1].strip_edges().is_empty() ? pair[1].strip_edges() : "variant";
    PackedStringArray typed_parts = type_and_default.split("=", false, 1);
    const String type = typed_parts.size() > 0 && !typed_parts[0].strip_edges().is_empty() ? typed_parts[0].strip_edges() : "variant";
    const bool has_default = typed_parts.size() > 1;
    const String default_text = has_default ? typed_parts[1].strip_edges() : "";
    if (!is_valid_export_name(name)) {
      if (error.is_empty()) {
        error = "jsbradge_exports_invalid";
      }
      continue;
    }
    JsBradgeScriptExportMetadata export_metadata;
    export_metadata.name = name;
    export_metadata.type = type;
    export_metadata.default_value = parse_export_default_value(type, default_text, has_default);
    exports.push_back(export_metadata);
  }
  return exports;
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
      continue;
    }
    if (directive.begins_with("lifecycle ")) {
      metadata.lifecycle = parse_lifecycle(value_after_prefix(directive, "lifecycle "), metadata.error);
      continue;
    }
    if (directive.begins_with("owner ")) {
      metadata.owner = value_after_prefix(directive, "owner ");
      if (!metadata.owner.is_empty() && metadata.owner != "typescript" && metadata.error.is_empty()) {
        metadata.error = "jsbradge_owner_invalid";
      }
      continue;
    }
    if (directive.begins_with("exports ")) {
      metadata.exports = parse_exports(value_after_prefix(directive, "exports "), metadata.error);
    }
  }

  if (metadata.class_name.is_empty() && metadata.error.is_empty()) {
    metadata.error = "jsbradge_class_missing";
  }
  if (metadata.lifecycle.is_empty()) {
    metadata.has_process_hook = metadata.auto_process;
    metadata.has_physics_process_hook = metadata.auto_process;
    metadata.has_input_hook = false;
  } else {
    bool saw_update = false;
    bool saw_physics_update = false;
    bool saw_input = false;
    for (int i = 0; i < metadata.lifecycle.size(); i += 1) {
      const String &item = metadata.lifecycle[i];
      if (item == "update") saw_update = true;
      else if (item == "physics_update") saw_physics_update = true;
      else if (item == "input") saw_input = true;
    }
    metadata.has_process_hook = metadata.auto_process && saw_update;
    metadata.has_physics_process_hook = metadata.auto_process && saw_physics_update;
    metadata.has_input_hook = saw_input;
  }
  metadata.is_commercial = metadata.owner == "typescript" && !metadata.bundle_manifest_path.is_empty();
  return metadata;
}

void validate_jsbradge_commercial_script_metadata(JsBradgeScriptMetadata &metadata) {
  if (!metadata.error.is_empty()) {
    return;
  }
  if (metadata.bundle_manifest_path.is_empty()) {
    metadata.error = "jsbradge_manifest_missing";
    return;
  }
  if (metadata.owner != "typescript") {
    metadata.error = "jsbradge_owner_invalid";
  }
}

} // namespace godot
