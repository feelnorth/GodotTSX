import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GODOT_TYPED_CLASS_IDS,
  GODOT_TYPED_SIGNAL_IDS,
  GodotTypedApi,
  Node,
  createMemoryTypedBindingBridge,
  dispatchTypedSignalCallback,
} from "../dist/js-core/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const typedSource = fs.readFileSync(path.join(root, "js-core/generated/godot.typed.generated.ts"), "utf8");
assert.match(typedSource, /connectReady\(callback: TypedSignalCallback \| string\): void/);

const bridge = createMemoryTypedBindingBridge();
const api = new GodotTypedApi(bridge);
const node = api.wrapObject(Node, "node_1");
const received = [];

node.connectReady((...args) => {
  received.push(args);
});

assert.equal(bridge.signalConnections.length, 1);
const connection = bridge.signalConnections[0];
assert.equal(connection.classId, GODOT_TYPED_CLASS_IDS.Node);
assert.equal(connection.signalId, GODOT_TYPED_SIGNAL_IDS["Node.ready"]);
assert.match(connection.callbackId, /^jsb_signal_cb_\d+$/);

assert.equal(
  dispatchTypedSignalCallback({
    callbackId: connection.callbackId,
    signalName: "ready",
    args: ["payload"],
  }),
  true,
);
assert.deepEqual(received, [["payload"]]);
assert.equal(dispatchTypedSignalCallback({ callbackId: "missing", signalName: "ready", args: [] }), false);

console.log("Godot typed signal callback registry regression passed.");
