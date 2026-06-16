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
		"_on_apply_source_line_pressed",
		"_apply_selected_source_line_to_breakpoint",
		"_debug_method_for_event",
		"_render_source_member_lines",
		"set_editor_plugin",
		"_on_open_source_pressed",
		"_open_selected_script_source",
		"_build_selected_source_request",
		"_on_debug_config_pressed",
		"_build_debug_config_snapshot",
		"_build_debug_protocol_snapshot",
		"_on_apply_debug_config_pressed",
		"_apply_debug_config_snapshot",
		"_save_debug_config_profile",
		"_load_debug_config_profile",
		"_list_debug_config_profiles",
		"_delete_debug_config_profile",
		"_export_debug_config_profile_file",
		"_import_debug_config_profile_file",
		"_on_export_profile_file_pressed",
		"_on_import_profile_file_pressed",
		"_on_export_debug_session_file_pressed",
		"_on_import_debug_session_file_pressed",
		"_export_debug_session_file",
		"_import_debug_session_file",
		"_on_set_breakpoint_pressed",
		"_on_clear_breakpoints_pressed",
		"_on_pause_pressed",
		"_on_resume_pressed",
		"_on_step_pressed",
		"_on_inspect_pressed"
		,
		"_on_repl_execute_pressed",
		"_execute_editor_repl"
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

	panel.call("_render_snapshot", {
		"protocolVersion": "jsbradge-debug-v1",
		"backend": {"kind": "native-embedded", "engine": "quickjs-ng"},
		"runtimeHealth": {"dispatchCount": 0, "failedDispatchCount": 0},
		"scriptRecords": {
			"editor-demo": {
				"className": "EditorCommercialRuntimeDemo",
				"sourcePath": "res://scripts/ts/EditorCommercialRuntimeDemo.ts",
				"nodePath": "/root/Demo",
				"sourceMemberLines": {
					"start": 12,
					"update": 34
				}
			}
		},
		"breakpoints": {},
		"recentConsoleEntries": [],
		"recentDiagnostics": [],
		"recentDebugHits": [],
		"debuggerPaused": false,
		"stepMode": false
	})
	var scripts_list: ItemList = panel.get("_scripts_list")
	if scripts_list == null or scripts_list.item_count != 1:
		printerr("editor_debugger_panel_source_line_script_list_invalid")
		quit(1)
		return
	scripts_list.select(0)
	var event_type_edit: LineEdit = panel.get("_event_type_edit")
	event_type_edit.text = "godot.behaviour.update"
	panel.call("_apply_selected_source_line_to_breakpoint")
	var line_spin: SpinBox = panel.get("_line_spin")
	var source_path_edit: LineEdit = panel.get("_source_path_edit")
	if int(line_spin.value) != 34:
		printerr("editor_debugger_panel_source_line_not_applied:%s" % int(line_spin.value))
		quit(1)
		return
	if source_path_edit.text != "res://scripts/ts/EditorCommercialRuntimeDemo.ts":
		printerr("editor_debugger_panel_source_path_not_applied:%s" % source_path_edit.text)
		quit(1)
		return
	panel.call("_open_selected_script_source")
	var source_request: Dictionary = panel.get("_last_open_source_request")
	if source_request.get("sourcePath", "") != "res://scripts/ts/EditorCommercialRuntimeDemo.ts":
		printerr("editor_debugger_panel_open_source_path_invalid:%s" % JSON.stringify(source_request))
		quit(1)
		return
	if int(source_request.get("line", 0)) != 34:
		printerr("editor_debugger_panel_open_source_line_invalid:%s" % JSON.stringify(source_request))
		quit(1)
		return
	if source_request.get("method", "") != "update":
		printerr("editor_debugger_panel_open_source_method_invalid:%s" % JSON.stringify(source_request))
		quit(1)
		return
	var debug_config: Dictionary = panel.call("_build_debug_config_snapshot")
	if debug_config.get("schemaVersion", "") != "jsbradge-debug-config-v1":
		printerr("editor_debugger_panel_debug_config_schema_invalid:%s" % JSON.stringify(debug_config))
		quit(1)
		return
	if debug_config.get("sourcePath", "") != "res://scripts/ts/EditorCommercialRuntimeDemo.ts":
		printerr("editor_debugger_panel_debug_config_source_invalid:%s" % JSON.stringify(debug_config))
		quit(1)
		return
	if int(debug_config.get("line", 0)) != 34:
		printerr("editor_debugger_panel_debug_config_line_invalid:%s" % JSON.stringify(debug_config))
		quit(1)
		return
	if debug_config.get("backend", {}).get("engine", "") != "quickjs-ng":
		printerr("editor_debugger_panel_debug_config_backend_invalid:%s" % JSON.stringify(debug_config))
		quit(1)
		return
	var expression_edit: LineEdit = panel.get("_expression_edit")
	expression_edit.text = "startCount + 1; className"
	debug_config = panel.call("_build_debug_config_snapshot")
	if String(debug_config.get("watchExpression", "")) != "startCount + 1":
		printerr("editor_debugger_panel_debug_config_watch_expression_invalid:%s" % JSON.stringify(debug_config))
		quit(1)
		return
	var watch_expressions: Array = debug_config.get("watchExpressions", [])
	if watch_expressions.size() != 2 or String(watch_expressions[0]) != "startCount + 1" or String(watch_expressions[1]) != "className":
		printerr("editor_debugger_panel_debug_config_watch_expressions_invalid:%s" % JSON.stringify(debug_config))
		quit(1)
		return
	panel.set("_last_watch_expression_result", {
		"ok": true,
		"debugProtocolFeature": "watch-expression-batch-readonly-evaluate",
		"watchExpressions": watch_expressions,
		"results": [
			{"ok": true, "expression": "startCount + 1", "value": 2, "readOnly": true},
			{"ok": true, "expression": "className", "value": "EditorCommercialRuntimeDemo", "readOnly": true}
		]
	})
	var protocol_snapshot: Dictionary = panel.call("_build_debug_protocol_snapshot")
	if protocol_snapshot.get("protocolVersion", "") != "jsbradge-debug-v1":
		printerr("editor_debugger_panel_protocol_snapshot_version_invalid:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	var protocol_watch_expressions: Array = protocol_snapshot.get("watchExpressions", [])
	if protocol_watch_expressions.size() != 2 or String(protocol_watch_expressions[0]) != "startCount + 1" or String(protocol_watch_expressions[1]) != "className":
		printerr("editor_debugger_panel_protocol_watch_expressions_invalid:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	var protocol_watch_results: Dictionary = protocol_snapshot.get("watchResults", {})
	if protocol_watch_results.get("debugProtocolFeature", "") != "watch-expression-batch-readonly-evaluate":
		printerr("editor_debugger_panel_protocol_watch_results_feature_invalid:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	var editor_repl_runtime: Dictionary = protocol_snapshot.get("editorReplRuntime", {})
	if editor_repl_runtime.get("debugProtocolFeature", "") != "editor-repl-runtime-readonly-evaluate":
		printerr("editor_debugger_panel_repl_runtime_feature_invalid:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	if editor_repl_runtime.get("runtimeMethod", "") != "evaluate_debug_expression":
		printerr("editor_debugger_panel_repl_runtime_method_invalid:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	if bool(editor_repl_runtime.get("sideEffectsAllowed", true)):
		printerr("editor_debugger_panel_repl_runtime_side_effects_invalid:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	if Array(protocol_watch_results.get("results", [])).size() != 2:
		printerr("editor_debugger_panel_protocol_watch_results_missing:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	source_path_edit.text = ""
	event_type_edit.text = ""
	line_spin.value = 0
	var column_spin: SpinBox = panel.get("_column_spin")
	column_spin.value = 0
	var pause_check: CheckBox = panel.get("_pause_on_hit_check")
	pause_check.button_pressed = false
	expression_edit.text = ""
	panel.call("_apply_debug_config_snapshot", JSON.stringify(debug_config))
	if source_path_edit.text != "res://scripts/ts/EditorCommercialRuntimeDemo.ts":
		printerr("editor_debugger_panel_apply_debug_config_source_invalid:%s" % source_path_edit.text)
		quit(1)
		return
	if event_type_edit.text != "godot.behaviour.update":
		printerr("editor_debugger_panel_apply_debug_config_event_invalid:%s" % event_type_edit.text)
		quit(1)
		return
	if int(line_spin.value) != 34 or int(column_spin.value) != 1:
		printerr("editor_debugger_panel_apply_debug_config_location_invalid:%s:%s" % [int(line_spin.value), int(column_spin.value)])
		quit(1)
		return
	if not pause_check.button_pressed:
		printerr("editor_debugger_panel_apply_debug_config_pause_invalid")
		quit(1)
		return
	if expression_edit.text != "startCount + 1; className":
		printerr("editor_debugger_panel_apply_debug_config_watch_expression_invalid:%s" % expression_edit.text)
		quit(1)
		return
	var profile_path := "user://jsbradge-debugger-panel-validation-profiles.json"
	panel.set("_debug_profile_store_path", profile_path)
	var profile_file_path_edit: LineEdit = panel.get("_profile_file_path_edit")
	if profile_file_path_edit == null:
		printerr("editor_debugger_panel_profile_file_path_edit_missing")
		quit(1)
		return
	var session_file_path_edit: LineEdit = panel.get("_session_file_path_edit")
	if session_file_path_edit == null:
		printerr("editor_debugger_panel_session_file_path_edit_missing")
		quit(1)
		return
	var save_result: Dictionary = panel.call("_save_debug_config_profile", "validation-profile")
	if not save_result.get("ok", false):
		printerr("editor_debugger_panel_save_profile_failed:%s" % JSON.stringify(save_result))
		quit(1)
		return
	var list_result: Dictionary = panel.call("_list_debug_config_profiles")
	if not list_result.get("ok", false):
		printerr("editor_debugger_panel_list_profile_failed:%s" % JSON.stringify(list_result))
		quit(1)
		return
	if not Array(list_result.get("profiles", [])).has("validation-profile"):
		printerr("editor_debugger_panel_list_profile_missing:%s" % JSON.stringify(list_result))
		quit(1)
		return
	source_path_edit.text = ""
	event_type_edit.text = ""
	line_spin.value = 0
	column_spin.value = 0
	pause_check.button_pressed = false
	expression_edit.text = ""
	var load_result: Dictionary = panel.call("_load_debug_config_profile", "validation-profile")
	if not load_result.get("ok", false):
		printerr("editor_debugger_panel_load_profile_failed:%s" % JSON.stringify(load_result))
		quit(1)
		return
	if source_path_edit.text != "res://scripts/ts/EditorCommercialRuntimeDemo.ts":
		printerr("editor_debugger_panel_load_profile_source_invalid:%s" % source_path_edit.text)
		quit(1)
		return
	if event_type_edit.text != "godot.behaviour.update":
		printerr("editor_debugger_panel_load_profile_event_invalid:%s" % event_type_edit.text)
		quit(1)
		return
	if int(line_spin.value) != 34 or int(column_spin.value) != 1:
		printerr("editor_debugger_panel_load_profile_location_invalid:%s:%s" % [int(line_spin.value), int(column_spin.value)])
		quit(1)
		return
	if not pause_check.button_pressed:
		printerr("editor_debugger_panel_load_profile_pause_invalid")
		quit(1)
		return
	if expression_edit.text != "startCount + 1; className":
		printerr("editor_debugger_panel_load_profile_watch_expression_invalid:%s" % expression_edit.text)
		quit(1)
		return
	var delete_result: Dictionary = panel.call("_delete_debug_config_profile", "validation-profile")
	if not delete_result.get("ok", false):
		printerr("editor_debugger_panel_delete_profile_failed:%s" % JSON.stringify(delete_result))
		quit(1)
		return
	var load_deleted_result: Dictionary = panel.call("_load_debug_config_profile", "validation-profile")
	if load_deleted_result.get("ok", false):
		printerr("editor_debugger_panel_deleted_profile_loaded:%s" % JSON.stringify(load_deleted_result))
		quit(1)
		return
	save_result = panel.call("_save_debug_config_profile", "portable-profile")
	if not save_result.get("ok", false):
		printerr("editor_debugger_panel_save_portable_profile_failed:%s" % JSON.stringify(save_result))
		quit(1)
		return
	var export_path := "user://jsbradge-debugger-panel-portable-profile.json"
	var profile_name_edit: LineEdit = panel.get("_profile_name_edit")
	profile_name_edit.text = "portable-profile"
	profile_file_path_edit.text = export_path
	panel.call("_on_export_profile_file_pressed")
	var export_result: Dictionary = JSON.parse_string(panel.get("_summary_output").text.split("\n", false, 1)[1])
	if not export_result.get("ok", false):
		printerr("editor_debugger_panel_export_profile_failed:%s" % JSON.stringify(export_result))
		quit(1)
		return
	if export_result.get("schemaVersion", "") != "jsbradge-debug-profile-file-v1":
		printerr("editor_debugger_panel_export_profile_schema_invalid:%s" % JSON.stringify(export_result))
		quit(1)
		return
	delete_result = panel.call("_delete_debug_config_profile", "portable-profile")
	if not delete_result.get("ok", false):
		printerr("editor_debugger_panel_delete_portable_profile_failed:%s" % JSON.stringify(delete_result))
		quit(1)
		return
	panel.call("_on_import_profile_file_pressed")
	var import_result: Dictionary = JSON.parse_string(panel.get("_summary_output").text.split("\n", false, 1)[1])
	if not import_result.get("ok", false):
		printerr("editor_debugger_panel_import_profile_failed:%s" % JSON.stringify(import_result))
		quit(1)
		return
	load_result = panel.call("_load_debug_config_profile", "portable-profile")
	if not load_result.get("ok", false):
		printerr("editor_debugger_panel_imported_profile_load_failed:%s" % JSON.stringify(load_result))
		quit(1)
		return
	var corrupt_path := "user://jsbradge-debugger-panel-corrupt-profile.json"
	var corrupt_file := FileAccess.open(corrupt_path, FileAccess.WRITE)
	corrupt_file.store_string("{not-json")
	corrupt_file.close()
	profile_file_path_edit.text = corrupt_path
	panel.call("_on_import_profile_file_pressed")
	var corrupt_import_result: Dictionary = JSON.parse_string(panel.get("_summary_output").text.split("\n", false, 1)[1])
	if corrupt_import_result.get("ok", false) or corrupt_import_result.get("error", "") != "profile_file_invalid_json":
		printerr("editor_debugger_panel_corrupt_profile_import_invalid:%s" % JSON.stringify(corrupt_import_result))
		quit(1)
		return
	var session_path := "user://jsbradge-debugger-panel-session.json"
	session_file_path_edit.text = session_path
	panel.call("_on_export_debug_session_file_pressed")
	var session_export_result: Dictionary = JSON.parse_string(panel.get("_summary_output").text.split("\n", false, 1)[1])
	if not session_export_result.get("ok", false):
		printerr("editor_debugger_panel_export_session_failed:%s" % JSON.stringify(session_export_result))
		quit(1)
		return
	if session_export_result.get("schemaVersion", "") != "jsbradge-debug-session-file-v1":
		printerr("editor_debugger_panel_export_session_schema_invalid:%s" % JSON.stringify(session_export_result))
		quit(1)
		return
	var session_file := FileAccess.open(session_path, FileAccess.READ)
	if session_file == null:
		printerr("editor_debugger_panel_export_session_file_missing:%s" % session_path)
		quit(1)
		return
	var session_payload: Dictionary = JSON.parse_string(session_file.get_as_text())
	if session_payload.get("schemaVersion", "") != "jsbradge-debug-session-file-v1":
		printerr("editor_debugger_panel_session_file_schema_invalid:%s" % JSON.stringify(session_payload))
		quit(1)
		return
	if session_payload.get("debugConfig", {}).get("schemaVersion", "") != "jsbradge-debug-config-v1":
		printerr("editor_debugger_panel_session_debug_config_missing:%s" % JSON.stringify(session_payload))
		quit(1)
		return
	if session_payload.get("debugProtocolSnapshot", {}).get("protocolVersion", "") != "jsbradge-debug-v1":
		printerr("editor_debugger_panel_session_protocol_snapshot_missing:%s" % JSON.stringify(session_payload))
		quit(1)
		return
	if session_payload.get("debugProtocolSnapshot", {}).get("watchResults", {}).get("debugProtocolFeature", "") != "watch-expression-batch-readonly-evaluate":
		printerr("editor_debugger_panel_session_watch_results_missing:%s" % JSON.stringify(session_payload))
		quit(1)
		return
	source_path_edit.text = ""
	event_type_edit.text = ""
	line_spin.value = 0
	column_spin.value = 0
	expression_edit.text = ""
	panel.set("_last_watch_expression_result", {})
	panel.call("_on_import_debug_session_file_pressed")
	var session_import_result: Dictionary = JSON.parse_string(panel.get("_summary_output").text.split("\n", false, 1)[1])
	if not session_import_result.get("ok", false):
		printerr("editor_debugger_panel_import_session_failed:%s" % JSON.stringify(session_import_result))
		quit(1)
		return
	if source_path_edit.text != "res://scripts/ts/EditorCommercialRuntimeDemo.ts":
		printerr("editor_debugger_panel_import_session_source_invalid:%s" % source_path_edit.text)
		quit(1)
		return
	if event_type_edit.text != "godot.behaviour.update":
		printerr("editor_debugger_panel_import_session_event_invalid:%s" % event_type_edit.text)
		quit(1)
		return
	if expression_edit.text != "startCount + 1; className":
		printerr("editor_debugger_panel_import_session_watch_expression_invalid:%s" % expression_edit.text)
		quit(1)
		return
	protocol_snapshot = panel.call("_build_debug_protocol_snapshot")
	if protocol_snapshot.get("watchResults", {}).get("debugProtocolFeature", "") != "watch-expression-batch-readonly-evaluate":
		printerr("editor_debugger_panel_import_session_watch_results_not_restored:%s" % JSON.stringify(protocol_snapshot))
		quit(1)
		return
	var invalid_session_path := "user://jsbradge-debugger-panel-invalid-session.json"
	var invalid_session_file := FileAccess.open(invalid_session_path, FileAccess.WRITE)
	invalid_session_file.store_string("{\"schemaVersion\":\"wrong\"}")
	invalid_session_file.close()
	session_file_path_edit.text = invalid_session_path
	panel.call("_on_import_debug_session_file_pressed")
	var invalid_session_result: Dictionary = JSON.parse_string(panel.get("_summary_output").text.split("\n", false, 1)[1])
	if invalid_session_result.get("ok", false) or invalid_session_result.get("error", "") != "debug_session_file_schema_invalid":
		printerr("editor_debugger_panel_invalid_session_import_invalid:%s" % JSON.stringify(invalid_session_result))
		quit(1)
		return
	if FileAccess.file_exists(profile_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(profile_path))
	if FileAccess.file_exists(export_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(export_path))
	if FileAccess.file_exists(corrupt_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(corrupt_path))
	if FileAccess.file_exists(session_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(session_path))
	if FileAccess.file_exists(invalid_session_path):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(invalid_session_path))

	panel.queue_free()
	print("editor_debugger_panel_validation_passed")
	quit(0)
