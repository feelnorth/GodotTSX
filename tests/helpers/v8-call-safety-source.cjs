"use strict";

// 只检查调用语义，不采集耗时。源码由独立 release/test-probes 进程加载。
function createV8CallSafetySource() {
  return String.raw`
function readSafetyChildCount(node) {
  return node.getChildCount();
}
function warmSafetyFastApiChunk(iterations) {
  const hot = new sdk.Node3D();
  let sink = 0;
  for (let index = 0; index < iterations; index += 1) sink += Number(readSafetyChildCount(hot));
  hot.free();
  return { ok: sink === 0, jsCallCount: iterations };
}
function runCallSafety() {
  const checks = [];
  globalThis.__godottsxCallSafetyProgress = checks;
  function ensure(condition, label) {
    if (!condition) throw new Error("call-safety: " + label);
  }
  function expectError(label, callback, expected) {
    let caught = false;
    try { callback(); } catch (error) {
      caught = true;
      const message = String(error && error.message ? error.message : error);
      ensure(message.includes(expected), label + " wrong error: " + message);
    }
    ensure(caught, label + " did not reject");
    checks.push(label);
  }

  const hot = new sdk.Node3D();
  const readCount = readSafetyChildCount;
  let sink = 0;
  for (let index = 0; index < 20000; index += 1) sink += Number(readCount(hot));
  ensure(sink === 0, "hot scalar result");
  // Detached Node returns 0 in Godot's get_process_delta_time implementation.
  // Cover the double-return carrier as well as the existing int/bool paths.
  ensure(hot.getProcessDeltaTime() === 0, "zero-argument float result");
  checks.push("zeroArgFloatResult");
  hot.free();
  expectError("hotDisposedReceiver", () => readCount(hot), "JSB_OBJECT_DISPOSED");
  expectError("disposedBoolReceiver", () => hot.isInsideTree(), "JSB_OBJECT_DISPOSED");
  expectError("disposedFloatReceiver", () => hot.getProcessDeltaTime(), "JSB_OBJECT_DISPOSED");

  const parent = new sdk.Node3D();
  const child = new sdk.Node3D();
  const live = new sdk.Node3D();
  parent.addChild(child);
  parent.free();
  // 全部在同一次 JS dispatch 内执行，不能靠下一帧/safepoint 帮忙。
  expectError("cascadeReceiverBeforeDrain", () => child.getChildCount(), "JSB_OBJECT_DISPOSED");
  expectError("cascadePropertyBeforeDrain", () => child.processMode, "JSB_OBJECT_DISPOSED");
  expectError("cascadeArgumentBeforeDrain", () => live.addChild(child), "JSB_OBJECT_DISPOSED");
  ensure(live.getChildCount() === 0, "stale argument mutated live parent");
  let resource = new sdk.Resource();
  // 普通 callback 的现行契约以 METHOD_NOT_BOUND 拒绝不属于该 receiver class 的绑定。
  expectError("borrowedWrongClass", () => live.getChildCount.call(resource), "JSB_METHOD_NOT_BOUND");
  resource = null;
  live.free();

  const source = new sdk.Node3D();
  const attached = new sdk.Node3D();
  const branch = new sdk.Node3D();
  const leaf = new sdk.Node3D();
  branch.addChild(leaf);
  let callbacks = 0;
  let callbackFailure = "";
  const onOrderChanged = () => {
    callbacks += 1;
    if (callbacks !== 1) return;
    try {
      branch.free();
      expectError("nestedCascadeBeforeDrain", () => leaf.getChildCount(), "JSB_OBJECT_DISPOSED");
    } catch (error) {
      callbackFailure = String(error && error.message ? error.message : error);
    }
  };
  source.connect("child_order_changed", onOrderChanged);
  for (let index = 0; index < 128; index += 1) {
    source.addChild(attached);
    source.removeChild(attached);
  }
  ensure(callbacks === 256, "synchronous engine callbacks: " + callbacks);
  ensure(callbackFailure === "", callbackFailure);
  source.disconnect("child_order_changed", onOrderChanged);
  source.free();
  attached.free();
  checks.push("synchronousEngineCallbacks");

  const converting = new sdk.Node3D();
  let replacement = null;
  let getterCalls = 0;
  const value = new api.Vector3(1, 2, 3);
  Object.defineProperty(value, "x", {
    configurable: true,
    get() {
      getterCalls += 1;
      if (getterCalls === 1) {
        converting.free();
        replacement = new sdk.Node3D();
      }
      return 1;
    },
  });
  expectError("conversionGenerationRevalidation", () => { converting.position = value; }, "JSB_OBJECT_DISPOSED");
  ensure(getterCalls > 0 && replacement !== null, "conversion getter was not executed");
  const position = replacement.position;
  ensure(Number(position.x) === 0 && Number(position.y) === 0 && Number(position.z) === 0,
    "old call wrote into replacement");
  replacement.free();
  checks.push("replacementUnchanged");

  const tagged = new sdk.Node3D();
  const taggedOrder = [];
  let taggedTypeReads = 0;
  const normalTaggedVector = {
    get __godotType() {
      taggedOrder.push("tag");
      taggedTypeReads += 1;
      Object.defineProperty(this, "__godotType", {
        configurable: true,
        get() {
          taggedOrder.push("tag-again");
          taggedTypeReads += 1;
          throw new Error("normal Vector3 tag read twice");
        },
      });
      return "Vector3";
    },
    get x() { taggedOrder.push("x"); return 11; },
    get y() { taggedOrder.push("y"); return 12; },
    get z() { taggedOrder.push("z"); return 13; },
  };
  tagged.setPosition2(normalTaggedVector);
  let taggedPosition = tagged.getPosition2();
  ensure(taggedOrder.join(",") === "tag,x,y,z",
    "normal Vector3 tag/getter order changed: " + taggedOrder.join(","));
  ensure(taggedTypeReads === 1, "normal Vector3 tag getter read more than once: " + taggedTypeReads);
  const redefinedTag = Object.getOwnPropertyDescriptor(normalTaggedVector, "__godotType");
  ensure(redefinedTag && typeof redefinedTag.get === "function" && !("value" in redefinedTag),
    "tag getter could not redefine input tag with an observable getter");
  ensure(Number(taggedPosition.x) === 11 && Number(taggedPosition.y) === 12 && Number(taggedPosition.z) === 13,
    "normal Vector3 tag changed setPosition result");

  const unknownOrder = [];
  tagged.setPosition2({
    get __godotType() { unknownOrder.push("tag"); return "UnknownVector"; },
    get x() { unknownOrder.push("x"); return 21; },
    get y() { unknownOrder.push("y"); return 22; },
    get z() { unknownOrder.push("z"); return 23; },
  });
  taggedPosition = tagged.getPosition2();
  ensure(unknownOrder.join(",") === "tag,x,y,z",
    "unknown tag stopped structural Vector3 path: " + unknownOrder.join(","));
  ensure(Number(taggedPosition.x) === 21 && Number(taggedPosition.y) === 22 && Number(taggedPosition.z) === 23,
    "unknown tag changed setPosition result");

  const nonStringOrder = [];
  tagged.setPosition2({
    get __godotType() { nonStringOrder.push("tag"); return 37; },
    get x() { nonStringOrder.push("x"); return 31; },
    get y() { nonStringOrder.push("y"); return 32; },
    get z() { nonStringOrder.push("z"); return 33; },
  });
  taggedPosition = tagged.getPosition2();
  ensure(nonStringOrder.join(",") === "tag,x,y,z",
    "non-string tag stopped structural Vector3 path: " + nonStringOrder.join(","));
  ensure(Number(taggedPosition.x) === 31 && Number(taggedPosition.y) === 32 && Number(taggedPosition.z) === 33,
    "non-string tag changed setPosition result");

  const throwingTagOrder = [];
  expectError("builtinTagGetterStops", () => tagged.setPosition2({
    get __godotType() { throwingTagOrder.push("tag"); throw new Error("builtin-tag-stop"); },
    get x() { throwingTagOrder.push("x"); return 41; },
    get y() { throwingTagOrder.push("y"); return 42; },
    get z() { throwingTagOrder.push("z"); return 43; },
  }), "builtin-tag-stop");
  ensure(throwingTagOrder.join(",") === "tag",
    "tag getter failure continued into structural getters: " + throwingTagOrder.join(","));

  const throwingXOrder = [];
  expectError("builtinXGetterStops", () => tagged.setPosition2({
    get __godotType() { throwingXOrder.push("tag"); return "Vector3"; },
    get x() { throwingXOrder.push("x"); throw new Error("builtin-x-stop"); },
    get y() { throwingXOrder.push("y"); return 52; },
    get z() { throwingXOrder.push("z"); return 53; },
  }), "builtin-x-stop");
  ensure(throwingXOrder.join(",") === "tag,x",
    "x getter failure continued into later getters: " + throwingXOrder.join(","));
  tagged.free();
  // Check a complete native method (two arguments), including the later getter
  // when an earlier argument has the wrong type, without changing timing loops.
  const nativeTarget = new sdk.Node3D();
  const lateNativeOrder = [];
  let lateNativeError = "";
  try { nativeTarget.rotate(false, {
    __godotType: "Vector3", get x() { lateNativeOrder.push("late"); return 1; }, y: 2, z: 3,
  }); } catch (error) { lateNativeError = String(error.message || error); }
  ensure(lateNativeError.includes("JSB_TYPE_MISMATCH") && lateNativeOrder.join(",") === "late",
    "native type rejection changed later getter observation");
  nativeTarget.free();
  checks.push("builtinTagStructuralFallbacks", "builtinGetterOrder");
  return { ok: true, checks, callbacks, getterCalls, jsCallCount: 20000 };
}
`;
}

module.exports = { createV8CallSafetySource };
