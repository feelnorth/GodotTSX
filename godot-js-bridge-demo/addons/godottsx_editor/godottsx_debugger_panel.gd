@tool
extends VBoxContainer

const I18n := preload("res://addons/godottsx_editor/godottsx_i18n.gd")


var _runtime_path := NodePath("")
var _runtime_path_edit: LineEdit
var _source_path_edit: LineEdit
var _event_type_edit: LineEdit
var _profile_name_edit: LineEdit
var _profile_file_path_edit: LineEdit
var _session_file_path_edit: LineEdit
var _expression_edit: LineEdit
var _line_spin: SpinBox
var _column_spin: SpinBox
var _pause_on_hit_check: CheckBox
var _status_label: Label
var _backend_label: Label
var _pause_label: Label
var _scripts_list: ItemList
var _breakpoints_list: ItemList
var _summary_output: TextEdit
var _console_output: TextEdit
var _diagnostics_output: TextEdit
var _debug_hits_output: TextEdit
var _variables_output: TextEdit
var _source_lines_output: TextEdit
var _raw_snapshot_output: TextEdit
var _last_snapshot: Dictionary = {}
var _last_open_source_request: Dictionary = {}
var _last_watch_expression_result: Dictionary = {}
var _last_repl_result: Dictionary = {}
var _repl_history: Array[String] = []
var _debug_profile_store_path := "user://godottsx-debugger-profiles.json"
var _editor_plugin: EditorPlugin
var _cdp_port_spin: SpinBox
var _cdp_wait_check: CheckBox
var _cdp_status_label: Label
var _cdp_last_status: Dictionary = {}

# Modern In-Editor CDP Visual Debugger + 1-Click VS Code UI
var _modern_root: VBoxContainer
var _legacy_advanced_box: VBoxContainer
var _conn_badge_label: Label
var _connect_toggle_btn: Button
var _ts_script_selector: OptionButton
var _ts_script_paths: Array[String] = []
var _current_ts_path := ""
var _code_edit: CodeEdit
var _callstack_list: ItemList
var _vars_view: TextEdit
var _eval_input: LineEdit
var _console_log_view: TextEdit

var _ws: WebSocketPeer
var _ws_was_open := false
var _auto_connect_pending := false
var _auto_connect_timer := 0.0
var _auto_connect_retries := 0
var _cdp_next_id := 1
var _cdp_pending_Meta: Dictionary = {}
var _cdp_scripts_by_id: Dictionary = {}
var _cdp_paused_frames: Array = []
var _cdp_selected_frame_idx := 0
var _ui_breakpoints: Dictionary = {} # ts_res_path -> Dictionary(line1:int -> cdp_breakpoint_id:String)
var _suppress_gutter_signal := false
var _sm_forward: Dictionary = {} # "res://scripts/ts/Foo.ts:12" -> {"relJs": "bundle/scripts/ts/Foo.js", "url": "file:///...", "line0": 8}
var _sm_reverse: Dictionary = {} # "bundle/scripts/ts/foo.js:8" -> {"tsPath": "res://scripts/ts/Foo.ts", "line1": 12}


func _init() -> void:
	name = "GodotTSXDebuggerPanel"
	custom_minimum_size = Vector2(480, 240)
	set_process(true)
	_build_ui()


func _build_ui() -> void:
	_build_modern_debugger_ui()

	_legacy_advanced_box = VBoxContainer.new()
	_legacy_advanced_box.name = "LegacyAdvancedDiagnostics"
	_legacy_advanced_box.visible = false
	_legacy_advanced_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_legacy_advanced_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(_legacy_advanced_box)

	var title := Label.new()
	title.text = "GodotTSX TS 源码行调试工作台（高级诊断模式）"
	_legacy_advanced_box.add_child(title)

	var runtime_row := HBoxContainer.new()
	_legacy_advanced_box.add_child(runtime_row)

	_runtime_path_edit = LineEdit.new()
	_runtime_path_edit.placeholder_text = "GodotTSXRuntime NodePath，例如 /root/EditorCommercialRuntimeDemo/GodotTSXRuntime"
	_runtime_path_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	runtime_row.add_child(_runtime_path_edit)

	var find_button := Button.new()
	find_button.text = "查找 Runtime"
	find_button.pressed.connect(_on_find_runtime_pressed)
	runtime_row.add_child(find_button)

	var refresh_button := Button.new()
	refresh_button.text = "刷新 Snapshot"
	refresh_button.pressed.connect(_on_refresh_pressed)
	runtime_row.add_child(refresh_button)

	var status_row := HBoxContainer.new()
	_legacy_advanced_box.add_child(status_row)

	_status_label = Label.new()
	_status_label.text = "Runtime: 未连接"
	_status_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	status_row.add_child(_status_label)

	_backend_label = Label.new()
	_backend_label.text = "Backend: -"
	_backend_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	status_row.add_child(_backend_label)

	_pause_label = Label.new()
	_pause_label.text = "Debugger: running"
	_pause_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	status_row.add_child(_pause_label)

	var cdp_row := HBoxContainer.new()
	_legacy_advanced_box.add_child(cdp_row)

	var cdp_title := Label.new()
	cdp_title.text = "CDP WebSocket:"
	cdp_row.add_child(cdp_title)

	_cdp_port_spin = SpinBox.new()
	_cdp_port_spin.min_value = 1024
	_cdp_port_spin.max_value = 65535
	_cdp_port_spin.value = 9229
	_cdp_port_spin.custom_minimum_size.x = 88
	cdp_row.add_child(_cdp_port_spin)

	_cdp_wait_check = CheckBox.new()
	_cdp_wait_check.text = "Wait Attach (--inspect-brk)"
	cdp_row.add_child(_cdp_wait_check)

	var start_cdp_button := Button.new()
	start_cdp_button.text = "启动 CDP"
	start_cdp_button.pressed.connect(_on_start_cdp_pressed)
	cdp_row.add_child(start_cdp_button)

	var stop_cdp_button := Button.new()
	stop_cdp_button.text = "停止 CDP"
	stop_cdp_button.pressed.connect(_on_stop_cdp_pressed)
	cdp_row.add_child(stop_cdp_button)

	var copy_devtools_button := Button.new()
	copy_devtools_button.text = "复制 DevTools URL"
	copy_devtools_button.pressed.connect(_on_copy_devtools_url_pressed)
	cdp_row.add_child(copy_devtools_button)

	var gen_launch_button := Button.new()
	gen_launch_button.text = "生成 VS Code launch.json"
	gen_launch_button.pressed.connect(_on_generate_vscode_launch_pressed)
	cdp_row.add_child(gen_launch_button)

	_cdp_status_label = Label.new()
	_cdp_status_label.text = "CDP: stopped (port 9229)"
	_cdp_status_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cdp_row.add_child(_cdp_status_label)

	var breakpoint_row := HBoxContainer.new()
	_legacy_advanced_box.add_child(breakpoint_row)

	_source_path_edit = LineEdit.new()
	_source_path_edit.placeholder_text = "sourcePath"
	_source_path_edit.text = "res://scripts/ts/EditorCommercialRuntimeDemo.ts"
	_source_path_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	breakpoint_row.add_child(_source_path_edit)

	_event_type_edit = LineEdit.new()
	_event_type_edit.placeholder_text = "eventType"
	_event_type_edit.text = "godot.behaviour.start"
	_event_type_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	breakpoint_row.add_child(_event_type_edit)

	_line_spin = SpinBox.new()
	_line_spin.min_value = 0
	_line_spin.max_value = 100000
	_line_spin.value = 1
	_line_spin.custom_minimum_size.x = 90
	breakpoint_row.add_child(_line_spin)

	_column_spin = SpinBox.new()
	_column_spin.min_value = 0
	_column_spin.max_value = 100000
	_column_spin.value = 1
	_column_spin.custom_minimum_size.x = 90
	breakpoint_row.add_child(_column_spin)

	_pause_on_hit_check = CheckBox.new()
	_pause_on_hit_check.text = "pauseOnHit"
	_pause_on_hit_check.button_pressed = true
	breakpoint_row.add_child(_pause_on_hit_check)

	var controls_row := HBoxContainer.new()
	_legacy_advanced_box.add_child(controls_row)

	_profile_name_edit = LineEdit.new()
	_profile_name_edit.placeholder_text = "profile"
	_profile_name_edit.text = "default"
	_profile_name_edit.custom_minimum_size.x = 120
	controls_row.add_child(_profile_name_edit)

	_profile_file_path_edit = LineEdit.new()
	_profile_file_path_edit.placeholder_text = "Profile 文件路径"
	_profile_file_path_edit.text = "user://godottsx-debug-profile.json"
	_profile_file_path_edit.custom_minimum_size.x = 220
	controls_row.add_child(_profile_file_path_edit)

	_session_file_path_edit = LineEdit.new()
	_session_file_path_edit.placeholder_text = "Session 文件路径"
	_session_file_path_edit.text = "user://godottsx-debug-session.json"
	_session_file_path_edit.custom_minimum_size.x = 220
	controls_row.add_child(_session_file_path_edit)

	var breakpoint_button := Button.new()
	breakpoint_button.text = "设置断点"
	breakpoint_button.pressed.connect(_on_set_breakpoint_pressed)
	controls_row.add_child(breakpoint_button)

	var apply_source_line_button := Button.new()
	apply_source_line_button.text = "使用选中脚本行号"
	apply_source_line_button.pressed.connect(_on_apply_source_line_pressed)
	controls_row.add_child(apply_source_line_button)

	var open_source_button := Button.new()
	open_source_button.text = "打开脚本"
	open_source_button.pressed.connect(_on_open_source_pressed)
	controls_row.add_child(open_source_button)

	var debug_config_button := Button.new()
	debug_config_button.text = "调试配置"
	debug_config_button.pressed.connect(_on_debug_config_pressed)
	controls_row.add_child(debug_config_button)

	var apply_debug_config_button := Button.new()
	apply_debug_config_button.text = "应用配置"
	apply_debug_config_button.pressed.connect(_on_apply_debug_config_pressed)
	controls_row.add_child(apply_debug_config_button)

	var save_profile_button := Button.new()
	save_profile_button.text = "保存 Profile"
	save_profile_button.pressed.connect(_on_save_profile_pressed)
	controls_row.add_child(save_profile_button)

	var load_profile_button := Button.new()
	load_profile_button.text = "加载 Profile"
	load_profile_button.pressed.connect(_on_load_profile_pressed)
	controls_row.add_child(load_profile_button)

	var list_profile_button := Button.new()
	list_profile_button.text = "列出 Profile"
	list_profile_button.pressed.connect(_on_list_profile_pressed)
	controls_row.add_child(list_profile_button)

	var delete_profile_button := Button.new()
	delete_profile_button.text = "删除 Profile"
	delete_profile_button.pressed.connect(_on_delete_profile_pressed)
	controls_row.add_child(delete_profile_button)

	var export_profile_file_button := Button.new()
	export_profile_file_button.text = "导出 Profile 文件"
	export_profile_file_button.pressed.connect(_on_export_profile_file_pressed)
	controls_row.add_child(export_profile_file_button)

	var import_profile_file_button := Button.new()
	import_profile_file_button.text = "导入 Profile 文件"
	import_profile_file_button.pressed.connect(_on_import_profile_file_pressed)
	controls_row.add_child(import_profile_file_button)

	var export_session_file_button := Button.new()
	export_session_file_button.text = "导出 Session 文件"
	export_session_file_button.pressed.connect(_on_export_debug_session_file_pressed)
	controls_row.add_child(export_session_file_button)

	var import_session_file_button := Button.new()
	import_session_file_button.text = "导入 Session 文件"
	import_session_file_button.pressed.connect(_on_import_debug_session_file_pressed)
	controls_row.add_child(import_session_file_button)

	var clear_breakpoint_button := Button.new()
	clear_breakpoint_button.text = "清除选中断点"
	clear_breakpoint_button.pressed.connect(_on_clear_breakpoint_pressed)
	controls_row.add_child(clear_breakpoint_button)

	var clear_breakpoints_button := Button.new()
	clear_breakpoints_button.text = "清空断点"
	clear_breakpoints_button.pressed.connect(_on_clear_breakpoints_pressed)
	controls_row.add_child(clear_breakpoints_button)

	var pause_button := Button.new()
	pause_button.text = "暂停"
	pause_button.pressed.connect(_on_pause_pressed)
	controls_row.add_child(pause_button)

	var resume_button := Button.new()
	resume_button.text = "继续"
	resume_button.pressed.connect(_on_resume_pressed)
	controls_row.add_child(resume_button)

	var step_button := Button.new()
	step_button.text = "Step"
	step_button.pressed.connect(_on_step_pressed)
	controls_row.add_child(step_button)

	var inspect_button := Button.new()
	inspect_button.text = "变量快照"
	inspect_button.pressed.connect(_on_inspect_pressed)
	controls_row.add_child(inspect_button)

	_expression_edit = LineEdit.new()
	_expression_edit.placeholder_text = "watch expression"
	_expression_edit.text = "this"
	_expression_edit.custom_minimum_size.x = 180
	controls_row.add_child(_expression_edit)

	var evaluate_button := Button.new()
	evaluate_button.text = "Evaluate"
	evaluate_button.pressed.connect(_on_evaluate_expression_pressed)
	controls_row.add_child(evaluate_button)

	var repl_button := Button.new()
	repl_button.text = "执行 REPL"
	repl_button.pressed.connect(_on_repl_execute_pressed)
	controls_row.add_child(repl_button)

	var lists_row := HBoxContainer.new()
	lists_row.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_legacy_advanced_box.add_child(lists_row)

	var scripts_panel := VBoxContainer.new()
	scripts_panel.custom_minimum_size.x = 360
	lists_row.add_child(scripts_panel)

	var scripts_label := Label.new()
	scripts_label.text = "TS Script Instances"
	scripts_panel.add_child(scripts_label)

	_scripts_list = ItemList.new()
	_scripts_list.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_scripts_list.item_selected.connect(_on_script_selected)
	scripts_panel.add_child(_scripts_list)

	var breakpoints_panel := VBoxContainer.new()
	breakpoints_panel.custom_minimum_size.x = 360
	lists_row.add_child(breakpoints_panel)

	var breakpoints_label := Label.new()
	breakpoints_label.text = "Breakpoints"
	breakpoints_panel.add_child(breakpoints_label)

	_breakpoints_list = ItemList.new()
	_breakpoints_list.size_flags_vertical = Control.SIZE_EXPAND_FILL
	breakpoints_panel.add_child(_breakpoints_list)

	var tabs := TabContainer.new()
	tabs.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tabs.size_flags_vertical = Control.SIZE_EXPAND_FILL
	lists_row.add_child(tabs)

	_summary_output = _create_text_tab(tabs, "Summary")
	_console_output = _create_text_tab(tabs, "Console")
	_diagnostics_output = _create_text_tab(tabs, "Diagnostics")
	_debug_hits_output = _create_text_tab(tabs, "Debug Hits")
	_variables_output = _create_text_tab(tabs, "Variables")
	_source_lines_output = _create_text_tab(tabs, "Source Lines")
	_raw_snapshot_output = _create_text_tab(tabs, "Raw Snapshot")


func _create_text_tab(tabs: TabContainer, tab_name: String) -> TextEdit:
	var output := TextEdit.new()
	output.name = tab_name
	output.editable = false
	output.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	output.size_flags_vertical = Control.SIZE_EXPAND_FILL
	tabs.add_child(output)
	return output


func set_editor_plugin(editor_plugin: EditorPlugin) -> void:
	_editor_plugin = editor_plugin


func _find_runtime() -> Node:
	var tree := get_tree()
	if tree == null:
		return null
	var typed_path := NodePath(_runtime_path_edit.text.strip_edges())
	if not String(typed_path).is_empty() and tree.root.has_node(typed_path):
		_runtime_path = typed_path
		return tree.root.get_node(typed_path)
	var current_scene := tree.edited_scene_root if Engine.is_editor_hint() else tree.current_scene
	if current_scene == null:
		current_scene = tree.current_scene
	if current_scene != null:
		var runtime := _find_runtime_recursive(current_scene)
		if runtime != null:
			_runtime_path = runtime.get_path()
			_runtime_path_edit.text = String(_runtime_path)
			return runtime
	return null


func _find_runtime_recursive(node: Node) -> Node:
	if node.get_class() == "GodotTSXRuntime" or node.has_method("get_debug_protocol_snapshot"):
		return node
	for child in node.get_children():
		var found := _find_runtime_recursive(child)
		if found != null:
			return found
	return null


func _on_find_runtime_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	_write_status("Runtime: %s" % runtime.get_path())
	_refresh_runtime_snapshot(runtime)


func _on_refresh_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	_refresh_runtime_snapshot(runtime)


func _on_set_breakpoint_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var debug_breakpoint := {
		"sourcePath": _source_path_edit.text.strip_edges(),
		"eventType": _event_type_edit.text.strip_edges(),
		"line": int(_line_spin.value),
		"column": int(_column_spin.value),
		"enabled": true,
		"pauseOnHit": _pause_on_hit_check.button_pressed
	}
	var result: Dictionary = runtime.call("set_debug_breakpoint", debug_breakpoint)
	_write_status("set_debug_breakpoint: %s" % JSON.stringify(result))
	_refresh_runtime_snapshot(runtime)


func _on_clear_breakpoint_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var selected := _breakpoints_list.get_selected_items()
	if selected.is_empty():
		_write_status("请选择一个断点。")
		return
	var breakpoint_data := _metadata_dictionary(_breakpoints_list.get_item_metadata(selected[0]))
	var result: Dictionary = runtime.call("clear_debug_breakpoint", breakpoint_data)
	_write_status("clear_debug_breakpoint: %s" % JSON.stringify(result))
	_refresh_runtime_snapshot(runtime)


func _on_clear_breakpoints_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	runtime.call("clear_debug_breakpoints")
	_write_status("clear_debug_breakpoints: ok")
	_refresh_runtime_snapshot(runtime)


func _on_pause_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var result: Dictionary = runtime.call("pause_debugger", {"code": "editor_panel_manual_pause"})
	_write_status("pause_debugger: %s" % JSON.stringify(result))
	_refresh_runtime_snapshot(runtime)


func _on_resume_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var result: Dictionary = runtime.call("resume_debugger")
	_write_status("resume_debugger: %s" % JSON.stringify(result))
	_refresh_runtime_snapshot(runtime)


func _on_step_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var result: Dictionary = runtime.call("step_debugger")
	_write_status("step_debugger: %s" % JSON.stringify(result))
	_refresh_runtime_snapshot(runtime)


func _on_inspect_pressed() -> void:
	_inspect_selected_script()


func _on_evaluate_expression_pressed() -> void:
	_evaluate_selected_expression()


func _on_repl_execute_pressed() -> void:
	_execute_editor_repl()


func _on_apply_source_line_pressed() -> void:
	_apply_selected_source_line_to_breakpoint()


func _on_open_source_pressed() -> void:
	_open_selected_script_source()


func _on_debug_config_pressed() -> void:
	var config := _build_debug_config_snapshot()
	_write_json("debug_config", config)
	if DisplayServer.has_feature(DisplayServer.FEATURE_CLIPBOARD):
		DisplayServer.clipboard_set(JSON.stringify(config, "\t"))


func _on_apply_debug_config_pressed() -> void:
	if not DisplayServer.has_feature(DisplayServer.FEATURE_CLIPBOARD):
		_write_status("当前环境不支持剪贴板。")
		return
	_apply_debug_config_snapshot(DisplayServer.clipboard_get())


func _on_save_profile_pressed() -> void:
	var result := _save_debug_config_profile(_profile_name_edit.text)
	_write_status("save_profile: %s" % JSON.stringify(result))


func _on_load_profile_pressed() -> void:
	var result := _load_debug_config_profile(_profile_name_edit.text)
	_write_status("load_profile: %s" % JSON.stringify(result))


func _on_list_profile_pressed() -> void:
	_write_json("profiles", _list_debug_config_profiles())


func _on_delete_profile_pressed() -> void:
	var result := _delete_debug_config_profile(_profile_name_edit.text)
	_write_status("delete_profile: %s" % JSON.stringify(result))


func _on_export_profile_file_pressed() -> void:
	_write_json("debug_profile_file_export", _export_debug_config_profile_file(_profile_name_edit.text, _profile_file_path_edit.text))


func _on_import_profile_file_pressed() -> void:
	_write_json("debug_profile_file_import", _import_debug_config_profile_file(_profile_file_path_edit.text, _profile_name_edit.text))


func _on_export_debug_session_file_pressed() -> void:
	_write_json("debug_session_file_export", _export_debug_session_file(_session_file_path_edit.text))


func _on_import_debug_session_file_pressed() -> void:
	_write_json("debug_session_file_import", _import_debug_session_file(_session_file_path_edit.text))


func _on_script_selected(_index: int) -> void:
	var record := _selected_script_record()
	if record.is_empty():
		return
	_source_path_edit.text = String(record.get("sourcePath", _source_path_edit.text))
	_apply_selected_source_line_to_breakpoint(false)
	_write_status("选中 TS instance: %s" % String(record.get("className", "")))


func _refresh_runtime_snapshot(runtime: Node) -> void:
	_render_snapshot(runtime.call("get_debug_protocol_snapshot"))


func _render_snapshot(snapshot: Dictionary) -> void:
	_last_snapshot = snapshot.duplicate(true)
	_populate_snapshot(snapshot)
	_raw_snapshot_output.text = _json(snapshot)


func _populate_snapshot(snapshot: Dictionary) -> void:
	var backend: Dictionary = snapshot.get("backend", {})
	var runtimeHealth: Dictionary = snapshot.get("runtimeHealth", {})
	_backend_label.text = "Backend: %s / %s" % [backend.get("kind", "-"), backend.get("engine", "-")]
	_pause_label.text = "Debugger: paused=%s step=%s" % [snapshot.get("debuggerPaused", false), snapshot.get("stepMode", false)]
	_status_label.text = "Protocol: %s | dispatch=%s failed=%s" % [
		snapshot.get("protocolVersion", ""),
		runtimeHealth.get("dispatchCount", 0),
		runtimeHealth.get("failedDispatchCount", 0)
	]

	_render_scripts(snapshot.get("scriptRecords", {}))
	_render_breakpoints(snapshot.get("breakpoints", {}))
	_render_console_entries(snapshot.get("recentConsoleEntries", []))
	_render_diagnostics(snapshot.get("recentDiagnostics", []))
	_render_debug_hits(snapshot.get("recentDebugHits", []))
	_render_source_member_lines(snapshot.get("scriptRecords", {}))

	var summary := {
		"protocolVersion": snapshot.get("protocolVersion", ""),
		"backend": backend,
		"debuggerPaused": snapshot.get("debuggerPaused", false),
		"stepMode": snapshot.get("stepMode", false),
		"pauseReason": snapshot.get("pauseReason", {}),
		"runtimeHealth": runtimeHealth,
		"scriptCount": Dictionary(snapshot.get("scriptRecords", {})).size(),
		"breakpointCount": Dictionary(snapshot.get("breakpoints", {})).size(),
		"recentConsoleCount": Array(snapshot.get("recentConsoleEntries", [])).size(),
		"recentDiagnosticsCount": Array(snapshot.get("recentDiagnostics", [])).size(),
		"recentDebugHitsCount": Array(snapshot.get("recentDebugHits", [])).size()
	}
	_summary_output.text = _json(summary)


func _render_scripts(scriptRecords: Dictionary) -> void:
	var selected_handle := ""
	var selected := _scripts_list.get_selected_items()
	if not selected.is_empty():
		var selected_record := _metadata_dictionary(_scripts_list.get_item_metadata(selected[0]))
		selected_handle = String(selected_record.get("handle", ""))
	_scripts_list.clear()
	var restored_index := -1
	for key in scriptRecords.keys():
		var record := _metadata_dictionary(scriptRecords.get(key, {}))
		record["handle"] = String(key)
		var source_member_lines: Dictionary = _metadata_dictionary(record.get("sourceMemberLines", {}))
		var line_summary := ""
		if not source_member_lines.is_empty():
			line_summary = " lines=%s" % _format_source_member_lines(source_member_lines)
		var label := "%s  %s  %s" % [
			String(record.get("className", "")),
			String(record.get("sourcePath", "")),
			String(record.get("nodePath", "")) + line_summary
		]
		var item_index := _scripts_list.add_item(label)
		_scripts_list.set_item_metadata(item_index, record)
		if String(key) == selected_handle:
			restored_index = item_index
	if restored_index >= 0:
		_scripts_list.select(restored_index)


func _render_breakpoints(breakpoints: Dictionary) -> void:
	_breakpoints_list.clear()
	for key in breakpoints.keys():
		var breakpoint_data := _metadata_dictionary(breakpoints.get(key, {}))
		var label := "%s:%s:%s %s pause=%s enabled=%s" % [
			String(breakpoint_data.get("sourcePath", "")),
			breakpoint_data.get("line", 0),
			breakpoint_data.get("column", 0),
			String(breakpoint_data.get("eventType", "")),
			breakpoint_data.get("pauseOnHit", false),
			breakpoint_data.get("enabled", true)
		]
		var item_index := _breakpoints_list.add_item(label)
		_breakpoints_list.set_item_metadata(item_index, breakpoint_data)


func _render_console_entries(entries: Array) -> void:
	_console_output.text = _render_entries(entries)


func _render_diagnostics(entries: Array) -> void:
	_diagnostics_output.text = _render_entries(entries)


func _render_debug_hits(entries: Array) -> void:
	_debug_hits_output.text = _render_entries(entries)


func _render_source_member_lines(scriptRecords: Dictionary) -> void:
	var lines: Array[String] = []
	for key in scriptRecords.keys():
		var record := _metadata_dictionary(scriptRecords.get(key, {}))
		var source_member_lines := _metadata_dictionary(record.get("sourceMemberLines", {}))
		if source_member_lines.is_empty():
			continue
		lines.push_back("%s %s %s" % [
			String(record.get("className", "")),
			String(record.get("sourcePath", "")),
			_format_source_member_lines(source_member_lines)
		])
	_source_lines_output.text = "[]" if lines.is_empty() else "\n".join(lines)


func _format_source_member_lines(source_member_lines: Dictionary) -> String:
	var pairs: Array[String] = []
	for method in ["start", "update", "physicsUpdate", "input", "dispose"]:
		if source_member_lines.has(method):
			pairs.push_back("%s:%s" % [method, int(source_member_lines.get(method, 0))])
	return ", ".join(pairs)


func _render_entries(entries: Array) -> String:
	if entries.is_empty():
		return "[]"
	var lines: Array[String] = []
	for entry in entries:
		lines.push_back(_json(entry))
	return "\n\n".join(lines)


func _inspect_selected_script() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var record := _selected_script_record()
	if record.is_empty():
		_write_status("没有可检查的 TS instance。")
		return
	var result: Dictionary = runtime.call("inspect_debug_variables", {
		"handle": String(record.get("handle", "")),
		"className": String(record.get("className", "")),
		"sourcePath": String(record.get("sourcePath", "")),
		"nodePath": String(record.get("nodePath", ""))
	})
	_variables_output.text = _json(result)
	_write_status("inspect_debug_variables: %s" % String(record.get("className", "")))


func _evaluate_selected_expression() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var record := _selected_script_record()
	if record.is_empty():
		_write_status("没有可 evaluate 的 TS instance。")
		return
	var watch_expressions := _build_watch_expressions()
	var results: Array = []
	for expression in watch_expressions:
		results.push_back(runtime.call("evaluate_debug_expression", {
			"handle": String(record.get("handle", "")),
			"className": String(record.get("className", "")),
			"sourcePath": String(record.get("sourcePath", "")),
			"nodePath": String(record.get("nodePath", "")),
			"expression": String(expression)
		}))
	var result := {
		"ok": true,
		"debugProtocolFeature": "watch-expression-batch-readonly-evaluate",
		"watchExpressions": watch_expressions,
		"results": results
	}
	_last_watch_expression_result = result.duplicate(true)
	_variables_output.text = _json(result)
	_write_status("evaluate_debug_expression: %s" % String(result.get("errorCode", "ok")))


func _execute_editor_repl() -> Dictionary:
	var runtime := _find_runtime()
	if runtime == null:
		var missing_runtime := {"ok": false, "error": "runtime_not_found", "debugProtocolFeature": "editor-repl-runtime-readonly-evaluate"}
		_last_repl_result = missing_runtime.duplicate(true)
		_write_json("editor_repl_runtime", missing_runtime)
		return missing_runtime
	var record := _selected_script_record()
	if record.is_empty():
		var missing_record := {"ok": false, "error": "ts_instance_not_selected", "debugProtocolFeature": "editor-repl-runtime-readonly-evaluate"}
		_last_repl_result = missing_record.duplicate(true)
		_write_json("editor_repl_runtime", missing_record)
		return missing_record
	var watch_expressions := _build_watch_expressions()
	var results: Array = []
	for expression in watch_expressions:
		var expression_text := String(expression)
		_repl_history.push_back(expression_text)
		results.push_back(runtime.call("evaluate_debug_expression", {
			"handle": String(record.get("handle", "")),
			"className": String(record.get("className", "")),
			"sourcePath": String(record.get("sourcePath", "")),
			"nodePath": String(record.get("nodePath", "")),
			"expression": expression_text
		}))
	var result := {
		"ok": true,
		"debugProtocolFeature": "editor-repl-runtime-readonly-evaluate",
		"runtimeMethod": "evaluate_debug_expression",
		"sideEffectsAllowed": false,
		"watchExpressions": watch_expressions,
		"results": results,
		"historySize": _repl_history.size()
	}
	_last_repl_result = result.duplicate(true)
	_last_watch_expression_result = result.duplicate(true)
	_variables_output.text = _json(result)
	_write_status("editor_repl_runtime: %s" % String(result.get("debugProtocolFeature", "")))
	return result


func _build_watch_expressions() -> Array:
	var expressions: Array = []
	for raw_expression in _expression_edit.text.split(";", false):
		var expression := String(raw_expression).strip_edges()
		if not expression.is_empty():
			expressions.push_back(expression)
	if expressions.is_empty():
		expressions.push_back("this")
	return expressions


func _apply_selected_source_line_to_breakpoint(write_status := true) -> void:
	var record := _selected_script_record()
	if record.is_empty():
		if write_status:
			_write_status("没有选中的 TS instance，无法填充源码行断点。")
		return
	var source_member_lines := _metadata_dictionary(record.get("sourceMemberLines", {}))
	if source_member_lines.is_empty():
		if write_status:
			_write_status("选中 TS instance 没有 sourceMemberLines。")
		return
	var method := _debug_method_for_event(_event_type_edit.text.strip_edges())
	if method.is_empty():
		if write_status:
			_write_status("当前 eventType 没有对应 TS 生命周期方法。")
		return
	var line := int(source_member_lines.get(method, 0))
	if line <= 0:
		if write_status:
			_write_status("sourceMemberLines 中没有 %s 行号。" % method)
		return
	_source_path_edit.text = String(record.get("sourcePath", _source_path_edit.text))
	_line_spin.value = line
	_column_spin.value = 1
	if write_status:
		_write_status("已填充源码行断点: %s:%s %s" % [_source_path_edit.text, line, method])


func _open_selected_script_source() -> void:
	var request := _build_selected_source_request()
	_last_open_source_request = request.duplicate(true)
	if request.is_empty():
		_write_status("没有可打开的 TS 源脚本。")
		return
	if _editor_plugin != null and Engine.is_editor_hint():
		var resource := load(String(request.get("sourcePath", "")))
		if resource != null:
			_editor_plugin.get_editor_interface().edit_resource(resource)
			var script_editor := _editor_plugin.get_editor_interface().get_script_editor()
			if script_editor != null and script_editor.has_method("goto_line"):
				script_editor.call("goto_line", max(0, int(request.get("line", 1)) - 1))
	_write_status("open_source: %s:%s %s" % [
		String(request.get("sourcePath", "")),
		int(request.get("line", 0)),
		String(request.get("method", ""))
	])


func _build_selected_source_request() -> Dictionary:
	var record := _selected_script_record()
	if record.is_empty():
		return {}
	var source_path := String(record.get("sourcePath", _source_path_edit.text)).strip_edges()
	if source_path.is_empty():
		return {}
	var method := _debug_method_for_event(_event_type_edit.text.strip_edges())
	var line := int(_line_spin.value)
	var source_member_lines := _metadata_dictionary(record.get("sourceMemberLines", {}))
	if not method.is_empty() and source_member_lines.has(method):
		line = int(source_member_lines.get(method, line))
	return {
		"sourcePath": source_path,
		"line": line,
		"column": int(_column_spin.value),
		"eventType": _event_type_edit.text.strip_edges(),
		"method": method,
		"className": String(record.get("className", "")),
		"handle": String(record.get("handle", ""))
	}


func _build_debug_config_snapshot() -> Dictionary:
	var source_request := _build_selected_source_request()
	var snapshot := _last_snapshot.duplicate(true)
	var watch_expressions := _build_watch_expressions()
	return {
		"schemaVersion": "godottsx-debug-config-v1",
		"runtimePath": String(_runtime_path),
		"protocolVersion": String(snapshot.get("protocolVersion", "")),
		"backend": _metadata_dictionary(snapshot.get("backend", {})),
		"sourcePath": String(source_request.get("sourcePath", _source_path_edit.text.strip_edges())),
		"line": int(source_request.get("line", _line_spin.value)),
		"column": int(source_request.get("column", _column_spin.value)),
		"eventType": String(source_request.get("eventType", _event_type_edit.text.strip_edges())),
		"method": String(source_request.get("method", "")),
		"className": String(source_request.get("className", "")),
		"handle": String(source_request.get("handle", "")),
		"pauseOnHit": _pause_on_hit_check.button_pressed,
		"watchExpression": String(watch_expressions[0]),
		"watchExpressions": watch_expressions,
		"breakpoints": _metadata_dictionary(snapshot.get("breakpoints", {})),
		"scriptRecords": _metadata_dictionary(snapshot.get("scriptRecords", {})),
		"runtimeHealth": _metadata_dictionary(snapshot.get("runtimeHealth", {}))
	}


func _build_debug_protocol_snapshot() -> Dictionary:
	var snapshot := _last_snapshot.duplicate(true)
	if not snapshot.has("protocolVersion") or String(snapshot.get("protocolVersion", "")).is_empty():
		snapshot["protocolVersion"] = "godottsx-debug-v1"
	snapshot["watchExpressions"] = _build_watch_expressions()
	snapshot["watchResults"] = _last_watch_expression_result.duplicate(true)
	snapshot["panelProtocolFeature"] = "editor-panel-watch-expression-snapshot"
	snapshot["editorReplRuntime"] = {
		"schemaVersion": "godottsx-editor-repl-runtime-v1",
		"debugProtocolFeature": "editor-repl-runtime-readonly-evaluate",
		"runtimeMethod": "evaluate_debug_expression",
		"sideEffectsAllowed": false,
		"lastResult": _last_repl_result.duplicate(true),
		"history": _repl_history.duplicate()
	}
	return snapshot


func _apply_debug_config_snapshot(json_text: String) -> void:
	var parsed := JSON.parse_string(json_text)
	if not (parsed is Dictionary):
		_write_status("调试配置 JSON 无效。")
		return
	var config := _metadata_dictionary(parsed)
	if String(config.get("schemaVersion", "")) != "godottsx-debug-config-v1":
		_write_status("调试配置 schemaVersion 无效。")
		return
	_runtime_path = NodePath(String(config.get("runtimePath", "")))
	if not String(_runtime_path).is_empty():
		_runtime_path_edit.text = String(_runtime_path)
	_source_path_edit.text = String(config.get("sourcePath", _source_path_edit.text)).strip_edges()
	_event_type_edit.text = String(config.get("eventType", _event_type_edit.text)).strip_edges()
	_line_spin.value = int(config.get("line", _line_spin.value))
	_column_spin.value = int(config.get("column", _column_spin.value))
	_pause_on_hit_check.button_pressed = bool(config.get("pauseOnHit", _pause_on_hit_check.button_pressed))
	if config.has("watchExpressions") and config.get("watchExpressions", []) is Array:
		var restored_expressions: Array[String] = []
		for expression in Array(config.get("watchExpressions", [])):
			var expression_text := String(expression).strip_edges()
			if not expression_text.is_empty():
				restored_expressions.push_back(expression_text)
		_expression_edit.text = "; ".join(restored_expressions)
	else:
		_expression_edit.text = String(config.get("watchExpression", _expression_edit.text)).strip_edges()
	_write_json("debug_config_applied", config)


func _save_debug_config_profile(profile_name: String) -> Dictionary:
	var normalized_name := profile_name.strip_edges()
	if normalized_name.is_empty():
		return {"ok": false, "error": "profile_name_required"}
	var store := _read_debug_profile_store()
	var profiles := _metadata_dictionary(store.get("profiles", {}))
	profiles[normalized_name] = _build_debug_config_snapshot()
	store["profiles"] = profiles
	var save_result := _write_debug_profile_store(store)
	if not save_result.get("ok", false):
		return save_result
	return {"ok": true, "profileName": normalized_name, "profileCount": profiles.size()}


func _load_debug_config_profile(profile_name: String) -> Dictionary:
	var normalized_name := profile_name.strip_edges()
	if normalized_name.is_empty():
		return {"ok": false, "error": "profile_name_required"}
	var store := _read_debug_profile_store()
	var profiles := _metadata_dictionary(store.get("profiles", {}))
	if not profiles.has(normalized_name):
		return {"ok": false, "error": "profile_not_found", "profileName": normalized_name}
	var config := _metadata_dictionary(profiles.get(normalized_name, {}))
	_apply_debug_config_snapshot(JSON.stringify(config))
	return {"ok": true, "profileName": normalized_name, "config": config}


func _list_debug_config_profiles() -> Dictionary:
	var store := _read_debug_profile_store()
	var profiles := _metadata_dictionary(store.get("profiles", {}))
	var profile_names: Array[String] = []
	for profile_name in profiles.keys():
		profile_names.push_back(String(profile_name))
	profile_names.sort()
	return {"ok": true, "profiles": profile_names, "profileCount": profile_names.size()}


func _delete_debug_config_profile(profile_name: String) -> Dictionary:
	var normalized_name := profile_name.strip_edges()
	if normalized_name.is_empty():
		return {"ok": false, "error": "profile_name_required"}
	var store := _read_debug_profile_store()
	var profiles := _metadata_dictionary(store.get("profiles", {}))
	if not profiles.has(normalized_name):
		return {"ok": false, "error": "profile_not_found", "profileName": normalized_name}
	profiles.erase(normalized_name)
	store["profiles"] = profiles
	var save_result := _write_debug_profile_store(store)
	if not save_result.get("ok", false):
		return save_result
	return {"ok": true, "profileName": normalized_name, "profileCount": profiles.size()}


func _export_debug_config_profile_file(profile_name: String, file_path: String) -> Dictionary:
	var normalized_name := profile_name.strip_edges()
	if normalized_name.is_empty():
		return {"ok": false, "error": "profile_name_required"}
	var normalized_path := file_path.strip_edges()
	if normalized_path.is_empty():
		return {"ok": false, "error": "profile_file_path_required"}
	var store := _read_debug_profile_store()
	var profiles := _metadata_dictionary(store.get("profiles", {}))
	if not profiles.has(normalized_name):
		return {"ok": false, "error": "profile_not_found", "profileName": normalized_name}
	var profile_file := {
		"schemaVersion": "godottsx-debug-profile-file-v1",
		"profileName": normalized_name,
		"config": _metadata_dictionary(profiles.get(normalized_name, {}))
	}
	var absolute_path := ProjectSettings.globalize_path(normalized_path)
	DirAccess.make_dir_recursive_absolute(absolute_path.get_base_dir())
	var file := FileAccess.open(normalized_path, FileAccess.WRITE)
	if file == null:
		return {"ok": false, "error": "profile_file_open_failed", "path": normalized_path}
	file.store_string(JSON.stringify(profile_file, "\t"))
	return {
		"ok": true,
		"schemaVersion": String(profile_file.get("schemaVersion", "")),
		"profileName": normalized_name,
		"path": normalized_path
	}


func _import_debug_config_profile_file(file_path: String, override_profile_name := "") -> Dictionary:
	var normalized_path := file_path.strip_edges()
	if normalized_path.is_empty():
		return {"ok": false, "error": "profile_file_path_required"}
	if not FileAccess.file_exists(normalized_path):
		return {"ok": false, "error": "profile_file_not_found", "path": normalized_path}
	var file := FileAccess.open(normalized_path, FileAccess.READ)
	if file == null:
		return {"ok": false, "error": "profile_file_open_failed", "path": normalized_path}
	var parser := JSON.new()
	var parse_error := parser.parse(file.get_as_text())
	if parse_error != OK:
		return {"ok": false, "error": "profile_file_invalid_json", "path": normalized_path}
	var parsed := parser.data
	if not (parsed is Dictionary):
		return {"ok": false, "error": "profile_file_invalid_json", "path": normalized_path}
	var profile_file := _metadata_dictionary(parsed)
	if String(profile_file.get("schemaVersion", "")) != "godottsx-debug-profile-file-v1":
		return {"ok": false, "error": "profile_file_schema_invalid", "path": normalized_path}
	var config := _metadata_dictionary(profile_file.get("config", {}))
	if String(config.get("schemaVersion", "")) != "godottsx-debug-config-v1":
		return {"ok": false, "error": "profile_file_config_schema_invalid", "path": normalized_path}
	var imported_name := override_profile_name.strip_edges()
	if imported_name.is_empty():
		imported_name = String(profile_file.get("profileName", "")).strip_edges()
	if imported_name.is_empty():
		return {"ok": false, "error": "profile_name_required", "path": normalized_path}
	var store := _read_debug_profile_store()
	var profiles := _metadata_dictionary(store.get("profiles", {}))
	profiles[imported_name] = config
	store["profiles"] = profiles
	var save_result := _write_debug_profile_store(store)
	if not save_result.get("ok", false):
		return save_result
	return {"ok": true, "profileName": imported_name, "path": normalized_path, "profileCount": profiles.size()}


func _export_debug_session_file(file_path: String) -> Dictionary:
	var normalized_path := file_path.strip_edges()
	if normalized_path.is_empty():
		return {"ok": false, "error": "debug_session_file_path_required"}
	var session_file := {
		"schemaVersion": "godottsx-debug-session-file-v1",
		"debugConfig": _build_debug_config_snapshot(),
		"debugProtocolSnapshot": _build_debug_protocol_snapshot(),
		"profileName": _profile_name_edit.text.strip_edges(),
		"profileFilePath": _profile_file_path_edit.text.strip_edges()
	}
	var absolute_path := ProjectSettings.globalize_path(normalized_path)
	DirAccess.make_dir_recursive_absolute(absolute_path.get_base_dir())
	var file := FileAccess.open(normalized_path, FileAccess.WRITE)
	if file == null:
		return {"ok": false, "error": "debug_session_file_open_failed", "path": normalized_path}
	file.store_string(JSON.stringify(session_file, "\t"))
	return {
		"ok": true,
		"schemaVersion": String(session_file.get("schemaVersion", "")),
		"path": normalized_path,
		"profileName": String(session_file.get("profileName", ""))
	}


func _import_debug_session_file(file_path: String) -> Dictionary:
	var normalized_path := file_path.strip_edges()
	if normalized_path.is_empty():
		return {"ok": false, "error": "debug_session_file_path_required"}
	if not FileAccess.file_exists(normalized_path):
		return {"ok": false, "error": "debug_session_file_not_found", "path": normalized_path}
	var file := FileAccess.open(normalized_path, FileAccess.READ)
	if file == null:
		return {"ok": false, "error": "debug_session_file_open_failed", "path": normalized_path}
	var parser := JSON.new()
	var parse_error := parser.parse(file.get_as_text())
	if parse_error != OK:
		return {"ok": false, "error": "debug_session_file_invalid_json", "path": normalized_path}
	if not (parser.data is Dictionary):
		return {"ok": false, "error": "debug_session_file_invalid_json", "path": normalized_path}
	var session_file := _metadata_dictionary(parser.data)
	if String(session_file.get("schemaVersion", "")) != "godottsx-debug-session-file-v1":
		return {"ok": false, "error": "debug_session_file_schema_invalid", "path": normalized_path}
	var debug_config := _metadata_dictionary(session_file.get("debugConfig", {}))
	if String(debug_config.get("schemaVersion", "")) != "godottsx-debug-config-v1":
		return {"ok": false, "error": "debug_session_debug_config_schema_invalid", "path": normalized_path}
	var protocol_snapshot := _metadata_dictionary(session_file.get("debugProtocolSnapshot", {}))
	if String(protocol_snapshot.get("protocolVersion", "")) != "godottsx-debug-v1":
		return {"ok": false, "error": "debug_session_protocol_schema_invalid", "path": normalized_path}
	_apply_debug_config_snapshot(JSON.stringify(debug_config))
	_last_snapshot = protocol_snapshot.duplicate(true)
	_last_watch_expression_result = _metadata_dictionary(protocol_snapshot.get("watchResults", {}))
	if session_file.has("profileName"):
		_profile_name_edit.text = String(session_file.get("profileName", _profile_name_edit.text)).strip_edges()
	if session_file.has("profileFilePath"):
		_profile_file_path_edit.text = String(session_file.get("profileFilePath", _profile_file_path_edit.text)).strip_edges()
	_render_snapshot(_build_debug_protocol_snapshot())
	return {
		"ok": true,
		"schemaVersion": String(session_file.get("schemaVersion", "")),
		"path": normalized_path,
		"profileName": _profile_name_edit.text.strip_edges()
	}


func _read_debug_profile_store() -> Dictionary:
	if not FileAccess.file_exists(_debug_profile_store_path):
		return {"schemaVersion": "godottsx-debug-profile-store-v1", "profiles": {}}
	var file := FileAccess.open(_debug_profile_store_path, FileAccess.READ)
	if file == null:
		return {"schemaVersion": "godottsx-debug-profile-store-v1", "profiles": {}}
	var parsed := JSON.parse_string(file.get_as_text())
	if not (parsed is Dictionary):
		return {"schemaVersion": "godottsx-debug-profile-store-v1", "profiles": {}}
	var store := _metadata_dictionary(parsed)
	if String(store.get("schemaVersion", "")) != "godottsx-debug-profile-store-v1":
		return {"schemaVersion": "godottsx-debug-profile-store-v1", "profiles": {}}
	if not (store.get("profiles", {}) is Dictionary):
		store["profiles"] = {}
	return store


func _write_debug_profile_store(store: Dictionary) -> Dictionary:
	store["schemaVersion"] = "godottsx-debug-profile-store-v1"
	if not (store.get("profiles", {}) is Dictionary):
		store["profiles"] = {}
	var absolute_path := ProjectSettings.globalize_path(_debug_profile_store_path)
	var parent_dir := absolute_path.get_base_dir()
	DirAccess.make_dir_recursive_absolute(parent_dir)
	var file := FileAccess.open(_debug_profile_store_path, FileAccess.WRITE)
	if file == null:
		return {"ok": false, "error": "profile_store_open_failed", "path": _debug_profile_store_path}
	file.store_string(JSON.stringify(store, "\t"))
	return {"ok": true, "path": _debug_profile_store_path}


func _debug_method_for_event(event_type: String) -> String:
	match event_type:
		"godot.behaviour.start":
			return "start"
		"godot.behaviour.update":
			return "update"
		"godot.behaviour.physics_update":
			return "physicsUpdate"
		"godot.behaviour.input":
			return "input"
		"godot.behaviour.dispose":
			return "dispose"
	return ""


func _selected_script_record() -> Dictionary:
	var selected := _scripts_list.get_selected_items()
	if selected.is_empty():
		return {}
	return _metadata_dictionary(_scripts_list.get_item_metadata(selected[0]))


func _metadata_dictionary(value: Variant) -> Dictionary:
	if value is Dictionary:
		return value.duplicate(true)
	return {}


func _write_status(message: String) -> void:
	if _status_label != null:
		_status_label.text = message
	if _summary_output != null:
		_summary_output.text = message


func _write_json(title: String, value: Variant) -> void:
	_summary_output.text = "%s\n%s" % [title, _json(value)]


func _json(value: Variant) -> String:
	return JSON.stringify(value, "\t")


func _on_start_cdp_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime，请先输入 Runtime NodePath 或运行场景。")
		return
	var port := int(_cdp_port_spin.value)
	var wait_brk := _cdp_wait_check.button_pressed
	var status: Dictionary = _metadata_dictionary(runtime.call("start_cdp_inspector", port, "127.0.0.1", wait_brk))
	_cdp_last_status = status
	_update_cdp_status_label(status)
	_write_json("CDP Inspector 已启动", status)


func _on_stop_cdp_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 GodotTSXRuntime。")
		return
	var status: Dictionary = _metadata_dictionary(runtime.call("stop_cdp_inspector"))
	_cdp_last_status = status
	_update_cdp_status_label(status)
	_write_json("CDP Inspector 已停止", status)


func _on_copy_devtools_url_pressed() -> void:
	var port := int(_cdp_port_spin.value)
	var url := String(_cdp_last_status.get("devtoolsUrl", "devtools://devtools/bundled/js_app.html?experiments=true&v8only=true&ws=127.0.0.1:%d/godottsx" % port))
	DisplayServer.clipboard_set(url)
	_write_status("已复制 DevTools 链接：%s" % url)


func _on_generate_vscode_launch_pressed() -> void:
	var port := int(_cdp_port_spin.value)
	var launch_res := write_vscode_launch_json(port)
	_write_json("VS Code launch.json 已更新", launch_res)


func write_vscode_launch_json(port: int = 9229) -> Dictionary:
	var project_root := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var vscode_dir := project_root.path_join(".vscode")
	DirAccess.make_dir_recursive_absolute(vscode_dir)
	var launch_path := vscode_dir.path_join("launch.json")
	var data := {"version": "0.2.0", "configurations": []}
	if FileAccess.file_exists(launch_path):
		var f_read := FileAccess.open(launch_path, FileAccess.READ)
		if f_read != null:
			var parsed: Variant = JSON.parse_string(f_read.get_as_text())
			if parsed is Dictionary:
				data = parsed
	var godot_exe := OS.get_executable_path().replace("\\", "/")
	var launch_entry := {
		"name": "Launch Godot & Debug TS (F5)",
		"type": "pwa-node",
		"request": "launch",
		"runtimeExecutable": godot_exe,
		"runtimeArgs": ["--path", "${workspaceFolder}"],
		"cwd": "${workspaceFolder}",
		"env": {
			"GODOTTSX_INSPECTOR_PORT": str(port),
			"GODOTTSX_INSPECTOR_WAIT": "1",
			"GODOTTSX_HOT_RELOAD": "1"
		},
		"attachSimplePort": port,
		"continueOnAttach": true,
		"localRoot": "${workspaceFolder}",
		"remoteRoot": "${workspaceFolder}",
		"sourceMaps": true,
		"skipFiles": ["<node_internals>/**"]
	}
	var attach_entry := {
		"name": "Attach GodotTSX V8 (%d)" % port,
		"type": "node",
		"request": "attach",
		"address": "127.0.0.1",
		"port": port,
		"restart": true,
		"localRoot": "${workspaceFolder}",
		"remoteRoot": "${workspaceFolder}",
		"sourceMaps": true,
		"skipFiles": ["<node_internals>/**"]
	}
	var configs: Array = data.get("configurations", []) if data.get("configurations") is Array else []
	for desired in [launch_entry, attach_entry]:
		var replaced := false
		for i in range(configs.size()):
			if configs[i] is Dictionary and String(configs[i].get("name", "")) == String(desired["name"]):
				configs[i] = desired
				replaced = true
				break
		if not replaced:
			configs.append(desired)
	data["configurations"] = configs
	var f_write := FileAccess.open(launch_path, FileAccess.WRITE)
	if f_write == null:
		return {"ok": false, "error": "launch_json_write_failed", "path": launch_path}
	f_write.store_string(JSON.stringify(data, "  ") + "\n")
	return {"ok": true, "path": launch_path, "port": port}


func _update_cdp_status_label(status: Dictionary) -> void:
	if _cdp_status_label == null:
		return
	if bool(status.get("active", false)):
		_cdp_status_label.text = "CDP: listening %s (ws:%s)" % [
			String(status.get("wsUrl", "ws://127.0.0.1:9229/godottsx")),
			"connected" if bool(status.get("connected", false)) else "waiting"
		]
	else:
		_cdp_status_label.text = "CDP: stopped (port %d)" % int(_cdp_port_spin.value)


# ---------------------------------------------------------------------------
# Modern Clean In-Editor CDP Debugger + 1-Click VS Code Workflow
# ---------------------------------------------------------------------------

func _build_modern_debugger_ui() -> void:
	_modern_root = VBoxContainer.new()
	_modern_root.name = "ModernTsDebuggerRoot"
	_modern_root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_modern_root.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(_modern_root)

	var toolbar := HFlowContainer.new()
	toolbar.add_theme_constant_override("h_separation", 6)
	toolbar.add_theme_constant_override("v_separation", 4)
	_modern_root.add_child(toolbar)

	_conn_badge_label = Label.new()
	_conn_badge_label.text = I18n.t("● 待机（可直接在下方点行号打红点断点，或用 VS Code 按 F5 一键调试）", "● Idle (click gutter for breakpoints, or press F5 in VS Code)")
	_conn_badge_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	toolbar.add_child(_conn_badge_label)

	var play_debug_btn := Button.new()
	play_debug_btn.text = I18n.t("▶ 断点运行游戏", "▶ Debug Run")
	play_debug_btn.tooltip_text = I18n.t("启动主场景并自动将本面板连接到游戏 V8 (9229)，命中下方设置的红点断点", "Launch main scene and attach V8 CDP (port 9229) to hit breakpoints")
	play_debug_btn.pressed.connect(_on_modern_play_and_debug_pressed)
	toolbar.add_child(play_debug_btn)

	_connect_toggle_btn = Button.new()
	_connect_toggle_btn.text = I18n.t("连接运行中游戏", "Attach Running")
	_connect_toggle_btn.tooltip_text = I18n.t("连接到已通过 F5 运行的游戏 (ws://127.0.0.1:9229/godottsx)", "Attach to running game via ws://127.0.0.1:9229/godottsx")
	_connect_toggle_btn.pressed.connect(_on_modern_toggle_connect_pressed)
	toolbar.add_child(_connect_toggle_btn)

	var resume_btn := Button.new()
	resume_btn.text = I18n.t("继续", "Resume")
	resume_btn.pressed.connect(func() -> void: _send_cdp_step_or_resume("Debugger.resume"))
	toolbar.add_child(resume_btn)

	var step_over_btn := Button.new()
	step_over_btn.text = I18n.t("单步跳过", "Step Over")
	step_over_btn.pressed.connect(func() -> void: _send_cdp_step_or_resume("Debugger.stepOver"))
	toolbar.add_child(step_over_btn)

	var step_into_btn := Button.new()
	step_into_btn.text = I18n.t("单步进入", "Step Into")
	step_into_btn.pressed.connect(func() -> void: _send_cdp_step_or_resume("Debugger.stepInto"))
	toolbar.add_child(step_into_btn)

	var step_out_btn := Button.new()
	step_out_btn.text = I18n.t("单步跳出", "Step Out")
	step_out_btn.pressed.connect(func() -> void: _send_cdp_step_or_resume("Debugger.stepOut"))
	toolbar.add_child(step_out_btn)

	var pause_btn := Button.new()
	pause_btn.text = I18n.t("暂停", "Pause")
	pause_btn.pressed.connect(func() -> void: _send_cdp_command("Debugger.pause", {}))
	toolbar.add_child(pause_btn)

	var vscode_btn := Button.new()
	vscode_btn.text = I18n.t("在 VS Code 中打开调试", "Debug in VS Code")
	vscode_btn.tooltip_text = I18n.t("自动生成一键 F5 配置并在 VS Code 中打开整个工程与当前脚本", "Generate F5 launch.json and open project in VS Code")
	vscode_btn.pressed.connect(_on_modern_open_vscode_pressed)
	toolbar.add_child(vscode_btn)

	var adv_btn := CheckButton.new()
	adv_btn.text = I18n.t("高级诊断", "Diagnostics")
	adv_btn.toggled.connect(_on_toggle_advanced_mode)
	toolbar.add_child(adv_btn)

	var main_split := HSplitContainer.new()
	main_split.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	main_split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	main_split.split_offset = 560
	_modern_root.add_child(main_split)

	# Left pane: TS file selector + CodeEdit with gutter breakpoints
	var left_pane := VBoxContainer.new()
	left_pane.custom_minimum_size.x = 320
	left_pane.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_pane.size_flags_vertical = Control.SIZE_EXPAND_FILL
	main_split.add_child(left_pane)

	var file_bar := HBoxContainer.new()
	left_pane.add_child(file_bar)

	var file_lbl := Label.new()
	file_lbl.text = I18n.t("TS 脚本:", "TS Script:")
	file_bar.add_child(file_lbl)

	_ts_script_selector = OptionButton.new()
	_ts_script_selector.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_ts_script_selector.item_selected.connect(_on_ts_script_selected)
	file_bar.add_child(_ts_script_selector)

	var refresh_files_btn := Button.new()
	refresh_files_btn.text = I18n.t("刷新列表", "Refresh")
	refresh_files_btn.pressed.connect(_refresh_ts_script_selector)
	file_bar.add_child(refresh_files_btn)

	var save_ts_btn := Button.new()
	save_ts_btn.text = I18n.t("保存脚本", "Save")
	save_ts_btn.pressed.connect(_save_current_ts_script)
	file_bar.add_child(save_ts_btn)

	_code_edit = CodeEdit.new()
	_code_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_code_edit.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_code_edit.gutters_draw_line_numbers = true
	_code_edit.gutters_draw_breakpoints_gutter = true
	_code_edit.gutters_draw_executing_lines = true
	_code_edit.syntax_highlighter = _create_ts_highlighter()
	_code_edit.breakpoint_toggled.connect(_on_gutter_breakpoint_toggled)
	left_pane.add_child(_code_edit)

	# Right pane: Call Stack + Variables + Console Evaluate
	var right_split := VSplitContainer.new()
	right_split.custom_minimum_size.x = 260
	right_split.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	main_split.add_child(right_split)

	var top_inspect := VSplitContainer.new()
	top_inspect.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_split.add_child(top_inspect)

	var stack_box := VBoxContainer.new()
	stack_box.custom_minimum_size.y = 90
	top_inspect.add_child(stack_box)

	var stack_lbl := Label.new()
	stack_lbl.text = I18n.t("调用栈 (Call Stack)", "Call Stack")
	stack_box.add_child(stack_lbl)

	_callstack_list = ItemList.new()
	_callstack_list.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_callstack_list.item_selected.connect(_on_callstack_frame_selected)
	stack_box.add_child(_callstack_list)

	var vars_box := VBoxContainer.new()
	vars_box.custom_minimum_size.y = 120
	vars_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	top_inspect.add_child(vars_box)

	var vars_lbl := Label.new()
	vars_lbl.text = I18n.t("当前变量 (this 与局部变量)", "Variables (this & Locals)")
	vars_box.add_child(vars_lbl)

	_vars_view = TextEdit.new()
	_vars_view.editable = false
	_vars_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_vars_view.placeholder_text = I18n.t("命中断点暂停后自动显示当前帧 this 属性与局部变量...", "Paused frame 'this' properties and local variables appear here...")
	vars_box.add_child(_vars_view)

	var eval_box := VBoxContainer.new()
	eval_box.custom_minimum_size.y = 110
	right_split.add_child(eval_box)

	var eval_row := HBoxContainer.new()
	eval_box.add_child(eval_row)

	_eval_input = LineEdit.new()
	_eval_input.placeholder_text = I18n.t("输入表达式回车求值，例如 this.speed", "Evaluate expression (e.g. this.speed)")
	_eval_input.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_eval_input.text_submitted.connect(func(_t: String) -> void: _on_modern_eval_pressed())
	eval_row.add_child(_eval_input)

	var eval_btn := Button.new()
	eval_btn.text = I18n.t("求值", "Eval")
	eval_btn.pressed.connect(_on_modern_eval_pressed)
	eval_row.add_child(eval_btn)

	_console_log_view = TextEdit.new()
	_console_log_view.editable = false
	_console_log_view.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_console_log_view.placeholder_text = I18n.t("调试输出与表达式求值结果...", "Debugger output and evaluation results...")
	eval_box.add_child(_console_log_view)

	call_deferred("_refresh_ts_script_selector")


func _create_ts_highlighter() -> CodeHighlighter:
	var hl := CodeHighlighter.new()
	hl.number_color = Color(0.65, 0.88, 0.65)
	hl.symbol_color = Color(0.82, 0.82, 0.88)
	hl.function_color = Color(0.86, 0.86, 0.58)
	hl.member_variable_color = Color(0.62, 0.82, 0.98)
	for kw in ["import", "from", "export", "class", "extends", "implements", "interface", "type", "const", "let", "var", "function", "return", "if", "else", "for", "while", "new", "this", "super", "true", "false", "null", "undefined", "void", "async", "await", "private", "protected", "public", "readonly"]:
		hl.add_keyword_color(kw, Color(0.78, 0.56, 0.92))
	hl.add_color_region("//", "", Color(0.45, 0.62, 0.45), true)
	hl.add_color_region("\"", "\"", Color(0.88, 0.64, 0.48), false)
	hl.add_color_region("'", "'", Color(0.88, 0.64, 0.48), false)
	return hl


func _on_toggle_advanced_mode(show_adv: bool) -> void:
	if _legacy_advanced_box != null:
		_legacy_advanced_box.visible = show_adv
	if _modern_root != null:
		_modern_root.size_flags_vertical = 0 if show_adv else Control.SIZE_EXPAND_FILL
		for i in range(1, _modern_root.get_child_count()):
			var ch := _modern_root.get_child(i) as Control
			if ch != null:
				ch.visible = not show_adv


func _refresh_ts_script_selector() -> void:
	if _ts_script_selector == null:
		return
	var prev_selected := _current_ts_path
	_ts_script_paths.clear()
	_collect_ts_files_recursive("res://", _ts_script_paths)
	_ts_script_paths.sort()
	_ts_script_selector.clear()
	var target_idx := 0
	for i in range(_ts_script_paths.size()):
		var p := _ts_script_paths[i]
		_ts_script_selector.add_item(p.trim_prefix("res://"))
		if p == prev_selected:
			target_idx = i
	if _ts_script_paths.size() > 0:
		_ts_script_selector.select(target_idx)
		_load_ts_script_into_editor(_ts_script_paths[target_idx])


func _collect_ts_files_recursive(dir_path: String, out_paths: Array[String]) -> void:
	var dir := DirAccess.open(dir_path)
	if dir == null:
		return
	dir.list_dir_begin()
	while true:
		var entry := dir.get_next()
		if entry.is_empty():
			break
		if entry.begins_with("."):
			continue
		var full := dir_path.path_join(entry) if dir_path != "res://" else "res://" + entry
		if dir.current_is_dir():
			if entry in ["addons", "libs", "bundle", "build", "node_modules", "export_templates"]:
				continue
			_collect_ts_files_recursive(full, out_paths)
		elif entry.ends_with(".ts") and not entry.ends_with(".d.ts"):
			out_paths.append(full)
	dir.list_dir_end()


func _on_ts_script_selected(idx: int) -> void:
	if idx >= 0 and idx < _ts_script_paths.size():
		_load_ts_script_into_editor(_ts_script_paths[idx])


func _load_ts_script_into_editor(res_path: String) -> void:
	if _code_edit == null or res_path.is_empty() or not FileAccess.file_exists(res_path):
		return
	_current_ts_path = res_path
	var fa := FileAccess.open(res_path, FileAccess.READ)
	if fa == null:
		return
	_suppress_gutter_signal = true
	_code_edit.text = fa.get_as_text()
	_code_edit.clear_breakpointed_lines()
	var file_bps: Dictionary = _ui_breakpoints.get(res_path, {})
	for line1_key in file_bps.keys():
		var line0 := int(line1_key) - 1
		if line0 >= 0 and line0 < _code_edit.get_line_count():
			_code_edit.set_line_as_breakpoint(line0, true)
	_suppress_gutter_signal = false


func _save_current_ts_script() -> void:
	if _current_ts_path.is_empty() or _code_edit == null:
		return
	var fa := FileAccess.open(_current_ts_path, FileAccess.WRITE)
	if fa != null:
		fa.store_string(_code_edit.text)
		_append_debug_console("[已保存] %s" % _current_ts_path)
		if _editor_plugin != null and Engine.is_editor_hint():
			var ei := _editor_plugin.get_editor_interface()
			if ei != null and ei.get_resource_filesystem() != null:
				ei.get_resource_filesystem().scan()


func _has_any_ui_breakpoint() -> bool:
	for k in _ui_breakpoints.keys():
		var d: Dictionary = _ui_breakpoints[k]
		if not d.is_empty():
			return true
	return false


func _on_gutter_breakpoint_toggled(line0: int) -> void:
	if _suppress_gutter_signal or _current_ts_path.is_empty():
		return
	var line1 := line0 + 1
	var is_set := _code_edit.is_line_breakpointed(line0)
	if not _ui_breakpoints.has(_current_ts_path):
		_ui_breakpoints[_current_ts_path] = {}
	var file_bps: Dictionary = _ui_breakpoints[_current_ts_path]
	if is_set:
		file_bps[line1] = ""
		_append_debug_console("[断点已添加] %s:%d" % [_current_ts_path, line1])
		if _is_ws_open():
			_send_single_breakpoint(_current_ts_path, line1)
	else:
		var old_bp_id := String(file_bps.get(line1, ""))
		file_bps.erase(line1)
		_append_debug_console("[断点已移除] %s:%d" % [_current_ts_path, line1])
		if _is_ws_open() and not old_bp_id.is_empty():
			_send_cdp_command("Debugger.removeBreakpoint", {"breakpointId": old_bp_id})


func _on_modern_open_vscode_pressed() -> void:
	var line1 := (_code_edit.get_caret_line() + 1) if _code_edit != null else 1
	if _editor_plugin != null and _editor_plugin.has_method("open_project_in_vscode"):
		var res: Dictionary = _editor_plugin.call("open_project_in_vscode", _current_ts_path, line1, 1)
		_append_debug_console("[VS Code] 已打开工程与脚本（在 VS Code 直接按 F5 即可启动或附加断点调试）: %s" % String(res.get("target", "")))
	else:
		write_vscode_launch_json(9229)


func _on_modern_play_and_debug_pressed() -> void:
	_rebuild_sourcemap_index()
	ProjectSettings.set_setting("godottsx/debugger/auto_start_cdp", true)
	ProjectSettings.set_setting("godottsx/debugger/cdp_port", 9229)
	ProjectSettings.set_setting("godottsx/debugger/wait_for_debugger", _has_any_ui_breakpoint())
	ProjectSettings.save()
	if _editor_plugin != null and Engine.is_editor_hint():
		var ei := _editor_plugin.get_editor_interface()
		if ei != null:
			_close_ws()
			_auto_connect_pending = true
			_auto_connect_timer = 0.25
			_auto_connect_retries = 0
			_set_badge("🟡 正在启动主场景并等待连接 V8 (127.0.0.1:9229)...")
			ei.play_main_scene()


func _on_modern_toggle_connect_pressed() -> void:
	if _ws != null and _ws.get_ready_state() != WebSocketPeer.STATE_CLOSED:
		_auto_connect_pending = false
		_close_ws()
		_set_badge("● 已断开内置调试器（现在可在 VS Code 按 F5 附加 9229）")
		return
	_rebuild_sourcemap_index()
	_start_ws_connect()


func _start_ws_connect() -> void:
	var port := int(_cdp_port_spin.value) if _cdp_port_spin != null else 9229
	_ws = WebSocketPeer.new()
	_ws_was_open = false
	var err := _ws.connect_to_url("ws://127.0.0.1:%d/godottsx" % port)
	if err != OK:
		_ws = null
		if not _auto_connect_pending:
			_set_badge("● 连接失败：请确认游戏正在运行 (port %d)" % port)


func _close_ws() -> void:
	if _ws != null:
		_ws.close()
		_ws = null
	_ws_was_open = false
	_cdp_paused_frames.clear()
	if _code_edit != null:
		_code_edit.clear_executing_lines()
	if _connect_toggle_btn != null:
		_connect_toggle_btn.text = "连接运行中游戏"


func _is_ws_open() -> bool:
	return _ws != null and _ws.get_ready_state() == WebSocketPeer.STATE_OPEN


func _process(delta: float) -> void:
	if not Engine.is_editor_hint():
		return
	if _auto_connect_pending:
		_auto_connect_timer -= delta
		if _auto_connect_timer <= 0.0:
			_auto_connect_timer = 0.3
			_auto_connect_retries += 1
			if _ws == null or _ws.get_ready_state() == WebSocketPeer.STATE_CLOSED:
				_start_ws_connect()
			if _auto_connect_retries > 40:
				_auto_connect_pending = false
				_reset_wait_for_debugger_setting()
				_set_badge("● 连接超时：未检测到 127.0.0.1:9229")

	if _ws == null:
		return
	_ws.poll()
	var st := _ws.get_ready_state()
	if st == WebSocketPeer.STATE_OPEN:
		if not _ws_was_open:
			_ws_was_open = true
			_auto_connect_pending = false
			_reset_wait_for_debugger_setting()
			if _connect_toggle_btn != null:
				_connect_toggle_btn.text = "断开连接"
			_set_badge("🟢 已连接运行中游戏 V8 (127.0.0.1:9229)")
			_on_cdp_ws_connected()
		while _ws.get_available_packet_count() > 0:
			var pkt_text := _ws.get_packet().get_string_from_utf8()
			_handle_cdp_packet(pkt_text)
	elif st == WebSocketPeer.STATE_CLOSED:
		if _ws_was_open:
			_ws_was_open = false
			if _code_edit != null:
				_code_edit.clear_executing_lines()
			if _connect_toggle_btn != null:
				_connect_toggle_btn.text = "连接运行中游戏"
			_set_badge("● 游戏调试连接已结束")
		_ws = null


func _reset_wait_for_debugger_setting() -> void:
	if bool(ProjectSettings.get_setting("godottsx/debugger/wait_for_debugger", false)):
		ProjectSettings.set_setting("godottsx/debugger/wait_for_debugger", false)
		ProjectSettings.save()


func _set_badge(msg: String) -> void:
	if _conn_badge_label != null:
		_conn_badge_label.text = msg


func _append_debug_console(line: String) -> void:
	if _console_log_view == null:
		return
	if _console_log_view.text.is_empty():
		_console_log_view.text = line
	else:
		_console_log_view.text += "\n" + line
	_console_log_view.scroll_vertical = _console_log_view.get_line_count()


func _send_cdp_command(method: String, params: Dictionary = {}, meta: Dictionary = {}) -> int:
	if not _is_ws_open():
		return -1
	var req_id := _cdp_next_id
	_cdp_next_id += 1
	if not meta.is_empty():
		_cdp_pending_Meta[req_id] = meta
	var msg := {"id": req_id, "method": method, "params": params}
	_ws.send_text(JSON.stringify(msg))
	return req_id


func _send_cdp_step_or_resume(method: String) -> void:
	if not _is_ws_open():
		_append_debug_console("尚未连接运行中游戏。")
		return
	_send_cdp_command(method, {})


func _on_cdp_ws_connected() -> void:
	_cdp_scripts_by_id.clear()
	_cdp_paused_frames.clear()
	_rebuild_sourcemap_index()
	_send_cdp_command("Runtime.enable", {})
	_send_cdp_command("Debugger.enable", {})
	for ts_path in _ui_breakpoints.keys():
		var file_bps: Dictionary = _ui_breakpoints[ts_path]
		for line1_key in file_bps.keys():
			_send_single_breakpoint(String(ts_path), int(line1_key))
	_send_cdp_command("Runtime.runIfWaitingForDebugger", {})


func _escape_regex_literal(s: String) -> String:
	var out := s
	for ch in ["\\", ".", "+", "*", "?", "^", "$", "(", ")", "[", "]", "{", "}"]:
		out = out.replace(ch, "\\" + ch)
	return out


func _send_single_breakpoint(ts_res_path: String, line1: int) -> void:
	var loc := _map_ts_to_generated(ts_res_path, line1)
	var rel_js := String(loc.get("relJs", ""))
	var gen_line0 := int(loc.get("line0", maxi(0, line1 - 1)))
	var params := {"lineNumber": gen_line0, "columnNumber": 0}
	if not rel_js.is_empty():
		params["urlRegex"] = _escape_regex_literal(rel_js) + "$"
	else:
		params["url"] = String(loc.get("url", ""))
	_send_cdp_command("Debugger.setBreakpointByUrl", params, {"kind": "set_bp", "tsPath": ts_res_path, "line1": line1})


func _handle_cdp_packet(raw_json: String) -> void:
	var parsed: Variant = JSON.parse_string(raw_json)
	if not (parsed is Dictionary):
		return
	var msg: Dictionary = parsed
	if msg.has("id"):
		var resp_id := int(msg["id"])
		var meta: Dictionary = _cdp_pending_Meta.get(resp_id, {})
		_cdp_pending_Meta.erase(resp_id)
		var result: Dictionary = msg.get("result", {}) if msg.get("result") is Dictionary else {}
		var kind := String(meta.get("kind", ""))
		if kind == "set_bp":
			var bp_id := String(result.get("breakpointId", ""))
			var ts_p := String(meta.get("tsPath", ""))
			var ln1 := int(meta.get("line1", 1))
			if _ui_breakpoints.has(ts_p) and (_ui_breakpoints[ts_p] as Dictionary).has(ln1):
				(_ui_breakpoints[ts_p] as Dictionary)[ln1] = bp_id
		elif kind == "get_props":
			_render_cdp_properties_response(String(meta.get("label", "")), result)
		elif kind == "eval":
			var r_obj: Dictionary = result.get("result", {}) if result.get("result") is Dictionary else {}
			var desc := String(r_obj.get("description", JSON.stringify(r_obj.get("value", r_obj.get("type", "undefined")))))
			_append_debug_console("=> %s" % desc)
		return

	var method := String(msg.get("method", ""))
	var params: Dictionary = msg.get("params", {}) if msg.get("params") is Dictionary else {}
	if method == "Debugger.scriptParsed":
		var sid := String(params.get("scriptId", ""))
		var surl := String(params.get("url", ""))
		if not sid.is_empty():
			_cdp_scripts_by_id[sid] = surl
	elif method == "Debugger.paused":
		_on_cdp_paused(params)
	elif method == "Debugger.resumed":
		_cdp_paused_frames.clear()
		if _code_edit != null:
			_code_edit.clear_executing_lines()
		_set_badge("🟢 运行中 (127.0.0.1:9229)")
	elif method == "Runtime.consoleAPICalled":
		var args_arr: Array = params.get("args", []) if params.get("args") is Array else []
		var parts: Array[String] = []
		for a in args_arr:
			if a is Dictionary:
				parts.append(String((a as Dictionary).get("value", (a as Dictionary).get("description", ""))))
		_append_debug_console("[console] " + " ".join(parts))


func _on_cdp_paused(params: Dictionary) -> void:
	_rebuild_sourcemap_index()
	_cdp_paused_frames = params.get("callFrames", []) if params.get("callFrames") is Array else []
	_callstack_list.clear()
	for i in range(_cdp_paused_frames.size()):
		if not (_cdp_paused_frames[i] is Dictionary):
			continue
		var cf: Dictionary = _cdp_paused_frames[i]
		var fn_name := String(cf.get("functionName", "(anonymous)"))
		if fn_name.is_empty():
			fn_name = "(anonymous)"
		var loc: Dictionary = cf.get("location", {}) if cf.get("location") is Dictionary else {}
		var sid := String(loc.get("scriptId", ""))
		var surl := String(cf.get("url", _cdp_scripts_by_id.get(sid, "")))
		var line0 := int(loc.get("lineNumber", 0))
		var mapped := _map_generated_to_ts(surl, line0)
		var display_file := String(mapped.get("tsPath", surl)).trim_prefix("res://")
		var display_line := int(mapped.get("line1", line0 + 1))
		_callstack_list.add_item("%s (%s:%d)" % [fn_name, display_file, display_line])
	if _cdp_paused_frames.size() > 0:
		_callstack_list.select(0)
		_select_paused_frame(0)


func _on_callstack_frame_selected(idx: int) -> void:
	_select_paused_frame(idx)


func _select_paused_frame(idx: int) -> void:
	if idx < 0 or idx >= _cdp_paused_frames.size() or not (_cdp_paused_frames[idx] is Dictionary):
		return
	_cdp_selected_frame_idx = idx
	var cf: Dictionary = _cdp_paused_frames[idx]
	var loc: Dictionary = cf.get("location", {}) if cf.get("location") is Dictionary else {}
	var sid := String(loc.get("scriptId", ""))
	var surl := String(cf.get("url", _cdp_scripts_by_id.get(sid, "")))
	var line0 := int(loc.get("lineNumber", 0))
	var mapped := _map_generated_to_ts(surl, line0)
	var ts_path := String(mapped.get("tsPath", ""))
	var ts_line1 := int(mapped.get("line1", line0 + 1))
	_set_badge("⏸ 已命中断点暂停：%s:%d" % [ts_path.trim_prefix("res://") if not ts_path.is_empty() else surl.get_file(), ts_line1])
	if not ts_path.is_empty() and FileAccess.file_exists(ts_path):
		if _current_ts_path != ts_path:
			for i in range(_ts_script_paths.size()):
				if _ts_script_paths[i] == ts_path:
					_ts_script_selector.select(i)
					break
			_load_ts_script_into_editor(ts_path)
		_code_edit.clear_executing_lines()
		var exec_line0 := clampi(ts_line1 - 1, 0, maxi(0, _code_edit.get_line_count() - 1))
		_code_edit.set_line_as_executing(exec_line0, true)
		_code_edit.set_caret_line(exec_line0)
		_code_edit.center_viewport_to_caret()

	if _vars_view != null:
		_vars_view.text = ""
	var this_obj: Dictionary = cf.get("this", {}) if cf.get("this") is Dictionary else {}
	var this_id := String(this_obj.get("objectId", ""))
	if not this_id.is_empty():
		_send_cdp_command("Runtime.getProperties", {"objectId": this_id, "ownProperties": true}, {"kind": "get_props", "label": "this"})
	var scopes: Array = cf.get("scopeChain", []) if cf.get("scopeChain") is Array else []
	for sc in scopes:
		if sc is Dictionary:
			var sc_type := String((sc as Dictionary).get("type", ""))
			if sc_type in ["local", "closure", "block"]:
				var sc_obj: Dictionary = (sc as Dictionary).get("object", {}) if (sc as Dictionary).get("object") is Dictionary else {}
				var sc_id := String(sc_obj.get("objectId", ""))
				if not sc_id.is_empty():
					_send_cdp_command("Runtime.getProperties", {"objectId": sc_id, "ownProperties": true}, {"kind": "get_props", "label": sc_type})
					break


func _render_cdp_properties_response(section_label: String, result: Dictionary) -> void:
	if _vars_view == null:
		return
	var props: Array = result.get("result", []) if result.get("result") is Array else []
	var lines: Array[String] = ["[%s]" % section_label]
	for p in props:
		if not (p is Dictionary):
			continue
		var pd: Dictionary = p
		var pname := String(pd.get("name", ""))
		if pname.begins_with("__") or pname == "constructor":
			continue
		var val_d: Dictionary = pd.get("value", {}) if pd.get("value") is Dictionary else {}
		var vtype := String(val_d.get("type", ""))
		if vtype == "function":
			continue
		var vstr := String(val_d.get("description", JSON.stringify(val_d.get("value", vtype))))
		lines.append("  %s = %s" % [pname, vstr])
	if lines.size() > 1:
		if not _vars_view.text.is_empty():
			_vars_view.text += "\n"
		_vars_view.text += "\n".join(lines)


func _on_modern_eval_pressed() -> void:
	if _eval_input == null:
		return
	var expr := _eval_input.text.strip_edges()
	if expr.is_empty() or not _is_ws_open():
		return
	_append_debug_console("> " + expr)
	if _cdp_paused_frames.size() > 0 and _cdp_selected_frame_idx < _cdp_paused_frames.size():
		var cf: Dictionary = _cdp_paused_frames[_cdp_selected_frame_idx]
		var cf_id := String(cf.get("callFrameId", ""))
		if not cf_id.is_empty():
			_send_cdp_command("Debugger.evaluateOnCallFrame", {"callFrameId": cf_id, "expression": expr, "returnByValue": false}, {"kind": "eval"})
			return
	_send_cdp_command("Runtime.evaluate", {"expression": expr, "returnByValue": false}, {"kind": "eval"})


# ---------------------------------------------------------------------------
# SourceMap v3 VLQ Forward & Reverse Line Mapper (.ts <-> bundle/*.js)
# ---------------------------------------------------------------------------

const _VLQ_CHARS := "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

func _rebuild_sourcemap_index() -> void:
	_sm_forward.clear()
	_sm_reverse.clear()
	var map_files: Array[String] = []
	_collect_sourcemap_files_recursive("res://bundle", map_files)
	for map_res in map_files:
		_index_single_sourcemap(map_res)


func _collect_sourcemap_files_recursive(dir_path: String, out_maps: Array[String]) -> void:
	if not DirAccess.dir_exists_absolute(ProjectSettings.globalize_path(dir_path)):
		return
	var dir := DirAccess.open(dir_path)
	if dir == null:
		return
	dir.list_dir_begin()
	while true:
		var entry := dir.get_next()
		if entry.is_empty():
			break
		if entry.begins_with("."):
			continue
		var full := dir_path.path_join(entry)
		if dir.current_is_dir():
			_collect_sourcemap_files_recursive(full, out_maps)
		elif entry.ends_with(".js.map"):
			out_maps.append(full)
	dir.list_dir_end()


func _index_single_sourcemap(map_res_path: String) -> void:
	var fa := FileAccess.open(map_res_path, FileAccess.READ)
	if fa == null:
		return
	var parsed: Variant = JSON.parse_string(fa.get_as_text())
	if not (parsed is Dictionary):
		return
	var sm: Dictionary = parsed
	var sources: Array = sm.get("sources", []) if sm.get("sources") is Array else []
	var mappings := String(sm.get("mappings", ""))
	if sources.is_empty() or mappings.is_empty():
		return

	var js_res_path := map_res_path.trim_suffix(".map")
	var rel_js := js_res_path.trim_prefix("res://")
	var abs_js := ProjectSettings.globalize_path(js_res_path).replace("\\", "/")
	var file_url := ("file://" if abs_js.begins_with("/") else "file:///") + abs_js
	var map_base_dir := ProjectSettings.globalize_path(map_res_path.get_base_dir()).replace("\\", "/")
	var project_abs := ProjectSettings.globalize_path("res://").replace("\\", "/").trim_suffix("/")

	var resolved_sources: Array[String] = []
	for s in sources:
		var s_str := String(s).replace("\\", "/")
		var cand_abs := s_str
		if not s_str.begins_with("/") and not (s_str.length() >= 2 and s_str[1] == ":"):
			cand_abs = map_base_dir.path_join(s_str).simplify_path()
		if cand_abs.to_lower().begins_with(project_abs.to_lower() + "/"):
			resolved_sources.append("res://" + cand_abs.substr(project_abs.length() + 1))
		elif FileAccess.file_exists("res://" + s_str.trim_prefix("./")):
			resolved_sources.append("res://" + s_str.trim_prefix("./"))
		else:
			resolved_sources.append(s_str)

	var src_idx := 0
	var orig_line0 := 0
	var orig_col0 := 0
	var gen_lines := mappings.split(";")
	for gen_line0 in range(gen_lines.size()):
		var line_str := gen_lines[gen_line0]
		if line_str.is_empty():
			continue
		var gen_col0 := 0
		for seg in line_str.split(","):
			if seg.is_empty():
				continue
			var vals := _decode_vlq_segment(seg)
			if vals.size() >= 4:
				gen_col0 += vals[0]
				src_idx += vals[1]
				orig_line0 += vals[2]
				orig_col0 += vals[3]
				if src_idx >= 0 and src_idx < resolved_sources.size():
					var ts_res := resolved_sources[src_idx]
					var ts_line1 := orig_line0 + 1
					var fwd_key := "%s:%d" % [ts_res, ts_line1]
					if not _sm_forward.has(fwd_key):
						_sm_forward[fwd_key] = {"relJs": rel_js, "url": file_url, "line0": gen_line0}
					var rev_key := "%s:%d" % [rel_js.to_lower(), gen_line0]
					if not _sm_reverse.has(rev_key):
						_sm_reverse[rev_key] = {"tsPath": ts_res, "line1": ts_line1}


func _decode_vlq_segment(seg: String) -> Array[int]:
	var out: Array[int] = []
	var shift := 0
	var value := 0
	for i in range(seg.length()):
		var digit := _VLQ_CHARS.find(seg[i])
		if digit < 0:
			break
		var cont := (digit & 32) != 0
		digit &= 31
		value += digit << shift
		if cont:
			shift += 5
		else:
			var neg := (value & 1) != 0
			value >>= 1
			out.append(-value if neg else value)
			value = 0
			shift = 0
	return out


func _map_ts_to_generated(ts_res_path: String, line1: int) -> Dictionary:
	for offset in range(0, 8):
		var key := "%s:%d" % [ts_res_path, line1 + offset]
		if _sm_forward.has(key):
			return _sm_forward[key]
	var fallback_rel := "bundle/" + ts_res_path.trim_prefix("res://").trim_suffix(".ts") + ".js"
	if not FileAccess.file_exists("res://" + fallback_rel):
		fallback_rel = "bundle/entry.js"
	var abs_js := ProjectSettings.globalize_path("res://" + fallback_rel).replace("\\", "/")
	var url := ("file://" if abs_js.begins_with("/") else "file:///") + abs_js
	return {"relJs": fallback_rel, "url": url, "line0": maxi(0, line1 - 1)}


func _map_generated_to_ts(script_url: String, gen_line0: int) -> Dictionary:
	var norm := script_url.replace("\\", "/").to_lower()
	var b_idx := norm.find("bundle/")
	if b_idx >= 0:
		var rel_js_lower := norm.substr(b_idx)
		for delta in [0, -1, 1, -2, 2]:
			var rev_key := "%s:%d" % [rel_js_lower, gen_line0 + delta]
			if _sm_reverse.has(rev_key):
				return _sm_reverse[rev_key]
		if rel_js_lower.begins_with("bundle/scripts/") and rel_js_lower.ends_with(".js"):
			var cand_ts := "res://" + script_url.replace("\\", "/").substr(b_idx + 7).trim_suffix(".js") + ".ts"
			if FileAccess.file_exists(cand_ts):
				return {"tsPath": cand_ts, "line1": gen_line0 + 1}
	return {}
