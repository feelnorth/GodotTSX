#pragma once

#include "jsbradge_script_metadata.h"

#include <godot_cpp/classes/script_extension.hpp>
#include <godot_cpp/classes/script_language.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/string_name.hpp>
#include <godot_cpp/variant/typed_array.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

class JsBradgeScript : public ScriptExtension {
  GDCLASS(JsBradgeScript, ScriptExtension)

public:
  bool _editor_can_reload_from_file() override;
  bool _can_instantiate() const override;
  Ref<Script> _get_base_script() const override;
  StringName _get_global_name() const override;
  bool _inherits_script(const Ref<Script> &script) const override;
  StringName _get_instance_base_type() const override;
  void *_instance_create(Object *for_object) const override;
  void *_placeholder_instance_create(Object *for_object) const override;
  bool _instance_has(Object *object) const override;
  bool _has_source_code() const override;
  String _get_source_code() const override;
  void _set_source_code(const String &code) override;
  Error _reload(bool keep_state) override;
  StringName _get_doc_class_name() const override;
  TypedArray<Dictionary> _get_documentation() const override;
  ScriptLanguage *_get_language() const override;
  bool _has_method(const StringName &method) const override;
  bool _has_static_method(const StringName &method) const override;
  Variant _get_script_method_argument_count(const StringName &method) const override;
  Dictionary _get_method_info(const StringName &method) const override;
  bool _is_tool() const override;
  bool _is_valid() const override;
  bool _is_abstract() const override;
  bool _has_script_signal(const StringName &signal) const override;
  TypedArray<Dictionary> _get_script_signal_list() const override;
  bool _has_property_default_value(const StringName &property) const override;
  Variant _get_property_default_value(const StringName &property) const override;
  void _update_exports() override;
  TypedArray<Dictionary> _get_script_method_list() const override;
  TypedArray<Dictionary> _get_script_property_list() const override;
  int32_t _get_member_line(const StringName &member) const override;
  Dictionary _get_constants() const override;
  TypedArray<StringName> _get_members() const override;
  bool _is_placeholder_fallback_enabled() const override;
  Variant _get_rpc_config() const override;

  void set_source_path(const String &path);
  String get_source_path() const;
  void set_source_code(const String &code);
  JsBradgeScriptMetadata get_metadata() const;
  bool has_exported_property(const StringName &property) const;
  Dictionary get_source_member_lines() const;

protected:
  static void _bind_methods();

private:
  String source_path;
  String source_code;
  JsBradgeScriptMetadata metadata;
  Dictionary source_member_lines;

  void collect_source_member_lines();
};

} // namespace godot
