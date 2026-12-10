extends SceneTree

class QueryObserver extends Node3D:
	var runtime: GodotTSXRuntime
	func read_query_counts() -> String:
		return JSON.stringify(runtime.get_runtime_health().quickjs.typedObjectArena.scalarQueryCounts)

func _init() -> void:
	call_deferred("_run")

func _run() -> void:
	var rounds := int(OS.get_environment("GODOTTSX_TEST_ROUTE_ROUNDS"))
	var runtime := GodotTSXRuntime.new()
	root.add_child(runtime)
	var options := {"requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding", "bundleName": "public-nontiming"}
	runtime.initialize_runtime(options)
	options["manifestPath"] = "res://bundle/godottsx.bundle.json"
	var loaded: Dictionary = runtime.load_bundle_manifest(options)
	if not loaded.get("ok", false):
		printerr("load_bundle_manifest: ", loaded)
		quit(1)
		return
	var measure_queries := OS.get_environment("GODOTTSX_TEST_QUERY_COUNTS") == "1"
	var owner_node: Node3D
	if measure_queries:
		var observer := QueryObserver.new()
		observer.runtime = runtime
		owner_node = observer
	else:
		owner_node = Node3D.new()
	root.add_child(owner_node)
	var owner_record: Dictionary = runtime.register_external_object("NonTimingRoot", owner_node, "Node3D")
	if not owner_record.get("ok", false):
		printerr("register_external_object: ", owner_record)
		quit(1)
		return
	var rows := []
	for round_number in range(rounds):
		var result: Dictionary = runtime.call_ts_instance("godottsx.test.nonTimingRound", {"round": round_number, "object": owner_record.value, "measureQueries": measure_queries})
		if not result.get("ok", false) or not result.has("results"):
			printerr("non-timing round ", round_number, ": ", result)
			quit(1)
			return
		rows.append(result.results)
		print("Completed non-timing round ", round_number + 1, "/", rounds)
	runtime.dispose_runtime()
	var health: Dictionary = runtime.get_runtime_health()
	var arena: Dictionary = health.quickjs.typedObjectArena
	var teardown := {"completed": arena.get("teardownCompleted"), "sessionStarted": arena.get("sessionStarted")}
	if health.quickjs.has("exportedInstanceCacheCount"):
		teardown["exportedInstanceCacheCount"] = health.quickjs.exportedInstanceCacheCount
	for key in ["activeRecordCount", "callbackSlotActiveCount", "pendingGcReleaseCount", "pendingNativeDestroyCount", "pendingRefTransitionCount", "signalConnectionReleasePendingCount", "engineObjectHostLiveBindingCount", "receiverTurnPinCount"]:
		if arena.has(key):
			teardown[key] = arena[key]
	teardown["variantRecords"] = health.nativeVariantArena.activeRecordCount
	teardown["variantQueue"] = health.nativeVariantArena.pendingGcReleaseCount
	owner_node.free()
	runtime.free()
	var file := FileAccess.open("res://route-results.json", FileAccess.WRITE)
	file.store_string(JSON.stringify({"rounds": rows, "teardown": teardown}))
	file.close()
	quit(0)
