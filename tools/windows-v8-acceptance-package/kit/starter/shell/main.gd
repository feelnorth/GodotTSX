extends Node

var _last_build := ""
var _elapsed := 0.0
var _frames := 0
var _diagnostics_seen: Array[String] = []

func _ready() -> void:
	_last_build = _build_record()
	var health: Dictionary = $GodotTSXRuntime.get_runtime_health()
	print("godottsx_ready:" + JSON.stringify(health))
	if not health.get("initialized", false):
		get_tree().quit(1)

func _build_record() -> String:
	if FileAccess.file_exists("res://.godottsx/built.json"):
		return FileAccess.get_file_as_string("res://.godottsx/built.json")
	return ""

func _process(delta: float) -> void:
	_frames += 1
	_elapsed += delta
	if _elapsed >= 0.25:
		_elapsed = 0.0
		var next := _build_record()
		if next != "" and next != _last_build:
			_last_build = next
			var result: Dictionary = $GodotTSXRuntime.reload_bundle()
			print("godottsx_reload:" + JSON.stringify(result))
		var diagnostics: Array = $GodotTSXRuntime.get_recent_diagnostics()
		var current: Array[String] = []
		for diagnostic in diagnostics:
			var encoded := JSON.stringify(diagnostic)
			current.append(encoded)
			if encoded not in _diagnostics_seen:
				printerr("godottsx_diagnostic:" + encoded)
		_diagnostics_seen = current
	if "--smoke" in OS.get_cmdline_user_args() and _frames >= 12:
		var snapshot: Dictionary = $GodotTSXRuntime.get_runtime_snapshot()
		print("godottsx_smoke:" + JSON.stringify({"label": String($Player.get_child(0).text) if $Player.get_child_count() == 1 else "", "scriptCount": snapshot.get("scriptRecords", {}).size(), "diagnostics": $GodotTSXRuntime.get_recent_diagnostics()}))
		get_tree().quit(0)
