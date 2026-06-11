#pragma once

#include <godot_cpp/classes/resource_format_saver.hpp>

namespace godot {

class JsBradgeScriptResourceSaver : public ResourceFormatSaver {
  GDCLASS(JsBradgeScriptResourceSaver, ResourceFormatSaver)

public:
  Error _save(const Ref<Resource> &resource, const String &path, uint32_t flags) override;
  bool _recognize(const Ref<Resource> &resource) const override;
  PackedStringArray _get_recognized_extensions(const Ref<Resource> &resource) const override;
  bool _recognize_path(const Ref<Resource> &resource, const String &path) const override;

protected:
  static void _bind_methods();

private:
  bool is_jsbradge_script_path(const String &path) const;
};

} // namespace godot
