#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const {
  inspectSpeedReleaseRuntime,
  sha256File,
  stageRenamedHostA,
  verifyExecutableShaBeforeAndAfter,
} = require("./host-b-config.cjs");
const {
  createJsInterleaveClientSource,
  runInterleavedGroup,
} = require("../windows-v8-benchmark-core/interleaved-coordinator.cjs");
const {
  benchmarkSchedulingGdscript,
} = require("../windows-v8-benchmark-core/godottsx-runner.cjs");
const {
  geometricMean,
} = require("../windows-v8-benchmark-core/statistics.cjs");
const {
  resolveWindowsSchedulingPolicy,
} = require("../windows-v8-benchmark-core/windows-process-scheduling.cjs");
const {
  connect,
  freePort,
} = require("../../tests/helpers/v8-local-profile-client.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultBaseDir = path.join(root, ".generated-checks", "windows-v8-section17", "signature-matrix");

const VALUE_TYPES_16 = Object.freeze([
  "Vector2",
  "Vector2i",
  "Vector3",
  "Vector3i",
  "Vector4",
  "Vector4i",
  "Color",
  "Rect2",
  "Rect2i",
  "Transform2D",
  "Transform3D",
  "Basis",
  "Quaternion",
  "AABB",
  "Plane",
  "Projection",
]);

const PACKED_TYPES_10 = Object.freeze([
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
]);

const ALL_35_TYPES = Object.freeze([
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  ...VALUE_TYPES_16,
  "Object",
  "Array",
  "Dictionary",
  ...PACKED_TYPES_10,
]);

const SIGNAL_PARAM_TYPES = Object.freeze([
  "bool",
  "int",
  "float",
  "String",
  "StringName",
  "NodePath",
  "Vector2",
  "Vector3",
  "Vector4",
  "Color",
  "Transform3D",
  "Projection",
  "Object",
  "Array",
  "Dictionary",
  "PackedByteArray",
  "PackedStringArray",
  "PackedVector3Array",
]);

function buildSignatureMatrixCatalog() {
  const cells = [];
  const push = (cell) => {
    cells.push({ index: cells.length, ...cell });
  };

  // 1. JS -> Engine typed MethodBind calls expanded by arity 0..5 (8 cells)
  push({ id: "js2e_method_arity0_int", direction: "js_to_engine", category: "method_arity", arity: 0, paramTypes: "-", returnType: "int", callsPerRound: 1024 });
  push({ id: "js2e_method_arity0_vec3", direction: "js_to_engine", category: "method_arity", arity: 0, paramTypes: "-", returnType: "Vector3", callsPerRound: 1024 });
  push({ id: "js2e_method_arity1_vec3_void", direction: "js_to_engine", category: "method_arity", arity: 1, paramTypes: "Vector3", returnType: "void", callsPerRound: 1024 });
  push({ id: "js2e_method_arity1_int_obj", direction: "js_to_engine", category: "method_arity", arity: 1, paramTypes: "int", returnType: "Object", callsPerRound: 1024 });
  push({ id: "js2e_method_arity2_vec2_float_vec3", direction: "js_to_engine", category: "method_arity", arity: 2, paramTypes: "Vector2,float", returnType: "Vector3", callsPerRound: 1024 });
  push({ id: "js2e_method_arity3_3float_void", direction: "js_to_engine", category: "method_arity", arity: 3, paramTypes: "float,float,float", returnType: "void", callsPerRound: 1024 });
  push({ id: "js2e_method_arity4_int_float_2bool_void", direction: "js_to_engine", category: "method_arity", arity: 4, paramTypes: "int,float,bool,bool", returnType: "void", callsPerRound: 1024 });
  push({ id: "js2e_method_arity5_image_setData2", direction: "js_to_engine", category: "method_arity", arity: 5, paramTypes: "int,int,bool,int,PackedByteArray", returnType: "void", callsPerRound: 512 });

  // 2. JS -> Engine property read & write (20 cells)
  for (const [propKey, typeName] of [
    ["bool", "bool"],
    ["int", "int"],
    ["float", "float"],
    ["vec3", "Vector3"],
    ["transform3d", "Transform3D"],
    ["quaternion", "Quaternion"],
    ["basis", "Basis"],
    ["vec2", "Vector2"],
    ["transform2d", "Transform2D"],
    ["color", "Color"],
  ]) {
    push({ id: `js2e_prop_read_${propKey}`, direction: "js_to_engine", category: "property_read", arity: 0, paramTypes: "-", returnType: typeName, callsPerRound: 1024 });
    push({ id: `js2e_prop_write_${propKey}`, direction: "js_to_engine", category: "property_write", arity: 1, paramTypes: typeName, returnType: "void", callsPerRound: 1024 });
  }

  // 3. JS -> Engine parameter conversion across all 35 types (35 cells)
  for (const t of ALL_35_TYPES) {
    push({
      id: `js2e_arg_${t}`,
      direction: "js_to_engine",
      category: "param_conversion",
      arity: 1,
      paramTypes: t,
      returnType: "bool",
      callsPerRound: t.startsWith("Packed") || t === "Array" || t === "Dictionary" ? 512 : 1024,
    });
  }

  // 4. JS -> Engine return path across all 35 types (35 cells)
  for (const t of ALL_35_TYPES) {
    const isContainer = t === "Array" || t === "Dictionary" || t.startsWith("Packed");
    push({
      id: `js2e_ret_${t}`,
      direction: "js_to_engine",
      category: "return_conversion",
      arity: 0,
      paramTypes: "-",
      returnType: t,
      callsPerRound: isContainer ? 256 : 1024,
    });
  }

  // 5. JS -> Engine Packed*Array element read (.get(0)) across all 10 PackedArrays + element write (.set(0)) (16 cells)
  for (const pt of PACKED_TYPES_10) {
    const shortName = pt.replace(/^Packed|Array$/gu, "");
    push({
      id: `js2e_packed_read_${shortName}`,
      direction: "js_to_engine",
      category: "packed_element_read",
      arity: 1,
      paramTypes: "int",
      returnType: shortName,
      callsPerRound: 1024,
    });
  }
  for (const shortName of ["Byte", "Int32", "Float64", "String", "Vector3", "Color"]) {
    push({
      id: `js2e_packed_write_${shortName}`,
      direction: "js_to_engine",
      category: "packed_element_write",
      arity: 2,
      paramTypes: `int,${shortName}`,
      returnType: "void",
      callsPerRound: 1024,
    });
  }

  // 6. Engine -> JS virtual lifecycle callbacks (2 cells)
  push({ id: "e2js_virtual_process_float", direction: "engine_to_js", category: "virtual_callback", arity: 1, paramTypes: "float", returnType: "void", callsPerRound: 512 });
  push({ id: "e2js_virtual_physics_process_float", direction: "engine_to_js", category: "virtual_callback", arity: 1, paramTypes: "float", returnType: "void", callsPerRound: 512 });

  // 7. Engine -> JS signal callbacks by arity 0..5 (6 cells)
  const aritySigTypes = [
    "-",
    "int",
    "int,float",
    "int,float,bool",
    "int,float,bool,String",
    "int,float,bool,String,Vector3",
  ];
  for (let ar = 0; ar <= 5; ar += 1) {
    push({
      id: `e2js_signal_arity${ar}`,
      direction: "engine_to_js",
      category: "signal_arity",
      arity: ar,
      paramTypes: aritySigTypes[ar],
      returnType: "void",
      callsPerRound: 256,
    });
  }

  // 8. Engine -> JS signal callbacks by parameter type (18 cells)
  for (const t of SIGNAL_PARAM_TYPES) {
    push({
      id: `e2js_signal_type_${t}`,
      direction: "engine_to_js",
      category: "signal_param_type",
      arity: 1,
      paramTypes: t,
      returnType: "void",
      callsPerRound: 256,
    });
  }

  return Object.freeze(cells);
}

const SIGNATURE_MATRIX_CELLS = buildSignatureMatrixCatalog();

function createMatrixSourceGdscript() {
  return [
    "extends Node",
    "",
    "signal sig_arity0()",
    "signal sig_arity1(a0: int)",
    "signal sig_arity2(a0: int, a1: float)",
    "signal sig_arity3(a0: int, a1: float, a2: bool)",
    "signal sig_arity4(a0: int, a1: float, a2: bool, a3: String)",
    "signal sig_arity5(a0: int, a1: float, a2: bool, a3: String, a4: Vector3)",
    ...SIGNAL_PARAM_TYPES.map((t) => `signal sig_type_${t}(v)`),
    "",
    "var val_bool: bool = true",
    "var val_int: int = 42",
    "var val_float: float = 3.25",
    'var val_String: String = "godottsx_sig_probe"',
    'var val_StringName: StringName = &"godottsx_sn_probe"',
    'var val_NodePath: NodePath = NodePath("MatrixProbe")',
    "var val_Vector2: Vector2 = Vector2(1.25, 2.5)",
    "var val_Vector2i: Vector2i = Vector2i(-3, 4)",
    "var val_Vector3: Vector3 = Vector3(1.25, 2.5, 3.75)",
    "var val_Vector3i: Vector3i = Vector3i(5, -6, 7)",
    "var val_Vector4: Vector4 = Vector4(1.0, 2.0, 3.0, 4.0)",
    "var val_Vector4i: Vector4i = Vector4i(-8, 9, 10, 11)",
    "var val_Color: Color = Color(0.25, 0.5, 0.75, 1.0)",
    "var val_Rect2: Rect2 = Rect2(1.0, 2.0, 3.0, 4.0)",
    "var val_Rect2i: Rect2i = Rect2i(2, 3, 4, 5)",
    "var val_Transform2D: Transform2D = Transform2D(Vector2(1.0, 2.0), Vector2(3.0, 4.0), Vector2(5.0, 6.0))",
    "var val_Transform3D: Transform3D = Transform3D(Basis(Vector3(1.0, 2.0, 3.0), Vector3(4.0, 5.0, 6.0), Vector3(7.0, 8.0, 9.0)), Vector3(10.0, 11.0, 12.0))",
    "var val_Basis: Basis = Basis(Vector3(1.0, 2.0, 3.0), Vector3(4.0, 5.0, 6.0), Vector3(7.0, 8.0, 9.0))",
    "var val_Quaternion: Quaternion = Quaternion(0.1, 0.2, 0.3, 0.4)",
    "var val_AABB: AABB = AABB(Vector3(1.0, 2.0, 3.0), Vector3(4.0, 5.0, 6.0))",
    "var val_Plane: Plane = Plane(Vector3(0.0, 1.0, 0.0), 2.0)",
    "var val_Projection: Projection = Projection(Vector4(1.0, 2.0, 3.0, 4.0), Vector4(5.0, 6.0, 7.0), Vector4(9.0, 10.0, 11.0, 12.0), Vector4(13.0, 14.0, 15.0, 16.0))",
    "var val_Object: Node3D = null",
    "var val_Array: Array = [1, 2]",
    'var val_Dictionary: Dictionary = {"k": 7}',
    "var val_PackedByteArray: PackedByteArray = PackedByteArray([1, 2, 3, 4])",
    "var val_PackedInt32Array: PackedInt32Array = PackedInt32Array([10, 20])",
    "var val_PackedInt64Array: PackedInt64Array = PackedInt64Array([100, 200])",
    "var val_PackedFloat32Array: PackedFloat32Array = PackedFloat32Array([1.5, 2.5])",
    "var val_PackedFloat64Array: PackedFloat64Array = PackedFloat64Array([3.5, 4.5])",
    'var val_PackedStringArray: PackedStringArray = PackedStringArray(["a", "b"])',
    "var val_PackedVector2Array: PackedVector2Array = PackedVector2Array([Vector2(1.0, 2.0)])",
    "var val_PackedVector3Array: PackedVector3Array = PackedVector3Array([Vector3(1.0, 2.0, 3.0)])",
    "var val_PackedVector4Array: PackedVector4Array = PackedVector4Array([Vector4(1.0, 2.0, 3.0, 4.0)])",
    "var val_PackedColorArray: PackedColorArray = PackedColorArray([Color(0.25, 0.5, 0.75, 1.0)])",
    "",
    ...ALL_35_TYPES.map((t) => `var sink_${t}`),
    "",
    "func _resolve_godottsx_runtime() -> Object:",
    "\tfor i in range(Engine.get_script_language_count()):",
    "\t\tvar lang = Engine.get_script_language(i)",
    '\t\tif lang != null and lang.has_method("get_default_runtime"):',
    '\t\t\treturn lang.call("get_default_runtime")',
    "\treturn null",
    "",
    "func _enter_tree() -> void:",
    "\tval_Object = Node3D.new()",
    "\tadd_child(val_Object)",
    "",
    "func _ready() -> void:",
    '\tvar mode: String = OS.get_environment("SEC17_MATRIX_MODE")',
    '\tif mode == "inspector":',
    "\t\treturn",
    '\tcall_deferred("_run_batch_mode")',
    "",
    "func _process(_delta: float) -> void:",
    '\tif OS.get_environment("SEC17_MATRIX_MODE") == "inspector" and FileAccess.file_exists("res://finished.tmp"):',
    "\t\tget_tree().quit(0)",
    "",
    "func accept_value(v) -> bool:",
    "\treturn v != null",
    "",
    "func trigger_virtual_process(target: Node, count: int) -> int:",
    "\tfor _i in range(count):",
    "\t\ttarget.notification(Node.NOTIFICATION_PROCESS)",
    "\treturn count",
    "",
    "func trigger_virtual_physics_process(target: Node, count: int) -> int:",
    "\tfor _i in range(count):",
    "\t\ttarget.notification(Node.NOTIFICATION_PHYSICS_PROCESS)",
    "\treturn count",
    "",
    "func emit_arity_batch(arity: int, count: int) -> int:",
    "\tmatch arity:",
    "\t\t0:",
    "\t\t\tfor _i in range(count): sig_arity0.emit()",
    "\t\t1:",
    "\t\t\tfor _i in range(count): sig_arity1.emit(7)",
    "\t\t2:",
    "\t\t\tfor _i in range(count): sig_arity2.emit(7, 2.5)",
    "\t\t3:",
    "\t\t\tfor _i in range(count): sig_arity3.emit(7, 2.5, true)",
    "\t\t4:",
    '\t\t\tfor _i in range(count): sig_arity4.emit(7, 2.5, true, "s")',
    "\t\t5:",
    '\t\t\tfor _i in range(count): sig_arity5.emit(7, 2.5, true, "s", val_Vector3)',
    "\treturn count",
    "",
    "func emit_type_batch(type_name: String, count: int) -> int:",
    '\tvar sig_name: StringName = StringName("sig_type_" + type_name)',
    '\tvar v = get(StringName("val_" + type_name))',
    "\tfor _i in range(count):",
    "\t\temit_signal(sig_name, v)",
    "\treturn count",
    "",
    "func _run_batch_mode() -> void:",
    '\tvar mode: String = OS.get_environment("SEC17_MATRIX_MODE")',
    '\tvar out_path: String = OS.get_environment("SEC17_MATRIX_OUTPUT")',
    '\tif out_path.is_empty() or (mode != "untimed" and mode != "timed"):',
    "\t\tget_tree().quit(2)",
    "\t\treturn",
    "\tvar pre: Dictionary = _capture_windows_process_scheduling(true)",
    "\tif pre.is_empty():",
    "\t\tget_tree().quit(5)",
    "\t\treturn",
    "\tvar rt: Object = _resolve_godottsx_runtime()",
    '\tvar health: Dictionary = rt.call("get_runtime_health") if rt != null else {}',
    '\tvar cdp: Dictionary = rt.call("get_cdp_inspector_status") if rt != null else {}',
    '\tvar v8_info: Dictionary = health.get("quickjs", {})',
    '\tvar cdp_active: bool = bool(cdp.get("active", false))',
    '\tvar debug_hook: bool = bool(v8_info.get("v8InspectorDebugHook", {}).get("enabled", false))',
    '\tif mode == "timed" and (OS.is_debug_build() or cdp_active or debug_hook):',
    '\t\tpush_error("Timed signature matrix requires release host with cdpActive=false and debugHook=false")',
    "\t\tget_tree().quit(12)",
    "\t\treturn",
    "\tvar raw_json = $MatrixProbe.call(\"runMatrixMode\", mode)",
    "\tvar result = JSON.parse_string(str(raw_json))",
    "\tif result is Dictionary and result.has(\"error\"):",
    "\t\tpush_error(\"MatrixProbe JS exception: \" + str(result.get(\"error\")))",
    "\t\tget_tree().quit(3)",
    "\t\treturn",
    "\tif not result is Dictionary or not result.has(\"cells\"):",
    "\t\tvar diag = rt.call(\"get_recent_diagnostics\") if rt != null else []",
    "\t\tvar cons = rt.call(\"get_recent_console_entries\") if rt != null else []",
    "\t\tpush_error(\"MatrixProbe returned invalid payload: raw=\" + str(raw_json) + \" diag=\" + JSON.stringify(diag) + \" console=\" + JSON.stringify(cons))",
    "\t\tget_tree().quit(3)",
    "\t\treturn",
    '\tresult["mode"] = mode',
    '\tresult["processId"] = OS.get_process_id()',
    '\tresult["debugBuild"] = OS.is_debug_build()',
    '\tresult["cdpActive"] = cdp_active',
    '\tresult["debugHook"] = debug_hook',
    '\tresult["jsEngineVersion"] = String(v8_info.get("version", v8_info.get("engineVersion", "")))',
    '\tresult["processScheduling"] = {"pre": pre, "post": _capture_windows_process_scheduling(false)}',
    "\tvar f := FileAccess.open(out_path, FileAccess.WRITE)",
    '\tf.store_string(JSON.stringify(result, "  "))',
    "\tf.close()",
    "\tget_tree().quit(0)",
    "",
    benchmarkSchedulingGdscript(),
    "",
  ]
    .join("\n")
    // Fix Vector4(5.0, 6.0, 7.0) typo in val_Projection if present
    .replace(
      "Vector4(5.0, 6.0, 7.0)",
      "Vector4(5.0, 6.0, 7.0, 8.0)",
    );
}

function createMatrixProbeTsSource(warmupRounds = 8, measuredRounds = 12) {
  return [
    "// @ts-nocheck",
    "import {",
    "  AABB, Basis, Camera3D, Color, Control, GodotArray, GodotBehaviour, GodotDictionary,",
    "  Image, Node2D, Node3D, NodePathVariant, OS, PackedByteArray, PackedColorArray,",
    "  PackedFloat32Array, PackedFloat64Array, PackedInt32Array, PackedInt64Array,",
    "  PackedStringArray, PackedVector2Array, PackedVector3Array, PackedVector4Array,",
    "  Plane, Projection, Quaternion, Rect2, Rect2i, StreamPeerTCP, Time, Transform2D,",
    "  Transform3D, Vector2, Vector2i, Vector3, Vector3i, Vector4, Vector4i, gdclass,",
    '} from "godottsx/godot";',
    "",
    `const CELLS = ${JSON.stringify(SIGNATURE_MATRIX_CELLS)};`,
    `const WARMUP_ROUNDS = ${warmupRounds};`,
    `const MEASURED_ROUNDS = ${measuredRounds};`,
    "",
    createJsInterleaveClientSource("godottsx"),
    "",
    '@gdclass({ name: "MatrixProbe", base: "Node3D" })',
    "export class MatrixProbe extends GodotBehaviour<Node3D> {",
    "  private virtualHits = 0;",
    "  private signalHits = 0;",
    "  private runners = null;",
    "  private disposables = [];",
    "",
    "  _process(_delta: number): void {",
    "    this.virtualHits += 1;",
    "  }",
    "",
    "  _physics_process(_delta: number): void {",
    "    this.virtualHits += 1;",
    "  }",
    "",
    "  _ready(): void {",
    "    const selfNode = this.getNativeNode<Node3D>();",
    "    selfNode.setProcess(false);",
    "    selfNode.setPhysicsProcess(false);",
    "    this.setupHarness();",
    "  }",
    "",
    "  private setupHarness(): void {",
    "    if (this.runners) return;",
    "    const selfNode = this.getNativeNode<Node3D>();",
    "    const source = selfNode.getParent();",
    "    selfNode.addToGroup(\"bench_grp\");",
    "    const probeChild = new Node3D();",
    "    selfNode.addChild(probeChild);",
    "    const cam3d = new Camera3D();",
    "    selfNode.addChild(cam3d);",
    "    const node2d = new Node2D();",
    "    selfNode.addChild(node2d);",
    "    const ctrl = new Control();",
    "    selfNode.addChild(ctrl);",
    "    const img = new Image();",
    "    const rgba16 = new PackedByteArray();",
    "    for (let i = 0; i < 16; i += 1) rgba16.push(i + 1);",
    "    this.disposables.push(rgba16);",
    "",
    "    const np = new NodePathVariant(\".\");",
    "    const v2 = new Vector2(1.25, 2.5);",
    "    const v2i = new Vector2i(-3, 4);",
    "    const v3 = new Vector3(1.25, 2.5, 3.75);",
    "    const v3i = new Vector3i(5, -6, 7);",
    "    const v4 = new Vector4(1, 2, 3, 4);",
    "    const v4i = new Vector4i(-8, 9, 10, 11);",
    "    const col = new Color(0.25, 0.5, 0.75, 1);",
    "    const r2 = new Rect2(1, 2, 3, 4);",
    "    const r2i = new Rect2i(2, 3, 4, 5);",
    "    const xf2 = source.get(\"val_Transform2D\");",
    "    const xf3 = source.get(\"val_Transform3D\");",
    "    const bas = source.get(\"val_Basis\");",
    "    const quat = new Quaternion(0.1, 0.2, 0.3, 0.4);",
    "    const aabb = source.get(\"val_AABB\");",
    "    const plane = source.get(\"val_Plane\");",
    "    const proj = source.get(\"val_Projection\");",
    "",
    "    const gArr = new GodotArray(); gArr.push(1); gArr.push(2); this.disposables.push(gArr);",
    "    const gDict = new GodotDictionary(); gDict.set(\"k\", 7); this.disposables.push(gDict);",
    "    const pByte = new PackedByteArray(); pByte.push(7); this.disposables.push(pByte);",
    "    const pI32 = new PackedInt32Array(); pI32.push(11); this.disposables.push(pI32);",
    "    const pI64 = new PackedInt64Array(); pI64.push(13n); this.disposables.push(pI64);",
    "    const pF32 = new PackedFloat32Array(); pF32.push(1.5); this.disposables.push(pF32);",
    "    const pF64 = new PackedFloat64Array(); pF64.push(2.5); this.disposables.push(pF64);",
    "    const pStr = new PackedStringArray(); pStr.push(\"hello\"); this.disposables.push(pStr);",
    "    const pV2 = new PackedVector2Array(); pV2.push(v2); this.disposables.push(pV2);",
    "    const pV3 = new PackedVector3Array(); pV3.push(v3); this.disposables.push(pV3);",
    "    const pV4 = new PackedVector4Array(); pV4.push(v4); this.disposables.push(pV4);",
    "    const pCol = new PackedColorArray(); pCol.push(col); this.disposables.push(pCol);",
    "",
    "    const argValues = {",
    "      bool: true, int: 42, float: 3.25, String: \"godottsx_sig_probe\", StringName: \"bench_grp\", NodePath: np,",
    "      Vector2: v2, Vector2i: v2i, Vector3: v3, Vector3i: v3i, Vector4: v4, Vector4i: v4i, Color: col,",
    "      Rect2: r2, Rect2i: r2i, Transform2D: xf2, Transform3D: xf3, Basis: bas, Quaternion: quat,",
    "      AABB: aabb, Plane: plane, Projection: proj, Object: probeChild, Array: gArr, Dictionary: gDict,",
    "      PackedByteArray: pByte, PackedInt32Array: pI32, PackedInt64Array: pI64,",
    "      PackedFloat32Array: pF32, PackedFloat64Array: pF64, PackedStringArray: pStr,",
    "      PackedVector2Array: pV2, PackedVector3Array: pV3, PackedVector4Array: pV4, PackedColorArray: pCol,",
    "    };",
    "",
    "    const packedMap = {",
    "      Byte: [pByte, 9], Int32: [pI32, 19], Int64: [pI64, 29n], Float32: [pF32, 3.5], Float64: [pF64, 4.5],",
    "      String: [pStr, \"world\"], Vector2: [pV2, v2], Vector3: [pV3, v3], Vector4: [pV4, v4], Color: [pCol, col],",
    "    };",
    "",
    "    const self = this;",
    "    for (let ar = 0; ar <= 5; ar += 1) {",
    "      this.listenSignal(source, \"sig_arity\" + ar, function observeMatrixSignalArity() {",
    "        self.signalHits += 1;",
    "      });",
    "    }",
    `    for (const sigType of ${JSON.stringify(SIGNAL_PARAM_TYPES)}) {`,
    "      this.listenSignal(source, \"sig_type_\" + sigType, function observeMatrixSignalType(v) {",
    "        if (v !== undefined) self.signalHits += 1;",
    "        if (v && typeof v.dispose === \"function\") v.dispose();",
    "      });",
    "    }",
    "",
    "    const held = new Array(64);",
    "    const map = Object.create(null);",
    "",
    "    // 1. Method arity 0..5",
    "    map.js2e_method_arity0_int = (n) => { let s = 0; for (let i = 0; i < n; i += 1) s += Number(selfNode.getChildCount()); return s; };",
    "    map.js2e_method_arity0_vec3 = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = selfNode.getPosition(); return n; };",
    "    map.js2e_method_arity1_vec3_void = (n) => { for (let i = 0; i < n; i += 1) selfNode.setPosition(v3); return n; };",
    "    map.js2e_method_arity1_int_obj = (n) => { let s = 0; for (let i = 0; i < n; i += 1) if (selfNode.getChild(0) === probeChild) s += 1; return s; };",
    "    map.js2e_method_arity2_vec2_float_vec3 = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = cam3d.projectPosition(v2, 10.0); return n; };",
    "    map.js2e_method_arity3_3float_void = (n) => { for (let i = 0; i < n; i += 1) cam3d.setPerspective(75.0, 0.05, 4000.0); return n; };",
    "    map.js2e_method_arity4_int_float_2bool_void = (n) => { for (let i = 0; i < n; i += 1) ctrl.setAnchor(0, 0.5, false, false); return n; };",
    "    map.js2e_method_arity5_image_setData2 = (n) => { for (let i = 0; i < n; i += 1) img.setData2(2, 2, false, 5, rgba16); return n; };",
    "",
    "    // 2. Property read / write",
    "    map.js2e_prop_read_bool = (n) => { let s = 0; for (let i = 0; i < n; i += 1) s += selfNode.visible ? 1 : 0; return s; };",
    "    map.js2e_prop_write_bool = (n) => { for (let i = 0; i < n; i += 1) selfNode.visible = true; return n; };",
    "    map.js2e_prop_read_int = (n) => { let s = 0; for (let i = 0; i < n; i += 1) s += Number(selfNode.processMode); return s + n; };",
    "    map.js2e_prop_write_int = (n) => { for (let i = 0; i < n; i += 1) selfNode.processMode = 3; return n; };",
    "    map.js2e_prop_read_float = (n) => { let s = 0; for (let i = 0; i < n; i += 1) s += Number(cam3d.fov) > 0 ? 1 : 0; return s; };",
    "    map.js2e_prop_write_float = (n) => { for (let i = 0; i < n; i += 1) cam3d.fov = 75.0; return n; };",
    "    map.js2e_prop_read_vec3 = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = selfNode.position; return n; };",
    "    map.js2e_prop_write_vec3 = (n) => { for (let i = 0; i < n; i += 1) selfNode.position = v3; return n; };",
    "    map.js2e_prop_read_transform3d = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = selfNode.transform; return n; };",
    "    map.js2e_prop_write_transform3d = (n) => { for (let i = 0; i < n; i += 1) selfNode.transform = xf3; return n; };",
    "    map.js2e_prop_read_quaternion = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = selfNode.quaternion; return n; };",
    "    map.js2e_prop_write_quaternion = (n) => { for (let i = 0; i < n; i += 1) selfNode.quaternion = quat; return n; };",
    "    map.js2e_prop_read_basis = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = selfNode.basis; return n; };",
    "    map.js2e_prop_write_basis = (n) => { for (let i = 0; i < n; i += 1) selfNode.basis = bas; return n; };",
    "    map.js2e_prop_read_vec2 = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = node2d.position; return n; };",
    "    map.js2e_prop_write_vec2 = (n) => { for (let i = 0; i < n; i += 1) node2d.position = v2; return n; };",
    "    map.js2e_prop_read_transform2d = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = node2d.transform; return n; };",
    "    map.js2e_prop_write_transform2d = (n) => { for (let i = 0; i < n; i += 1) node2d.transform = xf2; return n; };",
    "    map.js2e_prop_read_color = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = ctrl.modulate; return n; };",
    "    map.js2e_prop_write_color = (n) => { for (let i = 0; i < n; i += 1) ctrl.modulate = col; return n; };",
    "",
    "    // 3. Parameter conversion across all 35 types",
    `    for (const t of ${JSON.stringify(ALL_35_TYPES)}) {`,
    "      const v = argValues[t];",
    "      if (t === \"StringName\") {",
    "        map[\"js2e_arg_\" + t] = (n) => { let s = 0; for (let i = 0; i < n; i += 1) if (selfNode.isInGroup(\"bench_grp\")) s += 1; return s; };",
    "      } else if (t === \"NodePath\") {",
    "        map[\"js2e_arg_\" + t] = (n) => { let s = 0; for (let i = 0; i < n; i += 1) if (selfNode.hasNode(\".\")) s += 1; return s; };",
    "      } else {",
    "        const sinkKey = \"sink_\" + t;",
    "        map[\"js2e_arg_\" + t] = (n) => { for (let i = 0; i < n; i += 1) source.set(sinkKey, v); return n; };",
    "      }",
    "    }",
    "",
    "    // 4. Return conversion across all 35 types",
    `    for (const t of ${JSON.stringify(ALL_35_TYPES)}) {`,
    "      const isContainer = t === \"Array\" || t === \"Dictionary\" || t.startsWith(\"Packed\");",
    "      const valKey = \"val_\" + t;",
    "      if (t === \"Object\") {",
    "        map[\"js2e_ret_\" + t] = (n) => { let s = 0; for (let i = 0; i < n; i += 1) if (selfNode.getChild(0) === probeChild) s += 1; return s; };",
    "      } else if (isContainer) {",
    "        map[\"js2e_ret_\" + t] = (n) => {",
    "          for (let i = 0; i < n; i += 1) {",
    "            const r = source.get(valKey);",
    "            if (r && typeof r.dispose === \"function\") r.dispose();",
    "          }",
    "          return n;",
    "        };",
    "      } else {",
    "        map[\"js2e_ret_\" + t] = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = source.get(valKey); return n; };",
    "      }",
    "    }",
    "",
    "    // 5. PackedArray element read & write",
    "    for (const [shortName, [container, sampleVal]] of Object.entries(packedMap)) {",
    "      map[\"js2e_packed_read_\" + shortName] = (n) => { for (let i = 0; i < n; i += 1) held[i & 63] = container.get(0); return n; };",
    "      if ([\"Byte\", \"Int32\", \"Float64\", \"String\", \"Vector3\", \"Color\"].includes(shortName)) {",
    "        map[\"js2e_packed_write_\" + shortName] = (n) => { for (let i = 0; i < n; i += 1) container.set(0, sampleVal); return n; };",
    "      }",
    "    }",
    "",
    "    // 6. Engine -> JS virtual callbacks",
    "    map.e2js_virtual_process_float = (n) => {",
    "      const before = self.virtualHits;",
    "      source.call(\"trigger_virtual_process\", selfNode, n);",
    "      return self.virtualHits - before;",
    "    };",
    "    map.e2js_virtual_physics_process_float = (n) => {",
    "      const before = self.virtualHits;",
    "      source.call(\"trigger_virtual_physics_process\", selfNode, n);",
    "      return self.virtualHits - before;",
    "    };",
    "",
    "    // 7. Engine -> JS signals by arity 0..5",
    "    for (let ar = 0; ar <= 5; ar += 1) {",
    "      map[\"e2js_signal_arity\" + ar] = (n) => {",
    "        const before = self.signalHits;",
    "        source.call(\"emit_arity_batch\", ar, n);",
    "        return self.signalHits - before;",
    "      };",
    "    }",
    "",
    "    // 8. Engine -> JS signals by parameter type",
    `    for (const sigType of ${JSON.stringify(SIGNAL_PARAM_TYPES)}) {`,
    "      map[\"e2js_signal_type_\" + sigType] = (n) => {",
    "        const before = self.signalHits;",
    "        source.call(\"emit_type_batch\", sigType, n);",
    "        return self.signalHits - before;",
    "      };",
    "    }",
    "",
    "    for (const c of CELLS) {",
    "      if (typeof map[c.id] !== \"function\") throw new Error(\"Missing matrix cell runner: \" + c.id);",
    "    }",
    "    this.runners = map;",
    "    (globalThis as any).signatureMatrixBench = {",
    "      cells: CELLS,",
    "      runBatch: (cellId: string, count: number) => map[cellId](count),",
    "    };",
    "  }",
    "",
    "  runMatrixMode(mode: string): string {",
    "    try {",
    "      return this.runMatrixModeInner(mode);",
    "    } catch (err) {",
    "      return JSON.stringify({ error: String((err && err.stack) || err) });",
    "    }",
    "  }",
    "",
    "  private runMatrixModeInner(mode: string): string {",
    "    this.setupHarness();",
    "    const count = CELLS.length;",
    "    if (mode === \"untimed\") {",
    "      const out = CELLS.map((c) => {",
    "        const obs = this.runners[c.id](8);",
    "        if (!Number.isFinite(obs) || obs <= 0) throw new Error(\"Invalid untimed cell result: \" + c.id + \" -> \" + obs);",
    "        return { id: c.id, observableResult: obs };",
    "      });",
    "      return JSON.stringify({ timingCollected: false, cells: out });",
    "    }",
    "",
    "    const interleave = openInterleaveClient();",
    "    if (interleave) interleave.waitToken(0x53, \"init-start\");",
    "    const samplesNs = CELLS.map(() => []);",
    "    if (interleave) interleave.sendByte(0x49);",
    "",
    "    for (let w = 0; w < WARMUP_ROUNDS; w += 1) {",
    "      for (let off = 0; off < count; off += 1) {",
    "        const idx = (w + off) % count;",
    "        const cell = CELLS[idx];",
    "        if (interleave) interleave.waitToken(0x47, \"warmup-go\");",
    "        const res = this.runners[cell.id](cell.callsPerRound);",
    "        if (res <= 0) throw new Error(\"Warmup cell failed: \" + cell.id);",
    "        if (interleave) interleave.sendStepDone(idx);",
    "      }",
    "    }",
    "",
    "    for (let r = 0; r < MEASURED_ROUNDS; r += 1) {",
    "      for (let off = 0; off < count; off += 1) {",
    "        const idx = (r + off) % count;",
    "        const cell = CELLS[idx];",
    "        if (interleave) interleave.waitToken(0x47, \"measure-go\");",
    "        const t0 = Number(Time.getTicksUsec());",
    "        const res = this.runners[cell.id](cell.callsPerRound);",
    "        const elapsedUsec = Math.max(0.000001, Number(Time.getTicksUsec()) - t0);",
    "        if (res <= 0) throw new Error(\"Measured cell failed: \" + cell.id);",
    "        samplesNs[idx].push((elapsedUsec * 1000.0) / cell.callsPerRound);",
    "        if (interleave) interleave.sendStepDone(idx);",
    "      }",
    "    }",
    "",
    "    if (interleave) {",
    "      interleave.waitToken(0x43, \"cleanup-go\");",
    "      interleave.finishAndClose();",
    "    }",
    "",
    "    const outCells = CELLS.map((c, idx) => {",
    "      const arr = samplesNs[idx];",
    "      const sorted = arr.slice().sort((a, b) => a - b);",
    "      const avg = arr.reduce((a, b) => a + b, 0) / arr.length;",
    "      const mid = Math.floor(sorted.length / 2);",
    "      const med = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;",
    "      return {",
    "        id: c.id,",
    "        callsPerRound: c.callsPerRound,",
    "        avgNs: avg,",
    "        medianNs: med,",
    "        samplesNs: arr,",
    "      };",
    "    });",
    "    return JSON.stringify({ timingCollected: true, cells: outCells });",
    "  }",
    "}",
    "",
  ].join("\n");
}

function copyWithProvenance(srcDll, dstDll) {
  fs.mkdirSync(path.dirname(dstDll), { recursive: true });
  fs.copyFileSync(srcDll, dstDll);
  if (fs.existsSync(`${srcDll}.provenance.json`)) {
    fs.copyFileSync(`${srcDll}.provenance.json`, `${dstDll}.provenance.json`);
  }
}

function stageRepoSnapshotForCommit(commitOrWorktree, stageRoot) {
  if (commitOrWorktree === "WORKTREE") {
    const rt = inspectSpeedReleaseRuntime();
    return {
      label: "WORKTREE",
      repoDir: root,
      speedReleaseSha256: rt.sha256,
    };
  }
  const repoDir = path.join(stageRoot, `repo-${commitOrWorktree}`);
  fs.rmSync(repoDir, { recursive: true, force: true });
  fs.mkdirSync(repoDir, { recursive: true });
  const tarFile = path.join(stageRoot, `archive-${commitOrWorktree}.tar`);
  cp.execFileSync(
    "git",
    [
      "archive",
      "--format=tar",
      "-o",
      tarFile,
      commitOrWorktree,
      "js-core",
      "dist",
      "tools",
      "tests/helpers",
      "mini-game-host",
      "wechat-host",
      "package.json",
      "godot-js-bridge-demo/addons/godottsx_runtime",
      "godot-js-bridge-demo/addons/godottsx_editor",
    ],
    { cwd: root },
  );
  cp.execFileSync("tar.exe", ["-xf", tarFile, "-C", repoDir]);
  fs.unlinkSync(tarFile);

  if (fs.existsSync(path.join(root, ".generated"))) {
    fs.symlinkSync(path.join(root, ".generated"), path.join(repoDir, ".generated"), "junction");
  }
  fs.symlinkSync(path.join(root, "node_modules"), path.join(repoDir, "node_modules"), "junction");

  const demoBin = path.join(repoDir, "godot-js-bridge-demo/addons/godottsx_runtime/bin");
  const speedRelDll = path.join(demoBin, "windows/release/godottsx_runtime.dll");
  const prov = JSON.parse(fs.readFileSync(`${speedRelDll}.provenance.json`, "utf8"));
  const actualSha = sha256File(speedRelDll);
  assert.equal(actualSha, prov.artifactSha256, `Historical ${commitOrWorktree} speed release SHA256 mismatch`);
  assert.equal(prov.build.bindingProfile, "speed");
  assert.equal(prov.build.target, "template_release");

  copyWithProvenance(
    speedRelDll,
    path.join(repoDir, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll"),
  );
  return {
    label: commitOrWorktree,
    repoDir,
    speedReleaseSha256: actualSha,
  };
}

async function prepareMatrixProjectForSnapshot(snapshot, projectDir) {
  fs.rmSync(projectDir, { recursive: true, force: true });
  fs.mkdirSync(projectDir, { recursive: true });

  fs.writeFileSync(
    path.join(projectDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      'config/name="Section17CallSignatureMatrix"',
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "main.tscn"),
    [
      "[gd_scene load_steps=3 format=3]",
      '[ext_resource type="Script" path="res://source.gd" id="1"]',
      '[ext_resource type="Script" path="res://MatrixProbe.ts" id="2"]',
      '[node name="Source" type="Node"]',
      'script = ExtResource("1")',
      '[node name="MatrixProbe" type="Node3D" parent="."]',
      'script = ExtResource("2")',
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectDir, "launch_matrix.gd"),
    [
      "extends SceneTree",
      "func _initialize() -> void:",
      '\tcall_deferred("_go")',
      "func _go() -> void:",
      '\tvar err := change_scene_to_file("res://main.tscn")',
      "\tif err != OK:",
      "\t\tpush_error(error_string(err))",
      "\t\tquit(1)",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(path.join(projectDir, "source.gd"), createMatrixSourceGdscript(), "utf8");
  fs.writeFileSync(path.join(projectDir, "MatrixProbe.ts"), createMatrixProbeTsSource(), "utf8");

  const manifestRel = "addons/godottsx_runtime/godottsx_runtime.gdextension";
  fs.mkdirSync(path.dirname(path.join(projectDir, manifestRel)), { recursive: true });
  fs.copyFileSync(
    path.join(snapshot.repoDir, "godot-js-bridge-demo", manifestRel),
    path.join(projectDir, manifestRel),
  );
  fs.mkdirSync(path.join(projectDir, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(projectDir, ".godot/extension_list.cfg"), `res://${manifestRel}\n`, "utf8");
  fs.writeFileSync(path.join(projectDir, ".godot/global_script_class_cache.cfg"), "list=[]\n", "utf8");

  const cli = require(path.join(snapshot.repoDir, "tools/godottsx-cli/godottsx-cli.cjs"));
  cli.syncBinariesAndEditor(projectDir, "speed");
  await cli.runBundleOnce(projectDir, { profile: "speed", release: false, sourcemap: true, silent: true });

  for (const sub of ["release", "debug"]) {
    const dll = path.join(projectDir, "addons/godottsx_runtime/bin/windows", sub, "godottsx_runtime.dll");
    assert.equal(sha256File(dll), snapshot.speedReleaseSha256, `${snapshot.label} staged ${sub} DLL mismatch`);
  }
  return {
    label: snapshot.label,
    projectDir,
    runtimeSha256: snapshot.speedReleaseSha256,
  };
}

function heapProfileTotalBytes(profile) {
  const stack = [profile.head];
  let total = 0;
  while (stack.length > 0) {
    const node = stack.pop();
    total += Number(node.selfSize || 0);
    if (Array.isArray(node.children)) stack.push(...node.children);
  }
  return total;
}

async function countMatrixCoverageEntries(command, sources) {
  const { result } = await command("Profiler.takePreciseCoverage");
  const hits = {
    stagedValueFactory: 0,
    flatValueCtor: 0,
    signalCallback: 0,
    virtualLifecycle: 0,
  };
  for (const script of result) {
    for (const fn of script.functions) {
      const range = fn.ranges[0];
      if (!range?.count) continue;
      if (fn.functionName === "materializeNativeValue") {
        hits.stagedValueFactory += range.count;
      } else if (
        fn.functionName === "observeMatrixSignalArity" ||
        fn.functionName === "observeMatrixSignalType"
      ) {
        hits.signalCallback += range.count;
      } else if (fn.functionName === "_process" || fn.functionName === "_physics_process") {
        hits.virtualLifecycle += range.count;
      } else if (!script.url) {
        if (!sources.has(script.scriptId)) {
          sources.set(
            script.scriptId,
            (await command("Debugger.getScriptSource", { scriptId: script.scriptId })).scriptSource,
          );
        }
        const code = sources.get(script.scriptId).slice(range.startOffset, range.endOffset);
        if (/^function\s*\(\s*\)\s*\{\s*return new (?:V[234]|C4)\(/u.test(code)) {
          hits.flatValueCtor += range.count;
        }
      }
    }
  }
  return hits;
}

async function runUntimedAllocAndEntriesPass(hostA, preparedProject, outJsonPath) {
  const stopFile = path.join(preparedProject.projectDir, "finished.tmp");
  fs.rmSync(stopFile, { force: true });
  const port = await freePort();
  const userHome = path.join(path.dirname(outJsonPath), `user-insp-${preparedProject.label}`);
  fs.mkdirSync(userHome, { recursive: true });

  assert.equal(sha256File(hostA.renamedPath), hostA.sha256);
  const child = cp.spawn(
    hostA.renamedPath,
    ["--headless", "--path", preparedProject.projectDir, "--script", "res://launch_matrix.gd"],
    {
      cwd: preparedProject.projectDir,
      windowsHide: true,
      env: {
        ...process.env,
        APPDATA: userHome,
        LOCALAPPDATA: userHome,
        USERPROFILE: userHome,
        SEC17_MATRIX_MODE: "inspector",
        GODOTTSX_INSPECTOR_HOST: "127.0.0.1",
        GODOTTSX_INSPECTOR_PORT: String(port),
      },
    },
  );
  let log = "";
  child.stdout.on("data", (d) => {
    log += d;
  });
  child.stderr.on("data", (d) => {
    log += d;
  });
  const closed = new Promise((resolve, reject) => {
    child.once("close", resolve);
    child.once("error", reject);
  });

  let client = null;
  try {
    client = await connect(port, child);
    await client.command("Runtime.enable");
    let ready = false;
    for (let i = 0; i < 120 && !ready; i += 1) {
      ready = await client.evaluate("typeof globalThis.signatureMatrixBench === 'object'");
      if (!ready) await delay(100);
    }
    assert.ok(ready, `Signature matrix inspector scene did not initialize for ${preparedProject.label}`);

    const heapCalls = 1024;
    const covCalls = 256;
    const byCell = {};

    await client.command("HeapProfiler.enable");
    for (const cell of SIGNATURE_MATRIX_CELLS) {
      await client.evaluate(`signatureMatrixBench.runBatch(${JSON.stringify(cell.id)}, 32)`);
      await client.command("HeapProfiler.startSampling", {
        samplingInterval: 64,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true,
      });
      await client.evaluate(`signatureMatrixBench.runBatch(${JSON.stringify(cell.id)}, ${heapCalls})`);
      const prof = await client.command("HeapProfiler.stopSampling");
      const bytes = heapProfileTotalBytes(prof.profile);
      byCell[cell.id] = {
        heapCalls,
        sampledTotalBytes: bytes,
        sampledBytesPerCall: Number((bytes / heapCalls).toFixed(3)),
      };
    }

    await client.command("Debugger.enable");
    await client.command("Profiler.enable");
    await client.command("Profiler.startPreciseCoverage", { callCount: true, detailed: false });
    const sources = new Map();
    await countMatrixCoverageEntries(client.command, sources); // clear baseline counts

    for (const cell of SIGNATURE_MATRIX_CELLS) {
      await client.evaluate(`signatureMatrixBench.runBatch(${JSON.stringify(cell.id)}, ${covCalls})`);
      const entries = await countMatrixCoverageEntries(client.command, sources);
      const totalJsEntries =
        entries.stagedValueFactory +
        entries.flatValueCtor +
        entries.signalCallback +
        entries.virtualLifecycle;
      byCell[cell.id].coverageCalls = covCalls;
      byCell[cell.id].jsEntries = entries;
      byCell[cell.id].jsEntriesPerCall = Number((totalJsEntries / covCalls).toFixed(4));
      byCell[cell.id].stagedEntriesPerCall = Number((entries.stagedValueFactory / covCalls).toFixed(4));
    }
    await client.command("Profiler.stopPreciseCoverage");

    const payload = {
      label: preparedProject.label,
      runtimeSha256: preparedProject.runtimeSha256,
      hostSha256: hostA.sha256,
      pid: child.pid,
      cells: byCell,
    };
    fs.writeFileSync(outJsonPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
    return payload;
  } finally {
    if (client) client.close();
    fs.writeFileSync(stopFile, "");
    const killTimer = setTimeout(() => child.kill(), 5000);
    try {
      const code = await closed;
      assert.equal(code, 0, `Inspector pass exited ${code} for ${preparedProject.label}:\n${log.slice(-2000)}`);
    } finally {
      clearTimeout(killTimer);
      fs.rmSync(stopFile, { force: true });
      fs.writeFileSync(`${outJsonPath}.log`, log, "utf8");
      assert.equal(sha256File(hostA.renamedPath), hostA.sha256);
    }
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function runSignatureMatrixAdmission(baseDir = defaultBaseDir) {
  const admissionDir = path.join(baseDir, "admission");
  fs.rmSync(admissionDir, { recursive: true, force: true });
  fs.mkdirSync(admissionDir, { recursive: true });

  const hostA = stageRenamedHostA(path.join(baseDir, "hosts"));
  const snapshot = stageRepoSnapshotForCommit("WORKTREE", baseDir);
  const prepared = await prepareMatrixProjectForSnapshot(snapshot, path.join(baseDir, "worktree-project"));
  const policy = resolveWindowsSchedulingPolicy();

  const outFile = path.join(admissionDir, "untimed-verify.json");
  const userHome = path.join(admissionDir, "user-untimed");
  fs.mkdirSync(userHome, { recursive: true });
  const env = {
    ...process.env,
    APPDATA: userHome,
    LOCALAPPDATA: userHome,
    USERPROFILE: userHome,
    SEC17_MATRIX_MODE: "untimed",
    SEC17_MATRIX_OUTPUT: outFile,
    GODOTTSX_BENCHMARK_AFFINITY_MASK: policy.processorAffinityMask,
    GODOTTSX_BENCHMARK_PRIORITY_CLASS: policy.priorityClass,
  };
  delete env.GODOTTSX_INSPECTOR_PORT;
  delete env.GODOTTSX_INSPECTOR_WAIT;

  const { outcome, hostIntegrity } = verifyExecutableShaBeforeAndAfter(
    hostA.renamedPath,
    hostA.sha256,
    () =>
      cp.spawnSync(
        hostA.renamedPath,
        ["--headless", "--path", prepared.projectDir, "--script", "res://launch_matrix.gd"],
        {
          cwd: prepared.projectDir,
          env,
          encoding: "utf8",
          windowsHide: true,
          timeout: 180000,
          maxBuffer: 16 * 1024 * 1024,
        },
      ),
  );
  const logText = `${outcome.stdout || ""}\n${outcome.stderr || ""}`;
  fs.writeFileSync(`${outFile}.log`, logText, "utf8");
  assert.ifError(outcome.error);
  assert.equal(outcome.status, 0, `Signature matrix untimed admission failed:\n${logText}`);
  assert.doesNotMatch(logText, /(?:^|\r?\n)(?:SCRIPT ERROR:|ERROR:|Fatal error|Check failed:)/u);
  const parsed = JSON.parse(fs.readFileSync(outFile, "utf8"));
  assert.equal(parsed.debugBuild, false);
  assert.equal(parsed.cdpActive, false);
  assert.equal(parsed.debugHook, false);
  assert.equal(parsed.timingCollected, false);
  assert.equal(parsed.cells.length, SIGNATURE_MATRIX_CELLS.length);

  const receipt = {
    schema: "godottsx-section17-call-signature-matrix-admission-v1",
    generatedAt: new Date().toISOString(),
    formalSamples: 0,
    timingStarted: false,
    cellCount: SIGNATURE_MATRIX_CELLS.length,
    coveredTypesCount: ALL_35_TYPES.length,
    coveredTypes: ALL_35_TYPES,
    hostA: {
      renamedPath: hostA.renamedPath,
      sha256: hostA.sha256,
      integrity: hostIntegrity,
    },
    runtimeSha256: prepared.runtimeSha256,
    cellsCatalog: SIGNATURE_MATRIX_CELLS,
  };
  const receiptPath = path.join(admissionDir, "receipt.json");
  fs.writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
  console.log(
    JSON.stringify(
      {
        receiptPath,
        receiptSha256: sha256File(receiptPath),
        formalSamples: 0,
        verifiedCells: parsed.cells.length,
        coveredTypes: ALL_35_TYPES.length,
      },
      null,
      2,
    ),
  );
  return { receiptPath, receipt };
}

async function runSignatureMatrixComparison({
  baseDir = defaultBaseDir,
  prevRef,
  currRef = "WORKTREE",
  groupCount = 4,
  runName,
}) {
  assert.ok(groupCount >= 4, "Signature matrix requires at least 4 interleaved groups");
  const runDir = path.join(baseDir, runName || `compare-${prevRef}-vs-${currRef}-${Date.now()}`);
  fs.rmSync(runDir, { recursive: true, force: true });
  fs.mkdirSync(runDir, { recursive: true });

  const hostA = stageRenamedHostA(path.join(baseDir, "hosts"));
  const stageCache = path.join(runDir, "snapshots");
  const prevSnap = stageRepoSnapshotForCommit(prevRef, stageCache);
  const currSnap = stageRepoSnapshotForCommit(currRef, stageCache);

  const prevProj = await prepareMatrixProjectForSnapshot(prevSnap, path.join(runDir, `proj-prev-${prevRef}`));
  const currProj = await prepareMatrixProjectForSnapshot(currSnap, path.join(runDir, `proj-curr-${currRef}`));
  const policy = resolveWindowsSchedulingPolicy();

  // Pass 1: Interleaved timing ([prev-a, prev-b, current] × groupCount, auto-rerun once if control b/a out of [0.99, 1.01])
  const armDefs = [
    { armId: "prev-a", proj: prevProj },
    { armId: "prev-b", proj: prevProj },
    { armId: "current", proj: currProj },
  ];

  let chosenPass = null;
  const passAttempts = [];
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const attemptDir = path.join(runDir, `timing-pass-${attempt}`);
    fs.mkdirSync(attemptDir, { recursive: true });
    const groups = [];

    for (let g = 0; g < groupCount; g += 1) {
      const gDir = path.join(attemptDir, `group-${g + 1}`);
      fs.mkdirSync(gDir, { recursive: true });
      assert.equal(sha256File(hostA.renamedPath), hostA.sha256);

      const outFiles = armDefs.map((a) => path.join(gDir, `${a.armId}.json`));
      const coord = await runInterleavedGroup({
        groupIndex: g,
        warmupRounds: 8,
        measuredRounds: 12,
        itemsPerRound: SIGNATURE_MATRIX_CELLS.length,
        workers: armDefs.map((arm, slot) => {
          const userHome = path.join(gDir, `user-${arm.armId}`);
          fs.mkdirSync(userHome, { recursive: true });
          const env = {
            ...process.env,
            APPDATA: userHome,
            LOCALAPPDATA: userHome,
            USERPROFILE: userHome,
            SEC17_MATRIX_MODE: "timed",
            SEC17_MATRIX_OUTPUT: outFiles[slot],
            GODOTTSX_BENCHMARK_AFFINITY_MASK: policy.processorAffinityMask,
            GODOTTSX_BENCHMARK_PRIORITY_CLASS: policy.priorityClass,
          };
          delete env.GODOTTSX_INSPECTOR_PORT;
          delete env.GODOTTSX_INSPECTOR_WAIT;
          return {
            id: arm.armId,
            command: hostA.renamedPath,
            args: ["--headless", "--path", arm.proj.projectDir, "--script", "res://launch_matrix.gd"],
            cwd: arm.proj.projectDir,
            env,
          };
        }),
      });
      assert.equal(sha256File(hostA.renamedPath), hostA.sha256);

      const samples = {};
      for (let slot = 0; slot < armDefs.length; slot += 1) {
        const arm = armDefs[slot];
        const logText = `${coord.workers[slot].stdout || ""}\n${coord.workers[slot].stderr || ""}`;
        fs.writeFileSync(`${outFiles[slot]}.log`, logText, "utf8");
        assert.doesNotMatch(logText, /(?:^|\r?\n)(?:SCRIPT ERROR:|ERROR:|Fatal error|Check failed:)/u);
        const parsed = JSON.parse(fs.readFileSync(outFiles[slot], "utf8"));
        assert.equal(parsed.debugBuild, false);
        assert.equal(parsed.cdpActive, false);
        assert.equal(parsed.debugHook, false);
        samples[arm.armId] = parsed;
      }
      groups.push({
        groupIndex: g + 1,
        elapsedMs: coord.elapsedMs,
        cpuBusyPercent: coord.cpuBusyPercent,
        maxConcurrentActiveSlots: coord.maxConcurrentActiveSlots,
        samples,
      });
    }

    // Statistics identical to Section 16 baseline check:
    // Per group & cell: median across 12 measured rounds of (arm_round_ns / prev_a_round_ns)
    // Across groups: geometric mean per cell, then geometric mean across all cells
    const cellStats = SIGNATURE_MATRIX_CELLS.map((cell, idx) => {
      const controlGroupMedians = [];
      const currentGroupMedians = [];
      const prevAMediansNs = [];
      const currentMediansNs = [];
      for (const grp of groups) {
        const aCell = grp.samples["prev-a"].cells[idx];
        const bCell = grp.samples["prev-b"].cells[idx];
        const cCell = grp.samples.current.cells[idx];
        const bRatios = aCell.samplesNs.map((aNs, rIdx) => bCell.samplesNs[rIdx] / aNs);
        const cRatios = aCell.samplesNs.map((aNs, rIdx) => cCell.samplesNs[rIdx] / aNs);
        controlGroupMedians.push(median(bRatios));
        currentGroupMedians.push(median(cRatios));
        prevAMediansNs.push(aCell.medianNs);
        currentMediansNs.push(cCell.medianNs);
      }
      const controlGeomean = geometricMean(controlGroupMedians);
      const currentOverPrevGeomean = geometricMean(currentGroupMedians);
      return {
        ...cell,
        prevNsGeomean: geometricMean(prevAMediansNs),
        currentNsGeomean: geometricMean(currentMediansNs),
        controlBOverAGroupMedians: controlGroupMedians,
        controlBOverAGeomean: controlGeomean,
        controlOutside095To105: controlGeomean < 0.95 || controlGeomean > 1.05,
        currentOverPrevGroupMedians: currentGroupMedians,
        currentOverPrevGeomean,
      };
    });

    const controlOverallGeomean = geometricMean(cellStats.map((c) => c.controlBOverAGeomean));
    const currentOverallGeomean = geometricMean(cellStats.map((c) => c.currentOverPrevGeomean));
    const valid = controlOverallGeomean >= 0.99 && controlOverallGeomean <= 1.01;
    const passRecord = {
      attempt,
      valid,
      controlOverallGeomean,
      currentOverallGeomean,
      groups,
      cellStats,
    };
    passAttempts.push(passRecord);
    if (valid) {
      chosenPass = passRecord;
      break;
    }
  }
  assert.ok(chosenPass, "Signature matrix control (prev-b / prev-a) outside [0.99, 1.01] in both attempts");

  // Pass 2: Separate untimed pass for allocation bytes & JS entry counts
  const prevUntimed = await runUntimedAllocAndEntriesPass(
    hostA,
    prevProj,
    path.join(runDir, `untimed-profile-prev-${prevRef}.json`),
  );
  const currUntimed = await runUntimedAllocAndEntriesPass(
    hostA,
    currProj,
    path.join(runDir, `untimed-profile-curr-${currRef}.json`),
  );

  const mergedCells = chosenPass.cellStats.map((c) => {
    const pProf = prevUntimed.cells[c.id];
    const cProf = currUntimed.cells[c.id];
    return {
      ...c,
      prevAllocBytesPerCall: pProf.sampledBytesPerCall,
      currentAllocBytesPerCall: cProf.sampledBytesPerCall,
      prevJsEntriesPerCall: pProf.jsEntriesPerCall,
      currentJsEntriesPerCall: cProf.jsEntriesPerCall,
      prevStagedEntriesPerCall: pProf.stagedEntriesPerCall,
      currentStagedEntriesPerCall: cProf.stagedEntriesPerCall,
      prevJsEntryBreakdown: pProf.jsEntries,
      currentJsEntryBreakdown: cProf.jsEntries,
    };
  });

  const report = {
    schema: "godottsx-section17-call-signature-matrix-report-v1",
    generatedAt: new Date().toISOString(),
    prevBuild: { label: prevProj.label, runtimeSha256: prevProj.runtimeSha256 },
    currentBuild: { label: currProj.label, runtimeSha256: currProj.runtimeSha256 },
    hostASha256: hostA.sha256,
    groupCount,
    attemptsExecuted: passAttempts.length,
    controlOverallGeomean: chosenPass.controlOverallGeomean,
    currentOverallGeomean: chosenPass.currentOverallGeomean,
    measurementValid: chosenPass.valid,
    controlFlaggedCellsOutside095To105: mergedCells
      .filter((c) => c.controlOutside095To105)
      .map((c) => ({
        id: c.id,
        controlBOverAGeomean: c.controlBOverAGeomean,
        groupMedians: c.controlBOverAGroupMedians,
      })),
    groups: chosenPass.groups.map((g) => ({
      groupIndex: g.groupIndex,
      elapsedMs: g.elapsedMs,
      cpuBusyPercent: g.cpuBusyPercent,
      maxConcurrentActiveSlots: g.maxConcurrentActiveSlots,
      pids: Object.fromEntries(Object.entries(g.samples).map(([k, v]) => [k, v.processId])),
    })),
    cells: mergedCells,
  };
  const reportPath = path.join(runDir, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  return { reportPath, report };
}

async function runP8DeliverySelfCheck(baseDir = defaultBaseDir) {
  const { reportPath, report } = await runSignatureMatrixComparison({
    baseDir,
    prevRef: "ac00c3b7",
    currRef: "67ad5a24",
    groupCount: 4,
    runName: "p8-self-check-ac00c3b7-vs-67ad5a24",
  });

  assert.equal(
    report.prevBuild.runtimeSha256,
    "a8c7011b75c43b39b28bab5bc8d68ded83a14e498ad2814467a613ef6905903f",
    "ac00c3b7 speed release SHA256 mismatch",
  );
  assert.equal(
    report.currentBuild.runtimeSha256,
    "674154633efba957cc895a4a533ffe3dc5692f157d83cf3a0aa55d9cab646087",
    "67ad5a24 speed release SHA256 mismatch",
  );
  assert.equal(report.measurementValid, true);

  const byId = new Map(report.cells.map((c) => [c.id, c]));

  // Verify 4 packed value-array element reads match R17/P10 regression direction & magnitude (~2.5x - 5.5x)
  const packedValueReads = ["Vector2", "Vector3", "Vector4", "Color"].map((t) => byId.get(`js2e_packed_read_${t}`));
  for (const cell of packedValueReads) {
    assert.ok(
      cell.currentOverPrevGeomean >= 2.0,
      `Expected P8 packed value read regression >= 2.0x on ${cell.id}, got ${cell.currentOverPrevGeomean}`,
    );
    assert.equal(cell.prevStagedEntriesPerCall, 0, `${cell.id} must not enter materializeNativeValue in ac00c3b7`);
    assert.ok(
      cell.currentStagedEntriesPerCall >= 0.99,
      `${cell.id} must enter P8 materializeNativeValue in 67ad5a24, got ${cell.currentStagedEntriesPerCall}`,
    );
  }

  // Verify packed byte read & vector3 write remain un-regressed by P8's value factory (matching R17: "写入和 Byte 数组没有变化")
  const packedByteRead = byId.get("js2e_packed_read_Byte");
  const propVec3Write = byId.get("js2e_prop_write_vec3");
  assert.ok(
    packedByteRead.currentOverPrevGeomean < 1.15,
    `PackedByteArray read should not show P8 value-factory regression: ${packedByteRead.currentOverPrevGeomean}`,
  );
  assert.ok(
    propVec3Write.currentOverPrevGeomean < 1.15,
    `Vector3 property write should not show P8 value-factory regression: ${propVec3Write.currentOverPrevGeomean}`,
  );

  // Verify value-type returns & property reads match P10 speed release direction & magnitude:
  // (a) 5 flat Float64Array fast-ctor types (Vector2/3/4, Color, Quaternion) regressed ~2.1x-3.7x in P8;
  // (b) integer vector & Projection types (Vector2i/3i/4i, Projection) regressed ~1.15x-1.6x in P8;
  // (c) nested C++ Object::New+Set types (Transform3D, Rect2i, AABB, Plane) decreased time & allocation in P8 (matching P10 table).
  const flatValueRets = ["Vector2", "Vector3", "Vector4", "Color", "Quaternion"].map((t) => byId.get(`js2e_ret_${t}`));
  for (const cell of flatValueRets) {
    assert.ok(
      cell.currentOverPrevGeomean >= 1.8,
      `Expected P8 flat value return regression >= 1.8x on ${cell.id}, got ${cell.currentOverPrevGeomean}`,
    );
    assert.equal(cell.prevStagedEntriesPerCall, 0);
    assert.ok(cell.currentStagedEntriesPerCall >= 0.99);
  }
  const flatPropReads = ["vec2", "vec3", "quaternion", "color"].map((t) => byId.get(`js2e_prop_read_${t}`));
  for (const cell of flatPropReads) {
    assert.ok(
      cell.currentOverPrevGeomean >= 2.0,
      `Expected P8 flat value property read regression >= 2.0x on ${cell.id}, got ${cell.currentOverPrevGeomean}`,
    );
    assert.equal(cell.prevStagedEntriesPerCall, 0);
    assert.ok(cell.currentStagedEntriesPerCall >= 0.99);
  }
  const intVecAndProjRets = ["Vector2i", "Vector3i", "Vector4i", "Projection"].map((t) => byId.get(`js2e_ret_${t}`));
  for (const cell of intVecAndProjRets) {
    assert.ok(
      cell.currentOverPrevGeomean >= 1.1,
      `Expected P8 integer-vector/Projection return regression >= 1.1x on ${cell.id}, got ${cell.currentOverPrevGeomean}`,
    );
    assert.equal(cell.prevStagedEntriesPerCall, 0);
    assert.ok(cell.currentStagedEntriesPerCall >= 0.99);
  }
  const propReadTransform3D = byId.get("js2e_prop_read_transform3d");
  const retTransform3D = byId.get("js2e_ret_Transform3D");
  for (const cell of [propReadTransform3D, retTransform3D]) {
    assert.ok(
      cell.currentOverPrevGeomean < 0.95 && cell.currentAllocBytesPerCall < cell.prevAllocBytesPerCall,
      `Expected Transform3D (C++ Object::New+Set in ac00c3b7 -> staged JS in 67ad5a24) to match P10 speed table (<0.95x & lower alloc) on ${cell.id}, got ratio=${cell.currentOverPrevGeomean}`,
    );
    assert.equal(cell.prevStagedEntriesPerCall, 0);
    assert.ok(cell.currentStagedEntriesPerCall >= 0.99);
  }

  const selfCheckSummary = {
    reportPath,
    prevSha256: report.prevBuild.runtimeSha256,
    currentSha256: report.currentBuild.runtimeSha256,
    controlOverallGeomean: Number(report.controlOverallGeomean.toFixed(6)),
    currentOverallGeomean: Number(report.currentOverallGeomean.toFixed(6)),
    packedValueReads: packedValueReads.map((c) => ({
      id: c.id,
      ac00Ns: Number(c.prevNsGeomean.toFixed(2)),
      p8Ns: Number(c.currentNsGeomean.toFixed(2)),
      ratio: Number(c.currentOverPrevGeomean.toFixed(4)),
      ac00AllocB: c.prevAllocBytesPerCall,
      p8AllocB: c.currentAllocBytesPerCall,
      ac00StagedEntries: c.prevStagedEntriesPerCall,
      p8StagedEntries: c.currentStagedEntriesPerCall,
    })),
    controlsUnchanged: {
      packedByteReadRatio: Number(packedByteRead.currentOverPrevGeomean.toFixed(4)),
      propVec3WriteRatio: Number(propVec3Write.currentOverPrevGeomean.toFixed(4)),
    },
    flatValueReturns: flatValueRets.map((c) => ({
      id: c.id,
      ac00Ns: Number(c.prevNsGeomean.toFixed(2)),
      p8Ns: Number(c.currentNsGeomean.toFixed(2)),
      ratio: Number(c.currentOverPrevGeomean.toFixed(4)),
      ac00AllocB: c.prevAllocBytesPerCall,
      p8AllocB: c.currentAllocBytesPerCall,
    })),
    typedValuePropertyReads: [...flatPropReads, propReadTransform3D].map((c) => ({
      id: c.id,
      ac00Ns: Number(c.prevNsGeomean.toFixed(2)),
      p8Ns: Number(c.currentNsGeomean.toFixed(2)),
      ratio: Number(c.currentOverPrevGeomean.toFixed(4)),
      ac00AllocB: c.prevAllocBytesPerCall,
      p8AllocB: c.currentAllocBytesPerCall,
    })),
    intVectorAndProjectionReturns: intVecAndProjRets.map((c) => ({
      id: c.id,
      ac00Ns: Number(c.prevNsGeomean.toFixed(2)),
      p8Ns: Number(c.currentNsGeomean.toFixed(2)),
      ratio: Number(c.currentOverPrevGeomean.toFixed(4)),
      ac00AllocB: c.prevAllocBytesPerCall,
      p8AllocB: c.currentAllocBytesPerCall,
    })),
  };
  const selfCheckPath = path.join(path.dirname(reportPath), "self-check-summary.json");
  fs.writeFileSync(selfCheckPath, `${JSON.stringify(selfCheckSummary, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(selfCheckSummary, null, 2));
  return { reportPath, selfCheckPath, selfCheckSummary, report };
}

function parseCliArgs(argv) {
  const opts = {
    mode: null,
    prevRef: "ac00c3b7",
    currRef: "WORKTREE",
    groups: 4,
    runName: null,
  };
  for (const arg of argv) {
    if (arg === "--admission") opts.mode = "admission";
    else if (arg === "--self-check-p8") opts.mode = "self-check-p8";
    else if (arg === "--compare") opts.mode = "compare";
    else if (arg.startsWith("--prev=")) opts.prevRef = arg.slice("--prev=".length);
    else if (arg.startsWith("--curr=")) opts.currRef = arg.slice("--curr=".length);
    else if (arg.startsWith("--groups=")) opts.groups = Number(arg.slice("--groups=".length));
    else if (arg.startsWith("--run-name=")) opts.runName = arg.slice("--run-name=".length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return opts;
}

module.exports = {
  ALL_35_TYPES,
  PACKED_TYPES_10,
  SIGNATURE_MATRIX_CELLS,
  SIGNAL_PARAM_TYPES,
  VALUE_TYPES_16,
  runP8DeliverySelfCheck,
  runSignatureMatrixAdmission,
  runSignatureMatrixComparison,
};

if (require.main === module) {
  const opts = parseCliArgs(process.argv.slice(2));
  (async () => {
    if (opts.mode === "admission") {
      await runSignatureMatrixAdmission();
      return;
    }
    if (opts.mode === "self-check-p8") {
      await runP8DeliverySelfCheck();
      return;
    }
    assert.equal(opts.mode, "compare", "Use --admission, --self-check-p8 or --compare --prev=<commit> [--curr=<commit|WORKTREE>]");
    const { reportPath, report } = await runSignatureMatrixComparison({
      prevRef: opts.prevRef,
      currRef: opts.currRef,
      groupCount: opts.groups,
      runName: opts.runName,
    });
    console.log(
      JSON.stringify(
        {
          reportPath,
          controlOverallGeomean: Number(report.controlOverallGeomean.toFixed(6)),
          currentOverallGeomean: Number(report.currentOverallGeomean.toFixed(6)),
          measurementValid: report.measurementValid,
        },
        null,
        2,
      ),
    );
  })().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
