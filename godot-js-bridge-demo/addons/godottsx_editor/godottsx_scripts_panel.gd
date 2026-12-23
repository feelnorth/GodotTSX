@tool
extends VBoxContainer

const I18n := preload("res://addons/godottsx_editor/godottsx_i18n.gd")


var _editor_plugin: EditorPlugin
var _auto_build_check: CheckBox
var _cdp_on_f5_check: CheckBox
var _vscode_open_check: CheckBox
var _hmr_check: CheckBox
var _output_log: TextEdit
var _cli_runner_callback: Callable
var _async_cli_runner_callback: Callable


func _init() -> void:
	name = "GodotTSXScriptsPanel"
	custom_minimum_size = Vector2(480, 240)
	_build_ui()


func set_editor_plugin(editor_plugin: EditorPlugin) -> void:
	_editor_plugin = editor_plugin


func set_cli_runner(cb: Callable) -> void:
	_cli_runner_callback = cb


func set_async_cli_runner(cb: Callable) -> void:
	_async_cli_runner_callback = cb


func is_auto_build_enabled() -> bool:
	return _auto_build_check != null and _auto_build_check.button_pressed


func _build_ui() -> void:
	var header := Label.new()
	header.text = I18n.t("GodotTSX TypeScript 原生工作流与后台增量构建", "GodotTSX Native TypeScript Workflow & Incremental Build")
	add_child(header)

	var guide := Label.new()
	guide.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	guide.text = I18n.t(
		"原生工作流：在左侧文件系统右键「新建 -> 脚本（选 GodotTSX）」或场景节点点「附加脚本」创建 .ts；直接把 .ts 拖入右侧检查器 Script 槽位即可挂载并显示 @gdexport 属性。",
		"Native workflow: right-click in FileSystem -> New -> Script (GodotTSX) or Attach Script on any node to create .ts files; drag .ts onto the Inspector Script slot to mount and edit @gdexport properties."
	)
	add_child(guide)

	var opts := HFlowContainer.new()
	add_child(opts)

	_auto_build_check = CheckBox.new()
	_auto_build_check.text = I18n.t("保存 .ts 时后台单文件增量编译（仅重编改动脚本）", "Incremental build on .ts save")
	_auto_build_check.button_pressed = true
	opts.add_child(_auto_build_check)

	_cdp_on_f5_check = CheckBox.new()
	_cdp_on_f5_check.text = I18n.t("F5 运行自动开启 CDP 9229 断点", "Auto-enable CDP 9229 on F5")
	_cdp_on_f5_check.button_pressed = bool(ProjectSettings.get_setting("godottsx/debugger/auto_start_cdp", true))
	_cdp_on_f5_check.toggled.connect(_on_cdp_on_f5_toggled)
	opts.add_child(_cdp_on_f5_check)

	_vscode_open_check = CheckBox.new()
	_vscode_open_check.text = I18n.t("双击 .ts 直接用 VS Code 打开", "Open .ts in VS Code on double-click")
	_vscode_open_check.button_pressed = bool(ProjectSettings.get_setting("godottsx/editor/open_in_vscode", true))
	_vscode_open_check.toggled.connect(_on_vscode_open_toggled)
	opts.add_child(_vscode_open_check)

	_hmr_check = CheckBox.new()
	_hmr_check.text = I18n.t("运行中自动热重载 (HMR)", "Auto Hot Reload (HMR)")
	_hmr_check.button_pressed = bool(ProjectSettings.get_setting("godottsx/editor/hot_reload_on_save", true))
	_hmr_check.toggled.connect(_on_hmr_toggled)
	opts.add_child(_hmr_check)

	var actions := HFlowContainer.new()
	add_child(actions)

	var debug_play_btn := Button.new()
	debug_play_btn.text = I18n.t("调试运行主场景 (F5 + CDP 9229)", "Debug Main Scene (F5 + CDP)")
	debug_play_btn.pressed.connect(_on_debug_play_main_pressed)
	actions.add_child(debug_play_btn)

	var bundle_btn := Button.new()
	bundle_btn.text = I18n.t("开发增量编译 (单文件 1:1)", "Dev Incremental Build")
	bundle_btn.pressed.connect(_on_rebuild_bundle_pressed)
	actions.add_child(bundle_btn)

	var release_bundle_btn := Button.new()
	release_bundle_btn.text = I18n.t("发布单包构建 (--release)", "Release Bundle (--release)")
	release_bundle_btn.pressed.connect(_on_release_bundle_pressed)
	actions.add_child(release_bundle_btn)

	var launch_btn := Button.new()
	launch_btn.text = I18n.t("生成 VS Code 断点配置 (9229)", "Generate VS Code launch.json")
	launch_btn.pressed.connect(_on_generate_launch_pressed)
	actions.add_child(launch_btn)

	var installer_btn := Button.new()
	installer_btn.text = I18n.t("一键安装与环境向导 (Installer)", "Installer & Setup Wizard")
	installer_btn.pressed.connect(_on_open_installer_pressed)
	actions.add_child(installer_btn)

	_output_log = TextEdit.new()
	_output_log.editable = false
	_output_log.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_output_log.custom_minimum_size.y = 200
	_output_log.text = I18n.t(
		"就绪：支持在 Godot 左侧文件系统直接右键新建 .ts 脚本，并直接拖入检查器 Script 槽位。",
		"Ready: create .ts scripts from FileSystem (GodotTSX) and attach them directly to any node."
	)
	add_child(_output_log)


func generate_ts_script_source(
	class_name_str: String,
	base_type: String = "Node",
	is_tool: bool = false,
	with_exports: bool = true
) -> String:
	var clean_class := class_name_str.strip_edges()
	var clean_base := base_type.strip_edges()
	if clean_base.is_empty():
		clean_base = "Node"
	var decorators: Array[String] = ['import { GodotBehaviour, gdclass, gdexport, gdnode, gdsignal, gdtool, Vector2, Color } from "godottsx/godot";', ""]
	if is_tool:
		decorators.append("@gdtool")
	decorators.append('@gdclass({ name: "%s", base: "%s" })' % [clean_class, clean_base])
	decorators.append("export class %s extends GodotBehaviour {" % clean_class)
	if with_exports:
		decorators.append('  @gdexport({ type: "float", min: 0, max: 1000, step: 5 })')
		decorators.append("  speed = 180;")
		decorators.append("")
		decorators.append('  @gdexport("Vector2")')
		decorators.append("  offset = new Vector2(0, 0);")
		decorators.append("")
		decorators.append('  @gdexport("Color")')
		decorators.append("  tint = new Color(1, 1, 1, 1);")
		decorators.append("")
		decorators.append("  // 提示：可用 @gdnode(\"Child\") 绑定子节点，用 @gdcomp(OtherTs, \"../Node\") 零开销互调其它 TS 脚本")
	decorators.append("  _ready(): void {")
	decorators.append('    console.log("[%s] _ready");' % clean_class)
	decorators.append("  }")
	decorators.append("")
	decorators.append("  _process(delta: number): void {")
	decorators.append("    void delta;")
	decorators.append("  }")
	decorators.append("}")
	decorators.append("")
	return "\n".join(decorators)


func _on_rebuild_bundle_pressed() -> void:
	if _async_cli_runner_callback.is_valid():
		_append_log("正在后台执行开发期单文件增量编译 (含 SourceMap，仅编译改动文件)...")
		_async_cli_runner_callback.call(["bundle", "--sourcemap"], Callable(self, "_on_async_cli_result").bind("开发期单文件增量编译结果"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["bundle", "--sourcemap"])
		_append_log("开发期单文件增量编译结果：\n%s" % JSON.stringify(res, "\t"))
	else:
		_append_log("CLI 运行器未就绪，请运行: npm run godottsx -- bundle --project <dir> --sourcemap")


func _on_release_bundle_pressed() -> void:
	if _async_cli_runner_callback.is_valid():
		_append_log("正在后台执行发布期全量单包合并构建 (--release --minify)...")
		_async_cli_runner_callback.call(["bundle", "--release", "--minify"], Callable(self, "_on_async_cli_result").bind("发布期单包构建结果"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["bundle", "--release", "--minify"])
		_append_log("发布期单包构建结果：\n%s" % JSON.stringify(res, "\t"))
	else:
		_append_log("CLI 运行器未就绪，请运行: npm run godottsx -- bundle --project <dir> --release --minify")


func _on_generate_launch_pressed() -> void:
	if _async_cli_runner_callback.is_valid():
		_append_log("正在后台同步 VS Code launch.json 与 SDK...")
		_async_cli_runner_callback.call(["upgrade", "--profile", "compact"], Callable(self, "_on_async_cli_result").bind("VS Code launch.json 与 SDK 同步结果"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["upgrade", "--profile", "compact"])
		_append_log("VS Code launch.json 与 SDK 同步结果：\n%s" % JSON.stringify(res, "\t"))


func _on_async_cli_result(res: Variant, title: String) -> void:
	_append_log("%s：\n%s" % [title, JSON.stringify(res, "\t")])


func _on_cdp_on_f5_toggled(enabled: bool) -> void:
	ProjectSettings.set_setting("godottsx/debugger/auto_start_cdp", enabled)
	if not ProjectSettings.has_setting("godottsx/debugger/cdp_port"):
		ProjectSettings.set_setting("godottsx/debugger/cdp_port", 9229)
	ProjectSettings.save()
	_append_log("已更新配置：F5 运行自动开启 CDP 9229 = %s" % str(enabled))


func _on_vscode_open_toggled(enabled: bool) -> void:
	ProjectSettings.set_setting("godottsx/editor/open_in_vscode", enabled)
	ProjectSettings.save()
	_append_log("已更新配置：双击 .ts 用 VS Code 打开 = %s" % str(enabled))


func _on_hmr_toggled(enabled: bool) -> void:
	ProjectSettings.set_setting("godottsx/editor/hot_reload_on_save", enabled)
	ProjectSettings.save()
	_append_log("已更新配置：运行中自动热重载 (HMR) = %s" % str(enabled))


func _on_debug_play_main_pressed() -> void:
	if _cdp_on_f5_check != null:
		_cdp_on_f5_check.set_pressed_no_signal(true)
	ProjectSettings.set_setting("godottsx/debugger/auto_start_cdp", true)
	ProjectSettings.set_setting("godottsx/debugger/cdp_port", 9229)
	ProjectSettings.save()
	if _editor_plugin != null and Engine.is_editor_hint():
		var ei := _editor_plugin.get_editor_interface()
		if ei != null:
			_append_log("正在开启 CDP 9229 并启动主场景；请在 VS Code 按 F5 (Attach GodotTSX V8 (9229)) 断点调试。")
			ei.play_main_scene()
			return
	_append_log("当前不在编辑器模式；已开启 godottsx/debugger/auto_start_cdp = true。")


func _on_open_installer_pressed() -> void:
	if _editor_plugin != null and _editor_plugin.has_method("open_installer_window"):
		_editor_plugin.call("open_installer_window")


func _append_log(msg: String) -> void:
	if _output_log != null:
		_output_log.text = msg
