#pragma once

#include <godot_cpp/classes/resource_format_loader.hpp>

#ifndef JSB_GDCLASS
#define JSB_GDCLASS_IMPL(m_class, m_inherits) GDCLASS(m_class, m_inherits)
#define JSB_GDCLASS(m_class, m_inherits) JSB_GDCLASS_IMPL(m_class, m_inherits)
#endif

namespace godot {

class JsBradgeScriptResourceLoader : public ResourceFormatLoader {
  JSB_GDCLASS(JsBradgeScriptResourceLoader, ResourceFormatLoader)

public:
  PackedStringArray _get_recognized_extensions() const override;
  bool _handles_type(const StringName &type) const override;
  String _get_resource_type(const String &path) const override;
  Variant _load(const String &path, const String &original_path, bool use_sub_threads, int32_t cache_mode) const override;

protected:
  static void _bind_methods();
};

} // namespace godot
