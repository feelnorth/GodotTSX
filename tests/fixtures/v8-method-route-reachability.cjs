"use strict";
// Non-timing route proof. Runtime and SDK are copied from a sealed formal run.
const sdk = require("godottsx/godot");
const bridge = sdk.createGlobalTypedBindingBridge(globalThis);
sdk.setGodotRuntimeBridge(bridge);
globalThis.__methodRouteHealth = () => ({ok: true});

/* SEALED_RUN_METHOD_CALL */

function inspectRoute() {
  const original = sdk.Node.prototype.getChildCount;
  let facadeCalls = 0;
  const instrumentedFacade = function (...args) {
    facadeCalls += 1;
    return original.apply(this, args);
  };
  sdk.Node.prototype.getChildCount = instrumentedFacade;
  let node;
  let child;
  let attached = false;
  try {
    node = new sdk.Node3D();
    child = new sdk.Node3D();
    node.addChild(child);
    attached = true;
    const actualMethod = node.getChildCount;
    const sum = runMethodCall({methodProbeNode: node}, 8);
    const hotFacadeCalls = facadeCalls;
    // Positive control proves that our facade instrumentation actually runs.
    const control = instrumentedFacade.call({getDirectNativeObject: () => node});
    const result = {
      directNativeObjectInstances: bridge.directNativeObjectInstances,
      nativeConstructorPrototype: Object.getPrototypeOf(node) === globalThis.__godottsxTypedGodot.Node3D.prototype,
      facadeInPrototypeChain: sdk.Node.prototype.isPrototypeOf(node),
      actualMethodIsFacade: actualMethod === original || actualMethod === instrumentedFacade,
      iterations: 8,
      sum,
      hotFacadeCalls,
      positiveControlCalls: facadeCalls - hotFacadeCalls,
      positiveControlValue: Number(control),
    };
    result.ok = result.directNativeObjectInstances === true && result.nativeConstructorPrototype &&
      !result.facadeInPrototypeChain && !result.actualMethodIsFacade && sum === 8 &&
      hotFacadeCalls === 0 && result.positiveControlCalls === 1 && result.positiveControlValue === 1;
    return result;
  } finally {
    sdk.Node.prototype.getChildCount = original;
    try { if (attached) node.removeChild(child); }
    finally { try { if (child) child.free(); } finally { if (node) node.free(); } }
  }
}
globalThis.__godottsxNativeDispatch = event =>
  event.type === "route.inspect" ? inspectRoute() : {ok: false, error: "unexpected event"};
