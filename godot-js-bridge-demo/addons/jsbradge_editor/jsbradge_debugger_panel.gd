@tool
extends VBoxContainer


var _runtime_path := NodePath("")
var _runtime_path_edit: LineEdit
var _source_path_edit: LineEdit
var _event_type_edit: LineEdit
var _line_spin: SpinBox
var _column_spin: SpinBox
var _pause_on_hit_check: CheckBox
var _output: TextEdit


func _init() -> void:
	name = "JsBradgeDebuggerPanel"
	custom_minimum_size = Vector2(720, 260)
	_build_ui()


func _build_ui() -> void:
	var title := Label.new()
	title.text = "JsBradge TS 生命周期边界调试"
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

	var breakpoint_button := Button.new()
	breakpoint_button.text = "设置断点"
	breakpoint_button.pressed.connect(_on_set_breakpoint_pressed)
	controls_row.add_child(breakpoint_button)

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

	_output = TextEdit.new()
	_output.editable = false
	_output.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(_output)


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
	_render_snapshot(runtime.call("get_debug_protocol_snapshot"))


func _on_refresh_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	_render_snapshot(runtime.call("get_debug_protocol_snapshot"))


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
	_write_json("set_debug_breakpoint", result)


func _on_pause_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	_write_json("pause_debugger", runtime.call("pause_debugger", {"code": "editor_panel_manual_pause"}))


func _on_resume_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	_write_json("resume_debugger", runtime.call("resume_debugger"))


func _on_step_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	_write_json("step_debugger", runtime.call("step_debugger"))


func _on_inspect_pressed() -> void:
	var runtime := _find_runtime()
	if runtime == null:
		_write_status("未找到 JsBradgeRuntime。")
		return
	var snapshot: Dictionary = runtime.call("get_debug_protocol_snapshot")
	var script_records: Dictionary = snapshot.get("scriptRecords", {})
	for key in script_records.keys():
		var record: Dictionary = script_records.get(key, {})
		var result: Dictionary = runtime.call("inspect_debug_variables", {
			"handle": String(key),
			"className": String(record.get("className", ""))
		})
		_write_json("inspect_debug_variables", result)
		return
	_write_status("没有可检查的 TS instance。")


func _render_snapshot(snapshot: Dictionary) -> void:
	var summary := {
		"protocolVersion": snapshot.get("protocolVersion", ""),
		"backend": snapshot.get("backend", {}),
		"debuggerPaused": snapshot.get("debuggerPaused", false),
		"stepMode": snapshot.get("stepMode", false),
		"pauseReason": snapshot.get("pauseReason", {}),
		"breakpoints": snapshot.get("breakpoints", {}),
		"recentDebugHits": snapshot.get("recentDebugHits", []),
		"recentConsoleEntries": snapshot.get("recentConsoleEntries", []),
		"recentDiagnostics": snapshot.get("recentDiagnostics", [])
	}
	_write_json("get_debug_protocol_snapshot", summary)


func _write_status(message: String) -> void:
	_output.text = message


func _write_json(title: String, value: Variant) -> void:
	_output.text = "%s\n%s" % [title, JSON.stringify(value, "\t")]
