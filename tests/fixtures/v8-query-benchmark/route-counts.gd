extends "res://driver.gd"

# Only the test-probes project launches this scene. Read counters outside the
# node callbacks and before readSum() so verification calls cannot enter the totals.
var runtime: Node
var trace: Array[Dictionary] = []

func _ready() -> void:
	super._ready()
	for i in range(Engine.get_script_language_count()):
		var language = Engine.get_script_language(i)
		if language.has_method("get_default_runtime"):
			runtime = language.call("get_default_runtime")
			break

func counters() -> Dictionary:
	var arena: Dictionary = runtime.call("get_runtime_health").quickjs.typedObjectArena
	var method := OS.get_environment("P7_QUERY_METHOD_ID")
	return {
		"frame": frame,
		"query": arena.scalarQueryCounts.get(method, [0, 0, 0]),
		"recordContexts": arena.recordContextValidationCount,
		"receiverResolves": arena.receiverResolveCount,
		"callbackContexts": arena.callbackContextValidationCount,
	}

func _process(delta: float) -> void:
	if frame == 0:
		trace.append(counters())
		trace.append(counters())
	super._process(delta)

func end_frame() -> void:
	if frame in [1, 2, 4, 8, 16, 32, 60, 120, 180, 240]:
		trace.append(counters())
	if frame == 240:
		var output := FileAccess.open(OS.get_environment("P7_QUERY_TRACE"), FileAccess.WRITE)
		output.store_string(JSON.stringify(trace))
		output.close()
	super.end_frame()
