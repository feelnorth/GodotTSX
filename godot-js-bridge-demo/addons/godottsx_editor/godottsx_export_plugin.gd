@tool
extends EditorExportPlugin


const STUB_BYTES_UTF8 := "GDR_SC01\n"

const UNIVERSAL_SKIP_PREFIXES := [
	"res://libs/",
	"res://addons/godottsx_editor/",
	"res://.godottsx/",
	"res://tests/",
	"res://node_modules/",
	"res://.git/",
	"res://.vscode/",
	"res://.tools/",
	"res://.generated-checks/",
	"res://export_templates/",
]

const UNIVERSAL_SKIP_EXTENSIONS := [
	".d.ts",
	".map",
	".key",
	".pem",
	".p12",
	".keystore",
	".jks",
	".provenance.json",
	".ts.uid",
	".aot.ts.uid",
]

const UNIVERSAL_SKIP_EXACT_PATHS := [
	"res://README.md",
	"res://README.zh-CN.md",
	"res://CONTRIBUTING.md",
	"res://SECURITY.md",
	"res://package.json",
	"res://package-lock.json",
	"res://tsconfig.json",
	"res://godottsx.trim.json",
	"res://godottsx.project.json",
	"res://godottsx.minigame.json",
	"res://custom.py",
	"res://extension_api.json",
	"res://addons/godottsx_runtime/native-runtime-selection.json",
]

const RUNTIME_BIN_PLATFORM_DIRS := ["windows", "macos", "linux", "android", "ios", "web"]

var _cli_runner: Callable
var _active := false
var _export_mode := "idle" # "idle" | "windows-hardened" | "web-clean" | "native-clean"
var _export_features := PackedStringArray()
var _export_is_debug := false
var _export_output_path := ""
var _skipped_file_count := 0
var _temp_dir := ""
var _temp_jse_path := ""
var _temp_dll_path := ""
var _temp_aot_dll_path := ""
var _project_release_dll_path := ""
var _backup_release_dll_path := ""


func set_cli_runner(cb: Callable) -> void:
	_cli_runner = cb


func _get_name() -> String:
	return "GodotTSXUniversalExporter"


func get_active_export_mode() -> String:
	return _export_mode


func get_skipped_file_count() -> int:
	return _skipped_file_count


static func classify_export_mode(features: PackedStringArray, is_debug: bool, path: String) -> String:
	var norm_path := path.replace("\\", "/")
	if norm_path.find("windows-embedded-js/") >= 0 or norm_path.find("android-embedded-js/") >= 0:
		return "idle"
	if features.has("windows") and not is_debug:
		var protect_enabled := true
		if ProjectSettings.has_setting("godottsx/security/protect_windows_release"):
			protect_enabled = bool(ProjectSettings.get_setting("godottsx/security/protect_windows_release"))
		if protect_enabled:
			return "windows-hardened"
	if features.has("web"):
		return "web-clean"
	return "native-clean"


static func _is_universal_dev_or_secret_file(path: String) -> bool:
	for prefix in UNIVERSAL_SKIP_PREFIXES:
		if path.begins_with(prefix):
			return true
	for ext in UNIVERSAL_SKIP_EXTENSIONS:
		if path.ends_with(ext):
			return true
	if path in UNIVERSAL_SKIP_EXACT_PATHS:
		return true
	return false


static func _detect_target_runtime_platform(features: PackedStringArray) -> String:
	if features.has("windows"):
		return "windows"
	if features.has("macos"):
		return "macos"
	if features.has("linux") or features.has("linuxbsd"):
		return "linux"
	if features.has("android"):
		return "android"
	if features.has("ios"):
		return "ios"
	if features.has("web"):
		return "web"
	return ""


static func should_skip_export_file(path: String, features: PackedStringArray, is_debug: bool) -> bool:
	if _is_universal_dev_or_secret_file(path):
		return true

	var target_plat := _detect_target_runtime_platform(features)
	# Web 导出由海外 H5 / 13 平台小游戏打包器外部注入裁剪后的 JS 与 Wasm，避免重复资源撑爆 index.pck
	if target_plat == "web":
		if path.begins_with("res://bundle/") or path.begins_with("res://native-js/") or path.begins_with("res://addons/godottsx_runtime/bin/"):
			return true
		if path.ends_with(".js") or path.ends_with(".aot.ts"):
			return true
		return false

	# 跨平台原生导出时自动剔除其他操作系统的原生动态库与无用符号，防止无关二进制撑大安装包
	if not target_plat.is_empty() and path.begins_with("res://addons/godottsx_runtime/bin/"):
		for other_plat in RUNTIME_BIN_PLATFORM_DIRS:
			if other_plat != target_plat and path.begins_with("res://addons/godottsx_runtime/bin/" + other_plat + "/"):
				return true
		if not is_debug and path.begins_with("res://addons/godottsx_runtime/bin/" + target_plat + "/debug/"):
			return true
		if path.ends_with(".lib") or path.ends_with(".exp") or path.ends_with(".pdb"):
			return true

	# 非调试原生包剔除未编译的 AOT 源码片段与 js.uid
	if not is_debug and (path.ends_with(".aot.ts") or path.ends_with(".js.uid")):
		return true

	return false


func _export_begin(features: PackedStringArray, is_debug: bool, path: String, _flags: int) -> void:
	restore_release_dll_if_needed()
	_active = false
	_skipped_file_count = 0
	_export_features = features
	_export_is_debug = is_debug
	_export_output_path = path
	_export_mode = classify_export_mode(features, is_debug, path)

	if _export_mode == "idle":
		return

	if _export_mode == "windows-hardened":
		_begin_windows_hardened_export()
		return

	# 非 Windows 加固模式（Web / Android / macOS / Linux / iOS / Debug）：
	# 1. 自动同步最新 TS 编译产物（Web 除外，Web 由 H5/小游戏打包器裁剪构建）
	var auto_bundle := true
	if ProjectSettings.has_setting("godottsx/export/auto_bundle_on_export"):
		auto_bundle = bool(ProjectSettings.get_setting("godottsx/export/auto_bundle_on_export"))
	if auto_bundle and _export_mode == "native-clean" and _cli_runner.is_valid():
		var bundle_args: Array = ["bundle", "--release"] if not is_debug else ["bundle", "--sourcemap"]
		var bundle_res: Variant = _cli_runner.call(bundle_args)
		if bundle_res is Dictionary and not bool((bundle_res as Dictionary).get("ok", true)):
			push_warning("[GodotTSX Export] 导出前自动 TS 构建返回异常：" + JSON.stringify(bundle_res))

	# bundle/.gdignore 避免 Godot 编辑器后台把编译产物 .js 误扫为 @gdclass 脚本；
	# 非加密原生导出（macOS / Linux / Android / iOS / Debug）时由导出插件主动注入 res://bundle/ 运行时产物。
	if _export_mode == "native-clean":
		var injected_count := _inject_ignored_bundle_files(is_debug)
		if injected_count > 0:
			print("[GodotTSX Export] 已为原生导出自动打包 %d 个 res://bundle/ 运行时产物。" % injected_count)

	_active = true
	print("[GodotTSX Export] 已启用全平台导出纯净过滤（mode=%s, target=%s, debug=%s）。" % [_export_mode, _detect_target_runtime_platform(features), str(is_debug)])


func _inject_ignored_bundle_files(is_debug: bool) -> int:
	var project_dir := ProjectSettings.globalize_path("res://")
	var bundle_abs := project_dir.path_join("bundle")
	if not DirAccess.dir_exists_absolute(bundle_abs) or not FileAccess.file_exists(bundle_abs.path_join(".gdignore")):
		return 0
	var count := 0
	var stack: Array[String] = [""]
	while not stack.is_empty():
		var rel_dir: String = stack.pop_back()
		var abs_dir := bundle_abs if rel_dir.is_empty() else bundle_abs.path_join(rel_dir)
		var dir := DirAccess.open(abs_dir)
		if dir == null:
			continue
		dir.list_dir_begin()
		while true:
			var entry := dir.get_next()
			if entry.is_empty():
				break
			if entry == "." or entry == "..":
				continue
			var rel_child := entry if rel_dir.is_empty() else rel_dir + "/" + entry
			if dir.current_is_dir():
				stack.push_back(rel_child)
			else:
				if entry.begins_with(".") or entry.ends_with(".ts") or entry.ends_with(".jse"):
					continue
				if entry.ends_with(".map") and not is_debug:
					continue
				var res_path := "res://bundle/" + rel_child
				var bytes := FileAccess.get_file_as_bytes(abs_dir.path_join(entry))
				add_file(res_path, bytes, false)
				count += 1
		dir.list_dir_end()
	return count


func _begin_windows_hardened_export() -> void:
	if not _cli_runner.is_valid():
		push_error("[GodotTSX Security] CLI 执行器未就绪，已中止未加密的 Windows 正式导出。")
		return

	var project_dir := ProjectSettings.globalize_path("res://")
	_temp_dir = project_dir.path_join(".godottsx/editor-export-" + str(Time.get_ticks_usec()))
	DirAccess.make_dir_recursive_absolute(_temp_dir)
	_temp_jse_path = _temp_dir.path_join("godottsx.bundle.jse")
	_temp_dll_path = _temp_dir.path_join("godottsx_runtime.dll")
	_temp_aot_dll_path = ""

	var res: Dictionary = _cli_runner.call([
		"protect-bundle",
		"--out-jse", _temp_jse_path,
		"--out-dll", _temp_dll_path,
		"--legacy-gdext-export",
		"--godot", OS.get_executable_path()
	])
	if not bool(res.get("ok", false)) or not FileAccess.file_exists(_temp_jse_path) or not FileAccess.file_exists(_temp_dll_path):
		_cleanup_temp_files()
		push_error("[GodotTSX Security] V8 字节码加密打包失败：" + JSON.stringify(res))
		return

	var jse_bytes := FileAccess.get_file_as_bytes(_temp_jse_path)
	if jse_bytes.is_empty():
		_cleanup_temp_files()
		push_error("[GodotTSX Security] 生成的 godottsx.bundle.jse 为空。")
		return

	# Stage the key-stamped shipping DLL at windows/release/godottsx_runtime.dll so Godot's
	# native GDExtension shared-object copier (and optional Authenticode signer) exports it directly.
	var rel_dll := project_dir.path_join("addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll")
	if FileAccess.file_exists(rel_dll):
		_project_release_dll_path = rel_dll
		_backup_release_dll_path = _temp_dir.path_join("backup_dev_release_runtime.dll")
		DirAccess.copy_absolute(_project_release_dll_path, _backup_release_dll_path)
		DirAccess.copy_absolute(_temp_dll_path, _project_release_dll_path)
	else:
		DirAccess.make_dir_recursive_absolute(rel_dll.get_base_dir())
		_project_release_dll_path = rel_dll
		_backup_release_dll_path = ""
		DirAccess.copy_absolute(_temp_dll_path, _project_release_dll_path)

	if not _export_output_path.is_empty():
		var out_dir := ProjectSettings.globalize_path(_export_output_path).get_base_dir()
		if not out_dir.is_empty() and FileAccess.file_exists(out_dir.path_join("godottsx_aot.dll")):
			DirAccess.remove_absolute(out_dir.path_join("godottsx_aot.dll"))

	add_file("res://bundle/godottsx.bundle.jse", jse_bytes, false)
	_active = true
	print("[GodotTSX Security] 已生成 V8 无源码字节码 + AST平坦化 + 纯内存加密AOT容器 godottsx.bundle.jse (%d bytes)。" % jse_bytes.size())


func _export_file(path: String, _type: String, features: PackedStringArray) -> void:
	if not _active:
		return

	if _export_mode == "windows-hardened":
		if (
			path.begins_with("res://bundle/") or
			path.begins_with("res://native-js/") or
			path.ends_with(".js.uid") or
			_is_universal_dev_or_secret_file(path)
		):
			_skipped_file_count += 1
			skip()
			return

		if path.ends_with(".js") or path.ends_with(".aot.ts"):
			_skipped_file_count += 1
			skip()
			return

		if path.ends_with(".ts"):
			skip()
			add_file(path, STUB_BYTES_UTF8.to_utf8_buffer(), false)
			return

		if path.ends_with(".tscn"):
			var raw_text := FileAccess.get_file_as_string(path)
			if not raw_text.is_empty():
				raw_text = raw_text.replace('type="GodotTSXRuntime"', 'type="GdNativeCoreNode"')
				raw_text = raw_text.replace('name="GodotTSXRuntime"', 'name="GdNativeCoreNode"')
				raw_text = raw_text.replace('parent="GodotTSXRuntime"', 'parent="GdNativeCoreNode"')
				raw_text = raw_text.replace('parent="GodotTSXRuntime/', 'parent="GdNativeCoreNode/')
				skip()
				add_file(path, raw_text.to_utf8_buffer(), false)
				return
		return

	# 全平台通用导出防泄漏（Web / macOS / Linux / Android / iOS / Debug）
	var eff_features := features if not features.is_empty() else _export_features
	if should_skip_export_file(path, eff_features, _export_is_debug):
		_skipped_file_count += 1
		skip()
		return


func _export_end() -> void:
	if _active and _skipped_file_count > 0:
		print("[GodotTSX Export] 本次导出已自动过滤 %d 个开发期/跨平台冗余与敏感文件。" % _skipped_file_count)
	_active = false
	_export_mode = "idle"
	# Defer restoration until after EditorExportPlatform finishes copying GDExtension shared objects
	call_deferred("restore_release_dll_if_needed")


func restore_release_dll_if_needed() -> void:
	if not _project_release_dll_path.is_empty():
		if not _backup_release_dll_path.is_empty() and FileAccess.file_exists(_backup_release_dll_path):
			DirAccess.copy_absolute(_backup_release_dll_path, _project_release_dll_path)
	_project_release_dll_path = ""
	_backup_release_dll_path = ""
	_cleanup_temp_files()


func _cleanup_temp_files() -> void:
	if not _backup_release_dll_path.is_empty() and FileAccess.file_exists(_backup_release_dll_path):
		DirAccess.remove_absolute(_backup_release_dll_path)
	if not _temp_jse_path.is_empty() and FileAccess.file_exists(_temp_jse_path):
		DirAccess.remove_absolute(_temp_jse_path)
	if not _temp_dll_path.is_empty() and FileAccess.file_exists(_temp_dll_path):
		DirAccess.remove_absolute(_temp_dll_path)
	if not _temp_aot_dll_path.is_empty() and FileAccess.file_exists(_temp_aot_dll_path):
		DirAccess.remove_absolute(_temp_aot_dll_path)
	if not _temp_dir.is_empty() and DirAccess.dir_exists_absolute(_temp_dir):
		DirAccess.remove_absolute(_temp_dir)
	_backup_release_dll_path = ""
	_temp_jse_path = ""
	_temp_dll_path = ""
	_temp_aot_dll_path = ""
	_temp_dir = ""
