import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runCommercialMiniGameSample } from "../sample-game/commercial-mini-game.mjs";
import { Color, Vector2 } from "../dist/js-core/godot-api.js";
import { WeChatGodotWasmBridgeTransport } from "../wechat-host/godot-wasm-transport.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

function createCommercialDispatcherMock() {
  const objects = new Map();
  const calls = [];

  function ensure(handle) {
    if (!objects.has(handle)) {
      objects.set(handle, { handle, children: [], props: {} });
    }
    return objects.get(handle);
  }

  return {
    objects,
    calls,
    dispatchJson(json) {
      const command = JSON.parse(json);
      assert.equal(command.type, "api_call");
      const { op, params } = command.payload;
      calls.push(op);
      switch (op) {
        case "papi.node.get":
          ensure(params.handle).className = "Node";
          return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle, className: "Node" } };
        case "papi.class.create":
          ensure(params.handle).className = params.className;
          return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle, className: params.className } };
        case "papi.object.set":
          ensure(params.target).props[params.property] = params.value;
          return { ok: true, commandId: command.id };
        case "papi.object.call": {
          const target = ensure(params.target);
          target.lastCall = { method: params.method, args: params.args };
          if (params.method === "add_child") {
            target.children.push(params.args[0].handle);
            return { ok: true, commandId: command.id, value: null };
          }
          if (params.method === "exists") {
            return { ok: true, commandId: command.id, value: true };
          }
          if (params.method === "is_action_pressed") {
            return { ok: true, commandId: command.id, value: false };
          }
          if (params.method === "get_ticks_msec") {
            return { ok: true, commandId: command.id, value: 123456 };
          }
          if (params.method === "instantiate") {
            const handle = `inst_${params.target}`;
            ensure(handle).className = "Node";
            return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle, className: "Node" } };
          }
          return { ok: true, commandId: command.id, value: null };
        }
        case "papi.object.is_valid":
          return { ok: true, commandId: command.id, value: dispatcher.objects.has(params.target) };
        case "papi.resource.load":
          ensure(params.handle).className = params.typeHint;
          return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle, className: params.typeHint } };
        case "papi.singleton.get":
          ensure(params.handle).className = params.typeHint;
          return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle, className: params.typeHint } };
        case "papi.signal.connect":
          ensure(params.target).signal = params.signalName;
          return { ok: true, commandId: command.id, value: { callbackId: params.callbackId, signalName: params.signalName } };
        default:
          return { ok: true, commandId: command.id, value: null };
      }
    },
  };
}

const dispatcher = createCommercialDispatcherMock();
const transport = new WeChatGodotWasmBridgeTransport({ dispatcher });
const sample = await runCommercialMiniGameSample(transport);

assert.equal(sample.typeChecks.title, true);
assert.equal(sample.typeChecks.button, true);
assert.equal(sample.typeChecks.player, true);
assert.ok(dispatcher.calls.includes("papi.node.get"));
assert.ok(dispatcher.calls.includes("papi.class.create"));
assert.ok(dispatcher.calls.includes("papi.object.set"));
assert.ok(dispatcher.calls.includes("papi.object.call"));
assert.ok(dispatcher.calls.includes("papi.object.is_valid"));
assert.ok(dispatcher.calls.includes("papi.resource.load"));
assert.ok(dispatcher.calls.includes("papi.singleton.get"));
assert.ok(dispatcher.calls.includes("papi.signal.connect"));
const legacyOps = [
  ["node", "create"],
  ["object", "set"],
  ["signal", "connect"],
].map(parts => parts.join("."));
assert.equal(dispatcher.calls.some(op => legacyOps.includes(op)), false);

const playerObject = dispatcher.objects.get(sample.player.handle);
assert.deepEqual(playerObject.props.position, Vector2(128, 192));
assert.deepEqual(playerObject.props.color, Color(0.3, 0.8, 0.5, 1));
assert.deepEqual(playerObject.props.size, Vector2(32, 32));
assert.equal(playerObject.signal, "gui_input");
assert.equal(sample.state.iconExists, true);
assert.equal(sample.state.pressed, false);
assert.equal(sample.state.ticks, 123456);
assert.equal(sample.state.valid, true);

const docs = fs.readFileSync(path.join(root, "docs/project/wechat-js-bridge-plan.md"), "utf8");
for (const milestone of ["M1", "M2", "M3", "M4", "M5"]) {
  assert.ok(docs.includes(milestone), `Missing commercial milestone: ${milestone}`);
}

const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
assert.ok(/commercial|商业化/i.test(readme), "README must describe commercial binding goal");
assert.ok(readme.includes("GodotPapiRuntime"), "README must mention GodotPapiRuntime");

console.log("Commercial validation passed.");
