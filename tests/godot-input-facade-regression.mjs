import assert from "node:assert/strict";

import {
  GodotApiClient,
} from "../dist/js-core/godot-api.js";
import { GeneratedGodotApi as GodotGeneratedApi } from "../dist/js-core/generated/godot.generated.js";
import { GodotBridgeHost } from "../dist/js-core/bridge-host.js";
import { bridgeOk } from "../dist/js-core/bridge-protocol.js";
import { createGodotPapiRuntime } from "../dist/js-core/godot-papi-runtime.js";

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
        if (params.method === "get_touch_position") {
          return bridgeOk(command.id, { __godotType: "Vector2", x: 12, y: 34 });
        }
        if (params.method === "get_touch_positions") {
          return bridgeOk(command.id, [
            { __godotType: "Vector2", x: 12, y: 34 },
            { __godotType: "Vector2", x: 56, y: 78 },
          ]);
        }
        if (params.method === "get_mouse_position") {
          return bridgeOk(command.id, { __godotType: "Vector2", x: 90, y: 123 });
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
assert.deepEqual(await input.callGetTouchPosition(0), { __godotType: "Vector2", x: 12, y: 34 });
assert.deepEqual(await input.callGetTouchPositions(), [
  { __godotType: "Vector2", x: 12, y: 34 },
  { __godotType: "Vector2", x: 56, y: 78 },
]);
assert.deepEqual(await input.callGetMousePosition(), { __godotType: "Vector2", x: 90, y: 123 });
assert.equal(await input.callGetKeyDown(32), true);
assert.equal(await input.callGetKeyUp(32), true);
assert.equal(await input.callIsKeyPressed(32), true);
assert.equal(await input.callIsPhysicalKeyPressed(32), true);
assert.equal(await input.callIsActionPressed("shoot"), true);

const calledMethods = memory.calls
  .filter(call => call.op === "papi.object.call")
  .map(call => call.params.method);

for (const method of [
  "get_mouse_button_down",
  "get_mouse_button_up",
  "get_mouse_button",
  "get_touch_count",
  "get_touch_position",
  "get_touch_positions",
  "get_mouse_position",
  "get_key_down",
  "get_key_up",
  "is_key_pressed",
  "is_physical_key_pressed",
  "is_action_pressed",
]) {
  assert.ok(calledMethods.includes(method), `Expected Input facade to call ${method}`);
}

console.log("Godot Input facade regression passed.");
