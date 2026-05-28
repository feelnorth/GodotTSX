import assert from "node:assert/strict";
import {
  GodotBehaviour,
  GodotBehaviourRegistry,
  GodotJsBehaviourHost,
  createGodotBehaviourContext,
} from "../dist/js-core/index.js";

const events = [];
const calls = [];
const bridge = {
  call(op, params) {
    calls.push({ op, params });
    return null;
  },
};

class CommercialPanel extends GodotBehaviour {
  async Awake() {
    this.context.recordEvent("panel-awake", { handle: this.node.handle });
  }

  async Start() {
    await this.node.call("show", []);
    this.context.recordEvent("panel-started");
  }

  async OnDestroy() {
    this.context.recordEvent("panel-destroyed");
  }
}

const registry = new GodotBehaviourRegistry().register("CommercialPanel", CommercialPanel);
const context = createGodotBehaviourContext(bridge, {
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});
const host = new GodotJsBehaviourHost(registry.factories, bridge, context);

assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.start",
    payload: {
      className: "CommercialPanel",
      handle: "panel",
      object: { __godotType: "ObjectRef", handle: "panel", className: "Control" },
    },
  }),
  { status: "started", handle: "panel" },
);

assert.deepEqual(events.map(event => event.type), ["panel-awake", "panel-started"]);
assert.deepEqual(events[0].detail, { handle: "panel" });
assert.deepEqual(calls.at(-1), {
  op: "papi.object.call",
  params: {
    target: "panel",
    method: "show",
    args: [],
  },
});

assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.destroy",
    payload: { handle: "panel" },
  }),
  { status: "destroyed", handle: "panel" },
);
assert.deepEqual(events.map(event => event.type), ["panel-awake", "panel-started", "panel-destroyed"]);
assert.equal(host.getInstance("panel"), undefined);
assert.deepEqual(
  await host.dispatchEvent({
    type: "godot.behaviour.destroy",
    payload: { handle: "panel" },
  }),
  { status: "missing_instance", handle: "panel" },
);

console.log("Godot behaviour runtime regression passed.");
