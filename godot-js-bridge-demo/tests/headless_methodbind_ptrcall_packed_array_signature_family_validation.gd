extends SceneTree


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)


func _typed_handle_from_ref(object_ref: Dictionary) -> int:
	var typed_value: Dictionary = object_ref.get("value", {})
	return int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))


func _find_hotspot(report: Dictionary, member: String) -> Dictionary:
	var hotspots: Array = report.get("hotspots", [])
	for entry in hotspots:
		if entry is Dictionary and String(entry.get("member", "")) == member:
			return entry
	return {}


func _assert_hotspot_hit(report: Dictionary, member: String, signature_key: String) -> void:
	var hotspot := _find_hotspot(report, member)
	if hotspot.is_empty() or int(hotspot.get("dispatchCount", 0)) < 1:
		_fail("methodbind_ptrcall_packed_array_hotspot_not_hit", {
			"member": member,
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"hotspot": hotspot,
		})
	if String(hotspot.get("signatureKey", "")) != signature_key:
		_fail("methodbind_ptrcall_packed_array_signature_mismatch", {
			"member": member,
			"expected": signature_key,
			"actual": hotspot,
		})


func _register(runtime: JsBradgeRuntime, object: Object, type_name: String, label: String) -> int:
	var object_ref: Dictionary = runtime.register_external_object(label, object, type_name)
	var handle := _typed_handle_from_ref(object_ref)
	if handle <= 0:
		_fail("methodbind_ptrcall_packed_array_missing_handle", {
			"type": type_name,
			"ref": object_ref,
		})
	return handle


func _call(runtime: JsBradgeRuntime, class_id: int, object_handle: int, method_id: int, args: Array = []) -> Dictionary:
	return runtime.dispatch_api_call("typed.object.call", {
		"typedClassId": class_id,
		"typedObjectHandle": object_handle,
		"methodId": method_id,
		"args": args,
	})


func _expect_ok(label: String, result: Dictionary) -> void:
	if result.get("ok", false) != true:
		_fail(label, result)


func _init() -> void:
	var runtime := JsBradgeRuntime.new()
	root.add_child(runtime)
	await process_frame

	var gradient := Gradient.new()
	var gradient_handle := _register(runtime, gradient, "Gradient", "ptrcall_packed_array_gradient")
	var offsets := PackedFloat32Array([0.0, 0.5, 1.0])
	_expect_ok("Gradient.set_offsets", _call(runtime, 100320, gradient_handle, 203586, [offsets]))
	var offsets_result := _call(runtime, 100320, gradient_handle, 203587)
	_expect_ok("Gradient.get_offsets", offsets_result)
	var offsets_value: PackedFloat32Array = offsets_result.get("value", PackedFloat32Array())
	if offsets_value.size() != 3 or absf(offsets_value[1] - 0.5) > 0.001:
		_fail("Gradient.get_offsets_payload_mismatch", offsets_result)
	var colors := PackedColorArray([Color(1.0, 0.0, 0.0, 1.0), Color(0.0, 1.0, 0.0, 1.0)])
	_expect_ok("Gradient.set_colors", _call(runtime, 100320, gradient_handle, 203588, [colors]))
	var colors_result := _call(runtime, 100320, gradient_handle, 203589)
	_expect_ok("Gradient.get_colors", colors_result)
	var colors_value: PackedColorArray = colors_result.get("value", PackedColorArray())
	if colors_value.size() != 2 or colors_value[1].g < 0.9:
		_fail("Gradient.get_colors_payload_mismatch", colors_result)

	var polygon_2d := Polygon2D.new()
	root.add_child(polygon_2d)
	await process_frame
	var polygon_handle := _register(runtime, polygon_2d, "Polygon2D", "ptrcall_packed_array_polygon")
	var polygon := PackedVector2Array([Vector2(1.0, 2.0), Vector2(3.0, 4.0), Vector2(5.0, 6.0)])
	_expect_ok("Polygon2D.set_polygon", _call(runtime, 100110, polygon_handle, 201539, [polygon]))
	var polygon_result := _call(runtime, 100110, polygon_handle, 201540)
	_expect_ok("Polygon2D.get_polygon", polygon_result)
	var polygon_value: PackedVector2Array = polygon_result.get("value", PackedVector2Array())
	if polygon_value.size() != 3 or polygon_value[2].x != 5.0:
		_fail("Polygon2D.get_polygon_payload_mismatch", polygon_result)

	var obstacle := NavigationObstacle3D.new()
	root.add_child(obstacle)
	await process_frame
	var obstacle_handle := _register(runtime, obstacle, "NavigationObstacle3D", "ptrcall_packed_array_obstacle")
	var vertices := PackedVector3Array([Vector3(1.0, 2.0, 3.0), Vector3(4.0, 5.0, 6.0)])
	_expect_ok("NavigationObstacle3D.set_vertices", _call(runtime, 100248, obstacle_handle, 202392, [vertices]))
	var vertices_result := _call(runtime, 100248, obstacle_handle, 202393)
	_expect_ok("NavigationObstacle3D.get_vertices", vertices_result)
	var vertices_value: PackedVector3Array = vertices_result.get("value", PackedVector3Array())
	if vertices_value.size() != 2 or vertices_value[1].z != 6.0:
		_fail("NavigationObstacle3D.get_vertices_payload_mismatch", vertices_result)

	var frame := VisualShaderNodeFrame.new()
	var frame_handle := _register(runtime, frame, "VisualShaderNodeFrame", "ptrcall_packed_array_frame")
	var attached_nodes := PackedInt32Array([3, 7, 11])
	_expect_ok("VisualShaderNodeFrame.set_attached_nodes", _call(runtime, 100236, frame_handle, 202271, [attached_nodes]))
	var attached_nodes_result := _call(runtime, 100236, frame_handle, 202272)
	_expect_ok("VisualShaderNodeFrame.get_attached_nodes", attached_nodes_result)
	var attached_nodes_value: PackedInt32Array = attached_nodes_result.get("value", PackedInt32Array())
	if attached_nodes_value.size() != 3 or attached_nodes_value[2] != 11:
		_fail("VisualShaderNodeFrame.get_attached_nodes_payload_mismatch", attached_nodes_result)

	var int_parameter := VisualShaderNodeIntParameter.new()
	var int_parameter_handle := _register(runtime, int_parameter, "VisualShaderNodeIntParameter", "ptrcall_packed_array_int_parameter")
	var enum_names := PackedStringArray(["idle", "run", "jump"])
	_expect_ok("VisualShaderNodeIntParameter.set_enum_names", _call(runtime, 100182, int_parameter_handle, 202139, [enum_names]))
	var enum_names_result := _call(runtime, 100182, int_parameter_handle, 202140)
	_expect_ok("VisualShaderNodeIntParameter.get_enum_names", enum_names_result)
	var enum_names_value: PackedStringArray = enum_names_result.get("value", PackedStringArray())
	if enum_names_value.size() != 3 or String(enum_names_value[1]) != "run":
		_fail("VisualShaderNodeIntParameter.get_enum_names_payload_mismatch", enum_names_result)

	var accessor := GLTFAccessor.new()
	var accessor_handle := _register(runtime, accessor, "GLTFAccessor", "ptrcall_packed_array_accessor")
	var min_values := PackedFloat64Array([1.25, 2.5, 5.0])
	_expect_ok("GLTFAccessor.set_min", _call(runtime, 100389, accessor_handle, 204700, [min_values]))
	var min_result := _call(runtime, 100389, accessor_handle, 204699)
	_expect_ok("GLTFAccessor.get_min", min_result)
	var min_value: PackedFloat64Array = min_result.get("value", PackedFloat64Array())
	if min_value.size() != 3 or absf(min_value[2] - 5.0) > 0.001:
		_fail("GLTFAccessor.get_min_payload_mismatch", min_result)

	var packet_sequence := OggPacketSequence.new()
	var packet_sequence_handle := _register(runtime, packet_sequence, "OggPacketSequence", "ptrcall_packed_array_ogg")
	var granule_positions := PackedInt64Array([10, 20, 30])
	_expect_ok("OggPacketSequence.set_packet_granule_positions", _call(runtime, 100399, packet_sequence_handle, 204883, [granule_positions]))
	var granule_result := _call(runtime, 100399, packet_sequence_handle, 204884)
	_expect_ok("OggPacketSequence.get_packet_granule_positions", granule_result)
	var granule_value: PackedInt64Array = granule_result.get("value", PackedInt64Array())
	if granule_value.size() != 3 or granule_value[2] != 30:
		_fail("OggPacketSequence.get_packet_granule_positions_payload_mismatch", granule_result)

	var wav := AudioStreamWAV.new()
	var wav_handle := _register(runtime, wav, "AudioStreamWAV", "ptrcall_packed_array_wav")
	var wav_data := PackedByteArray([1, 2, 3, 4])
	_expect_ok("AudioStreamWAV.set_data", _call(runtime, 100432, wav_handle, 205360, [wav_data]))
	var wav_result := _call(runtime, 100432, wav_handle, 205361)
	_expect_ok("AudioStreamWAV.get_data", wav_result)
	var wav_value: PackedByteArray = wav_result.get("value", PackedByteArray())
	if wav_value.size() != 4 or wav_value[3] != 4:
		_fail("AudioStreamWAV.get_data_payload_mismatch", wav_result)

	var report: Dictionary = runtime.call("get_methodbind_ptrcall_report")
	if int(report.get("methodPtrcallDispatchCount", 0)) < 18:
		_fail("methodbind_ptrcall_packed_array_method_count_invalid", {
			"methodPtrcallDispatchCount": int(report.get("methodPtrcallDispatchCount", 0)),
			"ptrcallDispatchMissCount": int(report.get("ptrcallDispatchMissCount", 0)),
			"gradientOffsetsHotspot": _find_hotspot(report, "Gradient.set_offsets"),
			"audioStreamWavHotspot": _find_hotspot(report, "AudioStreamWAV.set_data"),
		})

	_assert_hotspot_hit(report, "Gradient.set_offsets", "method:void(PackedFloat32Array)")
	_assert_hotspot_hit(report, "Gradient.get_offsets", "method:PackedFloat32Array()")
	_assert_hotspot_hit(report, "Gradient.set_colors", "method:void(PackedColorArray)")
	_assert_hotspot_hit(report, "Gradient.get_colors", "method:PackedColorArray()")
	_assert_hotspot_hit(report, "Polygon2D.set_polygon", "method:void(PackedVector2Array)")
	_assert_hotspot_hit(report, "Polygon2D.get_polygon", "method:PackedVector2Array()")
	_assert_hotspot_hit(report, "NavigationObstacle3D.set_vertices", "method:void(PackedVector3Array)")
	_assert_hotspot_hit(report, "NavigationObstacle3D.get_vertices", "method:PackedVector3Array()")
	_assert_hotspot_hit(report, "VisualShaderNodeFrame.set_attached_nodes", "method:void(PackedInt32Array)")
	_assert_hotspot_hit(report, "VisualShaderNodeFrame.get_attached_nodes", "method:PackedInt32Array()")
	_assert_hotspot_hit(report, "VisualShaderNodeIntParameter.set_enum_names", "method:void(PackedStringArray)")
	_assert_hotspot_hit(report, "VisualShaderNodeIntParameter.get_enum_names", "method:PackedStringArray()")
	_assert_hotspot_hit(report, "GLTFAccessor.set_min", "method:void(PackedFloat64Array)")
	_assert_hotspot_hit(report, "GLTFAccessor.get_min", "method:PackedFloat64Array()")
	_assert_hotspot_hit(report, "OggPacketSequence.set_packet_granule_positions", "method:void(PackedInt64Array)")
	_assert_hotspot_hit(report, "OggPacketSequence.get_packet_granule_positions", "method:PackedInt64Array()")
	_assert_hotspot_hit(report, "AudioStreamWAV.set_data", "method:void(PackedByteArray)")
	_assert_hotspot_hit(report, "AudioStreamWAV.get_data", "method:PackedByteArray()")

	print("methodbind_ptrcall_packed_array_signature_family_validation_passed methodBindPackedArraySignatureFamilyExpansion=true methodPtrcallDispatchCount=%d" % [
		int(report.get("methodPtrcallDispatchCount", 0)),
	])
	quit(0)
