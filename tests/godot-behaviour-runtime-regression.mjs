import assert from "node:assert/strict";
import {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  NOTIFICATION_PREDELETE,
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
  async _ready() {
    this.context.recordEvent("panel-awake", { handle: this.node.handle });
    await this.node.call("show", []);
    this.context.recordEvent("panel-started");
  }

  async _exit_tree() {
    this.context.recordEvent("panel-exited-tree");
  }

  _notification(what) {
    if (what === NOTIFICATION_PREDELETE) this.context.recordEvent("panel-destroyed");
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

assert.deepEqual(await host.dispatchTypedLifecycle("panel", 7, [NOTIFICATION_PREDELETE]), { status: "notified", handle: "panel" });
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

const pending = new Map();
const cancelled = [];
const timerLog = [];
let nextId = 1;
const scheduling = {
  typedBridge,
  setTimeout(callback) {
    const id = nextId++;
    pending.set(id, callback);
    return id;
  },
  clearTimeout(id) {
    cancelled.push(id);
    pending.delete(id);
  },
};

class TimedPanel extends GodotBehaviour {
  _ready() {
    this.context.setTimeout(() => timerLog.push(this.node.handle), 1);
  }

  _exit_tree() {
    assert.equal(this.context.setTimeout(() => assert.fail("exit revived a timer"), 1), undefined);
  }

  _notification(what) {
    if (what === NOTIFICATION_PREDELETE && this.node.handle === "throwing") throw new Error("intentional cleanup error");
  }

  OnReload() {
    this.livePanel = this.node.nativeObject;
  }
}

const timed = new GodotJsBehaviourHost(new GodotBehaviourRegistry().register("TimedPanel", TimedPanel).factories, scheduling);
for (const handle of ["first", "throwing"]) {
  assert.equal(timed.registerTypedInstance(handle, {
    className: "TimedPanel", object: { ...nativePanel, getInstanceId: () => handle },
  }).status, "registered");
  assert.deepEqual(timed.dispatchNativeTypedLifecycle(handle, 1), { status: "started", handle });
}
const original = timed.getInstance("first");
const stale = pending.get(1);
assert.deepEqual(timed.dispatchNativeTypedLifecycle("first", 5), { status: "exited_tree", handle: "first" });
assert.deepEqual(cancelled, [1]);
assert.deepEqual([...pending.keys()], [2]);
assert.equal(timed.getInstance("first"), original);
assert.equal(timed.resumeTypedInstance("first").status, "entered_tree");
assert.deepEqual(timed.dispatchNativeTypedLifecycle("first", 1), { status: "already_started", handle: "first" });
original.context.setTimeout(() => timerLog.push("resumed"), 1);
stale();
pending.get(3)();
assert.deepEqual(timerLog, ["resumed"]);
assert.deepEqual(timed.restoreTypedInstancesAfterReload(["first"]), { ok: true });
assert.equal(original.livePanel, original.node.nativeObject);
assert.throws(() => timed.dispatchNativeTypedLifecycle("throwing", 7, [NOTIFICATION_PREDELETE]), /intentional cleanup error/u);
assert.equal(timed.unregisterNativeTypedInstance("throwing").status, "destroyed");
assert.deepEqual(cancelled, [1, 2]);
assert.equal(timed.getInstance("throwing"), undefined);
assert.deepEqual(timed.unregisterNativeTypedInstance("first"), { status: "destroyed", handle: "first" });

const uncancellable = new GodotJsBehaviourHost(
  new GodotBehaviourRegistry().register("TimedPanel", TimedPanel).factories,
  { typedBridge, setTimeout: scheduling.setTimeout },
);
uncancellable.registerTypedInstance("uncancellable", { className: "TimedPanel", object: nativePanel });
uncancellable.dispatchNativeTypedLifecycle("uncancellable", 1);
uncancellable.dispatchNativeTypedLifecycle("uncancellable", 5);
uncancellable.resumeTypedInstance("uncancellable");
pending.get(4)();
assert.deepEqual(timerLog, ["resumed"]);
assert.equal(uncancellable.unregisterNativeTypedInstance("uncancellable").status, "destroyed");

console.log("Godot behaviour runtime regression passed.");
