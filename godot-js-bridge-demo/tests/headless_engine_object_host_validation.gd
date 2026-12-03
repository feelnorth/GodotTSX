extends SceneTree

var _failures: Array[String] = []


func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	var external := Node.new()
	var external_ref := RefCounted.new()
	var report: Dictionary = runtime.run_engine_object_host_probe(external, external_ref)

	_require(bool(report.get("hostAvailable", false)), "hostAvailable")
	_require(bool(report.get("abiValid", false)), "abiValid")
	_require((int(report.get("capabilities", 0)) & 4095) == 4095, "capabilities")
	_require(int(report.get("godotVersionMajor", -1)) == 4, "godotVersionMajor")
	_require(int(report.get("godotVersionMinor", -1)) == 6, "godotVersionMinor")

	_require(int(report.get("externalAttachResult", -1)) == 1, "externalAttachResult")
	_require(bool(report.get("externalLookupMatch", false)), "externalLookupMatch")
	_require(int(report.get("externalQueryResult", -1)) == 0, "externalQueryResult")
	_require(bool(report.get("externalQueryFlagsMatch", false)), "externalQueryFlagsMatch")
	_require(int(report.get("externalStaleQueryResult", -1)) == 107, "externalStaleQueryResult")
	_require(int(report.get("externalBeginCloseResult", -1)) == 0, "externalBeginCloseResult")
	_require(int(report.get("externalEarlyFinishResult", -1)) == 105, "externalEarlyFinishResult")
	_require(int(report.get("externalDetachResult", -1)) == 0, "externalDetachResult")
	_require(int(report.get("externalLiveAfterDetach", -1)) == 0, "externalLiveAfterDetach")
	_require(int(report.get("externalInFlightAfterDetach", -1)) == 0, "externalInFlightAfterDetach")
	_require(int(report.get("externalFinishResult", -1)) == 0, "externalFinishResult")
	_require(int(report.get("externalNativeFreeCount", -1)) == 0, "externalNativeFreeCount")
	_require(not bool(report.get("externalCallbackRecordMatch", true)), "externalCallbackRecordMatch")
	_require((int(report.get("externalBindingFlags", 0)) & 2) != 0, "externalBindingNode")
	_require((int(report.get("externalBindingFlags", 0)) & 4) == 0, "externalBindingNodeDetached")
	_require(int(report.get("externalReferenceCount", -1)) == 0, "externalReferenceCount")

	_require(int(report.get("refAttachResult", -1)) == 1, "refAttachResult")
	_require((int(report.get("refBindingFlags", 0)) & 1) != 0, "refBindingRefCounted")
	_require(int(report.get("refInitialReferenceCount", -1)) == 2, "refInitialReferenceCount")
	_require(bool(report.get("refRuntimeRetained", false)), "refRuntimeRetained")
	_require(int(report.get("refReleaseResult", -1)) == 0, "refReleaseResult")
	_require(int(report.get("refBeginCloseResult", -1)) == 0, "refBeginCloseResult")
	_require(int(report.get("refFinishResult", -1)) == 0, "refFinishResult")
	_require(int(report.get("refTransitionCount", 0)) == 3, "refTransitionCount")
	_require(int(report.get("referencedCount", 0)) >= 1, "referencedCount")
	_require(int(report.get("unreferencedCount", 0)) >= 1, "unreferencedCount")

	_require(int(report.get("firstAttachResult", -1)) == 1, "firstAttachResult")
	_require(int(report.get("duplicateAttachResult", -1)) == 2, "duplicateAttachResult")
	_require(bool(report.get("duplicateActualMatch", false)), "duplicateActualMatch")
	_require(int(report.get("secondAttachResult", -1)) == 1, "secondAttachResult")
	_require(int(report.get("engineOwnedRejectResult", -1)) == 111, "engineOwnedRejectResult")
	_require(int(report.get("staleRecordRejectResult", -1)) == 107, "staleRecordRejectResult")
	_require(int(report.get("destroyResult", -1)) == 0, "destroyResult")
	_require(int(report.get("firstLiveAfterDestroy", -1)) == 0, "firstLiveAfterDestroy")
	_require(int(report.get("secondLiveAfterDestroy", -1)) == 0, "secondLiveAfterDestroy")
	_require(int(report.get("firstNativeFreeCount", -1)) == 1, "firstNativeFreeCount")
	_require(int(report.get("secondNativeFreeCount", -1)) == 1, "secondNativeFreeCount")
	_require(bool(report.get("firstCallbackRecordMatch", false)), "firstCallbackRecordMatch")
	_require(bool(report.get("secondCallbackRecordMatch", false)), "secondCallbackRecordMatch")
	_require(int(report.get("firstBeginCloseResult", -1)) == 0, "firstBeginCloseResult")
	_require(int(report.get("secondBeginCloseResult", -1)) == 0, "secondBeginCloseResult")
	_require(int(report.get("firstFinishResult", -1)) == 0, "firstFinishResult")
	_require(int(report.get("secondFinishResult", -1)) == 0, "secondFinishResult")
	_require(bool(report.get("ok", false)), "probeOk")

	external.free()
	external_ref = null
	root.remove_child(runtime)
	runtime.free()
	await process_frame

	report["failures"] = _failures
	report["ok"] = _failures.is_empty() and bool(report.get("ok", false))
	print("engine_object_host_report:%s" % JSON.stringify(report))
	if bool(report.get("ok", false)):
		print("engine_object_host_validation_passed")
		quit(0)
	else:
		for failure in _failures:
			printerr("engine_object_host_failure:%s" % failure)
		quit(1)


func _require(condition: bool, label: String) -> void:
	if not condition:
		_failures.push_back(label)
