import assert from "node:assert/strict";

import {
  GodotJsBehaviourHost,
  createMemoryTypedBindingBridge,
  dispatchTypedSignalCallback,
  registerTypedSignalCallback,
  unregisterTypedSignalCallback,
} from "../dist/js-core/index.js";

const typedBridge = createMemoryTypedBindingBridge();
const host = new GodotJsBehaviourHost({}, { typedBridge });
const received = [];
const callbackId = registerTypedSignalCallback((value) => received.push(value));

assert.deepEqual(
  host.receiveEvent({
    type: "godot.signal",
    payload: { callbackId, signalName: "pressed", args: ["ok"] },
  }),
  { status: "signal_dispatched", callbackId },
);
assert.deepEqual(received, ["ok"]);
assert.deepEqual(
  host.receiveEvent({
    type: "godot.signal.released",
    payload: { callbackId },
  }),
  { status: "ignored" },
);
assert.equal(dispatchTypedSignalCallback({ callbackId, args: [] }), true);
assert.equal(unregisterTypedSignalCallback(callbackId), true);

assert.deepEqual(
  host.receiveEvent({
    type: "godot.signal",
    payload: { callbackId: "missing", signalName: "pressed", args: [] },
  }),
  { status: "signal_callback_missing", callbackId: "missing" },
);
assert.deepEqual(host.receiveEvent({ type: "wechat.touch_start", payload: {} }), { status: "ignored" });

console.log("Godot behaviour signal event regression passed.");
