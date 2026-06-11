#include "jsbradge_script_resource_loader.h"

#include "jsbradge_script.h"

#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void JsBradgeScriptResourceLoader::_bind_methods() {}

PackedStringArray JsBradgeScriptResourceLoader::_get_recognized_extensions() const {
  PackedStringArray extensions;
  extensions.push_back("ts");
  extensions.push_back("js");
  return extensions;
}

bool JsBradgeScriptResourceLoader::_handles_type(const StringName &type) const {
  return type == StringName("Script") || type == StringName("JsBradgeScript");
}

String JsBradgeScriptResourceLoader::_get_resource_type(const String &path) const {
  if (path.ends_with(".ts") || path.ends_with(".js")) {
    return "Script";
  }
  return "";
}

Variant JsBradgeScriptResourceLoader::_load(const String &path, const String &, bool, int32_t) const {
  Ref<FileAccess> file = FileAccess::open(path, FileAccess::READ);
  if (file.is_null()) {
    return Variant();
  }
  Ref<JsBradgeScript> script;
  script.instantiate();
  script->set_source_path(path);
  script->_set_source_code(file->get_as_text());
  script->_reload(false);
  return script;
}

} // namespace godot
