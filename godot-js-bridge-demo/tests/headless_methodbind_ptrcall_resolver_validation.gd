extends SceneTree


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	if !runtime.has_method("get_methodbind_ptrcall_report"):
		printerr("methodbind_ptrcall_report_method_missing")
		quit(1)
		return

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if String(report.get("schemaVersion", "")) != "jsbradge-methodbind-ptrcall-v1":
		printerr("methodbind_ptrcall_schema_invalid:%s" % JSON.stringify(report))
		quit(1)
		return

	if int(report.get("hotspotCount", 0)) < 6:
		printerr("methodbind_ptrcall_hotspot_count_invalid:%s" % JSON.stringify(report))
		quit(1)
		return

	if int(report.get("resolvedHotspotCount", 0)) < 6:
		printerr("methodbind_ptrcall_resolved_count_invalid:%s" % JSON.stringify(report))
		quit(1)
		return

	var unresolved: Array = report.get("unresolvedHotspots", [])
	if unresolved.size() != 0:
		printerr("methodbind_ptrcall_unresolved:%s" % JSON.stringify(report))
		quit(1)
		return

	print("methodbind_ptrcall_resolver_validation_passed resolved=%d" % int(report.get("resolvedHotspotCount", 0)))
	quit(0)
