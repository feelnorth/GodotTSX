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
const TS_LIFECYCLE_HOOKS := ["_ready", "_process", "_physics_process", "_input", "_exit_tree", "_notification"]
const TS_LEGACY_LIFECYCLE_HOOKS := ["start", "update", "physicsUpdate", "input", "dispose"]
const TS_RESERVED_METHOD_NAMES := [
	"constructor", "OnPropertyChanged", "OnReload",
	"if", "for", "while", "switch", "catch", "return", "function", "super",
]
const TS_REGEX_PREV_KEYWORDS := [
	"return", "case", "throw", "in", "of", "typeof", "void", "delete", "new", "else", "do", "yield", "await",
]
const TS_SCAN_SKIP_DIRS := [
	".godot", ".import", "build", "node_modules", ".git", ".vscode", ".tools", ".generated-checks", "export_templates",
]

var _cli_runner: Callable
var _active := false
var _export_mode := "idle" # "idle" | "windows-hardened" | "web-clean" | "native-clean"
var _export_features := PackedStringArray()
var _export_is_debug := false
var _export_output_path := ""
var _skipped_file_count := 0
var _stubbed_ts_count := 0
var _referenced_ts_paths: Dictionary = {}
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
	_stubbed_ts_count = 0
	_referenced_ts_paths.clear()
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

	# 正式导出（非 debug）：扫描导出场景、autoload 与运行时 load() 实际引用的 .ts 脚本，
	# 仅保留这些脚本的声明占位，其余未引用 .ts 不打入资源包。
	if not is_debug and (_export_mode == "web-clean" or _export_mode == "native-clean"):
		_referenced_ts_paths = _collect_referenced_ts_paths(features, is_debug)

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

	# 非加固正式导出（web-clean / native-clean 且非 debug）：
	# 场景/autoload/load() 实际引用的 .ts 替换为只含运行时声明的占位，其余未引用 .ts 不放进资源包。
	if not _export_is_debug and (_export_mode == "web-clean" or _export_mode == "native-clean"):
		if path.ends_with(".ts") and not path.ends_with(".d.ts") and not path.ends_with(".aot.ts"):
			var norm_ts := _normalize_res_path(path)
			if not _referenced_ts_paths.has(norm_ts):
				_skipped_file_count += 1
				skip()
				return
			var raw_ts := FileAccess.get_file_as_string(path)
			var stub_ts := build_declaration_only_ts_stub(raw_ts)
			_stubbed_ts_count += 1
			skip()
			add_file(path, stub_ts.to_utf8_buffer(), false)
			return


func _export_end() -> void:
	if _active and (_skipped_file_count > 0 or _stubbed_ts_count > 0):
		print("[GodotTSX Export] 本次导出已自动过滤 %d 个文件，并将 %d 个场景引用脚本替换为声明占位。" % [_skipped_file_count, _stubbed_ts_count])
	_active = false
	_export_mode = "idle"
	_referenced_ts_paths.clear()
	_stubbed_ts_count = 0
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


# ==============================================================================
# 正式导出 .ts 引用收集与声明占位生成（方案 A：运行时零改动）
# ==============================================================================

static func _normalize_res_path(raw_path: String) -> String:
	var p := raw_path.strip_edges().replace("\\", "/")
	if p.begins_with("res://"):
		var body := p.substr(6).simplify_path()
		while body.begins_with("/"):
			body = body.substr(1)
		return "res://" + body
	return p.simplify_path()


static func _parse_exclude_patterns(raw_filter: String) -> Array[String]:
	var patterns: Array[String] = []
	for item in raw_filter.split(",", false):
		var pat := item.strip_edges().replace("\\", "/")
		if pat.begins_with("res://"):
			pat = pat.substr(6)
		while pat.begins_with("/"):
			pat = pat.substr(1)
		if not pat.is_empty():
			patterns.append(pat)
	return patterns


static func _matches_export_glob(rel_path: String, pattern: String) -> bool:
	var norm_rel := rel_path.replace("\\", "/")
	if norm_rel.begins_with("res://"):
		norm_rel = norm_rel.substr(6)
	while norm_rel.begins_with("/"):
		norm_rel = norm_rel.substr(1)
	if pattern.ends_with("/**"):
		var prefix := pattern.substr(0, pattern.length() - 3)
		if norm_rel == prefix or norm_rel.begins_with(prefix + "/"):
			return true
	var collapsed := pattern.replace("/**/", "/*").replace("**", "*")
	if norm_rel.matchn(collapsed):
		return true
	if pattern.find("/") < 0 and norm_rel.get_file().matchn(collapsed):
		return true
	return false


static func _matches_exclude_filters(res_path: String, exclude_patterns: Array[String]) -> bool:
	for pat in exclude_patterns:
		if _matches_export_glob(res_path, pat):
			return true
	return false


func _is_resource_excluded_by_preset(res_path: String, preset: EditorExportPreset, exclude_patterns: Array[String], features: PackedStringArray, is_debug: bool) -> bool:
	if should_skip_export_file(res_path, features, is_debug):
		return true
	if _matches_exclude_filters(res_path, exclude_patterns):
		return true
	if preset != null:
		var filter_mode := preset.get_export_filter()
		if filter_mode == EditorExportPreset.EXCLUDE_SELECTED_RESOURCES and preset.has_export_file(res_path):
			return true
		if filter_mode == EditorExportPreset.EXPORT_CUSTOMIZED and preset.get_file_export_mode(res_path) == EditorExportPreset.MODE_FILE_REMOVE:
			return true
	return false


func _collect_referenced_ts_paths(features: PackedStringArray, is_debug: bool) -> Dictionary:
	var refs: Dictionary = {}
	var preset := get_export_preset()
	var exclude_patterns: Array[String] = []
	if preset != null:
		exclude_patterns = _parse_exclude_patterns(preset.get_exclude_filter())

	var project_dir := ProjectSettings.globalize_path("res://").replace("\\", "/")
	while project_dir.ends_with("/"):
		project_dir = project_dir.substr(0, project_dir.length() - 1)

	# 1. 收集本次导出覆盖的场景/资源文件（.tscn/.scn/.tres/.res）以及项目内非排除脚本文件
	var scene_queue: Array[String] = []
	var scene_queued: Dictionary = {}
	var code_files_to_scan: Array[String] = []

	var filter_mode := EditorExportPreset.EXPORT_ALL_RESOURCES
	if preset != null:
		filter_mode = preset.get_export_filter()

	var walk_stack: Array[String] = [""]
	while not walk_stack.is_empty():
		var rel_dir: String = walk_stack.pop_back()
		var abs_dir := project_dir if rel_dir.is_empty() else project_dir + "/" + rel_dir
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
			var res_child := "res://" + rel_child
			if dir.current_is_dir():
				if entry in TS_SCAN_SKIP_DIRS:
					continue
				if _is_universal_dev_or_secret_file(res_child + "/"):
					continue
				if _matches_exclude_filters(res_child + "/", exclude_patterns):
					continue
				walk_stack.push_back(rel_child)
			else:
				var lower_name := entry.to_lower()
				if lower_name.ends_with(".tscn") or lower_name.ends_with(".scn") or lower_name.ends_with(".tres") or lower_name.ends_with(".res"):
					if filter_mode == EditorExportPreset.EXPORT_SELECTED_SCENES or filter_mode == EditorExportPreset.EXPORT_SELECTED_RESOURCES:
						continue
					if not _is_resource_excluded_by_preset(res_child, preset, exclude_patterns, features, is_debug):
						var norm_scene := _normalize_res_path(res_child)
						if not scene_queued.has(norm_scene):
							scene_queued[norm_scene] = true
							scene_queue.append(norm_scene)
				elif (lower_name.ends_with(".ts") and not lower_name.ends_with(".d.ts") and not lower_name.ends_with(".aot.ts")) or lower_name.ends_with(".gd"):
					if not _is_universal_dev_or_secret_file(res_child) and not _matches_exclude_filters(res_child, exclude_patterns):
						code_files_to_scan.append(abs_dir + "/" + entry)
		dir.list_dir_end()

	if preset != null and (filter_mode == EditorExportPreset.EXPORT_SELECTED_SCENES or filter_mode == EditorExportPreset.EXPORT_SELECTED_RESOURCES):
		for selected in preset.get_files_to_export():
			var norm_sel := _normalize_res_path(String(selected))
			if norm_sel.ends_with(".ts") and not norm_sel.ends_with(".d.ts") and not norm_sel.ends_with(".aot.ts"):
				refs[norm_sel] = true
			elif not norm_sel.is_empty() and not scene_queued.has(norm_sel):
				scene_queued[norm_sel] = true
				scene_queue.append(norm_sel)
		var main_scene := _normalize_res_path(String(ProjectSettings.get_setting("application/run/main_scene", "")))
		if not main_scene.is_empty() and not scene_queued.has(main_scene):
			scene_queued[main_scene] = true
			scene_queue.append(main_scene)

	# 2. 对所有导出场景/资源递归展开依赖，收集 [ext_resource] 与 ResourceLoader.get_dependencies 引用的 .ts
	var ext_re := RegEx.new()
	ext_re.compile("\\[ext_resource[^\\]]*path=\"([^\"]+)\"[^\\]]*\\]")
	var queue_idx := 0
	while queue_idx < scene_queue.size():
		var cur_res := scene_queue[queue_idx]
		queue_idx += 1
		if not FileAccess.file_exists(cur_res):
			continue
		for raw_dep in ResourceLoader.get_dependencies(cur_res):
			var dep_str := String(raw_dep)
			if dep_str.find("::") >= 0:
				dep_str = dep_str.get_slice("::", dep_str.get_slice_count("::") - 1)
			var norm_dep := _normalize_res_path(dep_str)
			if norm_dep.ends_with(".ts") and not norm_dep.ends_with(".d.ts") and not norm_dep.ends_with(".aot.ts"):
				refs[norm_dep] = true
			elif norm_dep.ends_with(".tscn") or norm_dep.ends_with(".scn") or norm_dep.ends_with(".tres") or norm_dep.ends_with(".res"):
				if not scene_queued.has(norm_dep):
					scene_queued[norm_dep] = true
					scene_queue.append(norm_dep)

		if cur_res.ends_with(".tscn") or cur_res.ends_with(".tres"):
			var txt := FileAccess.get_file_as_string(cur_res)
			var cur_dir := cur_res.get_base_dir()
			for m in ext_re.search_all(txt):
				var p := m.get_string(1).strip_edges()
				if not p.begins_with("res://") and not p.begins_with("uid://"):
					p = cur_dir + "/" + p
				var norm_p := _normalize_res_path(p)
				if norm_p.ends_with(".ts") and not norm_p.ends_with(".d.ts") and not norm_p.ends_with(".aot.ts"):
					refs[norm_p] = true
				elif norm_p.ends_with(".tscn") or norm_p.ends_with(".scn") or norm_p.ends_with(".tres") or norm_p.ends_with(".res"):
					if not scene_queued.has(norm_p):
						scene_queued[norm_p] = true
						scene_queue.append(norm_p)

	# 3. 收集 project.godot [autoload] 中引用的 .ts
	for prop in ProjectSettings.get_property_list():
		var pname := String(prop.get("name", ""))
		if not pname.begins_with("autoload/"):
			continue
		var pval := String(ProjectSettings.get_setting(pname, "")).strip_edges()
		if pval.begins_with("*"):
			pval = pval.substr(1).strip_edges()
		var norm_auto := _normalize_res_path(pval)
		if norm_auto.ends_with(".ts") and not norm_auto.ends_with(".d.ts") and not norm_auto.ends_with(".aot.ts"):
			if FileAccess.file_exists(norm_auto):
				refs[norm_auto] = true

	# 4. 若 godottsx.minigame.json 配置了外部 resourceSourceDir，也扫描其中的 .ts 运行时 load() 引用
	if FileAccess.file_exists("res://godottsx.minigame.json"):
		var mg_parsed: Variant = JSON.parse_string(FileAccess.get_file_as_string("res://godottsx.minigame.json"))
		if mg_parsed is Dictionary:
			var res_src_dir := String((mg_parsed as Dictionary).get("resourceSourceDir", "")).strip_edges()
			if not res_src_dir.is_empty():
				var abs_src_dir := (project_dir + "/" + res_src_dir).simplify_path()
				if DirAccess.dir_exists_absolute(abs_src_dir):
					var ext_stack: Array[String] = [abs_src_dir]
					while not ext_stack.is_empty():
						var dpath: String = ext_stack.pop_back()
						var d := DirAccess.open(dpath)
						if d == null:
							continue
						d.list_dir_begin()
						while true:
							var ent := d.get_next()
							if ent.is_empty():
								break
							if ent == "." or ent == "..":
								continue
							var child_abs := dpath + "/" + ent
							if d.current_is_dir():
								if ent in TS_SCAN_SKIP_DIRS or ent == ".godottsx" or ent == "dist":
									continue
								ext_stack.push_back(child_abs)
							elif ent.ends_with(".ts") and not ent.ends_with(".d.ts") and not ent.ends_with(".aot.ts"):
								code_files_to_scan.append(child_abs)
						d.list_dir_end()

	# 5. 扫描非排除 .ts / .gd 中的运行时 load() / ResourceLoader.load() / preload() 目标 .ts
	for code_abs in code_files_to_scan:
		if not FileAccess.file_exists(code_abs):
			continue
		var code_raw := FileAccess.get_file_as_string(code_abs)
		if code_raw.find(".ts") < 0:
			continue
		var clean_code := _strip_gd_comments(code_raw) if code_abs.ends_with(".gd") else _strip_ts_comments(code_raw)
		for loaded_ts in _extract_runtime_loaded_ts_paths(clean_code):
			if FileAccess.file_exists(loaded_ts):
				refs[loaded_ts] = true

	# 6. 可选工程级显式保留列表（用于动态拼接路径的逃生舱口）
	if ProjectSettings.has_setting("godottsx/export/keep_ts_stub_paths"):
		var extra_paths: Variant = ProjectSettings.get_setting("godottsx/export/keep_ts_stub_paths")
		if extra_paths is PackedStringArray or extra_paths is Array:
			for ep in extra_paths:
				var norm_ep := _normalize_res_path(String(ep))
				if norm_ep.ends_with(".ts") and not norm_ep.ends_with(".d.ts") and not norm_ep.ends_with(".aot.ts"):
					if FileAccess.file_exists(norm_ep):
						refs[norm_ep] = true

	return refs


static func _strip_gd_comments(source: String) -> String:
	var out := PackedStringArray()
	var n := source.length()
	var i := 0
	var quote := 0
	while i < n:
		var ch := source.unicode_at(i)
		if quote != 0:
			out.append(source.substr(i, 1))
			if ch == 92 and i + 1 < n: # '\\'
				i += 1
				out.append(source.substr(i, 1))
			elif ch == quote:
				quote = 0
			i += 1
			continue
		if ch == 34 or ch == 39: # '"' or '\''
			quote = ch
			out.append(source.substr(i, 1))
			i += 1
			continue
		if ch == 35: # '#'
			while i < n and source.unicode_at(i) != 10:
				i += 1
			continue
		out.append(source.substr(i, 1))
		i += 1
	return "".join(out)


static func _extract_runtime_loaded_ts_paths(clean_code: String) -> Array[String]:
	var found: Array[String] = []
	var seen: Dictionary = {}
	var direct_re := RegEx.new()
	direct_re.compile("(?:\\bResourceLoader\\s*\\.\\s*load(?:_threaded_request)?|\\b(?:pre)?load)\\s*\\(\\s*[\"'](res://[^\"'\\s]+\\.ts)[\"']")
	for m in direct_re.search_all(clean_code):
		var norm := _normalize_res_path(m.get_string(1))
		if not norm.ends_with(".d.ts") and not norm.ends_with(".aot.ts") and not seen.has(norm):
			seen[norm] = true
			found.append(norm)

	# 若文件调用了 load/preload/ResourceLoader，也收集其中的间接常量字符串 "res://...ts"
	var has_loader_call := clean_code.find("ResourceLoader") >= 0 or clean_code.find("load(") >= 0 or clean_code.find("preload(") >= 0
	if has_loader_call:
		var literal_re := RegEx.new()
		literal_re.compile("[\"'](res://[^\"'\\r\\n\\s]+\\.ts)[\"']")
		for m in literal_re.search_all(clean_code):
			var norm := _normalize_res_path(m.get_string(1))
			if not norm.ends_with(".d.ts") and not norm.ends_with(".aot.ts") and not seen.has(norm):
				seen[norm] = true
				found.append(norm)
	return found


static func _is_ident_start_code(ch: int) -> bool:
	return (ch >= 65 and ch <= 90) or (ch >= 97 and ch <= 122) or ch == 95


static func _is_ident_char_code(ch: int) -> bool:
	return _is_ident_start_code(ch) or (ch >= 48 and ch <= 57)


static func _is_valid_ts_ident(value: String) -> bool:
	if value.is_empty() or not _is_ident_start_code(value.unicode_at(0)):
		return false
	for i in range(1, value.length()):
		if not _is_ident_char_code(value.unicode_at(i)):
			return false
	return true


static func _extract_first_ident_after(text: String, start_idx: int) -> String:
	var i := start_idx
	var n := text.length()
	while i < n:
		var ch := text.unicode_at(i)
		if ch == 32 or ch == 9 or ch == 13 or ch == 10:
			i += 1
		else:
			break
	if i >= n or not _is_ident_start_code(text.unicode_at(i)):
		return ""
	var begin := i
	while i < n and _is_ident_char_code(text.unicode_at(i)):
		i += 1
	return text.substr(begin, i - begin)


static func _unquote_ts_string(raw: String) -> String:
	var s := raw.strip_edges()
	if s.length() >= 2:
		var q := s.unicode_at(0)
		if (q == 34 or q == 39 or q == 96) and s.unicode_at(s.length() - 1) == q:
			return s.substr(1, s.length() - 2)
	return s


static func _split_top_level_csv(raw: String) -> PackedStringArray:
	var parts := PackedStringArray()
	var current := ""
	var paren_depth := 0
	var brace_depth := 0
	var bracket_depth := 0
	var quote := 0
	var i := 0
	var n := raw.length()
	while i < n:
		var ch := raw.unicode_at(i)
		if quote != 0:
			current += raw.substr(i, 1)
			if ch == 92 and i + 1 < n:
				i += 1
				current += raw.substr(i, 1)
			elif ch == quote:
				quote = 0
			i += 1
			continue
		if ch == 34 or ch == 39 or ch == 96:
			quote = ch
			current += raw.substr(i, 1)
			i += 1
			continue
		if ch == 40: # '('
			paren_depth += 1
		elif ch == 41 and paren_depth > 0: # ')'
			paren_depth -= 1
		elif ch == 123: # '{'
			brace_depth += 1
		elif ch == 125 and brace_depth > 0: # '}'
			brace_depth -= 1
		elif ch == 91: # '['
			bracket_depth += 1
		elif ch == 93 and bracket_depth > 0: # ']'
			bracket_depth -= 1

		if ch == 44 and paren_depth == 0 and brace_depth == 0 and bracket_depth == 0:
			parts.append(current.strip_edges())
			current = ""
		else:
			current += raw.substr(i, 1)
		i += 1
	var tail := current.strip_edges()
	if not tail.is_empty() or not parts.is_empty():
		parts.append(tail)
	return parts


static func _extract_object_field(obj_body: String, key: String) -> String:
	var key_pat_1 := key + ":"
	var idx := obj_body.find(key_pat_1)
	if idx < 0:
		var key_pat_2 := "\"" + key + "\":"
		idx = obj_body.find(key_pat_2)
		if idx >= 0:
			idx += key_pat_2.length()
	else:
		idx += key_pat_1.length()
	if idx < 0:
		return ""
	var pieces := _split_top_level_csv(obj_body.substr(idx))
	return pieces[0].strip_edges() if pieces.size() > 0 else ""


static func _has_object_field(obj_body: String, key: String) -> bool:
	return obj_body.find(key + ":") >= 0 or obj_body.find("\"" + key + "\":") >= 0


static func _can_start_regex_literal(prev_token_kind: String, prev_ident: String) -> bool:
	if prev_token_kind == "start" or prev_token_kind == "punct":
		return true
	if prev_token_kind == "ident" and prev_ident in TS_REGEX_PREV_KEYWORDS:
		return true
	return false


static func _strip_ts_comments(source: String) -> String:
	var out := PackedStringArray()
	var n := source.length()
	var i := 0
	var prev_kind := "start" # "start" | "punct" | "ident" | "value"
	var prev_ident := ""
	while i < n:
		var ch := source.unicode_at(i)
		var next := source.unicode_at(i + 1) if i + 1 < n else 0

		# 字符串与模板字面量原样保留
		if ch == 34 or ch == 39 or ch == 96:
			var q := ch
			out.append(source.substr(i, 1))
			i += 1
			while i < n:
				var c := source.unicode_at(i)
				out.append(source.substr(i, 1))
				if c == 92 and i + 1 < n:
					i += 1
					out.append(source.substr(i, 1))
				elif c == q:
					i += 1
					break
				i += 1
			prev_kind = "value"
			prev_ident = ""
			continue

		# 单行注释 //
		if ch == 47 and next == 47:
			i += 2
			while i < n and source.unicode_at(i) != 10:
				i += 1
			continue

		# 块注释 /* ... */（保留内部换行数量以维持行分隔）
		if ch == 47 and next == 42:
			i += 2
			var saw_newline := false
			while i < n:
				var c := source.unicode_at(i)
				var cn := source.unicode_at(i + 1) if i + 1 < n else 0
				if c == 10:
					out.append("\n")
					saw_newline = true
				elif c == 42 and cn == 47:
					i += 2
					break
				i += 1
			if not saw_newline:
				out.append(" ")
			continue

		# 正则字面量 /.../flags
		if ch == 47 and _can_start_regex_literal(prev_kind, prev_ident):
			out.append("/")
			i += 1
			var in_class := false
			while i < n:
				var c := source.unicode_at(i)
				out.append(source.substr(i, 1))
				if c == 92 and i + 1 < n:
					i += 1
					out.append(source.substr(i, 1))
				elif c == 91: # '['
					in_class = true
				elif c == 93: # ']'
					in_class = false
				elif c == 47 and not in_class:
					i += 1
					break
				elif c == 10:
					i += 1
					break
				i += 1
			while i < n and _is_ident_char_code(source.unicode_at(i)):
				out.append(source.substr(i, 1))
				i += 1
			prev_kind = "value"
			prev_ident = ""
			continue

		if ch == 32 or ch == 9 or ch == 13 or ch == 10:
			out.append(source.substr(i, 1))
			i += 1
			continue

		if _is_ident_start_code(ch):
			var start := i
			while i < n and _is_ident_char_code(source.unicode_at(i)):
				i += 1
			var ident := source.substr(start, i - start)
			out.append(ident)
			prev_kind = "ident"
			prev_ident = ident
			continue

		if ch >= 48 and ch <= 57:
			var start_num := i
			while i < n and (_is_ident_char_code(source.unicode_at(i)) or source.unicode_at(i) == 46):
				i += 1
			out.append(source.substr(start_num, i - start_num))
			prev_kind = "value"
			prev_ident = ""
			continue

		out.append(source.substr(i, 1))
		if ch == 41 or ch == 93 or ch == 125: # ')', ']', '}'
			prev_kind = "value"
		else:
			prev_kind = "punct"
		prev_ident = ""
		i += 1
	return "".join(out)


static func _collapse_ws_preserving_strings(raw: String) -> String:
	var out := PackedStringArray()
	var n := raw.length()
	var i := 0
	var quote := 0
	var pending_space := false
	while i < n:
		var ch := raw.unicode_at(i)
		if quote != 0:
			out.append(raw.substr(i, 1))
			if ch == 92 and i + 1 < n:
				i += 1
				out.append(raw.substr(i, 1))
			elif ch == quote:
				quote = 0
			i += 1
			continue
		if ch == 32 or ch == 9 or ch == 13 or ch == 10:
			if out.size() > 0:
				pending_space = true
			i += 1
			continue
		if pending_space:
			out.append(" ")
			pending_space = false
		if ch == 34 or ch == 39 or ch == 96:
			quote = ch
		out.append(raw.substr(i, 1))
		i += 1
	return "".join(out).strip_edges()


static func _extract_balanced_gdclass_args(source: String) -> String:
	var idx := source.find("@gdclass")
	if idx < 0:
		return ""
	var lp := idx + 8
	var n := source.length()
	while lp < n:
		var c := source.unicode_at(lp)
		if c == 32 or c == 9 or c == 13 or c == 10:
			lp += 1
		else:
			break
	if lp >= n or source.unicode_at(lp) != 40: # '('
		return ""
	var depth := 0
	var quote := 0
	var c := lp
	while c < n:
		var ch := source.unicode_at(c)
		if quote != 0:
			if ch == 92:
				c += 2
				continue
			elif ch == quote:
				quote = 0
			c += 1
			continue
		if ch == 34 or ch == 39 or ch == 96:
			quote = ch
		elif ch == 40:
			depth += 1
		elif ch == 41:
			depth -= 1
			if depth == 0:
				return source.substr(lp + 1, c - lp - 1).strip_edges()
		c += 1
	return ""


static func _extract_export_class_name(lines: PackedStringArray) -> String:
	for raw_line in lines:
		var trimmed := raw_line.strip_edges()
		var idx := trimmed.find("export default class ")
		if idx >= 0:
			var id := _extract_first_ident_after(trimmed, idx + 21)
			if _is_valid_ts_ident(id):
				return id
		idx = trimmed.find("export class ")
		if idx >= 0:
			var id2 := _extract_first_ident_after(trimmed, idx + 13)
			if _is_valid_ts_ident(id2):
				return id2
	return ""


static func _source_contains_method(lines: PackedStringArray, method: String) -> bool:
	for raw_line in lines:
		var trimmed := raw_line.strip_edges()
		if (
			trimmed.begins_with(method + "(") or trimmed.begins_with(method + " (") or
			trimmed.begins_with("async " + method + "(") or trimmed.begins_with("async " + method + " (") or
			trimmed.begins_with("public " + method + "(") or trimmed.begins_with("override " + method + "(")
		):
			return true
	return false


static func _extract_decorator_paren(line: String, prefix_len: int) -> Dictionary:
	var lp := line.find("(")
	if lp < 0:
		return {"has_paren": false, "arg_body": "", "rest": line.substr(prefix_len).strip_edges()}
	var depth := 0
	var rp := -1
	var quote := 0
	var c := lp
	var n := line.length()
	while c < n:
		var ch := line.unicode_at(c)
		if quote != 0:
			if ch == 92:
				c += 2
				continue
			elif ch == quote:
				quote = 0
			c += 1
			continue
		if ch == 34 or ch == 39 or ch == 96:
			quote = ch
		elif ch == 40:
			depth += 1
		elif ch == 41:
			depth -= 1
			if depth == 0:
				rp = c
				break
		c += 1
	if rp > lp:
		return {
			"has_paren": true,
			"arg_body": line.substr(lp + 1, rp - lp - 1).strip_edges(),
			"rest": line.substr(rp + 1).strip_edges(),
		}
	return {"has_paren": false, "arg_body": "", "rest": ""}


static func _strip_prop_modifiers(decl: String) -> String:
	var d := decl.strip_edges()
	if d.begins_with("public "):
		d = d.substr(7).strip_edges()
	elif d.begins_with("private "):
		d = d.substr(8).strip_edges()
	elif d.begins_with("protected "):
		d = d.substr(10).strip_edges()
	if d.begins_with("readonly "):
		d = d.substr(9).strip_edges()
	return d


static func _advance_line_braces(raw_line: String, brace_depth: int, seen_class_open: bool) -> Dictionary:
	var trimmed := raw_line.strip_edges()
	var n := raw_line.length()
	var i := 0
	var prev_kind := "start"
	var prev_ident := ""
	while i < n:
		var ch := raw_line.unicode_at(i)
		if ch == 34 or ch == 39 or ch == 96:
			var q := ch
			i += 1
			while i < n:
				var c := raw_line.unicode_at(i)
				if c == 92 and i + 1 < n:
					i += 2
					continue
				if c == q:
					i += 1
					break
				i += 1
			prev_kind = "value"
			prev_ident = ""
			continue
		if ch == 47 and _can_start_regex_literal(prev_kind, prev_ident):
			i += 1
			var in_class := false
			while i < n:
				var c := raw_line.unicode_at(i)
				if c == 92 and i + 1 < n:
					i += 2
					continue
				if c == 91:
					in_class = true
				elif c == 93:
					in_class = false
				elif c == 47 and not in_class:
					i += 1
					break
				i += 1
			while i < n and _is_ident_char_code(raw_line.unicode_at(i)):
				i += 1
			prev_kind = "value"
			prev_ident = ""
			continue
		if ch == 32 or ch == 9 or ch == 13:
			i += 1
			continue
		if _is_ident_start_code(ch):
			var s := i
			while i < n and _is_ident_char_code(raw_line.unicode_at(i)):
				i += 1
			prev_kind = "ident"
			prev_ident = raw_line.substr(s, i - s)
			continue
		if ch >= 48 and ch <= 57:
			while i < n and (_is_ident_char_code(raw_line.unicode_at(i)) or raw_line.unicode_at(i) == 46):
				i += 1
			prev_kind = "value"
			prev_ident = ""
			continue
		if ch == 123: # '{'
			brace_depth += 1
			if trimmed.find("class ") >= 0:
				seen_class_open = true
			prev_kind = "punct"
		elif ch == 125 and brace_depth > 0: # '}'
			brace_depth -= 1
			prev_kind = "value"
		elif ch == 41 or ch == 93:
			prev_kind = "value"
		else:
			prev_kind = "punct"
		prev_ident = ""
		i += 1
	return {"brace_depth": brace_depth, "seen_class_open": seen_class_open}


static func build_declaration_only_ts_stub(source: String) -> String:
	var clean := _strip_ts_comments(source)
	var lines := clean.split("\n")

	var gdclass_args := _extract_balanced_gdclass_args(clean)
	var resolved_class_name := ""
	var explicit_manifest := false
	if gdclass_args.begins_with("{") and gdclass_args.ends_with("}"):
		var inner := gdclass_args.substr(1, gdclass_args.length() - 2)
		if _has_object_field(inner, "name"):
			var explicit_name := _unquote_ts_string(_extract_object_field(inner, "name"))
			if _is_valid_ts_ident(explicit_name):
				resolved_class_name = explicit_name
		if _has_object_field(inner, "manifest"):
			var manifest_val := _unquote_ts_string(_extract_object_field(inner, "manifest"))
			explicit_manifest = not manifest_val.is_empty()
	elif not gdclass_args.is_empty():
		var cand := _unquote_ts_string(gdclass_args)
		if _is_valid_ts_ident(cand):
			resolved_class_name = cand

	if resolved_class_name.is_empty():
		resolved_class_name = _extract_export_class_name(lines)
	if resolved_class_name.is_empty() and gdclass_args.is_empty():
		return "\n"

	var has_gdtool := false
	for raw_line in lines:
		if raw_line.strip_edges().begins_with("@gdtool"):
			has_gdtool = true
			break

	# 提取 @gdexport 声明（保持与 parse_ts_decorator_exports / collect_source_member_lines 一致）
	var export_entries: Array[Dictionary] = []
	for i in range(lines.size()):
		var trimmed := lines[i].strip_edges()
		if not trimmed.begins_with("@gdexport"):
			continue
		var dec := _extract_decorator_paren(trimmed, 9)
		var decl := String(dec["rest"])
		if decl.is_empty() and i + 1 < lines.size():
			decl = lines[i + 1].strip_edges()
		decl = _strip_prop_modifiers(decl)
		var prop_name := _extract_first_ident_after(decl, 0)
		if not _is_valid_ts_ident(prop_name):
			continue
		var dec_line := "@gdexport(" + _collapse_ws_preserving_strings(String(dec["arg_body"])) + ")" if bool(dec["has_paren"]) else "@gdexport"
		var decl_line := _collapse_ws_preserving_strings(decl)
		if not decl_line.ends_with(";"):
			decl_line += ";"
		export_entries.append({"decorator": dec_line, "decl": decl_line})

	# 提取 @gdsignal 声明（保持与 parse_ts_decorator_signals 完全一致的声明顺序）
	var class_signal_lines: Array[String] = []
	var field_signal_entries: Array[Dictionary] = []
	var seen_signals: Dictionary = {}
	var signal_seen_class := false
	for i in range(lines.size()):
		var trimmed := lines[i].strip_edges()
		if not signal_seen_class and (trimmed.find("export class ") >= 0 or trimmed.find("export default class ") >= 0 or trimmed.begins_with("class ")):
			signal_seen_class = true
		if not trimmed.begins_with("@gdsignal"):
			continue
		var dec := _extract_decorator_paren(trimmed, 9)
		var arg_body := _collapse_ws_preserving_strings(String(dec["arg_body"]))
		var sig_name := ""
		if not arg_body.is_empty():
			var top_args := _split_top_level_csv(arg_body)
			if top_args.size() >= 1:
				var cand := _unquote_ts_string(top_args[0])
				if _is_valid_ts_ident(cand):
					sig_name = cand
		if not sig_name.is_empty():
			if not seen_signals.has(sig_name):
				seen_signals[sig_name] = true
				var sig_dec_line := "@gdsignal(" + arg_body + ")"
				if not signal_seen_class:
					class_signal_lines.append(sig_dec_line)
				else:
					field_signal_entries.append({"decorator": sig_dec_line, "decl": ""})
			continue
		var decl := String(dec["rest"])
		if decl.is_empty() and i + 1 < lines.size():
			decl = lines[i + 1].strip_edges()
		decl = _strip_prop_modifiers(decl)
		var prop_name := _extract_first_ident_after(decl, 0)
		if _is_valid_ts_ident(prop_name) and not seen_signals.has(prop_name):
			seen_signals[prop_name] = true
			var dec_line := "@gdsignal()" if bool(dec["has_paren"]) else "@gdsignal"
			field_signal_entries.append({"decorator": dec_line, "decl": prop_name + ";"})

	# 提取生命周期钩子空壳与公开自定义方法空壳（保持与 parse_ts_custom_methods 一致）
	var hook_names: Array[String] = []
	var seen_hooks: Dictionary = {}
	var custom_methods: Array[Dictionary] = []
	var seen_methods: Dictionary = {}

	var seen_class_open := false
	var brace_depth := 0
	for i in range(lines.size()):
		var raw := lines[i]
		var trimmed := raw.strip_edges()
		var depth_at_start := brace_depth
		var adv := _advance_line_braces(raw, brace_depth, seen_class_open)
		brace_depth = int(adv["brace_depth"])
		seen_class_open = bool(adv["seen_class_open"])

		if not seen_class_open or depth_at_start != 1:
			continue

		# 1. 生命周期钩子
		var decl_scan := trimmed
		while true:
			var sp := decl_scan.find(" ")
			if sp < 0:
				break
			var mod := decl_scan.substr(0, sp)
			if mod not in ["public", "protected", "private", "override", "async", "readonly"]:
				break
			decl_scan = decl_scan.substr(sp + 1).strip_edges()
		var hook_cand := _extract_first_ident_after(decl_scan, 0)
		if hook_cand in TS_LIFECYCLE_HOOKS and decl_scan.begins_with(hook_cand):
			var suffix := decl_scan.substr(hook_cand.length()).strip_edges()
			if suffix.begins_with("(") or (suffix.begins_with("=") and suffix.find("=>") >= 0):
				if not seen_hooks.has(hook_cand):
					seen_hooks[hook_cand] = true
					hook_names.append(hook_cand)

		# 2. 公开自定义方法
		if (
			trimmed.is_empty() or trimmed.begins_with("@") or
			trimmed.begins_with("private ") or trimmed.begins_with("protected ") or
			trimmed.begins_with("static ") or trimmed.begins_with("get ") or trimmed.begins_with("set ")
		):
			continue
		var rest := trimmed
		if rest.begins_with("public "):
			rest = rest.substr(7).strip_edges()
		if rest.begins_with("override "):
			rest = rest.substr(9).strip_edges()
		if rest.begins_with("async "):
			rest = rest.substr(6).strip_edges()

		var mname := _extract_first_ident_after(rest, 0)
		if not _is_valid_ts_ident(mname) or mname.begins_with("_") or seen_methods.has(mname):
			continue
		if mname in TS_LIFECYCLE_HOOKS or mname in TS_RESERVED_METHOD_NAMES:
			continue
		if explicit_manifest and mname in TS_LEGACY_LIFECYCLE_HOOKS:
			continue

		var pos := mname.length()
		while pos < rest.length() and (rest.unicode_at(pos) == 32 or rest.unicode_at(pos) == 9):
			pos += 1
		if pos < rest.length() and rest.unicode_at(pos) == 60: # '<'
			var gdepth := 0
			while pos < rest.length():
				var gc := rest.unicode_at(pos)
				if gc == 60:
					gdepth += 1
				elif gc == 62:
					gdepth -= 1
					if gdepth == 0:
						pos += 1
						break
				pos += 1
			while pos < rest.length() and (rest.unicode_at(pos) == 32 or rest.unicode_at(pos) == 9):
				pos += 1
		if pos >= rest.length() or rest.unicode_at(pos) != 40: # '('
			continue

		var pdepth := 0
		var rp := -1
		var pq := 0
		var scan_idx := pos
		var k := i
		while true:
			while scan_idx < rest.length():
				var pc := rest.unicode_at(scan_idx)
				if pq != 0:
					if pc == 92:
						scan_idx += 2
						continue
					elif pc == pq:
						pq = 0
					scan_idx += 1
					continue
				if pc == 34 or pc == 39 or pc == 96:
					pq = pc
				elif pc == 40:
					pdepth += 1
				elif pc == 41:
					pdepth -= 1
					if pdepth == 0:
						rp = scan_idx
						break
				scan_idx += 1
			if rp >= 0 or pdepth <= 0 or k + 1 >= lines.size() or k + 1 > i + 16:
				break
			k += 1
			var next_trim := lines[k].strip_edges()
			if next_trim.is_empty():
				continue
			scan_idx = rest.length()
			rest += " " + next_trim

		if rp < pos:
			continue
		var after_paren := rest.substr(rp + 1).strip_edges()
		if not after_paren.begins_with(":") and not after_paren.begins_with("{"):
			continue
		var params_inner := rest.substr(pos + 1, rp - pos - 1).strip_edges()
		var arg_count := 0
		if not params_inner.is_empty():
			for raw_param in _split_top_level_csv(params_inner):
				if not raw_param.strip_edges().is_empty():
					arg_count += 1
		seen_methods[mname] = true
		custom_methods.append({"name": mname, "arg_count": arg_count})

	# 旧版显式 manifest 兼容：保留 source_contains_method 识别到的旧式生命周期钩子空壳
	if explicit_manifest:
		for legacy_hook in TS_LEGACY_LIFECYCLE_HOOKS:
			if _source_contains_method(lines, legacy_hook) and not seen_hooks.has(legacy_hook):
				seen_hooks[legacy_hook] = true
				hook_names.append(legacy_hook)
		for std_hook in TS_LIFECYCLE_HOOKS:
			if _source_contains_method(lines, std_hook) and not seen_hooks.has(std_hook):
				seen_hooks[std_hook] = true
				hook_names.append(std_hook)

	# 组装纯声明占位文本（零 import、零注释、零方法体、零私有成员）
	var stub_lines := PackedStringArray()
	if not gdclass_args.is_empty():
		stub_lines.append("@gdclass(" + _collapse_ws_preserving_strings(gdclass_args) + ")")
	if has_gdtool:
		stub_lines.append("@gdtool")
	for csig in class_signal_lines:
		stub_lines.append(csig)
	stub_lines.append("export class " + resolved_class_name + " {")
	for exp_entry in export_entries:
		stub_lines.append("  " + String(exp_entry["decorator"]))
		stub_lines.append("  " + String(exp_entry["decl"]))
	for fsig_entry in field_signal_entries:
		stub_lines.append("  " + String(fsig_entry["decorator"]))
		var fsig_decl := String(fsig_entry["decl"])
		if not fsig_decl.is_empty():
			stub_lines.append("  " + fsig_decl)
	for hook_name in hook_names:
		stub_lines.append("  " + hook_name + "() {}")
	for cm in custom_methods:
		var m_args := PackedStringArray()
		for a_idx in range(int(cm["arg_count"])):
			m_args.append("a" + str(a_idx))
		stub_lines.append("  " + String(cm["name"]) + "(" + ", ".join(m_args) + ") {}")
	stub_lines.append("}")
	return "\n".join(stub_lines) + "\n"
