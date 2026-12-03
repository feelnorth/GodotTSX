extends "res://__pair/court_base.gd"

const SWITCHES = 24
const ORDINARY_FRAMES = 360
var role := ""
var app_root: Node
var app_runtime: Node

func _runtime() -> Node:
	return app_runtime

func _business() -> Dictionary:
	if role == "JsBradge-B":
		return super._business()
	var manager := _manager()
	var ball := _ready_ball()
	var sample: Dictionary = JSON.parse_string(manager.court_observation())
	sample["balls"] = manager.get_child_count()
	sample["readyBallId"] = str(ball.get_instance_id()) if ball else ""
	sample["unfrozenBalls"] = manager.get_child_count() - (1 if ball else 0)
	return sample

func _session() -> Dictionary:
	if role == "GodotJS":
		var item := _business()
		return {"mountOrdinal": item.mountOrdinal, "liveManagers": item.liveManagers, "v8": item.v8}
	var snapshot: Dictionary = app_runtime.get_runtime_snapshot()
	var health: Dictionary = app_runtime.get_runtime_health()
	var arena: Dictionary = health.get("quickjs", {}).get("typedObjectArena", {})
	return {"runtimeId": arena.get("runtimeId"), "weak": arena.get("strongNonRefWrapperPolicy") == false,
		"route": health.get("engineTypedHost", {}).get("mode"), "records": snapshot.scriptRecords.size(),
		"backend": snapshot.get("backend", {}).get("engine"), "instances": snapshot.instanceCount}

func _switch_with_session(packed: PackedScene) -> Dictionary:
	var transition := await _switch(packed)
	if transition.ok:
		transition["session"] = _session()
	return transition

func _run() -> void:
	output_dir = OS.get_environment("JSBRADGE_FIELD_OUTPUT")
	role = OS.get_environment("JSBRADGE_COURT_COMPARE_ROLE")
	Engine.max_fps = 60
	DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
	process_frame.connect(_frame_tick)
	RenderingServer.frame_post_draw.connect(_draw_tick)
	results = {"role": role, "switches": [], "screen": str(DisplayServer.window_get_size()),
		"display": DisplayServer.get_name(), "gpu": RenderingServer.get_video_adapter_name(),
		"vsync": int(DisplayServer.window_get_vsync_mode()), "engine": Engine.get_version_info().get("string", ""),
		"maxFps": Engine.max_fps}
	app_root = Node.new()
	app_root.name = "Main"
	root.add_child(app_root)
	if role == "JsBradge-B":
		app_runtime = ClassDB.instantiate("JsBradgeRuntime")
		app_runtime.name = "JsBradgeRuntime"
		app_root.add_child(app_runtime)
	elif role != "GodotJS":
		_abort("unexpected comparator role")
		return
	await _frames(24)
	var packed := ResourceLoader.load(COURT_SCENE, "PackedScene") as PackedScene
	if not packed:
		_abort("basketball scene missing")
		return
	results["firstMount"] = await _switch_with_session(packed)
	if not results.firstMount.ok:
		_abort("first mount did not yield a ready ball")
		return
	await _take_shots(120, false)
	results["warmGameplay"] = _business()
	results["drawCalls"] = RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME)
	if results.warmGameplay.events.shot != 1 or results.warmGameplay.events.spawn != 2 or results.warmGameplay.balls != 2:
		_abort("first shot or respawn parity")
		return
	var smoke := "--preflight" in OS.get_cmdline_user_args()
	if not smoke:
		results["ordinaryFramesUs"] = await _take_shots(ORDINARY_FRAMES, true)
		if not await _wait_for_ball():
			_abort("last respawn missing")
			return
		results["ordinaryAfter"] = _business()
		await _frames(4)
		results["untimedSettle"] = await _switch_with_session(packed)
		if not results.untimedSettle.ok:
			_abort("untimed settle missing a ready ball")
			return
		await _frames(8)
		for round in range(SWITCHES):
			var transition := await _switch_with_session(packed)
			transition["round"] = round + 1
			results.switches.append(transition)
			if not transition.ok or transition.oldNodesStillAlive != 0:
				_abort("scene switch failed to dispose nodes or reach ready ball")
				return
			await _frames(8)
	results["finalGameplay"] = _business()
	var ids: Array[int] = []
	_scene_ids(current_scene, ids)
	unload_current_scene()
	await _frames(30)
	results["afterUnload"] = {"sceneNodes": ids.size(), "survivingNodes": _survivors(ids),
		"orphanNodes": int(Performance.get_monitor(Performance.OBJECT_ORPHAN_NODE_COUNT))}
	if app_runtime:
		results.afterUnload["scriptRecords"] = app_runtime.get_runtime_snapshot().scriptRecords.size()
		results.afterUnload["instances"] = app_runtime.get_runtime_snapshot().instanceCount
	app_root.free()
	await _frames(4)
	results["drawFrames"] = draw_frames
	_report(true)
