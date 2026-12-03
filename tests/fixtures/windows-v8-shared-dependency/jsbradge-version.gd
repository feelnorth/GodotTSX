extends SceneTree

func _initialize() -> void:
  var runtime = ClassDB.instantiate("JsBradgeRuntime")
  root.add_child(runtime)
  runtime.initialize_runtime({
    "requestedEngine": "v8",
    "runtimePlatform": "windows",
    "dispatcherBackend": "native-typed-binding",
    "bundleName": "shared-v8-version-check",
  })
  var stats: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  var ok := bool(stats.get("initialized", false)) and String(stats.get("engine", "")) == "v8"
  print("shared_v8_jsbradge_report:%s" % JSON.stringify({
    "ok": ok, "runtimeVersion": stats.get("version", ""), "timingCollected": false,
  }))
  runtime.dispose_runtime()
  root.remove_child(runtime)
  runtime.free()
  quit(0 if ok else 1)
