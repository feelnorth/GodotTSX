#pragma once

#include <godot_cpp/classes/script_language_extension.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/typed_array.hpp>

namespace godot {

class JsBradgeScriptLanguage : public ScriptLanguageExtension {
  GDCLASS(JsBradgeScriptLanguage, ScriptLanguageExtension)

public:
  void _init() override;
  String _get_name() const override;
  String _get_type() const override;
  String _get_extension() const override;
  void _finish() override;
  PackedStringArray _get_recognized_extensions() const override;
  Object *_create_script() const override;
  Dictionary _validate(const String &script, const String &path, bool validate_functions, bool validate_errors,
      bool validate_warnings, bool validate_safe_lines) const override;
  String _debug_get_error() const override;
  int32_t _debug_get_stack_level_count() const override;
  int32_t _debug_get_stack_level_line(int32_t level) const override;
  String _debug_get_stack_level_function(int32_t level) const override;
  String _debug_get_stack_level_source(int32_t level) const override;
  Dictionary _debug_get_stack_level_locals(int32_t level, int32_t max_subitems, int32_t max_depth) override;
  Dictionary _debug_get_stack_level_members(int32_t level, int32_t max_subitems, int32_t max_depth) override;
  void *_debug_get_stack_level_instance(int32_t level) override;
  Dictionary _debug_get_globals(int32_t max_subitems, int32_t max_depth) override;
  TypedArray<Dictionary> _debug_get_current_stack_info() override;
  void _thread_enter() override;
  void _thread_exit() override;
  void _frame() override;

  static JsBradgeScriptLanguage *get_singleton();
  static JsBradgeScriptLanguage *get_or_create_singleton();
  static void delete_singleton();

protected:
  static void _bind_methods();

private:
  static JsBradgeScriptLanguage *singleton;
};

} // namespace godot
