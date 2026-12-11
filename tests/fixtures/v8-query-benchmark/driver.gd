extends Node

@export var empty_scene: PackedScene
@export var increment_scene: PackedScene
@export var native_scene: PackedScene
@export var gdscript_scene: PackedScene

var frame := 0
var first := 0
var previous := 0
var intervals := PackedInt64Array()
var callback_usec := PackedInt64Array()
var layer := "query"
var node_count := 1000
var warm_frames := 60
var sample_frames := 180

func _ready() -> void:
	if OS.has_environment("V8_FRAME_LAYER"):
		layer = OS.get_environment("V8_FRAME_LAYER")
	if OS.has_environment("V8_FRAME_NODES"):
		node_count = int(OS.get_environment("V8_FRAME_NODES"))
	if OS.get_environment("V8_FRAME_PILOT") == "1":
		warm_frames = 2
		sample_frames = 4
	if int(ProjectSettings.get_setting("application/run/low_processor_mode_sleep_usec")) != 0 or node_count < 1:
		push_error("Invalid frame measurement settings")
		get_tree().quit(1)
		return
	# The saved scenes carry the TS script references through both Godot and SDK exports.
	var model: Node = $Nodes/Model
	if layer != "query":
		var scenes := {"empty": empty_scene, "increment": increment_scene, "native": native_scene, "gdscript": gdscript_scene}
		var scene: PackedScene = scenes.get(layer)
		if scene == null:
			push_error("Missing frame model for " + layer)
			get_tree().quit(1)
			return
		model.free()
		model = scene.instantiate()
		$Nodes.add_child(model)
	for i in range(1, node_count):
		$Nodes.add_child(model.duplicate())

func _process(_delta: float) -> void:
	previous = first
	first = Time.get_ticks_usec()
	frame += 1

func end_frame() -> void:
	var finish := Time.get_ticks_usec()
	if frame <= warm_frames:
		return
	intervals.append(first - previous)
	callback_usec.append(finish - first)
	if intervals.size() < sample_frames:
		return
	var verified := 0
	var expected_sum := 0
	if layer == "query" or layer == "gdscript":
		expected_sum = frame * 7
	elif layer == "increment":
		expected_sum = frame
	for node in $Nodes.get_children():
		if node.is_processing() and node.get_process_priority() == 7 and node.call("readSum") == expected_sum:
			verified += 1
	var result = {} if OS.get_environment("V8_QUERY_FRAME_ONLY") == "1" else JSON.parse_string($Query.call("sample"))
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
	result["callbackUsec"] = callback_usec
	result["frames"] = frame
	result["layer"] = layer
	result["headlessSleepUsec"] = ProjectSettings.get_setting("application/run/low_processor_mode_sleep_usec")
	var output := FileAccess.open(OS.get_environment("V8_QUERY_RESULT"), FileAccess.WRITE)
	output.store_string(JSON.stringify(result))
	output.close()
	get_tree().quit()
