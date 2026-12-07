"use strict";

// 只生成独立Windows验收项目；GDScript只调度、GC、reload和读取真实状态。
function entrySource(spec) {
  return `"use strict";
const ctx = require("./godottsx/godot-runtime-context.js");
const api = require("./godottsx/godot-typed-api.js");
const sdk = require("./godottsx/generated/godot.typed.generated.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
require("./godottsx/generated/godot.full.generated.js");
const { CallableVariant } = require("./godottsx/godot-variant-types.js");
const SPEC = ${JSON.stringify(spec)};
const ensure = (value, name) => { if (!value) throw new Error(name); };
let owner = null, nodes = [], array = null, dictionary = null, callable = null;
let signalCount = 0;
globalThis.__canonicalLongHealth = () => ({ ok: typeof sdk.Node3D === "function" });
function suspend() {
  if (callable) { owner.disconnect("tree_exited", callable); callable.dispose(); callable = null; }
  if (array) { array.dispose(); array = null; }
  if (dictionary) { dictionary.dispose(); dictionary = null; }
  nodes = []; owner = null;
  return { ok: true };
}
function prepare(payload) {
  ensure(owner === null && nodes.length === 0, "prepare twice");
  owner = payload.object;
  ensure(owner && typeof owner.getChildCount === "function", "external owner wrapper");
  if (payload.create) {
    ensure(owner.getChildCount() === 0, "initial owner not empty");
    for (let i = 0; i < SPEC.persistentNativeWrappers; i++) owner.addChild(new sdk.Node3D());
  }
  ensure(owner.getChildCount() === SPEC.persistentNativeWrappers, "persistent native children lost");
  const identities = [];
  for (let i = 0; i < SPEC.persistentNativeWrappers; i++) {
    const node = owner.getChild(i);
    ensure(node.getParent() === owner, "persistent identity");
    nodes.push(node); identities.push(String(node.getInstanceId()));
  }
  array = new sdk.GodotArray(); array.push(0);
  dictionary = new sdk.GodotDictionary(); dictionary.set("value", 0);
  callable = CallableVariant.create(() => { signalCount++; });
  owner.connect("tree_exited", callable);
  return { ok: true, persistentNativeWrappers: nodes.length, identities };
}
function cycle(payload) {
  const cycle = Number(payload.cycle); ensure(Number.isInteger(cycle) && cycle > 0, "cycle index");
  let checksum = 0; const before = signalCount;
  for (let i = 0; i < SPEC.typedApiOperationsPerCycle; i++) {
    const node = nodes[i % nodes.length];
    switch (i % 8) {
      case 0: ensure(node.getChildCount() === 0, "child count"); checksum++; break;
      case 1: ensure(node.isInsideTree(), "inside tree"); checksum++; break;
      case 2: node.processMode = (cycle & 1) ? 3 : 0; checksum++; break;
      case 3: checksum += Number(node.processMode) + 1; break;
      case 4: ensure(node.getParent() === owner, "parent identity"); checksum++; break;
      case 5: array.set(0, i + cycle); checksum++; break;
      case 6: dictionary.set("value", i + cycle); checksum++; break;
      case 7: owner.emitSignal("tree_exited"); checksum++; break;
    }
  }
  for (let i = 0; i < SPEC.sceneChurnPerCycle; i++) {
    const node = new sdk.Node3D(); owner.addChild(node);
    ensure(node.getParent() === owner, "churn identity");
    node.connect("tree_exited", callable); owner.removeChild(node); node.free(); checksum++;
  }
  const expectedSignals = Math.floor(SPEC.typedApiOperationsPerCycle / 8) + SPEC.sceneChurnPerCycle;
  ensure(signalCount - before === expectedSignals, "signal callback count");
  ensure(Number(array.get(0)) > 0 && Number(dictionary.get("value")) > 0, "container values");
  return { ok: true, cycle, persistentNativeWrappers: nodes.length,
    typedApiOperations: SPEC.typedApiOperationsPerCycle, sceneChurn: SPEC.sceneChurnPerCycle,
    signalCallbacks: signalCount - before, checksum };
}
function verify() {
  ensure(nodes.length === SPEC.persistentNativeWrappers && owner.getChildCount() === nodes.length, "wrapper lifetime");
  for (const node of nodes) ensure(node.getParent() === owner && node.getChildCount() === 0, "GC identity");
  ensure(Number(array.get(0)) > 0 && Number(dictionary.get("value")) > 0, "GC container lifetime");
  return { ok: true, persistentNativeWrappers: nodes.length };
}
function cleanup() {
  const retired = nodes[0];
  for (const node of nodes) { owner.removeChild(node); node.free(); }
  let rejected = false; try { retired.getChildCount(); } catch (_) { rejected = true; }
  ensure(rejected && owner.getChildCount() === 0, "retired wrapper rejection");
  suspend(); return { ok: true, retiredWrapperRejected: true };
}
globalThis.__godottsxNativeDispatch = event => {
  try {
    switch (event.type) {
      case "long.prepare": return prepare(event.payload);
      case "long.cycle": return cycle(event.payload);
      case "long.verify": return verify();
      case "long.suspend": return suspend();
      case "long.cleanup": return cleanup();
      default: throw new Error("unknown long-session event");
    }
  } catch (error) { return { ok: false, error: String(error.stack || error) }; }
};
`;
}

function fixtureSource(spec) {
  return `extends SceneTree
const SPEC_JSON = ${JSON.stringify(JSON.stringify(spec))}
var spec: Dictionary = JSON.parse_string(SPEC_JSON)
var progress: FileAccess
var runtime: Node
var owner: Node3D
var previous_ids: Array = []
var sessions: Array = []
func _init() -> void:
  call_deferred("_run")
func _require(value: bool, name: String, detail: Variant = null) -> bool:
  if not value:
    printerr("canonical_long_session_failed:%s" % JSON.stringify({"name": name, "detail": detail}))
    quit(1)
  return value
func _write_progress(record: Dictionary) -> void:
  progress.store_line(JSON.stringify(record))
  progress.flush()
func _emit(record: Dictionary) -> void:
  record["timestampUnixMs"] = int(Time.get_unix_time_from_system() * 1000.0)
  _write_progress(record)
func _sample_cycle(boundary_dir: String, cycle: int) -> bool:
  var prefix := boundary_dir.path_join(str(cycle))
  var acknowledged := prefix + ".ack"
  if not _require(not FileAccess.file_exists(acknowledged), "memory_boundary_stale_ack", cycle): return false
  var request := FileAccess.open(prefix + ".ready", FileAccess.WRITE)
  if not _require(request != null, "memory_boundary_open", cycle): return false
  request.close()
  while not FileAccess.file_exists(acknowledged):
    await create_timer(0.025).timeout
  return true
func _record_cycle(boundary_dir: String, record: Dictionary) -> bool:
  var cycle := int(record["cycle"])
  record["timestampUnixMs"] = int(Time.get_unix_time_from_system() * 1000.0)
  if not await _sample_cycle(boundary_dir, cycle): return false
  var ack := {"phase": "memory-sampled", "cycle": cycle, "timestampUnixMs": int(Time.get_unix_time_from_system() * 1000.0)}
  _write_progress(record)
  _write_progress(ack)
  return true
func _prepare(create: bool) -> bool:
  var registered: Dictionary = runtime.call("register_external_object", "CanonicalLongOwner", owner, "Node3D")
  if not _require(registered.get("ok", false), "register", registered): return false
  var prepared: Dictionary = runtime.call("call_ts_instance", "long.prepare", {"object": registered.get("value", {}), "create": create})
  if not _require(prepared.get("ok", false), "prepare", prepared): return false
  var identities: Array = prepared.get("identities", [])
  if not _require(identities.size() == int(spec.persistentNativeWrappers), "wrapper_count", prepared): return false
  if not create and not _require(identities == previous_ids, "reload_native_identity", prepared): return false
  previous_ids = identities.duplicate()
  sessions.append(prepared)
  return true
func _run() -> void:
  progress = FileAccess.open(OS.get_environment("GODOTTSX_CANONICAL_LONG_PROGRESS"), FileAccess.WRITE)
  if not _require(progress != null, "progress_open"): return
  var boundary_dir := OS.get_environment("GODOTTSX_CANONICAL_LONG_MEMORY_BOUNDARY")
  if not _require(not boundary_dir.is_empty() and DirAccess.dir_exists_absolute(boundary_dir), "memory_boundary_directory"): return
  runtime = GodotTSXRuntime.new()
  root.add_child(runtime)
  runtime.call("initialize_runtime", {"requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
  var initialized: Dictionary = runtime.call("get_runtime_health")
  if not _require(initialized.get("initialized", false), "initialize", initialized): return
  var loaded: Dictionary = runtime.call("load_bundle_manifest", {"manifestPath": "res://bundle/godottsx.bundle.json", "requestedEngine": "v8", "runtimePlatform": "windows", "dispatcherBackend": "native-typed-binding"})
  if not _require(loaded.get("ok", false), "bundle_load", loaded): return
  owner = Node3D.new()
  root.add_child(owner)
  if not _prepare(true): return
  var active_started := Time.get_ticks_msec()
  var gc_before := int(runtime.call("get_runtime_health").get("gcRunCount", -1))
  _emit({"phase": "ready", "cycle": 0, "processId": OS.get_process_id(), "persistentNativeWrappers": previous_ids.size()})
  for index in range(int(spec.cycleCount)):
    var cycle := index + 1
    var work: Dictionary = runtime.call("call_ts_instance", "long.cycle", {"cycle": cycle})
    if not _require(work.get("ok", false), "cycle", work): return
    runtime.call("run_runtime_gc")
    var verified: Dictionary = runtime.call("call_ts_instance", "long.verify", {})
    if not _require(verified.get("ok", false), "gc_verify", verified): return
    var reload_result: Dictionary = {}
    var teardown: Dictionary = {}
    if cycle % int(spec.reloadEveryCycles) == 0:
      var suspended: Dictionary = runtime.call("call_ts_instance", "long.suspend", {})
      if not _require(suspended.get("ok", false), "suspend", suspended): return
      reload_result = runtime.call("reload_bundle")
      if not _require(reload_result.get("ok", false) and reload_result.get("runtimeReady", false), "reload", reload_result): return
      teardown = runtime.call("get_runtime_health").get("lastBackendSessionTeardown", {})
      if not _require(teardown.get("ok", false), "reload_teardown", teardown): return
      if not _prepare(false): return
    var target_ms := int(spec.minimumDurationMinutes) * 60000 * cycle / int(spec.cycleCount)
    while Time.get_ticks_msec() - active_started < target_ms:
      await create_timer(minf(float(target_ms - (Time.get_ticks_msec() - active_started)) / 1000.0, 0.25)).timeout
    var health: Dictionary = runtime.call("get_runtime_health")
    if not await _record_cycle(boundary_dir, {"phase": "cycle", "cycle": cycle, "activeElapsedMs": Time.get_ticks_msec() - active_started,
      "work": work, "verify": verified, "gcRunCount": int(health.get("gcRunCount", -1)) - gc_before,
      "reloadCount": health.get("reloadCount", -1), "reload": reload_result, "reloadTeardown": teardown,
      "arena": health.get("quickjs", {}).get("typedObjectArena", {}),
      "nativeVariant": health.get("nativeVariantArena", {})}): return
  var cleaned: Dictionary = runtime.call("call_ts_instance", "long.cleanup", {})
  if not _require(cleaned.get("ok", false), "cleanup", cleaned): return
  runtime.call("run_runtime_gc")
  runtime.call("dispose_runtime")
  var final_health: Dictionary = runtime.call("get_runtime_health")
  var snapshot: Dictionary = runtime.call("get_runtime_snapshot")
  var handles: Dictionary = runtime.call("get_methodbind_ptrcall_report")
  var report := {"ok": true, "activeElapsedMs": Time.get_ticks_msec() - active_started,
    "sessions": sessions, "cleanup": cleaned, "finalHealth": final_health,
    "finalSnapshot": snapshot, "finalHandles": handles}
  var final_record := {"canonical_long_session_report": true, "phase": "disposed", "cycle": int(spec.cycleCount), "report": report}
  final_record["timestampUnixMs"] = int(Time.get_unix_time_from_system() * 1000.0)
  var report_json := JSON.stringify(final_record)
  progress.store_line(report_json)
  progress.flush()
  progress.close()
  owner.free()
  runtime.free()
  print(report_json)
  quit(0)
`;
}

module.exports = { entrySource, fixtureSource };
