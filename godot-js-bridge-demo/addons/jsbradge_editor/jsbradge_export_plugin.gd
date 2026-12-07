@tool
extends EditorExportPlugin


const STUB_BYTES_UTF8 := "GDR_SC01\n"

var _cli_runner: Callable
var _active := false
var _export_output_path := ""
var _temp_dir := ""
var _temp_jse_path := ""
var _temp_dll_path := ""
var _temp_aot_dll_path := ""
var _project_release_dll_path := ""
var _backup_release_dll_path := ""


func set_cli_runner(cb: Callable) -> void:
	_cli_runner = cb


func _get_name() -> String:
	return "JsBradgeProtectedWindowsExporter"


func _export_begin(features: PackedStringArray, is_debug: bool, path: String, _flags: int) -> void:
	restore_release_dll_if_needed()
	_active = false
	_export_output_path = path

	if is_debug:
		return
	if not features.has("windows"):
		return
	if path.replace("\\", "/").find("windows-embedded-js/") >= 0:
		return

	var protect_enabled := true
	if ProjectSettings.has_setting("jsbradge/security/protect_windows_release"):
		protect_enabled = bool(ProjectSettings.get_setting("jsbradge/security/protect_windows_release"))
	if not protect_enabled:
		return

	if not _cli_runner.is_valid():
		push_error("[JsBradge Security] CLI 执行器未就绪，已中止未加密的 Windows 正式导出。")
		return

	var project_dir := ProjectSettings.globalize_path("res://")
	_temp_dir = project_dir.path_join(".jsbradge/editor-export-" + str(Time.get_ticks_usec()))
	DirAccess.make_dir_recursive_absolute(_temp_dir)
	_temp_jse_path = _temp_dir.path_join("jsbradge.bundle.jse")
	_temp_dll_path = _temp_dir.path_join("jsbradge_runtime.dll")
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
		push_error("[JsBradge Security] V8 字节码加密打包失败：" + JSON.stringify(res))
		return

	var jse_bytes := FileAccess.get_file_as_bytes(_temp_jse_path)
	if jse_bytes.is_empty():
		_cleanup_temp_files()
		push_error("[JsBradge Security] 生成的 jsbradge.bundle.jse 为空。")
		return

	# Stage the key-stamped shipping DLL at windows/release/jsbradge_runtime.dll so Godot's
	# native GDExtension shared-object copier (and optional Authenticode signer) exports it directly.
	var rel_dll := project_dir.path_join("addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll")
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
		if not out_dir.is_empty() and FileAccess.file_exists(out_dir.path_join("jsbradge_aot.dll")):
			DirAccess.remove_absolute(out_dir.path_join("jsbradge_aot.dll"))

	add_file("res://bundle/jsbradge.bundle.jse", jse_bytes, false)
	_active = true
	print("[JsBradge Security] 已生成 V8 无源码字节码 + AST平坦化 + 纯内存加密AOT容器 jsbradge.bundle.jse (%d bytes)。" % jse_bytes.size())


func _export_file(path: String, _type: String, _features: PackedStringArray) -> void:
	if not _active:
		return

	if (
		path.begins_with("res://bundle/") or
		path.begins_with("res://libs/") or
		path.begins_with("res://native-js/") or
		path.begins_with("res://tests/") or
		path.begins_with("res://addons/jsbradge_editor/") or
		path.begins_with("res://.jsbradge/") or
		path.ends_with(".map") or
		path.ends_with(".d.ts") or
		path.ends_with(".key") or
		path.ends_with(".js.uid") or
		path.ends_with(".ts.uid") or
		path.ends_with(".aot.ts.uid") or
		path.ends_with(".provenance.json") or
		path in [
			"res://README.md",
			"res://package.json",
			"res://package-lock.json",
			"res://tsconfig.json",
			"res://jsbradge.trim.json",
			"res://jsbradge.project.json",
			"res://jsbradge.minigame.json",
			"res://custom.py",
			"res://extension_api.json",
			"res://addons/jsbradge_runtime/native-runtime-selection.json"
		]
	):
		skip()
		return

	if path.ends_with(".js"):
		skip()
		return

	if path.ends_with(".aot.ts"):
		skip()
		return

	if path.ends_with(".ts"):
		skip()
		add_file(path, STUB_BYTES_UTF8.to_utf8_buffer(), false)
		return

	if path.ends_with(".tscn"):
		var raw_text := FileAccess.get_file_as_string(path)
		if not raw_text.is_empty():
			raw_text = raw_text.replace('type="JsBradgeRuntime"', 'type="GdNativeCoreNode"')
			raw_text = raw_text.replace('name="JsBradgeRuntime"', 'name="GdNativeCoreNode"')
			raw_text = raw_text.replace('parent="JsBradgeRuntime"', 'parent="GdNativeCoreNode"')
			raw_text = raw_text.replace('parent="JsBradgeRuntime/', 'parent="GdNativeCoreNode/')
			skip()
			add_file(path, raw_text.to_utf8_buffer(), false)
			return


func _export_end() -> void:
	_active = false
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
