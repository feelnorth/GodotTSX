#include "godottsx_script_resource_saver.h"

#include "godottsx_script.h"

#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/resource_saver.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void GodotTSXScriptResourceSaver::_bind_methods() {}

bool GodotTSXScriptResourceSaver::is_godottsx_script_path(const String &path) const {
#if GODOTTSX_SHIPPING
  return path.ends_with(".gdr") || path.ends_with(".ts") || path.ends_with(".js");
#else
  return path.ends_with(".ts") || path.ends_with(".js");
#endif
}

Error GodotTSXScriptResourceSaver::_save(const Ref<Resource> &resource, const String &path, uint32_t flags) {
  if (!_recognize_path(resource, path)) {
    return ERR_FILE_UNRECOGNIZED;
  }

  Ref<GodotTSXScript> script = resource;
  Ref<FileAccess> file = FileAccess::open(path, FileAccess::WRITE);
  if (file.is_null()) {
    return ERR_CANT_OPEN;
  }
  file->store_string(script->get_source_code());
  script->set_source_path(path);
  if (!path.is_empty() && ((flags & ResourceSaver::FLAG_CHANGE_PATH) != 0 || script->get_path().is_empty())) {
    script->take_over_path(path);
  }
  return OK;
}

bool GodotTSXScriptResourceSaver::_recognize(const Ref<Resource> &resource) const {
  Ref<GodotTSXScript> script = resource;
  return script.is_valid();
}

PackedStringArray GodotTSXScriptResourceSaver::_get_recognized_extensions(const Ref<Resource> &resource) const {
  PackedStringArray extensions;
  if (_recognize(resource)) {
    extensions.push_back("ts");
    extensions.push_back("js");
  }
  return extensions;
}

bool GodotTSXScriptResourceSaver::_recognize_path(const Ref<Resource> &resource, const String &path) const {
  return _recognize(resource) && is_godottsx_script_path(path);
}

} // namespace godot
