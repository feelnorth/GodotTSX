#pragma once

#include <godot_cpp/classes/script_language_extension.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JsBradgeScriptLanguage : public ScriptLanguageExtension {
  GDCLASS(JsBradgeScriptLanguage, ScriptLanguageExtension)

public:
  String _get_name() const override;
  String _get_type() const override;
  String _get_extension() const override;
  PackedStringArray _get_recognized_extensions() const override;
  Object *_create_script() const override;
  Dictionary _validate(const String &script, const String &path, bool validate_functions, bool validate_errors,
      bool validate_warnings, bool validate_safe_lines) const override;

  static JsBradgeScriptLanguage *get_singleton();
  static JsBradgeScriptLanguage *get_or_create_singleton();
  static void delete_singleton();

protected:
  static void _bind_methods();

private:
  static JsBradgeScriptLanguage *singleton;
};

} // namespace godot
