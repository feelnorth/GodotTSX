import assert from "node:assert/strict";

import {
  GodotJsBehaviourHost,
  GodotObjectRef,
  behaviourToGodotVariant,
  dispatchTypedCallableCallback,
  registerTypedCallableCallback,
  vector3,
} from "../dist/js-core/index.js";
import {
  createEditorTsHostMessage,
  isEditorTsHostMessage,
  validateEditorTsHostMessage,
} from "../dist/js-core/editor-ts-host-protocol.js";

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
assert.ok(validateEditorTsHostMessage({ type: "api_call", id: "", payload: {} }).includes("message.id is required"));
assert.ok(validateEditorTsHostMessage({ id: "missing_timestamp", type: "fatal", payload: { message: "bad" } }).includes("message.timestamp must be a finite number"));
assert.ok(
  validateEditorTsHostMessage(createEditorTsHostMessage("behaviour_event", { event: {} })).includes("payload.event.type is required"),
);

const fatalMessage = createEditorTsHostMessage("fatal", { message: "runtime crashed", stack: "stack", detail: { phase: "start" } });
assert.deepEqual(validateEditorTsHostMessage(fatalMessage), []);
assert.ok(validateEditorTsHostMessage(createEditorTsHostMessage("fatal", {})).includes("payload.message is required"));

const failedApiResult = createEditorTsHostMessage("api_result", {
  requestId: "api_1",
  ok: false,
  error: "call failed",
  errorCode: "bad_call",
  details: { method: "create_child_node" },
});
assert.deepEqual(validateEditorTsHostMessage(failedApiResult), []);
assert.equal(failedApiResult.payload.errorCode, "bad_call");
assert.deepEqual(failedApiResult.payload.details, { method: "create_child_node" });
assert.ok(
  validateEditorTsHostMessage(createEditorTsHostMessage("api_result", { requestId: "api_1", ok: false, error: "call failed" }))
    .includes("payload.errorCode is required when ok is false"),
);
assert.ok(
  validateEditorTsHostMessage(createEditorTsHostMessage("api_result", { requestId: "api_1", ok: false, errorCode: "bad_call" }))
    .includes("payload.error is required when ok is false"),
);
assert.ok(validateEditorTsHostMessage(createEditorTsHostMessage("api_result", { ok: true })).includes("payload.requestId is required"));
assert.ok(validateEditorTsHostMessage(createEditorTsHostMessage("api_result", { requestId: "api_1" })).includes("payload.ok is required"));

assert.deepEqual(validateEditorTsHostMessage(createEditorTsHostMessage("runtime_log", { level: "info", event: "started" })), []);
assert.ok(validateEditorTsHostMessage(createEditorTsHostMessage("runtime_log", { event: "started" })).includes("payload.level is required"));
assert.ok(validateEditorTsHostMessage(createEditorTsHostMessage("runtime_log", { level: "info" })).includes("payload.event is required"));

const callableMessage = createEditorTsHostMessage("godot.callable", { callbackId: "jsb_callable_cb_1", args: [1, 2] });
assert.deepEqual(validateEditorTsHostMessage(callableMessage), []);

assert.deepEqual(validateEditorTsHostMessage(createEditorTsHostMessage("api_call", { op: "papi.object.get", params: { target: "node" } })), []);
assert.ok(validateEditorTsHostMessage(createEditorTsHostMessage("api_call", { params: {} })).includes("payload.op is required"));
assert.ok(validateEditorTsHostMessage(createEditorTsHostMessage("api_call", { op: "papi.object.get", params: [] })).includes("payload.params must be an object"));

assert.deepEqual(vector3(1, 2, 3), { __godotType: "Vector3", x: 1, y: 2, z: 3 });
assert.deepEqual(behaviourToGodotVariant({ velocity: vector3(1, 2, 3) }), {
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
  now: () => 1000,
  setTimeout: () => 1,
  recordEvent(type, detail) {
    events.push({ type, detail });
  },
});

await host.dispatchEvent(eventMessage.payload.event);
const unknownEventResult = await host.dispatchEvent({ type: "legacy.platform_touch_start", payload: { touches: [{ identifier: 1 }] } });
await host.dispatchEvent({ type: "godot.behaviour.update", payload: { handle: "probe", delta: 0.016 } });
await host.dispatchEvent({
  type: "godot.behaviour.trigger_enter",
  payload: {
    handle: "probe",
    other: { __godotType: "ObjectRef", handle: "trigger", className: "Area3D" },
  },
});

assert.equal(host.snapshot.instanceCount, 1);
assert.deepEqual(unknownEventResult, { status: "ignored" });
assert.equal("input" in host.context, false);
assert.deepEqual(events.map(event => event.type), ["probe-started", "probe-updated"]);
assert.equal(calls[0].op, "typed.object.call");
assert.equal(calls[0].params.method, "touch");
assert.equal(new GodotObjectRef(bridge, "node", "Node").toVariant().handle, "node");

let callableSum = 0;
const callableCallbackId = registerTypedCallableCallback((left, right) => {
  callableSum = Number(left) + Number(right);
  return callableSum;
});
assert.equal(dispatchTypedCallableCallback({ callbackId: callableCallbackId, args: [2, 3] }), 5);
assert.deepEqual(host.receiveEvent({ type: "godot.callable", payload: { callbackId: callableCallbackId, args: [4, 5] } }), {
  status: "callable_dispatched",
  callbackId: callableCallbackId,
});
assert.equal(callableSum, 9);

console.log("Editor TS Host protocol regression passed.");
