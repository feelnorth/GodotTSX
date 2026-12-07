#pragma once

#include <godot_cpp/classes/script_language_extension.hpp>
#include <godot_cpp/classes/script_language_extension_profiling_info.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/classes/script.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/node_path.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/typed_array.hpp>

#ifndef JSB_GDCLASS
#define JSB_GDCLASS_IMPL(m_class, m_inherits) GDCLASS(m_class, m_inherits)
#define JSB_GDCLASS(m_class, m_inherits) JSB_GDCLASS_IMPL(m_class, m_inherits)
#endif

namespace godot {

class GodotTSXRuntime;

class GodotTSXScriptLanguage : public ScriptLanguageExtension {
  JSB_GDCLASS(GodotTSXScriptLanguage, ScriptLanguageExtension)

public:
  void _init() override;
  String _get_name() const override;
  String _get_type() const override;
  String _get_extension() const override;
  void _finish() override;
  PackedStringArray _get_recognized_extensions() const override;
  bool _is_control_flow_keyword(const String &keyword) const override;
  PackedStringArray _get_comment_delimiters() const override;
  PackedStringArray _get_string_delimiters() const override;
  Ref<Script> _make_template(const String &template_name, const String &class_name, const String &base_class_name) const override;
  TypedArray<Dictionary> _get_built_in_templates(const StringName &object) const override;
  bool _is_using_templates() override;
  Object *_create_script() const override;
  Dictionary _validate(const String &script, const String &path, bool validate_functions, bool validate_errors,
      bool validate_warnings, bool validate_safe_lines) const override;
  String _validate_path(const String &path) const override;
  bool _supports_builtin_mode() const override;
  bool _can_inherit_from_file() const override;
  int32_t _find_function(const String &function, const String &code) const override;
  String _make_function(const String &class_name, const String &function_name, const PackedStringArray &function_args) const override;
  bool _can_make_function() const override;
  Error _open_in_external_editor(const Ref<Script> &script, int32_t line, int32_t column) override;
  bool _overrides_external_editor() override;
  Dictionary _complete_code(const String &code, const String &path, Object *owner) const override;
  Dictionary _lookup_code(const String &code, const String &symbol, const String &path, Object *owner) const override;
  String _auto_indent_code(const String &code, int32_t from_line, int32_t to_line) const override;
  void _add_global_constant(const StringName &name, const Variant &value) override;
  void _add_named_global_constant(const StringName &name, const Variant &value) override;
  void _remove_named_global_constant(const StringName &name) override;
  String _debug_get_error() const override;
  int32_t _debug_get_stack_level_count() const override;
  int32_t _debug_get_stack_level_line(int32_t level) const override;
  String _debug_get_stack_level_function(int32_t level) const override;
  String _debug_get_stack_level_source(int32_t level) const override;
  Dictionary _debug_get_stack_level_locals(int32_t level, int32_t max_subitems, int32_t max_depth) override;
  Dictionary _debug_get_stack_level_members(int32_t level, int32_t max_subitems, int32_t max_depth) override;
  void *_debug_get_stack_level_instance(int32_t level) override;
  Dictionary _debug_get_globals(int32_t max_subitems, int32_t max_depth) override;
  String _debug_parse_stack_level_expression(int32_t level, const String &expression, int32_t max_subitems,
      int32_t max_depth) override;
  TypedArray<Dictionary> _debug_get_current_stack_info() override;
  void _reload_all_scripts() override;
  void _reload_scripts(const Array &scripts, bool soft_reload) override;
  void _reload_tool_script(const Ref<Script> &script, bool soft_reload) override;
  TypedArray<Dictionary> _get_public_functions() const override;
  Dictionary _get_public_constants() const override;
  TypedArray<Dictionary> _get_public_annotations() const override;
  bool _supports_documentation() const override;
  PackedStringArray _get_reserved_words() const override;
  void _thread_enter() override;
  void _thread_exit() override;
  void _profiling_start() override;
  void _profiling_stop() override;
  void _profiling_set_save_native_calls(bool enable) override;
  int32_t _profiling_get_accumulated_data(ScriptLanguageExtensionProfilingInfo *info_array, int32_t info_max) override;
  int32_t _profiling_get_frame_data(ScriptLanguageExtensionProfilingInfo *info_array, int32_t info_max) override;
  void _frame() override;
  bool _handles_global_class_type(const String &type) const override;
  Dictionary _get_global_class_name(const String &path) const override;

  static _FORCE_INLINE_ GodotTSXScriptLanguage *get_singleton() noexcept { return singleton; }
  static GodotTSXScriptLanguage *get_or_create_singleton();
  static void delete_singleton();
  Ref<Script> make_editor_template(const String &class_name, const String &base_class_name) const;
  Dictionary build_external_editor_launch_args(const String &script_path, int32_t line, int32_t column) const;
  int64_t get_reload_generation() const;
  Dictionary get_script_language_status() const;
  GodotTSXRuntime *get_or_create_default_runtime();
  GodotTSXRuntime *get_default_runtime() const noexcept { return default_runtime; }
  Object *get_default_runtime_object() const;
  void shutdown_default_runtime();
  void update_debug_snapshot(const Dictionary &snapshot);
  void clear_debug_snapshot();

  StringName sn_ready;
  StringName sn_process;
  StringName sn_physics_process;
  StringName sn_exit_tree;
  StringName sn_input;
  StringName sn_runtime_node_name;
  NodePath np_runtime_child;
  NodePath np_runtime_parent;
  NodePath np_runtime_root;
  NodePath np_runtime_autoload;
  NodePath np_editor_runtime_root;

protected:
  static void _bind_methods();

private:
  static GodotTSXScriptLanguage *singleton;
  GodotTSXRuntime *default_runtime = nullptr;
  Dictionary current_debug_snapshot;
  int64_t reload_generation = 0;
  int64_t reload_all_count = 0;
  int64_t reload_script_count = 0;
  int64_t reload_tool_script_count = 0;
  bool profiling_enabled = false;
  bool profiling_save_native_calls = false;
  int64_t profiling_frame_count = 0;
  Dictionary global_constants;
  Dictionary named_global_constants;

  Dictionary get_debug_frame(int32_t level) const;
  Dictionary get_debug_variables() const;
};

} // namespace godot
