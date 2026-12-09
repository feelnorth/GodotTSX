extends Node

func _ready() -> void:
	var subject := Node.new()
	var script: Script = preload("res://scripts/ReloadFields.ts")
	subject.set_script(script)
	add_child(subject)
	var runtime
	for i in range(Engine.get_script_language_count()):
		var language = Engine.get_script_language(i)
		if language.has_method("get_default_runtime"):
			runtime = language.get_default_runtime()
			break
	if runtime == null:
		push_error("Default script runtime unavailable")
		get_tree().quit(1)
		return

	# 给已经注册的节点增加第一个导出字段。通过运行时的属性事件保存字段，
	# 避免 node.get()/set() 提前在脚本实例上创建 Godot String handle。
	script.source_code = script.source_code.replace("amount = 1;", "@gdexport(\"float\")\n  amount = 1;")
	if script.reload(true) != OK or not subject.get_property_list().any(func(p): return p.name == &"amount"):
		push_error("Cannot add exported field to the registered instance")
		get_tree().quit(1)
		return
	# 快速注册的记录按需才写入 scriptRecords。在获取唯一实例的 handle 前展开记录。
	runtime.get_debug_protocol_snapshot()
	var records: Dictionary = runtime.get_runtime_snapshot().scriptRecords
	if records.size() != 1:
		push_error("Expected one live script record: " + str(records.keys()))
		get_tree().quit(1)
		return
	var handle = records.keys()[0]
	var change: Dictionary = runtime.dispatch_behaviour_event({"type": "godot.behaviour.property_changed",
		"payload": {"handle": handle, "name": "amount", "value": 7.0}})
	var before_reload: int = runtime.get_runtime_health().quickjs.exportedInstanceCacheCount
	var reload: Dictionary = runtime.reload_bundle()
	var restored: int = runtime.get_runtime_health().quickjs.exportedInstanceCacheCount
	subject.free()
	var released: int = runtime.get_runtime_health().quickjs.exportedInstanceCacheCount
	print("CACHE_RELOAD=", change.get("ok", false), "/", reload.get("restoredInstanceCount", -1),
		"/", before_reload, "/", restored, "/", released)
	get_tree().quit(0 if reload.get("ok", false) else 1)
