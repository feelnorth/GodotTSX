import assert from "node:assert/strict";

import {
  GodotTypedApi,
  createMemoryTypedBindingBridge,
  dispatchTypedSignalCallback,
} from "../dist/js-core/index.js";
import { Node } from "../dist/js-core/generated/godot.typed.generated.js";
import { GODOT_TYPED_SIGNAL_IDS } from "../dist/js-core/generated/godot.typed.ids.js";

const bridge = createMemoryTypedBindingBridge();
new GodotTypedApi(bridge);

const node = new Node();
const nativeNode = node.toNativeTypedObject();
const readySignalId = GODOT_TYPED_SIGNAL_IDS["Node.ready"];
const received = [];
const callback = (...args) => received.push(args);

node.connectReady(callback);
const firstConnection = bridge.signalConnections.at(-1);
assert.ok(firstConnection);
assert.equal(firstConnection.signalId, readySignalId);
assert.match(firstConnection.callbackId, /^jsb_signal_cb_\d+$/);

node.connectReady(callback);
assert.equal(
  bridge.signalConnections.length,
  1,
  "同一 native object、signal 和 Function 身份不得重复创建 native 连接。",
);
assert.equal(node.isReadyConnected(callback), true);
assert.equal(
  dispatchTypedSignalCallback({ callbackId: firstConnection.callbackId, args: [41] }),
  true,
);
assert.deepEqual(received, [[41]]);

assert.equal(
  bridge.disconnectObjectSignal(nativeNode, readySignalId, firstConnection.callbackId),
  true,
);
assert.equal(node.isReadyConnected(callback), false);
assert.equal(
  dispatchTypedSignalCallback({ callbackId: firstConnection.callbackId, args: [] }),
  false,
  "native 已断开时必须同步撤销 JS callback 强引用。",
);

node.connectReady(callback);
const reconnected = bridge.signalConnections.at(-1);
assert.equal(reconnected.callbackId, firstConnection.callbackId);
assert.equal(dispatchTypedSignalCallback({ callbackId: reconnected.callbackId, args: [] }), true);

node.free();
assert.equal(bridge.freedObjectCount, 1);
assert.equal(
  dispatchTypedSignalCallback({ callbackId: reconnected.callbackId, args: [] }),
  false,
  "对象 free 提交后必须释放其 signal callback 注册。",
);

console.log("Godot direct typed signal callback registry regression passed.");
