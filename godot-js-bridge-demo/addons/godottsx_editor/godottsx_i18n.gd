@tool
extends RefCounted

# Lightweight EN/ZH localization helper for GodotTSX Studio editor panels.
# Resolution order:
#   1. ProjectSettings "godottsx/editor/language": "zh" | "en" | "auto" (default "auto")
#   2. Godot EditorSettings "interface/editor/editor_language" (when running in editor)
#   3. TranslationServer.get_locale() / OS.get_locale()
# Non-Chinese locales default to English so global Godot Asset Library users get
# an out-of-the-box English UI while Chinese users retain native Chinese labels.


static func detect_locale_code() -> String:
	if ProjectSettings.has_setting("godottsx/editor/language"):
		var override_lang := String(ProjectSettings.get_setting("godottsx/editor/language", "auto")).strip_edges().to_lower()
		if override_lang == "zh" or override_lang.begins_with("zh_") or override_lang.begins_with("zh-"):
			return "zh"
		if override_lang == "en" or override_lang.begins_with("en_") or override_lang.begins_with("en-"):
			return "en"

	if Engine.is_editor_hint() and ClassDB.class_exists("EditorInterface"):
		var ei: Object = Engine.get_singleton("EditorInterface")
		if ei != null and ei.has_method("get_editor_settings"):
			var es: Variant = ei.call("get_editor_settings")
			if es != null and es.has_method("has_setting") and bool(es.call("has_setting", "interface/editor/editor_language")):
				var ed_lang := String(es.call("get_setting", "interface/editor/editor_language")).strip_edges().to_lower()
				if not ed_lang.is_empty() and ed_lang != "auto":
					return ed_lang

	var ts_locale := TranslationServer.get_locale().strip_edges().to_lower()
	if not ts_locale.is_empty():
		return ts_locale

	return OS.get_locale().strip_edges().to_lower()


static func is_zh() -> bool:
	var code := detect_locale_code()
	return code == "zh" or code.begins_with("zh_") or code.begins_with("zh-")


static func t(zh: String, en: String) -> String:
	return zh if is_zh() else en
