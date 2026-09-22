extends SceneTree

# Startup-only fixture: no benchmark, JavaScript bundle, extension, or Runtime.
func _initialize() -> void:
	var probe := FileAccess.open("user://startup-write-check.txt", FileAccess.WRITE_READ)
	if probe == null:
		push_error("STARTUP_PREFLIGHT_USER_WRITE_FAILED")
		quit(2)
		return
	probe.store_string("startup-write-check")
	probe.seek(0)
	var write_succeeded := probe.get_as_text() == "startup-write-check"
	probe.close()
	var report := {
		"schema": "jsbradge-startup-probe-v1",
		"processId": OS.get_process_id(),
		"userDataDir": OS.get_user_data_dir(),
		"writeSucceeded": write_succeeded,
		"godotVersion": Engine.get_version_info().get("string", "unknown"),
	}
	var output := FileAccess.open(OS.get_environment("JSBRADGE_STARTUP_REPORT"), FileAccess.WRITE)
	if output == null:
		push_error("STARTUP_PREFLIGHT_REPORT_WRITE_FAILED")
		quit(3)
		return
	output.store_string(JSON.stringify(report))
	output.close()
	if not write_succeeded:
		quit(4)
		return
	print("JSBRADGE_STARTUP_OK")
	quit(0)
