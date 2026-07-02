import assert from "node:assert/strict";

import {
  GodotJsBehaviourHost,
  createMemoryTypedBindingBridge,
  registerTypedSignalCallback,
} from "../dist/js-core/index.js";

const bridge = {
  call() {
    return null;
  },
};
const typedBridge = createMemoryTypedBindingBridge();
const host = new GodotJsBehaviourHost({}, bridge, { typedBridge });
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
    type: "godot.signal",
    payload: { callbackId: "missing", signalName: "pressed", args: [] },
  }),
  { status: "signal_callback_missing", callbackId: "missing" },
);
assert.deepEqual(host.receiveEvent({ type: "wechat.touch_start", payload: {} }), { status: "ignored" });

console.log("Godot behaviour signal event regression passed.");
