@tool
extends EditorPlugin


const I18n := preload("res://addons/godottsx_editor/godottsx_i18n.gd")
const ScriptsPanel := preload("res://addons/godottsx_editor/godottsx_scripts_panel.gd")
const DebuggerPanel := preload("res://addons/godottsx_editor/godottsx_debugger_panel.gd")
const TrimExportPanel := preload("res://addons/godottsx_editor/godottsx_trim_export_panel.gd")
const ToolsPanel := preload("res://addons/godottsx_editor/godottsx_tools_panel.gd")
const InstallerPanel := preload("res://addons/godottsx_editor/godottsx_installer_panel.gd")

var _studio_tabs: TabContainer
var _scripts_panel: Control
var _panel: Control
var _trim_panel: Control
var _tools_panel: Control
var _export_center_window: Window
var _export_center_panel: Control
var _installer_window: Window
var _installer_panel: Control
var _export_plugin: RefCounted
var _editor_runtime: Node
var _auto_rebuild_in_flight := false
var _ts_file_mtimes: Dictionary = {}
var _bg_watch_accum := 0.0
var _async_cli_next_id := 0
var _async_cli_callbacks: Dictionary = {}
var _registered_tool_menu_items: Array[String] = []


func _enter_tree() -> void:
	_studio_tabs = TabContainer.new()
	_studio_tabs.name = "GodotTSXStudioDock"
	_studio_tabs.custom_minimum_size = Vector2(480, 240)

	_scripts_panel = ScriptsPanel.new()
	_scripts_panel.name = "TsBuildPanel"
	_scripts_panel.call("set_editor_plugin", self)
	_scripts_panel.call("set_cli_runner", Callable(self, "_run_godottsx_cli"))
	_scripts_panel.call("set_async_cli_runner", Callable(self, "run_godottsx_cli_async"))
	_studio_tabs.add_child(_scripts_panel)
	_studio_tabs.set_tab_title(0, I18n.t("TS 构建与监听", "TS Build & Watch"))

	_panel = DebuggerPanel.new()
	_panel.name = "DebuggerPanel"
	_panel.call("set_editor_plugin", self)
	_studio_tabs.add_child(_panel)
	_studio_tabs.set_tab_title(1, I18n.t("源码与 CDP 调试", "Source & CDP Debugger"))

	_trim_panel = TrimExportPanel.new()
	_trim_panel.name = "TrimExportPanel"
	_trim_panel.call("set_cli_runner", Callable(self, "_run_godottsx_cli"))
	_trim_panel.call("set_async_cli_runner", Callable(self, "run_godottsx_cli_async"))
	_trim_panel.call("set_popout_callback", Callable(self, "open_build_export_center_window"))
	if _trim_panel.has_method("set_installer_callback"):
		_trim_panel.call("set_installer_callback", Callable(self, "open_installer_window"))
	_studio_tabs.add_child(_trim_panel)
	_studio_tabs.set_tab_title(2, I18n.t("构建与全平台发布", "Build & Export"))

	_tools_panel = ToolsPanel.new()
	_tools_panel.name = "ToolsPluginPanel"
	_tools_panel.call("set_cli_runner", Callable(self, "_run_godottsx_cli"))
	_tools_panel.call("set_async_cli_runner", Callable(self, "run_godottsx_cli_async"))
	_tools_panel.call("set_editor_runtime_getter", Callable(self, "ensure_editor_tool_runtime"))
	_studio_tabs.add_child(_tools_panel)
	_studio_tabs.set_tab_title(3, I18n.t("@tool 与插件", "@tool & Plugins"))

	add_control_to_bottom_panel(_studio_tabs, "GodotTSX Studio")

	if Engine.is_editor_hint():
		var settings_dirty := false
		if not ProjectSettings.has_setting("godottsx/debugger/auto_start_cdp"):
			ProjectSettings.set_setting("godottsx/debugger/auto_start_cdp", true)
			ProjectSettings.set_setting("godottsx/debugger/cdp_port", 9229)
			settings_dirty = true
		if not ProjectSettings.has_setting("godottsx/editor/hot_reload_on_save"):
			ProjectSettings.set_setting("godottsx/editor/hot_reload_on_save", true)
			settings_dirty = true
		if not ProjectSettings.has_setting("godottsx/security/protect_windows_release"):
			ProjectSettings.set_setting("godottsx/security/protect_windows_release", true)
			settings_dirty = true
		if settings_dirty:
			ProjectSettings.save()
		if ClassDB.class_exists("EditorExportPlugin") and ResourceLoader.exists("res://addons/godottsx_editor/godottsx_export_plugin.gd"):
			var exp_script: Script = load("res://addons/godottsx_editor/godottsx_export_plugin.gd")
			if exp_script != null:
				_export_plugin = exp_script.new()
				if _export_plugin != null:
					_export_plugin.call("set_cli_runner", Callable(self, "_run_godottsx_cli"))
					add_export_plugin(_export_plugin)
		set_process(true)
		ensure_vscode_launch_json()
		ensure_editor_tool_runtime()
		_ts_file_mtimes = _scan_ts_mtimes()
		var menu_specs := [
			[I18n.t("GodotTSX: 一键安装与环境向导 (Installer)...", "GodotTSX: One-Click Installer & Setup Wizard..."), Callable(self, "_menu_open_installer_window")],
			[I18n.t("GodotTSX: 打开构建与全平台发布中心...", "GodotTSX: Open Build & Multi-Platform Export Center..."), Callable(self, "_menu_open_export_center_window")],
			[I18n.t("GodotTSX: 打开 TS 构建与调试面板", "GodotTSX: Open TS Build & Debugger Panel"), Callable(self, "_menu_open_scripts_tab")],
			[I18n.t("GodotTSX: 后台重编 TS Bundle", "GodotTSX: Rebuild TS Bundle in Background"), Callable(self, "_menu_rebuild_bundle")],
			[I18n.t("GodotTSX: 生成 VS Code 调试配置 (9229)", "GodotTSX: Generate VS Code Debug Config (9229)"), Callable(self, "_menu_write_vscode_launch")],
			[I18n.t("GodotTSX: 运行引擎裁剪体检", "GodotTSX: Run Engine Trim Compatibility Scan"), Callable(self, "_menu_run_trim_scan")],
			[I18n.t("GodotTSX: 一键导出国内 13 大小游戏与快游戏", "GodotTSX: Export All 13 Mini-Game & Quick-Game Targets"), Callable(self, "_menu_export_all_minigames")],
			[I18n.t("GodotTSX: 一键生成 HarmonyOS NEXT 鸿蒙原生工程", "GodotTSX: Prepare HarmonyOS NEXT Project"), Callable(self, "_menu_prepare_ohos")]
		]
		_registered_tool_menu_items.clear()
		for spec in menu_specs:
			var label := String(spec[0])
			add_tool_menu_item(label, spec[1])
			_registered_tool_menu_items.append(label)
		var ei := get_editor_interface()
		if ei != null and ei.get_resource_filesystem() != null:
			var fs_sig := ei.get_resource_filesystem().filesystem_changed
			if not fs_sig.is_connected(Callable(self, "_on_filesystem_changed")):
				fs_sig.connect(Callable(self, "_on_filesystem_changed"))
		call_deferred("_check_first_run_installer_prompt")


func _exit_tree() -> void:
	if Engine.is_editor_hint():
		if _export_plugin != null:
			if _export_plugin.has_method("restore_release_dll_if_needed"):
				_export_plugin.call("restore_release_dll_if_needed")
			remove_export_plugin(_export_plugin)
			_export_plugin = null
		for label in _registered_tool_menu_items:
			remove_tool_menu_item(label)
		_registered_tool_menu_items.clear()
		var ei := get_editor_interface()
		if ei != null and ei.get_resource_filesystem() != null:
			var fs_sig := ei.get_resource_filesystem().filesystem_changed
			if fs_sig.is_connected(Callable(self, "_on_filesystem_changed")):
				fs_sig.disconnect(Callable(self, "_on_filesystem_changed"))

	if _editor_runtime != null:
		if _editor_runtime.has_method("dispose_runtime"):
			_editor_runtime.call("dispose_runtime")
		if _editor_runtime.get_parent() != null:
			_editor_runtime.get_parent().remove_child(_editor_runtime)
		_editor_runtime.queue_free()
		_editor_runtime = null

	if _export_center_window != null and is_instance_valid(_export_center_window):
		if _export_center_window.get_parent() != null:
			_export_center_window.get_parent().remove_child(_export_center_window)
		_export_center_window.queue_free()
	_export_center_window = null
	_export_center_panel = null

	if _installer_window != null and is_instance_valid(_installer_window):
		if _installer_window.get_parent() != null:
			_installer_window.get_parent().remove_child(_installer_window)
		_installer_window.queue_free()
	_installer_window = null
	_installer_panel = null

	if _studio_tabs != null:
		remove_control_from_bottom_panel(_studio_tabs)
		_studio_tabs.queue_free()
		_studio_tabs = null
	_scripts_panel = null
	_panel = null
	_trim_panel = null
	_tools_panel = null
	_ts_file_mtimes.clear()


func ensure_editor_tool_runtime() -> Node:
	if _editor_runtime != null and is_instance_valid(_editor_runtime):
		return _editor_runtime
	if not ClassDB.class_exists("GodotTSXRuntime"):
		return null
	var tree := get_tree()
	if tree == null or tree.root == null:
		return null
	var existing := tree.root.get_node_or_null(NodePath("GodotTSXEditorRuntime"))
	if existing != null:
		_editor_runtime = existing
		return _editor_runtime
	_editor_runtime = ClassDB.instantiate("GodotTSXRuntime")
	if _editor_runtime != null:
		_editor_runtime.name = "GodotTSXEditorRuntime"
		tree.root.add_child(_editor_runtime)
		if FileAccess.file_exists("res://bundle/godottsx.bundle.json"):
			_editor_runtime.call("initialize_runtime", {"requestedEngine": "v8"})
			_editor_runtime.call("load_bundle_manifest", {"manifestPath": "res://bundle/godottsx.bundle.json"})
	return _editor_runtime


static func resolve_cli_script_path() -> String:
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var hint_path := "res://addons/godottsx_editor/godottsx_cli_hint.json"
	if FileAccess.file_exists(hint_path):
		var hf := FileAccess.open(hint_path, FileAccess.READ)
		if hf != null:
			var parsed: Variant = JSON.parse_string(hf.get_as_text())
			if parsed is Dictionary:
				var hinted := String(parsed.get("cliPath", "")).strip_edges()
				if not hinted.is_empty() and FileAccess.file_exists(hinted):
					return hinted
	var candidates := [
		project_dir.path_join("libs/godottsx/cli/godottsx-cli.cjs"),
		project_dir.path_join("libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs"),
		project_dir.path_join("tools/godottsx-cli/godottsx-cli.cjs"),
		project_dir.get_base_dir().path_join("tools/godottsx-cli/godottsx-cli.cjs"),
		project_dir.path_join("../tools/godottsx-cli/godottsx-cli.cjs").simplify_path()
	]
	for cand in candidates:
		if FileAccess.file_exists(cand):
			return cand
	return ""


func _resolve_cli_script_path() -> String:
	return resolve_cli_script_path()


func _build_cli_exec_command(args: Array) -> Dictionary:
	var project_dir := ProjectSettings.globalize_path("res://")
	if args.size() >= 1 and String(args[0]) == "bundle":
		var pkg_path := project_dir.path_join("package.json")
		if FileAccess.file_exists(pkg_path):
			var pf := FileAccess.open(pkg_path, FileAccess.READ)
			if pf != null:
				var pkg: Variant = JSON.parse_string(pf.get_as_text())
				if pkg is Dictionary and pkg.get("scripts") is Dictionary and (pkg["scripts"] as Dictionary).has("build:godottsx"):
					if OS.get_name() == "Windows":
						return {
							"ok": true,
							"program": "cmd",
							"args": PackedStringArray(["/c", "npm", "run", "build:godottsx", "--prefix", project_dir])
						}
					return {
						"ok": true,
						"program": "npm",
						"args": PackedStringArray(["run", "build:godottsx", "--prefix", project_dir])
					}
	var cli_path := _resolve_cli_script_path()
	if cli_path.is_empty():
		return {"ok": false, "error": "godottsx_cli_not_found"}
	var full_args := PackedStringArray([cli_path])
	for a in args:
		full_args.append(String(a))
	full_args.append("--project")
	full_args.append(project_dir)
	return {"ok": true, "program": "node", "args": full_args}


func _parse_cli_output(exit_code: int, stdout_text: String) -> Dictionary:
	var trimmed := stdout_text.strip_edges()
	var parsed: Variant = JSON.parse_string(trimmed)
	if parsed is Dictionary:
		var dict: Dictionary = parsed
		dict["exitCode"] = exit_code
		return dict
	# 若 stderr/stdout 混入非 JSON 日志行，从末尾回溯提取最后一个顶层 JSON 对象
	var close_idx := trimmed.rfind("}")
	if close_idx >= 0:
		var search_pos := close_idx
		while search_pos >= 0:
			var open_idx := trimmed.rfind("\n{", search_pos)
			var candidate_start := open_idx + 1 if open_idx >= 0 else (0 if trimmed.begins_with("{") else -1)
			if candidate_start >= 0:
				var candidate := trimmed.substr(candidate_start, close_idx - candidate_start + 1)
				var sub_parsed: Variant = JSON.parse_string(candidate)
				if sub_parsed is Dictionary:
					var sub_dict: Dictionary = sub_parsed
					sub_dict["exitCode"] = exit_code
					return sub_dict
			if open_idx <= 0:
				break
			search_pos = open_idx - 1
	return {"ok": exit_code == 0, "exitCode": exit_code, "output": stdout_text}


func _execute_cli_spec(cmd_spec: Dictionary) -> Dictionary:
	if not bool(cmd_spec.get("ok", false)):
		return cmd_spec
	var output := []
	var exit_code := OS.execute(String(cmd_spec["program"]), PackedStringArray(cmd_spec["args"]), output, true)
	return _parse_cli_output(exit_code, "\n".join(output))


func _run_godottsx_cli(args: Array) -> Dictionary:
	return _execute_cli_spec(_build_cli_exec_command(args))


func run_godottsx_cli_async(args: Array, on_complete: Callable) -> bool:
	var cmd_spec := _build_cli_exec_command(args)
	if not bool(cmd_spec.get("ok", false)):
		if on_complete.is_valid():
			on_complete.call(cmd_spec)
		return false
	_async_cli_next_id += 1
	var job_id := _async_cli_next_id
	_async_cli_callbacks[job_id] = on_complete
	var program := String(cmd_spec["program"])
	var exec_args := PackedStringArray(cmd_spec["args"])
	WorkerThreadPool.add_task(Callable(self, "_worker_exec_cli_raw").bind(job_id, program, exec_args), false, "GodotTSXCLI")
	return true


func _worker_exec_cli_raw(job_id: int, program: String, exec_args: PackedStringArray) -> void:
	var output := []
	var exit_code := OS.execute(program, exec_args, output, true)
	var stdout_text := "\n".join(output)
	call_deferred("_on_async_cli_raw_finished", job_id, exit_code, stdout_text)


func _on_async_cli_raw_finished(job_id: int, exit_code: int, stdout_text: String) -> void:
	var on_complete: Variant = _async_cli_callbacks.get(job_id, null)
	_async_cli_callbacks.erase(job_id)
	if _studio_tabs == null:
		return
	var res := _parse_cli_output(exit_code, stdout_text)
	if on_complete is Callable and (on_complete as Callable).is_valid():
		(on_complete as Callable).call(res)


func open_build_export_center_window(initial_target: String = "") -> Window:
	if _export_center_window == null or not is_instance_valid(_export_center_window):
		_export_center_window = TrimExportPanel.create_standalone_export_window(
			TrimExportPanel,
			Callable(self, "_run_godottsx_cli"),
			Callable(self, "run_godottsx_cli_async"),
			initial_target
		)
		_export_center_window.close_requested.connect(_on_export_center_window_close_requested)
		_export_center_panel = _export_center_window.find_child("StandaloneTrimExportPanel", true, false) as Control
		if _export_center_panel != null and _export_center_panel.has_method("set_installer_callback"):
			_export_center_panel.call("set_installer_callback", Callable(self, "open_installer_window"))

		var host_parent: Node = null
		if Engine.is_editor_hint():
			var ei := get_editor_interface()
			if ei != null:
				host_parent = ei.get_base_control()
		if host_parent == null and get_tree() != null:
			host_parent = get_tree().root
		if host_parent != null:
			host_parent.add_child(_export_center_window)

	var sync_target := initial_target.strip_edges()
	if sync_target.is_empty() and _trim_panel != null:
		sync_target = String(_trim_panel.call("get_selected_target_id"))
	if not sync_target.is_empty() and _export_center_panel != null:
		_export_center_panel.call("select_target", sync_target)

	if _export_center_window.is_inside_tree():
		_export_center_window.popup_centered(Vector2i(1040, 680))
	return _export_center_window


func _on_export_center_window_close_requested() -> void:
	if _export_center_window != null and is_instance_valid(_export_center_window):
		_export_center_window.hide()


func open_installer_window() -> Window:
	if _installer_window == null or not is_instance_valid(_installer_window):
		_installer_window = InstallerPanel.create_standalone_installer_window(
			InstallerPanel,
			self,
			Callable(self, "_run_godottsx_cli"),
			Callable(self, "run_godottsx_cli_async")
		)
		_installer_window.close_requested.connect(_on_installer_window_close_requested)
		_installer_panel = _installer_window.find_child("GodotTSXInstallerPanel", true, false) as Control
		if _installer_panel != null and _installer_panel.has_method("set_status_refresh_callback"):
			_installer_panel.call("set_status_refresh_callback", Callable(self, "_on_installer_status_refreshed"))
		var host_parent: Node = null
		if Engine.is_editor_hint():
			var ei := get_editor_interface()
			if ei != null:
				host_parent = ei.get_base_control()
		if host_parent == null and get_tree() != null:
			host_parent = get_tree().root
		if host_parent != null:
			host_parent.add_child(_installer_window)
	if _installer_panel != null and _installer_panel.has_method("refresh_status"):
		_installer_panel.call("refresh_status")
	if _installer_window.is_inside_tree():
		_installer_window.popup_centered(Vector2i(860, 680))
		if _installer_panel != null and _installer_panel.has_method("scroll_to_top"):
			_installer_panel.call_deferred("scroll_to_top")
	return _installer_window


func _on_installer_window_close_requested() -> void:
	if _installer_window != null and is_instance_valid(_installer_window):
		_installer_window.hide()


func _on_installer_status_refreshed() -> void:
	_ts_file_mtimes = _scan_ts_mtimes()
	if _trim_panel != null and _trim_panel.has_method("refresh_runtime_module_banner"):
		_trim_panel.call("refresh_runtime_module_banner")
	if _export_center_panel != null and _export_center_panel.has_method("refresh_runtime_module_banner"):
		_export_center_panel.call("refresh_runtime_module_banner")


func _check_first_run_installer_prompt() -> void:
	if not Engine.is_editor_hint():
		return
	if DisplayServer.get_name() == "headless":
		return
	if not bool(ProjectSettings.get_setting("godottsx/installer/auto_prompt_on_missing", true)):
		return
	if not InstallerPanel.is_project_initialized_for_host():
		open_installer_window()


func _menu_open_installer_window() -> void:
	open_installer_window()


func _menu_open_export_center_window() -> void:
	open_build_export_center_window()


func _menu_open_scripts_tab() -> void:
	if _studio_tabs != null:
		make_bottom_panel_item_visible(_studio_tabs)
		_studio_tabs.current_tab = 0


func _menu_rebuild_bundle() -> void:
	if _scripts_panel != null:
		_scripts_panel.call("_on_rebuild_bundle_pressed")


func _menu_write_vscode_launch() -> void:
	if _panel != null:
		_panel.call("_on_generate_vscode_launch_pressed")


func _menu_run_trim_scan() -> void:
	if _studio_tabs != null:
		make_bottom_panel_item_visible(_studio_tabs)
		_studio_tabs.current_tab = 2
	if _trim_panel != null:
		_trim_panel.call("select_target", "engine-trim")
		_trim_panel.call("_on_scan_conflicts_pressed")


func _menu_export_all_minigames() -> void:
	if _studio_tabs != null:
		make_bottom_panel_item_visible(_studio_tabs)
		_studio_tabs.current_tab = 2
	if _trim_panel != null:
		_trim_panel.call("select_target", "batch-minigames")
		_trim_panel.call("_on_export_all_minigames_pressed")


func _menu_prepare_ohos() -> void:
	if _studio_tabs != null:
		make_bottom_panel_item_visible(_studio_tabs)
		_studio_tabs.current_tab = 2
	if _trim_panel != null:
		_trim_panel.call("select_target", "ohos")
		_trim_panel.call("_on_prepare_ohos_pressed")


func _process(delta: float) -> void:
	if not Engine.is_editor_hint():
		return
	_bg_watch_accum += delta
	if _bg_watch_accum >= 0.8:
		_bg_watch_accum = 0.0
		_on_filesystem_changed()


func _scan_ts_mtimes() -> Dictionary:
	var mtimes: Dictionary = {}
	_scan_ts_mtimes_dir("res://", mtimes)
	return mtimes


func _scan_ts_mtimes_dir(dir_path: String, out_mtimes: Dictionary) -> void:
	var dir := DirAccess.open(dir_path)
	if dir == null:
		return
	dir.list_dir_begin()
	var item := dir.get_next()
	while not item.is_empty():
		if not item.begins_with("."):
			if dir.current_is_dir():
				if item not in ["addons", "libs", "bundle", "dist", "node_modules"]:
					var sub := dir_path.path_join(item) if dir_path != "res://" else ("res://" + item)
					_scan_ts_mtimes_dir(sub, out_mtimes)
			elif item.ends_with(".ts") and not item.ends_with(".d.ts"):
				var full := dir_path.path_join(item) if dir_path != "res://" else ("res://" + item)
				out_mtimes[full] = FileAccess.get_modified_time(full)
		item = dir.get_next()
	dir.list_dir_end()


func _on_filesystem_changed() -> void:
	if _auto_rebuild_in_flight or _scripts_panel == null:
		return
	if _installer_panel != null and is_instance_valid(_installer_panel) and _installer_panel.has_method("is_busy") and bool(_installer_panel.call("is_busy")):
		return
	if not ClassDB.class_exists("GodotTSXRuntime"):
		return
	if not bool(_scripts_panel.call("is_auto_build_enabled")):
		return
	var next_mtimes := _scan_ts_mtimes()
	if next_mtimes == _ts_file_mtimes:
		return
	_ts_file_mtimes = next_mtimes
	_auto_rebuild_in_flight = true
	_scripts_panel.call("_append_log", "检测到 .ts 源码变更，正在后台执行单文件增量编译（仅编译改动脚本）...")
	run_godottsx_cli_async(["bundle", "--sourcemap"], Callable(self, "_on_auto_rebuild_done"))


func _on_auto_rebuild_done(res: Dictionary) -> void:
	_auto_rebuild_in_flight = false
	var hot_reload_result := {}
	if bool(res.get("ok", false)) and bool(ProjectSettings.get_setting("godottsx/editor/hot_reload_on_save", true)):
		if _editor_runtime != null and is_instance_valid(_editor_runtime) and _editor_runtime.has_method("reload_bundle"):
			var snap: Variant = _editor_runtime.call("get_runtime_snapshot") if _editor_runtime.has_method("get_runtime_snapshot") else {}
			if snap is Dictionary and not String(snap.get("bundleName", "")).is_empty():
				hot_reload_result = _editor_runtime.call("reload_bundle")
	if _scripts_panel != null:
		var rebuilt_cnt := int(res.get("rebuiltCount", 0))
		var cached_cnt := int(res.get("cachedCount", 0))
		var elapsed_ms := int(res.get("elapsedMs", 0))
		var header_line := "单文件增量编译完成（重编 %d 个改动脚本，命中缓存 %d 个，耗时 %dms）：" % [rebuilt_cnt, cached_cnt, elapsed_ms]
		var msg := "%s\n%s" % [header_line, JSON.stringify(res, "\t")]
		if not hot_reload_result.is_empty():
			msg += "\n编辑器 @gdtool 热重载：\n%s" % JSON.stringify(hot_reload_result, "\t")
		_scripts_panel.call("_append_log", msg)


func ensure_vscode_launch_json() -> String:
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	if project_dir.is_empty() or not DirAccess.dir_exists_absolute(project_dir):
		return ""
	var vscode_dir := project_dir.path_join(".vscode")
	DirAccess.make_dir_recursive_absolute(vscode_dir)
	var launch_path := vscode_dir.path_join("launch.json")
	var godot_exe := OS.get_executable_path().replace("\\", "/")
	var launch_cfg := {
		"name": "Launch Godot & Debug TS (F5)",
		"type": "pwa-node",
		"request": "launch",
		"runtimeExecutable": godot_exe,
		"runtimeArgs": ["--path", "${workspaceFolder}"],
		"cwd": "${workspaceFolder}",
		"env": {
			"GODOTTSX_INSPECTOR_PORT": "9229",
			"GODOTTSX_INSPECTOR_WAIT": "1",
			"GODOTTSX_HOT_RELOAD": "1"
		},
		"attachSimplePort": 9229,
		"continueOnAttach": true,
		"localRoot": "${workspaceFolder}",
		"remoteRoot": "${workspaceFolder}",
		"sourceMaps": true,
		"outFiles": ["${workspaceFolder}/bundle/**/*.js"],
		"skipFiles": ["<node_internals>/**"]
	}
	var attach_cfg := {
		"name": "Attach GodotTSX V8 (9229)",
		"type": "node",
		"request": "attach",
		"address": "127.0.0.1",
		"port": 9229,
		"restart": true,
		"localRoot": "${workspaceFolder}",
		"remoteRoot": "${workspaceFolder}",
		"sourceMaps": true,
		"outFiles": ["${workspaceFolder}/bundle/**/*.js"],
		"skipFiles": ["<node_internals>/**"]
	}
	var doc := {"version": "0.2.0", "configurations": []}
	if FileAccess.file_exists(launch_path):
		var rf := FileAccess.open(launch_path, FileAccess.READ)
		if rf != null:
			var parsed: Variant = JSON.parse_string(rf.get_as_text())
			if parsed is Dictionary:
				doc = parsed
	var cfgs: Array = doc.get("configurations", []) if doc.get("configurations") is Array else []
	for desired in [launch_cfg, attach_cfg]:
		var replaced := false
		for idx in range(cfgs.size()):
			if cfgs[idx] is Dictionary and String((cfgs[idx] as Dictionary).get("name", "")) == String(desired["name"]):
				cfgs[idx] = desired
				replaced = true
				break
		if not replaced:
			cfgs.append(desired)
	doc["configurations"] = cfgs
	var wf := FileAccess.open(launch_path, FileAccess.WRITE)
	if wf != null:
		wf.store_string(JSON.stringify(doc, "  ") + "\n")
	return launch_path


func open_project_in_vscode(script_res_path: String = "", line: int = 1, column: int = 1) -> Dictionary:
	ensure_vscode_launch_json()
	for li in range(Engine.get_script_language_count()):
		var lang := Engine.get_script_language(li)
		if lang != null and lang.has_method("build_external_editor_launch_args"):
			var target_path := script_res_path if not script_res_path.is_empty() else "res://project.godot"
			var spec: Dictionary = lang.call("build_external_editor_launch_args", target_path, line, column)
			var pid := OS.create_process(String(spec.get("program", "")), PackedStringArray(spec.get("args", PackedStringArray())), false)
			spec["ok"] = pid >= 0
			spec["pid"] = pid
			return spec
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var fallback_args := PackedStringArray(["/c", "code", project_dir])
	if not script_res_path.is_empty():
		var abs_script := ProjectSettings.globalize_path(script_res_path)
		fallback_args.append("-g")
		fallback_args.append("%s:%d:%d" % [abs_script, maxi(1, line), maxi(1, column)])
	var fpid := OS.create_process("cmd", fallback_args, false)
	return {"ok": fpid >= 0, "pid": fpid, "program": "cmd", "args": fallback_args}
