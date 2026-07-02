import assert from "node:assert/strict";

import {
  CallableVariant,
  GodotTypedApi,
  createGodotBridgeTypedBindingBridge,
  dispatchTypedCallableCallback,
  unregisterTypedCallableCallback,
} from "../dist/js-core/index.js";
import { Tween } from "../dist/js-core/generated/godot.full.generated.js";

const calls = [];
const bridge = createGodotBridgeTypedBindingBridge({
  call(op, params) {
    calls.push({ op, params });
    return { ok: true, value: undefined };
  },
});
new GodotTypedApi(bridge);

const tween = new Tween(101);
let invoked = false;
tween.tweenCallback(() => {
  invoked = true;
  return "ok";
});

const functionArg = calls.at(-1)?.params.args[0];
assert.equal(functionArg.__godotType, "Callable");
assert.match(functionArg.callbackId, /^jsb_callable_cb_\d+$/);
assert.equal(dispatchTypedCallableCallback({ callbackId: functionArg.callbackId, args: [1, 2] }), "ok");
assert.equal(invoked, true);
assert.equal(unregisterTypedCallableCallback(functionArg.callbackId), true);

const targetCallable = new CallableVariant({ __godotType: "TypedObjectRef", handle: 7 }, "play");
tween.tweenCallback(targetCallable);
const targetArg = calls.at(-1)?.params.args[0];
assert.equal(targetArg.__godotType, "Callable");
assert.equal(targetArg.method, "play");
assert.equal(targetArg.target.__godotType, "TypedObjectRef");

console.log("Godot Callable parameter closure regression passed.");
