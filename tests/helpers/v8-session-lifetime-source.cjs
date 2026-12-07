"use strict";

// 仅生成非计时 fixture。GDScript 用于驱动 Runtime 控制 API，不是业务 fallback。
function createV8SessionLifetimeSource() {
  return String.raw`
function runSessionLifetime(event) {
  const control = sdk.Engine.getMainLoop().getRoot().getNode("LifetimeControl");
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const action = name => {
    control.emitSignal("action", name);
    check(control.getMeta("action_ok"), "session action: " + name);
  };
  if (event.type === "session.nested") {
    action("nested");
    return { ok: true };
  }
  if (event.type === "session.ping") return { ok: true, pong: true };
  const owner = control.getMeta("cancel_node");
  action("sync");
  action("enter_nested");
  // 方法参数的 getter 可在转换中触发 lazy class registration；原候选仍可借用。
  const node = new sdk.Node3D();
  let getters = 0;
  node.setPosition({ __godotType: "Vector3", get x() {
    getters += 1;
    const lazy = new sdk.AudioStreamPlayer();
    lazy.free();
    return 1;
  }, y: 2, z: 3 });
  check(getters > 0 && node.getPosition().x === 1, "lazy metadata conversion");
  node.free();

  let ownerSignals = 0;
  const callback = () => { ownerSignals += 1; };
  owner.connect("lifetime_probe", callback);
  action("cancel_before");
  let rejected = false;
  try { owner.free(); } catch (error) {
    rejected = String(error.message || error).includes("cancelled during PREDELETE");
  }
  check(rejected, "busy owner free must reject");
  action("cancel_after");
  check(control.getMeta("cancel_node") === owner, "cancelled identity changed");
  check(owner.getChildCount() === 0, "cancelled owner token not restored");
  owner.emitSignal("lifetime_probe");
  check(ownerSignals === 1, "cancelled owner connection not restored");
  owner.disconnect("lifetime_probe", callback);
  // 同一取消事务也覆盖 JS-owned 挂树 Node：取消后实际离树，仍可继续使用/销毁。
  const jsOwned = new sdk.Node();
  jsOwned.setScript(control.getMeta("cancel_script"));
  jsOwned.setMeta("cancel", true);
  sdk.Engine.getMainLoop().getRoot().addChild(jsOwned);
  action("cancel_before");
  let ownedRejected = false;
  try { jsOwned.free(); } catch (error) {
    ownedRejected = String(error.message || error).includes("cancelled during PREDELETE");
  }
  check(ownedRejected && !jsOwned.isInsideTree() && jsOwned.getChildCount() === 0,
    "JS-owned cancellation must restore token and actual attachment state");
  action("cancel_after");
  jsOwned.setMeta("cancel", false);
  jsOwned.free();
  action("reattach");
  action("native_free");
  action("parent_free");
  Promise.resolve().then(() => action("microtask"));
  const original = globalThis.__godottsxNativeDispatch;
  Object.defineProperty(globalThis, "__godottsxNativeDispatch", {
    configurable: true,
    get() { action("getter"); return original; }
  });
  return { toJSON() {
    action("toJSON");
    return { ok: true, cancelledWrapper: true, jsOwnedCancelled: true,
      identityRollbackNoRepublish: true, lazyMetadata: true, ownerSignals };
  }};
}
`;
}

function createV8SessionLifetimeFixture() {
  return String.raw`
var lifetime_runtime: GodotTSXRuntime
var lifetime_other: GodotTSXRuntime
var lifetime_control: Node
var lifetime_cancel_node: Node
var lifetime_cancel_snapshot: Dictionary = {}
var lifetime_checks: Array[String] = []
var lifetime_reload_result: Dictionary = {}
var lifetime_options := {
  "requestedEngine": "v8", "runtimePlatform": "windows",
  "dispatcherBackend": "native-typed-binding", "bundleName": "session-lifetime"
}

func _session_setup(runtime: GodotTSXRuntime) -> void:
  lifetime_runtime = runtime
  lifetime_control = Node.new()
  lifetime_control.name = "LifetimeControl"
  lifetime_control.add_user_signal("action", [{"name": "action", "type": TYPE_STRING}])
  lifetime_control.connect("action", _session_action)
  lifetime_cancel_node = Node.new()
  lifetime_cancel_node.set_script(load("res://tests/cancelled_node.gd"))
  lifetime_control.set_meta("cancel_script", lifetime_cancel_node.get_script())
  lifetime_cancel_node.set_meta("cancel", true)
  lifetime_cancel_node.add_user_signal("lifetime_probe")
  root.add_child(lifetime_cancel_node)
  lifetime_control.set_meta("cancel_node", lifetime_cancel_node)
  root.add_child(lifetime_control)
  lifetime_other = GodotTSXRuntime.new()
  lifetime_other.name = "LifetimeOther"
  root.add_child(lifetime_other)
  lifetime_other.initialize_runtime(lifetime_options)
  var manifest := lifetime_options.duplicate(true)
  manifest["manifestPath"] = MANIFEST
  if not lifetime_other.load_bundle_manifest(manifest).get("ok", false):
    failures.append("nested bundle")

func _session_state() -> Dictionary:
  var health: Dictionary = lifetime_runtime.get_runtime_health()
  return {
    "initialized": health.get("initialized", false),
    "isolateInitialized": health.get("quickjs", {}).get("initialized", false),
    "runtimeId": _arena_snapshot(lifetime_runtime).get("runtimeId"),
    "bundleLoaded": lifetime_runtime.is_bundle_manifest_loaded(MANIFEST),
    "reload": health.get("lastReloadResult", {}),
    "bundleName": health.get("bundleName", ""),
    "backendSelectionError": health.get("backendSelectionError", ""),
    "dispatcherBackend": health.get("dispatcherBackend", ""),
    "reloadState": health.get("reloadState", ""),
    "reloadCount": health.get("reloadCount", -1),
    "reloadFailureCount": health.get("reloadFailureCount", -1),
    "reloadRollbackCount": health.get("reloadRollbackCount", -1),
  }

func _session_busy(prefix: String) -> void:
  var before := _session_state()
  for operation in ["dispose", "initialize", "prepare", "load", "reload"]:
    var result: Dictionary = {}
    match operation:
      "dispose": lifetime_runtime.dispose_runtime()
      "initialize": lifetime_runtime.initialize_runtime({"requestedEngine": "invalid-busy-engine"})
      "prepare": lifetime_runtime.prepare_typed_abi_dispatcher({})
      "load": result = lifetime_runtime.load_bundle_manifest({})
      "reload": result = lifetime_runtime.reload_bundle()
    var diagnostics := lifetime_runtime.get_recent_diagnostics()
    if diagnostics.is_empty() or diagnostics.back().get("code", "") != "runtime_session_busy":
      failures.append(prefix + "." + operation + ".missing-busy")
    if operation in ["load", "reload"] and (result.get("ok", true) or result.get("errorCode") != "runtime_session_busy"):
      failures.append(prefix + "." + operation + ".result")
    if _session_state() != before:
      failures.append(prefix + "." + operation + ".state-mutated")
    lifetime_checks.append(prefix + "." + operation)

func _session_action(action: String) -> void:
  var failure_count := failures.size()
  if action in ["sync", "nested", "microtask", "toJSON", "getter"]:
    _session_busy(action)
  elif action == "enter_nested":
    var nested := lifetime_other.call_ts_instance("session.nested", {})
    if not nested.get("ok", false): failures.append("nested dispatch")
  elif action == "reattach":
    if lifetime_runtime.get_parent() == null: root.add_child(lifetime_runtime)
  elif action == "cancel_before":
    lifetime_cancel_snapshot = _arena_snapshot(lifetime_runtime)
  elif action == "cancel_after":
    var current := _arena_snapshot(lifetime_runtime)
    if not current.has("identityMapEntryCount") or current["identityMapEntryCount"] != lifetime_cancel_snapshot.get("identityMapEntryCount", -1):
      failures.append("cancel.identity-entry-count")
    # release 不提供探针，不能把缺字段解释为零；test-probes 检查无再次分配/发布。
    if current.has("identityMapPublishCount") and current["identityMapPublishCount"] != lifetime_cancel_snapshot.get("identityMapPublishCount", -1):
      failures.append("cancel.identity-republished")
  elif action == "native_free" or action == "parent_free":
    var instance_id := lifetime_runtime.get_instance_id()
    var before := _session_state()
    if action == "parent_free":
      var parent := Node.new()
      root.add_child(parent)
      lifetime_runtime.get_parent().remove_child(lifetime_runtime)
      parent.add_child(lifetime_runtime)
      parent.free()
      if is_instance_valid(parent): failures.append("parent was not freed")
    else:
      lifetime_runtime.free()
    if not is_instance_id_valid(instance_id):
      failures.append(action + ".owner-freed")
    else:
      if _session_state() != before: failures.append(action + ".session-mutated")
      if lifetime_runtime.get_parent() != null: failures.append(action + ".expected-detached")
      if lifetime_runtime.get_parent() == null: root.add_child(lifetime_runtime)
    lifetime_checks.append(action)
  lifetime_control.set_meta("action_ok", failures.size() == failure_count)

func _session_after(runtime: GodotTSXRuntime) -> void:
  var ping := runtime.call_ts_instance("session.ping", {})
  if not ping.get("ok", false) or not ping.get("pong", false): failures.append("getter-ping")
  lifetime_cancel_node.set_meta("cancel", false)
  lifetime_cancel_node.free()
  lifetime_cancel_node = null
  # 活动帧退出后正常 reload 仍须成功，且 epoch 必须更新。
  var previous_epoch = _arena_snapshot(runtime).get("runtimeId")
  var reloaded := runtime.reload_bundle()
  lifetime_reload_result = reloaded.duplicate(true)
  if not reloaded.get("ok", false): failures.append("cold-reload")
  if _arena_snapshot(runtime).get("runtimeId") == previous_epoch: failures.append("reload-epoch")
  lifetime_other.dispose_runtime()
  var other_arena := _arena_snapshot(lifetime_other)
  for key in ["activeRecordCount", "engineObjectHostLiveBindingCount", "pendingNativeDestroyCount", "pendingGcReleaseCount", "pendingRefTransitionCount"]:
    if int(other_arena.get(key, -1)) != 0: failures.append("nested-teardown." + key)
  lifetime_other.free()
  lifetime_other = null
  lifetime_control.free()
  lifetime_control = null
`;
}

module.exports = { createV8SessionLifetimeSource, createV8SessionLifetimeFixture };
