#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const header = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_instance.h"), "utf8");
const impl = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_instance.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.h"), "utf8");
const runtimeImpl = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"), "utf8");
const behaviour = fs.readFileSync(path.join(root, "js-core/behaviour-runtime.ts"), "utf8");

assert.match(header, /enum class GodotTSXLifecycleMethodId/);
assert.match(impl, /dispatch_typed_lifecycle/);
assert.match(impl, /READY/);
assert.match(impl, /PROCESS/);
assert.match(impl, /PHYSICS_PROCESS/);
assert.match(impl, /INPUT/);
assert.doesNotMatch(impl, /dispatch_behaviour_event/);
assert.match(runtimeHeader, /call_typed_lifecycle/);
assert.match(runtimeHeader, /is_bundle_manifest_loaded/);
assert.match(runtimeImpl, /__godottsxNativeDispatchTypedLifecycle/);
assert.match(runtimeImpl, /record\["nodePath"\]\s*=\s*String\(payload\.get\("nodePath"/);
assert.match(impl, /register_external_object\(instance->handle,\s*instance->owner/);
assert.match(impl, /get_parent\(\)/, "ScriptLanguage runtime lookup must walk parent nodes so TS scripts on nested children find the scene runtime.");
assert.match(impl, /get_name\(\)\s*==\s*StringName\("GodotTSXRuntime"\)/, "ScriptLanguage runtime lookup must be a generic parent-chain runtime lookup, not a basketball-specific path.");
assert.match(impl, /runtime->is_bundle_manifest_loaded\(\s*instance->metadata\.bundle_manifest_path\)/);
assert.match(impl, /if\s*\(should_load_bundle\)[\s\S]*load_bundle_manifest/);
assert.match(runtimeImpl, /record\["object"\]\s*=\s*payload\.get\("object"/);
assert.doesNotMatch(impl, /ClassDB::get_method\(StringName\(instance->owner->get_class\(\)\),\s*\*name\)/);
assert.doesNotMatch(impl, /method->call\(\s*instance->owner/);
assert.match(impl, /GDEXTENSION_CALL_ERROR_INVALID_METHOD/);
assert.match(runtimeImpl, /const legacyArgs =/);
assert.match(runtimeImpl, /legacyMethod === 'start'/);
assert.match(runtimeImpl, /instance\[selected\]\.apply\(instance,\s*selected === method \? args : legacyArgs\)/);
assert.match(behaviour, /dispatchTypedLifecycle/);
assert.match(behaviour, /OnExitTree/);
assert.match(behaviour, /_exit_tree/);
assert.match(behaviour, /status:\s*"exited_tree"/);
assert.match(behaviour, /startedHandles/);

(async () => {
  const sdk = await import("../dist/js-core/index.js");
  const events = [];
  class PanelBehaviour extends sdk.GodotBehaviour {
    async Awake() {
      events.push(["Awake", this.node.handle]);
    }
    async Start() {
      events.push(["Start", this.node.handle]);
    }
    async Update(delta) {
      events.push(["Update", delta]);
    }
    async OnDestroy() {
      events.push(["OnDestroy", this.node.handle]);
    }
    async OnExitTree() {
      events.push(["OnExitTree", this.node.handle]);
    }
  }

  const bridge = { call() { return null; } };
  const registry = new sdk.GodotBehaviourRegistry().register("PanelBehaviour", PanelBehaviour);
  const host = new sdk.GodotJsBehaviourHost(registry.factories, bridge);
  const nativePanel = {
    __godotType: "TypedObjectRef",
    call() {},
    getInstanceId() { return "panel"; },
  };

  assert.deepEqual(
    host.registerTypedInstance("panel", {
      className: "PanelBehaviour",
      object: nativePanel,
    }),
    { status: "registered", handle: "panel" },
  );
  assert.equal(host.getInstance("panel").node.nativeObject, nativePanel);
  assert.deepEqual(
    await host.dispatchTypedLifecycle("panel", 1),
    { status: "started", handle: "panel" },
  );
  assert.deepEqual(
    await host.dispatchTypedLifecycle("panel", 1),
    { status: "already_started", handle: "panel" },
  );
  assert.deepEqual(await host.dispatchTypedLifecycle("panel", 2, [0.25]), { status: "updated", handle: "panel" });
  assert.deepEqual(await host.dispatchTypedLifecycle("panel", 5, []), { status: "exited_tree", handle: "panel" });
  assert.ok(host.getInstance("panel") instanceof PanelBehaviour);
  assert.deepEqual(await host.unregisterTypedInstance("panel"), { status: "destroyed", handle: "panel" });
  assert.deepEqual(events, [
    ["Awake", "panel"],
    ["Start", "panel"],
    ["Update", 0.25],
    ["OnExitTree", "panel"],
    ["OnDestroy", "panel"],
  ]);
  console.log("ScriptLanguage typed lifecycle regression passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
