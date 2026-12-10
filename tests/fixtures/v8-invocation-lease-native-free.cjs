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
  // The 2026-10-26 owned-value completion contract supersedes the 09-22
  // assertion: a successful void call can retire its receiver in a signal.
  try { receiver.notifyPropertyListChanged(); }
  catch (error) { outerError = String(error?.message || error); }
  let accessErrorCode = "";
  let accessError = "";
  try { receiver.getChildCount(); }
  catch (error) {
    accessError = String(error?.message || error);
    accessErrorCode = accessError.match(/^JSB_TYPED_BINDING_CALLBACK_FAILED:(JSB_[A-Z_]+):/)?.[1]
      || error?.code || "";
  }
  return {
    callbackCount,
    callbackError,
    outerError,
    accessError,
    accessErrorCode,
    ok: callbackCount === 1 && callbackError === "" && outerError === "" &&
      accessErrorCode === "JSB_OBJECT_DISPOSED",
  };
}

globalThis.__godottsxNativeDispatch = event =>
  event.type === "lease.check" ? check() : {ok: false, error: "unexpected event"};
