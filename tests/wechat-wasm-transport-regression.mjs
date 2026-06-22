import assert from "node:assert/strict";

import { createBridgeCommand } from "../dist/js-core/bridge-protocol.js";
import { createCommercialMiniGameRuntime } from "../wechat-host/game.js";
import { WeChatGodotWasmBridgeTransport } from "../wechat-host/godot-wasm-transport.js";

function okFromJson(json, value = null) {
  const command = JSON.parse(json);
  return { ok: true, commandId: command.id, value };
}

function papiCommand(method) {
  return createBridgeCommand("api_call", {
    op: "papi.object.call",
    params: { target: "root", method, args: [] },
  });
}

const queuedTransport = new WeChatGodotWasmBridgeTransport({ timeoutMs: 1000 });
const first = papiCommand("first");
const second = papiCommand("second");
const firstResultPromise = queuedTransport.send(first);
const secondResultPromise = queuedTransport.send(second);

assert.equal(queuedTransport.isReady(), false);
assert.equal(queuedTransport.pendingCount(), 2);
assert.deepEqual(queuedTransport.debugSnapshot().pendingCount, 2);

const replayed = [];
const readyPromise = queuedTransport.waitUntilReady(1000);
const replayResults = await queuedTransport.attachDispatcher({
  async dispatchJson(json) {
    replayed.push(JSON.parse(json).payload.params.method);
    return okFromJson(json, replayed.length);
  },
});

assert.equal(await readyPromise, true);
assert.deepEqual(replayed, ["first", "second"]);
assert.deepEqual(
  replayResults.map(result => result.value),
  [1, 2],
);
assert.equal((await firstResultPromise).value, 1);
assert.equal((await secondResultPromise).value, 2);
assert.equal(queuedTransport.pendingCount(), 0);

const directTransport = new WeChatGodotWasmBridgeTransport({
  module: {
    jsbradge_dispatch_json(json) {
      return JSON.stringify(okFromJson(json, "direct"));
    },
  },
});
assert.equal((await directTransport.send(papiCommand("direct"))).value, "direct");

const objectTransport = new WeChatGodotWasmBridgeTransport({
  module: {
    jsbradge_dispatch_json(json) {
      return okFromJson(json, "object");
    },
  },
});
assert.equal((await objectTransport.send(papiCommand("object"))).value, "object");

const ccallTransport = new WeChatGodotWasmBridgeTransport({
  module: {
    ccall(name, returnType, argTypes, args) {
      assert.equal(name, "jsbradge_dispatch_json");
      assert.equal(returnType, "string");
      assert.deepEqual(argTypes, ["string"]);
      return JSON.stringify(okFromJson(args[0], "ccall"));
    },
  },
});
assert.equal((await ccallTransport.send(papiCommand("ccall"))).value, "ccall");

const asyncTransport = new WeChatGodotWasmBridgeTransport({
  dispatcher: {
    dispatchJson(json) {
      return Promise.resolve(JSON.stringify(okFromJson(json, "async")));
    },
  },
});
assert.equal((await asyncTransport.send(papiCommand("async"))).value, "async");

const parseFailTransport = new WeChatGodotWasmBridgeTransport({
  module: {
    jsbradge_dispatch_json() {
      return "{not json";
    },
  },
});
const parseFail = await parseFailTransport.send(papiCommand("bad"));
assert.equal(parseFail.ok, false);
assert.equal(parseFail.errorCode, "bridge_result_parse_failed");

const timeoutTransport = new WeChatGodotWasmBridgeTransport({ timeoutMs: 5 });
const timeoutResult = await timeoutTransport.send(papiCommand("timeout"));
assert.equal(timeoutResult.ok, false);
assert.equal(timeoutResult.errorCode, "bridge_dispatch_timeout");

const events = [];
const eventTransport = new WeChatGodotWasmBridgeTransport({
  onEvent(event) {
    events.push(event);
  },
});
eventTransport.receiveEvent(JSON.stringify({ type: "godot.signal", payload: { callbackId: "cb_1" }, timestamp: 123 }));
assert.equal(events.length, 1);
assert.equal(eventTransport.takeEvents()[0].type, "godot.signal");
const receiverRoot = {};
const uninstallReceiver = eventTransport.installGlobalEventReceiver(receiverRoot);
receiverRoot.__jsbradgeReceiveGodotEvent(JSON.stringify({ type: "godot.signal", payload: { callbackId: "cb_2" }, timestamp: 124 }));
assert.equal(eventTransport.takeEvents()[0].payload.callbackId, "cb_2");
uninstallReceiver();
assert.equal("__jsbradgeReceiveGodotEvent" in receiverRoot, false);

const runtimeBundle = createCommercialMiniGameRuntime({
  transport: new WeChatGodotWasmBridgeTransport({
    dispatcher: {
      dispatchJson(json) {
        return okFromJson(json);
      },
    },
  }),
});
assert.equal(typeof globalThis.__jsbradgeReceiveGodotEvent, "function");
globalThis.__jsbradgeReceiveGodotEvent(JSON.stringify({ type: "godot.signal", payload: { signalName: "tree_exited" }, timestamp: 455 }));
runtimeBundle.transport.receiveEvent(JSON.stringify({ type: "godot.signal", payload: { signalName: "pressed" }, timestamp: 456 }));
const hostEvents = runtimeBundle.runtime.host.takeEvents();
assert.equal(hostEvents.length, 2);
assert.equal(hostEvents[0].type, "godot.signal");
assert.deepEqual(hostEvents[0].payload, { signalName: "tree_exited" });
assert.deepEqual(hostEvents[1].payload, { signalName: "pressed" });
runtimeBundle.dispose();
assert.equal("__jsbradgeReceiveGodotEvent" in globalThis, false);

console.log("WeChat WASM transport regression passed.");
