@tool
extends VBoxContainer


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
var _debug_profile_store_path := "user://jsbradge-debugger-profiles.json"
var _editor_plugin: EditorPlugin


func _init() -> void:
	name = "JsBradgeDebuggerPanel"
	custom_minimum_size = Vector2(960, 420)
	_build_ui()


func _build_ui() -> void:
	var title := Label.new()
	title.text = "JsBradge TS 源码行调试工作台"
	add_child(title)

	var runtime_row := HBoxContainer.new()
	add_child(runtime_row)

	_runtime_path_edit = LineEdit.new()
	_runtime_path_edit.placeholder_text = "JsBradgeRuntime NodePath，例如 /root/EditorCommercialRuntimeDemo/JsBradgeRuntime"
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
	add_child(status_row)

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

	var breakpoint_row := HBoxContainer.new()
	add_child(breakpoint_row)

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
	add_child(controls_row)

	_profile_name_edit = LineEdit.new()
	_profile_name_edit.placeholder_text = "profile"
	_profile_name_edit.text = "default"
	_profile_name_edit.custom_minimum_size.x = 120
	controls_row.add_child(_profile_name_edit)

	_profile_file_path_edit = LineEdit.new()
	_profile_file_path_edit.placeholder_text = "Profile 文件路径"
	_profile_file_path_edit.text = "user://jsbradge-debug-profile.json"
	_profile_file_path_edit.custom_minimum_size.x = 220
	controls_row.add_child(_profile_file_path_edit)

	_session_file_path_edit = LineEdit.new()
	_session_file_path_edit.placeholder_text = "Session 文件路径"
	_session_file_path_edit.text = "user://jsbradge-debug-session.json"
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
	add_child(lists_row)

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
	if node.get_class() == "JsBradgeRuntime" or node.has_method("get_debug_protocol_snapshot"):
		return node
	for child in node.get_children():
		var found := _find_runtime_recursive(child)
		if found != null:
			return found
	return null


func _on_find_runtime_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	_write_status("Runtime: %s" % runtime.get_path())
	_refresh_runtime_snapshot(runtime)


func _on_refresh_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	_refresh_runtime_snapshot(runtime)


func _on_set_breakpoint_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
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
		_write_status("未找到 JsBradgeRuntime。")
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
		_write_status("未找到 JsBradgeRuntime。")
		return
	runtime.call("clear_debug_breakpoints")
	_write_status("clear_debug_breakpoints: ok")
	_refresh_runtime_snapshot(runtime)


func _on_pause_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	var result: Dictionary = runtime.call("pause_debugger", {"code": "editor_panel_manual_pause"})
	_write_status("pause_debugger: %s" % JSON.stringify(result))
	_refresh_runtime_snapshot(runtime)


func _on_resume_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	var result: Dictionary = runtime.call("resume_debugger")
	_write_status("resume_debugger: %s" % JSON.stringify(result))
	_refresh_runtime_snapshot(runtime)


func _on_step_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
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
		_write_status("未找到 JsBradgeRuntime。")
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
		_write_status("未找到 JsBradgeRuntime。")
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
		"schemaVersion": "jsbradge-debug-config-v1",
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
		snapshot["protocolVersion"] = "jsbradge-debug-v1"
	snapshot["watchExpressions"] = _build_watch_expressions()
	snapshot["watchResults"] = _last_watch_expression_result.duplicate(true)
	snapshot["panelProtocolFeature"] = "editor-panel-watch-expression-snapshot"
	snapshot["editorReplRuntime"] = {
		"schemaVersion": "jsbradge-editor-repl-runtime-v1",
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
	if String(config.get("schemaVersion", "")) != "jsbradge-debug-config-v1":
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
		"schemaVersion": "jsbradge-debug-profile-file-v1",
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
	if String(profile_file.get("schemaVersion", "")) != "jsbradge-debug-profile-file-v1":
		return {"ok": false, "error": "profile_file_schema_invalid", "path": normalized_path}
	var config := _metadata_dictionary(profile_file.get("config", {}))
	if String(config.get("schemaVersion", "")) != "jsbradge-debug-config-v1":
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
		"schemaVersion": "jsbradge-debug-session-file-v1",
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
	if String(session_file.get("schemaVersion", "")) != "jsbradge-debug-session-file-v1":
		return {"ok": false, "error": "debug_session_file_schema_invalid", "path": normalized_path}
	var debug_config := _metadata_dictionary(session_file.get("debugConfig", {}))
	if String(debug_config.get("schemaVersion", "")) != "jsbradge-debug-config-v1":
		return {"ok": false, "error": "debug_session_debug_config_schema_invalid", "path": normalized_path}
	var protocol_snapshot := _metadata_dictionary(session_file.get("debugProtocolSnapshot", {}))
	if String(protocol_snapshot.get("protocolVersion", "")) != "jsbradge-debug-v1":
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
		return {"schemaVersion": "jsbradge-debug-profile-store-v1", "profiles": {}}
	var file := FileAccess.open(_debug_profile_store_path, FileAccess.READ)
	if file == null:
		return {"schemaVersion": "jsbradge-debug-profile-store-v1", "profiles": {}}
	var parsed := JSON.parse_string(file.get_as_text())
	if not (parsed is Dictionary):
		return {"schemaVersion": "jsbradge-debug-profile-store-v1", "profiles": {}}
	var store := _metadata_dictionary(parsed)
	if String(store.get("schemaVersion", "")) != "jsbradge-debug-profile-store-v1":
		return {"schemaVersion": "jsbradge-debug-profile-store-v1", "profiles": {}}
	if not (store.get("profiles", {}) is Dictionary):
		store["profiles"] = {}
	return store


func _write_debug_profile_store(store: Dictionary) -> Dictionary:
	store["schemaVersion"] = "jsbradge-debug-profile-store-v1"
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
