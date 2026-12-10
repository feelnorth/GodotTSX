extends Node

var manager
var runtime
var handle := ""
var attempts := 0
var elapsed := 0

func entered(body: Node, area: String):
	if body.is_in_group("basketball_ball"):
		print("ENTER=", area, "/", body.name)

func _physics_process(_dt):
	var court := get_tree().current_scene
	if court == null:
		return
	if manager == null:
		manager = court.get_node("BasketballRuntimeService")
		runtime = court.get_node("GodotTSXRuntime")
		for area in ["PrescoreTrigger", "ScoredTrigger"]:
			court.get_node(area).body_entered.connect(entered.bind(area))
	if handle.is_empty():
		for record in runtime.get_runtime_snapshot().get("scriptRecords", {}).values():
			if record.className == "JSGameManager":
				handle = record.handle
	if attempts == 4:
		var last_ball := manager.get_node("basketball_ball_4") as RigidBody3D
		if not last_ball.freeze:
			print("SETTLED=", attempts)
			if OS.get_environment("GODOTTSX_TEST_QUERY_COUNTS") == "1":
				print("QUERY_COUNTS=", JSON.stringify(runtime.get_runtime_health().quickjs.typedObjectArena.scalarQueryCounts))
			get_tree().quit()
		return
	if attempts > 0:
		elapsed += 1
		if elapsed < 110:
			return
	var ball := manager.get_node_or_null("basketball_ball_%d" % (attempts + 1)) as RigidBody3D
	if ball == null or not ball.freeze or handle.is_empty():
		OS.delay_msec(2)
		return
	attempts += 1
	elapsed = 0
	runtime.dispatch_behaviour_event({"type": "godot.behaviour.call_method", "payload": {"handle": handle, "method": "shootBall", "args": [0.66]}})
	print("THROW=", attempts)
