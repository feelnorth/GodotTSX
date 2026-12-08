#include "godottsx_script_metadata.h"

#include <godot_cpp/classes/file_access.hpp>
#include <godot_cpp/classes/json.hpp>
#include <godot_cpp/variant/variant.hpp>

namespace godot {

namespace {

struct HookName { const char *phase; const char *method; bool event_callback; };
constexpr HookName gdclass_hooks[] = {
#include "godottsx_lifecycle_names.inc"
};

String hook_event(const String &name) {
  for (const auto &hook : gdclass_hooks) {
    if (hook.event_callback || name != hook.method) continue;
    const String phase(hook.phase);
    if (phase == "exit_tree") return "dispose";
    return phase;
  }
  return String();
}

#if !GODOTTSX_SHIPPING
bool read_compiled_lifecycle(const String &source_path, const String &source, GodotTSXScriptMetadata &meta) {
  if (!source_path.begins_with("res://")) return false;
  const String path = String("res://.godottsx/dev-lifecycle/") + source_path.substr(6) + ".json";
  if (!FileAccess::file_exists(path)) return false;
  const Variant parsed = JSON::parse_string(FileAccess::get_file_as_string(path));
  if (parsed.get_type() != Variant::DICTIONARY) return false;
  const Dictionary data = parsed;
  if (String(data.get("className", "")) != meta.class_name ||
      data.get("lifecycle", Variant()).get_type() != Variant::ARRAY ||
      data.get("inputs", Variant()).get_type() != Variant::DICTIONARY) return false;
  const Dictionary inputs = data["inputs"];
  if (!inputs.has(source_path)) return false;
  const Array keys = inputs.keys();
  for (int64_t index = 0; index < keys.size(); ++index) {
    const Variant key = keys[index];
    const String input = key;
    if (!input.begins_with("res://") || input.contains("..")) return false;
    const String hash = input == source_path ? source.sha256_text() : FileAccess::get_sha256(input);
    if (hash.is_empty() || hash != String(inputs[key])) return false;
  }
  meta.lifecycle = PackedStringArray(Array(data["lifecycle"]));
  return true;
}
#endif

bool is_allowed_lifecycle(const String &value) {
  return value == "start" || value == "update" || value == "physics_update" || value == "input" || value == "dispose";
}

bool is_ident_start(char32_t ch) {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch == '_';
}

bool is_ident_char(char32_t ch) {
  return is_ident_start(ch) || (ch >= '0' && ch <= '9');
}

bool is_valid_export_name(const String &value) {
  if (value.is_empty() || !is_ident_start(value[0])) {
    return false;
  }
  for (int i = 1; i < value.length(); i += 1) {
    if (!is_ident_char(value[i])) {
      return false;
    }
  }
  return true;
}

bool is_valid_class_name(const String &value) {
  return is_valid_export_name(value);
}

String unquote_string(const String &raw) {
  const String s = raw.strip_edges();
  if (s.length() >= 2) {
    const char32_t q = s[0];
    if ((q == '"' || q == '\'' || q == '`') && s[s.length() - 1] == q) {
      return s.substr(1, s.length() - 2);
    }
  }
  return s;
}

PackedStringArray split_top_level_csv(const String &raw) {
  PackedStringArray parts;
  String current;
  int paren_depth = 0;
  int brace_depth = 0;
  int bracket_depth = 0;
  char32_t quote = 0;
  for (int i = 0; i < raw.length(); i += 1) {
    const char32_t ch = raw[i];
    if (quote != 0) {
      current += ch;
      if (ch == '\\' && i + 1 < raw.length()) {
        current += raw[++i];
      } else if (ch == quote) {
        quote = 0;
      }
      continue;
    }
    if (ch == '"' || ch == '\'' || ch == '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch == '(') paren_depth += 1;
    else if (ch == ')' && paren_depth > 0) paren_depth -= 1;
    else if (ch == '{') brace_depth += 1;
    else if (ch == '}' && brace_depth > 0) brace_depth -= 1;
    else if (ch == '[') bracket_depth += 1;
    else if (ch == ']' && bracket_depth > 0) bracket_depth -= 1;

    if (ch == ',' && paren_depth == 0 && brace_depth == 0 && bracket_depth == 0) {
      parts.append(current.strip_edges());
      current = "";
    } else {
      current += ch;
    }
  }
  const String tail = current.strip_edges();
  if (!tail.is_empty() || !parts.is_empty()) {
    parts.append(tail);
  }
  return parts;
}

bool is_builtin_value_or_primitive_type(const String &type) {
  return type == "number" || type == "float" || type == "int" ||
      type == "boolean" || type == "bool" || type == "string" ||
      type == "StringName" || type == "NodePath" ||
      type == "Vector2" || type == "Vector2i" ||
      type == "Vector3" || type == "Vector3i" ||
      type == "Vector4" || type == "Color" ||
      type == "Rect2" || type == "Rect2i" ||
      type == "Array" || type == "Dictionary" ||
      type == "variant" || type == "enum" ||
      type == "range" || type == "multiline" || type == "file";
}

PackedFloat64Array parse_numeric_args(const String &expr) {
  PackedFloat64Array nums;
  const int open_idx = expr.find("(");
  const int close_idx = expr.rfind(")");
  const String inner = (open_idx >= 0 && close_idx > open_idx)
      ? expr.substr(open_idx + 1, close_idx - open_idx - 1)
      : expr;
  PackedStringArray parts = inner.split(",", false);
  for (int i = 0; i < parts.size(); i += 1) {
    const String trimmed = parts[i].strip_edges();
    if (!trimmed.is_empty()) {
      nums.append(trimmed.to_float());
    }
  }
  return nums;
}

Variant parse_export_default_value(const String &type, const String &value, bool has_default) {
  const String trimmed = value.strip_edges();
  if (!has_default || trimmed == "null" || trimmed == "undefined") {
    if (type == "number" || type == "float" || type == "range") return 0.0;
    if (type == "int" || type == "enum") return int64_t(0);
    if (type == "boolean" || type == "bool") return false;
    if (type == "string" || type == "multiline" || type == "file") return String();
    if (type == "StringName") return StringName();
    if (type == "NodePath") return NodePath();
    if (type == "Vector2") return Vector2();
    if (type == "Vector2i") return Vector2i();
    if (type == "Vector3") return Vector3();
    if (type == "Vector3i") return Vector3i();
    if (type == "Vector4") return Vector4();
    if (type == "Color") return Color(1.0f, 1.0f, 1.0f, 1.0f);
    if (type == "Rect2") return Rect2();
    if (type == "Rect2i") return Rect2i();
    if (type == "Array") return Array();
    if (type == "Dictionary") return Dictionary();
    return Variant();
  }
  if (type == "number" || type == "float" || type == "range") return trimmed.to_float();
  if (type == "int" || type == "enum") return int64_t(trimmed.to_int());
  if (type == "boolean" || type == "bool") return trimmed == "true";
  if (type == "string" || type == "multiline" || type == "file") return unquote_string(trimmed);
  if (type == "StringName") return StringName(unquote_string(trimmed));
  if (type == "NodePath") return NodePath(unquote_string(trimmed));
  if (type == "Vector2") {
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    return n.size() >= 2 ? Vector2(float(n[0]), float(n[1])) : Vector2();
  }
  if (type == "Vector2i") {
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    return n.size() >= 2 ? Vector2i(int32_t(n[0]), int32_t(n[1])) : Vector2i();
  }
  if (type == "Vector3") {
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    return n.size() >= 3 ? Vector3(float(n[0]), float(n[1]), float(n[2])) : Vector3();
  }
  if (type == "Vector3i") {
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    return n.size() >= 3 ? Vector3i(int32_t(n[0]), int32_t(n[1]), int32_t(n[2])) : Vector3i();
  }
  if (type == "Vector4") {
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    return n.size() >= 4 ? Vector4(float(n[0]), float(n[1]), float(n[2]), float(n[3])) : Vector4();
  }
  if (type == "Color") {
    const String uq = unquote_string(trimmed);
    if (uq.begins_with("#")) {
      return Color::html(uq);
    }
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    if (n.size() >= 4) return Color(float(n[0]), float(n[1]), float(n[2]), float(n[3]));
    if (n.size() >= 3) return Color(float(n[0]), float(n[1]), float(n[2]), 1.0f);
    return Color(1.0f, 1.0f, 1.0f, 1.0f);
  }
  if (type == "Rect2") {
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    return n.size() >= 4 ? Rect2(float(n[0]), float(n[1]), float(n[2]), float(n[3])) : Rect2();
  }
  if (type == "Rect2i") {
    const PackedFloat64Array n = parse_numeric_args(trimmed);
    return n.size() >= 4 ? Rect2i(int32_t(n[0]), int32_t(n[1]), int32_t(n[2]), int32_t(n[3])) : Rect2i();
  }
  return unquote_string(trimmed);
}

void assign_type_and_hint(const String &raw_type, GodotTSXScriptExportMetadata &out) {
  const String spec = raw_type.strip_edges();
  const int lparen = spec.find("(");
  const int rparen = spec.rfind(")");
  if (lparen > 0 && rparen > lparen) {
    const String fn = spec.substr(0, lparen).strip_edges();
    const String args = spec.substr(lparen + 1, rparen - lparen - 1).strip_edges();
    if (fn == "enum") {
      out.type = "int";
      out.property_hint = PROPERTY_HINT_ENUM;
      out.hint_string = args;
      return;
    }
    if (fn == "range") {
      out.type = "float";
      out.property_hint = PROPERTY_HINT_RANGE;
      out.hint_string = args;
      return;
    }
    if (fn == "file") {
      out.type = "string";
      out.property_hint = PROPERTY_HINT_FILE;
      out.hint_string = unquote_string(args);
      return;
    }
    if (fn == "nodePath") {
      out.type = "NodePath";
      out.property_hint = PROPERTY_HINT_NODE_PATH_VALID_TYPES;
      out.hint_string = unquote_string(args);
      return;
    }
  }
  if (spec == "multiline") {
    out.type = "string";
    out.property_hint = PROPERTY_HINT_MULTILINE_TEXT;
    return;
  }
  if (!is_builtin_value_or_primitive_type(spec) && !spec.is_empty()) {
    out.type = spec;
    out.property_hint = PROPERTY_HINT_RESOURCE_TYPE;
    out.hint_string = spec;
    return;
  }
  out.type = spec;
}

String extract_first_identifier_after(const String &text, int start_idx) {
  int i = start_idx;
  while (i < text.length() && (text[i] == ' ' || text[i] == '\t' || text[i] == '\r' || text[i] == '\n')) {
    i += 1;
  }
  if (i >= text.length() || !is_ident_start(text[i])) {
    return "";
  }
  String id;
  while (i < text.length() && is_ident_char(text[i])) {
    id += text[i];
    i += 1;
  }
  return id;
}

String extract_object_field(const String &obj_body, const String &key) {
  const String key_pat_1 = key + String(":");
  int idx = obj_body.find(key_pat_1);
  if (idx < 0) {
    const String key_pat_2 = String("\"") + key + String("\":");
    idx = obj_body.find(key_pat_2);
    if (idx >= 0) idx += key_pat_2.length();
  } else {
    idx += key_pat_1.length();
  }
  if (idx < 0) {
    return "";
  }
  PackedStringArray pieces = split_top_level_csv(obj_body.substr(idx));
  return pieces.size() > 0 ? pieces[0].strip_edges() : "";
}

String extract_balanced_gdclass_args(const String &source) {
  const int gdclass_idx = source.find("@gdclass");
  if (gdclass_idx < 0) {
    return "";
  }
  int lp = gdclass_idx + String("@gdclass").length();
  while (lp < source.length() && (source[lp] == ' ' || source[lp] == '\t' || source[lp] == '\r' || source[lp] == '\n')) {
    lp += 1;
  }
  if (lp >= source.length() || source[lp] != '(') {
    return "";
  }
  int depth = 0;
  char32_t quote = 0;
  for (int c = lp; c < source.length(); c += 1) {
    const char32_t ch = source[c];
    if (quote != 0) {
      if (ch == '\\') c += 1;
      else if (ch == quote) quote = 0;
      continue;
    }
    if (ch == '"' || ch == '\'' || ch == '`') {
      quote = ch;
    } else if (ch == '(') {
      depth += 1;
    } else if (ch == ')') {
      depth -= 1;
      if (depth == 0) {
        return source.substr(lp + 1, c - lp - 1).strip_edges();
      }
    }
  }
  return "";
}

bool has_object_field(const String &obj_body, const String &key) {
  return obj_body.find(key + String(":")) >= 0 || obj_body.find(String("\"") + key + String("\":")) >= 0;
}

String extract_export_class_name(const String &source) {
  PackedStringArray lines = source.split("\n");
  for (int i = 0; i < lines.size(); i += 1) {
    const String trimmed = lines[i].strip_edges();
    if (trimmed.begins_with("//") || trimmed.begins_with("/*") || trimmed.begins_with("*")) {
      continue;
    }
    int cls_idx = trimmed.find("export default class ");
    if (cls_idx >= 0) {
      const String id = extract_first_identifier_after(trimmed, cls_idx + String("export default class ").length());
      if (is_valid_class_name(id)) return id;
    }
    cls_idx = trimmed.find("export class ");
    if (cls_idx >= 0) {
      const String id = extract_first_identifier_after(trimmed, cls_idx + String("export class ").length());
      if (is_valid_class_name(id)) return id;
    }
  }
  return "";
}

bool source_has_gdtool_decorator(const PackedStringArray &lines) {
  for (int i = 0; i < lines.size(); i += 1) {
    const String trimmed = lines[i].strip_edges();
    if (trimmed.begins_with("//") || trimmed.begins_with("/*") || trimmed.begins_with("*")) {
      continue;
    }
    if (trimmed.begins_with("@gdtool")) {
      return true;
    }
  }
  return false;
}

bool source_contains_method(const PackedStringArray &lines, const String &method) {
  for (int i = 0; i < lines.size(); i += 1) {
    const String trimmed = lines[i].strip_edges();
    if (trimmed.begins_with("//") || trimmed.begins_with("/*") || trimmed.begins_with("*")) {
      continue;
    }
    if (trimmed.begins_with(method + String("(")) || trimmed.begins_with(method + String(" (")) ||
        trimmed.begins_with(String("async ") + method + String("(")) || trimmed.begins_with(String("async ") + method + String(" (")) ||
        trimmed.begins_with(String("public ") + method + String("(")) || trimmed.begins_with(String("override ") + method + String("("))) {
      return true;
    }
  }
  return false;
}

void parse_ts_decorator_exports(const PackedStringArray &lines, Vector<GodotTSXScriptExportMetadata> &out_exports, String &error) {
  for (int i = 0; i < lines.size(); i += 1) {
    const String line = lines[i].strip_edges();
    if (!line.begins_with("@gdexport")) {
      continue;
    }
    String arg_body;
    String rest_on_same_line;
    const int lp = line.find("(");
    if (lp >= 0) {
      int depth = 0;
      int rp = -1;
      char32_t quote = 0;
      for (int c = lp; c < line.length(); c += 1) {
        const char32_t ch = line[c];
        if (quote != 0) {
          if (ch == '\\') c += 1;
          else if (ch == quote) quote = 0;
          continue;
        }
        if (ch == '"' || ch == '\'' || ch == '`') {
          quote = ch;
        } else if (ch == '(') {
          depth += 1;
        } else if (ch == ')') {
          depth -= 1;
          if (depth == 0) {
            rp = c;
            break;
          }
        }
      }
      if (rp > lp) {
        arg_body = line.substr(lp + 1, rp - lp - 1).strip_edges();
        rest_on_same_line = line.substr(rp + 1).strip_edges();
      }
    } else {
      rest_on_same_line = line.substr(String("@gdexport").length()).strip_edges();
    }

    String decl = rest_on_same_line;
    if (decl.is_empty() && i + 1 < lines.size()) {
      decl = lines[i + 1].strip_edges();
    }
    if (decl.begins_with("public ")) decl = decl.substr(7).strip_edges();
    else if (decl.begins_with("private ")) decl = decl.substr(8).strip_edges();
    else if (decl.begins_with("protected ")) decl = decl.substr(10).strip_edges();
    if (decl.begins_with("readonly ")) decl = decl.substr(9).strip_edges();

    const String prop_name = extract_first_identifier_after(decl, 0);
    if (!is_valid_export_name(prop_name)) {
      if (error.is_empty()) {
        error = "godottsx_exports_invalid";
      }
      continue;
    }

    // Parse optional "= default;" expression from declaration
    String default_expr;
    bool has_default = false;
    const int eq_idx = decl.find("=");
    if (eq_idx >= 0) {
      default_expr = decl.substr(eq_idx + 1).strip_edges();
      if (default_expr.ends_with(";")) {
        default_expr = default_expr.substr(0, default_expr.length() - 1).strip_edges();
      }
      has_default = !default_expr.is_empty();
    }

    GodotTSXScriptExportMetadata meta;
    meta.name = prop_name;
    meta.type = "variant";
    if (arg_body.begins_with("{") && arg_body.ends_with("}")) {
      const String inner = arg_body.substr(1, arg_body.length() - 2);
      const String t = unquote_string(extract_object_field(inner, "type"));
      const String hint = unquote_string(extract_object_field(inner, "hint"));
      const String hint_str = unquote_string(extract_object_field(inner, "hintString"));
      const String min_s = extract_object_field(inner, "min");
      const String max_s = extract_object_field(inner, "max");
      const String step_s = extract_object_field(inner, "step");
      const String node_path_t = unquote_string(extract_object_field(inner, "nodeTypes"));
      if (!t.is_empty()) {
        assign_type_and_hint(t, meta);
      }
      if (hint == "enum" && !hint_str.is_empty()) {
        meta.type = "int";
        meta.property_hint = PROPERTY_HINT_ENUM;
        meta.hint_string = hint_str;
      } else if ((hint == "range" || !min_s.is_empty() || !max_s.is_empty()) &&
          (meta.type == "float" || meta.type == "int" || meta.type == "number" || meta.type == "variant")) {
        if (meta.type == "variant" || meta.type == "number") meta.type = "float";
        meta.property_hint = PROPERTY_HINT_RANGE;
        const String rmin = min_s.is_empty() ? String("0") : min_s;
        const String rmax = max_s.is_empty() ? String("100") : max_s;
        meta.hint_string = step_s.is_empty()
            ? (rmin + String(",") + rmax)
            : (rmin + String(",") + rmax + String(",") + step_s);
      } else if (hint == "multiline") {
        meta.type = "string";
        meta.property_hint = PROPERTY_HINT_MULTILINE_TEXT;
      } else if (hint == "file") {
        meta.type = "string";
        meta.property_hint = PROPERTY_HINT_FILE;
        meta.hint_string = hint_str;
      } else if (!node_path_t.is_empty()) {
        meta.type = "NodePath";
        meta.property_hint = PROPERTY_HINT_NODE_PATH_VALID_TYPES;
        meta.hint_string = node_path_t;
      } else if (!hint_str.is_empty() && meta.hint_string.is_empty()) {
        meta.hint_string = hint_str;
      }
    } else if (!arg_body.is_empty()) {
      assign_type_and_hint(unquote_string(arg_body), meta);
    } else if (decl.find(":") >= 0) {
      const int colon_idx = decl.find(":");
      const int end_type_idx = eq_idx > colon_idx ? eq_idx : decl.find(";", colon_idx);
      const String ts_type = (end_type_idx > colon_idx)
          ? decl.substr(colon_idx + 1, end_type_idx - colon_idx - 1).strip_edges()
          : decl.substr(colon_idx + 1).strip_edges();
      // Strip union "| null | undefined"
      const int bar_idx = ts_type.find("|");
      const String primary = (bar_idx >= 0 ? ts_type.substr(0, bar_idx) : ts_type).strip_edges();
      if (!primary.is_empty()) {
        assign_type_and_hint(primary, meta);
      }
    }
    if (meta.type == "variant" && has_default) {
      if (default_expr == "true" || default_expr == "false") meta.type = "bool";
      else if (default_expr.begins_with("\"") || default_expr.begins_with("'") || default_expr.begins_with("`")) meta.type = "string";
      else if (default_expr.begins_with("new Vector2i")) meta.type = "Vector2i";
      else if (default_expr.begins_with("new Vector2")) meta.type = "Vector2";
      else if (default_expr.begins_with("new Vector3i")) meta.type = "Vector3i";
      else if (default_expr.begins_with("new Vector3")) meta.type = "Vector3";
      else if (default_expr.begins_with("new Color")) meta.type = "Color";
      else meta.type = "float";
    }
    meta.default_value = parse_export_default_value(meta.type, default_expr, has_default);
    out_exports.push_back(meta);
  }
}

void parse_ts_decorator_signals(const PackedStringArray &lines, Vector<GodotTSXScriptSignalMetadata> &out_signals) {
  auto has_signal = [&](const String &sig_name) -> bool {
    for (int64_t j = 0; j < out_signals.size(); j += 1) {
      if (out_signals[j].name == sig_name) {
        return true;
      }
    }
    return false;
  };
  for (int i = 0; i < lines.size(); i += 1) {
    const String line = lines[i].strip_edges();
    if (!line.begins_with("@gdsignal")) {
      continue;
    }
    String arg_body;
    String rest_on_same_line;
    const int lp = line.find("(");
    if (lp >= 0) {
      int depth = 0;
      int rp = -1;
      char32_t quote = 0;
      for (int c = lp; c < line.length(); c += 1) {
        const char32_t ch = line[c];
        if (quote != 0) {
          if (ch == '\\') c += 1;
          else if (ch == quote) quote = 0;
          continue;
        }
        if (ch == '"' || ch == '\'' || ch == '`') {
          quote = ch;
        } else if (ch == '(') {
          depth += 1;
        } else if (ch == ')') {
          depth -= 1;
          if (depth == 0) {
            rp = c;
            break;
          }
        }
      }
      if (rp > lp) {
        arg_body = line.substr(lp + 1, rp - lp - 1).strip_edges();
        rest_on_same_line = line.substr(rp + 1).strip_edges();
      }
    } else {
      rest_on_same_line = line.substr(String("@gdsignal").length()).strip_edges();
    }

    String sig_name;
    Vector<GodotTSXScriptSignalArg> sig_args;
    if (!arg_body.is_empty()) {
      PackedStringArray top_args = split_top_level_csv(arg_body);
      if (top_args.size() >= 1) {
        const String candidate = unquote_string(top_args[0]);
        if (is_valid_export_name(candidate)) {
          sig_name = candidate;
        }
      }
      if (top_args.size() >= 2) {
        const String arr_raw = top_args[1].strip_edges();
        if (arr_raw.begins_with("[") && arr_raw.ends_with("]")) {
          const String arr_inner = arr_raw.substr(1, arr_raw.length() - 2).strip_edges();
          if (!arr_inner.is_empty()) {
            PackedStringArray items = split_top_level_csv(arr_inner);
            for (int a = 0; a < items.size(); a += 1) {
              const String item = unquote_string(items[a]);
              const int colon = item.find(":");
              GodotTSXScriptSignalArg sarg;
              if (colon > 0) {
                sarg.name = item.substr(0, colon).strip_edges();
                sarg.type = item.substr(colon + 1).strip_edges();
              } else {
                sarg.name = item.strip_edges();
                sarg.type = "variant";
              }
              if (is_valid_export_name(sarg.name)) {
                sig_args.push_back(sarg);
              }
            }
          }
        }
      }
    }

    if (sig_name.is_empty()) {
      String decl = rest_on_same_line;
      if (decl.is_empty() && i + 1 < lines.size()) {
        decl = lines[i + 1].strip_edges();
      }
      if (decl.begins_with("public ")) decl = decl.substr(7).strip_edges();
      else if (decl.begins_with("private ")) decl = decl.substr(8).strip_edges();
      else if (decl.begins_with("protected ")) decl = decl.substr(10).strip_edges();
      if (decl.begins_with("readonly ")) decl = decl.substr(9).strip_edges();
      const String prop_name = extract_first_identifier_after(decl, 0);
      if (is_valid_export_name(prop_name)) {
        sig_name = prop_name;
      }
    }

    if (!is_valid_export_name(sig_name) || has_signal(sig_name)) {
      continue;
    }
    GodotTSXScriptSignalMetadata sig_meta;
    sig_meta.name = sig_name;
    sig_meta.args = sig_args;
    sig_meta.line = i + 1;
    out_signals.push_back(sig_meta);
  }
}

// 逐个词读取类体，保留实际声明行。调用表达式、字符串和注释不参与旧名诊断。
String removed_hook_diagnostic(const String &source, const String &path, int32_t &error_line) {
  static constexpr struct { const char *old_name; const char *replacement; } removed[] = {
#include "godottsx_removed_hook_diagnostics.inc"
  };
  int depth = 0, class_depth = -1, line = 1;
  bool decorated = false, expect_class = false, static_member = false;
  char32_t previous = 0;
  for (int i = 0; i < source.length();) {
    const char32_t ch = source[i++];
    const char32_t next = i < source.length() ? source[i] : 0;
    if (ch == '\n') { ++line; continue; }
    if (ch <= ' ') continue;
    if (ch == '/' && next == '/') { while (i < source.length() && source[i] != '\n') ++i; continue; }
    if (ch == '/' && next == '*') {
      ++i;
      while (i < source.length()) {
        if (source[i++] == '\n') ++line;
        if (source[i - 1] == '*' && i < source.length() && source[i] == '/') { ++i; break; }
      }
      continue;
    }
    if (ch == '"' || ch == 39 || ch == 96) {
      while (i < source.length()) {
        const char32_t c = source[i++];
        if (c == '\n') ++line;
        if (c == ch) break;
        if (c == 92 && i < source.length()) { if (source[i++] == '\n') ++line; }
      }
    } else if (is_ident_start(ch)) {
      const int start = i - 1;
      while (i < source.length() && is_ident_char(source[i])) ++i;
      const String token = source.substr(start, i - start);
      if (token == "gdclass" && previous == '@' && depth == 0) decorated = true;
      if (token == "class" && decorated && depth == 0) { expect_class = true; decorated = false; }
      if (depth == class_depth && token == "static") static_member = true;
      if (depth == class_depth && !static_member && previous != '.' && previous != '=') {
        int j = i;
        while (j < source.length() && source[j] <= ' ') ++j;
        if (j < source.length() && (source[j] == '(' || source[j] == '=' || source[j] == '<' || source[j] == ':')) {
          for (const auto &hook : removed) {
            if (token == hook.old_name) {
              error_line = line;
              return path + String(":") + String::num_int64(line) + String(": ") + token + String(" -> ") + String(hook.replacement);
            }
          }
        }
      }
    } else if (ch == '{') {
      ++depth;
      if (expect_class) { class_depth = depth; expect_class = false; }
    } else if (ch == '}') {
      if (class_depth == depth) class_depth = -1;
      --depth;
      if (depth == class_depth) static_member = false;
    } else if (ch == ';' && depth == class_depth) {
      static_member = false;
    }
    previous = ch;
  }
  return String();
}

bool is_reserved_or_lifecycle_method_name(const String &name, bool legacy) {
  for (const auto &hook : gdclass_hooks) {
    if (name == hook.method) return true;
  }
  return name.is_empty() || name[0] == '_' ||
      name == "constructor" ||
      (legacy && (name == "start" || name == "update" || name == "physicsUpdate" || name == "input" || name == "dispose")) ||
      name == "if" || name == "for" || name == "while" || name == "switch" ||
      name == "catch" || name == "return" || name == "function" || name == "super";
}

void parse_ts_custom_methods(const PackedStringArray &lines, Vector<GodotTSXScriptMethodMetadata> &out_methods,
    bool legacy, PackedStringArray &inferred) {
  auto has_method = [&](const String &mname) -> bool {
    for (int64_t j = 0; j < out_methods.size(); j += 1) {
      if (out_methods[j].name == mname) return true;
    }
    return false;
  };
  bool in_block_comment = false;
  bool seen_class_open = false;
  int brace_depth = 0;

  for (int i = 0; i < lines.size(); i += 1) {
    const String raw = lines[i];
    const String trimmed = raw.strip_edges();
    const int depth_at_line_start = brace_depth;
    const bool starts_in_comment = in_block_comment;

    // Advance brace_depth & block comment state across this line
    char32_t quote = 0;
    for (int c = 0; c < raw.length(); c += 1) {
      const char32_t ch = raw[c];
      const char32_t next = (c + 1 < raw.length()) ? raw[c + 1] : 0;
      if (in_block_comment) {
        if (ch == '*' && next == '/') {
          in_block_comment = false;
          c += 1;
        }
        continue;
      }
      if (quote != 0) {
        if (ch == '\\') c += 1;
        else if (ch == quote) quote = 0;
        continue;
      }
      if (ch == '/' && next == '/') break;
      if (ch == '/' && next == '*') {
        in_block_comment = true;
        c += 1;
        continue;
      }
      if (ch == '"' || ch == '\'' || ch == '`') {
        quote = ch;
        continue;
      }
      if (ch == '{') {
        brace_depth += 1;
        if (trimmed.contains("class ")) seen_class_open = true;
      } else if (ch == '}' && brace_depth > 0) {
        brace_depth -= 1;
      }
    }

    if (starts_in_comment || !seen_class_open || depth_at_line_start != 1) {
      continue;
    }
    {
      String declaration = trimmed;
      for (;;) {
        const int space = declaration.find(" ");
        if (space < 0) break;
        const String modifier = declaration.substr(0, space);
        if (modifier != "public" && modifier != "protected" && modifier != "private" &&
            modifier != "override" && modifier != "async" && modifier != "readonly") break;
        declaration = declaration.substr(space + 1).strip_edges();
      }
      const String name = extract_first_identifier_after(declaration, 0);
      const String event = hook_event(name);
      if ((!legacy || event == "notification") && !event.is_empty() && declaration.begins_with(name)) {
        const String suffix = declaration.substr(name.length()).strip_edges();
        if (suffix.begins_with("(") || (suffix.begins_with("=") && suffix.contains("=>"))) {
          if (!inferred.has(event)) inferred.append(event);
        }
      }
    }
    if (trimmed.is_empty() || trimmed.begins_with("//") || trimmed.begins_with("/*") ||
        trimmed.begins_with("*") || trimmed.begins_with("@") ||
        trimmed.begins_with("private ") || trimmed.begins_with("protected ") ||
        trimmed.begins_with("static ") || trimmed.begins_with("get ") || trimmed.begins_with("set ")) {
      continue;
    }
    String rest = trimmed;
    if (rest.begins_with("public ")) rest = rest.substr(7).strip_edges();
    if (rest.begins_with("override ")) rest = rest.substr(9).strip_edges();
    if (rest.begins_with("async ")) rest = rest.substr(6).strip_edges();

    const String mname = extract_first_identifier_after(rest, 0);
    if (!is_valid_export_name(mname) || is_reserved_or_lifecycle_method_name(mname, legacy) || has_method(mname)) {
      continue;
    }
    int pos = mname.length();
    while (pos < rest.length() && (rest[pos] == ' ' || rest[pos] == '\t')) pos += 1;
    if (pos < rest.length() && rest[pos] == '<') {
      int gdepth = 0;
      while (pos < rest.length()) {
        if (rest[pos] == '<') gdepth += 1;
        else if (rest[pos] == '>') {
          gdepth -= 1;
          if (gdepth == 0) { pos += 1; break; }
        }
        pos += 1;
      }
      while (pos < rest.length() && (rest[pos] == ' ' || rest[pos] == '\t')) pos += 1;
    }
    if (pos >= rest.length() || rest[pos] != '(') {
      continue;
    }
    int pdepth = 0;
    int rp = -1;
    char32_t pq = 0;
    auto scan_paren_from = [&](int start_c) {
      for (int c = start_c; c < rest.length(); c += 1) {
        const char32_t ch = rest[c];
        if (pq != 0) {
          if (ch == '\\') c += 1;
          else if (ch == pq) pq = 0;
          continue;
        }
        if (ch == '"' || ch == '\'' || ch == '`') pq = ch;
        else if (ch == '(') pdepth += 1;
        else if (ch == ')') {
          pdepth -= 1;
          if (pdepth == 0) { rp = c; break; }
        }
      }
    };
    scan_paren_from(pos);
    for (int k = i + 1; rp < 0 && pdepth > 0 && k < lines.size() && k <= i + 16; k += 1) {
      const String next_trim = lines[k].strip_edges();
      if (next_trim.begins_with("//")) continue;
      const int prev_len = rest.length();
      rest += String(" ") + next_trim;
      scan_paren_from(prev_len);
    }
    if (rp < pos) {
      continue;
    }
    const String after_paren = rest.substr(rp + 1).strip_edges();
    if (!after_paren.begins_with(":") && !after_paren.begins_with("{")) {
      continue;
    }
    const String params_inner = rest.substr(pos + 1, rp - pos - 1).strip_edges();
    int32_t arg_count = 0;
    if (!params_inner.is_empty()) {
      const PackedStringArray raw_params = split_top_level_csv(params_inner);
      for (int64_t pi = 0; pi < raw_params.size(); ++pi) {
        if (!raw_params[pi].strip_edges().is_empty()) {
          arg_count += 1;
        }
      }
    }
    GodotTSXScriptMethodMetadata mmeta;
    mmeta.name = mname;
    mmeta.arg_count = arg_count;
    mmeta.line = i + 1;
    out_methods.push_back(mmeta);
  }
}

} // namespace

GodotTSXScriptMetadata parse_godottsx_script_metadata(const String &source, const String &source_path) {
  GodotTSXScriptMetadata metadata;
#if GODOTTSX_SHIPPING
  (void)source;
  metadata.error = "E_STUB_ONLY";
  return metadata;
#else
  metadata.owner = "typescript";
  metadata.bundle_manifest_path = "res://bundle/godottsx.bundle.json";
  PackedStringArray lines = source.split("\n");

  const String gdclass_args = extract_balanced_gdclass_args(source);
  bool legacy = false;
  if (gdclass_args.begins_with("{") && gdclass_args.ends_with("}")) {
    const String inner = gdclass_args.substr(1, gdclass_args.length() - 2);
    if (has_object_field(inner, "name")) {
      const String explicit_name = unquote_string(extract_object_field(inner, "name"));
      if (is_valid_class_name(explicit_name)) {
        metadata.class_name = explicit_name;
      }
    }
    if (has_object_field(inner, "base")) {
      const String explicit_base = unquote_string(extract_object_field(inner, "base"));
      if (is_valid_class_name(explicit_base)) {
        metadata.base_type = explicit_base;
      }
    }
    if (has_object_field(inner, "tool")) {
      const String tool_val = extract_object_field(inner, "tool").strip_edges();
      metadata.is_tool = tool_val == "true";
    }
    if (has_object_field(inner, "manifest")) {
      metadata.bundle_manifest_path = unquote_string(extract_object_field(inner, "manifest"));
      legacy = !metadata.bundle_manifest_path.is_empty();
      metadata.explicit_manifest = legacy;
    }
    if (has_object_field(inner, "runtime")) {
      metadata.runtime_path = unquote_string(extract_object_field(inner, "runtime"));
    }
    if (has_object_field(inner, "autoProcess")) {
      const String ap = extract_object_field(inner, "autoProcess").strip_edges();
      if (ap == "true") {
        metadata.auto_process = true;
      } else if (ap == "false") {
        metadata.auto_process = false;
      } else if (metadata.error.is_empty()) {
        metadata.error = "godottsx_auto_process_invalid";
      }
    }
    if (has_object_field(inner, "lifecycle")) {
      const String lc_raw = extract_object_field(inner, "lifecycle").strip_edges();
      if (!lc_raw.begins_with("[") || !lc_raw.ends_with("]")) {
        if (metadata.error.is_empty()) {
          metadata.error = "godottsx_lifecycle_invalid";
        }
      } else {
        const String lc_inner = lc_raw.substr(1, lc_raw.length() - 2).strip_edges();
        if (!lc_inner.is_empty()) {
          PackedStringArray items = split_top_level_csv(lc_inner);
          for (int i = 0; i < items.size(); i += 1) {
            const String item = unquote_string(items[i]);
            if (item.is_empty() || !is_allowed_lifecycle(item)) {
              if (metadata.error.is_empty()) {
                metadata.error = "godottsx_lifecycle_invalid";
              }
              continue;
            }
            metadata.lifecycle.append(item);
          }
        }
      }
    }
  } else if (!gdclass_args.is_empty()) {
    const String candidate = unquote_string(gdclass_args);
    if (is_valid_class_name(candidate)) {
      metadata.class_name = candidate;
    }
  }

  if (metadata.class_name.is_empty()) {
    metadata.class_name = extract_export_class_name(source);
  }
  if (!metadata.is_tool && source_has_gdtool_decorator(lines)) {
    metadata.is_tool = true;
  }

  if (!legacy && !gdclass_args.is_empty()) {
    const String diagnostic = removed_hook_diagnostic(source, source_path, metadata.error_line);
    if (!diagnostic.is_empty()) { metadata.error = diagnostic; return metadata; }
  }
  parse_ts_decorator_exports(lines, metadata.exports, metadata.error);
  parse_ts_decorator_signals(lines, metadata.signals);
  PackedStringArray inferred;
  parse_ts_custom_methods(lines, metadata.custom_methods, legacy, inferred);

  if (metadata.class_name.is_empty() && metadata.error.is_empty()) {
    metadata.error = "godottsx_class_missing";
  }
  if (!legacy && metadata.lifecycle.is_empty() && !read_compiled_lifecycle(source_path, source, metadata)) {
    metadata.lifecycle = inferred;
  }
  if (legacy && metadata.lifecycle.is_empty()) {
    const bool inf_update = source_contains_method(lines, "_process") ||
        source_contains_method(lines, "update");
    const bool inf_phys = source_contains_method(lines, "_physics_process") ||
        source_contains_method(lines, "physicsUpdate");
    const bool inf_input = source_contains_method(lines, "_input") ||
        source_contains_method(lines, "input");
    metadata.has_process_hook = metadata.auto_process && inf_update;
    metadata.has_physics_process_hook = metadata.auto_process && inf_phys;
    metadata.has_input_hook = inf_input;
  } else {
    bool saw_update = false;
    bool saw_physics_update = false;
    bool saw_input = false;
    for (int i = 0; i < metadata.lifecycle.size(); i += 1) {
      const String &item = metadata.lifecycle[i];
      if (item == "update") saw_update = true;
      else if (item == "physics_update") saw_physics_update = true;
      else if (item == "input") saw_input = true;
    }
    metadata.has_process_hook = metadata.auto_process && saw_update;
    metadata.has_physics_process_hook = metadata.auto_process && saw_physics_update;
    metadata.has_input_hook = saw_input;
  }
  if (inferred.has("notification") && !metadata.lifecycle.has("notification")) metadata.lifecycle.append("notification");
  metadata.is_commercial = metadata.owner == "typescript" && !metadata.bundle_manifest_path.is_empty();
  return metadata;
#endif
}

void validate_godottsx_commercial_script_metadata(GodotTSXScriptMetadata &metadata) {
#if GODOTTSX_SHIPPING
  if (!metadata.error.is_empty()) {
    return;
  }
  if (metadata.bundle_manifest_path.is_empty()) {
    metadata.error = "E_META_MANIFEST";
    return;
  }
  if (metadata.owner.is_empty()) {
    metadata.error = "E_META_OWNER";
  }
#else
  if (!metadata.error.is_empty()) {
    return;
  }
  if (metadata.bundle_manifest_path.is_empty()) {
    metadata.error = "godottsx_manifest_missing";
    return;
  }
  if (metadata.owner != "typescript") {
    metadata.error = "godottsx_owner_invalid";
  }
#endif
}

} // namespace godot
