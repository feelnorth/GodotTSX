extends Node

var frame := 0
var first := 0
var previous := 0
var intervals := PackedInt64Array()

func _ready() -> void:
	for i in range(1, 1000):
		$Nodes.add_child($Nodes/Model.duplicate())

func _process(_delta: float) -> void:
	previous = first
	first = Time.get_ticks_usec()
	frame += 1

func end_frame() -> void:
	if frame <= 60:
		return
	intervals.append(first - previous)
	if intervals.size() < 180:
		return
	var verified := 0
	for node in $Nodes.get_children():
		if node.call("readSum") == frame * 7:
			verified += 1
	var result = JSON.parse_string($Query.call("sample"))
	if result == null:
		push_error("Missing TS scalar query sample")
		get_tree().quit(1)
		return
	result["nodes"] = verified
	if OS.get_environment("GODOTTSX_TEST_QUERY_COUNTS") == "1":
		for i in range(Engine.get_script_language_count()):
			var lang = Engine.get_script_language(i)
			if lang.has_method("get_default_runtime"):
				var runtime = lang.call("get_default_runtime")
				result["counts"] = runtime.get_runtime_health().quickjs.typedObjectArena.scalarQueryCounts
				break
	result["intervals"] = intervals
	var output := FileAccess.open(OS.get_environment("V8_QUERY_RESULT"), FileAccess.WRITE)
	output.store_string(JSON.stringify(result))
	output.close()
	get_tree().quit()
