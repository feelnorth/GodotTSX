#include "jsbradge_script_resource_loader.h"

#include "../core/jsbradge_bundle_crypto.h"
#include "jsbradge_script.h"

#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void JsBradgeScriptResourceLoader::_bind_methods() {}

PackedStringArray JsBradgeScriptResourceLoader::_get_recognized_extensions() const {
  PackedStringArray extensions;
#if JSBRADGE_SHIPPING
  extensions.push_back("gdr");
#endif
  extensions.push_back("ts");
  extensions.push_back("js");
  return extensions;
}

bool JsBradgeScriptResourceLoader::_handles_type(const StringName &type) const {
  if (type.is_empty()) {
    return true;
  }
#if JSBRADGE_SHIPPING
  const StringName k_script_cls("GdNativeScriptRes");
#else
  const StringName k_script_cls("JsBradgeScript");
#endif
  return type == StringName("Resource") ||
      type == StringName("Script") ||
      type == k_script_cls ||
      ClassDB::is_parent_class(type, StringName("Script")) ||
      ClassDB::is_parent_class(k_script_cls, type);
}

String JsBradgeScriptResourceLoader::_get_resource_type(const String &path) const {
#if JSBRADGE_SHIPPING
  if (path.ends_with(".gdr") || path.ends_with(".ts") || path.ends_with(".js")) {
    return "Script";
  }
  return "";
#else
  if (path.ends_with(".ts") && !path.ends_with(".d.ts")) {
    return "Script";
  }
  if (path.ends_with(".js")) {
    return "Script";
  }
  return "";
#endif
}

Variant JsBradgeScriptResourceLoader::_load(const String &path, const String &original_path, bool, int32_t cache_mode) const {
  if (path.is_empty() || path == "res://" || path.ends_with("/")) {
    return Variant();
  }
  Ref<FileAccess> file = FileAccess::open(path, FileAccess::READ);
  for (int attempt = 0; file.is_null() && attempt < 4 && FileAccess::file_exists(path); ++attempt) {
    if (OS *os = OS::get_singleton()) {
      os->delay_usec(8000);
    }
    file = FileAccess::open(path, FileAccess::READ);
  }
  if (file.is_null()) {
    return Variant();
  }
  const String effective_path = !original_path.is_empty() ? original_path : path;
  Ref<JsBradgeScript> script;
  script.instantiate();
  script->set_source_path(effective_path);
  if (cache_mode != CACHE_MODE_IGNORE && !effective_path.is_empty()) {
    script->set_path_cache(effective_path);
  }
  const String raw_text = file->get_as_text();
  if (jsbradge_is_protected_script_stub(raw_text)) {
    JsBradgeScriptMetadata protected_meta;
    if (jsbradge_try_resolve_protected_script_metadata(effective_path, protected_meta)) {
      script->set_protected_metadata(protected_meta);
      return script;
    }
  }
#if JSBRADGE_SHIPPING
  {
    JsBradgeScriptMetadata protected_meta;
    if (jsbradge_try_resolve_protected_script_metadata(effective_path, protected_meta)) {
      script->set_protected_metadata(protected_meta);
      return script;
    }
  }
#endif
  script->_set_source_code(raw_text);
  script->_reload(false);
  return script;
}

} // namespace godot
