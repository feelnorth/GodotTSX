#include "jsbradge_script_language.h"

#include "jsbradge_script.h"

#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/core/class_db.hpp>
#include <godot_cpp/core/memory.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

namespace godot {

namespace {
Dictionary make_completion_option(const String &display, const String &insert_text, const String &category) {
  Dictionary option;
  option["display"] = display;
  option["insert_text"] = insert_text;
  option["kind"] = category;
  option["location"] = "JsBradgeTS";
  return option;
}

Dictionary make_lookup_result(const String &symbol, int32_t type, const String &description, const String &path) {
  Dictionary result;
  result["result"] = OK;
  result["type"] = type;
  result["symbol"] = symbol;
  result["description"] = description;
  result["doc"] = description;
  result["path"] = path;
  result["line"] = int64_t(1);
  result["column"] = int64_t(1);
  return result;
}

Dictionary make_annotation(const String &name, const String &description) {
  Dictionary annotation;
  annotation["name"] = name;
  annotation["description"] = description;
  annotation["doc"] = description;
  annotation["arguments"] = Array();
  return annotation;
}

Dictionary make_public_function(const String &name, const String &return_type) {
  Dictionary function;
  function["name"] = name;
  function["return_type"] = return_type;
  function["arguments"] = Array();
  return function;
}

Dictionary normalize_godot_stack_frame(const Dictionary &input) {
  Dictionary frame = input.duplicate(true);
  const String file = String(frame.get("file", frame.get("sourcePath", frame.get("sourceMapIdentity", ""))));
  const String function_name = String(frame.get("function", frame.get("functionName", frame.get("eventType", ""))));
  frame["file"] = file;
  frame["function"] = function_name;
  if (!frame.has("sourcePath")) {
    frame["sourcePath"] = file;
  }
  if (!frame.has("sourceMapIdentity")) {
    frame["sourceMapIdentity"] = file;
  }
  if (!frame.has("functionName")) {
    frame["functionName"] = function_name;
  }
  if (!frame.has("line")) {
    frame["line"] = int64_t(0);
  }
  if (!frame.has("column")) {
    frame["column"] = int64_t(0);
  }
  return frame;
}
} // namespace

void JsBradgeScriptLanguage::_bind_methods() {
  ClassDB::bind_method(
      D_METHOD("make_editor_template", "class_name", "base_class_name"),
      &JsBradgeScriptLanguage::make_editor_template);
  ClassDB::bind_method(
      D_METHOD("get_reload_generation"),
      &JsBradgeScriptLanguage::get_reload_generation);
  ClassDB::bind_method(
      D_METHOD("get_script_language_status"),
      &JsBradgeScriptLanguage::get_script_language_status);
}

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

Ref<Script> JsBradgeScriptLanguage::_make_template(const String &, const String &class_name, const String &base_class_name) const {
  String script_class_name = class_name.strip_edges().replace(" ", "").replace("-", "_").replace(".", "_");
  if (script_class_name.is_empty()) {
    script_class_name = "JsBradgeBehaviour";
  }
  const String godot_base_class_name = base_class_name.is_empty() ? "Node" : base_class_name;

  String source;
  source += "// @jsbradge class " + script_class_name + "\n";
  source += "// @jsbradge manifest res://../sample-game/editor-commercial-flow/jsbradge.bundle.json\n";
  source += "// @jsbradge runtime ../JsBradgeRuntime\n";
  source += "// @jsbradge owner typescript\n";
  source += "// @jsbradge lifecycle start,update,input,dispose\n";
  source += "// @jsbradge exports enabled:boolean=true\n";
  source += "// Godot base: " + godot_base_class_name + "\n\n";
  source += "export class " + script_class_name + " {\n";
  source += "  enabled = true;\n\n";
  source += "  start(context) {\n";
  source += "    console.log(\"[JsBradge] " + script_class_name + ".start\", context.nodePath);\n";
  source += "  }\n\n";
  source += "  update(context) {\n";
  source += "    if (!this.enabled) {\n";
  source += "      return;\n";
  source += "    }\n";
  source += "  }\n\n";
  source += "  input(context) {\n";
  source += "  }\n\n";
  source += "  dispose(context) {\n";
  source += "  }\n";
  source += "}\n";

  Ref<JsBradgeScript> script;
  script.instantiate();
  script->set_source_code(source);
  return script;
}

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_built_in_templates(const StringName &) const { return {}; }

bool JsBradgeScriptLanguage::_is_using_templates() { return false; }

Object *JsBradgeScriptLanguage::_create_script() const {
  return memnew(JsBradgeScript);
}

Ref<Script> JsBradgeScriptLanguage::make_editor_template(const String &class_name, const String &base_class_name) const {
  return _make_template("", class_name, base_class_name);
}

int64_t JsBradgeScriptLanguage::get_reload_generation() const {
  return reload_generation;
}

Dictionary JsBradgeScriptLanguage::get_script_language_status() const {
  Dictionary status;
  status["name"] = "JsBradgeTS";
  status["extension"] = "ts";
  status["reloadGeneration"] = reload_generation;
  status["reloadAllCount"] = reload_all_count;
  status["reloadScriptCount"] = reload_script_count;
  status["reloadToolScriptCount"] = reload_tool_script_count;
  status["profilingEnabled"] = profiling_enabled;
  status["profilingSaveNativeCalls"] = profiling_save_native_calls;
  status["profilingFrameCount"] = profiling_frame_count;
  status["publicConstants"] = _get_public_constants();
  return status;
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
  Array options;
  options.push_back(make_completion_option("@jsbradge class", "// @jsbradge class ClassName", "annotation"));
  options.push_back(make_completion_option("@jsbradge manifest", "// @jsbradge manifest res://scripts/ts/jsbradge.bundle.json", "annotation"));
  options.push_back(make_completion_option("@jsbradge runtime", "// @jsbradge runtime ../JsBradgeRuntime", "annotation"));
  options.push_back(make_completion_option("@jsbradge owner", "// @jsbradge owner typescript", "annotation"));
  options.push_back(make_completion_option("@jsbradge exports", "// @jsbradge exports speed:number=4.5,enabled:boolean=true", "annotation"));
  options.push_back(make_completion_option("@jsbradge lifecycle", "// @jsbradge lifecycle start,update,input,dispose", "annotation"));
  options.push_back(make_completion_option("start(context)", "start(context) {\n  console.log(\"start\", context.nodePath);\n}", "method"));
  options.push_back(make_completion_option("update(context)", "update(context) {\n}", "method"));
  options.push_back(make_completion_option("physicsUpdate(context)", "physicsUpdate(context) {\n}", "method"));
  options.push_back(make_completion_option("input(context)", "input(context) {\n}", "method"));
  options.push_back(make_completion_option("dispose(context)", "dispose(context) {\n}", "method"));
  options.push_back(make_completion_option("Godot", "Godot", "global"));
  options.push_back(make_completion_option("console.log", "console.log()", "global"));

  Dictionary result;
  result["result"] = OK;
  result["options"] = options;
  result["force"] = false;
  result["call_hint"] = "";
  return result;
}

Dictionary JsBradgeScriptLanguage::_lookup_code(const String &, const String &symbol, const String &path, Object *) const {
  if (symbol == "@jsbradge" || symbol.begins_with("@jsbradge")) {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS_ANNOTATION,
        "JsBradge TypeScript script metadata directive. It binds a TS class, bundle manifest, runtime path, owner and exported Inspector properties.",
        path);
  }
  if (symbol == "Godot") {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS,
        "Godot API facade exposed to JsBradge TypeScript scripts through the generated commercial API surface.",
        path);
  }
  if (symbol == "console" || symbol.begins_with("console.")) {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS_PROPERTY,
        "Runtime console captured by JsBradgeRuntime and exposed in debug protocol snapshots.",
        path);
  }
  if (symbol == "start" || symbol == "update" || symbol == "physicsUpdate" || symbol == "input" || symbol == "dispose") {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS_METHOD,
        "JsBradge lifecycle method dispatched from the Godot node script instance into the TypeScript class instance.",
        path);
  }
  Dictionary result;
  result["result"] = ERR_DOES_NOT_EXIST;
  result["type"] = LOOKUP_RESULT_MAX;
  return result;
}

String JsBradgeScriptLanguage::_auto_indent_code(const String &code, int32_t, int32_t) const { return code; }

void JsBradgeScriptLanguage::_add_global_constant(const StringName &name, const Variant &value) {
  global_constants[name] = value;
}

void JsBradgeScriptLanguage::_add_named_global_constant(const StringName &name, const Variant &value) {
  named_global_constants[name] = value;
}

void JsBradgeScriptLanguage::_remove_named_global_constant(const StringName &name) {
  named_global_constants.erase(name);
}

String JsBradgeScriptLanguage::_debug_get_error() const {
  Dictionary error = current_debug_snapshot.get("error", Dictionary());
  return String(error.get("message", error.get("code", "")));
}

int32_t JsBradgeScriptLanguage::_debug_get_stack_level_count() const {
  Array frames = current_debug_snapshot.get("stackFrames", Array());
  return int32_t(frames.size());
}

int32_t JsBradgeScriptLanguage::_debug_get_stack_level_line(int32_t level) const {
  Dictionary frame = get_debug_frame(level);
  return int32_t(int64_t(frame.get("line", 0)));
}

String JsBradgeScriptLanguage::_debug_get_stack_level_function(int32_t level) const {
  Dictionary frame = get_debug_frame(level);
  return String(frame.get("functionName", frame.get("eventType", "")));
}

String JsBradgeScriptLanguage::_debug_get_stack_level_source(int32_t level) const {
  Dictionary frame = get_debug_frame(level);
  return String(frame.get("sourcePath", frame.get("sourceMapIdentity", "")));
}

Dictionary JsBradgeScriptLanguage::_debug_get_stack_level_locals(int32_t, int32_t, int32_t) {
  return get_debug_variables();
}

Dictionary JsBradgeScriptLanguage::_debug_get_stack_level_members(int32_t, int32_t, int32_t) {
  return get_debug_variables();
}

void *JsBradgeScriptLanguage::_debug_get_stack_level_instance(int32_t) { return nullptr; }

Dictionary JsBradgeScriptLanguage::_debug_get_globals(int32_t, int32_t) {
  Dictionary globals;
  globals["runtime"] = current_debug_snapshot.get("runtime", Dictionary());
  globals["backend"] = current_debug_snapshot.get("backend", Dictionary());
  return globals;
}

String JsBradgeScriptLanguage::_debug_parse_stack_level_expression(int32_t, const String &expression, int32_t, int32_t) {
  Dictionary variables = get_debug_variables();
  if (variables.has(expression)) {
    return Variant(variables[expression]).stringify();
  }
  return "";
}

TypedArray<Dictionary> JsBradgeScriptLanguage::_debug_get_current_stack_info() {
  TypedArray<Dictionary> stack_info;
  Array frames = current_debug_snapshot.get("stackFrames", Array());
  for (int64_t index = 0; index < frames.size(); index += 1) {
    if (Variant(frames[index]).get_type() == Variant::DICTIONARY) {
      Dictionary frame = normalize_godot_stack_frame(Dictionary(frames[index]));
      frame["selectedFrameIndex"] = current_debug_snapshot.get("selectedFrameIndex", int64_t(0));
      frame["callStack"] = current_debug_snapshot.get("callStack", Array());
      frame["scopeTree"] = current_debug_snapshot.get("scopeTree", Array());
      stack_info.push_back(frame);
    }
  }
  return stack_info;
}

void JsBradgeScriptLanguage::_reload_all_scripts() {
  reload_generation += 1;
  reload_all_count += 1;
}

void JsBradgeScriptLanguage::_reload_scripts(const Array &scripts, bool soft_reload) {
  reload_generation += 1;
  reload_script_count += int64_t(scripts.size());
  for (int64_t index = 0; index < scripts.size(); index += 1) {
    Variant value = scripts[index];
    if (value.get_type() != Variant::OBJECT) {
      continue;
    }
    Ref<Script> script = value;
    if (script.is_valid()) {
      script->reload(soft_reload);
    }
  }
}

void JsBradgeScriptLanguage::_reload_tool_script(const Ref<Script> &script, bool soft_reload) {
  reload_generation += 1;
  reload_tool_script_count += 1;
  if (script.is_valid()) {
    script->reload(soft_reload);
  }
}

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_public_functions() const {
  TypedArray<Dictionary> functions;
  functions.push_back(make_public_function("make_editor_template", "Script"));
  functions.push_back(make_public_function("update_debug_snapshot", "void"));
  functions.push_back(make_public_function("clear_debug_snapshot", "void"));
  functions.push_back(make_public_function("get_reload_generation", "int"));
  functions.push_back(make_public_function("get_script_language_status", "Dictionary"));
  return functions;
}

Dictionary JsBradgeScriptLanguage::_get_public_constants() const {
  Dictionary constants;
  int64_t constant_index = 0;
  const auto append_constant = [&](const String &name, const Variant &value) {
    Dictionary entry;
    entry["name"] = name;
    entry["value"] = value;
    constants[constant_index++] = entry;
  };
  append_constant("JSBRADGE_SCRIPT_LANGUAGE_VERSION", "1");
  append_constant("JSBRADGE_SCRIPT_LANGUAGE_NAME", "JsBradgeTS");
  append_constant("JSBRADGE_SCRIPT_LANGUAGE_EXTENSION", "ts");
  append_constant("JSBRADGE_SCRIPT_LANGUAGE_SUPPORTS_TS", true);
  append_constant("JSBRADGE_SCRIPT_LANGUAGE_SUPPORTS_JS", true);
  Array global_keys = global_constants.keys();
  for (int64_t index = 0; index < global_keys.size(); index += 1) {
    append_constant(
        String(global_keys[index]),
        global_constants[global_keys[index]]);
  }
  Array named_keys = named_global_constants.keys();
  for (int64_t index = 0; index < named_keys.size(); index += 1) {
    append_constant(
        String(named_keys[index]),
        named_global_constants[named_keys[index]]);
  }
  return constants;
}

TypedArray<Dictionary> JsBradgeScriptLanguage::_get_public_annotations() const {
  TypedArray<Dictionary> annotations;
  annotations.push_back(make_annotation("@jsbradge class", "Declares the exported TypeScript class name used by the runtime instance registry."));
  annotations.push_back(make_annotation("@jsbradge manifest", "Declares the bundle manifest path loaded by the embedded or host JavaScript runtime."));
  annotations.push_back(make_annotation("@jsbradge runtime", "Declares the relative Godot runtime node path used by the script instance."));
  annotations.push_back(make_annotation("@jsbradge owner", "Must be typescript for commercial TS-owned gameplay scripts."));
  annotations.push_back(make_annotation("@jsbradge exports", "Declares Inspector-visible exported properties and defaults."));
  annotations.push_back(make_annotation("@jsbradge lifecycle", "Declares lifecycle methods expected on the TypeScript class."));
  return annotations;
}

bool JsBradgeScriptLanguage::_supports_documentation() const { return true; }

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

void JsBradgeScriptLanguage::_profiling_start() {
  profiling_enabled = true;
  profiling_frame_count = 0;
}

void JsBradgeScriptLanguage::_profiling_stop() {
  profiling_enabled = false;
}

void JsBradgeScriptLanguage::_profiling_set_save_native_calls(bool enable) {
  profiling_save_native_calls = enable;
}

int32_t JsBradgeScriptLanguage::_profiling_get_accumulated_data(ScriptLanguageExtensionProfilingInfo *info_array, int32_t info_max) {
  if (info_array == nullptr || info_max <= 0) {
    return 0;
  }
  info_array[0].signature = StringName("JsBradgeTS::_frame");
  info_array[0].call_count = uint64_t(profiling_frame_count);
  info_array[0].total_time = uint64_t(profiling_frame_count);
  info_array[0].self_time = uint64_t(profiling_frame_count);
  return 1;
}

int32_t JsBradgeScriptLanguage::_profiling_get_frame_data(ScriptLanguageExtensionProfilingInfo *info_array, int32_t info_max) {
  if (info_array == nullptr || info_max <= 0) {
    return 0;
  }
  info_array[0].signature = StringName(profiling_save_native_calls ? "JsBradgeTS::_frame:native" : "JsBradgeTS::_frame");
  info_array[0].call_count = uint64_t(profiling_frame_count);
  info_array[0].total_time = uint64_t(profiling_frame_count);
  info_array[0].self_time = uint64_t(profiling_frame_count);
  return 1;
}

void JsBradgeScriptLanguage::_frame() {
  if (profiling_enabled) {
    profiling_frame_count += 1;
  }
}

bool JsBradgeScriptLanguage::_handles_global_class_type(const String &type) const {
  return type == "JsBradgeScript" || type == "JsBradgeTS";
}

Dictionary JsBradgeScriptLanguage::_get_global_class_name(const String &path) const {
  Dictionary result;
  if (!path.ends_with(".ts") && !path.ends_with(".js")) {
    return result;
  }
  result["name"] = "JsBradgeScript";
  result["base_type"] = "Node";
  result["language"] = "JsBradgeTS";
  result["path"] = path;
  return result;
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::get_or_create_singleton() {
  if (singleton == nullptr) {
    singleton = memnew(JsBradgeScriptLanguage);
    singleton->sn_ready = StringName("_ready");
    singleton->sn_process = StringName("_process");
    singleton->sn_physics_process = StringName("_physics_process");
    singleton->sn_exit_tree = StringName("_exit_tree");
    singleton->sn_input = StringName("_input");
    singleton->sn_runtime_node_name = StringName("JsBradgeRuntime");
    singleton->np_runtime_child = NodePath("JsBradgeRuntime");
    singleton->np_runtime_parent = NodePath("../JsBradgeRuntime");
    singleton->np_runtime_root = NodePath("/root/Main/JsBradgeRuntime");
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

void JsBradgeScriptLanguage::update_debug_snapshot(const Dictionary &snapshot) {
  current_debug_snapshot = snapshot.duplicate(true);
}

void JsBradgeScriptLanguage::clear_debug_snapshot() {
  current_debug_snapshot.clear();
}

Dictionary JsBradgeScriptLanguage::get_debug_frame(int32_t level) const {
  Array frames = current_debug_snapshot.get("stackFrames", Array());
  if (level < 0 || level >= frames.size()) {
    return {};
  }
  if (Variant(frames[level]).get_type() != Variant::DICTIONARY) {
    return {};
  }
  return normalize_godot_stack_frame(Dictionary(frames[level]));
}

Dictionary JsBradgeScriptLanguage::get_debug_variables() const {
  Dictionary variables = current_debug_snapshot.get("variables", Dictionary());
  if (variables.has("variables") && Variant(variables["variables"]).get_type() == Variant::DICTIONARY) {
    return Dictionary(variables["variables"]).duplicate(true);
  }
  return variables.duplicate(true);
}

JsBradgeScriptLanguage *JsBradgeScriptLanguage::singleton = nullptr;

} // namespace godot
