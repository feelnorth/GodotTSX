"use strict";

const assert = require("node:assert/strict");
const {createV8StringInputSource} = require("./v8-string-input-source.cjs");

// 固定次数只用于结构计数，既不读取时钟，也不构造任何性能样本。
const BINDING_PLAN_ITERATIONS = 1024;
const BINDING_PLAN_WARM_ITERATIONS = 16;
const BINDING_PLAN_CHECKS = Object.freeze([
  "explicitUndefinedRejected", "explicitNullRejected", "missingRequiredRejected",
  "wrongArityConvertedInOrder", "wrongArityDidNotMutate", "defaultOmitted",
  "defaultExplicit", "sameClassBorrow", "crossClassBorrowRejected",
  "methodConversionGenerationRevalidation", "methodReplacementUnchanged",
  "methodObjectArgumentRevalidation", "methodLazyRegistration",
  "nativeFlatReturn", "nativeTypedArrayReturn", "nativeVariantReturn", "nativePackedReturn",
  "nativeRefNull", "nativeRefIdentityAndBalance", "numericIdSameNativePlan",
  "nativeRefOwnership", "nativeEnumValueRange",
  "maxArityConvertedInOrder", "partialConversionThrows",
  "tagThrowAbortsShapeProbing", "colorThrowAbortsShapeProbing",
  "wrongTypeReadsLaterGetter", "unsafeNumberStopsBeforeLaterGetter",
]);

function createV8BindingPlanSource() {
  return String.raw`
${createV8StringInputSource()}
const BINDING_PLAN_ITERATIONS = ${BINDING_PLAN_ITERATIONS};
const BINDING_PLAN_WARM_ITERATIONS = ${BINDING_PLAN_WARM_ITERATIONS};
const bindingPlanMethodIds = require("./godottsx/generated/godot.typed.ids.js").GODOT_TYPED_METHOD_IDS;
let bindingPlanState = null;
function runBindingPlan(event) {
  const checks = [];
  const ensure = (condition, label) => {
    if (!condition) throw new Error("binding-plan: " + label);
  };
  const expectError = (label, operation, code) => {
    let message = "";
    try { operation(); } catch (error) {
      message = String(error && error.message ? error.message : error);
    }
    ensure(message.includes(code), label + ": " + message);
    checks.push(label);
  };
  const ordinary = count => {
    const node = bindingPlanState.node;
    const vector = bindingPlanState.vector;
    for (let index = 0; index < count; index += 1) {
      ensure(Number(node.getChildCount()) === 1, "int/default result");
      ensure(node.isInsideTree() === false, "zero-argument bool result");
      const enabled = (index & 1) === 0;
      node.setProcess(enabled);
      ensure(node.isProcessing() === enabled, "bool input/result");
      // 名称来自 generated method 表；不使用 getPosition/setName 等 property alias。
      node.setPosition2(vector);
      const position = node.getPosition2();
      ensure(position.x === 1 && position.y === 2 && position.z === 3, "Vector3 input/result");
      const name = enabled ? "BindingPlanEven" : "BindingPlanOdd";
      node.setName2(name);
      ensure(node.getName2() === name, "StringName input/result");
    }
    return { ok: true, jsCallCount: count * 8, zeroArgScalarCalls: count * 3, singleScalarArgVoidCalls: count, signatureFamilies: [
      "default-bool-to-int", "void-to-bool", "bool-to-void", "Vector3-to-void",
      "void-to-Vector3", "StringName-to-void", "void-to-StringName"
    ] };
  };
  const identity = count => {
    const node = bindingPlanState.node;
    const child = bindingPlanState.child;
    for (let index = 0; index < count; index += 1) {
      ensure(node.getChild(0) === child, "getChild existing identity");
      ensure(child.getParent() === node, "getParent existing identity");
    }
    return { ok: true, jsCallCount: count * 2, identitySame: true };
  };
  try {
    const phase = event && event.type;
    if (phase === "binding-plan.setup") {
      ensure(bindingPlanState === null, "setup must run only once");
      bindingPlanState = { node: new sdk.Node3D(), child: null, vector: new api.Vector3(1, 2, 3) };
      bindingPlanState.child = new sdk.Node3D();
      bindingPlanState.node.addChild(bindingPlanState.child);
      return { ok: true };
    }
    if (phase === "binding-plan.cleanup") {
      if (bindingPlanState !== null) {
        bindingPlanState.node.free();
        bindingPlanState = null;
      }
      return { ok: true };
    }
    ensure(bindingPlanState !== null, "phase before setup");
    if (phase === "binding-plan.warm") {
      ordinary(BINDING_PLAN_WARM_ITERATIONS);
      identity(BINDING_PLAN_WARM_ITERATIONS);
      return { ok: true, iterations: BINDING_PLAN_WARM_ITERATIONS };
    }
    if (phase === "binding-plan.direct-object") {
      const parent = new sdk.Node3D();
      const child = new sdk.Node3D();
      try {
        parent.addChild(child);
        parent.removeChild(child);
        return { ok: true, directObjectCalls: 2 };
      } finally {
        child.free();
        parent.free();
      }
    }
    if (phase === "binding-plan.ordinary") return ordinary(BINDING_PLAN_ITERATIONS);
    if (phase === "binding-plan.identity") return identity(BINDING_PLAN_ITERATIONS);
    if (phase === "binding-plan.string-input") return runStringInputValidation();
    if (phase === "binding-plan.trusted-boundary") {
      const node = bindingPlanState.node;
      const burst = [];
      let callbacks = 0;
      node.__trustedCallMarker = "preserved";
      const growDuringHost = () => {
        ++callbacks;
        for (let index = 0; index < 600; ++index) burst.push(new sdk.Node3D());
      };
      node.connect("property_list_changed", growDuringHost);
      try {
        // Godot's notify_property_list_changed emits synchronously. Keep the
        // emitter alive: emit_signal still accesses it after the callback.
        node.notifyPropertyListChanged();
        ensure(callbacks === 1 && burst.length === 600, "actual native-to-JS reentry/page growth");
        ensure(node.__trustedCallMarker === "preserved" && node.getChild(0) === bindingPlanState.child,
          "receiver identity after native reentry");
        return { ok: true, callbacks, createdDuringHost: burst.length, receiverPreserved: true };
      } finally {
        node.disconnect("property_list_changed", growDuringHost);
        for (const temporary of burst) temporary.free();
      }
    }
    if (phase === "binding-plan.create-free") {
      for (let index = 0; index < BINDING_PLAN_ITERATIONS; ++index) {
        const temporary = new sdk.Node3D();
        temporary.free();
      }
      return { ok: true, iterations: BINDING_PLAN_ITERATIONS };
    }
    if (phase === "binding-plan.rejected") {
      const node = bindingPlanState.node;
      // 当前合同：supplied undefined/null 是 NIL，不等同于缺席的默认 bool。
      expectError("explicitUndefinedRejected", () => node.getChildCount(undefined), "JSB_TYPE_MISMATCH");
      expectError("explicitNullRejected", () => node.getChildCount(null), "JSB_TYPE_MISMATCH");
      expectError("missingRequiredRejected", () => node.setPosition2(), "JSB_METHOD_NOT_BOUND");
      const order = [];
      const input = label => ({ __godotType: "Vector3", get x() { order.push(label); return 9; }, y: 8, z: 7 });
      // <=MAX 的错误 arity 仍按原合同转换所有 supplied 参数，再拒绝，不写入 native。
      expectError("wrongArityConvertedInOrder",
        () => node.setPosition2(input("first"), input("second")), "JSB_METHOD_NOT_BOUND");
      ensure(order.join(",") === "first,second", "wrong arity conversion order: " + order.join(","));
      return { ok: true, checks, conversionOrder: order };
    }
    if (phase !== "binding-plan.semantics") throw new Error("unhandled binding-plan phase: " + phase);

    const node = bindingPlanState.node;
    const position = node.getPosition2();
    ensure(position.x === 1 && position.y === 2 && position.z === 3, "wrong arity changed native position");
    checks.push("wrongArityDidNotMutate");
    const defaults = new sdk.Node3D();
    const visible = new sdk.Node3D();
    const internal = new sdk.Node3D();
    defaults.addChild(visible);
    defaults.addChild(internal, false, 1);
    ensure(Number(defaults.getChildCount()) === 1, "omitted bool default");
    checks.push("defaultOmitted");
    ensure(Number(defaults.getChildCount(false)) === 1 && Number(defaults.getChildCount(true)) === 2,
      "explicit bool default/override");
    checks.push("defaultExplicit");
    defaults.free();

    node.setProcess.call(bindingPlanState.child, false);
    ensure(bindingPlanState.child.isProcessing() === false, "same-class borrowed method");
    checks.push("sameClassBorrow");
    let foreign = new sdk.Resource();
    expectError("crossClassBorrowRejected", () => node.getChildCount.call(foreign), "JSB_METHOD_NOT_BOUND");
    foreign = null;

    const victim = new sdk.Node3D();
    let replacement = null;
    let freeGetterCount = 0;
    const converting = { __godotType: "Vector3", get x() {
      freeGetterCount += 1;
      if (freeGetterCount === 1) { victim.free(); replacement = new sdk.Node3D(); }
      return 7;
    }, y: 8, z: 9 };
    expectError("methodConversionGenerationRevalidation", () => victim.setPosition2(converting), "JSB_OBJECT_DISPOSED");
    ensure(freeGetterCount === 1 && replacement !== null, "method conversion getter must execute once");
    const unchanged = replacement.getPosition2();
    ensure(unchanged.x === 0 && unchanged.y === 0 && unchanged.z === 0, "method changed replacement");
    replacement.free();
    checks.push("methodReplacementUnchanged");

    const argumentParent = new sdk.Node3D();
    let argumentGetterCount = 0;
    const destroysArgument = { __godotType: "Vector3", get x() {
      argumentGetterCount += 1;
      if (argumentGetterCount === 1) argumentParent.free();
      return 1;
    }, y: 2, z: 3 };
    expectError("methodObjectArgumentRevalidation",
      () => bindingPlanState.child.reparent(argumentParent, destroysArgument), "JSB_OBJECT_DISPOSED");
    ensure(argumentGetterCount === 1 && bindingPlanState.child.getParent() === node,
      "later argument conversion must not reparent with a stale Object argument");

    let lazyGetterCount = 0;
    node.setPosition2({ __godotType: "Vector3", get x() {
      lazyGetterCount += 1;
      const lazy = new sdk.AudioStreamPlayer();
      lazy.free();
      return 4;
    }, y: 5, z: 6 });
    const lazyPosition = node.getPosition2();
    ensure(lazyGetterCount === 1 && lazyPosition.x === 4 && lazyPosition.y === 5 && lazyPosition.z === 6,
      "lazy registration invalidated a borrowed method plan");
    checks.push("methodLazyRegistration");

    const transform = node.getTransform2();
    const basis = node.getBasis2();
    ensure(transform.__godotType === "Transform3D" && transform.origin.x === 4 &&
      transform.origin.y === 5 && transform.origin.z === 6 && basis.x.x === 1 &&
      basis.y.y === 1 && basis.z.z === 1, "native flat return lost components");
    node.setTransform2(new api.Transform3D(new api.Basis(
      new api.Vector3(1, 0, 0), new api.Vector3(0, 1, 0), new api.Vector3(0, 0, 1)),
      new api.Vector3(7, 8, 9)));
    ensure(node.getTransform2().origin.z === 9, "native Transform3D roundtrip");
    checks.push("nativeFlatReturn");
    const children = node.getChildren();
    ensure(children.length === 1 && children.get(0) === bindingPlanState.child,
      "native typed Array return identity");
    children.dispose();
    checks.push("nativeTypedArrayReturn");
    // 现有 V8 scalar codec 将 Variant::NIL 映射为 undefined（不是 Object* 的 null）。
    ensure(node.getNodeRpcConfig() === undefined, "native Variant NIL return");
    checks.push("nativeVariantReturn");
    let curve = new sdk.Curve3D();
    curve.addPoint(new api.Vector3(0, 0, 0));
    curve.addPoint(new api.Vector3(1, 0, 0));
    const points = curve.getBakedPoints();
    ensure(points.length >= 2 && points.get(0).x === 0 &&
      Math.abs(points.get(points.length - 1).x - 1) < 0.000001, "native PackedVector3Array return");
    points.dispose();
    curve = null;
    checks.push("nativePackedReturn");
    const meshNode = new sdk.MeshInstance3D();
    ensure(meshNode.getMesh2() === null, "native null Ref return");
    checks.push("nativeRefNull");
    let mesh = new sdk.ArrayMesh();
    meshNode.setMesh2(mesh);
    const refsBefore = mesh.getReferenceCount();
    for (let index = 0; index < 32; index += 1) {
      ensure(meshNode.getMesh2() === mesh, "native Ref identity changed");
    }
    ensure(mesh.getReferenceCount() === refsBefore, "ptrcall temporary Ref leaked");
    checks.push("nativeRefIdentityAndBalance");
    let copy = mesh.duplicate(false);
    ensure(copy !== null && copy !== mesh && copy.getReferenceCount() === 1,
      "new Ref return must leave exactly one wrapper reference");
    copy = null;
    ensure(node.__godottsxCallById(bindingPlanMethodIds["Node.get_child_count"]) === node.getChildCount(),
      "numeric ID int/default route diverged");
    const numericPosition = node.__godottsxCallById(bindingPlanMethodIds["Node3D.get_position"]);
    ensure(numericPosition.x === 7 && numericPosition.y === 8 && numericPosition.z === 9,
      "numeric ID native value route diverged");
    ensure(bindingPlanState.child.__godottsxCallById(bindingPlanMethodIds["Node.get_parent"]) === node,
      "numeric ID Object identity route diverged");
    let numericCopy = mesh.__godottsxCallById(bindingPlanMethodIds["Resource.duplicate"], false);
    ensure(numericCopy !== null && numericCopy !== mesh && numericCopy.getReferenceCount() === 1,
      "numeric ID Ref return guard diverged");
    numericCopy = null;
    checks.push("numericIdSameNativePlan");
    meshNode.free();
    mesh = null;
    checks.push("nativeRefOwnership");
    for (const mode of [0, 1, 2, 3, 4]) {
      node.setProcessMode2(mode);
      ensure(node.getProcessMode2() === mode, "legal enum value changed");
    }
    checks.push("nativeEnumValueRange");
    const maxOrder = [];
    const maxArgs = Array.from({ length: 16 }, (_, index) => ({
      __godotType: "Vector3", get x() { maxOrder.push(index); return index; }, y: 0, z: 0,
    }));
    expectError("maxArityConvertedInOrder", () => node.setPosition2(...maxArgs), "JSB_METHOD_NOT_BOUND");
    ensure(maxOrder.join(",") === Array.from({ length: 16 }, (_, i) => i).join(","),
      "all sixteen supplied arguments must be classified before arity rejection");
    const partialOrder = [];
    const partial = [0, 1, 2].map(index => ({
      __godotType: "Vector3", get x() {
        partialOrder.push(index);
        if (index === 1) throw new Error("storage-conversion-stop");
        return index;
      }, y: 0, z: 0,
    }));
    expectError("partialConversionThrows", () => node.setPosition2(...partial), "storage-conversion-stop");
    ensure(partialOrder.join(",") === "0,1", "conversion failure must stop later getters: " + partialOrder.join(","));
    const tagOrder = [];
    expectError("tagThrowAbortsShapeProbing", () => node.setPosition2({
      get __godotType() { tagOrder.push("tag"); throw new Error("storage-tag-stop"); },
      get x() { tagOrder.push("x"); return 1; }, y: 2, z: 3,
    }), "storage-tag-stop");
    ensure(tagOrder.join(",") === "tag", "tag failure continued into shape getters");
    const colorOrder = [];
    expectError("colorThrowAbortsShapeProbing", () => node.setPosition2({
      get x() { colorOrder.push("x"); return undefined; },
      get r() { colorOrder.push("r"); throw new Error("storage-color-stop"); },
    }), "storage-color-stop");
    ensure(colorOrder.join(",") === "x,r", "Color failure continued into Vector2/Variant");
    const lateOrder = [];
    expectError("wrongTypeReadsLaterGetter", () => node.rotate(false, {
      __godotType: "Vector3", get x() { lateOrder.push("late"); return 1; }, y: 2, z: 3,
    }), "JSB_TYPE_MISMATCH");
    ensure(lateOrder.join(",") === "late", "type rejection skipped later snapshot getter");
    const unsafeOrder = [];
    expectError("unsafeNumberStopsBeforeLaterGetter", () => node.rotate(9007199254740992, {
      __godotType: "Vector3", get x() { unsafeOrder.push("late"); return 1; }, y: 2, z: 3,
    }), "JSB_TYPE_MISMATCH");
    ensure(unsafeOrder.length === 0, "unsafe Number snapshot failure was deferred");
    return { ok: true, checks, freeGetterCount, argumentGetterCount, lazyGetterCount };
  } catch (error) {
    return { ok: false, checks, error: String(error && error.message ? error.message : error) };
  }
}
`;
}

function createV8BindingPlanFixture() {
  return String.raw`
var binding_plan_phases: Dictionary = {}

func _binding_plan_snapshot(runtime: GodotTSXRuntime) -> Dictionary:
  var health: Dictionary = runtime.get_runtime_health()
  var source: Dictionary = runtime.get_methodbind_ptrcall_report()
  var registry: Dictionary = {}
  for key in ["bindingPlanBuildCount", "bindingPlanDispatchCount", "legacyCachedAdapterCallCount", "generatedMethodDispatchCount", "nativeSlotDispatchCount", "nativeSlotSpeedDispatchCount", "nativeSlotArgumentStorageCount", "nativeSlotNumericFrameDispatchCount", "nativeSlotPlanCount", "nativeSlotResolvedPlanCount", "nativeSlotRejectedPlanCount", "nativeSlotValueBytes", "nativeSlotReturnBytes", "nativeSlotMethodSpecBytes", "nativeSlotBoundPlanLogicalBytes"]:
    if source.has(key):
      registry[key] = source[key]
  for key in ["v8NativeFullCallbackCount", "v8DirectZeroArgScalarDispatchCount", "v8DirectSingleScalarArgVoidDispatchCount", "v8DirectRequiredObjectDispatchCount", "v8DirectConstructorDispatchCount", "v8NativeCompatibilityDecodeCount", "v8NativeHostPtrcallCount", "v8StringInputDirectCount", "v8StringInputLegacyCount"]:
    if source.has(key):
      registry[key] = source[key]
  return {
    "arena": health.get("quickjs", {}).get("typedObjectArena", {}),
    "registry": registry,
    "engineTypedHost": health.get("engineTypedHost", {}),
  }

func _binding_plan_call(runtime: GodotTSXRuntime, phase: String) -> Dictionary:
  var result: Dictionary = runtime.call_ts_instance("binding-plan.%s" % phase, {})
  if result.get("ok", false) != true:
    failures.append("binding-plan.%s" % phase)
  return result

func _run_binding_plan(runtime: GodotTSXRuntime) -> Dictionary:
  binding_plan_phases["setup"] = _binding_plan_call(runtime, "setup")
  if binding_plan_phases["setup"].get("ok", false) == true:
    binding_plan_phases["warm"] = _binding_plan_call(runtime, "warm")
    if binding_plan_phases["warm"].get("ok", false) == true:
      var direct_before := _binding_plan_snapshot(runtime)
      var direct_result := _binding_plan_call(runtime, "direct-object")
      var direct_after := _binding_plan_snapshot(runtime)
      binding_plan_phases["direct-object"] = {"before": direct_before, "after": direct_after, "result": direct_result}
      if direct_result.get("ok", false) == true:
        for phase in ["ordinary", "identity", "create-free", "rejected", "trusted-boundary", "string-input"]:
          var before := _binding_plan_snapshot(runtime)
          var result := _binding_plan_call(runtime, phase)
          var after := _binding_plan_snapshot(runtime)
          binding_plan_phases[phase] = {"before": before, "after": after, "result": result}
          if result.get("ok", false) != true:
            break
      if failures.is_empty():
        binding_plan_phases["semantics"] = _binding_plan_call(runtime, "semantics")
  binding_plan_phases["cleanup"] = _binding_plan_call(runtime, "cleanup")
  var checks: Array = binding_plan_phases.get("rejected", {}).get("result", {}).get("checks", [])
  checks = checks + binding_plan_phases.get("semantics", {}).get("checks", [])
  return {
    "ok": failures.is_empty(),
    "checks": checks,
    "jsCallCount": binding_plan_phases.get("ordinary", {}).get("result", {}).get("jsCallCount", 0) + binding_plan_phases.get("identity", {}).get("result", {}).get("jsCallCount", 0),
  }
`;
}

function assertV8BindingPlanReport(report, runtimeVariant, bindingProfile = "compact", directEngineCalls = false) {
  assert.equal(typeof directEngineCalls, "boolean");
  assert.ok(!directEngineCalls || bindingProfile === "speed",
    "direct engine calls require the speed binding profile");
  const phases = report.bindingPlanPhases;
  assert.ok(phases && typeof phases === "object", "缺少实际执行的 bindingPlanPhases。");
  assert.deepEqual(report.healthCheck.checks, BINDING_PLAN_CHECKS);
  for (const phase of ["setup", "warm", "semantics", "cleanup"]) {
    assert.equal(phases[phase]?.ok, true, `${phase} 未完成。`);
  }
  assert.equal(phases.warm.iterations, BINDING_PLAN_WARM_ITERATIONS);
  const delta = (phase, group, key) => {
    for (const side of ["before", "after"]) {
      const snapshot = phases[phase]?.[side]?.[group];
      assert.ok(snapshot && Object.hasOwn(snapshot, key), `${phase}.${side}.${group}.${key} 缺失，不能解释为零。`);
      assert.ok(Number.isSafeInteger(Number(snapshot[key])) && Number(snapshot[key]) >= 0,
        `${phase}.${side}.${group}.${key} 不是有效计数。`);
    }
    return Number(phases[phase].after[group][key]) - Number(phases[phase].before[group][key]);
  };
  for (const [phase, expectedCalls] of [["ordinary", BINDING_PLAN_ITERATIONS * 8], ["identity", BINDING_PLAN_ITERATIONS * 2]]) {
    assert.equal(phases[phase]?.result?.ok, true);
    assert.equal(phases[phase].result.jsCallCount, expectedCalls);
    const zeroArgScalarCalls = bindingProfile === "speed" && phase === "ordinary"
      ? Number(phases[phase].result.zeroArgScalarCalls || 0)
      : 0;
    const singleScalarArgVoidCandidates = bindingProfile === "speed" && phase === "ordinary"
      ? Number(phases[phase].result.singleScalarArgVoidCalls || 0)
      : 0;
    const hostSuccessCounterEnabled = phases[phase].after.engineTypedHost.callSuccessCounterEnabled !== false;
    // The zero-argument scalar specialization is shared by both profiles. In
    // the default profile its generated thunk still crosses the Engine Typed
    // Host; only the explicit direct profile also specializes the one-scalar
    // void family and bypasses Host for both generated scalar families.
    const zeroArgBorrowedObjectCalls =
      bindingProfile === "speed" && phase === "identity"
        ? BINDING_PLAN_ITERATIONS
        : 0;
    const generatedDirectCalls = bindingProfile === "speed"
      ? (directEngineCalls
        ? zeroArgScalarCalls + singleScalarArgVoidCandidates
        : zeroArgScalarCalls) + zeroArgBorrowedObjectCalls
      : 0;
    const genericNativeCalls = expectedCalls - generatedDirectCalls;
    const expectedHostCalls = directEngineCalls && bindingProfile === "speed"
      ? genericNativeCalls
      : expectedCalls;
    if (hostSuccessCounterEnabled) {
      assert.equal(delta(phase, "engineTypedHost", "callSuccessCount"), expectedHostCalls,
        directEngineCalls && bindingProfile === "speed"
          ? `${phase} 的 zero-arg scalar 必须绕过 Host，其余 generic 调用恰好调用一次 Host。`
          : `${phase} 必须每次恰好调用一次 Host。`);
    } else {
      assert.equal(phases[phase].after.engineTypedHost.callSuccessCount, 0,
        "release 禁用 Host success counter；0 不能解释为没有调用。");
    }
    assert.equal(delta(phase, "engineTypedHost", "callRejectCount"), 0);
    assert.equal(delta(phase, "engineTypedHost", "resolveSuccessCount"), 0, "预热后不得再发现 native 方法。");
    assert.equal(delta(phase, "engineTypedHost", "resolveRejectCount"), 0);
    assert.equal(delta(phase, "arena", "nodeStateQueryCount"),
      bindingProfile === "speed" ? 8 : expectedCalls + 8,
      "speed 普通调用不查询 Node ownership state；GC/free/safepoint 固定查询仍保留，compact 维持旧路径。");
    assert.equal(delta(phase, "arena", "nodeStateQueryFailureCount"), 0);
    if (runtimeVariant === "test-probes") {
      assert.equal(
        delta(phase, "registry", "v8DirectZeroArgScalarDispatchCount"),
        bindingProfile === "speed" ? zeroArgScalarCalls : 0,
        "speed zero-argument scalar calls must use the generated scalar callback in both profiles.",
      );
      assert.equal(
        delta(phase, "registry", "v8DirectSingleScalarArgVoidDispatchCount"),
        directEngineCalls && bindingProfile === "speed" ? singleScalarArgVoidCandidates : 0,
        "single scalar-argument void calls must use the generated direct callback route only in the direct profile.",
      );
      assert.equal(
        delta(phase, "registry", "generatedMethodDispatchCount") -
          delta(phase, "registry", "nativeSlotDispatchCount"),
        generatedDirectCalls,
        "The generated-dispatch minus native-slot delta must equal the generated direct route count.",
      );
      assert.equal(delta(phase, "registry", "v8NativeFullCallbackCount"), bindingProfile === "speed" ? genericNativeCalls : 0,
        "Must measure actual generic native callback entries separately from direct scalar callbacks.");
      assert.equal(delta(phase, "registry", "v8NativeHostPtrcallCount"), genericNativeCalls,
        directEngineCalls
          ? "direct-profile scalar calls bypass Host; remaining speed calls hit it once."
          : "default speed scalar and generic calls must each hit the shared Host boundary once.");
      assert.equal(delta(phase, "registry", "v8NativeCompatibilityDecodeCount"),
        BINDING_PLAN_ITERATIONS * (phase === "ordinary" ? (bindingProfile === "speed" ? 1 : 3) : (bindingProfile === "speed" ? 0 : 1)),
        "Direct scalar/StringName inputs and absent defaults avoid compatibility snapshots; the Vector3 compatibility snapshot remains.");
      assert.equal(delta(phase, "registry", "nativeSlotSpeedDispatchCount"), bindingProfile === "speed" ? genericNativeCalls : 0,
        "实际专用执行次数必须与所选构建模式对应，不能把 compact 结果标记为 speed。");
      assert.equal(delta(phase, "registry", "bindingPlanDispatchCount"), expectedCalls);
      assert.equal(delta(phase, "registry", "nativeSlotDispatchCount"), genericNativeCalls,
        "默认 speed 的方法必须执行共享 native-slot；只有 direct profile 的纯标量方法走生成的 direct callback。");
      assert.equal(delta(phase, "registry", "nativeSlotArgumentStorageCount"),
        BINDING_PLAN_ITERATIONS * (phase === "ordinary"
          ? (bindingProfile === "speed"
          ? (directEngineCalls ? 2 : 3)
            : 4)
          : 2),
        "实际 generic native 参数 span 必须按各签名包含默认槽，不能每调用固定 16 槽。");
      assert.equal(delta(phase, "registry", "nativeSlotNumericFrameDispatchCount"), 0,
        "普通方法不能经过 dense 数字ID兼容适配器。");
      assert.equal(delta(phase, "registry", "bindingPlanBuildCount"), 0);
      assert.equal(delta(phase, "registry", "legacyCachedAdapterCallCount"), 0);
      assert.equal(delta(phase, "arena", "fastApiMethodCallCount"), 0);
      assert.equal(delta(phase, "arena", "recordContextValidationCount"), bindingProfile === "speed" ? 0 : expectedCalls,
        "speed 复用本次 callback 上下文，receiver membership/generation 仍保留；compact 维持原一次上下文校验。");
      if (bindingProfile === "speed" && !directEngineCalls) {
        const expectedPinReuseCalls = phase === "ordinary"
          ? BINDING_PLAN_ITERATIONS * 4
          : BINDING_PLAN_ITERATIONS - 2;
        const expectedCanonicalResolves = expectedCalls - expectedPinReuseCalls;
        assert.equal(
          delta(phase, "arena", "receiverTurnPinAdmissionReuseCount"),
          expectedPinReuseCalls,
          "speed test-probes 必须暴露并精确匹配已验证 turn-pin 复用准入次数。",
        );
        assert.equal(
          delta(phase, "arena", "receiverResolveCount"),
          expectedCanonicalResolves,
          "每个普通 receiver 恰好执行一次 canonical 准入或已验证 turn-pin 复用准入，不得跳过或重复准入。",
        );
        const expectedPins = phase === "identity" ? 2 : 1;
        assert.equal(delta(phase, "arena", "receiverTurnPinAcquireCount"), expectedPins,
          "一次准入仍须保留原turn pin，不能退化为每调用重新保活。");
        assert.equal(delta(phase, "arena", "receiverTurnPinReleaseCount"), expectedPins,
          "本JS turn的所有pin在结束时释放，不能泄漏为永久保活。");
      }
      const expectedCallbackContextValidations = phase === "ordinary"
        ? BINDING_PLAN_ITERATIONS * (bindingProfile === "speed" ? 6 : 9)
        : BINDING_PLAN_ITERATIONS * 2;
      assert.equal(delta(phase, "arena", "callbackContextValidationCount"),
        expectedCallbackContextValidations,
        "零参标量生成 callback 省略 callback-data 校验；其余潜在重入边界仍保留 callback 校验。");
      assert.equal(delta(phase, "arena", "nodeTokenValidationCount"), expectedCalls);
      assert.equal(delta(phase, "arena", "nodeTokenAddressLookupCount"), bindingProfile === "speed" ? 0 : expectedCalls);
      assert.equal(delta(phase, "arena", "nodePostCallKnownAddressCount"), 0,
        "普通调用 post-call 只保留 generation/ABA liveness proof，不执行 ownership state query。");
    } else {
      assert.equal(
        Object.hasOwn(phases[phase].after.arena, "receiverTurnPinAdmissionReuseCount"),
        false,
        "release 不得暴露 turn-pin 复用准入探针计数。",
      );
    }
  }
  assert.equal(phases.rejected?.result?.ok, true);
  assert.equal(phases["direct-object"]?.result?.ok, true);
  assert.equal(phases["direct-object"]?.result?.directObjectCalls, 2);
  if (runtimeVariant === "test-probes") {
    // The generated required-Object thunk is Host-backed in the commercial
    // speed profile, including the default (non-direct) build.  The direct
    // profile uses the same bounded token admission but its generated thunk
    // takes the native wrapper fallback, so only compact/generic fallback
    // increments the generic native Host probe.
    const directObjectCalls = bindingProfile === "speed" ? 2 : 0;
    const expectedGenericHostObjectCalls = bindingProfile === "speed" ? 0 : 2;
    const expectedEngineHostObjectCalls = directEngineCalls && bindingProfile === "speed" ? 0 : 2;
    assert.equal(
      delta("direct-object", "registry", "v8DirectRequiredObjectDispatchCount"),
      directObjectCalls,
      "required-Object calls must use the generated bounded thunk in both speed profiles.",
    );
    assert.equal(
      delta("direct-object", "registry", "v8NativeHostPtrcallCount"),
      expectedGenericHostObjectCalls,
      "the generic native Host probe must only count the fallback route.",
    );
    const hostSuccessCounterEnabled = phases["direct-object"].after.engineTypedHost.callSuccessCounterEnabled !== false;
    if (hostSuccessCounterEnabled) {
      assert.equal(
        delta("direct-object", "engineTypedHost", "callSuccessCount"),
        expectedEngineHostObjectCalls,
      );
    }
    assert.equal(
      delta("direct-object", "registry", "bindingPlanDispatchCount"),
      2,
      "each required-Object call must record one completed binding-plan dispatch.",
    );
  }
  assert.equal(phases["create-free"]?.result?.ok, true);
  assert.equal(phases["create-free"].result.iterations, BINDING_PLAN_ITERATIONS);
  for (const key of ["activeRecordCount", "engineObjectHostLiveBindingCount", "identityMapEntryCount"]) {
    assert.equal(delta("create-free", "arena", key), 0, "创建/销毁必须回到原活动集。");
  }
  if (runtimeVariant === "test-probes") {
    assert.equal(
      delta("create-free", "registry", "v8DirectConstructorDispatchCount"),
      directEngineCalls && bindingProfile === "speed" ? BINDING_PLAN_ITERATIONS : 0,
      "fresh generated constructors must bypass construct_attached only in the direct profile.",
    );
    assert.equal(delta("create-free", "arena", "allocationContextValidationCount"), BINDING_PLAN_ITERATIONS);
    assert.equal(delta("create-free", "arena", "callbackContextValidationCount"), BINDING_PLAN_ITERATIONS);
    for (const key of ["identityMapEraseAttemptCount", "identityMapEraseCount", "identityMapNativeFreeEraseCount"]) {
      assert.equal(delta("create-free", "arena", key), BINDING_PLAN_ITERATIONS,
        `${key}: each native free must revoke identity once, without another map lookup after confirmation.`);
    }
    assert.equal(delta("create-free", "arena", "identityMapNativeFreeCallbackCount"), BINDING_PLAN_ITERATIONS);
    assert.equal(delta("create-free", "arena", "identityMapDirectProofCount"), BINDING_PLAN_ITERATIONS);
    assert.equal(delta("create-free", "arena", "identityMapDetachInactiveAttemptCount"), 0);
    assert.equal(delta("create-free", "arena", "identityMapRawFallbackAttemptCount"), 0);
  } else {
    assert.equal(Object.hasOwn(phases["create-free"].after.arena, "identityMapEraseAttemptCount"), false,
      "release must not include identity erase attempt probes");
  }
  assert.deepEqual(phases.rejected.result.conversionOrder, ["first", "second"]);
  const reentry = phases["trusted-boundary"];
  assert.equal(reentry.result.ok, true);
  assert.equal(reentry.result.callbacks, 1);
  assert.equal(reentry.result.createdDuringHost, 600);
  assert.equal(reentry.result.receiverPreserved, true);
  assert.ok(delta("trusted-boundary", "arena", "pageCount") > 0, "must execute real arena growth while inside the Host call");
  if (runtimeVariant === "test-probes" && bindingProfile === "speed")
    assert.equal(delta("trusted-boundary", "arena", "nodePostCallKnownAddressCount"), 0,
      "ordinary callback completion no longer queries ownership state; trusted reentry keeps liveness proof only");
  const strings = phases["string-input"].result;
  assert.equal(strings.ok, true);
  assert.equal(strings.cases, 27);
  assert.equal(strings.eligibleCases, 12);
  assert.equal(strings.inputsPerCase, 7);
  for (const key of ["methodCases", "dictionaryCases", "packedCases"]) assert.equal(strings[key], 27);
  assert.equal(strings.timingCollected, false);
  if (runtimeVariant === "test-probes") {
    assert.equal(delta("string-input", "registry", "v8StringInputDirectCount"), bindingProfile === "speed" ? 84 : 0);
    assert.equal(delta("string-input", "registry", "v8StringInputLegacyCount"), bindingProfile === "speed" ? 105 : 189);
  } else {
    for (const key of ["v8StringInputDirectCount", "v8StringInputLegacyCount"])
      assert.equal(Object.hasOwn(phases["string-input"].after.registry, key), false, "release must not carry probe counters");
  }
  const rejectedHostSuccessCounterEnabled = phases.rejected.after.engineTypedHost.callSuccessCounterEnabled !== false;
  if (rejectedHostSuccessCounterEnabled)
    assert.equal(delta("rejected", "engineTypedHost", "callSuccessCount"), 0, "非法参数/arity 不得调用 native。");
  else
    assert.equal(phases.rejected.after.engineTypedHost.callSuccessCount, 0,
      "release 禁用 Host success counter；非法参数仍由语义检查拒绝。");
  assert.equal(delta("rejected", "engineTypedHost", "callRejectCount"), 0, "转换错误必须在 Host 前拒绝。");
  if (runtimeVariant === "test-probes") assert.equal(delta("rejected", "registry", "v8NativeHostPtrcallCount"), 0);
  assert.equal(phases.identity.result.identitySame, true);
  for (const key of ["wrapperBindCount", "recordAllocationCount", "identityMapEntryCount"]) {
    assert.equal(delta("identity", "arena", key), 0, `命中阶段 ${key} 必须不增长。`);
  }
  if (runtimeVariant === "test-probes") {
    for (const key of ["identityMapLookupCount", "identityMapHitCount"]) {
      assert.equal(delta("identity", "arena", key), BINDING_PLAN_ITERATIONS * 2);
    }
    assert.equal(delta("identity", "arena", "identityMapAddressLookupCount"), bindingProfile === "speed" ? 0 : BINDING_PLAN_ITERATIONS * 2);
    assert.equal(delta("identity", "arena", "identityMapKnownAddressCount"), bindingProfile === "speed" ? BINDING_PLAN_ITERATIONS * 2 : 0);
    for (const key of ["identityMapMissCount", "identityMapRejectedEntryCount", "identityColdHostLookupCount",
      "identityMapPublishCount", "identityMapEraseCount", "identityMapNativeFreeEraseCount"]) {
      assert.equal(delta("identity", "arena", key), 0);
    }
  }
  for (const key of ["activeRecordCount", "pendingNativeDestroyCount", "pendingGcReleaseCount",
    "pendingRefTransitionCount", "engineObjectHostLiveBindingCount", "identityMapEntryCount"]) {
    assert.ok(Object.hasOwn(report.teardown, key), `teardown.${key} 缺失。`);
    assert.equal(Number(report.teardown[key]), 0, `teardown.${key}`);
  }
  assert.equal(report.restartInitialized, true);
  assert.equal(Number(report.restart.activeRecordCount), Number(report.before.activeRecordCount));
  assert.equal(Number(report.restart.engineObjectHostLiveBindingCount), 0);
  assert.equal(Number(report.restart.identityMapEntryCount), 0);
  assert.notEqual(report.restart.runtimeId, report.before.runtimeId);
}

module.exports = {
  BINDING_PLAN_ITERATIONS,
  BINDING_PLAN_CHECKS,
  createV8BindingPlanSource,
  createV8BindingPlanFixture,
  assertV8BindingPlanReport,
};
