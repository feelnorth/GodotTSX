"use strict";

// Cross-thread characterization, not a performance workload. The original
// fixed allocation pressure is reused without retries or larger budgets.
const assert = require("node:assert/strict");
const base = require("./v8-ref-gc-publication-fixture.cjs");
function replaceOnce(source, before, after) {
  assert.equal(source.split(before).length, 2, "fixture anchor must be unique");
  return source.replace(before, after);
}
function entrySource(keepJsReference) {
  let source = base.entrySource(keepJsReference);
  source = replaceOnce(source, "let state = null;", 'let state = null;\nconst WORKER_CONTROL = sdk.Engine.getMainLoop().getRoot().getNode("RefWorkerControl");');
  const start = source.indexOf("function createAndAssign() {");
  const end = source.indexOf("function allocationPressure() {");
  assert.ok(start > 0 && end > start);
  source = source.slice(0, start) + `function createAndAssign() {
  const shader = new sdk.Shader();
  shader.__refPublicationSentinel = SENTINEL;
  state.material = WORKER_CONTROL;
  // Only a numeric ObjectID crosses the owner-thread call. Native acquisition
  // occurs in Thread._worker_acquire, not in a JS-to-Variant Object argument.
  WORKER_CONTROL.setMeta("worker_shader_id", shader.getInstanceId());
  if (KEEP_JS_REFERENCE) state.shader = shader;
  WORKER_CONTROL.emitSignal("acquire_ref");
  if (!WORKER_CONTROL.getMeta("worker_acquire_ok")) throw new Error("worker acquisition failed");
}
` + source.slice(end);
  source = replaceOnce(source, "const returned = state.material.getShader2();", 'WORKER_CONTROL.emitSignal("publish_ref");\n      const returned = WORKER_CONTROL.getMeta("worker_shader_result");');
  source = replaceOnce(source, "state.shader = null;", 'state.shader = null;\n      WORKER_CONTROL.emitSignal("release_ref");');
  return source;
}
function fixtureSource() {
  let source = base.fixtureSource();
  source = replaceOnce(source, "var failures: Array[String] = []", `class RefWorkerControl:
  extends Node
  signal acquire_ref
  signal publish_ref
  signal release_ref
  var held_shader: Shader
  var observed_runtime: GodotTSXRuntime

  func _init() -> void:
    acquire_ref.connect(_acquire)
    publish_ref.connect(_publish)
    release_ref.connect(_release)

  func _worker_acquire(object_id: int) -> Dictionary:
    held_shader = instance_from_id(object_id) as Shader
    return {"held": held_shader != null, "workerThread": OS.get_thread_caller_id(),
      "nativeReferences": held_shader.get_reference_count() if held_shader != null else 0}

  func _acquire() -> void:
    var worker := Thread.new()
    var started := worker.start(_worker_acquire.bind(int(get_meta("worker_shader_id"))))
    if started != OK:
      set_meta("worker_acquire_ok", false)
      print("ref_gc_worker_start_failure:%s" % started)
      return
    var result: Dictionary = worker.wait_to_finish()
    result["ownerThread"] = OS.get_thread_caller_id()
    result["pendingRefTransitions"] = observed_runtime.get_runtime_health().get("quickjs", {}).get("typedObjectArena", {}).get("pendingRefTransitionCount", -1)
    var ok: bool = result.get("held", false) and result.get("workerThread", 0) != result.ownerThread
    set_meta("worker_acquire_ok", ok)
    print("ref_gc_worker_acquired:%s" % JSON.stringify(result))

  func _publish() -> void:
    set_meta("worker_shader_result", held_shader)

  func _release() -> void:
    if has_meta("worker_shader_result"):
      remove_meta("worker_shader_result")
    held_shader = null

var worker_control: RefWorkerControl
var failures: Array[String] = []`);
  source = replaceOnce(source, "func _run() -> void:\n  var runtime := GodotTSXRuntime.new()", 'func _run() -> void:\n  worker_control = RefWorkerControl.new()\n  worker_control.name = "RefWorkerControl"\n  root.add_child(worker_control)\n  var runtime := GodotTSXRuntime.new()\n  worker_control.observed_runtime = runtime');
  source = replaceOnce(source, "runtime.free()\n  quit(", "runtime.free()\n  root.remove_child(worker_control)\n  worker_control.free()\n  quit(");
  return source;
}
module.exports = {entrySource, fixtureSource};
