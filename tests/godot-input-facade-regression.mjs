import assert from "node:assert/strict";

import {
  GeneratedGodotApi as GodotGeneratedApi,
  GodotApiClient,
  GodotBridgeHost,
  bridgeOk,
  createGodotPapiRuntime,
} from "../dist/js-core/index.js";

function createMemoryBridgeHost() {
  const calls = [];
  const host = new GodotBridgeHost({
    send(command) {
      assert.equal(command.type, "api_call");
      const { op, params } = command.payload;
      calls.push({ op, params });

      if (op === "papi.singleton.get") {
        return bridgeOk(command.id, {
          __godotType: "ObjectRef",
          handle: params.handle,
          className: params.typeHint,
        });
      }

      if (op === "papi.object.call") {
        if (params.method === "get_touch_count") {
          return bridgeOk(command.id, 2);
        }
        return bridgeOk(command.id, true);
      }

      return bridgeOk(command.id, null);
    },
  });

  return { calls, host };
}

const memory = createMemoryBridgeHost();
const client = new GodotApiClient(memory.host);
const runtime = createGodotPapiRuntime(client);
const api = new GodotGeneratedApi(runtime);

const input = await api.getInput();
const singletonCall = memory.calls.find(call => call.op === "papi.singleton.get");
assert.ok(singletonCall, "Expected Input facade to acquire the Input singleton");
assert.equal(singletonCall.params.name, "Input");
assert.equal(singletonCall.params.typeHint, "Input");
assert.match(singletonCall.params.handle, /^papi_\d+_Input$/);
assert.equal(input.className, "Input");

assert.equal(await input.callGetMouseButtonDown(0), true);
assert.equal(await input.callGetMouseButtonUp(0), true);
assert.equal(await input.callGetMouseButton(0), true);
assert.equal(await input.callGetTouchCount(), 2);
assert.equal(await input.callIsActionPressed("shoot"), true);

const calledMethods = memory.calls
  .filter(call => call.op === "papi.object.call")
  .map(call => call.params.method);

for (const method of [
  "get_mouse_button_down",
  "get_mouse_button_up",
  "get_mouse_button",
  "get_touch_count",
  "is_action_pressed",
]) {
  assert.ok(calledMethods.includes(method), `Expected Input facade to call ${method}`);
}

console.log("Godot Input facade regression passed.");
