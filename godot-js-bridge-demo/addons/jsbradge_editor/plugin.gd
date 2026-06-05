@tool
extends EditorPlugin


const DebuggerPanel := preload("res://addons/jsbradge_editor/jsbradge_debugger_panel.gd")

var _panel: Control


func _enter_tree() -> void:
	_panel = DebuggerPanel.new()
	_panel.name = "JsBradgeTSDebuggerPanel"
	_panel.call("set_editor_plugin", self)
	add_control_to_bottom_panel(_panel, "JsBradge TS")


func _exit_tree() -> void:
	if _panel != null:
		remove_control_from_bottom_panel(_panel)
		_panel.queue_free()
		_panel = null
