#!/usr/bin/env node
"use strict";

// Windows release 的有界 ETW 成本定位，不是 canonical、补样或速度比较。
// 不插入每调用时钟；ETL 含系统 CPU 事件，分析只选择本诊断 PID。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { assertNativeRuntimeArtifactFresh, createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const cli = process.argv.slice(2);
assert.ok(cli.every(arg => /^--case=(scalar|identity|values|lifecycle|explicit-free|parent-destroy|property|signal|pipeline|value-lifetime|pin-saturation|pin-saturated-churn)$/.test(arg) || arg === "--no-etw"));
assert.equal(new Set(cli.map(arg => arg.split("=")[0])).size, cli.length);
const cases = cli.find(arg => arg.startsWith("--case="))?.slice(7);
const useEtw = !cli.includes("--no-etw");
// ETW attribution can otherwise include the parent process's file-polling
// tail after `native_cost_done`. Keep this opt-in so historical diagnostics
// retain their teardown contract while source-first investigations can bound
// the profile to the workload process exit.
const tightEtw = useEtw && process.env.GODOTTSX_NATIVE_COST_TIGHT_ETW === "1";
// Allow an explicitly selected, provenance-validated diagnostic artifact. The
// default remains the demo copy so existing callers keep their behavior; the
// override lets source-first investigations use an isolated generated speed
// DLL without overwriting a user's dirty demo binary.
const runtime = path.resolve(
  root,
  process.env.GODOTTSX_NATIVE_COST_RUNTIME ||
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
);
const bindingProfile = process.env.GODOTTSX_NATIVE_COST_BINDING_PROFILE || "compact";
assert.ok(bindingProfile === "compact" || bindingProfile === "speed");
const testProbes = process.env.GODOTTSX_NATIVE_COST_TEST_PROBES === "1";
const directEngineCalls = process.env.GODOTTSX_NATIVE_COST_DIRECT_ENGINE_CALLS === "1";
assert.ok(!directEngineCalls || bindingProfile === "speed");
const valueFast = process.env.GODOTTSX_NATIVE_COST_VALUE_FAST === "1";
assert.ok(!valueFast || (bindingProfile === "speed" && !testProbes));
const timingEnabled = process.env.GODOTTSX_NATIVE_COST_TIMING === "1";
assert.ok(cases !== "value-lifetime" || (!useEtw && !timingEnabled),
  "value-lifetime is exclusively a bounded non-timing correctness diagnostic");
assert.ok(!cases?.startsWith("pin-saturat") || (!useEtw && !timingEnabled && testProbes && bindingProfile === "speed"),
  "pin saturation cases require speed test-probes, no ETW and no timing");
const timedIterations = Number(process.env.GODOTTSX_NATIVE_COST_TIMED_ITERATIONS || "100000");
assert.ok(!timingEnabled || (Number.isSafeInteger(timedIterations) && timedIterations > 0));
const propertyMode = process.env.GODOTTSX_NATIVE_COST_PROPERTY_MODE || "full";
assert.ok(["setter", "getter", "getter-length", "full"].includes(propertyMode));
const signalMode = process.env.GODOTTSX_NATIVE_COST_SIGNAL_MODE || "full";
assert.ok(["connect-free", "connect-disconnect", "full", "baseline", "callable-wrapper", "typed"].includes(signalMode));
const pipelinePhase = process.env.GODOTTSX_NATIVE_COST_PIPELINE_PHASE || "full";
assert.ok(["array", "dictionary", "property", "packed-byte", "packed-string", "packed-vector3", "packed-color", "full"].includes(pipelinePhase));
const pipelineDisposeTyped = process.env.GODOTTSX_NATIVE_COST_PIPELINE_DISPOSE !== "0";
const host = path.resolve(
  root,
  process.env.GODOTTSX_NATIVE_COST_HOST ||
    ".tools/godot-4.6.2-src/bin/godot.windows.editor.x86_64.exe",
);
const xperf = "C:/Program Files (x86)/Windows Kits/10/Windows Performance Toolkit/xperf.exe";
const runRoot = path.join(root, ".generated-checks/windows-v8-native-cost", `${Date.now()}-${process.pid}`);
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const runtimeSha256 = sha(runtime), hostSha256 = sha(host);
const freshness = assertNativeRuntimeArtifactFresh({ root, artifactPath: runtime,
  artifactLabel: `windows-release-v8-${bindingProfile}${valueFast ? "-value-fast" : ""}${directEngineCalls ? "-direct" : ""}`, requireProvenance: true,
  expectedBuild: createWindowsV8BuildDescriptor({ testProbes, bindingProfile, directEngineCalls, valueFast }),
  buildInputPaths: windowsV8RuntimeBuildInputPaths(root) });
assert.equal(freshness.fresh, true);
const sdkRoot = path.join(root, "godot-js-bridge-demo/native-js/basketball");
const sdkModules = ["godottsx/generated/godot.typed.generated.js", "godottsx/generated/godot.typed.ids.js",
  "godottsx/generated/godot.full.generated.js", "godottsx/generated/godot.full.ids.js", "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js", "godottsx/godot-runtime-context.js", "godottsx/godot-native-containers.js",
  "godottsx/godot-variant-types.js"];
const counts = { scalar: 8000000, identity: 4000000, values: 300000, lifecycle: 100000, "explicit-free": 100000, "parent-destroy": 100000, property: 100000, signal: 100000, pipeline: 600, "value-lifetime": 1024, "pin-saturation": 1024, "pin-saturated-churn": 1024 };
fs.mkdirSync(runRoot, { recursive: true });
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}
function entrySource(kind, iterations, collectTiming) {
  return `"use strict";
const ctx = require("./godottsx/godot-runtime-context.js");
const api = require("./godottsx/godot-typed-api.js");
const sdk = require("./godottsx/generated/godot.typed.generated.js");
require("./godottsx/generated/godot.full.generated.js");
require("./godottsx/godot-native-containers.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
let parent, child, propertyOwner, propertySource, signalCallback, signalCallable, signalCount = 0;
let pipelineArrays, pipelineDictionaries, pipelinePacked, pipelinePackedKinds, pipelineTypedOwner, pipelineTypedSource;
let heldArray, heldDictionary, heldPacked, retiredValues, gcPressureChecksum = 0;
let saturationNodes;
const vector = new api.Vector3(1, 2, 3);
const propertyMode = ${JSON.stringify(propertyMode)};
const signalMode = ${JSON.stringify(signalMode)};
const pipelinePhase = ${JSON.stringify(pipelinePhase)};
const pipelineDisposeTyped = ${JSON.stringify(pipelineDisposeTyped)};
const { CallableVariant } = require("./godottsx/godot-variant-types.js");
function ensure(value) { if (!value) throw new Error("native-cost semantic mismatch"); }
function expectCode(fn, code) {
  let caught;
  try { fn(); } catch (error) { caught = String(error.code || error.errorCode || error); }
  ensure(caught && caught.includes(code));
}
function profileValueLifetime(count) {
  let rejected = 0;
  for (let i = 0; i < count; ++i) {
    const array = new sdk.GodotArray(); array.push(i);
    const dictionary = new sdk.GodotDictionary(); dictionary.set("value", i);
    const packed = new sdk.PackedByteArray(); packed.push(i & 255);
    ensure(Number(array.get(0)) === i && Number(dictionary.get("value")) === i);
    expectCode(() => array.push.call(dictionary, 1), "JSB_TYPE_MISMATCH");
    expectCode(() => array.push.call({}, 1), "JSB_TYPE_MISMATCH");
    for (const value of [array, dictionary, packed]) {
      for (const key of Reflect.ownKeys(value)) {
        ensure(!(value[key] instanceof ArrayBuffer));
      }
      value.dispose();
      expectCode(() => value.dispose(), "JSB_OBJECT_DISPOSED");
    }
    retiredValues.push(array, dictionary, packed);
    expectCode(() => array.get(0), "JSB_OBJECT_DISPOSED");
    expectCode(() => dictionary.get("value"), "JSB_OBJECT_DISPOSED");
    expectCode(() => packed.get(0), "JSB_OBJECT_DISPOSED");
    rejected += 8;
    // These active values are deliberately left to V8, unlike the retained
    // disposed wrappers above. No expose-gc or Runtime/Host protocol seam.
    const orphanArray = new sdk.GodotArray(); orphanArray.push(i);
    const orphanDictionary = new sdk.GodotDictionary(); orphanDictionary.set("value", i);
    const orphanPacked = new sdk.PackedByteArray(); orphanPacked.push(i & 255);
  }
  // Bounded allocation pressure, not an assumption that GC happened. The
  // arena release deltas and final teardown provide the actual evidence.
  for (let batch = 0; batch < 16; ++batch) {
    const garbage = Array.from({ length: 16384 }, (_, index) => ({ index, batch }));
    gcPressureChecksum += garbage[(batch * 127) & 16383].index;
  }
  ensure(Number(heldArray.get(0)) === 17);
  ensure(Number(heldDictionary.get("value")) === 19);
  ensure(Number(heldPacked.get(0)) === 23);
  for (const value of retiredValues) expectCode(() => value.dispose(), "JSB_OBJECT_DISPOSED");
  return { ok: true, explicitValues: count * 3, activeGcValues: count * 3,
    retainedDisposedValues: retiredValues.length, rejected,
    pressureObjects: 16 * 16384, gcPressureChecksum,
    livePayloadPreserved: true, tombstonesStable: true, publicBackingStoreHidden: true };
}
function verifyValueLifetime() {
  ensure(Number(heldArray.get(0)) === 17);
  ensure(Number(heldDictionary.get("value")) === 19);
  ensure(Number(heldPacked.get(0)) === 23);
  const heldCallable = heldArray.get(1);
  // make_v8_callable_value returns the original JS Function for a
  // V8JsFunctionCallable; requiring a native wrapper here was a fixture bug.
  if (typeof heldCallable !== "function" || heldCallable() !== 31) throw new Error("held JS Callable did not survive GC");
  const heldResource = heldDictionary.get("resource");
  const resourceClass = heldResource && heldResource.getClass();
  const resourceIsShader = heldResource && heldResource.isClass("Shader");
  if (resourceIsShader !== true) throw new Error("held Ref is not Shader: " + JSON.stringify({ resourceClass, resourceIsShader, type: typeof heldResource }));
  // Run after the public host GC/safepoint, when released slots can actually
  // be reused. The retained old wrappers must remain tombstones afterwards.
  for (let i = 0; i < 1024; ++i) {
    const fresh = new sdk.PackedByteArray(); fresh.push(i & 255);
    ensure(Number(fresh.get(0)) === (i & 255)); fresh.dispose();
  }
  for (const value of retiredValues) expectCode(() => value.dispose(), "JSB_OBJECT_DISPOSED");
  return { ok: true, livePayloadPreservedAfterGc: true,
    tombstonesStableAfterReuse: true, retainedDisposedValues: retiredValues.length,
    callablePayloadPreserved: true, refPayloadPreserved: true };
}
function profileScalar(count) {
  let sum = 0;
  for (let i = 0; i < count; ++i) {
    const node = (i & 1) === 0 ? parent : child;
    sum += Number(node.getChildCount());
    ensure(node.isInsideTree() === false);
    const enabled = (i & 1) === 0;
    node.setProcess(enabled);
    ensure(node.isProcessing() === enabled);
  }
  ensure(sum === Math.ceil(count / 2));
  return { ok: true, calls: count * 4, sum };
}
function profileIdentity(count) {
  for (let i = 0; i < count; ++i) {
    ensure(parent.getChild(0) === child);
    ensure(child.getParent() === parent);
  }
  return { ok: true, calls: count * 2, identitySame: true };
}
function profileValues(count) {
  for (let i = 0; i < count; ++i) {
    parent.setPosition2(vector);
    const value = parent.getPosition2();
    ensure(value.x === 1 && value.y === 2 && value.z === 3);
    const name = (i & 1) === 0 ? "CostEven" : "CostOdd";
    parent.setName2(name);
    ensure(parent.getName2() === name);
  }
  return { ok: true, calls: count * 4 };
}
function profileLifecycle(count) {
  for (let i = 0; i < count; ++i) {
    const node = new sdk.Node3D();
    parent.addChild(node);
    parent.removeChild(node);
    node.free();
  }
  return { ok: true, calls: count };
}
function profileExplicitFree(count) {
  for (let i = 0; i < count; ++i) { const node = new sdk.Node3D(); node.free(); }
  return { ok: true, calls: count };
}
function profileParentDestroy(count) {
  for (let i = 0; i < count; ++i) { const owner = new sdk.Node3D(); const child = new sdk.Node3D(); owner.addChild(child); owner.free(); }
  return { ok: true, calls: count };
}
function profilePinSaturation(count) {
  // All targets remain reachable and alive for the entire JS turn. No
  // native destruction or recycling can make the bounded pin list useful
  // to scan after it fills. This checks a shared scalar admission path.
  let calls = 0;
  for (let pass = 0; pass < count; ++pass) {
    for (const node of saturationNodes) {
      ensure(node.getChildCount() === 0);
      ensure(node.isInsideTree() === false);
      calls += 2;
    }
  }
  return { ok: true, calls, persistentNodes: saturationNodes.length, nativeTargetsRetained: true };
}
function profilePinSaturatedChurn(count) {
  // Fill admission pins with persistent targets before repeatedly creating
  // and freeing other objects. Non-pinned deaths must not trigger a scan of
  // the unrelated, still-live pin list.
  for (const node of saturationNodes) {
    ensure(node.getChildCount() === 0);
    ensure(node.getParent() === parent);
  }
  for (let i = 0; i < count; ++i) {
    const node = new sdk.Node3D();
    parent.addChild(node);
    ensure(node.getParent() === parent);
    parent.removeChild(node);
    node.free();
  }
  return { ok: true, calls: count, persistentNodes: saturationNodes.length, transientNativeDestroys: count };
}
function profileProperty(count) {
  let checksum = 0;
  for (let i = 0; i < count; ++i) {
    if (propertyMode === "setter" || propertyMode === "full") propertyOwner.connections = propertySource;
    if (propertyMode !== "setter") {
      const typed = propertyOwner.connections;
      if (propertyMode === "getter-length" || propertyMode === "full") {
        checksum += Number(typed.length ?? typed.size());
      }
      if (propertyMode === "full") typed.dispose();
    }
  }
  return { ok: true, calls: count, checksum };
}
function profileSignal(count) {
  let checksum = 0;
  const callbackValue = signalMode === "callable-wrapper" ? signalCallable : signalCallback;
  const typedCallbackId = signalMode === "typed"
    ? api.registerTypedSignalCallback(callbackValue)
    : null;
  try {
    for (let i = 0; i < count; ++i) {
      const node = new sdk.Node3D();
      if (signalMode !== "connect-free" && signalMode !== "connect-disconnect") parent.addChild(node);
      if (signalMode !== "baseline") {
        if (signalMode === "typed") node.connectSignal(5001, typedCallbackId);
        else node.connect("tree_exited", callbackValue);
      }
      if (signalMode === "connect-disconnect") node.disconnect("tree_exited", callbackValue);
      if (signalMode !== "connect-free" && signalMode !== "connect-disconnect") parent.removeChild(node);
      node.free();
      checksum += 1;
    }
  } finally {
    if (typedCallbackId !== null) api.unregisterTypedSignalCallback(typedCallbackId);
  }
  return { ok: true, calls: count, checksum, signalCount };
}
function profilePipeline(rounds) {
  let checksum = 0;
  const doArray = pipelinePhase === "array" || pipelinePhase === "full";
  const doDictionary = pipelinePhase === "dictionary" || pipelinePhase === "full";
  const doProperty = pipelinePhase === "property" || pipelinePhase === "full";
  const packedKind = pipelinePhase.startsWith("packed-") ? pipelinePhase.slice(7) : null;
  const doPacked = packedKind !== null || pipelinePhase === "full";
  for (let round = 0; round < rounds; round += 1) {
    if (doArray) for (let index = 0; index < 256; index += 1) {
      const array = pipelineArrays[index & 255];
      array.clear(); array.push((round + index) & 255);
      array.set(0, Number(array.get(0)) + 1); checksum = (checksum + Number(array.get(0))) | 0;
    }
    if (doDictionary) for (let index = 0; index < 256; index += 1) {
      const dictionary = pipelineDictionaries[index & 255];
      dictionary.set("value", (round + index) & 255);
      dictionary.set("value", Number(dictionary.get("value")) + 1);
      checksum = (checksum + Number(dictionary.get("value"))) | 0; dictionary.erase("value");
    }
    if (doProperty) for (let index = 0; index < 128; index += 1) {
      pipelineTypedOwner.connections = pipelineTypedSource;
      const typed = pipelineTypedOwner.connections;
      if (Number(typed.length) !== 0) throw new Error("pipeline TypedArray mismatch");
      checksum = (checksum + 1) | 0; if (pipelineDisposeTyped) typed.dispose();
    }
    if (doPacked) for (let index = 0; index < 128; index += 1) {
      const packed = pipelinePacked[index];
      const kind = pipelinePackedKinds[index];
      if (packedKind !== null && kind !== packedKind) continue;
      const base = (round + index) & 255;
      packed.clear();
      if (kind === "byte") { packed.push(base); packed.set(0, (Number(packed.get(0)) + 1) & 255); checksum = (checksum + Number(packed.get(0))) | 0; }
      else if (kind === "string") { packed.push("p" + base); packed.set(0, String(packed.get(0)) + "x"); checksum = (checksum + String(packed.get(0)).length) | 0; }
      else if (kind === "vector3") { packed.push(new api.Vector3(base, base + 1, base + 2)); const value = packed.get(0); packed.set(0, new api.Vector3(Number(value.x) + 1, Number(value.y) + 1, Number(value.z) + 1)); checksum = (checksum + Math.round(Number(packed.get(0).x))) | 0; }
      else if (kind === "color") { packed.push(new api.Color(base / 255, 0.25, 0.5, 1)); const value = packed.get(0); packed.set(0, new api.Color(Number(value.r), Number(value.g), Number(value.b), 0.5)); const result = packed.get(0); checksum = (checksum + Math.round(Number(result.r) * 255) + Math.round(Number(result.a) * 2)) | 0; }
    }
  }
  return { ok: true, calls: rounds, checksum };
}
const loop = ${kind === "scalar" ? "profileScalar" : kind === "identity" ? "profileIdentity" : kind === "values" ? "profileValues" : kind === "lifecycle" ? "profileLifecycle" : kind === "explicit-free" ? "profileExplicitFree" : kind === "parent-destroy" ? "profileParentDestroy" : kind === "property" ? "profileProperty" : kind === "pipeline" ? "profilePipeline" : kind === "value-lifetime" ? "profileValueLifetime" : kind === "pin-saturation" ? "profilePinSaturation" : kind === "pin-saturated-churn" ? "profilePinSaturatedChurn" : "profileSignal"};
globalThis.__nativeCostHealth = () => ({ ok: true });
globalThis.__godottsxNativeDispatch = function(event) {
  try {
    if (event.type === "cost.setup") {
      if (${JSON.stringify(kind)} === "pin-saturation" || ${JSON.stringify(kind)} === "pin-saturated-churn") {
        parent = ${kind === "pin-saturated-churn" ? "new sdk.Node3D()" : "null"};
        saturationNodes = Array.from({ length: ${kind === "pin-saturated-churn" ? "256" : "512"} }, () => new sdk.Node3D());
        if (parent) for (const node of saturationNodes) parent.addChild(node);
        return { ok: true, persistentNodes: saturationNodes.length };
      }
      if (${JSON.stringify(kind)} === "value-lifetime") {
        heldArray = new sdk.GodotArray(); heldArray.push(17);
        heldArray.push(() => 31);
        heldDictionary = new sdk.GodotDictionary(); heldDictionary.set("value", 19);
        heldDictionary.set("resource", new sdk.Shader());
        heldPacked = new sdk.PackedByteArray(); heldPacked.push(23);
        retiredValues = [];
        const factories = Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeContainerFactoriesV2").value;
        for (const name of ["NodePath", "RID", "Callable", "Signal", "Array", "Dictionary", "PackedByteArray", "PackedInt32Array", "PackedInt64Array", "PackedFloat32Array", "PackedFloat64Array", "PackedStringArray", "PackedVector2Array", "PackedVector3Array", "PackedVector4Array", "PackedColorArray"]) {
          const value = new factories[name]();
          value.dispose(); expectCode(() => value.dispose(), "JSB_OBJECT_DISPOSED");
          retiredValues.push(value);
        }
        return { ok: true };
      }
      if (${JSON.stringify(kind)} === "property") {
        propertyOwner = new sdk.GraphEdit(); propertySource = new sdk.GodotArray();
        return loop(2000);
      }
      if (${JSON.stringify(kind)} === "signal") {
        parent = new sdk.Node3D();
        signalCallback = () => { signalCount += 1; };
        signalCallable = signalMode === "callable-wrapper"
          ? CallableVariant.create(signalCallback)
          : null;
        return loop(2000);
      }
      if (${JSON.stringify(kind)} === "pipeline") {
        pipelineArrays = Array.from({ length: 256 }, () => new sdk.GodotArray());
        pipelineDictionaries = Array.from({ length: 256 }, () => new sdk.GodotDictionary());
        pipelinePacked = [];
        pipelinePackedKinds = [];
        for (let i = 0; i < 32; i += 1) { pipelinePacked.push(new sdk.PackedByteArray()); pipelinePackedKinds.push("byte"); }
        for (let i = 0; i < 32; i += 1) { pipelinePacked.push(new sdk.PackedStringArray()); pipelinePackedKinds.push("string"); }
        for (let i = 0; i < 32; i += 1) { pipelinePacked.push(new sdk.PackedVector3Array()); pipelinePackedKinds.push("vector3"); }
        for (let i = 0; i < 32; i += 1) { pipelinePacked.push(new sdk.PackedColorArray()); pipelinePackedKinds.push("color"); }
        pipelineTypedOwner = new sdk.GraphEdit(); pipelineTypedSource = new sdk.GodotArray();
        return loop(2);
      }
      parent = new sdk.Node3D(); child = new sdk.Node3D(); parent.addChild(child);
      return loop(20000);
    }
    if (event.type === "cost.verify") return verifyValueLifetime();
    if (event.type === "cost.run") {
      const startedUsec = ${collectTiming ? "Number(sdk.Time.getTicksUsec())" : "0"};
      const result = loop(${iterations});
      if (!${collectTiming ? "true" : "false"}) return result;
      const elapsedUsec = Math.max(
        Number.EPSILON,
        Number(sdk.Time.getTicksUsec()) - startedUsec
      );
      return { ...result, elapsedUsec };
    }
    if (event.type === "cost.cleanup") {
      if (${JSON.stringify(kind)} === "pin-saturation" || ${JSON.stringify(kind)} === "pin-saturated-churn") {
        if (parent) parent.free();
        else for (const node of saturationNodes) node.free();
        parent = saturationNodes = null;
        return { ok: true };
      }
      if (${JSON.stringify(kind)} === "value-lifetime") {
        heldArray.dispose(); heldDictionary.dispose(); heldPacked.dispose();
        heldArray = heldDictionary = heldPacked = retiredValues = null;
        return { ok: true };
      }
      if (${JSON.stringify(kind)} === "property") {
        if (propertySource) { propertySource.dispose(); propertySource = null; }
        if (propertyOwner) { propertyOwner.free(); propertyOwner = null; }
        return { ok: true };
      }
      if (${JSON.stringify(kind)} === "signal") {
        if (parent) { parent.free(); parent = null; }
        if (signalCallable) { signalCallable.dispose(); signalCallable = null; }
        signalCallback = null;
        return { ok: true, signalCount };
      }
      if (${JSON.stringify(kind)} === "pipeline") {
        for (const value of pipelineArrays || []) value.dispose();
        for (const value of pipelineDictionaries || []) value.dispose();
        for (const value of pipelinePacked || []) value.dispose();
        if (pipelineTypedSource) { pipelineTypedSource.dispose(); pipelineTypedSource = null; }
        if (pipelineTypedOwner) { pipelineTypedOwner.free(); pipelineTypedOwner = null; }
        pipelineArrays = pipelineDictionaries = pipelinePacked = pipelinePackedKinds = null;
        return { ok: true };
      }
      parent.free(); parent = child = null; return { ok: true };
    }
    throw new Error("unknown diagnostic phase");
  } catch (error) { return { ok: false, error: String(error.stack || error) }; }
};
`;
}
function fixtureSource(kind) {
  return `extends SceneTree
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime := GodotTSXRuntime.new()
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
  var loaded: Dictionary = runtime.load_bundle_manifest({"manifestPath": "res://bundle/godottsx.bundle.json", "requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
  if not loaded.get("ok", false):
    print("native_cost_error:%s" % JSON.stringify(loaded))
    quit(1)
    return
  var setup: Dictionary = runtime.call_ts_instance("cost.setup", {})
  if not setup.get("ok", false):
    print("native_cost_error:%s" % JSON.stringify(setup))
    quit(1)
    return
  var before: Dictionary = runtime.get_runtime_health()
  print("native_cost_ready")
  var polls := 0
  while not FileAccess.file_exists("res://profile-go"):
    await create_timer(0.05).timeout
    polls += 1
    if polls > 1200:
      quit(2)
      return
  var result: Dictionary = runtime.call_ts_instance("cost.run", {})
  var after: Dictionary = runtime.get_runtime_health()
  print("native_cost_done:%s" % JSON.stringify({"result": result, "before": before, "after": after}))
  if (${tightEtw ? "true" : "false"}):
    quit(0 if result.get("ok", false) else 1)
    return
  polls = 0
  while not FileAccess.file_exists("res://profile-stop"):
    await create_timer(0.05).timeout
    polls += 1
    if polls > 1200:
      quit(3)
      return
  if (${kind === "value-lifetime" ? "true" : "false"}):
    for cycle in range(3):
      var before_gc: Dictionary = runtime.get_runtime_health()
      runtime.run_runtime_gc()
      runtime.run_runtime_gc()
      var after_gc: Dictionary = runtime.get_runtime_health()
      var verified: Dictionary = runtime.call_ts_instance("cost.verify", {})
      print("native_cost_value_cycle:%s" % JSON.stringify({"cycle": cycle, "beforeGc": before_gc, "afterGc": after_gc, "verified": verified}))
      if not verified.get("ok", false):
        quit(1)
        return
      if cycle < 2:
        # Reload with live values still owned by the old isolate. Do not
        # dispose them first: this exercises the real isolate/arena barrier.
        var reloaded: Dictionary = runtime.load_bundle_manifest({"manifestPath": "res://bundle/godottsx.bundle.json", "requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
        print("native_cost_value_reload:%s" % JSON.stringify({"cycle": cycle, "result": reloaded, "health": runtime.get_runtime_health()}))
        if not reloaded.get("ok", false):
          quit(1)
          return
        var next_setup: Dictionary = runtime.call_ts_instance("cost.setup", {})
        var next_run: Dictionary = runtime.call_ts_instance("cost.run", {})
        if not next_setup.get("ok", false) or not next_run.get("ok", false):
          print("native_cost_error:%s" % JSON.stringify({"setup": next_setup, "run": next_run}))
          quit(1)
          return
  else:
    var cleaned: Dictionary = runtime.call_ts_instance("cost.cleanup", {})
    if not cleaned.get("ok", false):
      print("native_cost_error:%s" % JSON.stringify(cleaned))
      quit(1)
      return
  runtime.dispose_runtime()
  print("native_cost_teardown:%s" % JSON.stringify(runtime.get_runtime_health()))
  runtime.free()
  quit(0 if result.get("ok", false) else 1)
`;
}
function prepare(kind) {
  const dir = path.join(runRoot, kind), project = path.join(dir, "project");
  write(path.join(project, "project.godot"), 'config_version=5\n[application]\nconfig/name="native-cost-diagnostic"\n');
  write(path.join(project, "addons/godottsx_runtime/godottsx_runtime.gdextension"),
    '[configuration]\nentry_symbol="godottsx_runtime_library_init"\ncompatibility_minimum=4.4\n[libraries]\nwindows.debug.x86_64="res://addons/godottsx_runtime/godottsx_runtime.dll"\nwindows.release.x86_64="res://addons/godottsx_runtime/godottsx_runtime.dll"\n');
  write(path.join(project, ".godot/extension_list.cfg"), "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n");
  fs.copyFileSync(runtime, path.join(project, "addons/godottsx_runtime/godottsx_runtime.dll"));
  assert.equal(sha(path.join(project, "addons/godottsx_runtime/godottsx_runtime.dll")), runtimeSha256);
  for (const module of sdkModules) {
    const destination = path.join(project, "bundle", module);
    if (kind === "signal" && signalMode === "callable-wrapper" &&
        (module === "godottsx/generated/godot.full.generated.js" ||
         module === "godottsx/godot-typed-api.js")) {
      // The checked-in demo bundle predates the arity-preserving Callable
      // facade.  This diagnostic needs the same generated surface used by
      // the commercial benchmark so Callable.create(Function) is a real
      // native wrapper rather than a null Callable.
      const typescript = require("typescript");
      const sourcePath = module === "godottsx/godot-typed-api.js"
        ? path.join(root, "js-core", "godot-typed-api.ts")
        : path.join(root, "js-core", "generated", "godot.full.generated.ts");
      const output = typescript.transpileModule(fs.readFileSync(sourcePath, "utf8"), {
        compilerOptions: {
          target: typescript.ScriptTarget.ES2020,
          module: typescript.ModuleKind.CommonJS,
          sourceMap: false,
          inlineSourceMap: false,
          esModuleInterop: false,
        },
        fileName: sourcePath,
        reportDiagnostics: true,
      });
      const diagnostic = (output.diagnostics || []).find(
        item => item.category === typescript.DiagnosticCategory.Error,
      );
      if (diagnostic) {
        throw new Error(typescript.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
      }
      write(destination, output.outputText.replace(/\bObject\.defineProperty\(exports,/g, "globalThis.Object.defineProperty(exports,"));
    } else {
      write(destination, fs.readFileSync(path.join(sdkRoot, module)));
    }
  }
  const iterations = timingEnabled ? timedIterations : (useEtw ? counts[kind] : 1024);
  write(path.join(project, "bundle/entry.js"), entrySource(kind, iterations, timingEnabled));
  write(path.join(project, "bundle/godottsx.bundle.json"), JSON.stringify({ name: "native-cost", entry: "entry.js",
    healthCheckFunction: "__nativeCostHealth", modules: ["entry.js", ...sdkModules],
    runtimeContract: "godottsx-jsenv-v1", supportedBackends: ["v8"] }));
  write(path.join(project, "run.gd"), fixtureSource(kind));
  fs.mkdirSync(path.join(project, "user-home/xdg-config"), { recursive: true });
  return { dir, project };
}
async function runCase(kind) {
  const { dir, project } = prepare(kind);
  const commands = [], etl = path.join(dir, "cpu.etl"), raw = path.join(dir, "kernel.etl");
  let ownsTrace = false, started = false, done = false, output = "", failure = null;
  function trace(args) {
    const result = spawnSync(xperf, args, { encoding: "utf8", windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 });
    commands.push({ executable: xperf, args, status: result.status, output: (result.stdout || "") + (result.stderr || ""), error: result.error?.message });
    if (result.status !== 0) throw new Error("xperf failed: " + commands.at(-1).output);
  }
  function stopOwnedTrace() {
    if (!ownsTrace) return;
    // 不取消用户的 WPR 会话；只有本 runner 成功启动的 Kernel Logger 才会停止。
    trace(["-stop"]);
    ownsTrace = false;
    trace(["-merge", raw, etl]);
  }
  const command = { executable: host, args: ["--headless", "--path", project, "--script", "res://run.gd"] };
  const child = spawn(host, command.args, { cwd: root, windowsHide: true, env: { ...process.env,
    APPDATA: path.join(project, "user-home"), XDG_CONFIG_HOME: path.join(project, "user-home/xdg-config"),
    GODOTTSX_ENGINE_TYPED_HOST_MODE: "engine-typed-host-required", GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8" } });
  const watchdog = setTimeout(() => { failure = "diagnostic process timeout"; child.kill(); }, 180000);
  const onData = data => {
    output += data.toString();
    try {
      if (!started && /native_cost_ready\r?\n/.test(output)) {
        started = true;
        if (useEtw) {
          trace(["-loggers"]);
          assert.doesNotMatch(commands.at(-1).output, /NT Kernel Logger/i,
            "已有系统 Kernel Logger，不能更新或停止用户的采样会话");
          trace(["-on", "PROC_THREAD+LOADER+PROFILE", "-stackwalk", "Profile", "-f", raw,
            "-BufferSize", "1024", "-MaxBuffers", "128", "-MaxFile", "128", "-FileMode", "Circular"]);
          ownsTrace = true;
        }
        write(path.join(project, "profile-go"), "go\n");
        console.log(`native-cost: ${kind} PID=${child.pid} 开始固定次数诊断`);
      }
      if (started && !done && /native_cost_done:[^\r\n]+[\r\n]/.test(output)) {
        done = true;
        stopOwnedTrace();
        write(path.join(project, "profile-stop"), "stop\n");
      }
    } catch (error) { failure = String(error.stack || error); child.kill(); }
  };
  child.stdout.on("data", onData); child.stderr.on("data", onData);
  const status = await new Promise(resolve => { child.on("error", error => { failure = String(error); resolve(null); }); child.on("close", resolve); });
  clearTimeout(watchdog);
  try { stopOwnedTrace(); } catch (error) { failure ||= String(error.stack || error); }
  const result = output.match(/native_cost_done:([^\r\n]+)/)?.[1];
  const teardown = output.match(/native_cost_teardown:([^\r\n]+)/)?.[1];
  const valueCycles = [...output.matchAll(/native_cost_value_cycle:([^\r\n]+)/g)].map(match => JSON.parse(match[1]));
  const valueReloads = [...output.matchAll(/native_cost_value_reload:([^\r\n]+)/g)].map(match => JSON.parse(match[1]));
  const parsedResult = result ? JSON.parse(result) : null;
  const measuredElapsedUsec = timingEnabled ? Number(parsedResult?.result?.elapsedUsec) : null;
  const evidence = { schema: "godottsx-native-cost-diagnostic-v1", kind, command, pid: child.pid, status, failure,
    runtimeSha256, hostSha256, build: freshness.provenance.build,
    sourceFingerprint: freshness.provenance.sourceFingerprint,
    inputFingerprint: freshness.provenance.inputFingerprint,
    runnerSha256: sha(__filename),
    workloadSha256: sha(path.join(project, "bundle/entry.js")),
    bundleModuleSha256: Object.fromEntries(sdkModules.map(module => [module, sha(path.join(project, "bundle", module))])),
    iterations: timingEnabled ? timedIterations : (useEtw ? counts[kind] : 1024),
    etwCollected: useEtw && fs.existsSync(etl),
    perCallTimingCollected: timingEnabled,
    timingClaim: timingEnabled ? "single-process wall-clock diagnostic around one JS loop; not canonical benchmark evidence" : null,
    measuredElapsedUsec: Number.isFinite(measuredElapsedUsec) ? measuredElapsedUsec : null,
    measuredNsPerOp: Number.isFinite(measuredElapsedUsec) ? measuredElapsedUsec * 1000 / (timingEnabled ? timedIterations : 1) : null,
    canonicalEvidence: false, commands,
    result: parsedResult, teardown: teardown ? JSON.parse(teardown) : null,
    ...(kind === "value-lifetime" ? { valueCycles, valueReloads } : {}),
    note: "ETW 只用于函数/调用栈成本归因；不输出 ns/op、双方倍率或 canonical 准入结论。" };
  write(path.join(dir, "output.log"), output);
  write(path.join(dir, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  assert.equal(failure, null, failure || "diagnostic failure");
  assert.equal(status, 0, output.slice(-3000));
  assert.equal(evidence.result?.result?.ok, true);
  if (kind === "value-lifetime") {
    assert.equal(valueCycles.length, 3);
    assert.equal(valueReloads.length, 2);
    for (const cycle of valueCycles) {
      assert.equal(cycle.verified.ok, true);
      assert.equal(cycle.afterGc.nativeVariantArena.activeRecordCount, 3);
      assert.equal(cycle.afterGc.nativeVariantArena.pendingGcReleaseCount, 0);
      assert.equal(cycle.afterGc.nativeVariantArena.awaitingGcReleaseCount, 0);
      assert.equal(cycle.afterGc.nativeVariantArena.rejectedGcEnqueueCount, 0);
      assert.ok(cycle.afterGc.nativeVariantArena.gcReleaseRequestCount >= (valueFast ? 6144 : 3072),
        "explicit and GC-only values must each have released their carrier exactly once");
    }
    for (const reload of valueReloads) {
      assert.equal(reload.result.ok, true);
      assert.equal(reload.health.lastBackendSessionTeardown.ok, true);
      assert.equal(reload.health.lastBackendSessionTeardown.nativeVariantAfter.outstandingBackingStoreCount, 0);
    }
    assert.equal(evidence.teardown.lastBackendSessionTeardown.ok, true);
    const finalArena = evidence.teardown.lastBackendSessionTeardown.nativeVariantAfter;
    for (const field of ["activeRecordCount", "pendingGcReleaseCount", "awaitingGcReleaseCount", "reservedRecordCount", "outstandingBackingStoreCount", "rejectedGcEnqueueCount"]) {
      assert.equal(finalArena[field], 0, field);
    }
    assert.equal(finalArena.recordReleaseCount, finalArena.recordAllocationCount + finalArena.recordReuseCount);
  }
  assert.equal(sha(runtime), runtimeSha256); assert.equal(sha(host), hostSha256);
  console.log(`native-cost: ${kind} 完成；证据 ${dir}`);
  return evidence;
}
(async () => {
  const results = [];
  for (const kind of cases ? [cases] : Object.keys(counts).filter(kind => kind !== "value-lifetime" && !kind.startsWith("pin-saturat"))) results.push(await runCase(kind));
  write(path.join(runRoot, "index.json"), JSON.stringify({ runtimeSha256, hostSha256,
    canonicalEvidence: false, results: results.map(r => ({ kind: r.kind, pid: r.pid, status: r.status })) }, null, 2) + "\n");
})().catch(error => { console.error(error); process.exitCode = 1; });
