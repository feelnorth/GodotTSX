extends SceneTree

func _init() -> void:
	var arguments := OS.get_cmdline_user_args()
	if arguments.size() != 1:
		printerr("export_files_argument_required")
		quit(1)
		return
	var metadata: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(arguments[0]))
	var packer := PCKPacker.new()
	var status := packer.pck_start(String(metadata.output))
	if status != OK:
		printerr("pck_start_failed:%d" % status)
		quit(1)
		return
	for item in metadata.files:
		status = packer.add_file(String(item.resource), String(item.source))
		if status != OK:
			printerr("pck_add_failed:%s:%d" % [item.resource, status])
			quit(1)
			return
	status = packer.flush()
	if status != OK:
		printerr("pck_flush_failed:%d" % status)
		quit(1)
		return
	print("jsbradge_pck_export_passed:%d" % metadata.files.size())
	quit(0)
