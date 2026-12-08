#include "godottsx_script_language.h"

#include "../core/godottsx_bundle_crypto.h"
#include "../core/godottsx_runtime.h"
#include "godottsx_script.h"
#include "godottsx_script_metadata.h"

#include <godot_cpp/classes/dir_access.hpp>
#include <godot_cpp/classes/engine.hpp>
#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/os.hpp>
#include <godot_cpp/classes/project_settings.hpp>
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
#if GODOTTSX_SHIPPING
  option["location"] = "GdScriptExt";
#else
  option["location"] = "GodotTSX";
#endif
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
  const String k_sp = jsb_key_source_path();
  const String file = String(frame.get("file", frame.get(k_sp, frame.get("sourceMapIdentity", ""))));
  const String function_name = String(frame.get("function", frame.get("functionName", frame.get("eventType", ""))));
  frame["file"] = file;
  frame["func"] = function_name;
  frame["function"] = function_name;
  if (!frame.has(k_sp)) {
    frame[k_sp] = file;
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

void GodotTSXScriptLanguage::_bind_methods() {
#if !GODOTTSX_SHIPPING
  ClassDB::bind_method(
      D_METHOD("make_editor_template", "class_name", "base_class_name"),
      &GodotTSXScriptLanguage::make_editor_template);
  ClassDB::bind_method(
      D_METHOD("build_external_editor_launch_args", "script_path", "line", "column"),
      &GodotTSXScriptLanguage::build_external_editor_launch_args);
  ClassDB::bind_method(
      D_METHOD("get_reload_generation"),
      &GodotTSXScriptLanguage::get_reload_generation);
  ClassDB::bind_method(
      D_METHOD("get_script_language_status"),
      &GodotTSXScriptLanguage::get_script_language_status);
  ClassDB::bind_method(
      D_METHOD("get_default_runtime"),
      &GodotTSXScriptLanguage::get_default_runtime_object);
#endif
}

void GodotTSXScriptLanguage::_init() {}

String GodotTSXScriptLanguage::_get_name() const {
#if GODOTTSX_SHIPPING
  return "GdScriptExt";
#else
  return "GodotTSX";
#endif
}

String GodotTSXScriptLanguage::_get_type() const {
#if GODOTTSX_SHIPPING
  return "GdNativeScriptRes";
#else
  return "GodotTSXScript";
#endif
}

String GodotTSXScriptLanguage::_get_extension() const {
#if GODOTTSX_SHIPPING
  return "gdr";
#else
  return "ts";
#endif
}

void GodotTSXScriptLanguage::_finish() {
  shutdown_default_runtime();
}

PackedStringArray GodotTSXScriptLanguage::_get_recognized_extensions() const {
  PackedStringArray extensions;
#if GODOTTSX_SHIPPING
  extensions.push_back("gdr");
#endif
  extensions.push_back("ts");
  extensions.push_back("js");
  return extensions;
}

bool GodotTSXScriptLanguage::_is_control_flow_keyword(const String &keyword) const {
  return keyword == "break" || keyword == "case" || keyword == "catch" || keyword == "continue" ||
      keyword == "default" || keyword == "do" || keyword == "else" || keyword == "finally" || keyword == "for" ||
      keyword == "if" || keyword == "return" || keyword == "switch" || keyword == "throw" || keyword == "try" ||
      keyword == "while" || keyword == "with";
}

PackedStringArray GodotTSXScriptLanguage::_get_comment_delimiters() const {
  PackedStringArray delimiters;
  delimiters.push_back("//");
  delimiters.push_back("/* */");
  return delimiters;
}

PackedStringArray GodotTSXScriptLanguage::_get_string_delimiters() const {
  PackedStringArray delimiters;
  delimiters.push_back("\" \"");
  delimiters.push_back("' '");
  delimiters.push_back("` `");
  return delimiters;
}

Ref<Script> GodotTSXScriptLanguage::_make_template(const String &template_name, const String &class_name, const String &base_class_name) const {
#if GODOTTSX_SHIPPING
  (void)template_name;
  (void)class_name;
  (void)base_class_name;
  Ref<GodotTSXScript> script;
  script.instantiate();
  return script;
#else
  String script_class_name = class_name.strip_edges().replace(" ", "").replace("-", "_").replace(".", "_");
  if (script_class_name.is_empty()) {
    script_class_name = "GodotTSXBehaviour";
  }
  const String godot_base_class_name = base_class_name.strip_edges().is_empty() ? String("Node") : base_class_name.strip_edges();

  String source;
  if (template_name == "tool") {
    source += "import { GodotBehaviour, gdclass, gdexport, gdtool } from \"godottsx/godot\";\n\n";
    source += "@gdtool\n";
    source += "@gdclass({ name: \"" + script_class_name + "\", base: \"" + godot_base_class_name + "\" })\n";
    source += "export class " + script_class_name + " extends GodotBehaviour {\n";
    source += "  @gdexport({ type: \"int\", min: 1, max: 256, step: 1 })\n";
    source += "  gridSize = 32;\n\n";
    source += "  OnPropertyChanged(name: string, value: unknown): void {\n";
    source += "    console.log(\"[" + script_class_name + "]\", name, value);\n";
    source += "  }\n";
    source += "}\n";
  } else if (template_name == "empty") {
    source += "import { GodotBehaviour, gdclass } from \"godottsx/godot\";\n\n";
    source += "@gdclass({ name: \"" + script_class_name + "\", base: \"" + godot_base_class_name + "\" })\n";
    source += "export class " + script_class_name + " extends GodotBehaviour {\n";
    source += "}\n";
  } else {
    source += "import { GodotBehaviour, gdclass, gdexport } from \"godottsx/godot\";\n\n";
    source += "@gdclass({ name: \"" + script_class_name + "\", base: \"" + godot_base_class_name + "\" })\n";
    source += "export class " + script_class_name + " extends GodotBehaviour {\n";
    source += "  @gdexport({ type: \"float\", min: 0, max: 1000, step: 5 })\n";
    source += "  speed = 180;\n\n";
    source += "  _ready(): void {\n";
    source += "  }\n\n";
    source += "  _process(delta: number): void {\n";
    source += "    void delta;\n";
    source += "  }\n";
    source += "}\n";
  }

  Ref<GodotTSXScript> script;
  script.instantiate();
  script->set_source_code(source);
  return script;
#endif
}

TypedArray<Dictionary> GodotTSXScriptLanguage::_get_built_in_templates(const StringName &object) const {
#if GODOTTSX_SHIPPING
  (void)object;
  return TypedArray<Dictionary>();
#else
  const String inherit = String(object).strip_edges().is_empty() ? String("Node") : String(object).strip_edges();
  auto make_tpl = [&](int64_t id, const String &name, const String &description, const String &content) {
    Dictionary tpl;
    tpl["inherit"] = inherit;
    tpl["name"] = name;
    tpl["description"] = description;
    tpl["content"] = content;
    tpl["id"] = id;
    tpl["origin"] = int64_t(0);
    return tpl;
  };
  TypedArray<Dictionary> templates;
  templates.push_back(make_tpl(0, "Default", "Zero-boilerplate @gdclass TypeScript behaviour", "default"));
  templates.push_back(make_tpl(1, "Tool (@gdtool)", "Editor live @gdtool TypeScript behaviour", "tool"));
  templates.push_back(make_tpl(2, "Empty", "Minimal @gdclass TypeScript class", "empty"));
  return templates;
#endif
}

bool GodotTSXScriptLanguage::_is_using_templates() {
#if GODOTTSX_SHIPPING
  return false;
#else
  return true;
#endif
}

Object *GodotTSXScriptLanguage::_create_script() const {
  return memnew(GodotTSXScript);
}

Ref<Script> GodotTSXScriptLanguage::make_editor_template(const String &class_name, const String &base_class_name) const {
  return _make_template("", class_name, base_class_name);
}

int64_t GodotTSXScriptLanguage::get_reload_generation() const {
  return reload_generation;
}

Dictionary GodotTSXScriptLanguage::get_script_language_status() const {
  Dictionary status;
#if GODOTTSX_SHIPPING
  status["name"] = "GdScriptExt";
  status["extension"] = "gdr";
#else
  status["name"] = "GodotTSX";
  status["extension"] = "ts";
  status["reloadGeneration"] = reload_generation;
  status["reloadAllCount"] = reload_all_count;
  status["reloadScriptCount"] = reload_script_count;
  status["reloadToolScriptCount"] = reload_tool_script_count;
  status["profilingEnabled"] = profiling_enabled;
  status["profilingSaveNativeCalls"] = profiling_save_native_calls;
  status["profilingFrameCount"] = profiling_frame_count;
  status["hasDefaultRuntime"] = default_runtime != nullptr;
  status["publicConstants"] = _get_public_constants();
#endif
  return status;
}

GodotTSXRuntime *GodotTSXScriptLanguage::get_or_create_default_runtime() {
  if (default_runtime != nullptr) {
    return default_runtime;
  }
  Engine *eng = Engine::get_singleton();
  if (eng != nullptr && eng->is_editor_hint()) {
    return nullptr;
  }
  default_runtime = memnew(GodotTSXRuntime);
#if GODOTTSX_SHIPPING
  default_runtime->set_name("GdNativeCoreRuntime");
#else
  default_runtime->set_name("GodotTSXLanguageRuntime");
#endif
  default_runtime->set_language_managed_runtime(true);
  return default_runtime;
}

Object *GodotTSXScriptLanguage::get_default_runtime_object() const {
  return default_runtime;
}

void GodotTSXScriptLanguage::shutdown_default_runtime() {
  if (default_runtime != nullptr) {
    GodotTSXRuntime *rt = default_runtime;
    default_runtime = nullptr;
    rt->dispose_runtime();
    memdelete(rt);
  }
}

Dictionary GodotTSXScriptLanguage::_validate(const String &script, const String &path, bool, bool, bool, bool) const {
  Dictionary result;
  const GodotTSXScriptMetadata parsed = parse_godottsx_script_metadata(script, path);
  const bool valid = parsed.error.is_empty();
  result["valid"] = valid;
  result["path"] = path;
  if (!valid) {
    TypedArray<Dictionary> errors;
    Dictionary err;
    err["path"] = path;
    err["line"] = int64_t(parsed.error_line);
    err["column"] = int64_t(1);
#if GODOTTSX_SHIPPING
    err["message"] = parsed.error.is_empty() ? String("script_class_missing") : parsed.error;
#else
    err["message"] = parsed.error.is_empty() ? String("godottsx_class_missing") : parsed.error;
#endif
    errors.push_back(err);
    result["errors"] = errors;
  }
  return result;
}

String GodotTSXScriptLanguage::_validate_path(const String &) const { return ""; }

bool GodotTSXScriptLanguage::_supports_builtin_mode() const { return false; }

bool GodotTSXScriptLanguage::_can_inherit_from_file() const { return false; }

int32_t GodotTSXScriptLanguage::_find_function(const String &, const String &) const { return -1; }

String GodotTSXScriptLanguage::_make_function(const String &, const String &, const PackedStringArray &) const {
  return "";
}

bool GodotTSXScriptLanguage::_can_make_function() const { return false; }

Dictionary GodotTSXScriptLanguage::build_external_editor_launch_args(const String &script_path, int32_t line, int32_t column) const {
  Dictionary out;
#if GODOTTSX_SHIPPING
  (void)script_path;
  (void)line;
  (void)column;
  return out;
#else
  String abs_path = script_path.strip_edges();
  String project_dir;
  if (ProjectSettings *ps = ProjectSettings::get_singleton()) {
    if (abs_path.begins_with("res://") || abs_path.begins_with("user://")) {
      abs_path = ps->globalize_path(abs_path);
    }
    project_dir = ps->globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\");
  }
  const int32_t safe_line = line > 0 ? line : 1;
  const int32_t safe_col = column > 0 ? column : 1;
  const String target = abs_path + String(":") + String::num_int64(safe_line) + String(":") + String::num_int64(safe_col);

  String exec = "code";
  if (ProjectSettings *ps = ProjectSettings::get_singleton()) {
    if (ps->has_setting("godottsx/editor/external_editor_exec")) {
      const String configured = String(ps->get_setting("godottsx/editor/external_editor_exec")).strip_edges();
      if (!configured.is_empty()) {
        exec = configured;
      }
    }
  }

  PackedStringArray args;
  String program = exec;
  const bool has_project_dir = !project_dir.is_empty() && DirAccess::dir_exists_absolute(project_dir);
  if (OS *os = OS::get_singleton(); os != nullptr && os->get_name() == "Windows" && exec == "code") {
    String resolved_gui_exe;
    const PackedStringArray path_entries = os->get_environment("PATH").split(";", false);
    for (int64_t i = 0; i < path_entries.size(); ++i) {
      const String dir = path_entries[i].strip_edges().trim_prefix("\"").trim_suffix("\"").replace("\\", "/");
      if (dir.is_empty()) {
        continue;
      }
      const String direct_exe = dir.path_join("Code.exe");
      if (FileAccess::file_exists(direct_exe)) {
        resolved_gui_exe = direct_exe;
        break;
      }
      if (FileAccess::file_exists(dir.path_join("code.cmd")) || FileAccess::file_exists(dir.path_join("code"))) {
        const String parent_exe = dir.get_base_dir().path_join("Code.exe");
        if (FileAccess::file_exists(parent_exe)) {
          resolved_gui_exe = parent_exe;
          break;
        }
      }
    }
    if (resolved_gui_exe.is_empty()) {
      const String local_appdata = os->get_environment("LOCALAPPDATA").strip_edges().replace("\\", "/");
      if (!local_appdata.is_empty()) {
        const String user_exe = local_appdata.path_join("Programs/Microsoft VS Code/Code.exe");
        if (FileAccess::file_exists(user_exe)) {
          resolved_gui_exe = user_exe;
        }
      }
    }
    if (resolved_gui_exe.is_empty() && FileAccess::file_exists("C:/Program Files/Microsoft VS Code/Code.exe")) {
      resolved_gui_exe = "C:/Program Files/Microsoft VS Code/Code.exe";
    }
    if (!resolved_gui_exe.is_empty()) {
      program = resolved_gui_exe;
      if (has_project_dir) {
        args.push_back(project_dir);
      }
      args.push_back("-g");
      args.push_back(target);
    } else {
      program = "cmd";
      args.push_back("/c");
      args.push_back("code");
      if (has_project_dir) {
        args.push_back(project_dir);
      }
      args.push_back("-g");
      args.push_back(target);
    }
  } else {
    if (has_project_dir) {
      args.push_back(project_dir);
    }
    args.push_back("-g");
    args.push_back(target);
  }
  out["program"] = program;
  out["args"] = args;
  out["target"] = target;
  out["line"] = int64_t(safe_line);
  out["column"] = int64_t(safe_col);
  return out;
#endif
}

Error GodotTSXScriptLanguage::_open_in_external_editor(const Ref<Script> &script, int32_t line, int32_t column) {
#if GODOTTSX_SHIPPING
  (void)script;
  (void)line;
  (void)column;
  return ERR_UNAVAILABLE;
#else
  if (!_overrides_external_editor() || script.is_null()) {
    return ERR_UNAVAILABLE;
  }
  String script_path = script->get_path();
  if (script_path.is_empty()) {
    const GodotTSXScript *jscript = Object::cast_to<GodotTSXScript>(script.ptr());
    if (jscript != nullptr) {
      script_path = jscript->get_source_path();
    }
  }
  if (script_path.is_empty()) {
    return ERR_FILE_NOT_FOUND;
  }
  const Dictionary spec = build_external_editor_launch_args(script_path, line, column);
  const String program = String(spec.get("program", ""));
  const PackedStringArray args = spec.get("args", PackedStringArray());
  OS *os = OS::get_singleton();
  if (os == nullptr || program.is_empty()) {
    return ERR_UNAVAILABLE;
  }
  const int64_t pid = os->create_process(program, args, false);
  return pid >= 0 ? OK : ERR_CANT_FORK;
#endif
}

bool GodotTSXScriptLanguage::_overrides_external_editor() {
#if GODOTTSX_SHIPPING
  return false;
#else
  Engine *engine = Engine::get_singleton();
  if (engine == nullptr || !engine->is_editor_hint()) {
    return false;
  }
  if (OS *os = OS::get_singleton()) {
    if (os->get_environment("GODOTTSX_DISABLE_EXTERNAL_EDITOR") == "1") {
      return false;
    }
  }
  if (ProjectSettings *ps = ProjectSettings::get_singleton()) {
    if (ps->has_setting("godottsx/editor/open_in_vscode")) {
      return bool(ps->get_setting("godottsx/editor/open_in_vscode"));
    }
  }
  return true;
#endif
}

Dictionary GodotTSXScriptLanguage::_complete_code(const String &, const String &, Object *) const {
#if GODOTTSX_SHIPPING
  Dictionary result;
  result["result"] = OK;
  result["options"] = Array();
  result["force"] = false;
  result["call_hint"] = "";
  return result;
#else
  Array options;
  options.push_back(make_completion_option("@gdclass", "@gdclass({ name: \"ClassName\", base: \"Node2D\" })", "annotation"));
  options.push_back(make_completion_option("@gdexport", "@gdexport({ type: \"float\", min: 0, max: 100, step: 1 })", "annotation"));
  options.push_back(make_completion_option("@gdtool", "@gdtool", "annotation"));
  options.push_back(make_completion_option("@gdsignal", "@gdsignal(\"changed\")", "annotation"));
  options.push_back(make_completion_option("_ready()", "_ready(): void {\n}", "method"));
  options.push_back(make_completion_option("_process(delta)", "_process(delta: number): void {\n}", "method"));
  options.push_back(make_completion_option("_physics_process(delta)", "_physics_process(delta: number): void {\n}", "method"));
  options.push_back(make_completion_option("_input(event)", "_input(event: unknown): void {\n}", "method"));
  options.push_back(make_completion_option("_notification(what)", "_notification(what: number): void {\n}", "method"));
  options.push_back(make_completion_option("_exit_tree()", "_exit_tree(): void {\n}", "method"));
  options.push_back(make_completion_option("Godot", "Godot", "global"));
  options.push_back(make_completion_option("console.log", "console.log()", "global"));

  Dictionary result;
  result["result"] = OK;
  result["options"] = options;
  result["force"] = false;
  result["call_hint"] = "";
  return result;
#endif
}

Dictionary GodotTSXScriptLanguage::_lookup_code(const String &, const String &symbol, const String &path, Object *) const {
#if GODOTTSX_SHIPPING
  (void)symbol;
  (void)path;
  Dictionary result;
  result["result"] = ERR_DOES_NOT_EXIST;
  result["type"] = LOOKUP_RESULT_MAX;
  return result;
#else
  if (symbol == "@gdclass" || symbol == "@gdexport" || symbol == "@gdtool" || symbol == "@gdsignal") {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS_ANNOTATION,
        "GodotTSX TypeScript decorator binding Godot class metadata, Inspector exports, tool mode, or signals.",
        path);
  }
  if (symbol == "Godot") {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS,
        "Godot API facade exposed to GodotTSX TypeScript scripts through the generated commercial API surface.",
        path);
  }
  if (symbol == "console" || symbol.begins_with("console.")) {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS_PROPERTY,
        "Runtime console captured by GodotTSXRuntime and exposed in debug protocol snapshots.",
        path);
  }
  if (symbol == "start" || symbol == "update" || symbol == "physicsUpdate" || symbol == "input" || symbol == "dispose") {
    return make_lookup_result(
        symbol,
        LOOKUP_RESULT_CLASS_METHOD,
        "GodotTSX lifecycle method dispatched from the Godot node script instance into the TypeScript class instance.",
        path);
  }
  Dictionary result;
  result["result"] = ERR_DOES_NOT_EXIST;
  result["type"] = LOOKUP_RESULT_MAX;
  return result;
#endif
}

String GodotTSXScriptLanguage::_auto_indent_code(const String &code, int32_t, int32_t) const { return code; }

void GodotTSXScriptLanguage::_add_global_constant(const StringName &name, const Variant &value) {
  global_constants[name] = value;
}

void GodotTSXScriptLanguage::_add_named_global_constant(const StringName &name, const Variant &value) {
  named_global_constants[name] = value;
}

void GodotTSXScriptLanguage::_remove_named_global_constant(const StringName &name) {
  named_global_constants.erase(name);
}

String GodotTSXScriptLanguage::_debug_get_error() const {
  Dictionary error = current_debug_snapshot.get("error", Dictionary());
  return String(error.get("message", error.get("code", "")));
}

int32_t GodotTSXScriptLanguage::_debug_get_stack_level_count() const {
  Array frames = current_debug_snapshot.get("stackFrames", Array());
  return int32_t(frames.size());
}

int32_t GodotTSXScriptLanguage::_debug_get_stack_level_line(int32_t level) const {
  Dictionary frame = get_debug_frame(level);
  return int32_t(int64_t(frame.get("line", 0)));
}

String GodotTSXScriptLanguage::_debug_get_stack_level_function(int32_t level) const {
  Dictionary frame = get_debug_frame(level);
  return String(frame.get("functionName", frame.get("eventType", "")));
}

String GodotTSXScriptLanguage::_debug_get_stack_level_source(int32_t level) const {
  Dictionary frame = get_debug_frame(level);
  return String(frame.get(jsb_key_source_path(), frame.get("sourceMapIdentity", "")));
}

Dictionary GodotTSXScriptLanguage::_debug_get_stack_level_locals(int32_t, int32_t, int32_t) {
  return get_debug_variables();
}

Dictionary GodotTSXScriptLanguage::_debug_get_stack_level_members(int32_t, int32_t, int32_t) {
  return get_debug_variables();
}

void *GodotTSXScriptLanguage::_debug_get_stack_level_instance(int32_t) { return nullptr; }

Dictionary GodotTSXScriptLanguage::_debug_get_globals(int32_t, int32_t) {
  Dictionary globals;
  globals["runtime"] = current_debug_snapshot.get("runtime", Dictionary());
  globals["backend"] = current_debug_snapshot.get("backend", Dictionary());
  return globals;
}

String GodotTSXScriptLanguage::_debug_parse_stack_level_expression(int32_t, const String &expression, int32_t, int32_t) {
  Dictionary variables = get_debug_variables();
  if (variables.has(expression)) {
    return Variant(variables[expression]).stringify();
  }
  return "";
}

TypedArray<Dictionary> GodotTSXScriptLanguage::_debug_get_current_stack_info() {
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

void GodotTSXScriptLanguage::_reload_all_scripts() {
  reload_generation += 1;
  reload_all_count += 1;
}

void GodotTSXScriptLanguage::_reload_scripts(const Array &scripts, bool soft_reload) {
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

void GodotTSXScriptLanguage::_reload_tool_script(const Ref<Script> &script, bool soft_reload) {
  reload_generation += 1;
  reload_tool_script_count += 1;
  if (script.is_valid()) {
    script->reload(soft_reload);
  }
}

TypedArray<Dictionary> GodotTSXScriptLanguage::_get_public_functions() const {
  TypedArray<Dictionary> functions;
#if !GODOTTSX_SHIPPING
  functions.push_back(make_public_function("make_editor_template", "Script"));
  functions.push_back(make_public_function("update_debug_snapshot", "void"));
  functions.push_back(make_public_function("clear_debug_snapshot", "void"));
  functions.push_back(make_public_function("get_reload_generation", "int"));
  functions.push_back(make_public_function("get_script_language_status", "Dictionary"));
#endif
  return functions;
}

Dictionary GodotTSXScriptLanguage::_get_public_constants() const {
  Dictionary constants;
#if !GODOTTSX_SHIPPING
  int64_t constant_index = 0;
  const auto append_constant = [&](const String &name, const Variant &value) {
    Dictionary entry;
    entry["name"] = name;
    entry["value"] = value;
    constants[constant_index++] = entry;
  };
  append_constant("GODOTTSX_SCRIPT_LANGUAGE_VERSION", "1");
  append_constant("GODOTTSX_SCRIPT_LANGUAGE_NAME", "GodotTSX");
  append_constant("GODOTTSX_SCRIPT_LANGUAGE_EXTENSION", "ts");
  append_constant("GODOTTSX_SCRIPT_LANGUAGE_SUPPORTS_TS", true);
  append_constant("GODOTTSX_SCRIPT_LANGUAGE_SUPPORTS_JS", true);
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
#endif
  return constants;
}

TypedArray<Dictionary> GodotTSXScriptLanguage::_get_public_annotations() const {
  TypedArray<Dictionary> annotations;
#if !GODOTTSX_SHIPPING
  annotations.push_back(make_annotation("@gdclass", "Declares the exported TypeScript class name, base node type, and optional runtime/manifest/lifecycle metadata."));
  annotations.push_back(make_annotation("@gdexport", "Exposes a TypeScript class field to the Godot Inspector with typed hints, ranges, enums, or resources."));
  annotations.push_back(make_annotation("@gdtool", "Marks the TypeScript class to execute live in the Godot editor isolated runtime."));
  annotations.push_back(make_annotation("@gdsignal", "Declares a Godot signal emitted by the TypeScript behaviour class."));
#endif
  return annotations;
}

bool GodotTSXScriptLanguage::_supports_documentation() const { return true; }

PackedStringArray GodotTSXScriptLanguage::_get_reserved_words() const {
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

void GodotTSXScriptLanguage::_thread_enter() {}

void GodotTSXScriptLanguage::_thread_exit() {}

void GodotTSXScriptLanguage::_profiling_start() {
  profiling_enabled = true;
  profiling_frame_count = 0;
}

void GodotTSXScriptLanguage::_profiling_stop() {
  profiling_enabled = false;
}

void GodotTSXScriptLanguage::_profiling_set_save_native_calls(bool enable) {
  profiling_save_native_calls = enable;
}

int32_t GodotTSXScriptLanguage::_profiling_get_accumulated_data(ScriptLanguageExtensionProfilingInfo *info_array, int32_t info_max) {
  if (info_array == nullptr || info_max <= 0) {
    return 0;
  }
#if GODOTTSX_SHIPPING
  info_array[0].signature = StringName("GdScriptExt::_frame");
#else
  info_array[0].signature = StringName("GodotTSX::_frame");
#endif
  info_array[0].call_count = uint64_t(profiling_frame_count);
  info_array[0].total_time = uint64_t(profiling_frame_count);
  info_array[0].self_time = uint64_t(profiling_frame_count);
  return 1;
}

int32_t GodotTSXScriptLanguage::_profiling_get_frame_data(ScriptLanguageExtensionProfilingInfo *info_array, int32_t info_max) {
  if (info_array == nullptr || info_max <= 0) {
    return 0;
  }
#if GODOTTSX_SHIPPING
  info_array[0].signature = StringName(profiling_save_native_calls ? "GdScriptExt::_frame:native" : "GdScriptExt::_frame");
#else
  info_array[0].signature = StringName(profiling_save_native_calls ? "GodotTSX::_frame:native" : "GodotTSX::_frame");
#endif
  info_array[0].call_count = uint64_t(profiling_frame_count);
  info_array[0].total_time = uint64_t(profiling_frame_count);
  info_array[0].self_time = uint64_t(profiling_frame_count);
  return 1;
}

void GodotTSXScriptLanguage::_frame() {
#if GODOTTSX_SHIPPING
  if (godottsx_periodic_shipping_security_tick()) {
    if (default_runtime != nullptr) {
      shutdown_default_runtime();
    }
    return;
  }
#endif
  if (default_runtime != nullptr) {
    default_runtime->tick_language_frame();
  }
  if (profiling_enabled) {
    profiling_frame_count += 1;
  }
}

bool GodotTSXScriptLanguage::_handles_global_class_type(const String &type) const {
#if GODOTTSX_SHIPPING
  return type == "GdNativeScriptRes" || type == "GdScriptExt";
#else
  return type == "GodotTSXScript" || type == "GodotTSX";
#endif
}

Dictionary GodotTSXScriptLanguage::_get_global_class_name(const String &path) const {
  Dictionary result;
#if GODOTTSX_SHIPPING
  if (!path.ends_with(".gdr") && !path.ends_with(".ts") && !path.ends_with(".js")) {
    return result;
  }
  GodotTSXScriptMetadata parsed;
  if (!godottsx_try_resolve_protected_script_metadata(path, parsed) || parsed.class_name.is_empty()) {
    return result;
  }
  result["name"] = parsed.class_name;
  result["base_type"] = parsed.base_type.is_empty() ? String("Node") : parsed.base_type;
  result["language"] = "GdScriptExt";
  result["path"] = path;
  return result;
#else
  if ((!path.ends_with(".ts") && !path.ends_with(".js")) ||
      path.ends_with(".d.ts") ||
      path.begins_with("res://bundle/") ||
      path.begins_with("res://libs/") ||
      path.begins_with("res://addons/") ||
      path.begins_with("res://node_modules/")) {
    return result;
  }
  if (FileAccess::file_exists(path)) {
    if (!path.ends_with(".ts")) {
      return result;
    }
    Ref<FileAccess> f = FileAccess::open(path, FileAccess::READ);
    if (!f.is_valid()) {
      return result;
    }
    const String raw_text = f->get_as_text();
    GodotTSXScriptMetadata parsed;
    if (godottsx_is_protected_script_stub(raw_text)) {
      if (!godottsx_try_resolve_protected_script_metadata(path, parsed)) {
        return result;
      }
    } else {
      parsed = parse_godottsx_script_metadata(raw_text);
    }
    if (!parsed.error.is_empty() || parsed.class_name.is_empty()) {
      return result;
    }
    result["name"] = parsed.class_name;
    result["base_type"] = parsed.base_type.is_empty() ? String("Node") : parsed.base_type;
    result["language"] = "GodotTSX";
    result["path"] = path;
    return result;
  }
  result["name"] = "GodotTSXScript";
  result["base_type"] = "Node";
  result["language"] = "GodotTSX";
  result["path"] = path;
  return result;
#endif
}

GodotTSXScriptLanguage *GodotTSXScriptLanguage::get_or_create_singleton() {
  if (singleton == nullptr) {
    singleton = memnew(GodotTSXScriptLanguage);
    singleton->sn_ready = StringName("_ready");
    singleton->sn_process = StringName("_process");
    singleton->sn_physics_process = StringName("_physics_process");
    singleton->sn_exit_tree = StringName("_exit_tree");
    singleton->sn_input = StringName("_input");
#if GODOTTSX_SHIPPING
    singleton->sn_runtime_node_name = StringName("GdNativeCoreNode");
    singleton->np_runtime_child = NodePath("GdNativeCoreNode");
    singleton->np_runtime_parent = NodePath("../GdNativeCoreNode");
    singleton->np_runtime_root = NodePath("/root/Main/GdNativeCoreNode");
    singleton->np_runtime_autoload = NodePath("/root/GdNativeCoreNode");
    singleton->np_editor_runtime_root = NodePath("/root/GdNativeEditorCore");
#else
    singleton->sn_runtime_node_name = StringName("GodotTSXRuntime");
    singleton->np_runtime_child = NodePath("GodotTSXRuntime");
    singleton->np_runtime_parent = NodePath("../GodotTSXRuntime");
    singleton->np_runtime_root = NodePath("/root/Main/GodotTSXRuntime");
    singleton->np_runtime_autoload = NodePath("/root/GodotTSXRuntime");
    singleton->np_editor_runtime_root = NodePath("/root/GodotTSXEditorRuntime");
#endif
    Engine::get_singleton()->register_script_language(singleton);
  }
  return singleton;
}

void GodotTSXScriptLanguage::delete_singleton() {
  if (singleton != nullptr) {
    singleton->shutdown_default_runtime();
    Engine::get_singleton()->unregister_script_language(singleton);
    memdelete(singleton);
    singleton = nullptr;
  }
}

void GodotTSXScriptLanguage::update_debug_snapshot(const Dictionary &snapshot) {
  current_debug_snapshot = snapshot.duplicate(true);
}

void GodotTSXScriptLanguage::clear_debug_snapshot() {
  current_debug_snapshot.clear();
}

Dictionary GodotTSXScriptLanguage::get_debug_frame(int32_t level) const {
  Array frames = current_debug_snapshot.get("stackFrames", Array());
  if (level < 0 || level >= frames.size()) {
    return {};
  }
  if (Variant(frames[level]).get_type() != Variant::DICTIONARY) {
    return {};
  }
  return normalize_godot_stack_frame(Dictionary(frames[level]));
}

Dictionary GodotTSXScriptLanguage::get_debug_variables() const {
  Dictionary variables = current_debug_snapshot.get("variables", Dictionary());
  if (variables.has("variables") && Variant(variables["variables"]).get_type() == Variant::DICTIONARY) {
    return Dictionary(variables["variables"]).duplicate(true);
  }
  return variables.duplicate(true);
}

GodotTSXScriptLanguage *GodotTSXScriptLanguage::singleton = nullptr;

} // namespace godot
