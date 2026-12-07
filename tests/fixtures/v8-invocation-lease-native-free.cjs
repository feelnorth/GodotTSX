"use strict";
const ctx = require("./godottsx/godot-runtime-context.js");
const api = require("./godottsx/godot-typed-api.js");
const sdk = require("./godottsx/generated/godot.typed.generated.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
require("./godottsx/generated/godot.full.generated.js");
const {Node3D} = sdk;
let receiver = null;
let callbackCount = 0;
let callbackError = "";
globalThis.__invocationLeaseHealth = () => ({ok: true});

function check() {
  receiver = new Node3D();
  const child = new Node3D();
  receiver.addChild(child);
  const destroyDuringNativeCallback = () => {
    callbackCount += 1;
    try { receiver.free(); } catch (error) { callbackError = String(error?.message || error); }
  };
  receiver.connect("property_list_changed", destroyDuringNativeCallback);
  let outerError = "";
  try { receiver.notifyPropertyListChanged(); }
  catch (error) { outerError = String(error?.message || error); }
  return {
    callbackCount,
    callbackError,
    outerError,
    disposedAfterCall: (() => {
      try { receiver.getChildCount(); return false; } catch { return true; }
    })(),
    ok: callbackCount === 1 && outerError.includes("JSB_OBJECT_DISPOSED") &&
      callbackError === "" && receiver !== null,
  };
}

globalThis.__godottsxNativeDispatch = event =>
  event.type === "lease.check" ? check() : {ok: false, error: "unexpected event"};
