"use strict";

// A reproducer, not a benchmark: real SDK objects, bounded allocation, no clock.
const sdkModules = [
  "godottsx/generated/godot.typed.generated.js",
  "godottsx/generated/godot.typed.ids.js",
  "godottsx/generated/godot.full.generated.js",
  "godottsx/generated/godot.full.ids.js",
  "godottsx/godot-typed-api.js", "godottsx/godot-typed-internal.js",
  "godottsx/godot-runtime-context.js", "godottsx/godot-native-containers.js",
  "godottsx/godot-variant-types.js",
];

function entrySource(keepJsReference) {
  return `"use strict";
const ctx = require("./godottsx/godot-runtime-context.js");
const api = require("./godottsx/godot-typed-api.js");
const sdk = require("./godottsx/generated/godot.typed.generated.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
require("./godottsx/generated/godot.full.generated.js");
const KEEP_JS_REFERENCE = ${JSON.stringify(keepJsReference)};
const SENTINEL = "godottsx-ref-publication-original-wrapper";
let state = null;
globalThis.__refGcDiagnosticHealth = function() {
  return {ok: typeof sdk.Shader === "function" && typeof sdk.ShaderMaterial === "function"};
};
function createAndAssign() {
  const shader = new sdk.Shader();
  shader.__refPublicationSentinel = SENTINEL;
  state.material = new sdk.ShaderMaterial();
  // Generated native method, not the property alias. No JS WeakRef (which
  // would keep the target alive until the current job completes).
  state.material.setShader2(shader);
  if (KEEP_JS_REFERENCE) state.shader = shader;
}
function allocationPressure() {
  const ring = new Array(16);
  let checksum = 0;
  for (let i = 0; i < 256; i += 1) {
    const values = new Array(524288).fill(i + 0.25);
    ring[i % 16] = values;
    checksum += values[0];
  }
  for (let i = 0; i < ring.length; i += 1) checksum += ring[i][0];
  return checksum;
}
globalThis.__godottsxNativeDispatch = function(event) {
  try {
    if (event.type === "ref-gc.exercise") {
      if (state !== null) throw new Error("exercise may only run once");
      state = {material: null, shader: null};
      createAndAssign();
      // Same JS execution: returning to GDScript here would drain the queue
      // and hide the publication window this diagnostic is meant to cover.
      const checksum = allocationPressure();
      const returned = state.material.getShader2();
      const preserved = returned !== null && returned.__refPublicationSentinel === SENTINEL;
      const identity = !KEEP_JS_REFERENCE || returned === state.shader;
      if (!preserved || !identity || checksum !== 36668) {
        return {ok: false, preserved, identity, checksum, stage: "retention"};
      }
      return {ok: true, preserved, identity, checksum, allocationCount: 256,
        arrayElements: 524288, retainedArrays: 16, keepJsReference: KEEP_JS_REFERENCE};
    }
    if (event.type === "ref-gc.release") {
      if (state === null || state.material === null) throw new Error("release before exercise");
      // Current native setter rejects null. Release the owning material instead:
      // its real destructor must release its Shader Ref, without a fixture API
      // type error masking the subsequent automatic-reclamation check.
      state.shader = null;
      state.material = null;
      state = null;
      return {ok: true};
    }
    return {ok: false, error: "unexpected event"};
  } catch (error) {
    return {ok: false, error: String(error && error.stack || error)};
  }
};
`;
}

function fixtureSource() {
  return `extends SceneTree

var failures: Array[String] = []
const CONVERGENCE_KEYS := ["activeRecordCount", "identityMapEntryCount",
  "engineObjectHostLiveBindingCount", "pendingGcReleaseCount",
  "pendingNativeDestroyCount", "pendingRefTransitionCount"]

func _init() -> void:
  call_deferred("_run")

func _snapshot(runtime: GodotTSXRuntime) -> Dictionary:
  var health: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  var gc: Dictionary = health.get("v8GcProbe", {}).duplicate(true)
  # The existing probes observer internally reads a clock; this diagnostic
  # deliberately exports counts/heap only, never pause/per-call timing.
  for key in ["totalPauseNs", "maxPauseNs"]:
    gc.erase(key)
  return {"gc": gc, "arena": health.get("typedObjectArena", {})}

func _run() -> void:
  var runtime := GodotTSXRuntime.new()
  runtime.name = "RefGcPublicationDiagnostic"
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine": "v8", "runtimePlatform": "windows",
    "dispatcherBackend": "native-typed-binding", "bundleName": "ref-gc-publication"})
  var health: Dictionary = runtime.get_runtime_health().get("quickjs", {})
  if not health.get("initialized", false) or health.get("engine", "") != "v8":
    print("ref_gc_setup_failure:%s" % JSON.stringify(health))
    quit(3)
    return
  var loaded: Dictionary = runtime.load_bundle_manifest({
    "manifestPath": "res://bundle/godottsx.bundle.json", "requestedEngine": "v8",
    "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding",
    "bundleName": "ref-gc-publication"})
  if not loaded.get("ok", false) or not loaded.get("healthCheck", {}).get("ok", false):
    print("ref_gc_setup_failure:%s" % JSON.stringify(loaded))
    quit(3)
    return
  runtime.run_runtime_gc()
  var before := _snapshot(runtime)
  print("ref_gc_before:%s" % JSON.stringify(before))
  print("ref_gc_exercise_begin")
  var exercise: Dictionary = runtime.call_ts_instance("ref-gc.exercise", {})
  var after := _snapshot(runtime)
  print("ref_gc_exercise_end:%s" % JSON.stringify({"exercise": exercise, "after": after}))
  if not exercise.get("ok", false):
    failures.append("exercise")
  var released: Dictionary = runtime.call_ts_instance("ref-gc.release", {})
  if not released.get("ok", false):
    failures.append("release")
  var cleanup: Array[Dictionary] = []
  var converged := false
  for index in range(8):
    runtime.run_runtime_gc()
    var sample := _snapshot(runtime)
    cleanup.append(sample)
    converged = true
    for key in CONVERGENCE_KEYS:
      if sample.arena.get(key, -1) != before.arena.get(key, -2):
        converged = false
    if converged:
      break
  if not converged:
    failures.append("gc_reclamation_not_converged")
  runtime.dispose_runtime()
  var teardown := _snapshot(runtime)
  for key in CONVERGENCE_KEYS:
    if teardown.arena.get(key, -1) != 0:
      failures.append("teardown." + key)
  print("ref_gc_report:%s" % JSON.stringify({"ok": failures.is_empty(),
    "failures": failures, "before": before, "after": after, "exercise": exercise,
    "released": released, "cleanup": cleanup, "converged": converged,
    "teardown": teardown}))
  root.remove_child(runtime)
  runtime.free()
  quit(0 if failures.is_empty() else 1)
`;
}

module.exports = {sdkModules, entrySource, fixtureSource};
