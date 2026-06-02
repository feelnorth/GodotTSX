#include "jsbradge_script_language.h"

#include "jsbradge_script.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

void JsBradgeScriptLanguage::_bind_methods() {}

void JsBradgeScriptLanguage::_init() {}

String JsBradgeScriptLanguage::_get_name() const { return "JsBradgeTS"; }

String JsBradgeScriptLanguage::_get_type() const { return "JsBradgeScript"; }

String JsBradgeScriptLanguage::_get_extension() const { return "ts"; }

void JsBradgeScriptLanguage::_finish() {}

PackedStringArray JsBradgeScriptLanguage::_get_recognized_extensions() const {
  PackedStringArray extensions;
  extensions.push_back("ts");
  extensions.push_back("js");
  return extensions;
}

bool JsBradgeScriptLanguage::_is_control_flow_keyword(const String &keyword) const {
  return keyword == "break" || keyword == "case" || keyword == "catch" || keyword == "continue" ||
      keyword == "default" || keyword == "do" || keyword == "else" || keyword == "finally" || keyword == "for" ||
      keyword == "if" || keyword == "return" || keyword == "switch" || keyword == "throw" || keyword == "try" ||
      keyword == "while" || keyword == "with";
}

PackedStringArray JsBradgeScriptLanguage::_get_comment_delimiters() const {
  PackedStringArray delimiters;
  delimiters.push_back("//");
  delimiters.push_back("/* */");
  return delimiters;
}

PackedStringArray JsBradgeScriptLanguage::_get_string_delimiters() const {
  PackedStringArray delimiters;
  delimiters.push_back("\" \"");
  delimiters.push_back("' '");
  delimiters.push_back("` `");
  return delimiters;
}

Ref<Script> JsBradgeScriptLanguage::_make_template(const String &, const String &, const String &) const {
  return Ref<Script>();
}

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_built_in_templates(const StringName &) const { return {}; }

bool JsBradgeScriptLanguage::_is_using_templates() { return false; }

Object *JsBradgeScriptLanguage::_create_script() const {
  return memnew(JsBradgeScript);
}

Dictionary JsBradgeScriptLanguage::_validate(const String &script, const String &path, bool, bool, bool, bool) const {
  Dictionary result;
  const bool valid = script.contains("@jsbradge class");
  result["valid"] = valid;
  result["path"] = path;
  if (!valid) {
    PackedStringArray errors;
    errors.push_back("jsbradge_class_missing");
    result["errors"] = errors;
  }
  return result;
}

String JsBradgeScriptLanguage::_validate_path(const String &) const { return ""; }

bool JsBradgeScriptLanguage::_supports_builtin_mode() const { return false; }

bool JsBradgeScriptLanguage::_can_inherit_from_file() const { return false; }

int32_t JsBradgeScriptLanguage::_find_function(const String &, const String &) const { return -1; }

String JsBradgeScriptLanguage::_make_function(const String &, const String &, const PackedStringArray &) const {
  return "";
}

bool JsBradgeScriptLanguage::_can_make_function() const { return false; }

Error JsBradgeScriptLanguage::_open_in_external_editor(const Ref<Script> &, int32_t, int32_t) {
  return ERR_UNAVAILABLE;
}

bool JsBradgeScriptLanguage::_overrides_external_editor() { return false; }

Dictionary JsBradgeScriptLanguage::_complete_code(const String &, const String &, Object *) const {
  Dictionary result;
  result["result"] = OK;
  result["options"] = Array();
  result["force"] = false;
  result["call_hint"] = "";
  return result;
}

Dictionary JsBradgeScriptLanguage::_lookup_code(const String &, const String &, const String &, Object *) const {
  Dictionary result;
  result["result"] = ERR_DOES_NOT_EXIST;
  result["type"] = LOOKUP_RESULT_MAX;
  return result;
}

String JsBradgeScriptLanguage::_auto_indent_code(const String &code, int32_t, int32_t) const { return code; }

void JsBradgeScriptLanguage::_add_global_constant(const StringName &, const Variant &) {}

void JsBradgeScriptLanguage::_add_named_global_constant(const StringName &, const Variant &) {}

void JsBradgeScriptLanguage::_remove_named_global_constant(const StringName &) {}

String JsBradgeScriptLanguage::_debug_get_error() const { return ""; }

int32_t JsBradgeScriptLanguage::_debug_get_stack_level_count() const { return 0; }

int32_t JsBradgeScriptLanguage::_debug_get_stack_level_line(int32_t) const { return 0; }

String JsBradgeScriptLanguage::_debug_get_stack_level_function(int32_t) const { return ""; }

String JsBradgeScriptLanguage::_debug_get_stack_level_source(int32_t) const { return ""; }

Dictionary JsBradgeScriptLanguage::_debug_get_stack_level_locals(int32_t, int32_t, int32_t) { return {}; }

Dictionary JsBradgeScriptLanguage::_debug_get_stack_level_members(int32_t, int32_t, int32_t) { return {}; }

void *JsBradgeScriptLanguage::_debug_get_stack_level_instance(int32_t) { return nullptr; }

Dictionary JsBradgeScriptLanguage::_debug_get_globals(int32_t, int32_t) { return {}; }

String JsBradgeScriptLanguage::_debug_parse_stack_level_expression(int32_t, const String &, int32_t, int32_t) {
  return "";
}

TypedArray<Dictionary> JsBradgeScriptLanguage::_debug_get_current_stack_info() { return {}; }

void JsBradgeScriptLanguage::_reload_all_scripts() {}

void JsBradgeScriptLanguage::_reload_scripts(const Array &, bool) {}

void JsBradgeScriptLanguage::_reload_tool_script(const Ref<Script> &, bool) {}

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_public_functions() const { return {}; }

Dictionary JsBradgeScriptLanguage::_get_public_constants() const { return {}; }

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_public_annotations() const { return {}; }

bool JsBradgeScriptLanguage::_supports_documentation() const { return false; }

PackedStringArray JsBradgeScriptLanguage::_get_reserved_words() const {
  PackedStringArray words;
  words.push_back("abstract");
  words.push_back("any");
  words.push_back("as");
  words.push_back("async");
  words.push_back("await");
  words.push_back("boolean");
  words.push_back("break");
  words.push_back("case");
  words.push_back("catch");
  words.push_back("class");
  words.push_back("const");
  words.push_back("constructor");
  words.push_back("continue");
  words.push_back("debugger");
  words.push_back("declare");
  words.push_back("default");
  words.push_back("delete");
  words.push_back("do");
  words.push_back("else");
  words.push_back("enum");
  words.push_back("export");
  words.push_back("extends");
  words.push_back("false");
  words.push_back("finally");
  words.push_back("for");
  words.push_back("from");
  words.push_back("function");
  words.push_back("get");
  words.push_back("if");
  words.push_back("implements");
  words.push_back("import");
  words.push_back("in");
  words.push_back("infer");
  words.push_back("instanceof");
  words.push_back("interface");
  words.push_back("is");
  words.push_back("keyof");
  words.push_back("let");
  words.push_back("module");
  words.push_back("namespace");
  words.push_back("never");
  words.push_back("new");
  words.push_back("null");
  words.push_back("number");
  words.push_back("object");
  words.push_back("of");
  words.push_back("package");
  words.push_back("private");
  words.push_back("protected");
  words.push_back("public");
  words.push_back("readonly");
  words.push_back("require");
  words.push_back("return");
  words.push_back("set");
  words.push_back("static");
  words.push_back("string");
  words.push_back("super");
  words.push_back("switch");
  words.push_back("symbol");
  words.push_back("this");
  words.push_back("throw");
  words.push_back("true");
  words.push_back("try");
  words.push_back("type");
  words.push_back("typeof");
  words.push_back("undefined");
  words.push_back("unique");
  words.push_back("unknown");
  words.push_back("var");
  words.push_back("void");
  words.push_back("while");
  words.push_back("with");
  words.push_back("yield");
  return words;
}

void JsBradgeScriptLanguage::_thread_enter() {}

void JsBradgeScriptLanguage::_thread_exit() {}

void JsBradgeScriptLanguage::_profiling_start() {}

void JsBradgeScriptLanguage::_profiling_stop() {}

void JsBradgeScriptLanguage::_profiling_set_save_native_calls(bool) {}

int32_t JsBradgeScriptLanguage::_profiling_get_accumulated_data(ScriptLanguageExtensionProfilingInfo *, int32_t) {
  return 0;
}

int32_t JsBradgeScriptLanguage::_profiling_get_frame_data(ScriptLanguageExtensionProfilingInfo *, int32_t) {
  return 0;
}

void JsBradgeScriptLanguage::_frame() {}

bool JsBradgeScriptLanguage::_handles_global_class_type(const String &) const { return false; }

Dictionary JsBradgeScriptLanguage::_get_global_class_name(const String &) const { return {}; }

JsBradgeScriptLanguage *JsBradgeScriptLanguage::get_singleton() {
  return singleton;
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::get_or_create_singleton() {
  if (singleton == nullptr) {
    singleton = memnew(JsBradgeScriptLanguage);
    Engine::get_singleton()->register_script_language(singleton);
  }
  return singleton;
}

void JsBradgeScriptLanguage::delete_singleton() {
  if (singleton != nullptr) {
    Engine::get_singleton()->unregister_script_language(singleton);
    memdelete(singleton);
    singleton = nullptr;
  }
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::singleton = nullptr;

} // namespace godot
