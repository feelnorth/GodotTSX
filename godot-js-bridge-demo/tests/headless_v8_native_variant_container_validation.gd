extends SceneTree

var _failures: Array[String] = []
const TYPED_SDK_MANIFEST := "res://bundle/jsbradge.bundle.json"

func _init() -> void:
	call_deferred("_run")


func _run() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	runtime.initialize_runtime({
		"requestedEngine": "v8",
		"runtimePlatform": "windows",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "v8-native-variant-container-validation",
	})
	if not _load_typed_sdk(runtime):
		runtime.dispose_runtime()
		runtime.queue_free()
		_finish()
		return
	var report: Dictionary = runtime.run_v8_native_variant_container_self_test(100000)
	print("v8_native_variant_container_report:%s" % JSON.stringify(report))
	_require(bool(report.get("ok", false)), "container_self_test")
	for key in [
		"methodMatrixComplete",
		"arrayMethods",
		"dictionaryMethods",
		"packedMethods",
		"packedSetPushMethods",
		"arrayValueSemantics",
		"arrayNestedSnapshotContents",
		"arrayDuplicateSemantics",
		"dictionaryValueSemantics",
		"dictionaryEntriesSnapshotContents",
		"dictionaryDuplicateSemantics",
		"packedValueSemantics",
		"packedDuplicateIsolation",
		"packedSnapshotContents",
		"byteBoundaries",
		"int32Boundaries",
		"int64Boundaries",
		"int64InputValidation",
		"float32Boundaries",
		"float64Boundaries",
		"floatSpecialValues",
		"vectorColorComponents",
		"typedVectorColorValidation",
		"rangeErrors",
		"typeErrors",
		"strictPackedTypeErrors",
		"nestedArrayAlias",
		"nestedArrayAliasObservedByWrapper",
		"nestedDictionaryAlias",
		"nestedDictionaryAliasObservedByWrapper",
		"shallowDuplicateAlias",
		"deepDuplicateIsolation",
		"selfCycleRejected",
		"mutualCycleRejected",
		"snapshotDepthBelowLimit",
		"snapshotDepthLimitRejected",
		"snapshotNodeLimitRejected",
		"snapshotSharedDagAllowed",
		"cyclicArrayPushAtomic",
		"cyclicArraySetAtomic",
		"cyclicDictionarySetAtomic",
		"cyclicMutualInputRejected",
		"inputDepthBelowLimit",
		"inputDepthLimitRejected",
		"inputNodeLimitRejected",
		"inputSharedDagAllowed",
		"dictionaryStringNameKeyRoundTrip",
		"dictionaryNodePathKeyRoundTrip",
		"unsupportedDictionaryKeyRejected",
		"genericInt64Boundaries",
		"genericIntInputValidation",
		"dictionaryInt64KeyRoundTrip",
		"genericVectorFiniteValidation",
		"variadicArrayPushAtomic",
		"variadicBytePushAtomic",
		"variadicVectorPushAtomic",
		"ordinaryNestedSnapshot",
		"ordinaryNestedSnapshotContents",
		"disposedRejected",
		"stringEncodingRoundTrip",
		"stringAsciiRoundTrip",
		"stringChineseRoundTrip",
		"stringNonBmpRoundTrip",
		"stringEmptyRoundTrip",
		"stringLongRoundTrip",
		"stressDeltaExact",
		"stressZeroLeak",
	]:
		_require(bool(report.get(key, false)), String(key))
	_require(int(report.get("stressWrapperCount", 0)) == 100000, "stressWrapperCount")
	for key in [
		"stressAllocationOrReuseDelta",
		"stressExplicitDisposeDelta",
		"stressExplicitRecycledRecordDelta",
		"stressRecordReleaseDelta",
	]:
		_require(int(report.get(key, -1)) == 100000, "%s_100000" % key)
	for key in [
		"stressGcReleaseRequestDelta",
		"stressGcDirectRecycleDelta",
		"stressGcEnqueueDelta",
		"stressDrainedRecordDelta",
	]:
		_require(int(report.get(key, -1)) == 0, "%s_zero" % key)
	for phase in ["stressBefore", "stressAfter"]:
		var stress_arena: Dictionary = report.get(phase, {})
		for key in [
			"activeRecordCount",
			"pendingGcReleaseCount",
			"awaitingGcReleaseCount",
			"reservedRecordCount",
		]:
			_require(int(stress_arena.get(key, -1)) == 0, "%s_%s_zero" % [phase, key])
	var stress_after: Dictionary = report.get("stressAfter", {})
	_require(int(stress_after.get("outstandingBackingStoreCount", -1)) == 0, "outstandingBackingStoreCount_zero")
	var packed_cases: Dictionary = report.get("packedCaseResults", {})
	for type_name in [
		"PackedByteArray",
		"PackedInt32Array",
		"PackedInt64Array",
		"PackedFloat32Array",
		"PackedFloat64Array",
		"PackedStringArray",
		"PackedVector2Array",
		"PackedVector3Array",
		"PackedVector4Array",
		"PackedColorArray",
	]:
		var packed_case: Dictionary = packed_cases.get(type_name, {})
		for key in [
			"values",
			"snapshot",
			"duplicateCreated",
			"duplicateSnapshot",
			"duplicateSet",
			"duplicateRead",
			"duplicateValueMatches",
			"duplicateMutation",
			"originalIsolated",
			"cleared",
			"disposed",
			"ok",
		]:
			_require(bool(packed_case.get(key, false)), "%s_%s" % [type_name, key])
	_require(String(report.get("cycleErrorCode", "")) == "JSB_CYCLIC_VARIANT_SNAPSHOT", "JSB_CYCLIC_VARIANT_SNAPSHOT")
	_require(String(report.get("snapshotLimitErrorCode", "")) == "JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED", "JSB_VARIANT_SNAPSHOT_LIMIT_EXCEEDED")
	_require(String(report.get("inputCycleErrorCode", "")) == "JSB_CYCLIC_VARIANT_INPUT", "JSB_CYCLIC_VARIANT_INPUT")
	_require(String(report.get("inputLimitErrorCode", "")) == "JSB_VARIANT_INPUT_LIMIT_EXCEEDED", "JSB_VARIANT_INPUT_LIMIT_EXCEEDED")
	_require(String(report.get("unsupportedKeyErrorCode", "")) == "JSB_UNSUPPORTED_VARIANT_KEY_TYPE", "JSB_UNSUPPORTED_VARIANT_KEY_TYPE")
	var arena: Dictionary = report.get("arena", {})
	for key in [
		"activeRecordCount",
		"pendingGcReleaseCount",
		"awaitingGcReleaseCount",
		"reservedRecordCount",
	]:
		_require(int(arena.get(key, -1)) == 0, "arena_%s" % key)

	runtime.dispose_runtime()
	runtime.queue_free()
	_finish()

func _load_typed_sdk(runtime: JsBradgeRuntime) -> bool:
	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": TYPED_SDK_MANIFEST,
		"runtimePlatform": "windows",
		"requestedEngine": "v8",
		"dispatcherBackend": "native-typed-binding",
		"bundleName": "v8-native-variant-container-commercial-sdk",
	})
	if load_result.get("ok", false) != true:
		_failures.push_back("typedSdkLoad")
		print("v8_native_variant_container_sdk_load:%s" % JSON.stringify({
			"result": load_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		}))
		return false
	var health_result: Dictionary = load_result.get("healthCheck", {})
	var health: Dictionary = health_result.get("value", {})
	var healthy := (
		bool(health.get("ok", false)) and
		bool(health.get("registryImmutable", false)) and
		bool(health.get("vector2PrototypeVisible", false)) and
		bool(health.get("colorPrototypeVisible", false))
	)
	if not healthy:
		_failures.push_back("typedSdkPrototypeHealth")
		print("v8_native_variant_container_sdk_health:%s" % JSON.stringify({
			"loadResult": load_result,
			"healthResult": health_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		}))
	return healthy

func _require(condition: bool, label: String) -> void:
	if not condition:
		_failures.push_back(label)

func _finish() -> void:
	if _failures.is_empty():
		print("v8_native_variant_container_validation_passed:v8:100000")
		quit(0)
		return
	push_error("v8_native_variant_container_validation_failed:%s" % ",".join(_failures))
	quit(1)
