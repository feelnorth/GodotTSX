"use strict";
const ctx = require("./jsbradge/godot-runtime-context.js");
const api = require("./jsbradge/godot-typed-api.js");
const sdk = require("./jsbradge/generated/godot.typed.generated.js");
ctx.setGodotRuntimeBridge(api.createGlobalTypedBindingBridge());
require("./jsbradge/generated/godot.full.generated.js");
globalThis.__invocationLeaseHealth = () => ({ok: true});

function check() {
  const control = sdk.Engine.getMainLoop().getRoot().getNode("NativeDestroyBoundaryControl");
  const retained = [];
  let staleRejected = 0;
  control.emitSignal("capture", "before");
  for (let cycle = 0; cycle < 128; cycle++) {
    const parent = new sdk.Node3D();
    const children = [];
    for (let index = 0; index < 8; index++) {
      const child = new sdk.Node3D();
      parent.addChild(child);
      children.push(child);
    }
    parent.free();
    retained.push(parent, ...children);
    for (const child of children) {
      try { child.getChildCount(); }
      catch (error) {
        if (!String(error?.message || error).includes("JSB_OBJECT_DISPOSED")) throw error;
        staleRejected++;
      }
    }
    if (cycle === 0 || cycle === 31 || cycle === 63 || cycle === 127) {
      control.emitSignal("capture", "after-cycle-" + cycle);
    }
  }
  // Keep all old JS wrappers alive through subsequent slot reuse, not just GC.
  let retainedRejected = 0;
  for (const old of retained) {
    try { old.getChildCount(); }
    catch (error) {
      if (!String(error?.message || error).includes("JSB_OBJECT_DISPOSED")) throw error;
      retainedRejected++;
    }
  }
  const fresh = new sdk.Node3D();
  const freshWorks = fresh.getChildCount() === 0 && !retained.includes(fresh);
  fresh.free();
  control.emitSignal("capture", "after");
  return {ok: staleRejected === 1024 && retainedRejected === 1152 && freshWorks,
    cycles:128, childrenPerCycle:8, staleRejected, retainedRejected, freshWorks};
}
globalThis.__jsbradgeNativeDispatch = event =>
  event.type === "lease.check" ? check() : {ok:false,error:"unexpected event"};
