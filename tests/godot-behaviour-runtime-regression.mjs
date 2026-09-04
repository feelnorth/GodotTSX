import assert from "node:assert/strict";
import {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  createGodotBehaviourContext,
} from "../dist/js-core/index.js";

const events = [];
const nativeCalls = [];
const nativePanel = {
  getInstanceId() {
    return "panel";
  },
  show() {
    nativeCalls.push({ method: "show", args: [] });
  },
  call() {
    throw new Error("behaviour test must use the direct named method");
  },
};
const typedBridge = {
  constructObject() {
    throw new Error("behaviour test must use the engine-returned object");
  },
  callSingletonTypedMethod() {},
  callStaticTypedMethod() {},
  callUtilityFunction() {},
  callBuiltinMethod() {},
  callStaticBuiltinMethod() {},
};

class CommercialPanel extends GodotBehaviour {
  async Awake() {
    this.context.recordEvent("panel-awake", { handle: this.node.handle });
  }

  async Start() {
    await this.node.call("show", []);
    this.context.recordEvent("panel-started");
  }

  async OnExitTree() {
    this.context.recordEvent("panel-exited-tree");
  }

  async OnDestroy() {
    this.context.recordEvent("panel-destroyed");
  }
}

const registry = new GodotBehaviourRegistry().register("CommercialPanel", CommercialPanel);
const context = createGodotBehaviourContext({
  typedBridge,
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});
const host = new GodotJsBehaviourHost(registry.factories, context);

assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.start",
    payload: {
      className: "CommercialPanel",
      handle: "panel",
      object: nativePanel,
    },
  }),
  { status: "started", handle: "panel" },
);

assert.deepEqual(events.map(event => event.type), ["panel-awake", "panel-started"]);
assert.deepEqual(events[0].detail, { handle: "panel" });
assert.deepEqual(nativeCalls, [{ method: "show", args: [] }]);
assert.deepEqual(host.snapshot, {
  instanceCount: 1,
  handles: ["panel"],
  startedInstanceCount: 1,
  startedHandles: ["panel"],
});
assert.deepEqual(
  await host.dispatchTypedLifecycle("panel", 5),
  { status: "exited_tree", handle: "panel" },
);
assert.equal(host.getInstance("panel") instanceof CommercialPanel, true);
assert.deepEqual(events.map(event => event.type), [
  "panel-awake",
  "panel-started",
  "panel-exited-tree",
]);
assert.deepEqual(
  await host.dispatchTypedLifecycle("panel", 1),
  { status: "already_started", handle: "panel" },
);

assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.destroy",
    payload: { handle: "panel" },
  }),
  { status: "destroyed", handle: "panel" },
);
assert.deepEqual(events.map(event => event.type), [
  "panel-awake",
  "panel-started",
  "panel-exited-tree",
  "panel-destroyed",
]);
assert.equal(host.getInstance("panel"), undefined);
assert.deepEqual(host.snapshot, {
  instanceCount: 0,
  handles: [],
  startedInstanceCount: 0,
  startedHandles: [],
});
assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.destroy",
    payload: { handle: "panel" },
  }),
  { status: "missing_instance", handle: "panel" },
);

console.log("Godot behaviour runtime regression passed.");
