extends SceneTree

const COURT_SCENE = "res://scenes/basketball/basketball_demo.tscn"
const GAMEPLAY_FRAMES = 600
const SWITCH_COUNT = 48
const RELOAD_COUNT = 8

var output_dir := ""
var frame_clock: Array[int] = []
var draw_frames := 0
var boundary_index := 0
var failure := ""
var results := {}

func _init() -> void:
	call_deferred("_run")

func _frame_tick() -> void:
	frame_clock.append(Time.get_ticks_usec())

func _draw_tick() -> void:
	draw_frames += 1

func _frames(count: int) -> void:
	for frame in range(count):
		await process_frame

func _runtime() -> Node:
	return current_scene.get_node_or_null("JsBradgeRuntime") if current_scene else null

func _manager() -> Node:
	return current_scene.get_node_or_null("BasketballRuntimeService") if current_scene else null

func _ready_ball() -> RigidBody3D:
	var manager := _manager()
	if manager:
		for child in manager.get_children():
			if child is RigidBody3D and child.freeze and str(child.name).begins_with("basketball_ball_"):
				return child
	return null

func _wait_for_ball() -> bool:
	var until := Time.get_ticks_msec() + 3000
	while not _ready_ball():
		if Time.get_ticks_msec() >= until:
			return false
		await process_frame
	return true

func _touch(down: bool) -> void:
	var touch := InputEventScreenTouch.new()
	touch.index = 0
	touch.position = Vector2(240, 360)
	touch.pressed = down
	Input.parse_input_event(touch)

func _take_shots(count: int, measured: bool) -> Array[int]:
	var times: Array[int] = []
	await process_frame
	for frame in range(count):
		if frame % 90 == 10 and frame + 24 < count:
			_touch(true)
		elif frame % 90 == 34:
			_touch(false)
		await process_frame
		if measured:
			times.append(frame_clock[-1] - frame_clock[-2])
	return times

func _business() -> Dictionary:
	var runtime := _runtime()
	var manager := _manager()
	if not runtime or not manager:
		return {}
	var snapshot: Dictionary = runtime.get_runtime_snapshot()
	var health: Dictionary = runtime.get_runtime_health()
	var events := {"shot": 0, "spawn": 0, "score": 0}
	var recent_console: Array = snapshot.get("recentConsoleEntries", [])
	for entry in recent_console:
		var fragments: Array = [entry.get("message", "")]
		fragments.append_array(entry.get("args", []))
		for key in events:
			var wanted: String = {"shot": "basketball-ts-shot", "spawn": "basketball-ts-ball-spawned", "score": "basketball-ts-score-recorded"}[key]
			for fragment in fragments:
				var text := str(fragment)
				if text == wanted or text.begins_with(wanted + " "):
					events[key] += 1
					break
	var frozen := _ready_ball()
	var in_flight := 0
	for child in manager.get_children():
		if child is RigidBody3D and not child.freeze:
			in_flight += 1
	return {
		"events": events, "balls": manager.get_child_count(), "unfrozenBalls": in_flight,
		"readyBallId": str(frozen.get_instance_id()) if frozen else "",
		"managerId": str(manager.get_instance_id()), "scriptRecords": snapshot.get("scriptRecords", {}).size(),
		"instances": snapshot.get("instanceCount", -1), "diagnostics": runtime.get_recent_diagnostics(),
		"backend": snapshot.get("backend", {}).get("engine", ""), "route": health.get("engineTypedHost", {}).get("mode", ""),
		"reloads": health.get("reloadCount", -1), "recentConsoleExample": recent_console.slice(-3),
	}

func _scene_ids(node: Node, into: Array[int]) -> void:
	into.append(node.get_instance_id())
	for child in node.get_children():
		_scene_ids(child, into)

func _survivors(ids: Array[int]) -> int:
	var alive := 0
	for id in ids:
		if is_instance_id_valid(id):
			alive += 1
	return alive

func _switch(packed: PackedScene) -> Dictionary:
	var previous_ids: Array[int] = []
	if current_scene:
		_scene_ids(current_scene, previous_ids)
	var frame_index := frame_clock.size()
	var start := Time.get_ticks_usec()
	var error := change_scene_to_packed(packed)
	var submitted := Time.get_ticks_usec()
	if error != OK:
		return {"ok": false, "step": "change_scene_to_packed", "error": error}
	await scene_changed
	var attached := Time.get_ticks_usec()
	var usable := await _wait_for_ball()
	var ready := Time.get_ticks_usec()
	await process_frame
	var longest_frame := 0
	for index in range(maxi(frame_index, 1), frame_clock.size()):
		longest_frame = maxi(longest_frame, frame_clock[index] - frame_clock[index - 1])
	var next_ids: Array[int] = []
	_scene_ids(current_scene, next_ids)
	return {
		"ok": usable, "submitUs": submitted - start, "attachedUs": attached - start, "readyUs": ready - start,
		"longestFrameUs": longest_frame, "oldNodes": previous_ids.size(), "newNodes": next_ids.size(),
		"oldNodesStillAlive": _survivors(previous_ids),
	}

func _objects() -> Dictionary:
	var state := {
		"treeNodes": get_node_count(), "godotObjects": int(Performance.get_monitor(Performance.OBJECT_COUNT)),
		"orphanNodes": int(Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT)),
		"resources": int(Performance.get_monitor(Performance.OBJECT_RESOURCE_COUNT)),
	}
	var runtime := _runtime()
	if runtime:
		var health: Dictionary = runtime.get_runtime_health()
		var snapshot: Dictionary = runtime.get_runtime_snapshot()
		var arena: Dictionary = health.get("quickjs", {}).get("typedObjectArena", {})
		state["scriptRecords"] = snapshot.get("scriptRecords", {}).size()
		state["tsInstances"] = snapshot.get("instanceCount", -1)
		state["arena"] = arena
		state["nativeVariantArena"] = health.get("nativeVariantArena", {})
		state["teardown"] = health.get("lastBackendSessionTeardown", {})
	return state

func _unix_ms() -> int:
	return int(Time.get_unix_time_from_system() * 1000.0)

func _boundary(name: String) -> bool:
	boundary_index += 1
	var stem := output_dir.path_join(str(boundary_index))
	paused = true
	var snapshot := _objects()
	var request_ms := _unix_ms()
	var marker := FileAccess.open(stem + ".tmp", FileAccess.WRITE)
	if not marker:
		paused = false
		return false
	marker.store_string(name)
	marker.close()
	if DirAccess.rename_absolute(stem + ".tmp", stem + ".ready") != OK:
		paused = false
		return false
	var until := Time.get_ticks_msec() + 2500
	while not FileAccess.file_exists(stem + ".ack") and Time.get_ticks_msec() < until:
		await process_frame
	var has_ack := FileAccess.file_exists(stem + ".ack")
	results.boundaries.append({"index": boundary_index, "name": name, "requestMs": request_ms,
		"ackMs": _unix_ms(), "snapshot": snapshot, "ack": has_ack})
	paused = false
	return has_ack

func _report(ok: bool) -> void:
	results["ok"] = ok
	results["failure"] = failure
	results["pid"] = OS.get_process_id()
	var file := FileAccess.open(output_dir.path_join("game.json"), FileAccess.WRITE)
	if file:
		file.store_string(JSON.stringify(results) + "\n")
		file.close()
	print("basketball_field_done:" + JSON.stringify({"ok": ok, "failure": failure, "pid": OS.get_process_id()}))
	quit(0 if ok else 1)

func _abort(reason: String) -> void:
	failure = reason
	_report(false)

func _run() -> void:
	output_dir = OS.get_environment("JSBRADGE_FIELD_OUTPUT")
	Engine.max_fps = 60
	if DisplayServer.get_name() != "headless":
		DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	process_frame.connect(_frame_tick)
	RenderingServer.frame_post_draw.connect(_draw_tick)
	results = {"boundaries": [], "switches": [], "reloads": [],
		"screen": str(DisplayServer.window_get_size()), "display": DisplayServer.get_name(),
		"gpu": RenderingServer.get_video_adapter_name(),
		"vsync": int(DisplayServer.window_get_vsync_mode()), "engine": Engine.get_version_info().get("string", "")}
	await _frames(24)
	var preflight := "--preflight" in OS.get_cmdline_user_args()
	if not preflight and not await _boundary("startup_empty"):
		_abort("startup memory boundary")
		return
	var load_start := Time.get_ticks_usec()
	var packed := ResourceLoader.load(COURT_SCENE, "PackedScene") as PackedScene
	results["firstPackedLoadUs"] = Time.get_ticks_usec() - load_start
	if not packed:
		_abort("basketball PackedScene could not load")
		return
	results["firstMount"] = await _switch(packed)
	if not results.firstMount.ok:
		results["initialBusiness"] = _business()
		_abort("original TS gameplay did not spawn ball")
		return
	await _take_shots(120, false)
	results["warmGameplay"] = _business()
	results["drawCalls"] = RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME)
	results["drawFrames"] = draw_frames
	if results.warmGameplay.events.shot < 1 or results.warmGameplay.balls < 2 or not results.warmGameplay.diagnostics.is_empty():
		_abort("original TS shot and timed respawn not observed")
		return
	if preflight:
		unload_current_scene()
		await _frames(12)
		_report(true)
		return

	results["steadyFramesUs"] = await _take_shots(GAMEPLAY_FRAMES, true)
	results["steadyGameplay"] = _business()
	if not await _boundary("steady_gameplay"):
		_abort("steady gameplay memory boundary")
		return
	for round in range(SWITCH_COUNT):
		var transition := await _switch(packed)
		transition["round"] = round + 1
		results.switches.append(transition)
		if not transition.ok or transition.oldNodesStillAlive != 0:
			_abort("warm scene transition or old node disposal")
			return
		await _frames(8)

	await _frames(60)
	results["beforeReload"] = _business()
	if not await _boundary("before_reload"):
		_abort("before reload memory boundary")
		return
	var runtime := _runtime()
	for round in range(RELOAD_COUNT):
		var before := _business()
		var start := Time.get_ticks_usec()
		var reload: Dictionary = runtime.reload_bundle()
		var duration := Time.get_ticks_usec() - start
		await _frames(12)
		var after := _business()
		results.reloads.append({"round": round + 1, "timeUs": duration, "ok": reload.get("ok", false),
			"result": reload, "before": before, "after": after, "objects": _objects()})
		if not reload.get("ok", false):
			break
	await _frames(120)
	if not await _boundary("after_reload"):
		_abort("after reload memory boundary")
		return
	runtime.run_runtime_gc()
	await _frames(60)
	if not await _boundary("after_explicit_gc"):
		_abort("after GC memory boundary")
		return
	results["afterReloadGameplay"] = _business()
	await _take_shots(120, false)
	results["afterReloadShotReplay"] = _business()
	var unload_ids: Array[int] = []
	_scene_ids(current_scene, unload_ids)
	var unload_start := Time.get_ticks_usec()
	unload_current_scene()
	results["unloadUs"] = Time.get_ticks_usec() - unload_start
	results["unloadNodes"] = unload_ids.size()
	results["unloadSurvivors"] = _survivors(unload_ids)
	# Drop this harness's PackedScene reference so the idle snapshot does not
	# deliberately keep the court and its resources alive.
	packed = null
	await _frames(60)
	if not await _boundary("unloaded_1s"):
		_abort("first unload memory boundary")
		return
	await _frames(240)
	if not await _boundary("unloaded_5s"):
		_abort("settled unload memory boundary")
		return
	results["drawFrames"] = draw_frames
	results["maxFps"] = Engine.max_fps
	_report(true)
