@tool
extends VBoxContainer

const I18n := preload("res://addons/godottsx_editor/godottsx_i18n.gd")


const DEFAULT_RELEASE_REPO := "feelnorth/GodotTSX"
const WEB_STATIC_MANAGED_RECORD_REL := ".godottsx/managed-web-template.json"
const WEB_STATIC_MANAGED_RECORD_SCHEMA := "godottsx-managed-web-template-v1"
const WEB_STATIC_TEMPLATE_REL := "export_templates/web_nothreads_release.zip"

const PLATFORM_MODULE_SPECS := [
	{
		"id": "windows",
		"label": "Windows 桌面端 (x64 V8)",
		"label_en": "Windows Desktop (x64 V8)",
		"sentinel": "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
		"archive": "godottsx-runtime-windows-x86_64.tar.gz",
		"desc": "Windows 编辑器运行与 .exe 发布必需",
		"desc_en": "Required for Windows editor runtime and .exe export"
	},
	{
		"id": "android",
		"label": "Android 移动端 (ARM64 / x64 V8)",
		"label_en": "Android Mobile (ARM64 / x64 V8)",
		"sentinel": "res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so",
		"archive": "godottsx-runtime-android.tar.gz",
		"desc": "导出 Android APK 时按需安装",
		"desc_en": "Install on demand when exporting Android APK / AAB"
	},
	{
		"id": "ios",
		"label": "iOS 移动端 (Device ARM64 + Simulator XCFramework)",
		"label_en": "iOS Mobile (Device ARM64 + Simulator XCFramework)",
		"sentinel": "res://addons/godottsx_runtime/bin/ios/release/libgodottsx_runtime.ios.template_release.xcframework/Info.plist",
		"archive": "godottsx-runtime-ios.tar.gz",
		"desc": "导出 iOS Xcode 工程时按需安装（系统内置 JSC）",
		"desc_en": "Install on demand when exporting iOS Xcode projects (system JSC)"
	},
	{
		"id": "web",
		"label": "WebGL2 H5 与国内 13 大小游戏 (Wasm)",
		"label_en": "WebGL2 HTML5 & Mini-Games (Wasm)",
		"sentinel": "res://addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm",
		"archive": "godottsx-runtime-web-wasm.tar.gz",
		"desc": "导出浏览器 H5、微信/抖音小游戏与快游戏时按需安装",
		"desc_en": "Install on demand when exporting browser HTML5 or Mini-Games"
	},
	{
		"id": "macos",
		"label": "macOS 通用桌面端 (Universal JSC)",
		"label_en": "macOS Universal Desktop (arm64 + x64 JSC)",
		"sentinel": "res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
		"archive": "godottsx-runtime-macos-universal.tar.gz",
		"desc": "macOS Apple Silicon + Intel 运行与导出",
		"desc_en": "Apple Silicon + Intel macOS runtime and export"
	},
	{
		"id": "linux",
		"label": "Linux x64 / Steam Deck (QuickJS-ng)",
		"label_en": "Linux x64 / Steam Deck (QuickJS-ng)",
		"sentinel": "res://addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
		"archive": "godottsx-runtime-linux-x86_64.tar.gz",
		"desc": "Linux 桌面与 SteamOS 运行与导出",
		"desc_en": "Linux desktop and SteamOS runtime and export"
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


static func _abs_file_non_empty(abs_path: String) -> bool:
	if abs_path.is_empty() or not FileAccess.file_exists(abs_path):
		return false
	var f := FileAccess.open(abs_path, FileAccess.READ)
	if f == null:
		return false
	var length := f.get_length()
	f.close()
	return length > 0


static func _res_file_exists_on_disk(res_path: String) -> bool:
	var abs_path := ProjectSettings.globalize_path(res_path)
	if not abs_path.is_empty() and _abs_file_non_empty(abs_path):
		return true
	return _abs_file_non_empty(res_path)


static func get_platform_required_res_paths(platform_id: String) -> Array:
	match platform_id:
		"windows":
			return [
				"res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll",
				"res://addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll"
			]
		"macos":
			return [
				"res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib",
				"res://addons/godottsx_runtime/bin/macos/debug/libgodottsx_runtime.dylib"
			]
		"linux":
			return [
				"res://addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
				"res://addons/godottsx_runtime/bin/linux/debug/libgodottsx_runtime.so"
			]
		"android":
			return ["res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so"]
		"ios":
			return [
				"res://addons/godottsx_runtime/bin/ios/release/libgodottsx_runtime.ios.template_release.xcframework/Info.plist",
				"res://addons/godottsx_runtime/bin/ios/release/libgodot-cpp.ios.template_release.xcframework/Info.plist",
				"res://addons/godottsx_runtime/bin/ios/debug/libgodottsx_runtime.ios.template_debug.xcframework/Info.plist",
				"res://addons/godottsx_runtime/bin/ios/debug/libgodot-cpp.ios.template_debug.xcframework/Info.plist"
			]
		"web":
			return ["res://addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm"]
	return []


static func is_platform_runtime_installed(platform_id: String) -> bool:
	var req_paths := get_platform_required_res_paths(platform_id)
	if req_paths.is_empty():
		return false
	for p in req_paths:
		if not _res_file_exists_on_disk(String(p)):
			return false
	return true


static func is_host_runtime_installed() -> bool:
	return is_platform_runtime_installed(detect_host_platform_id())


static func is_project_initialized_for_host() -> bool:
	var has_runtime := is_host_runtime_installed()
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
	win.title = I18n.t("GodotTSX 一键安装与环境向导 (Installer)", "GodotTSX One-Click Installer & Setup Wizard")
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
	header.text = I18n.t("GodotTSX 一键安装与环境向导", "GodotTSX One-Click Installer & Setup Wizard")
	header.add_theme_font_size_override("font_size", 18)
	add_child(header)

	_summary_banner = Label.new()
	_summary_banner.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_summary_banner.text = I18n.t("正在检测当前 Godot 工程与运行环境...", "Inspecting current Godot project and environment...")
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
	env_title.text = I18n.t("一、当前环境体检", "1. Environment Check")
	env_title.add_theme_font_size_override("font_size", 14)
	env_title.modulate = Color(0.86, 0.91, 0.98)
	env_box.add_child(env_title)

	var env_grid := GridContainer.new()
	env_grid.columns = 2
	env_grid.add_theme_constant_override("h_separation", 16)
	env_grid.add_theme_constant_override("v_separation", 5)
	env_box.add_child(env_grid)

	var env_rows := [
		["godot", I18n.t("Godot 引擎版本", "Godot Engine")],
		["node", I18n.t("Node.js 环境 (>= v20)", "Node.js (>= v20)")],
		["host_runtime", I18n.t("当前系统原生运行时", "Host Native Runtime")],
		["gdext_loaded", I18n.t("GodotTSX 脚本语言激活状态", "GodotTSX ScriptLanguage")],
		["ts_project", I18n.t("TypeScript 工程配置与 .d.ts", "TypeScript Config & .d.ts")],
		["cli", I18n.t("GodotTSX 工具链入口", "GodotTSX Toolchain CLI")]
	]
	for row in env_rows:
		var k_lbl := Label.new()
		k_lbl.text = I18n.t("%s：" % String(row[1]), "%s:" % String(row[1]))
		k_lbl.custom_minimum_size.x = 210
		env_grid.add_child(k_lbl)

		var v_lbl := Label.new()
		v_lbl.text = I18n.t("检测中...", "Checking...")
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
	cfg_title.text = I18n.t("二、安装源与工程选项", "2. Source & Project Options")
	cfg_title.add_theme_font_size_override("font_size", 14)
	cfg_title.modulate = Color(0.86, 0.91, 0.98)
	cfg_box.add_child(cfg_title)

	var cfg_grid := GridContainer.new()
	cfg_grid.columns = 2
	cfg_grid.add_theme_constant_override("h_separation", 14)
	cfg_grid.add_theme_constant_override("v_separation", 8)
	cfg_box.add_child(cfg_grid)

	var profile_lbl := Label.new()
	profile_lbl.text = I18n.t("原生绑定档位：", "Binding Profile:")
	profile_lbl.custom_minimum_size.x = 180
	cfg_grid.add_child(profile_lbl)

	_profile_option = OptionButton.new()
	_profile_option.add_item(I18n.t("speed（推荐，V8 高性能直通）", "speed (Recommended, V8 fast-path)"), 0)
	_profile_option.add_item(I18n.t("compact（更小体积）", "compact (Smaller binary size)"), 1)
	_profile_option.selected = 0
	cfg_grid.add_child(_profile_option)

	var source_lbl := Label.new()
	source_lbl.text = I18n.t("安装来源：", "Install Source:")
	cfg_grid.add_child(source_lbl)

	_source_option = OptionButton.new()
	_source_option.add_item(I18n.t("自动优先（本机缓存/本地源码仓 → 自定义源 → GitHub Releases）", "Auto (Local cache/repo -> Mirror -> GitHub Releases)"), 0)
	_source_option.add_item("GitHub Releases (github.com/feelnorth/GodotTSX)", 1)
	_source_option.add_item(I18n.t("自定义镜像 URL 或本地 GodotTSX 源码目录", "Custom mirror URL or local GodotTSX checkout"), 2)
	_source_option.selected = 0
	cfg_grid.add_child(_source_option)

	var mirror_lbl := Label.new()
	mirror_lbl.text = I18n.t("镜像地址 / 本地仓路径：", "Mirror URL / Local Path:")
	cfg_grid.add_child(mirror_lbl)

	_mirror_or_repo_input = LineEdit.new()
	_mirror_or_repo_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mirror_or_repo_input.placeholder_text = I18n.t("留空走默认；可填 https://镜像地址 或本机 E:/.../GodotTSX 目录", "Optional: https://mirror-url or local GodotTSX folder")
	_mirror_or_repo_input.text = OS.get_environment("GODOTTSX_BINARY_MIRROR_URL").strip_edges()
	cfg_grid.add_child(_mirror_or_repo_input)

	var ver_lbl := Label.new()
	ver_lbl.text = I18n.t("发行版本标签：", "Release Tag:")
	cfg_grid.add_child(ver_lbl)

	_version_input = LineEdit.new()
	_version_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_version_input.text = OS.get_environment("GODOTTSX_RELEASE_TAG").strip_edges()
	if _version_input.text.is_empty():
		_version_input.text = "latest"
	cfg_grid.add_child(_version_input)

	var cache_lbl := Label.new()
	cache_lbl.text = I18n.t("本机全局缓存目录：", "Global Cache Dir:")
	cfg_grid.add_child(cache_lbl)

	var cache_val := Label.new()
	cache_val.text = I18n.t(
		"%s（下载一次，所有新项目自动秒级复用）" % get_user_cache_root(),
		"%s (download once, reused across all projects)" % get_user_cache_root()
	)
	cache_val.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	cfg_grid.add_child(cache_val)

	var check_row := HFlowContainer.new()
	check_row.add_theme_constant_override("h_separation", 18)
	cfg_box.add_child(check_row)

	_starter_check = CheckBox.new()
	_starter_check.text = I18n.t("空白工程自动生成示例脚本 (scripts/HelloGodotTSX.ts)", "Generate starter script (scripts/HelloGodotTSX.ts)")
	_starter_check.button_pressed = true
	check_row.add_child(_starter_check)

	_auto_prompt_check = CheckBox.new()
	_auto_prompt_check.text = I18n.t("项目缺少运行时时自动弹出本向导", "Auto-open wizard when runtime is missing")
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
	mod_title.text = I18n.t("三、平台运行时模块（当前系统默认必选，其他平台可勾选一起装或稍后按需装）", "3. Platform Runtime Modules (Host required; others optional on demand)")
	mod_title.add_theme_font_size_override("font_size", 14)
	mod_title.modulate = Color(0.86, 0.91, 0.98)
	mod_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mod_header_row.add_child(mod_title)

	_select_all_modules_btn = Button.new()
	_select_all_modules_btn.text = I18n.t("全选全部平台", "Select All")
	_select_all_modules_btn.pressed.connect(_on_select_all_modules_pressed)
	mod_header_row.add_child(_select_all_modules_btn)

	_select_host_only_btn = Button.new()
	_select_host_only_btn.text = I18n.t("仅选当前系统", "Host Only")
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
		cb.tooltip_text = I18n.t(
			"当前电脑系统运行库为编辑器运行必需项" if is_host else "勾选后将随「一键安装所选平台」一并安装，也可留待以后按需安装",
			"Host OS runtime is required for the Godot Editor" if is_host else "Check to install together, or install on demand later"
		)
		cb.toggled.connect(func(_pressed: bool): _update_primary_action_button())
		row.add_child(cb)
		_module_checkboxes[pid] = cb

		var name_col := VBoxContainer.new()
		name_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(name_col)

		var spec_label := I18n.t(String(spec["label"]), String(spec.get("label_en", spec["label"])))
		var title_lbl := Label.new()
		title_lbl.text = (I18n.t("%s  [当前系统 · 必选]" % spec_label, "%s  [Host · Required]" % spec_label)) if is_host else spec_label
		if is_host:
			title_lbl.modulate = Color(0.55, 0.85, 1.0)
		name_col.add_child(title_lbl)

		var desc_lbl := Label.new()
		desc_lbl.text = I18n.t(String(spec["desc"]), String(spec.get("desc_en", spec["desc"])))
		desc_lbl.modulate = Color(0.75, 0.78, 0.84)
		name_col.add_child(desc_lbl)

		var status_lbl := Label.new()
		status_lbl.custom_minimum_size.x = 96
		status_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		status_lbl.text = I18n.t("检测中...", "Checking...")
		row.add_child(status_lbl)
		_module_status_labels[pid] = status_lbl

		var install_btn := Button.new()
		install_btn.custom_minimum_size.x = 96
		install_btn.text = I18n.t("单独安装", "Install")
		install_btn.pressed.connect(_on_install_single_module_pressed.bind(pid))
		row.add_child(install_btn)
		_module_install_buttons[pid] = install_btn

	# 4. 主操作按钮栏
	var action_bar := HBoxContainer.new()
	action_bar.add_theme_constant_override("separation", 10)
	add_child(action_bar)

	_install_all_btn = Button.new()
	_install_all_btn.text = I18n.t("一键安装所选平台并初始化项目", "Install Selected & Initialize Project")
	_install_all_btn.custom_minimum_size = Vector2(250, 38)
	_style_highlight_button(_install_all_btn, Color(0.15, 0.42, 0.85), Color(0.22, 0.50, 0.93), Color(0.32, 0.60, 0.98))
	_install_all_btn.pressed.connect(_on_one_click_install_pressed)
	action_bar.add_child(_install_all_btn)

	_restart_editor_btn = Button.new()
	_restart_editor_btn.text = I18n.t("重启编辑器激活插件", "Restart Editor to Activate")
	_restart_editor_btn.custom_minimum_size = Vector2(180, 38)
	_style_highlight_button(_restart_editor_btn, Color(0.13, 0.58, 0.34), Color(0.18, 0.68, 0.41), Color(0.28, 0.78, 0.50))
	_restart_editor_btn.pressed.connect(_prompt_two_step_restart_confirmation)
	action_bar.add_child(_restart_editor_btn)

	_recheck_btn = Button.new()
	_recheck_btn.text = I18n.t("重新检测", "Recheck")
	_recheck_btn.pressed.connect(refresh_status)
	action_bar.add_child(_recheck_btn)

	_open_node_btn = Button.new()
	_open_node_btn.text = I18n.t("下载 Node.js", "Download Node.js")
	_open_node_btn.visible = false
	_open_node_btn.pressed.connect(func(): OS.shell_open("https://nodejs.org/"))
	action_bar.add_child(_open_node_btn)

	_open_vscode_btn = Button.new()
	_open_vscode_btn.text = I18n.t("在 VS Code 中打开", "Open in VS Code")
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
	_log_box.text = I18n.t(
		"就绪：点击「一键安装并初始化当前项目」即可自动补齐当前系统原生运行时与 TypeScript 工程配置。",
		"Ready: click 'Install Selected & Initialize Project' to download the host native runtime and initialize TypeScript files."
	)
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
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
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
	var project_dir := ProjectSettings.globalize_path("res://").replace("\\", "/").strip_edges().trim_suffix("/")
	var norm_cli := cli_path.replace("\\", "/")
	if not project_dir.is_empty() and norm_cli.begins_with(project_dir + "/libs/godottsx/"):
		return
	var hint_path := "res://addons/godottsx_editor/godottsx_cli_hint.json"
	var wf := FileAccess.open(hint_path, FileAccess.WRITE)
	if wf != null:
		wf.store_string(JSON.stringify({"cliPath": norm_cli}, "  ") + "\n")


func refresh_status() -> void:
	var ver := Engine.get_version_info()
	var major := int(ver.get("major", 0))
	var minor := int(ver.get("minor", 0))
	var patch := int(ver.get("patch", 0))
	var godot_ok := major > 4 or (major == 4 and minor >= 6)
	_set_env_label(
		"godot",
		"%s Godot %d.%d.%d" % [I18n.t("[已就绪]", "[Ready]") if godot_ok else I18n.t("[建议升级]", "[Upgrade]"), major, minor, patch],
		godot_ok
	)

	var node_info := _detect_node_version()
	var node_ok := bool(node_info.get("ok", false))
	if node_ok:
		_set_env_label("node", "%s Node.js %s" % [I18n.t("[已就绪]", "[Ready]"), String(node_info["version"])], true)
	elif not String(node_info.get("version", "")).is_empty():
		_set_env_label(
			"node",
			I18n.t("[版本过低] 当前 %s（需要 >= v20.0.0）", "[Too Old] Found %s (requires >= v20.0.0)") % String(node_info["version"]),
			false
		)
	else:
		_set_env_label("node", I18n.t("[未安装] 未检测到 node 命令，请安装 Node.js 20+", "[Missing] node not found; please install Node.js 20+"), false)
	if _open_node_btn != null:
		_open_node_btn.visible = not node_ok

	var host_id := detect_host_platform_id()
	var host_installed := is_host_runtime_installed()
	_set_env_label(
		"host_runtime",
		(I18n.t("[已安装] %s 原生运行时就绪", "[Installed] %s native runtime ready") % host_id) if host_installed else (I18n.t("[未安装] 缺少 %s 原生运行时，点击下方一键安装", "[Missing] %s native runtime not installed yet") % host_id),
		host_installed
	)

	var gdext_loaded := ClassDB.class_exists("GodotTSXRuntime")
	if gdext_loaded:
		_set_env_label("gdext_loaded", I18n.t("[已激活] GodotTSX 原生脚本语言已加载", "[Active] GodotTSX native ScriptLanguage loaded"), true)
	elif host_installed:
		_set_env_label("gdext_loaded", I18n.t("[待重启] 二进制已安装，点击「重启编辑器激活插件」生效", "[Restart Required] Runtime installed; restart editor to activate"), false)
	else:
		_set_env_label("gdext_loaded", I18n.t("[未激活] 请先一键安装当前系统原生运行时", "[Inactive] Install host native runtime first"), false)

	var has_tsconfig := _res_file_exists_on_disk("res://tsconfig.json")
	var has_types := _res_file_exists_on_disk("res://libs/godottsx/types/godot.d.ts")
	var has_launch := _res_file_exists_on_disk("res://.vscode/launch.json")
	var ts_ready := has_tsconfig and has_types
	_set_env_label(
		"ts_project",
		I18n.t("[已就绪] tsconfig.json / .d.ts / VS Code 配置齐全", "[Ready] tsconfig.json / .d.ts / VS Code config ready") if (ts_ready and has_launch) else (I18n.t("[已就绪] 类型与配置已就绪", "[Ready] TypeScript types and config ready") if ts_ready else I18n.t("[待初始化] 缺少 tsconfig.json 或 libs/godottsx/.d.ts", "[Not Initialized] Missing tsconfig.json or libs/godottsx/.d.ts")),
		ts_ready
	)

	var cli_path := _resolve_cli_path_including_custom_input()
	if not cli_path.is_empty():
		_set_env_label("cli", "%s %s" % [I18n.t("[已就绪]", "[Ready]"), cli_path], true)
	else:
		_set_env_label("cli", I18n.t("[将自动下载] 独立插件模式（一键安装时自动拉取轻量工具链）", "[Auto-Download] Standalone addon mode (downloads toolchain on install)"), false)

	for spec in PLATFORM_MODULE_SPECS:
		var pid := String(spec["id"])
		var installed := is_platform_runtime_installed(pid)
		var lbl: Label = _module_status_labels.get(pid)
		var btn: Button = _module_install_buttons.get(pid)
		var cb: CheckBox = _module_checkboxes.get(pid)
		if lbl != null:
			lbl.text = I18n.t("已安装", "Installed") if installed else I18n.t("未安装", "Not Installed")
			lbl.modulate = Color(0.45, 0.90, 0.55) if installed else Color(0.88, 0.72, 0.35)
		if btn != null:
			btn.text = I18n.t("重新安装", "Reinstall") if installed else I18n.t("单独安装", "Install")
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
		_summary_banner.text = I18n.t(
			"当前项目已完全就绪：可以直接在左侧文件系统右键「新建脚本 (GodotTSX)」编写 .ts 并按 F5 运行（后台已自动开启保存增量编译）。",
			"Project ready: right-click in FileSystem -> New Script (GodotTSX) to create .ts scripts and press F5 to run (auto incremental build enabled)."
		)
		_summary_banner.modulate = Color(0.45, 0.92, 0.55)
	elif host_installed and ts_ready and not gdext_loaded:
		_summary_banner.text = I18n.t(
			"安装已完成！请点击下方「重启编辑器激活插件」，重启后即可在脚本创建和检查器中直接使用 GodotTSX。",
			"Installation complete! Click 'Restart Editor to Activate' below to enable GodotTSX in the editor."
		)
		_summary_banner.modulate = Color(0.95, 0.80, 0.35)
	else:
		_summary_banner.text = I18n.t(
			"检测到当前工程尚未完成 GodotTSX 初始化。点击下方「一键安装并初始化当前项目」，全自动拉取运行库并配置工程。",
			"GodotTSX is not initialized in this project yet. Click 'Install Selected & Initialize Project' below to set up automatically."
		)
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
	for pid in get_selected_platform_ids():
		if not is_platform_runtime_installed(String(pid)):
			missing.append(String(pid))
	return missing


func _update_primary_action_button() -> void:
	if _install_all_btn == null:
		return
	var ts_ready := _res_file_exists_on_disk("res://tsconfig.json") and _res_file_exists_on_disk("res://libs/godottsx/types/godot.d.ts")
	var missing_selected := get_selected_missing_platform_ids()
	if not ts_ready:
		_install_all_btn.text = I18n.t("一键安装所选平台并初始化项目", "Install Selected & Initialize Project")
		_install_all_btn.disabled = _busy
	elif missing_selected.size() > 0:
		_install_all_btn.text = I18n.t("安装新增勾选平台 (%d 项)", "Install Selected Modules (%d)") % missing_selected.size()
		_install_all_btn.disabled = _busy
	else:
		_install_all_btn.text = I18n.t("所选平台均已安装", "All Selected Installed")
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
		var needs_restart := _cli_install_any_host_installed and is_host_runtime_installed() and not ClassDB.class_exists("GodotTSXRuntime")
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
		var starter_path := ""
		if init_info is Dictionary:
			starter_path = String(init_info.get("starterScript", ""))
		elif res.has("starterScript"):
			starter_path = String(res.get("starterScript", ""))
		if not starter_path.is_empty():
			_append_log("已生成首个示例脚本：%s" % starter_path)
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

	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var needs_toolchain := include_project_init or platform_ids.has("web")
	var missing_cli := _resolve_cli_path_including_custom_input().is_empty()
	var missing_web_validator := platform_ids.has("web") and _resolve_web_static_validator_path(project_dir).is_empty()
	if needs_toolchain and (missing_cli or missing_web_validator):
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


func _copy_file_safe(src: String, dst: String) -> bool:
	if src.replace("\\", "/") == dst.replace("\\", "/"):
		return true
	var dst_dir := dst.get_base_dir()
	if not dst_dir.is_empty():
		var mk_err := DirAccess.make_dir_recursive_absolute(dst_dir)
		if mk_err != OK and not DirAccess.dir_exists_absolute(dst_dir):
			_append_log("创建目录失败（错误码 %d）：%s" % [mk_err, dst_dir])
			return false
	var err := DirAccess.copy_absolute(src, dst)
	if err == OK:
		return true
	if OS.get_name() == "Windows" and FileAccess.file_exists(dst):
		var parked := dst_dir.path_join(".jsb-locked-%d-%s" % [Time.get_ticks_usec(), dst.get_file()])
		if DirAccess.rename_absolute(dst, parked) == OK:
			err = DirAccess.copy_absolute(src, dst)
			if err == OK:
				return true
	_append_log("复制文件失败（错误码 %d）：%s -> %s" % [err, src, dst])
	return false


func _stage_has_platform_payload(stage_dir: String, rt_src: String, platform_id: String) -> bool:
	match platform_id:
		"windows":
			var speed_dll := stage_dir.path_join(".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll")
			if _abs_file_non_empty(speed_dll):
				return true
			if not rt_src.is_empty():
				if _abs_file_non_empty(rt_src.path_join("bin/windows/release-v8/godottsx_runtime.dll")):
					return true
				if _abs_file_non_empty(rt_src.path_join("bin/windows/release/godottsx_runtime.dll")):
					return true
			return false
		"macos":
			return not rt_src.is_empty() and _abs_file_non_empty(rt_src.path_join("bin/macos/release/libgodottsx_runtime.dylib"))
		"linux":
			return not rt_src.is_empty() and _abs_file_non_empty(rt_src.path_join("bin/linux/release/libgodottsx_runtime.so"))
		"android":
			var speed_so := stage_dir.path_join(".generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so")
			if _abs_file_non_empty(speed_so):
				return true
			if not rt_src.is_empty():
				if _abs_file_non_empty(rt_src.path_join("bin/android/release-v8/arm64/libgodottsx_runtime.so")):
					return true
				if _abs_file_non_empty(rt_src.path_join("bin/android/release/arm64/libgodottsx_runtime.so")):
					return true
			return false
		"ios":
			return (
				not rt_src.is_empty()
				and _abs_file_non_empty(rt_src.path_join("bin/ios/release/libgodottsx_runtime.ios.template_release.xcframework/Info.plist"))
				and _abs_file_non_empty(rt_src.path_join("bin/ios/release/libgodot-cpp.ios.template_release.xcframework/Info.plist"))
				and _abs_file_non_empty(rt_src.path_join("bin/ios/debug/libgodottsx_runtime.ios.template_debug.xcframework/Info.plist"))
				and _abs_file_non_empty(rt_src.path_join("bin/ios/debug/libgodot-cpp.ios.template_debug.xcframework/Info.plist"))
			)
		"web":
			return not rt_src.is_empty() and _abs_file_non_empty(rt_src.path_join("bin/web/release/godottsx_runtime.wasm"))
	return false


func _activate_extracted_platform_profile(project_dir: String, platform_id: String) -> bool:
	var bin_root := project_dir.path_join("addons/godottsx_runtime/bin")
	if platform_id == "windows":
		var win_root := bin_root.path_join("windows")
		var prof := _selected_profile()
		var speed_src := win_root.path_join("release-v8-speed/godottsx_runtime.dll")
		var compact_src := win_root.path_join("release-v8/godottsx_runtime.dll")
		var rel_src := win_root.path_join("release/godottsx_runtime.dll")
		var chosen := ""
		if prof == "speed" and _abs_file_non_empty(speed_src):
			chosen = speed_src
		elif prof == "compact" and _abs_file_non_empty(compact_src):
			chosen = compact_src
		elif _abs_file_non_empty(rel_src):
			chosen = rel_src
		if chosen.is_empty():
			return false
		for sub in ["release", "debug"]:
			var dst := win_root.path_join("%s/godottsx_runtime.dll" % sub)
			if not _copy_file_safe(chosen, dst):
				return false
			if _abs_file_non_empty(chosen + ".provenance.json"):
				if not _copy_file_safe(chosen + ".provenance.json", dst + ".provenance.json"):
					return false
		return is_platform_runtime_installed("windows")
	if platform_id == "macos" or platform_id == "linux":
		var lib_name := "libgodottsx_runtime.dylib" if platform_id == "macos" else "libgodottsx_runtime.so"
		var rel_src := bin_root.path_join("%s/release/%s" % [platform_id, lib_name])
		var dbg_dst := bin_root.path_join("%s/debug/%s" % [platform_id, lib_name])
		if _abs_file_non_empty(rel_src) and not _abs_file_non_empty(dbg_dst):
			if not _copy_file_safe(rel_src, dbg_dst):
				return false
			if _abs_file_non_empty(rel_src + ".provenance.json"):
				if not _copy_file_safe(rel_src + ".provenance.json", dbg_dst + ".provenance.json"):
					return false
		return is_platform_runtime_installed(platform_id)
	return is_platform_runtime_installed(platform_id)


func _scan_dir_for_web_static_templates(dir_path: String, out_list: Array, seen: Dictionary) -> void:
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
				_scan_dir_for_web_static_templates(full, out_list, seen)
			elif item.to_lower() == "web_nothreads_release.zip":
				var norm := full.replace("\\", "/")
				if not seen.has(norm):
					seen[norm] = true
					out_list.append(full)
		item = d.get_next()
	d.list_dir_end()


func _find_staged_web_static_templates(stage_dir: String) -> Array:
	var found: Array = []
	var seen: Dictionary = {}
	var direct_candidates := [
		stage_dir.path_join("godot-js-bridge-demo/export_templates/web_nothreads_release.zip"),
		stage_dir.path_join("export_templates/web_nothreads_release.zip")
	]
	for p in direct_candidates:
		var path_str := String(p)
		if FileAccess.file_exists(path_str):
			var norm := path_str.replace("\\", "/")
			if not seen.has(norm):
				seen[norm] = true
				found.append(path_str)
	_scan_dir_for_web_static_templates(stage_dir.path_join("godot-js-bridge-demo/export_templates"), found, seen)
	_scan_dir_for_web_static_templates(stage_dir.path_join("export_templates"), found, seen)
	return found


func _resolve_web_static_validator_path(project_dir: String) -> String:
	var candidates := [
		project_dir.path_join("libs/godottsx/tools/godottsx-cli/web-export-preset.cjs")
	]
	var cli_path := _resolve_cli_path_including_custom_input()
	if not cli_path.is_empty():
		candidates.append(cli_path.get_base_dir().path_join("web-export-preset.cjs"))
	for cand in candidates:
		var script_path := String(cand)
		if _abs_file_non_empty(script_path):
			return script_path
	return ""


func _validate_staged_web_static_template(zip_path: String, project_dir: String) -> Dictionary:
	if not _abs_file_non_empty(zip_path):
		return {"ok": false, "error": "Web 静态导出模板压缩包为空或不存在"}

	# 含静态模板 ZIP 时必须通过唯一规范校验器（web-export-preset.cjs --validate-zip，含 WebAssembly.Module 完整编译校验）
	var script_path := _resolve_web_static_validator_path(project_dir)
	if script_path.is_empty():
		return {
			"ok": false,
			"error": "未找到完整的 Web 静态模板校验脚本（libs/godottsx/tools/godottsx-cli/web-export-preset.cjs），无法完成静态模板完整性校验，已拒绝写入项目文件。请先安装、更新或修复 GodotTSX 工具链后重试。"
		}

	var v_out := []
	var v_code := OS.execute("node", PackedStringArray([script_path, "--validate-zip", zip_path]), v_out, true)
	var v_text := "\n".join(v_out).strip_edges()
	if v_code == -1:
		return {
			"ok": false,
			"error": "无法运行 Node.js 或静态模板校验脚本（web-export-preset.cjs），无法验证 Web 静态导出模板，已拒绝写入项目文件。请确认已安装 Node.js 20+ 并安装、更新或修复 GodotTSX 工具链后重试。"
		}
	if v_code != 0:
		return {
			"ok": false,
			"error": v_text if not v_text.is_empty() else "Web 静态模板完整校验失败（web-export-preset.cjs 退出码 %d），已拒绝写入项目文件。请检查归档或更新工具链后重试。" % v_code
		}
	var dec := JSON.new()
	if dec.parse(v_text) != OK or not (dec.data is Dictionary) or not bool(dec.data.get("ok", false)) or not bool(dec.data.get("valid", false)):
		return {
			"ok": false,
			"error": "Web 静态模板校验脚本未返回有效的完整通过结果，已拒绝写入项目文件。请先更新或修复 GodotTSX 工具链后重试。"
		}
	return {"ok": true, "error": ""}


func _read_managed_web_template_record(project_dir: String) -> Dictionary:
	var rec_path := project_dir.path_join(WEB_STATIC_MANAGED_RECORD_REL)
	if not FileAccess.file_exists(rec_path):
		return {}
	var rf := FileAccess.open(rec_path, FileAccess.READ)
	if rf == null:
		return {}
	var raw := rf.get_as_text()
	rf.close()
	var dec := JSON.new()
	if dec.parse(raw) != OK or not (dec.data is Dictionary):
		return {}
	var d: Dictionary = dec.data
	if String(d.get("schema", "")) != WEB_STATIC_MANAGED_RECORD_SCHEMA:
		return {}
	if String(d.get("relativePath", "")) != WEB_STATIC_TEMPLATE_REL:
		return {}
	var sha := String(d.get("sha256", "")).strip_edges().to_lower()
	if sha.length() != 64:
		return {}
	return d


func _write_managed_web_template_record(project_dir: String, template_abs_path: String) -> bool:
	var sha := FileAccess.get_sha256(template_abs_path).strip_edges().to_lower()
	if sha.length() != 64:
		return false
	var rf := FileAccess.open(template_abs_path, FileAccess.READ)
	if rf == null:
		return false
	var byte_len := rf.get_length()
	rf.close()
	var rec_path := project_dir.path_join(WEB_STATIC_MANAGED_RECORD_REL)
	DirAccess.make_dir_recursive_absolute(rec_path.get_base_dir())
	var wf := FileAccess.open(rec_path, FileAccess.WRITE)
	if wf == null:
		return false
	var payload := {
		"schema": WEB_STATIC_MANAGED_RECORD_SCHEMA,
		"relativePath": WEB_STATIC_TEMPLATE_REL,
		"sha256": sha,
		"bytes": byte_len,
		"installedBy": "panel"
	}
	wf.store_string(JSON.stringify(payload, "  ") + "\n")
	wf.close()
	return true


func _check_target_web_template_write_safety(project_dir: String, staged_zip_path: String) -> Dictionary:
	var dst_path := project_dir.path_join(WEB_STATIC_TEMPLATE_REL)
	if not FileAccess.file_exists(dst_path):
		return {"action": "write-new", "conflict": false, "error": ""}
	var existing_sha := FileAccess.get_sha256(dst_path).strip_edges().to_lower()
	var staged_sha := FileAccess.get_sha256(staged_zip_path).strip_edges().to_lower()
	if not existing_sha.is_empty() and existing_sha == staged_sha:
		return {"action": "reuse-identical", "conflict": false, "error": ""}
	var rec := _read_managed_web_template_record(project_dir)
	var rec_sha := String(rec.get("sha256", "")).strip_edges().to_lower()
	if not rec.is_empty() and not existing_sha.is_empty() and rec_sha == existing_sha:
		return {"action": "upgrade-managed", "conflict": false, "error": ""}
	var reason := "项目内 export_templates/web_nothreads_release.zip 已被用户手动修改" if not rec.is_empty() else "项目内已存在非 GodotTSX 受管归属的同名 export_templates/web_nothreads_release.zip"
	return {
		"action": "conflict",
		"conflict": true,
		"error": "%s（与本次发行模板内容不同），已拒绝写入并原样保留现有模板与运行库。下一步：如需保留自备模板请改放自定义文件名并在 export_presets.cfg 中指定；如需改用官方静态模板，请先备份并移除现有同名文件后重试。" % reason
	}


func _extract_cached_archive(item: Dictionary) -> bool:
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var cache_path := String(item.get("cache_path", ""))
	if not _abs_file_non_empty(cache_path):
		_append_log("解压失败：归档文件不存在或为空：%s" % cache_path)
		return false
	var stage_dir := OS.get_user_data_dir().path_join("godottsx_extract_stage_%d" % Time.get_ticks_usec())
	if DirAccess.make_dir_recursive_absolute(stage_dir) != OK and not DirAccess.dir_exists_absolute(stage_dir):
		_append_log("解压失败：无法创建临时解包目录：%s" % stage_dir)
		return false
	var out := []
	var code := OS.execute("tar", PackedStringArray(["-xzf", cache_path, "-C", stage_dir]), out, true)
	if code != 0:
		_append_log("解压失败（tar exit=%d）：%s" % [code, "\n".join(out)])
		_remove_dir_recursive(stage_dir)
		return false

	var ok := true
	if String(item.get("kind", "")) == "toolchain":
		var stage_cli := stage_dir.path_join("libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs")
		var stage_manifest := stage_dir.path_join("libs/godottsx/prebuilt/toolchain-manifest.json")
		if not _abs_file_non_empty(stage_cli) or not _abs_file_non_empty(stage_manifest):
			_append_log("解压失败：工具链归档缺少必需的 CLI 或清单文件。")
			ok = false
		else:
			ok = _copy_dir_recursive(stage_dir.path_join("libs/godottsx"), project_dir.path_join("libs/godottsx"))
			if ok and not _abs_file_non_empty(project_dir.path_join("libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs")):
				_append_log("解压失败：工具链 CLI 复制后无效。")
				ok = false
	else:
		var platform_id := String(item.get("platform", "")).strip_edges().to_lower()
		var demo_rt := stage_dir.path_join("godot-js-bridge-demo/addons/godottsx_runtime")
		var direct_rt := stage_dir.path_join("addons/godottsx_runtime")
		var rt_src := demo_rt if DirAccess.dir_exists_absolute(demo_rt) else (direct_rt if DirAccess.dir_exists_absolute(direct_rt) else "")
		var staged_web_tpl := ""
		var web_write_safety: Dictionary = {}
		if not platform_id.is_empty() and not _stage_has_platform_payload(stage_dir, rt_src, platform_id):
			_append_log("解压失败：归档 %s 未包含有效的 %s 平台运行时文件。" % [String(item.get("archive", "")), platform_id])
			ok = false
		if ok and (platform_id.is_empty() or platform_id == "web"):
			var staged_candidates := _find_staged_web_static_templates(stage_dir)
			if staged_candidates.size() > 1:
				_append_log("解压失败：Web 归档包含多份重复静态导出模板候选（已拒绝写入项目）。")
				ok = false
			elif staged_candidates.size() == 1:
				staged_web_tpl = String(staged_candidates[0])
				var tpl_check := _validate_staged_web_static_template(staged_web_tpl, project_dir)
				if not bool(tpl_check.get("ok", false)):
					_append_log("解压失败：Web 静态导出模板校验未通过（已拒绝写入项目文件）：%s" % String(tpl_check.get("error", "")))
					ok = false
				else:
					web_write_safety = _check_target_web_template_write_safety(project_dir, staged_web_tpl)
					if bool(web_write_safety.get("conflict", false)):
						_append_log("安装已拒绝（目标同名模板冲突）：%s" % String(web_write_safety.get("error", "")))
						ok = false
		if ok and not rt_src.is_empty():
			ok = _copy_dir_recursive(rt_src, project_dir.path_join("addons/godottsx_runtime"))
		if ok:
			for speed_plat in ["windows", "android"]:
				var speed_src := stage_dir.path_join(".generated-checks/native-runtime-speed/%s/release-v8-speed" % speed_plat)
				if DirAccess.dir_exists_absolute(speed_src):
					if not _copy_dir_recursive(speed_src, project_dir.path_join("addons/godottsx_runtime/bin/%s/release-v8-speed" % speed_plat)):
						ok = false
						break
		if ok and (platform_id.is_empty() or platform_id == "web"):
			if not staged_web_tpl.is_empty():
				var dst_web_tpl := project_dir.path_join(WEB_STATIC_TEMPLATE_REL)
				var write_action := String(web_write_safety.get("action", "write-new"))
				if write_action == "reuse-identical":
					_append_log("已确认现有 Web 静态单 Wasm 导出模板与发行版一致，复用未覆写：export_templates/web_nothreads_release.zip")
				else:
					# 仅按单文件复制经校验的默认静态模板并登记受管归属，保护项目 export_templates/ 中用户自备模板
					ok = _copy_file_safe(staged_web_tpl, dst_web_tpl)
					if ok:
						_write_managed_web_template_record(project_dir, dst_web_tpl)
						_append_log("已安装并确认 Web 静态单 Wasm 导出模板：export_templates/web_nothreads_release.zip")
			elif platform_id == "web":
				_append_log("当前 Web 归档未包含静态单 Wasm 导出模板，已按旧版侧模块（dlink 兼容模式）安装。")
		if ok and not platform_id.is_empty():
			if not _activate_extracted_platform_profile(project_dir, platform_id):
				_append_log("安装失败：平台 %s 运行时文件缺失或为空。" % platform_id)
				ok = false
	_remove_dir_recursive(stage_dir)
	return ok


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


func _copy_dir_recursive(src_dir: String, dst_dir: String) -> bool:
	if not DirAccess.dir_exists_absolute(src_dir):
		return true
	var mk_err := DirAccess.make_dir_recursive_absolute(dst_dir)
	if mk_err != OK and not DirAccess.dir_exists_absolute(dst_dir):
		_append_log("创建目录失败（错误码 %d）：%s" % [mk_err, dst_dir])
		return false
	var d := DirAccess.open(src_dir)
	if d == null:
		_append_log("无法打开源目录：%s" % src_dir)
		return false
	d.list_dir_begin()
	var item := d.get_next()
	while not item.is_empty():
		if item != "." and item != "..":
			var src := src_dir.path_join(item)
			var dst := dst_dir.path_join(item)
			if d.current_is_dir():
				if not _copy_dir_recursive(src, dst):
					d.list_dir_end()
					return false
			else:
				if not _copy_file_safe(src, dst):
					d.list_dir_end()
					return false
		item = d.get_next()
	d.list_dir_end()
	return true


func _ensure_extension_registered_in_godot_cache(project_dir: String) -> void:
	var ext_res := "res://addons/godottsx_runtime/godottsx_runtime.gdextension"
	var cfg_path := project_dir.path_join(".godot/extension_list.cfg")
	var existing_lines: Array = []
	if FileAccess.file_exists(cfg_path):
		var rf := FileAccess.open(cfg_path, FileAccess.READ)
		if rf != null:
			for raw_line in rf.get_as_text().split("\n"):
				var cleaned := raw_line.strip_edges()
				if not cleaned.is_empty():
					existing_lines.append(cleaned)
			rf.close()
	if existing_lines.has(ext_res):
		return
	existing_lines.append(ext_res)
	DirAccess.make_dir_recursive_absolute(cfg_path.get_base_dir())
	var wf := FileAccess.open(cfg_path, FileAccess.WRITE)
	if wf != null:
		wf.store_string("\n".join(existing_lines) + "\n")
		wf.close()


func _finish_standalone_http_install() -> void:
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var host_ready := is_host_runtime_installed()
	var tpl_gdext := project_dir.path_join("addons/godottsx_editor/templates/godottsx_runtime.gdextension.template")
	var alt_tpl_gdext := project_dir.path_join("libs/godottsx/templates/godottsx_runtime.gdextension.template")
	var chosen_tpl := tpl_gdext if _abs_file_non_empty(tpl_gdext) else (alt_tpl_gdext if _abs_file_non_empty(alt_tpl_gdext) else "")
	var dst_gdext := project_dir.path_join("addons/godottsx_runtime/godottsx_runtime.gdextension")
	# 仅在当前桌面宿主运行库已真实非空到位且项目尚无 .gdextension 时按需激活，不提前激活也不覆盖用户已有扩展
	if host_ready and not chosen_tpl.is_empty() and not FileAccess.file_exists(dst_gdext):
		if not _copy_file_safe(chosen_tpl, dst_gdext):
			_set_busy(false)
			refresh_status()
			return
	if host_ready and _abs_file_non_empty(dst_gdext):
		_ensure_extension_registered_in_godot_cache(project_dir)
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
			_cli_install_any_host_installed = host_ready
			var init_args := ["init", "--from-editor", "--profile", _selected_profile()]
			if _starter_check != null and _starter_check.button_pressed:
				init_args.append("--with-starter")
			if _async_cli_runner_callback.is_valid():
				_async_cli_runner_callback.call(init_args, Callable(self, "_on_cli_install_step_finished"))
				return
			elif _cli_runner_callback.is_valid():
				var init_res: Dictionary = _cli_runner_callback.call(init_args)
				_on_cli_install_step_finished(init_res)
				return
		else:
			_set_busy(false)
			_append_log("初始化失败：未找到已解压的 GodotTSX 工具链入口（libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs）。请检查工具链压缩包是否完整后重试。")
			refresh_status()
			return
	_set_busy(false)
	if host_ready:
		_append_log("独立模块安装完成！")
	else:
		_append_log("目标模块安装完成（当前系统桌面宿主运行库尚未安装，未激活 .gdextension）。")
	refresh_status()
	if _cli_install_should_prompt_restart and host_ready and not ClassDB.class_exists("GodotTSXRuntime"):
		call_deferred("_prompt_two_step_restart_confirmation")
	elif host_ready and ClassDB.class_exists("GodotTSXRuntime") and _editor_plugin != null and _editor_plugin.get_editor_interface() != null:
		_editor_plugin.get_editor_interface().get_resource_filesystem().scan()


static func get_restart_confirmation_dialog_specs() -> Array:
	return [
		{
			"step": 1,
			"title": I18n.t("安装完成 — 需要重启编辑器 (1/2)", "Install Complete — Editor Restart Required (1/2)"),
			"text": I18n.t(
				"GodotTSX 原生运行时与 TypeScript 工程配置已全部安装完成！\n\n由于 Godot 需要在启动阶段加载新安装的原生运行库，必须重启编辑器才能激活 GodotTSX 脚本语言。",
				"GodotTSX native runtime and TypeScript project files have been installed!\n\nBecause Godot loads newly installed GDExtensions on startup, restarting the editor is required to activate GodotTSX."
			),
			"ok_text": I18n.t("确认 (1/2)", "Confirm (1/2)"),
			"has_cancel": false
		},
		{
			"step": 2,
			"title": I18n.t("最终确认 — 即将重启编辑器 (2/2)", "Final Confirmation — Restarting Editor (2/2)"),
			"text": I18n.t(
				"点击下方按钮后将立即重启 Godot 编辑器并自动重新打开当前工程。\n\n重启完成后，即可直接在文件系统右键新建 GodotTSX (.ts) 脚本并在检查器中调试运行。",
				"Clicking below will restart the Godot Editor and reopen this project automatically.\n\nOnce restarted, you can create GodotTSX (.ts) scripts from FileSystem and run or debug immediately."
			),
			"ok_text": I18n.t("确认并立即重启编辑器", "Confirm & Restart Editor"),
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
