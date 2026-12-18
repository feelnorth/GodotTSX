@tool
extends VBoxContainer


const DEFAULT_RELEASE_REPO := "feelnorth/GodotTSX"

const PLATFORM_MODULE_SPECS := [
	{
		"id": "windows",
		"label": "Windows 桌面端 (x64 V8)",
		"sentinel": "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
		"archive": "godottsx-runtime-windows-x86_64.tar.gz",
		"desc": "Windows 编辑器运行与 .exe 发布必需"
	},
	{
		"id": "android",
		"label": "Android 移动端 (ARM64 / x64 V8)",
		"sentinel": "res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so",
		"archive": "godottsx-runtime-android.tar.gz",
		"desc": "导出 Android APK 时按需安装"
	},
	{
		"id": "web",
		"label": "WebGL2 H5 与国内 13 大小游戏 (Wasm)",
		"sentinel": "res://addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
		"archive": "godottsx-runtime-web-wasm.tar.gz",
		"desc": "导出浏览器 H5、微信/抖音小游戏与快游戏时按需安装"
	},
	{
		"id": "macos",
		"label": "macOS 通用桌面端 (Universal JSC)",
		"sentinel": "res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
		"archive": "godottsx-runtime-macos-universal.tar.gz",
		"desc": "macOS Apple Silicon + Intel 运行与导出"
	},
	{
		"id": "linux",
		"label": "Linux x64 / Steam Deck (QuickJS-ng)",
		"sentinel": "res://addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
		"archive": "godottsx-runtime-linux-x86_64.tar.gz",
		"desc": "Linux 桌面与 SteamOS 运行与导出"
	}
]

var _editor_plugin: EditorPlugin
var _cli_runner_callback: Callable
var _async_cli_runner_callback: Callable
var _status_refresh_callback: Callable

var _summary_banner: Label
var _scroll_container: ScrollContainer
var _env_status_labels: Dictionary = {}
var _module_checkboxes: Dictionary = {}
var _module_status_labels: Dictionary = {}
var _module_install_buttons: Dictionary = {}
var _select_all_modules_btn: Button
var _select_host_only_btn: Button

var _profile_option: OptionButton
var _source_option: OptionButton
var _mirror_or_repo_input: LineEdit
var _version_input: LineEdit
var _starter_check: CheckBox
var _auto_prompt_check: CheckBox

var _install_all_btn: Button
var _restart_editor_btn: Button
var _recheck_btn: Button
var _open_node_btn: Button
var _open_vscode_btn: Button
var _progress_bar: ProgressBar
var _log_box: TextEdit

var _busy := false
var _busy_elapsed_sec := 0.0
var _busy_status_prefix := ""
var _cli_install_queue: Array = []
var _cli_install_queue_index := 0
var _cli_install_should_prompt_restart := false
var _cli_install_any_host_installed := false
var _restart_confirm_dialog_1: AcceptDialog
var _restart_confirm_dialog_2: AcceptDialog
var _restart_step1_confirmed := false
var _restart_step2_confirmed := false
var _http_request: HTTPRequest
var _pending_http_queue: Array = []
var _pending_http_index := 0
var _pending_http_current_urls: Array = []
var _pending_http_url_index := 0
var _pending_http_after_install_init := false


static func detect_host_platform_id() -> String:
	var os_name := OS.get_name()
	if os_name == "macOS":
		return "macos"
	if os_name in ["Linux", "FreeBSD", "NetBSD", "OpenBSD", "BSD"]:
		return "linux"
	return "windows"


static func get_host_runtime_sentinel_res_path() -> String:
	var host_id := detect_host_platform_id()
	for spec in PLATFORM_MODULE_SPECS:
		if String(spec["id"]) == host_id:
			return String(spec["sentinel"])
	return "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"


static func _res_file_exists_on_disk(res_path: String) -> bool:
	var abs_path := ProjectSettings.globalize_path(res_path)
	if not abs_path.is_empty() and FileAccess.file_exists(abs_path):
		return true
	return FileAccess.file_exists(res_path)


static func is_project_initialized_for_host() -> bool:
	var has_runtime := _res_file_exists_on_disk(get_host_runtime_sentinel_res_path())
	var has_gdext := _res_file_exists_on_disk("res://addons/godottsx_runtime/godottsx_runtime.gdextension")
	var has_tsconfig := _res_file_exists_on_disk("res://tsconfig.json")
	var has_types := _res_file_exists_on_disk("res://libs/godottsx/types/godot.d.ts")
	return has_runtime and has_gdext and has_tsconfig and has_types


static func get_user_cache_root() -> String:
	var custom := OS.get_environment("GODOTTSX_CACHE_DIR").strip_edges()
	if not custom.is_empty():
		return custom
	var home := OS.get_environment("USERPROFILE").strip_edges()
	if home.is_empty():
		home = OS.get_environment("HOME").strip_edges()
	if home.is_empty():
		return OS.get_user_data_dir().path_join("godottsx_cache")
	return home.path_join(".godottsx").path_join("cache")


static func create_standalone_installer_window(
	panel_script: Script,
	editor_plugin: EditorPlugin,
	cli_runner: Callable,
	async_cli_runner: Callable
) -> Window:
	var win := Window.new()
	win.name = "GodotTSXInstallerWindow"
	win.title = "GodotTSX 一键安装与环境向导 (Installer)"
	win.initial_position = Window.WINDOW_INITIAL_POSITION_CENTER_MAIN_WINDOW_SCREEN
	win.size = Vector2i(860, 680)
	win.min_size = Vector2i(740, 560)
	win.transient = false
	win.exclusive = false
	win.unresizable = false
	win.visible = false

	var margin := MarginContainer.new()
	margin.set_anchors_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 16)
	margin.add_theme_constant_override("margin_right", 16)
	margin.add_theme_constant_override("margin_top", 14)
	margin.add_theme_constant_override("margin_bottom", 14)
	win.add_child(margin)

	var panel: Control = panel_script.new()
	panel.name = "GodotTSXInstallerPanel"
	panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	panel.call("set_editor_plugin", editor_plugin)
	panel.call("set_cli_runner", cli_runner)
	panel.call("set_async_cli_runner", async_cli_runner)
	margin.add_child(panel)
	return win


func _init() -> void:
	name = "GodotTSXInstallerPanel"
	custom_minimum_size = Vector2(700, 520)
	add_theme_constant_override("separation", 10)
	_build_ui()


func _ready() -> void:
	if _http_request == null:
		_http_request = HTTPRequest.new()
		_http_request.name = "InstallerHttpRequest"
		_http_request.use_threads = true
		_http_request.timeout = 120.0
		_http_request.request_completed.connect(_on_http_download_completed)
		add_child(_http_request)
	refresh_status()


func set_editor_plugin(editor_plugin: EditorPlugin) -> void:
	_editor_plugin = editor_plugin


func set_cli_runner(cb: Callable) -> void:
	_cli_runner_callback = cb


func set_async_cli_runner(cb: Callable) -> void:
	_async_cli_runner_callback = cb


func set_status_refresh_callback(cb: Callable) -> void:
	_status_refresh_callback = cb


func _make_card_style(bg: Color, border: Color, left_accent_px: int = 1, pad_h: int = 14, pad_v: int = 10) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.border_width_left = left_accent_px
	sb.border_width_right = 1
	sb.border_width_top = 1
	sb.border_width_bottom = 1
	sb.corner_radius_top_left = 6
	sb.corner_radius_top_right = 6
	sb.corner_radius_bottom_left = 6
	sb.corner_radius_bottom_right = 6
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	return sb


func _style_highlight_button(btn: Button, bg: Color, hover_bg: Color, border: Color) -> void:
	btn.add_theme_stylebox_override("normal", _make_card_style(bg, border, 1, 16, 8))
	btn.add_theme_stylebox_override("hover", _make_card_style(hover_bg, border.lightened(0.15), 1, 16, 8))
	btn.add_theme_stylebox_override("pressed", _make_card_style(bg.darkened(0.12), border, 1, 16, 8))
	btn.add_theme_color_override("font_color", Color(1.0, 1.0, 1.0))
	btn.add_theme_color_override("font_hover_color", Color(1.0, 1.0, 1.0))


func _build_ui() -> void:
	var header := Label.new()
	header.text = "GodotTSX 一键安装与环境向导"
	header.add_theme_font_size_override("font_size", 18)
	add_child(header)

	_summary_banner = Label.new()
	_summary_banner.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_summary_banner.text = "正在检测当前 Godot 工程与运行环境..."
	add_child(_summary_banner)

	_scroll_container = ScrollContainer.new()
	_scroll_container.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_scroll_container.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_scroll_container.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_scroll_container.follow_focus = false
	add_child(_scroll_container)

	var content := VBoxContainer.new()
	content.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	content.add_theme_constant_override("separation", 10)
	_scroll_container.add_child(content)

	var card_style := _make_card_style(Color(0.13, 0.14, 0.17, 0.78), Color(0.25, 0.28, 0.34, 0.80), 1, 14, 10)

	# 1. 环境体检卡片
	var env_panel := PanelContainer.new()
	env_panel.add_theme_stylebox_override("panel", card_style)
	content.add_child(env_panel)
	var env_box := VBoxContainer.new()
	env_box.add_theme_constant_override("separation", 6)
	env_panel.add_child(env_box)

	var env_title := Label.new()
	env_title.text = "一、当前环境体检"
	env_title.add_theme_font_size_override("font_size", 14)
	env_title.modulate = Color(0.86, 0.91, 0.98)
	env_box.add_child(env_title)

	var env_grid := GridContainer.new()
	env_grid.columns = 2
	env_grid.add_theme_constant_override("h_separation", 16)
	env_grid.add_theme_constant_override("v_separation", 5)
	env_box.add_child(env_grid)

	var env_rows := [
		["godot", "Godot 引擎版本"],
		["node", "Node.js 环境 (>= v20)"],
		["host_runtime", "当前系统原生运行时"],
		["gdext_loaded", "GodotTSX 脚本语言激活状态"],
		["ts_project", "TypeScript 工程配置与 .d.ts"],
		["cli", "GodotTSX 工具链入口"]
	]
	for row in env_rows:
		var k_lbl := Label.new()
		k_lbl.text = "%s：" % String(row[1])
		k_lbl.custom_minimum_size.x = 210
		env_grid.add_child(k_lbl)

		var v_lbl := Label.new()
		v_lbl.text = "检测中..."
		v_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		v_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		env_grid.add_child(v_lbl)
		_env_status_labels[String(row[0])] = v_lbl

	# 2. 安装选项卡片
	var cfg_panel := PanelContainer.new()
	cfg_panel.add_theme_stylebox_override("panel", card_style)
	content.add_child(cfg_panel)
	var cfg_box := VBoxContainer.new()
	cfg_box.add_theme_constant_override("separation", 6)
	cfg_panel.add_child(cfg_box)

	var cfg_title := Label.new()
	cfg_title.text = "二、安装源与工程选项"
	cfg_title.add_theme_font_size_override("font_size", 14)
	cfg_title.modulate = Color(0.86, 0.91, 0.98)
	cfg_box.add_child(cfg_title)

	var cfg_grid := GridContainer.new()
	cfg_grid.columns = 2
	cfg_grid.add_theme_constant_override("h_separation", 14)
	cfg_grid.add_theme_constant_override("v_separation", 8)
	cfg_box.add_child(cfg_grid)

	var profile_lbl := Label.new()
	profile_lbl.text = "原生绑定档位："
	profile_lbl.custom_minimum_size.x = 180
	cfg_grid.add_child(profile_lbl)

	_profile_option = OptionButton.new()
	_profile_option.add_item("speed（推荐，V8 高性能直通）", 0)
	_profile_option.add_item("compact（更小体积）", 1)
	_profile_option.selected = 0
	cfg_grid.add_child(_profile_option)

	var source_lbl := Label.new()
	source_lbl.text = "安装来源："
	cfg_grid.add_child(source_lbl)

	_source_option = OptionButton.new()
	_source_option.add_item("自动优先（本机缓存/本地源码仓 → 自定义源 → GitHub Releases）", 0)
	_source_option.add_item("GitHub Releases (github.com/feelnorth/GodotTSX)", 1)
	_source_option.add_item("自定义镜像 URL 或本地 GodotTSX 源码目录", 2)
	_source_option.selected = 0
	cfg_grid.add_child(_source_option)

	var mirror_lbl := Label.new()
	mirror_lbl.text = "镜像地址 / 本地仓路径："
	cfg_grid.add_child(mirror_lbl)

	_mirror_or_repo_input = LineEdit.new()
	_mirror_or_repo_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mirror_or_repo_input.placeholder_text = "留空走默认；可填 https://镜像地址 或本机 E:/.../GodotTSX 目录"
	_mirror_or_repo_input.text = OS.get_environment("GODOTTSX_BINARY_MIRROR_URL").strip_edges()
	cfg_grid.add_child(_mirror_or_repo_input)

	var ver_lbl := Label.new()
	ver_lbl.text = "发行版本标签："
	cfg_grid.add_child(ver_lbl)

	_version_input = LineEdit.new()
	_version_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_version_input.text = OS.get_environment("GODOTTSX_RELEASE_TAG").strip_edges()
	if _version_input.text.is_empty():
		_version_input.text = "latest"
	cfg_grid.add_child(_version_input)

	var cache_lbl := Label.new()
	cache_lbl.text = "本机全局缓存目录："
	cfg_grid.add_child(cache_lbl)

	var cache_val := Label.new()
	cache_val.text = "%s（下载一次，所有新项目自动秒级复用）" % get_user_cache_root()
	cache_val.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	cfg_grid.add_child(cache_val)

	var check_row := HBoxContainer.new()
	check_row.add_theme_constant_override("separation", 18)
	cfg_box.add_child(check_row)

	_starter_check = CheckBox.new()
	_starter_check.text = "空白工程自动生成示例脚本 (scripts/HelloGodotTSX.ts)"
	_starter_check.button_pressed = true
	check_row.add_child(_starter_check)

	_auto_prompt_check = CheckBox.new()
	_auto_prompt_check.text = "项目缺少运行时时自动弹出本向导"
	_auto_prompt_check.button_pressed = bool(ProjectSettings.get_setting("godottsx/installer/auto_prompt_on_missing", true))
	_auto_prompt_check.toggled.connect(_on_auto_prompt_toggled)
	check_row.add_child(_auto_prompt_check)

	# 3. 导出平台按需模块卡片（类似 Unity Hub 模块：当前系统必选，其他平台可勾选批量装或稍后按需装）
	var mod_panel := PanelContainer.new()
	mod_panel.add_theme_stylebox_override("panel", card_style)
	content.add_child(mod_panel)
	var mod_box := VBoxContainer.new()
	mod_box.add_theme_constant_override("separation", 6)
	mod_panel.add_child(mod_box)

	var mod_header_row := HBoxContainer.new()
	mod_header_row.add_theme_constant_override("separation", 8)
	mod_box.add_child(mod_header_row)

	var mod_title := Label.new()
	mod_title.text = "三、平台运行时模块（当前系统默认必选，其他平台可勾选一起装或稍后按需装）"
	mod_title.add_theme_font_size_override("font_size", 14)
	mod_title.modulate = Color(0.86, 0.91, 0.98)
	mod_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mod_header_row.add_child(mod_title)

	_select_all_modules_btn = Button.new()
	_select_all_modules_btn.text = "全选全部平台"
	_select_all_modules_btn.pressed.connect(_on_select_all_modules_pressed)
	mod_header_row.add_child(_select_all_modules_btn)

	_select_host_only_btn = Button.new()
	_select_host_only_btn.text = "仅选当前系统"
	_select_host_only_btn.pressed.connect(_on_select_host_only_pressed)
	mod_header_row.add_child(_select_host_only_btn)

	var host_id := detect_host_platform_id()
	for spec in PLATFORM_MODULE_SPECS:
		var pid := String(spec["id"])
		var is_host := (pid == host_id)
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 10)
		mod_box.add_child(row)

		var cb := CheckBox.new()
		cb.button_pressed = is_host
		cb.disabled = is_host
		cb.tooltip_text = "当前电脑系统运行库为编辑器运行必需项" if is_host else "勾选后将随「一键安装所选平台」一并安装，也可留待以后按需安装"
		cb.toggled.connect(func(_pressed: bool): _update_primary_action_button())
		row.add_child(cb)
		_module_checkboxes[pid] = cb

		var name_col := VBoxContainer.new()
		name_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(name_col)

		var title_lbl := Label.new()
		title_lbl.text = ("%s  [当前系统 · 必选]" % String(spec["label"])) if is_host else String(spec["label"])
		if is_host:
			title_lbl.modulate = Color(0.55, 0.85, 1.0)
		name_col.add_child(title_lbl)

		var desc_lbl := Label.new()
		desc_lbl.text = String(spec["desc"])
		desc_lbl.modulate = Color(0.75, 0.78, 0.84)
		name_col.add_child(desc_lbl)

		var status_lbl := Label.new()
		status_lbl.custom_minimum_size.x = 96
		status_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		status_lbl.text = "检测中..."
		row.add_child(status_lbl)
		_module_status_labels[pid] = status_lbl

		var install_btn := Button.new()
		install_btn.custom_minimum_size.x = 96
		install_btn.text = "单独安装"
		install_btn.pressed.connect(_on_install_single_module_pressed.bind(pid))
		row.add_child(install_btn)
		_module_install_buttons[pid] = install_btn

	# 4. 主操作按钮栏
	var action_bar := HBoxContainer.new()
	action_bar.add_theme_constant_override("separation", 10)
	add_child(action_bar)

	_install_all_btn = Button.new()
	_install_all_btn.text = "一键安装所选平台并初始化项目"
	_install_all_btn.custom_minimum_size = Vector2(250, 38)
	_style_highlight_button(_install_all_btn, Color(0.15, 0.42, 0.85), Color(0.22, 0.50, 0.93), Color(0.32, 0.60, 0.98))
	_install_all_btn.pressed.connect(_on_one_click_install_pressed)
	action_bar.add_child(_install_all_btn)

	_restart_editor_btn = Button.new()
	_restart_editor_btn.text = "重启编辑器激活插件"
	_restart_editor_btn.custom_minimum_size = Vector2(180, 38)
	_style_highlight_button(_restart_editor_btn, Color(0.13, 0.58, 0.34), Color(0.18, 0.68, 0.41), Color(0.28, 0.78, 0.50))
	_restart_editor_btn.pressed.connect(_prompt_two_step_restart_confirmation)
	action_bar.add_child(_restart_editor_btn)

	_recheck_btn = Button.new()
	_recheck_btn.text = "重新检测"
	_recheck_btn.pressed.connect(refresh_status)
	action_bar.add_child(_recheck_btn)

	_open_node_btn = Button.new()
	_open_node_btn.text = "下载 Node.js"
	_open_node_btn.visible = false
	_open_node_btn.pressed.connect(func(): OS.shell_open("https://nodejs.org/"))
	action_bar.add_child(_open_node_btn)

	_open_vscode_btn = Button.new()
	_open_vscode_btn.text = "在 VS Code 中打开"
	_open_vscode_btn.pressed.connect(_on_open_vscode_pressed)
	action_bar.add_child(_open_vscode_btn)

	_progress_bar = ProgressBar.new()
	_progress_bar.min_value = 0.0
	_progress_bar.max_value = 100.0
	_progress_bar.value = 0.0
	_progress_bar.visible = false
	add_child(_progress_bar)

	_log_box = TextEdit.new()
	_log_box.editable = false
	_log_box.custom_minimum_size.y = 96
	_log_box.text = "就绪：点击「一键安装并初始化当前项目」即可自动补齐当前系统原生运行时与 TypeScript 工程配置。"
	add_child(_log_box)


func scroll_to_top() -> void:
	if _scroll_container != null:
		_scroll_container.scroll_vertical = 0
	if _install_all_btn != null and _install_all_btn.is_inside_tree():
		_install_all_btn.grab_focus()


func _on_auto_prompt_toggled(pressed: bool) -> void:
	ProjectSettings.set_setting("godottsx/installer/auto_prompt_on_missing", pressed)
	ProjectSettings.save()


func _detect_node_version() -> Dictionary:
	var out := []
	var code := OS.execute("node", PackedStringArray(["-v"]), out, true)
	if code != 0 or out.is_empty():
		return {"ok": false, "version": "", "major": 0}
	var raw := String(out[0]).strip_edges()
	var stripped := raw.trim_prefix("v").trim_prefix("V")
	var parts := stripped.split(".")
	var major := int(parts[0]) if parts.size() > 0 else 0
	return {"ok": major >= 20, "version": raw, "major": major}


func _resolve_cli_path_including_custom_input() -> String:
	var custom := _mirror_or_repo_input.text.strip_edges() if _mirror_or_repo_input != null else ""
	if not custom.is_empty() and not custom.begins_with("http://") and not custom.begins_with("https://"):
		var cand := custom.path_join("tools/godottsx-cli/godottsx-cli.cjs")
		if FileAccess.file_exists(cand):
			return cand
	if _editor_plugin != null and _editor_plugin.has_method("_resolve_cli_script_path"):
		return String(_editor_plugin.call("_resolve_cli_script_path"))
	var project_dir := ProjectSettings.globalize_path("res://")
	var fallbacks := [
		project_dir.path_join("libs/godottsx/cli/godottsx-cli.cjs"),
		project_dir.path_join("libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs"),
		project_dir.path_join("tools/godottsx-cli/godottsx-cli.cjs"),
		project_dir.get_base_dir().path_join("tools/godottsx-cli/godottsx-cli.cjs")
	]
	for f in fallbacks:
		if FileAccess.file_exists(f):
			return f
	return ""


func _write_cli_hint_if_needed(cli_path: String) -> void:
	if cli_path.is_empty() or not FileAccess.file_exists(cli_path):
		return
	var hint_path := "res://addons/godottsx_editor/godottsx_cli_hint.json"
	var wf := FileAccess.open(hint_path, FileAccess.WRITE)
	if wf != null:
		wf.store_string(JSON.stringify({"cliPath": cli_path.replace("\\", "/")}, "  ") + "\n")


func refresh_status() -> void:
	var ver := Engine.get_version_info()
	var major := int(ver.get("major", 0))
	var minor := int(ver.get("minor", 0))
	var patch := int(ver.get("patch", 0))
	var godot_ok := major > 4 or (major == 4 and minor >= 6)
	_set_env_label("godot", ("%s Godot %d.%d.%d" % ["[已就绪]" if godot_ok else "[建议升级]", major, minor, patch]), godot_ok)

	var node_info := _detect_node_version()
	var node_ok := bool(node_info.get("ok", false))
	if node_ok:
		_set_env_label("node", "[已就绪] Node.js %s" % String(node_info["version"]), true)
	elif not String(node_info.get("version", "")).is_empty():
		_set_env_label("node", "[版本过低] 当前 %s（需要 >= v20.0.0）" % String(node_info["version"]), false)
	else:
		_set_env_label("node", "[未安装] 未检测到 node 命令，请安装 Node.js 20+", false)
	if _open_node_btn != null:
		_open_node_btn.visible = not node_ok

	var host_id := detect_host_platform_id()
	var host_sentinel := get_host_runtime_sentinel_res_path()
	var host_installed := _res_file_exists_on_disk(host_sentinel)
	_set_env_label(
		"host_runtime",
		"[已安装] %s 原生运行时就绪" % host_id if host_installed else "[未安装] 缺少 %s 原生运行时，点击下方一键安装" % host_id,
		host_installed
	)

	var gdext_loaded := ClassDB.class_exists("GodotTSXRuntime")
	if gdext_loaded:
		_set_env_label("gdext_loaded", "[已激活] GodotTSX 原生脚本语言已加载", true)
	elif host_installed:
		_set_env_label("gdext_loaded", "[待重启] 二进制已安装，点击「重启编辑器激活插件」生效", false)
	else:
		_set_env_label("gdext_loaded", "[未激活] 请先一键安装当前系统原生运行时", false)

	var has_tsconfig := _res_file_exists_on_disk("res://tsconfig.json")
	var has_types := _res_file_exists_on_disk("res://libs/godottsx/types/godot.d.ts")
	var has_launch := _res_file_exists_on_disk("res://.vscode/launch.json")
	var ts_ready := has_tsconfig and has_types
	_set_env_label(
		"ts_project",
		"[已就绪] tsconfig.json / .d.ts / VS Code 配置齐全" if (ts_ready and has_launch) else ("[已就绪] 类型与配置已就绪" if ts_ready else "[待初始化] 缺少 tsconfig.json 或 libs/godottsx/.d.ts"),
		ts_ready
	)

	var cli_path := _resolve_cli_path_including_custom_input()
	if not cli_path.is_empty():
		_set_env_label("cli", "[已就绪] %s" % cli_path, true)
	else:
		_set_env_label("cli", "[将自动下载] 独立插件模式（一键安装时自动拉取轻量工具链）", false)

	for spec in PLATFORM_MODULE_SPECS:
		var pid := String(spec["id"])
		var installed := _res_file_exists_on_disk(String(spec["sentinel"]))
		var lbl: Label = _module_status_labels.get(pid)
		var btn: Button = _module_install_buttons.get(pid)
		var cb: CheckBox = _module_checkboxes.get(pid)
		if lbl != null:
			lbl.text = "已安装" if installed else "未安装"
			lbl.modulate = Color(0.45, 0.90, 0.55) if installed else Color(0.88, 0.72, 0.35)
		if btn != null:
			btn.text = "重新安装" if installed else "单独安装"
			btn.disabled = _busy
		if cb != null:
			cb.disabled = _busy or (pid == host_id)

	if _select_all_modules_btn != null:
		_select_all_modules_btn.disabled = _busy
	if _select_host_only_btn != null:
		_select_host_only_btn.disabled = _busy

	if _restart_editor_btn != null:
		_restart_editor_btn.visible = host_installed and not gdext_loaded
		_restart_editor_btn.disabled = _busy

	_update_primary_action_button()

	if host_installed and ts_ready and gdext_loaded and node_ok:
		_summary_banner.text = "当前项目已完全就绪：可以直接在左侧文件系统右键「新建脚本 (GodotTSX)」编写 .ts 并按 F5 运行（后台已自动开启保存增量编译）。"
		_summary_banner.modulate = Color(0.45, 0.92, 0.55)
	elif host_installed and ts_ready and not gdext_loaded:
		_summary_banner.text = "安装已完成！请点击下方「重启编辑器激活插件」，重启后即可在脚本创建和检查器中直接使用 GodotTSX。"
		_summary_banner.modulate = Color(0.95, 0.80, 0.35)
	else:
		_summary_banner.text = "检测到当前工程尚未完成 GodotTSX 初始化。点击下方「一键安装并初始化当前项目」，全自动拉取运行库并配置工程。"
		_summary_banner.modulate = Color(0.95, 0.72, 0.35)

	if _status_refresh_callback.is_valid():
		_status_refresh_callback.call()


func _set_env_label(key: String, text: String, ok: bool) -> void:
	var lbl: Label = _env_status_labels.get(key)
	if lbl == null:
		return
	lbl.text = text
	lbl.modulate = Color(0.45, 0.92, 0.55) if ok else Color(0.95, 0.68, 0.35)


func is_busy() -> bool:
	return _busy


func _process(delta: float) -> void:
	if not _busy:
		return
	_busy_elapsed_sec += delta
	if _progress_bar != null and _progress_bar.visible and _pending_http_queue.is_empty():
		var total_steps := maxi(1, _cli_install_queue.size())
		var step_base := float(_cli_install_queue_index) / float(total_steps) * 100.0
		var step_span := 100.0 / float(total_steps)
		var sub_frac := (1.0 - exp(-_busy_elapsed_sec / 6.0)) * 0.90
		_progress_bar.value = minf(98.0, step_base + step_span * sub_frac)
	if _summary_banner != null and not _busy_status_prefix.is_empty():
		_summary_banner.text = "%s（已用时 %d 秒，请稍候...）" % [_busy_status_prefix, int(_busy_elapsed_sec)]
		_summary_banner.modulate = Color(0.55, 0.82, 1.0)


func _set_busy(flag: bool, status_prefix: String = "") -> void:
	_busy = flag
	_busy_elapsed_sec = 0.0
	_busy_status_prefix = status_prefix if flag else ""
	set_process(flag)
	if _progress_bar != null:
		_progress_bar.visible = flag
		if flag and _cli_install_queue_index == 0:
			_progress_bar.value = 5.0
		elif not flag:
			_progress_bar.value = 0.0
	if _install_all_btn != null:
		if flag:
			_install_all_btn.disabled = true
		else:
			_update_primary_action_button()
	if _recheck_btn != null:
		_recheck_btn.disabled = flag
	if _restart_editor_btn != null:
		_restart_editor_btn.disabled = flag
	if _select_all_modules_btn != null:
		_select_all_modules_btn.disabled = flag
	if _select_host_only_btn != null:
		_select_host_only_btn.disabled = flag
	var host_id := detect_host_platform_id()
	for pid in _module_install_buttons.keys():
		var btn: Button = _module_install_buttons[pid]
		if btn != null:
			btn.disabled = flag
	for pid in _module_checkboxes.keys():
		var cb: CheckBox = _module_checkboxes[pid]
		if cb != null:
			cb.disabled = flag or (String(pid) == host_id)


func _append_log(line: String) -> void:
	if _log_box == null:
		return
	if _log_box.text.is_empty():
		_log_box.text = line
	else:
		_log_box.text += "\n" + line
	_log_box.scroll_vertical = _log_box.get_line_count()


func _selected_profile() -> String:
	if _profile_option != null and _profile_option.selected == 1:
		return "compact"
	return "speed"


func _selected_version() -> String:
	var v := _version_input.text.strip_edges() if _version_input != null else ""
	return "latest" if v.is_empty() else v


func _selected_mirror_url() -> String:
	var raw := _mirror_or_repo_input.text.strip_edges() if _mirror_or_repo_input != null else ""
	if raw.begins_with("http://") or raw.begins_with("https://"):
		return raw.trim_suffix("/")
	return ""


func _on_select_all_modules_pressed() -> void:
	for pid in _module_checkboxes.keys():
		var cb: CheckBox = _module_checkboxes[pid]
		if cb != null:
			cb.button_pressed = true
	_update_primary_action_button()


func _on_select_host_only_pressed() -> void:
	var host_id := detect_host_platform_id()
	for pid in _module_checkboxes.keys():
		var cb: CheckBox = _module_checkboxes[pid]
		if cb != null:
			cb.button_pressed = (String(pid) == host_id)
	_update_primary_action_button()


func get_selected_platform_ids() -> Array:
	var host_id := detect_host_platform_id()
	var selected := [host_id]
	for spec in PLATFORM_MODULE_SPECS:
		var pid := String(spec["id"])
		if pid == host_id:
			continue
		var cb: CheckBox = _module_checkboxes.get(pid)
		if cb != null and cb.button_pressed:
			selected.append(pid)
	return selected


func get_selected_missing_platform_ids() -> Array:
	var missing := []
	var sentinel_by_id := {}
	for spec in PLATFORM_MODULE_SPECS:
		sentinel_by_id[String(spec["id"])] = String(spec["sentinel"])
	for pid in get_selected_platform_ids():
		var sentinel := String(sentinel_by_id.get(String(pid), ""))
		if sentinel.is_empty() or not _res_file_exists_on_disk(sentinel):
			missing.append(String(pid))
	return missing


func _update_primary_action_button() -> void:
	if _install_all_btn == null:
		return
	var ts_ready := _res_file_exists_on_disk("res://tsconfig.json") and _res_file_exists_on_disk("res://libs/godottsx/types/godot.d.ts")
	var missing_selected := get_selected_missing_platform_ids()
	if not ts_ready:
		_install_all_btn.text = "一键安装所选平台并初始化项目"
		_install_all_btn.disabled = _busy
	elif missing_selected.size() > 0:
		_install_all_btn.text = "安装新增勾选平台 (%d 项)" % missing_selected.size()
		_install_all_btn.disabled = _busy
	else:
		_install_all_btn.text = "所选平台均已安装"
		_install_all_btn.disabled = true


func _on_one_click_install_pressed() -> void:
	var ts_ready := _res_file_exists_on_disk("res://tsconfig.json") and _res_file_exists_on_disk("res://libs/godottsx/types/godot.d.ts")
	var missing_selected := get_selected_missing_platform_ids()
	if ts_ready and missing_selected.is_empty():
		return
	var target_platforms := missing_selected if not missing_selected.is_empty() else get_selected_platform_ids()
	# 仅安装缺失的已选平台；若尚未初始化 TS 工程则顺带初始化，全部完成后需要重启时再弹 2 次纯确认框
	install_platforms(target_platforms, not ts_ready, not ts_ready or target_platforms.has(detect_host_platform_id()))


func _on_install_single_module_pressed(platform_id: String) -> void:
	# 单独安装某个平台模块：完成后立即刷新该行状态为「已安装」，不强行打断弹窗重启，方便用户继续勾选/安装其他平台
	install_platforms([platform_id], false, false)


func install_platforms(platform_ids: Array, include_project_init: bool, prompt_restart_when_done: bool = false) -> void:
	if _busy:
		return
	var cli_path := _resolve_cli_path_including_custom_input()
	if not cli_path.is_empty():
		_write_cli_hint_if_needed(cli_path)
		_cli_install_queue.clear()
		_cli_install_queue_index = 0
		_cli_install_should_prompt_restart = prompt_restart_when_done
		_cli_install_any_host_installed = false

		var host_id := detect_host_platform_id()
		for i in range(platform_ids.size()):
			var pid := String(platform_ids[i])
			var is_last := (i == platform_ids.size() - 1)
			if pid == host_id:
				_cli_install_any_host_installed = true
			_cli_install_queue.append({
				"platform": pid,
				"include_init": include_project_init and is_last,
				"label": "[%d/%d] 正在安装 %s 平台运行库%s" % [
					i + 1,
					platform_ids.size(),
					pid,
					"并初始化 TS 工程" if (include_project_init and is_last) else ""
				]
			})
		_run_next_cli_install_step()
		return

	# 纯独立插件模式（未 clone GodotTSX 源码仓库）：直接使用 Godot 内置 HTTPRequest 下载并缓存到 ~/.godottsx/cache
	_cli_install_should_prompt_restart = prompt_restart_when_done
	_set_busy(true, "正在独立下载并安装所选平台")
	_append_log("当前为独立插件模式（未检测到本地源码仓），将直接下载并缓存到本机 %s ..." % get_user_cache_root())
	_start_standalone_http_install(platform_ids, include_project_init)


func _run_next_cli_install_step() -> void:
	if _cli_install_queue_index >= _cli_install_queue.size():
		_set_busy(false)
		if _progress_bar != null:
			_progress_bar.visible = true
			_progress_bar.value = 100.0
		refresh_status()
		var needs_restart := _cli_install_any_host_installed and _res_file_exists_on_disk(get_host_runtime_sentinel_res_path()) and not ClassDB.class_exists("GodotTSXRuntime")
		if needs_restart and _cli_install_should_prompt_restart:
			_append_log("所选平台已全部安装完成！即将弹出重启确认框以激活 GodotTSX 脚本语言...")
			call_deferred("_prompt_two_step_restart_confirmation")
		elif needs_restart:
			_append_log("当前模块已安装完成！如需继续安装其他平台请直接点击对应行，全部装好后点击绿色按钮「重启编辑器激活插件」即可。")
		elif ClassDB.class_exists("GodotTSXRuntime"):
			if _editor_plugin != null and _editor_plugin.get_editor_interface() != null:
				_editor_plugin.get_editor_interface().get_resource_filesystem().scan()
		return

	var step: Dictionary = _cli_install_queue[_cli_install_queue_index]
	var pid := String(step["platform"])
	var include_init := bool(step["include_init"])
	var step_label := String(step["label"])
	_set_busy(true, step_label)
	_append_log("%s（档位：%s）..." % [step_label, _selected_profile()])

	var args := [
		"install-runtime",
		"--from-editor",
		"--platforms", pid,
		"--profile", _selected_profile(),
		"--version", _selected_version()
	]
	var mirror_url := _selected_mirror_url()
	if not mirror_url.is_empty():
		args.append("--base-url")
		args.append(mirror_url)
	if not include_init:
		args.append("--binaries-only")
	elif _starter_check != null and _starter_check.button_pressed:
		args.append("--with-starter")

	if _async_cli_runner_callback.is_valid():
		_async_cli_runner_callback.call(args, Callable(self, "_on_cli_install_step_finished"))
	elif _cli_runner_callback.is_valid():
		var res: Dictionary = _cli_runner_callback.call(args)
		_on_cli_install_step_finished(res)
	else:
		_append_log("错误：CLI 执行器未绑定。")
		_set_busy(false)


func _on_cli_install_step_finished(res: Dictionary) -> void:
	var step: Dictionary = _cli_install_queue[_cli_install_queue_index] if _cli_install_queue_index < _cli_install_queue.size() else {}
	var pid := String(step.get("platform", ""))
	if bool(res.get("ok", false)):
		var bins: Dictionary = res.get("binaries", {}) if res.get("binaries") is Dictionary else {}
		var from_repo: Array = bins.get("installedFromLocalRepo", []) if bins.get("installedFromLocalRepo") is Array else []
		var from_cache: Array = bins.get("installedFromCache", []) if bins.get("installedFromCache") is Array else []
		var downloaded: Array = bins.get("downloaded", []) if bins.get("downloaded") is Array else []
		_append_log("平台 [%s] 安装完成！（本地复用: %s | 缓存命中: %s | 网络下载: %s）" % [pid, str(from_repo), str(from_cache), str(downloaded)])
		var init_info: Variant = res.get("init", null)
		if init_info is Dictionary and not String(init_info.get("starterScript", "")).is_empty():
			_append_log("已生成首个示例脚本：%s" % String(init_info["starterScript"]))
		# 每装完一个平台立刻刷新界面，该平台状态行实时切为绿色「已安装」！
		_cli_install_queue_index += 1
		refresh_status()
		_run_next_cli_install_step()
	else:
		_set_busy(false)
		var err_text := String(res.get("output", res.get("error", "未知错误")))
		_append_log("平台 [%s] 安装失败：\n%s" % [pid, err_text])
		_append_log("提示：若离线或未发布公开 Release，请在「镜像地址 / 本地仓路径」填入你本机的 GodotTSX 源码目录路径再点一次即可秒装。")
		refresh_status()


func _build_download_urls(archive_name: String) -> Array:
	var urls := []
	var mirror := _selected_mirror_url()
	if not mirror.is_empty():
		urls.append("%s/%s" % [mirror, archive_name])
	var version := _selected_version()
	if version == "latest":
		urls.append("https://github.com/%s/releases/latest/download/%s" % [DEFAULT_RELEASE_REPO, archive_name])
	else:
		urls.append("https://github.com/%s/releases/download/%s/%s" % [DEFAULT_RELEASE_REPO, version.uri_encode(), archive_name])
	return urls


func _start_standalone_http_install(platform_ids: Array, include_project_init: bool) -> void:
	_pending_http_queue.clear()
	_pending_http_index = 0
	_pending_http_after_install_init = include_project_init

	var cache_dir := get_user_cache_root().path_join(_selected_version())
	DirAccess.make_dir_recursive_absolute(cache_dir)

	if include_project_init and _resolve_cli_path_including_custom_input().is_empty():
		_pending_http_queue.append({
			"kind": "toolchain",
			"platform": "toolchain",
			"archive": "godottsx-toolchain.tar.gz",
			"cache_path": cache_dir.path_join("godottsx-toolchain.tar.gz")
		})

	for pid in platform_ids:
		for spec in PLATFORM_MODULE_SPECS:
			if String(spec["id"]) == String(pid):
				var archive := String(spec["archive"])
				_pending_http_queue.append({
					"kind": "runtime",
					"platform": String(pid),
					"archive": archive,
					"cache_path": cache_dir.path_join(archive)
				})
				break

	if _progress_bar != null:
		_progress_bar.visible = true
		_progress_bar.value = 5.0
	_process_next_http_queue_item()


func _process_next_http_queue_item() -> void:
	if _pending_http_index >= _pending_http_queue.size():
		if _progress_bar != null:
			_progress_bar.value = 100.0
			_progress_bar.visible = false
		_finish_standalone_http_install()
		return

	var item: Dictionary = _pending_http_queue[_pending_http_index]
	var cache_path := String(item["cache_path"])
	if FileAccess.file_exists(cache_path):
		_append_log("命中本机全局缓存：%s，直接解压..." % cache_path)
		if _extract_cached_archive(item):
			_pending_http_index += 1
			_process_next_http_queue_item()
			return

	_pending_http_current_urls = _build_download_urls(String(item["archive"]))
	_pending_http_url_index = 0
	_try_download_current_url(item)


func _try_download_current_url(item: Dictionary) -> void:
	if _pending_http_url_index >= _pending_http_current_urls.size():
		_append_log("下载失败：%s 所有源均不可达。" % String(item["archive"]))
		_append_log("提示：可在「镜像地址 / 本地仓路径」填入自定义镜像 URL 或本机 GodotTSX 仓库目录后重试。")
		if _progress_bar != null:
			_progress_bar.visible = false
		_set_busy(false)
		refresh_status()
		return

	var url := String(_pending_http_current_urls[_pending_http_url_index])
	_append_log("正在下载 %s ..." % url)
	_http_request.download_file = String(item["cache_path"])
	var err := _http_request.request(url, PackedStringArray(["User-Agent: GodotTSX-Editor-Installer"]))
	if err != OK:
		_append_log("发起 HTTP 请求失败（错误码 %d），尝试下一个源..." % err)
		_pending_http_url_index += 1
		_try_download_current_url(item)


func _on_http_download_completed(result: int, response_code: int, _headers: PackedStringArray, _body: PackedByteArray) -> void:
	if _pending_http_index >= _pending_http_queue.size():
		return
	var item: Dictionary = _pending_http_queue[_pending_http_index]
	if result != HTTPRequest.RESULT_SUCCESS or response_code != 200:
		var cache_path := String(item["cache_path"])
		if FileAccess.file_exists(cache_path):
			DirAccess.remove_absolute(cache_path)
		_append_log("源返回 HTTP %d（result=%d），切换备用源..." % [response_code, result])
		_pending_http_url_index += 1
		_try_download_current_url(item)
		return

	_append_log("下载成功，正在校验并解压 %s ..." % String(item["archive"]))
	if not _extract_cached_archive(item):
		_set_busy(false)
		if _progress_bar != null:
			_progress_bar.visible = false
		refresh_status()
		return

	_pending_http_index += 1
	if _progress_bar != null:
		_progress_bar.value = minf(95.0, float(_pending_http_index) / maxf(1.0, float(_pending_http_queue.size())) * 90.0)
	_process_next_http_queue_item()


func _extract_cached_archive(item: Dictionary) -> bool:
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var cache_path := String(item["cache_path"])
	var stage_dir := OS.get_user_data_dir().path_join("godottsx_extract_stage_%d" % Time.get_ticks_msec())
	DirAccess.make_dir_recursive_absolute(stage_dir)
	var out := []
	var code := OS.execute("tar", PackedStringArray(["-xzf", cache_path, "-C", stage_dir]), out, true)
	if code != 0:
		_append_log("解压失败（tar exit=%d）：%s" % [code, "\n".join(out)])
		_remove_dir_recursive(stage_dir)
		return false

	if String(item["kind"]) == "toolchain":
		_copy_dir_recursive(stage_dir.path_join("libs/godottsx"), project_dir.path_join("libs/godottsx"))
		_copy_dir_recursive(stage_dir.path_join("addons/godottsx_runtime"), project_dir.path_join("addons/godottsx_runtime"))
	else:
		var demo_rt := stage_dir.path_join("godot-js-bridge-demo/addons/godottsx_runtime")
		var direct_rt := stage_dir.path_join("addons/godottsx_runtime")
		if DirAccess.dir_exists_absolute(demo_rt):
			_copy_dir_recursive(demo_rt, project_dir.path_join("addons/godottsx_runtime"))
		elif DirAccess.dir_exists_absolute(direct_rt):
			_copy_dir_recursive(direct_rt, project_dir.path_join("addons/godottsx_runtime"))
		var demo_tpl := stage_dir.path_join("godot-js-bridge-demo/export_templates")
		var direct_tpl := stage_dir.path_join("export_templates")
		if DirAccess.dir_exists_absolute(demo_tpl):
			_copy_dir_recursive(demo_tpl, project_dir.path_join("export_templates"))
		elif DirAccess.dir_exists_absolute(direct_tpl):
			_copy_dir_recursive(direct_tpl, project_dir.path_join("export_templates"))
	_remove_dir_recursive(stage_dir)
	return true


func _remove_dir_recursive(dir_path: String) -> void:
	if not DirAccess.dir_exists_absolute(dir_path):
		return
	var d := DirAccess.open(dir_path)
	if d == null:
		return
	d.list_dir_begin()
	var item := d.get_next()
	while not item.is_empty():
		if item != "." and item != "..":
			var full := dir_path.path_join(item)
			if d.current_is_dir():
				_remove_dir_recursive(full)
			else:
				DirAccess.remove_absolute(full)
		item = d.get_next()
	d.list_dir_end()
	DirAccess.remove_absolute(dir_path)


func _copy_dir_recursive(src_dir: String, dst_dir: String) -> void:
	if not DirAccess.dir_exists_absolute(src_dir):
		return
	DirAccess.make_dir_recursive_absolute(dst_dir)
	var d := DirAccess.open(src_dir)
	if d == null:
		return
	d.list_dir_begin()
	var item := d.get_next()
	while not item.is_empty():
		if item != "." and item != "..":
			var src := src_dir.path_join(item)
			var dst := dst_dir.path_join(item)
			if d.current_is_dir():
				_copy_dir_recursive(src, dst)
			else:
				DirAccess.copy_absolute(src, dst)
		item = d.get_next()
	d.list_dir_end()


func _finish_standalone_http_install() -> void:
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var tpl_gdext := project_dir.path_join("addons/godottsx_editor/templates/godottsx_runtime.gdextension.template")
	var dst_gdext := project_dir.path_join("addons/godottsx_runtime/godottsx_runtime.gdextension")
	if FileAccess.file_exists(tpl_gdext) and not FileAccess.file_exists(dst_gdext):
		DirAccess.make_dir_recursive_absolute(dst_gdext.get_base_dir())
		DirAccess.copy_absolute(tpl_gdext, dst_gdext)
	if _pending_http_after_install_init:
		var cli_path := _resolve_cli_path_including_custom_input()
		if not cli_path.is_empty():
			_write_cli_hint_if_needed(cli_path)
			_cli_install_queue = [{
				"platform": detect_host_platform_id(),
				"include_init": true,
				"label": "正在完成 TypeScript 工程初始化"
			}]
			_cli_install_queue_index = 0
			_cli_install_any_host_installed = true
			var init_args := ["init", "--from-editor", "--profile", _selected_profile()]
			if _starter_check != null and _starter_check.button_pressed:
				init_args.append("--with-starter")
			if _async_cli_runner_callback.is_valid():
				_async_cli_runner_callback.call(init_args, Callable(self, "_on_cli_install_step_finished"))
				return
	_set_busy(false)
	_append_log("独立模块安装完成！")
	refresh_status()
	if _cli_install_should_prompt_restart and _res_file_exists_on_disk(get_host_runtime_sentinel_res_path()) and not ClassDB.class_exists("GodotTSXRuntime"):
		call_deferred("_prompt_two_step_restart_confirmation")
	elif ClassDB.class_exists("GodotTSXRuntime") and _editor_plugin != null and _editor_plugin.get_editor_interface() != null:
		_editor_plugin.get_editor_interface().get_resource_filesystem().scan()


static func get_restart_confirmation_dialog_specs() -> Array:
	return [
		{
			"step": 1,
			"title": "安装完成 — 需要重启编辑器 (1/2)",
			"text": "GodotTSX 原生运行时与 TypeScript 工程配置已全部安装完成！\n\n由于 Godot 需要在启动阶段加载新安装的原生运行库，必须重启编辑器才能激活 GodotTSX 脚本语言。",
			"ok_text": "确认 (1/2)",
			"has_cancel": false
		},
		{
			"step": 2,
			"title": "最终确认 — 即将重启编辑器 (2/2)",
			"text": "点击下方按钮后将立即重启 Godot 编辑器并自动重新打开当前工程。\n\n重启完成后，即可直接在文件系统右键新建 GodotTSX (.ts) 脚本并在检查器中调试运行。",
			"ok_text": "确认并立即重启编辑器",
			"has_cancel": false
		}
	]


func _prompt_two_step_restart_confirmation() -> void:
	if DisplayServer.get_name() == "headless":
		return
	if not is_inside_tree():
		return
	_restart_step1_confirmed = false
	_restart_step2_confirmed = false
	var specs := get_restart_confirmation_dialog_specs()
	var s1: Dictionary = specs[0]
	if _restart_confirm_dialog_1 == null or not is_instance_valid(_restart_confirm_dialog_1):
		_restart_confirm_dialog_1 = AcceptDialog.new()
		_restart_confirm_dialog_1.name = "GodotTSXRestartConfirmStep1"
		_restart_confirm_dialog_1.exclusive = true
		_restart_confirm_dialog_1.unresizable = true
		_restart_confirm_dialog_1.dialog_close_on_escape = false
		_restart_confirm_dialog_1.confirmed.connect(_on_restart_step1_confirmed)
		_restart_confirm_dialog_1.canceled.connect(_on_restart_step1_closed_without_ok)
		add_child(_restart_confirm_dialog_1)
	_restart_confirm_dialog_1.title = String(s1["title"])
	_restart_confirm_dialog_1.dialog_text = String(s1["text"])
	_restart_confirm_dialog_1.ok_button_text = String(s1["ok_text"])
	_restart_confirm_dialog_1.popup_centered(Vector2i(500, 190))


func _on_restart_step1_closed_without_ok() -> void:
	if not _restart_step1_confirmed and _restart_confirm_dialog_1 != null and is_instance_valid(_restart_confirm_dialog_1):
		_restart_confirm_dialog_1.call_deferred("popup_centered", Vector2i(500, 190))


func _on_restart_step1_confirmed() -> void:
	_restart_step1_confirmed = true
	var specs := get_restart_confirmation_dialog_specs()
	var s2: Dictionary = specs[1]
	if _restart_confirm_dialog_2 == null or not is_instance_valid(_restart_confirm_dialog_2):
		_restart_confirm_dialog_2 = AcceptDialog.new()
		_restart_confirm_dialog_2.name = "GodotTSXRestartConfirmStep2"
		_restart_confirm_dialog_2.exclusive = true
		_restart_confirm_dialog_2.unresizable = true
		_restart_confirm_dialog_2.dialog_close_on_escape = false
		_restart_confirm_dialog_2.confirmed.connect(_on_restart_step2_confirmed)
		_restart_confirm_dialog_2.canceled.connect(_on_restart_step2_closed_without_ok)
		add_child(_restart_confirm_dialog_2)
	_restart_confirm_dialog_2.title = String(s2["title"])
	_restart_confirm_dialog_2.dialog_text = String(s2["text"])
	_restart_confirm_dialog_2.ok_button_text = String(s2["ok_text"])
	_restart_confirm_dialog_2.call_deferred("popup_centered", Vector2i(500, 190))


func _on_restart_step2_closed_without_ok() -> void:
	if not _restart_step2_confirmed and _restart_confirm_dialog_2 != null and is_instance_valid(_restart_confirm_dialog_2):
		_restart_confirm_dialog_2.call_deferred("popup_centered", Vector2i(500, 190))


func _on_restart_step2_confirmed() -> void:
	_restart_step2_confirmed = true
	_on_restart_editor_pressed()


func _on_restart_editor_pressed() -> void:
	if _editor_plugin != null and _editor_plugin.get_editor_interface() != null:
		_editor_plugin.get_editor_interface().restart_editor(true)


func _on_open_vscode_pressed() -> void:
	if _editor_plugin != null and _editor_plugin.has_method("open_project_in_vscode"):
		_editor_plugin.call("open_project_in_vscode", "")
