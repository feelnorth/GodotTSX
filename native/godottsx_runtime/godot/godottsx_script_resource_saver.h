#pragma once

#include <godot_cpp/classes/resource_format_saver.hpp>

#ifndef JSB_GDCLASS
#define JSB_GDCLASS_IMPL(m_class, m_inherits) GDCLASS(m_class, m_inherits)
#define JSB_GDCLASS(m_class, m_inherits) JSB_GDCLASS_IMPL(m_class, m_inherits)
#endif

namespace godot {

class GodotTSXScriptResourceSaver : public ResourceFormatSaver {
  JSB_GDCLASS(GodotTSXScriptResourceSaver, ResourceFormatSaver)

public:
  Error _save(const Ref<Resource> &resource, const String &path, uint32_t flags) override;
  bool _recognize(const Ref<Resource> &resource) const override;
  PackedStringArray _get_recognized_extensions(const Ref<Resource> &resource) const override;
  bool _recognize_path(const Ref<Resource> &resource, const String &path) const override;

protected:
  static void _bind_methods();

private:
  bool is_godottsx_script_path(const String &path) const;
};

} // namespace godot
