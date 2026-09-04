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
	if String(report.get("schemaVersion", "")) != "jsbradge-methodbind-ptrcall-bindings-v2":
		printerr("methodbind_ptrcall_schema_invalid:schema=%s binding_count=%d" % [
			String(report.get("schemaVersion", "")),
			int(report.get("bindingCount", report.get("hotspotCount", 0))),
		])
		quit(1)
		return

	if int(report.get("bindingCount", 0)) < 6:
		printerr("methodbind_ptrcall_binding_count_invalid:%d" % int(report.get("bindingCount", 0)))
		quit(1)
		return

	if int(report.get("resolvedBindingCount", 0)) < 6:
		printerr("methodbind_ptrcall_resolved_count_invalid:%d/%d" % [
			int(report.get("resolvedBindingCount", 0)),
			int(report.get("bindingCount", 0)),
		])
		quit(1)
		return

	var unresolved: Array = report.get("unresolvedBindings", [])
	if unresolved.size() != 0:
		printerr("methodbind_ptrcall_unresolved:count=%d first=%s" % [
			unresolved.size(),
			JSON.stringify(unresolved[0]),
		])
		quit(1)
		return

	print("methodbind_ptrcall_resolver_validation_passed resolved=%d" % int(report.get("resolvedBindingCount", 0)))
	quit(0)
