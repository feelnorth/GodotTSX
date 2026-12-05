@tool
extends EditorPlugin


const ScriptsPanel := preload("res://addons/jsbradge_editor/jsbradge_scripts_panel.gd")
const DebuggerPanel := preload("res://addons/jsbradge_editor/jsbradge_debugger_panel.gd")
const TrimExportPanel := preload("res://addons/jsbradge_editor/jsbradge_trim_export_panel.gd")
const ToolsPanel := preload("res://addons/jsbradge_editor/jsbradge_tools_panel.gd")

var _studio_tabs: TabContainer
var _scripts_panel: Control
var _panel: Control
var _trim_panel: Control
var _tools_panel: Control
var _export_plugin: RefCounted
var _editor_runtime: Node
var _auto_rebuild_in_flight := false
var _ts_file_mtimes: Dictionary = {}
var _bg_watch_accum := 0.0


func _enter_tree() -> void:
	_studio_tabs = TabContainer.new()
	_studio_tabs.name = "JsBradgeStudioDock"
	_studio_tabs.custom_minimum_size = Vector2(960, 440)

	_scripts_panel = ScriptsPanel.new()
	_scripts_panel.name = "TsBuildPanel"
	_scripts_panel.call("set_editor_plugin", self)
	_scripts_panel.call("set_cli_runner", Callable(self, "_run_jsbradge_cli"))
	_scripts_panel.call("set_async_cli_runner", Callable(self, "run_jsbradge_cli_async"))
	_studio_tabs.add_child(_scripts_panel)
	_studio_tabs.set_tab_title(0, "TS 构建与监听")

	_panel = DebuggerPanel.new()
	_panel.name = "DebuggerPanel"
	_panel.call("set_editor_plugin", self)
	_studio_tabs.add_child(_panel)
	_studio_tabs.set_tab_title(1, "源码与 CDP 调试")

	_trim_panel = TrimExportPanel.new()
	_trim_panel.name = "TrimExportPanel"
	_trim_panel.call("set_cli_runner", Callable(self, "_run_jsbradge_cli"))
	_trim_panel.call("set_async_cli_runner", Callable(self, "run_jsbradge_cli_async"))
	_studio_tabs.add_child(_trim_panel)
	_studio_tabs.set_tab_title(2, "引擎裁剪与导出")

	_tools_panel = ToolsPanel.new()
	_tools_panel.name = "ToolsPluginPanel"
	_tools_panel.call("set_cli_runner", Callable(self, "_run_jsbradge_cli"))
	_tools_panel.call("set_async_cli_runner", Callable(self, "run_jsbradge_cli_async"))
	_tools_panel.call("set_editor_runtime_getter", Callable(self, "ensure_editor_tool_runtime"))
	_studio_tabs.add_child(_tools_panel)
	_studio_tabs.set_tab_title(3, "@tool 与插件")

	add_control_to_bottom_panel(_studio_tabs, "JsBradge Studio")

	if Engine.is_editor_hint():
		var settings_dirty := false
		if not ProjectSettings.has_setting("jsbradge/debugger/auto_start_cdp"):
			ProjectSettings.set_setting("jsbradge/debugger/auto_start_cdp", true)
			ProjectSettings.set_setting("jsbradge/debugger/cdp_port", 9229)
			settings_dirty = true
		if not ProjectSettings.has_setting("jsbradge/editor/hot_reload_on_save"):
			ProjectSettings.set_setting("jsbradge/editor/hot_reload_on_save", true)
			settings_dirty = true
		if not ProjectSettings.has_setting("jsbradge/security/protect_windows_release"):
			ProjectSettings.set_setting("jsbradge/security/protect_windows_release", true)
			settings_dirty = true
		if settings_dirty:
			ProjectSettings.save()
		if ClassDB.class_exists("EditorExportPlugin") and ResourceLoader.exists("res://addons/jsbradge_editor/jsbradge_export_plugin.gd"):
			var exp_script: Script = load("res://addons/jsbradge_editor/jsbradge_export_plugin.gd")
			if exp_script != null:
				_export_plugin = exp_script.new()
				if _export_plugin != null:
					_export_plugin.call("set_cli_runner", Callable(self, "_run_jsbradge_cli"))
					add_export_plugin(_export_plugin)
		set_process(true)
		ensure_vscode_launch_json()
		ensure_editor_tool_runtime()
		_ts_file_mtimes = _scan_ts_mtimes()
		add_tool_menu_item("JsBradge: 打开 TS 构建与调试面板", Callable(self, "_menu_open_scripts_tab"))
		add_tool_menu_item("JsBradge: 后台重编 TS Bundle", Callable(self, "_menu_rebuild_bundle"))
		add_tool_menu_item("JsBradge: 生成 VS Code 调试配置 (9229)", Callable(self, "_menu_write_vscode_launch"))
		add_tool_menu_item("JsBradge: 运行引擎裁剪体检", Callable(self, "_menu_run_trim_scan"))
		var ei := get_editor_interface()
		if ei != null and ei.get_resource_filesystem() != null:
			var fs_sig := ei.get_resource_filesystem().filesystem_changed
			if not fs_sig.is_connected(Callable(self, "_on_filesystem_changed")):
				fs_sig.connect(Callable(self, "_on_filesystem_changed"))


func _exit_tree() -> void:
	if Engine.is_editor_hint():
		if _export_plugin != null:
			if _export_plugin.has_method("restore_release_dll_if_needed"):
				_export_plugin.call("restore_release_dll_if_needed")
			remove_export_plugin(_export_plugin)
			_export_plugin = null
		remove_tool_menu_item("JsBradge: 打开 TS 构建与调试面板")
		remove_tool_menu_item("JsBradge: 后台重编 TS Bundle")
		remove_tool_menu_item("JsBradge: 生成 VS Code 调试配置 (9229)")
		remove_tool_menu_item("JsBradge: 运行引擎裁剪体检")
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
	if not ClassDB.class_exists("JsBradgeRuntime"):
		return null
	var tree := get_tree()
	if tree == null or tree.root == null:
		return null
	var existing := tree.root.get_node_or_null(NodePath("JsBradgeEditorRuntime"))
	if existing != null:
		_editor_runtime = existing
		return _editor_runtime
	_editor_runtime = ClassDB.instantiate("JsBradgeRuntime")
	if _editor_runtime != null:
		_editor_runtime.name = "JsBradgeEditorRuntime"
		tree.root.add_child(_editor_runtime)
		if FileAccess.file_exists("res://bundle/jsbradge.bundle.json"):
			_editor_runtime.call("initialize_runtime", {"requestedEngine": "v8"})
			_editor_runtime.call("load_bundle_manifest", {"manifestPath": "res://bundle/jsbradge.bundle.json"})
	return _editor_runtime


func _resolve_cli_script_path() -> String:
	var project_dir := ProjectSettings.globalize_path("res://")
	var hint_path := "res://addons/jsbradge_editor/jsbradge_cli_hint.json"
	if FileAccess.file_exists(hint_path):
		var hf := FileAccess.open(hint_path, FileAccess.READ)
		if hf != null:
			var parsed: Variant = JSON.parse_string(hf.get_as_text())
			if parsed is Dictionary:
				var hinted := String(parsed.get("cliPath", "")).strip_edges()
				if not hinted.is_empty() and FileAccess.file_exists(hinted):
					return hinted
	var candidates := [
		project_dir.path_join("tools/jsbradge-cli/jsbradge-cli.cjs"),
		project_dir.get_base_dir().path_join("tools/jsbradge-cli/jsbradge-cli.cjs"),
		project_dir.path_join("../tools/jsbradge-cli/jsbradge-cli.cjs").simplify_path(),
		project_dir.path_join("libs/jsbradge/cli/jsbradge-cli.cjs")
	]
	for cand in candidates:
		if FileAccess.file_exists(cand):
			return cand
	return ""


func _build_cli_exec_command(args: Array) -> Dictionary:
	var project_dir := ProjectSettings.globalize_path("res://")
	if args.size() >= 1 and String(args[0]) == "bundle":
		var pkg_path := project_dir.path_join("package.json")
		if FileAccess.file_exists(pkg_path):
			var pf := FileAccess.open(pkg_path, FileAccess.READ)
			if pf != null:
				var pkg: Variant = JSON.parse_string(pf.get_as_text())
				if pkg is Dictionary and pkg.get("scripts") is Dictionary and (pkg["scripts"] as Dictionary).has("build:jsbradge"):
					if OS.get_name() == "Windows":
						return {
							"ok": true,
							"program": "cmd",
							"args": PackedStringArray(["/c", "npm", "run", "build:jsbradge", "--prefix", project_dir])
						}
					return {
						"ok": true,
						"program": "npm",
						"args": PackedStringArray(["run", "build:jsbradge", "--prefix", project_dir])
					}
	var cli_path := _resolve_cli_script_path()
	if cli_path.is_empty():
		return {"ok": false, "error": "jsbradge_cli_not_found"}
	var full_args := PackedStringArray([cli_path])
	for a in args:
		full_args.append(String(a))
	full_args.append("--project")
	full_args.append(project_dir)
	return {"ok": true, "program": "node", "args": full_args}


func _execute_cli_spec(cmd_spec: Dictionary) -> Dictionary:
	if not bool(cmd_spec.get("ok", false)):
		return cmd_spec
	var output := []
	var exit_code := OS.execute(String(cmd_spec["program"]), PackedStringArray(cmd_spec["args"]), output, true)
	var stdout_text := "\n".join(output)
	var parsed: Variant = JSON.parse_string(stdout_text)
	if parsed is Dictionary:
		var dict: Dictionary = parsed
		dict["exitCode"] = exit_code
		return dict
	return {"ok": exit_code == 0, "exitCode": exit_code, "output": stdout_text}


func _run_jsbradge_cli(args: Array) -> Dictionary:
	return _execute_cli_spec(_build_cli_exec_command(args))


func run_jsbradge_cli_async(args: Array, on_complete: Callable) -> bool:
	var cmd_spec := _build_cli_exec_command(args)
	if not bool(cmd_spec.get("ok", false)):
		if on_complete.is_valid():
			on_complete.call(cmd_spec)
		return false
	WorkerThreadPool.add_task(Callable(self, "_worker_exec_cli").bind(cmd_spec, on_complete), false, "JsBradgeCLI")
	return true


func _worker_exec_cli(cmd_spec: Dictionary, on_complete: Callable) -> void:
	var res := _execute_cli_spec(cmd_spec)
	call_deferred("_on_async_cli_finished", res, on_complete)


func _on_async_cli_finished(res: Dictionary, on_complete: Callable) -> void:
	if _studio_tabs == null:
		return
	if on_complete.is_valid():
		on_complete.call(res)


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
		_trim_panel.call("_on_scan_conflicts_pressed")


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
	if not bool(_scripts_panel.call("is_auto_build_enabled")):
		return
	var next_mtimes := _scan_ts_mtimes()
	if next_mtimes == _ts_file_mtimes:
		return
	_ts_file_mtimes = next_mtimes
	_auto_rebuild_in_flight = true
	_scripts_panel.call("_append_log", "检测到 .ts 源码变更，正在后台执行单文件增量编译（仅编译改动脚本）...")
	run_jsbradge_cli_async(["bundle", "--sourcemap"], Callable(self, "_on_auto_rebuild_done"))


func _on_auto_rebuild_done(res: Dictionary) -> void:
	_auto_rebuild_in_flight = false
	var hot_reload_result := {}
	if bool(res.get("ok", false)) and bool(ProjectSettings.get_setting("jsbradge/editor/hot_reload_on_save", true)):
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
			"JSBRADGE_INSPECTOR_PORT": "9229",
			"JSBRADGE_INSPECTOR_WAIT": "1",
			"JSBRADGE_HOT_RELOAD": "1"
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
		"name": "Attach JsBradge V8 (9229)",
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
