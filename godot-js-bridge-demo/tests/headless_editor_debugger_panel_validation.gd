extends SceneTree


func _init() -> void:
	var plugin_script: Script = load("res://addons/jsbradge_editor/plugin.gd")
	var panel_script: Script = load("res://addons/jsbradge_editor/jsbradge_debugger_panel.gd")
	if plugin_script == null or panel_script == null:
		printerr("editor_debugger_panel_script_load_failed")
		quit(1)
		return

	var panel: Control = panel_script.new()
	root.add_child(panel)
	await process_frame

	var required_methods := [
		"_find_runtime",
		"_render_snapshot",
		"_populate_snapshot",
		"_render_console_entries",
		"_render_diagnostics",
		"_render_debug_hits",
		"_inspect_selected_script",
		"_on_set_breakpoint_pressed",
		"_on_clear_breakpoints_pressed",
		"_on_pause_pressed",
		"_on_resume_pressed",
		"_on_step_pressed",
		"_on_inspect_pressed"
	]
	for method in required_methods:
		if not panel.has_method(method):
			printerr("editor_debugger_panel_method_missing:%s" % method)
			quit(1)
			return

	if String(panel.name) != "JsBradgeDebuggerPanel":
		printerr("editor_debugger_panel_name_invalid")
		quit(1)
		return

	panel.queue_free()
	print("editor_debugger_panel_validation_passed")
	quit(0)
