@tool
extends VBoxContainer

const I18n := preload("res://addons/godottsx_editor/godottsx_i18n.gd")


var _status_label: Label
var _plugins_output: TextEdit
var _cli_runner_callback: Callable
var _async_cli_runner_callback: Callable
var _editor_runtime_getter: Callable


func _init() -> void:
	name = "GodotTSXToolsPanel"
	custom_minimum_size = Vector2(480, 240)
	_build_ui()


func set_cli_runner(cb: Callable) -> void:
	_cli_runner_callback = cb


func set_async_cli_runner(cb: Callable) -> void:
	_async_cli_runner_callback = cb


func set_editor_runtime_getter(cb: Callable) -> void:
	_editor_runtime_getter = cb


func _build_ui() -> void:
	_status_label = Label.new()
	_status_label.text = I18n.t("GodotTSX @tool 隔离运行时与 TS EditorPlugin 状态", "GodotTSX @tool Isolated Runtime & TS EditorPlugin Status")
	add_child(_status_label)

	var btn_row := HFlowContainer.new()
	add_child(btn_row)

	var refresh_btn := Button.new()
	refresh_btn.text = I18n.t("刷新编辑期 @tool / 插件状态", "Refresh @tool / Plugin Status")
	refresh_btn.pressed.connect(_on_refresh_pressed)
	btn_row.add_child(refresh_btn)

	var upgrade_compact_btn := Button.new()
	upgrade_compact_btn.text = I18n.t("一键升级项目 SDK 与跨端二进制 (compact)", "Upgrade SDK & Runtimes (compact)")
	upgrade_compact_btn.pressed.connect(func(): _run_upgrade("compact"))
	btn_row.add_child(upgrade_compact_btn)

	var upgrade_speed_btn := Button.new()
	upgrade_speed_btn.text = I18n.t("升级并切换至 speed 档案", "Upgrade & Switch to speed")
	upgrade_speed_btn.pressed.connect(func(): _run_upgrade("speed"))
	btn_row.add_child(upgrade_speed_btn)

	_plugins_output = TextEdit.new()
	_plugins_output.editable = false
	_plugins_output.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_plugins_output.custom_minimum_size.y = 240
	add_child(_plugins_output)


func _on_refresh_pressed() -> void:
	if not _editor_runtime_getter.is_valid():
		_plugins_output.text = JSON.stringify({"ok": false, "reason": "editor_runtime_not_mounted"}, "\t")
		return
	var rt: Variant = _editor_runtime_getter.call()
	if rt == null:
		_plugins_output.text = JSON.stringify({"ok": false, "reason": "editor_runtime_null"}, "\t")
		return
	var snap: Variant = rt.call("get_runtime_snapshot")
	_plugins_output.text = JSON.stringify(snap, "\t")


func _run_upgrade(profile: String) -> void:
	if _async_cli_runner_callback.is_valid():
		_plugins_output.text = "正在后台同步 SDK 与跨端二进制 (%s)..." % profile
		_async_cli_runner_callback.call(["upgrade", "--profile", profile], Callable(self, "_on_async_upgrade_result"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["upgrade", "--profile", profile])
		_plugins_output.text = JSON.stringify(res, "\t")
	else:
		_plugins_output.text = "CLI 未连接；请运行: npm run godottsx -- upgrade --project . --profile %s" % profile


func _on_async_upgrade_result(res: Variant) -> void:
	if _plugins_output != null:
		_plugins_output.text = JSON.stringify(res, "\t")
