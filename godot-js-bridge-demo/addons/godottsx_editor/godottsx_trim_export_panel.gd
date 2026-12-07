@tool
extends VBoxContainer


const TRIM_PRESET_MAP := {
	"full-3d": {
		"3d": true, "physics_2d": true, "physics_3d": true, "navigation": true,
		"xr": false, "text_advanced": true, "audio_ogg": true, "audio_mp3": true,
		"video_theora": false, "webrtc": false, "mbedtls": true, "gdscript": false
	},
	"2d-standard": {
		"3d": false, "physics_2d": true, "physics_3d": false, "navigation": false,
		"xr": false, "text_advanced": true, "audio_ogg": true, "audio_mp3": true,
		"video_theora": false, "webrtc": false, "mbedtls": true, "gdscript": false
	},
	"2d-ultra": {
		"3d": false, "physics_2d": false, "physics_3d": false, "navigation": false,
		"xr": false, "text_advanced": false, "audio_ogg": false, "audio_mp3": false,
		"video_theora": false, "webrtc": false, "mbedtls": false, "gdscript": false
	}
}

const TRIM_MODULE_LABELS := {
	"3d": "3D 渲染与场景 (disable_3d)",
	"physics_2d": "2D 物理引擎 (GodotPhysics2D)",
	"physics_3d": "3D 物理引擎 (GodotPhysics3D)",
	"navigation": "2D/3D 导航寻路",
	"xr": "XR / OpenXR",
	"text_advanced": "矢量动态字体 (FreeType/TextServerFB)",
	"audio_ogg": "Ogg/Vorbis 音频",
	"audio_mp3": "MP3 音频",
	"video_theora": "Theora 视频",
	"webrtc": "WebRTC",
	"mbedtls": "mbedTLS",
	"gdscript": "GDScript 运行时"
}

const TRIM_SAVINGS_BROTLI_KB := {
	"3d": 1180, "physics_2d": 240, "physics_3d": 360, "navigation": 165,
	"xr": 90, "text_advanced": 430, "audio_ogg": 85, "audio_mp3": 45,
	"video_theora": 68, "webrtc": 70, "mbedtls": 145, "gdscript": 220
}

var _preset_option: OptionButton
var _profile_option: OptionButton
var _protect_win_check: CheckBox
var _module_checks: Dictionary = {}
var _estimate_label: Label
var _result_output: TextEdit
var _cli_runner_callback: Callable
var _async_cli_runner_callback: Callable
var _trim_config_path := "res://godottsx.trim.json"


func _init() -> void:
	name = "GodotTSXTrimExportPanel"
	custom_minimum_size = Vector2(920, 380)
	_build_ui()


func set_cli_runner(cb: Callable) -> void:
	_cli_runner_callback = cb


func set_async_cli_runner(cb: Callable) -> void:
	_async_cli_runner_callback = cb


func _build_ui() -> void:
	var top := HBoxContainer.new()
	add_child(top)

	var title := Label.new()
	title.text = "引擎功能裁剪预设："
	top.add_child(title)

	_preset_option = OptionButton.new()
	_preset_option.add_item("full-3d（全量 3D+2D）", 0)
	_preset_option.add_item("2d-standard（2D 标准）", 1)
	_preset_option.add_item("2d-ultra（2D 极致 <3MB）", 2)
	_preset_option.item_selected.connect(_on_preset_selected)
	top.add_child(_preset_option)

	var prof_lbl := Label.new()
	prof_lbl.text = "  绑定档案："
	top.add_child(prof_lbl)

	_profile_option = OptionButton.new()
	_profile_option.add_item("compact", 0)
	_profile_option.add_item("speed", 1)
	top.add_child(_profile_option)

	_estimate_label = Label.new()
	_estimate_label.text = "预估 .wasm.br: ~4.84 MB"
	_estimate_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	top.add_child(_estimate_label)

	var grid := GridContainer.new()
	grid.columns = 3
	add_child(grid)

	for mod_id in TRIM_MODULE_LABELS.keys():
		var cb := CheckBox.new()
		cb.text = String(TRIM_MODULE_LABELS[mod_id])
		cb.button_pressed = bool(TRIM_PRESET_MAP["full-3d"].get(mod_id, false))
		cb.toggled.connect(_on_module_toggled)
		grid.add_child(cb)
		_module_checks[mod_id] = cb

	var btn_row := HBoxContainer.new()
	add_child(btn_row)

	var save_btn := Button.new()
	save_btn.text = "保存 godottsx.trim.json"
	save_btn.pressed.connect(_on_save_trim_pressed)
	btn_row.add_child(save_btn)

	var scan_btn := Button.new()
	scan_btn.text = "运行防裁坏体检 (Static Scan)"
	scan_btn.pressed.connect(_on_scan_conflicts_pressed)
	btn_row.add_child(scan_btn)

	var gen_py_btn := Button.new()
	gen_py_btn.text = "生成 custom.py"
	gen_py_btn.pressed.connect(_on_generate_custom_py_pressed)
	btn_row.add_child(gen_py_btn)

	var sec_row := HBoxContainer.new()
	add_child(sec_row)

	_protect_win_check = CheckBox.new()
	_protect_win_check.text = "Windows 正式导出启用 V8 无源码字节码 + AEAD 加密加固 (.jse + 密钥烙印 Shipping DLL)"
	_protect_win_check.button_pressed = bool(ProjectSettings.get_setting("godottsx/security/protect_windows_release", true))
	_protect_win_check.toggled.connect(_on_protect_win_toggled)
	sec_row.add_child(_protect_win_check)

	var export_win_btn := Button.new()
	export_win_btn.text = "一键导出加固版 Windows 包"
	export_win_btn.pressed.connect(_on_export_protected_windows_pressed)
	sec_row.add_child(export_win_btn)

	var hotupdate_btn := Button.new()
	hotupdate_btn.text = "一键生成全量热更包 (.jse)"
	hotupdate_btn.pressed.connect(_on_build_hotupdate_pressed)
	sec_row.add_child(hotupdate_btn)

	_result_output = TextEdit.new()
	_result_output.editable = false
	_result_output.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_result_output.custom_minimum_size.y = 180
	add_child(_result_output)

	_load_trim_config_if_exists()
	_update_estimate_label()


func _preset_id_from_index(idx: int) -> String:
	match idx:
		1:
			return "2d-standard"
		2:
			return "2d-ultra"
	return "full-3d"


func _on_preset_selected(index: int) -> void:
	var preset_id := _preset_id_from_index(index)
	var preset: Dictionary = TRIM_PRESET_MAP.get(preset_id, TRIM_PRESET_MAP["full-3d"])
	for mod_id in _module_checks.keys():
		var cb: CheckBox = _module_checks[mod_id]
		cb.set_pressed_no_signal(bool(preset.get(mod_id, false)))
	_update_estimate_label()


func _on_module_toggled(_pressed: bool) -> void:
	_update_estimate_label()


func build_trim_config_dictionary() -> Dictionary:
	var modules := {}
	for mod_id in _module_checks.keys():
		var cb: CheckBox = _module_checks[mod_id]
		modules[mod_id] = cb.button_pressed
	var profile := "speed" if _profile_option.selected == 1 else "compact"
	return {
		"schema": "godottsx-trim-config-v1",
		"preset": _preset_id_from_index(_preset_option.selected),
		"bindingProfile": profile,
		"modules": modules
	}


func _update_estimate_label() -> void:
	var brotli_kb := 4960
	var full_mods: Dictionary = TRIM_PRESET_MAP["full-3d"]
	for mod_id in _module_checks.keys():
		var cb: CheckBox = _module_checks[mod_id]
		var enabled := cb.button_pressed
		var in_full := bool(full_mods.get(mod_id, false))
		var delta := int(TRIM_SAVINGS_BROTLI_KB.get(mod_id, 0))
		if in_full and not enabled:
			brotli_kb -= delta
		elif not in_full and enabled:
			brotli_kb += delta
	brotli_kb = max(1650, brotli_kb)
	_estimate_label.text = "预估 .wasm.br: ~%.2f MB (%d KB)" % [float(brotli_kb) / 1024.0, brotli_kb]


func _load_trim_config_if_exists() -> void:
	if not FileAccess.file_exists(_trim_config_path):
		return
	var f := FileAccess.open(_trim_config_path, FileAccess.READ)
	if f == null:
		return
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	if not (parsed is Dictionary):
		return
	var cfg: Dictionary = parsed
	var preset := String(cfg.get("preset", "full-3d"))
	if preset == "2d-standard":
		_preset_option.select(1)
	elif preset == "2d-ultra":
		_preset_option.select(2)
	else:
		_preset_option.select(0)
	_profile_option.select(1 if String(cfg.get("bindingProfile", "compact")) == "speed" else 0)
	if cfg.get("modules") is Dictionary:
		var mods: Dictionary = cfg["modules"]
		for mod_id in _module_checks.keys():
			if mods.has(mod_id):
				var cb: CheckBox = _module_checks[mod_id]
				cb.set_pressed_no_signal(bool(mods[mod_id]))


func save_trim_config() -> Dictionary:
	var cfg := build_trim_config_dictionary()
	var f := FileAccess.open(_trim_config_path, FileAccess.WRITE)
	if f == null:
		return {"ok": false, "error": "trim_config_write_failed"}
	f.store_string(JSON.stringify(cfg, "\t") + "\n")
	return {"ok": true, "path": _trim_config_path, "config": cfg}


func _on_save_trim_pressed() -> void:
	var res := save_trim_config()
	_result_output.text = JSON.stringify(res, "\t")


func _on_scan_conflicts_pressed() -> void:
	save_trim_config()
	if _async_cli_runner_callback.is_valid():
		_result_output.text = "正在后台执行静态防裁坏体检..."
		_async_cli_runner_callback.call(["trim-scan"], Callable(self, "_on_async_trim_result"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["trim-scan"])
		_result_output.text = JSON.stringify(res, "\t")
	else:
		_result_output.text = "CLI 未连接；请运行: npm run godottsx -- trim-scan --project ."


func _on_generate_custom_py_pressed() -> void:
	save_trim_config()
	if _async_cli_runner_callback.is_valid():
		_result_output.text = "正在后台生成 custom.py..."
		_async_cli_runner_callback.call(["trim-generate-custom-py"], Callable(self, "_on_async_trim_result"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["trim-generate-custom-py"])
		_result_output.text = JSON.stringify(res, "\t")
	else:
		_result_output.text = "CLI 未连接；请运行: npm run godottsx -- trim-generate-custom-py --project ."


func _format_hotupdate_diagnostics(res: Variant) -> String:
	if not (res is Dictionary):
		return JSON.stringify(res, "\t")
	var dict: Dictionary = res
	if String(dict.get("command", "")) != "hotupdate-build" or not (dict.get("outputs") is Dictionary):
		return JSON.stringify(res, "\t")
	var outputs: Dictionary = dict["outputs"]
	if not (outputs.get("minigame") is Dictionary):
		return JSON.stringify(res, "\t")
	var mg: Dictionary = outputs["minigame"]
	var lines := PackedStringArray()
	lines.append("=== 全量双核热更包 (.jse) 构建与性能悬崖体检报告 ===")
	lines.append("版本: %s | 全量包: %d B | 增量业务包 (logic.jse): %d B | 生态缓存包 (vendor.jse): %d B" % [
		String(dict.get("version", "")),
		int(mg.get("jseBytes", 0)),
		int(mg.get("logicBytes", 0)),
		int(mg.get("vendorBytes", 0)),
	])
	if mg.get("hotspotDiagnostics") is Dictionary:
		var diag: Dictionary = mg["hotspotDiagnostics"]
		var accel: Array = diag.get("acceleratedHotspots", []) if diag.get("acceleratedHotspots") is Array else []
		var warns: Array = diag.get("fallbackWarnings", []) if diag.get("fallbackWarnings") is Array else []
		lines.append("[Tier-2 寄存器/SIMD 已加速热点]: %d 项" % accel.size())
		for item in accel:
			if item is Dictionary:
				lines.append("  [FAST] %s (%s:%d, %d 条指令)" % [
					String(item.get("symbol", "")),
					String(item.get("file", "")),
					int(item.get("line", 1)),
					int(item.get("instCount", 0)),
				])
		if warns.size() > 0:
			lines.append("[性能悬崖回退预警]: %d 项 (已安全回退至 QuickJS 字节码)" % warns.size())
			for w in warns:
				if w is Dictionary:
					lines.append("  [WARN] %s (%s:%d:%d) -> %s" % [
						String(w.get("symbol", "")),
						String(w.get("file", "")),
						int(w.get("line", 1)),
						int(w.get("column", 1)),
						String(w.get("reason", "")),
					])
	lines.append("")
	lines.append(JSON.stringify(res, "\t"))
	return "\n".join(lines)


func _on_async_trim_result(res: Variant) -> void:
	if _result_output != null:
		_result_output.text = _format_hotupdate_diagnostics(res)


func _on_protect_win_toggled(pressed: bool) -> void:
	ProjectSettings.set_setting("godottsx/security/protect_windows_release", pressed)
	if Engine.is_editor_hint():
		ProjectSettings.save()


func _on_export_protected_windows_pressed() -> void:
	var profile := "speed" if _profile_option.selected == 1 else "compact"
	if _async_cli_runner_callback.is_valid():
		_result_output.text = "正在后台编译 V8 字节码、加密 .jse 并导出加固版 Windows 游戏包..."
		_async_cli_runner_callback.call(["export-windows", "--profile", profile], Callable(self, "_on_async_trim_result"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["export-windows", "--profile", profile])
		_result_output.text = JSON.stringify(res, "\t")
	else:
		_result_output.text = "CLI 未连接；请运行: npm run godottsx -- export-windows --project . --profile " + profile


func _on_build_hotupdate_pressed() -> void:
	var profile := "speed" if _profile_option.selected == 1 else "compact"
	if _async_cli_runner_callback.is_valid():
		_result_output.text = "正在后台构建全量业务与小游戏双核加密热更包 (.jse)..."
		_async_cli_runner_callback.call(["hotupdate-build", "--target", "minigame", "--profile", profile], Callable(self, "_on_async_trim_result"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(["hotupdate-build", "--target", "minigame", "--profile", profile])
		_result_output.text = _format_hotupdate_diagnostics(res)
	else:
		_result_output.text = "CLI 未连接；请运行: npm run godottsx -- hotupdate-build --project . --target minigame"
