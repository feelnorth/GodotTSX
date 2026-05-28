import assert from "node:assert/strict";

import {
  createEditorTsHostMessage,
  isEditorTsHostMessage,
  validateEditorTsHostMessage,
  GodotJsBehaviourHost,
  GodotObjectRef,
  toGodotVariant,
  vector3,
} from "../dist/js-core/index.js";

const eventMessage = createEditorTsHostMessage("behaviour_event", {
  event: {
    type: "godot.behaviour.start",
    payload: {
      className: "ProbeBehaviour",
      handle: "probe",
      object: { __godotType: "ObjectRef", handle: "probe", className: "Node" },
    },
  },
});
assert.equal(isEditorTsHostMessage(eventMessage), true);
assert.deepEqual(validateEditorTsHostMessage(eventMessage), []);
assert.deepEqual(validateEditorTsHostMessage({ type: "api_call", id: "", payload: {} }), ["message.id is required"]);

assert.deepEqual(vector3(1, 2, 3), { __godotType: "Vector3", x: 1, y: 2, z: 3 });
assert.deepEqual(toGodotVariant({ velocity: vector3(1, 2, 3) }), {
  velocity: { __godotType: "Vector3", x: 1, y: 2, z: 3 },
});

const calls = [];
const bridge = {
  call(op, params) {
    calls.push({ op, params });
    return { ok: true };
  },
};
const events = [];
const host = new GodotJsBehaviourHost({
  ProbeBehaviour(object, context) {
    return {
      Start() {
        context.recordEvent?.("probe-started", object.toVariant());
      },
      Update(delta) {
        context.recordEvent?.("probe-updated", { delta });
      },
      OnTriggerEnter(other) {
        return object.call("touch", [other]);
      },
    };
  },
}, bridge, {
  bridge,
  input: { mouseDown: false, mouseUp: false, touchCount: 0 },
  now: () => 1000,
  setTimeout: () => 1,
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});

await host.dispatchEvent(eventMessage.payload.event);
await host.dispatchEvent({ type: "wechat.touch_start", payload: { touches: [{ identifier: 1 }] } });
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "probe", delta: 0.016 } });
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "probe",
    other: { __godotType: "ObjectRef", handle: "trigger", className: "Area3D" },
  },
});

assert.equal(host.snapshot.instanceCount, 1);
assert.equal(host.context.input.touchCount, 1);
assert.deepEqual(events.map(event => event.type), ["probe-started", "probe-updated"]);
assert.equal(calls[0].op, "papi.object.call");
assert.equal(calls[0].params.method, "touch");
assert.equal(new GodotObjectRef(bridge, "node", "Node").toVariant().handle, "node");

console.log("Editor TS Host protocol regression passed.");
