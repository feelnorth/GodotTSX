extends SceneTree


const OBJECT_CLASS_ID := 1000
const GET_META_METHOD_ID := 215611
const SET_META_METHOD_ID := 215609


func _init() -> void:
	var engine := "quickjs-ng"
	var user_args := OS.get_cmdline_user_args()
	if user_args.size() > 0:
		engine = String(user_args[0])

	var runtime := GodotTSXRuntime.new()
	runtime.name = "PackedArrayRuntime"
	root.add_child(runtime)
	var host := Node.new()
	host.name = "PackedArrayHost"
	root.add_child(host)
	_seed_packed_arrays(host)

	var object_ref: Dictionary = runtime.register_external_object("packed_array_host", host, "Object")
	var typed_value: Dictionary = object_ref.get("value", {})
	var host_handle := int(typed_value.get("typedObjectHandle", object_ref.get("typedObjectHandle", 0)))
	if host_handle <= 0:
		_fail("packed_array_host_handle_missing", object_ref)
		return

	var fixture_dir := "user://native-packed-array-wrapper-%s" % engine
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(fixture_dir))
	var source_file := FileAccess.open(fixture_dir.path_join("entry.js"), FileAccess.WRITE)
	source_file.store_string("globalThis.__godottsxNativeBundleManifest = %s;\n%s" % [JSON.stringify({
		"hostHandle": host_handle,
	}), _fixture_source()])
	source_file.close()
	var manifest_path := fixture_dir.path_join("godottsx.bundle.json")
	var manifest_file := FileAccess.open(manifest_path, FileAccess.WRITE)
	manifest_file.store_string(JSON.stringify({
		"name": "native-packed-array-wrapper-validation",
		"entry": "entry.js",
		"hostHandle": host_handle,
		"runtimeContract": "godottsx-jsenv-v1",
	}))
	manifest_file.close()

	var load_result: Dictionary = runtime.load_bundle_manifest({
		"manifestPath": manifest_path,
		"runtimePlatform": "windows" if engine == "v8" else "editor",
		"requestedEngine": engine,
		"dispatcherBackend": "native-typed-binding",
	})
	if load_result.get("ok", false) != true:
		_fail("packed_array_fixture_load_failed", {
			"engine": engine,
			"result": load_result,
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	if int(host.get_meta("packed_fixture_pass_count", 0)) != 1:
		_fail("packed_array_fixture_did_not_complete", {
			"engine": engine,
			"stage": host.get_meta("packed_fixture_stage", "not-started"),
			"diagnostics": runtime.get_recent_diagnostics(),
		})
		return
	var unicode_typed_string := String(host.get_meta("unicode_typed_string", ""))
	if unicode_typed_string != "中文普通参数：V8 与 QuickJS 一致":
		_fail("ordinary_typed_string_utf8_mismatch", {
			"engine": engine,
			"actual": unicode_typed_string,
		})
		return
	if not _validate_roundtrips(host):
		return

	runtime.run_runtime_gc()
	runtime.run_runtime_gc()
	var baseline: Dictionary = runtime.get_variant_cell_store_report()
	var register_result: Dictionary = runtime.register_ts_instance({
		"className": "NativePackedArrayScaleProbe",
		"handle": "packed_array_scale_probe",
		"object": {},
	})
	if register_result.get("ok", false) != true:
		_fail("packed_array_scale_probe_register_failed", register_result)
		return

	for scale in [1, 100, 1000, 10000]:
		var work_before: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("variantCellMaterialization", {})
		host.set_meta("scale_target", scale)
		if not _dispatch_scale_probe(runtime):
			return
		var live_report: Dictionary = runtime.get_variant_cell_store_report()
		var work_after: Dictionary = runtime.get_runtime_health().get("quickjs", {}).get("variantCellMaterialization", {})
		var create_work := int(work_after.get("nativeCellCreateCount", -1)) - int(work_before.get("nativeCellCreateCount", -1))
		var allocation_work := int(work_after.get("wrapperAllocationCount", -1)) - int(work_before.get("wrapperAllocationCount", -1))
		var lookup_work := int(work_after.get("identityLookupCount", -1)) - int(work_before.get("identityLookupCount", -1))
		var comparison_work := int(work_after.get("identityComparisonCount", -1)) - int(work_before.get("identityComparisonCount", -1))
		var total_work := create_work + allocation_work + lookup_work + comparison_work
		if int(work_after.get("resetEpoch", 0)) <= 0 \
				or int(work_before.get("resetEpoch", -1)) != int(work_after.get("resetEpoch", -2)) \
				or create_work != scale \
				or allocation_work != scale \
				or lookup_work < 0 or lookup_work > scale \
				or comparison_work < 0 or comparison_work > scale \
				or total_work > scale * 4 + 8:
			_fail("packed_array_materialization_work_not_linear", {
				"scale": scale,
				"before": work_before,
				"after": work_after,
				"totalWork": total_work
			})
			return
		var expected_active: int = int(baseline.get("activeCount", 0)) + int(scale)
		if int(host.get_meta("scale_handle_count", -1)) != scale \
				or int(live_report.get("activeCount", -1)) != expected_active \
				or int(live_report.get("allocatedSlots", -1)) > expected_active + 8:
			_fail("packed_array_scale_not_linear", {
				"scale": scale,
				"handleCount": host.get_meta("scale_handle_count", -1),
				"baseline": baseline,
				"report": live_report,
			})
			return

		var drained_before := int(live_report.get("releaseQueueDrainedHandleCount", 0))
		host.set_meta("scale_target", 0)
		if not _dispatch_scale_probe(runtime):
			return
		runtime.run_runtime_gc()
		runtime.run_runtime_gc()
		var released_report: Dictionary = runtime.get_variant_cell_store_report()
		if int(released_report.get("activeCount", -1)) != int(baseline.get("activeCount", 0)) \
				or int(released_report.get("releaseQueueDrainedHandleCount", 0)) < drained_before + scale \
				or int(released_report.get("safepointFlushCount", 0)) <= int(live_report.get("safepointFlushCount", 0)):
			_fail("packed_array_finalizer_queue_invalid", {
				"scale": scale,
				"live": live_report,
				"released": released_report,
			})
			return

	var diagnostics: Array = runtime.get_recent_diagnostics()
	if not diagnostics.is_empty():
		_fail("packed_array_runtime_diagnostics", diagnostics)
		return
	print("native_packed_array_wrapper_validation_passed:%s" % engine)
	runtime.dispose_runtime()
	host.free()
	quit(0)


func _seed_packed_arrays(host: Node) -> void:
	host.set_meta("packed_byte", PackedByteArray([1, 2]))
	host.set_meta("packed_int32", PackedInt32Array([3, 4]))
	host.set_meta("packed_int64", PackedInt64Array([9007199254740993, -7]))
	host.set_meta("packed_int64_bounds", PackedInt64Array([0]))
	host.set_meta("packed_float32", PackedFloat32Array([1.25, 2.5]))
	host.set_meta("packed_float64", PackedFloat64Array([3.25, 4.5]))
	host.set_meta("packed_string", PackedStringArray(["甲", "乙"]))
	host.set_meta("packed_vector2", PackedVector2Array([Vector2(1, 2), Vector2(3, 4)]))
	host.set_meta("packed_vector3", PackedVector3Array([Vector3(1, 2, 3), Vector3(4, 5, 6)]))
	host.set_meta("packed_vector4", PackedVector4Array([Vector4(1, 2, 3, 4), Vector4(5, 6, 7, 8)]))
	host.set_meta("packed_color", PackedColorArray([Color(0.1, 0.2, 0.3, 0.4), Color(0.5, 0.6, 0.7, 0.8)]))
	host.set_meta("scale_source", PackedByteArray([11, 12]))
	host.set_meta("scoped_empty_packed_values", {
		"left": PackedByteArray(),
		"right": PackedByteArray(),
	})


func _dispatch_scale_probe(runtime: GodotTSXRuntime) -> bool:
	var result: Dictionary = runtime.dispatch_behaviour_event({
		"type": "godot.behaviour.start",
		"payload": {
			"className": "NativePackedArrayScaleProbe",
			"handle": "packed_array_scale_probe",
			"object": {},
		},
		"timestamp": Time.get_ticks_msec(),
	})
	if result.get("ok", false) != true:
		_fail("packed_array_scale_probe_dispatch_failed", result)
		return false
	return true


func _validate_roundtrips(host: Node) -> bool:
	for name in ["byte", "int32", "int64", "float32", "float64", "string", "vector2", "vector3", "vector4", "color"]:
		var value: Variant = host.get_meta("roundtrip_%s" % name, null)
		if value == null or value.size() != 3:
			_fail("packed_array_roundtrip_invalid", { "name": name, "value": value })
			return false
	var int64_value: PackedInt64Array = host.get_meta("roundtrip_int64")
	if int64_value[0] != 7 or int64_value[2] != 9:
		_fail("packed_int64_roundtrip_value_invalid", int64_value)
		return false
	return true


func _fixture_source() -> String:
	return """
"use strict";
try {
(function runPackedArrayFixture() {
  const typed = globalThis.__godottsxTypedGodot;
  const manifest = globalThis.__godottsxNativeBundleManifest || {};
  const host = typed.wrap(1000, manifest.hostHandle);
  const GET_META = 215611;
  const SET_META = 215609;

  function assert(condition, code) {
    if (!condition) throw new Error(code);
  }
  function inout(value) {
    return Object.freeze({ mode: "inout", value });
  }
  function handleKey(wrapper) {
    const handle = wrapper.handle;
    return handle.runtimeId + ":" + handle.slot + ":" + handle.generation + ":" + handle.kind;
  }
  function expectDisposed(operation, code) {
    let message = "";
    try { operation(); } catch (error) { message = String(error && error.message ? error.message : error); }
    assert(message.includes("JSB_OBJECT_DISPOSED"), code + ":" + message);
  }
  function sameVector(actual, expected) {
    return Object.keys(expected).every((key) => actual[key] === expected[key]);
  }

  host.call(SET_META, "unicode_typed_string", "\u4e2d\u6587\u666e\u901a\u53c2\u6570\uff1aV8 \u4e0e QuickJS \u4e00\u81f4");
  host.call(SET_META, "packed_fixture_stage", "wrappers");
  const cases = [
    { name: "byte", type: "PackedByteArray", set: 7, push: 9, snapshot: Uint8Array, check: (v) => v === 7 },
    { name: "int32", type: "PackedInt32Array", set: -7, push: 9, snapshot: Int32Array, check: (v) => v === -7 },
    { name: "int64", type: "PackedInt64Array", set: 7n, push: 9n, snapshot: BigInt64Array, check: (v) => typeof v === "bigint" && v === 7n },
    { name: "float32", type: "PackedFloat32Array", set: 7.25, push: 9.5, snapshot: Float32Array, check: (v) => Math.abs(v - 7.25) < 0.0001 },
    { name: "float64", type: "PackedFloat64Array", set: 7.25, push: 9.5, snapshot: Float64Array, check: (v) => v === 7.25 },
    { name: "string", type: "PackedStringArray", set: "\\u4e19", push: "\\u4e01", check: (v) => v === "\\u4e19" },
    { name: "vector2", type: "PackedVector2Array", set: { __godotType: "Vector2", x: 7, y: 8 }, push: { __godotType: "Vector2", x: 9, y: 10 }, check: (v) => sameVector(v, { x: 7, y: 8 }) },
    { name: "vector3", type: "PackedVector3Array", set: { __godotType: "Vector3", x: 7, y: 8, z: 9 }, push: { __godotType: "Vector3", x: 10, y: 11, z: 12 }, check: (v) => sameVector(v, { x: 7, y: 8, z: 9 }) },
    { name: "vector4", type: "PackedVector4Array", set: { __godotType: "Vector4", x: 7, y: 8, z: 9, w: 10 }, push: { __godotType: "Vector4", x: 11, y: 12, z: 13, w: 14 }, check: (v) => sameVector(v, { x: 7, y: 8, z: 9, w: 10 }) },
    { name: "color", type: "PackedColorArray", set: { __godotType: "Color", r: 0.2, g: 0.3, b: 0.4, a: 0.5 }, push: { __godotType: "Color", r: 0.6, g: 0.7, b: 0.8, a: 0.9 }, check: (v) => Math.abs(v.r - 0.2) < 0.0001 && Math.abs(v.a - 0.5) < 0.0001 },
  ];

  for (const item of cases) {
    const wrapper = host.call(GET_META, "packed_" + item.name);
    assert(wrapper.__godotType === item.type, item.name + "_type");
    assert(wrapper.handle && wrapper.handle.kind === 4, item.name + "_handle");
    const stableHandle = handleKey(wrapper);
    assert(wrapper.length === 2, item.name + "_length");
    wrapper.set(0, item.set);
    const actual = wrapper.get(0);
    assert(item.check(actual), item.name + "_set_get:" + String(actual) + ":" + typeof actual);
    assert(wrapper.push(item.push) === 3, item.name + "_push");
    assert(handleKey(wrapper) === stableHandle, item.name + "_handle_changed");
    const snapshot = wrapper.snapshot();
    if (item.snapshot) assert(snapshot instanceof item.snapshot, item.name + "_typed_snapshot");
    else assert(Array.isArray(snapshot), item.name + "_array_snapshot");
    assert(snapshot.length === 3 && snapshot.handle === undefined, item.name + "_snapshot_shape");

    if (item.name === "byte") {
      let message = "";
      try { wrapper.push(1, 300); } catch (error) { message = String(error && error.message ? error.message : error); }
      assert(message.includes("JSB_TYPE_MISMATCH"), "byte_variadic_range_not_rejected:" + message);
      assert(wrapper.length === 3, "byte_variadic_push_partial_write:" + wrapper.length);
    }

    const duplicate = wrapper.duplicate();
    assert(handleKey(duplicate) !== stableHandle && duplicate.length === 3, item.name + "_duplicate_handle");
    duplicate.clear();
    assert(duplicate.length === 0 && wrapper.length === 3, item.name + "_duplicate_clear");
    duplicate.dispose();
    expectDisposed(() => duplicate.get(0), item.name + "_disposed_access");

    if (item.name === "int64") {
      let message = "";
      try { wrapper.set(0, 7); } catch (error) { message = String(error && error.message ? error.message : error); }
      assert(message.includes("JSB_TYPE_MISMATCH"), "int64_number_not_rejected:" + message);
      assert(typeof wrapper.get(0) === "bigint", "int64_changed_after_rejection");
    }
    host.call(SET_META, "roundtrip_" + item.name, wrapper);
    wrapper.clear();
    assert(wrapper.length === 0 && handleKey(wrapper) === stableHandle, item.name + "_clear");
    wrapper.dispose();
    expectDisposed(() => wrapper.snapshot(), item.name + "_disposed_snapshot");
  }

  const INT64_MIN = -9223372036854775808n;
  const INT64_MAX = 9223372036854775807n;
  const BELOW_INT64_MIN = -9223372036854775809n;
  const ABOVE_INT64_MAX = 9223372036854775808n;
  const int64Bounds = host.call(GET_META, "packed_int64_bounds");
  int64Bounds.set(0, INT64_MIN);
  assert(int64Bounds.get(0) === INT64_MIN, "int64_min_set_get");
  int64Bounds.set(0, INT64_MAX);
  assert(int64Bounds.get(0) === INT64_MAX, "int64_max_set_get");
  assert(int64Bounds.push(INT64_MIN, INT64_MAX) === 3, "int64_boundary_push");
  const boundarySnapshot = int64Bounds.snapshot();
  let message = "";
  try { int64Bounds.set(0, ABOVE_INT64_MAX); } catch (error) { message = String(error && error.message ? error.message : error); }
  assert(message.includes("JSB_TYPE_MISMATCH"), "int64_above_max_set_not_rejected:" + message);
  assert(int64Bounds.get(0) === boundarySnapshot[0], "int64_above_max_set_side_effect");
  message = "";
  try { int64Bounds.set(0, BELOW_INT64_MIN); } catch (error) { message = String(error && error.message ? error.message : error); }
  assert(message.includes("JSB_TYPE_MISMATCH"), "int64_below_min_set_not_rejected:" + message);
  assert(int64Bounds.get(0) === boundarySnapshot[0], "int64_below_min_set_side_effect");
  message = "";
  try { int64Bounds.push(1n, ABOVE_INT64_MAX); } catch (error) { message = String(error && error.message ? error.message : error); }
  assert(message.includes("JSB_TYPE_MISMATCH"), "int64_above_max_push_not_rejected:" + message);
  assert(int64Bounds.length === boundarySnapshot.length, "int64_above_max_push_partial_write");
  message = "";
  try { int64Bounds.push(1n, BELOW_INT64_MIN); } catch (error) { message = String(error && error.message ? error.message : error); }
  assert(message.includes("JSB_TYPE_MISMATCH"), "int64_below_min_push_not_rejected:" + message);
  assert(int64Bounds.length === boundarySnapshot.length, "int64_below_min_push_partial_write");

  host.call(SET_META, "int64_tagged_boundary", {
    __godotType: "PackedInt64Array",
    values: [INT64_MIN, INT64_MAX],
  });
  const taggedBoundary = host.call(GET_META, "int64_tagged_boundary");
  assert(taggedBoundary.get(0) === INT64_MIN && taggedBoundary.get(1) === INT64_MAX, "int64_tagged_boundary_roundtrip");
  taggedBoundary.dispose();
  for (const [name, value] of [["above", ABOVE_INT64_MAX], ["below", BELOW_INT64_MIN]]) {
    const key = "int64_tagged_" + name;
    host.call(SET_META, key, "unchanged");
    message = "";
    try {
      host.call(SET_META, key, { __godotType: "PackedInt64Array", values: [value] });
    } catch (error) {
      message = String(error && error.message ? error.message : error);
    }
    assert(message.includes("JSB_TYPE_MISMATCH"), "int64_tagged_" + name + "_not_rejected:" + message);
    assert(host.call(GET_META, key) === "unchanged", "int64_tagged_" + name + "_side_effect");
  }
  int64Bounds.dispose();

  const byteBuffer = new Uint8Array([99, 1, 255, 88]).buffer;
  const typedArrayInputs = [
    { name: "byte", type: "PackedByteArray", input: new Uint8Array(byteBuffer, 1, 2), expected: [1, 255] },
    { name: "int32", type: "PackedInt32Array", input: new Int32Array([-2147483648, 2147483647]), expected: [-2147483648, 2147483647] },
    { name: "int64", type: "PackedInt64Array", input: new BigInt64Array([INT64_MIN, INT64_MAX]), expected: [INT64_MIN, INT64_MAX] },
    { name: "float32", type: "PackedFloat32Array", input: new Float32Array([1.25, -2.5]), expected: [1.25, -2.5] },
    { name: "float64", type: "PackedFloat64Array", input: new Float64Array([3.25, -4.5]), expected: [3.25, -4.5] },
  ];
  for (const item of typedArrayInputs) {
    const key = "external_typed_array_" + item.name;
    host.call(SET_META, key, item.input);
    const wrapper = host.call(GET_META, key);
    assert(wrapper.__godotType === item.type, item.name + "_typed_array_input_type:" + String(wrapper.__godotType));
    const snapshot = wrapper.snapshot();
    assert(snapshot.length === item.expected.length, item.name + "_typed_array_input_length");
    for (let index = 0; index < item.expected.length; index += 1) {
      const matches = typeof item.expected[index] === "number" && !Number.isInteger(item.expected[index])
        ? Math.abs(snapshot[index] - item.expected[index]) < 0.0001
        : snapshot[index] === item.expected[index];
      assert(matches, item.name + "_typed_array_input_value_" + index + ":" + String(snapshot[index]));
    }
    const before = Array.from(item.input);
    let inoutMessage = "";
    try { host.call(SET_META, "typed_array_inout_" + item.name, inout(item.input)); }
    catch (error) { inoutMessage = String(error && error.message ? error.message : error); }
    assert(inoutMessage.includes("JSB_TYPE_MISMATCH"), item.name + "_typed_array_inout_not_rejected:" + inoutMessage);
    assert(Array.from(item.input).every((value, index) => value === before[index]), item.name + "_typed_array_inout_mutated");
    wrapper.dispose();
  }

  const detachedTypedArrayInputs = [
    ["byte", new Uint8Array([1, 2])],
    ["int32", new Int32Array([1, 2])],
    ["int64", new BigInt64Array([1n, 2n])],
    ["float32", new Float32Array([1.25, 2.5])],
    ["float64", new Float64Array([1.25, 2.5])],
  ];
  for (const [name, input] of detachedTypedArrayInputs) {
    const key = "detached_typed_array_" + name;
    const buffer = input.buffer;
    if (typeof buffer.transfer === "function") buffer.transfer();
    else if (typeof structuredClone === "function") structuredClone(buffer, { transfer: [buffer] });
    else throw new Error("typed_array_detach_mechanism_missing:" + name);
    host.call(SET_META, key, "unchanged");
    let message = "";
    try { host.call(SET_META, key, input); }
    catch (error) { message = String(error && error.message ? error.message : error); }
    assert(message.includes("JSB_TYPE_MISMATCH"), "detached_" + name + "_not_rejected:" + message);
    assert(host.call(GET_META, key) === "unchanged", "detached_" + name + "_side_effect");
  }

  function typedArraySnapshotInput(key, input) {
    host.call(SET_META, key, input);
    const wrapper = host.call(GET_META, key);
    const snapshot = wrapper.snapshot();
    wrapper.dispose();
    return snapshot;
  }
  function assertTypedArrayValues(actual, expected, code) {
    assert(actual.length === expected.length, code + "_length:" + actual.length);
    for (let index = 0; index < expected.length; index += 1) {
      assert(actual[index] === expected[index], code + "_value_" + index + ":" + String(actual[index]));
    }
  }

  const rabTypedArrayCases = [
    { name: "byte", Ctor: Uint8Array, values: [11, 12, 13, 14], recovered: [21, 22] },
    { name: "int32", Ctor: Int32Array, values: [101, 102, 103, 104], recovered: [201, 202] },
    { name: "int64", Ctor: BigInt64Array, values: [101n, 102n, 103n, 104n], recovered: [201n, 202n] },
    { name: "float32", Ctor: Float32Array, values: [1.25, 2.5, 3.75, 4.5], recovered: [5.25, 6.5] },
    { name: "float64", Ctor: Float64Array, values: [1.25, 2.5, 3.75, 4.5], recovered: [5.25, 6.5] },
  ];
  for (const item of rabTypedArrayCases) {
    const bytesPerElement = item.Ctor.BYTES_PER_ELEMENT;
    const emptyRab = new ArrayBuffer(0, { maxByteLength: 2 * bytesPerElement });
    const fixedEmpty = new item.Ctor(emptyRab, 0, 0);
    assertTypedArrayValues(
      typedArraySnapshotInput("rab_fixed_empty_" + item.name, fixedEmpty),
      [],
      "rab_fixed_empty_" + item.name,
    );

    const rab = new ArrayBuffer(3 * bytesPerElement, { maxByteLength: 6 * bytesPerElement });
    assert(rab.resizable === true && typeof rab.resize === "function", "rab_support_missing_" + item.name);
    const tracking = new item.Ctor(rab, bytesPerElement);
    const fixed = new item.Ctor(rab, bytesPerElement, 2);

    rab.resize(5 * bytesPerElement);
    tracking.set(item.values);
    assertTypedArrayValues(
      typedArraySnapshotInput("rab_tracking_grow_" + item.name, tracking),
      item.values,
      "rab_tracking_grow_" + item.name,
    );

    rab.resize(2 * bytesPerElement);
    assertTypedArrayValues(
      typedArraySnapshotInput("rab_tracking_shrink_" + item.name, tracking),
      [item.values[0]],
      "rab_tracking_shrink_" + item.name,
    );

    rab.resize(bytesPerElement);
    assertTypedArrayValues(
      typedArraySnapshotInput("rab_tracking_offset_empty_" + item.name, tracking),
      [],
      "rab_tracking_offset_empty_" + item.name,
    );

    const oobKey = "rab_fixed_oob_" + item.name;
    host.call(SET_META, oobKey, "unchanged");
    let oobMessage = "";
    try { host.call(SET_META, oobKey, fixed); }
    catch (error) { oobMessage = String(error && error.message ? error.message : error); }
    assert(oobMessage.includes("JSB_TYPE_MISMATCH"), oobKey + "_not_rejected:" + oobMessage);
    assert(host.call(GET_META, oobKey) === "unchanged", oobKey + "_side_effect");

    rab.resize(5 * bytesPerElement);
    fixed.set(item.recovered);
    assertTypedArrayValues(
      typedArraySnapshotInput("rab_fixed_recovered_" + item.name, fixed),
      item.recovered,
      "rab_fixed_recovered_" + item.name,
    );
  }

  const alteredDataView = new DataView(new ArrayBuffer(8));
  Object.defineProperty(alteredDataView, "constructor", {
    configurable: true,
    value: { name: "NotDataView" },
  });
  host.call(SET_META, "altered_data_view", "unchanged");
  let alteredDataViewMessage = "";
  try { host.call(SET_META, "altered_data_view", alteredDataView); }
  catch (error) { alteredDataViewMessage = String(error && error.message ? error.message : error); }
  assert(alteredDataViewMessage.includes("JSB_TYPE_MISMATCH"), "altered_data_view_not_rejected:" + alteredDataViewMessage);
  assert(host.call(GET_META, "altered_data_view") === "unchanged", "altered_data_view_side_effect");

  const fakeDataView = { constructor: { name: "DataView" }, marker: 41 };
  let fakeDataViewMessage = "";
  try { host.call(SET_META, "fake_data_view_dictionary", fakeDataView); }
  catch (error) { fakeDataViewMessage = String(error && error.message ? error.message : error); }
  assert(fakeDataViewMessage === "", "fake_data_view_dictionary_rejected:" + fakeDataViewMessage);
  const fakeDataViewDictionary = host.call(GET_META, "fake_data_view_dictionary");
  assert(fakeDataViewDictionary.__godotType === "Dictionary", "fake_data_view_dictionary_type");
  assert(fakeDataViewDictionary.get("marker") === 41, "fake_data_view_dictionary_value");
  fakeDataViewDictionary.dispose();

  let constructorGetterHits = 0;
  const constructorGetterProbe = { marker: 73 };
  Object.defineProperty(constructorGetterProbe, "constructor", {
    configurable: true,
    get() {
      constructorGetterHits += 1;
      throw new Error("constructor_getter_must_not_run");
    },
  });
  let constructorGetterMessage = "";
  try { host.call(SET_META, "constructor_getter_dictionary", constructorGetterProbe); }
  catch (error) { constructorGetterMessage = String(error && error.message ? error.message : error); }
  assert(constructorGetterHits === 0, "data_view_detection_getter_triggered:" + constructorGetterHits);
  assert(constructorGetterMessage === "", "constructor_getter_dictionary_rejected:" + constructorGetterMessage);
  const constructorGetterDictionary = host.call(GET_META, "constructor_getter_dictionary");
  assert(constructorGetterDictionary.get("marker") === 73, "constructor_getter_dictionary_value");
  constructorGetterDictionary.dispose();

  for (const [name, input] of [
    ["uint16", new Uint16Array([1, 2])],
    ["data_view", new DataView(new ArrayBuffer(8))],
  ]) {
    const key = "unsupported_typed_array_" + name;
    host.call(SET_META, key, "unchanged");
    let message = "";
    try { host.call(SET_META, key, input); }
    catch (error) { message = String(error && error.message ? error.message : error); }
    assert(message.includes("JSB_TYPE_MISMATCH"), name + "_typed_array_not_rejected:" + message);
    assert(host.call(GET_META, key) === "unchanged", name + "_typed_array_side_effect");
  }

  const independentA = host.call(GET_META, "scale_source");
  const independentB = host.call(GET_META, "scale_source");
  assert(independentA !== independentB, "independent_materialization_object_identity");
  assert(handleKey(independentA) !== handleKey(independentB), "independent_materialization_handle_identity");
  independentA.dispose();
  independentB.dispose();

  const scopedEmptyDictionary = host.call(GET_META, "scoped_empty_packed_values");
  const scopedEmptyEntries = Array.from(scopedEmptyDictionary.entries());
  const scopedEmptyLeft = scopedEmptyEntries.find(([key]) => key === "left")[1];
  const scopedEmptyRight = scopedEmptyEntries.find(([key]) => key === "right")[1];
  assert(scopedEmptyLeft !== scopedEmptyRight, "scoped_empty_packed_object_identity_collision");
  assert(handleKey(scopedEmptyLeft) !== handleKey(scopedEmptyRight), "scoped_empty_packed_handle_identity_collision");
  scopedEmptyLeft.push(11);
  assert(scopedEmptyLeft.length === 1 && scopedEmptyRight.length === 0, "scoped_empty_packed_mutation_crosstalk");
  scopedEmptyLeft.dispose();
  expectDisposed(() => scopedEmptyLeft.get(0), "scoped_empty_packed_left_disposed");
  assert(scopedEmptyRight.push(22) === 1 && scopedEmptyRight.get(0) === 22, "scoped_empty_packed_dispose_crosstalk");
  scopedEmptyRight.dispose();
  scopedEmptyDictionary.dispose();

  host.call(SET_META, "packed_fixture_pass_count", 1);
  host.call(SET_META, "packed_fixture_stage", "complete");

  globalThis.__packedScaleWrappers = [];
  globalThis.NativePackedArrayScaleProbe = class NativePackedArrayScaleProbe {
    start() {
      const scale = Number(host.call(GET_META, "scale_target", 0));
      const wrappers = [];
      const handles = new Set();
      for (let index = 0; index < scale; index += 1) {
        const wrapper = host.call(GET_META, "scale_source");
        assert(wrapper.length === 2, "scale_wrapper_length_" + index);
        wrappers.push(wrapper);
        handles.add(handleKey(wrapper));
      }
      globalThis.__packedScaleWrappers = wrappers;
      host.call(SET_META, "scale_handle_count", handles.size);
      return true;
    }
  };
})();
} catch (error) {
  const typed = globalThis.__godottsxTypedGodot;
  const manifest = globalThis.__godottsxNativeBundleManifest || {};
  const host = typed.wrap(1000, manifest.hostHandle);
  host.call(215609, "packed_fixture_stage", "error:" + String(error) + "\\n" + String(error && error.stack ? error.stack : ""));
  throw error;
}
"""


func _fail(code: String, payload: Variant = {}) -> void:
	printerr("%s:%s" % [code, JSON.stringify(payload)])
	quit(1)
