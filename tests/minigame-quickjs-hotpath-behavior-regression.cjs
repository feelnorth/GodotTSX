#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");

async function main() {
  const sdk = await import(pathToFileURL(path.join(root, "dist", "js-core", "godot-typed-api.js")).href);
  const runtimeCtx = await import(pathToFileURL(path.join(root, "dist", "js-core", "godot-runtime-context.js")).href);
  const generated = await import(pathToFileURL(path.join(root, "dist", "js-core", "generated", "godot.typed.generated.js")).href);
  const ids = await import(pathToFileURL(path.join(root, "dist", "js-core", "generated", "godot.typed.ids.js")).href);

  const { Node, Node3D, Area3D, Node2D, AnimationPlayer } = generated;
  const { TypedGodotObject, Vector3, Vector2, Color, GodotTypedApi } = sdk;

  // Simulate direct-native-prototype mode where TypedGodotObject.prototype inherits from
  // a native prototype that defines getter/setter metadata properties (like QuickJS's
  // GodotTSXTypedGodotObject.prototype) and direct instances use concrete Godot prototypes.
  const origTypedProtoParent = Object.getPrototypeOf(TypedGodotObject.prototype);
  const nativeMetaProto = Object.create(origTypedProtoParent);
  const directNativeSet = new WeakSet();
  const stateByNative = new WeakMap();

  Object.defineProperty(nativeMetaProto, "nativeObject", {
    configurable: true,
    get() {
      return directNativeSet.has(this) ? this : undefined;
    },
    set(val) {
      if (directNativeSet.has(this)) return;
      Object.defineProperty(this, "nativeObject", {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    },
  });
  Object.defineProperty(nativeMetaProto, "typedClassId", {
    configurable: true,
    enumerable: true,
    get() {
      return directNativeSet.has(this) ? stateByNative.get(this).classId : undefined;
    },
    set(val) {
      if (directNativeSet.has(this)) return;
      Object.defineProperty(this, "typedClassId", {
        value: val,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    },
  });
  nativeMetaProto.__godottsxNativeFree = function () {
    const st = stateByNative.get(this);
    if (!st || st.freed) throw new Error("JSB_OBJECT_DISPOSED: already freed");
    st.freed = true;
    st.freeCount += 1;
  };
  nativeMetaProto.getInstanceId = function () {
    const st = stateByNative.get(this);
    if (!st || st.freed) throw new Error("JSB_OBJECT_DISPOSED");
    return st.instanceId;
  };
  nativeMetaProto.getProperty = function (pid) {
    const st = stateByNative.get(this);
    if (!st || st.freed) throw new Error("JSB_OBJECT_DISPOSED");
    if (pid === ids.GODOT_TYPED_PROPERTY_IDS["Node.name"]) return st.name;
    if (pid === ids.GODOT_TYPED_PROPERTY_IDS["Node3D.position"]) return new Vector3(st.pos.x, st.pos.y, st.pos.z);
    return undefined;
  };
  nativeMetaProto.setProperty = function (pid, value) {
    const st = stateByNative.get(this);
    if (!st || st.freed) throw new Error("JSB_OBJECT_DISPOSED");
    st.propWrites.push([pid, value]);
    if (pid === ids.GODOT_TYPED_PROPERTY_IDS["Node.name"]) st.name = String(value);
    if (pid === ids.GODOT_TYPED_PROPERTY_IDS["Node3D.position"]) {
      if (!value || typeof value.x !== "number" || typeof value.y !== "number" || typeof value.z !== "number") {
        throw new Error("JSB_TYPE_MISMATCH");
      }
      st.pos = { x: value.x, y: value.y, z: value.z };
    }
    return undefined;
  };
  nativeMetaProto.__godottsxCallById = function (mid, ...args) {
    const st = stateByNative.get(this);
    if (!st || st.freed) throw new Error("JSB_OBJECT_DISPOSED");
    st.calls.push([mid, args]);
    if (mid === ids.GODOT_TYPED_METHOD_IDS["Node.get_name"]) return st.name;
    if (mid === ids.GODOT_TYPED_METHOD_IDS["Object.emit_signal"]) {
      if (args.length > 16) {
        throw new Error("JSB_TYPE_MISMATCH: Typed method argument count exceeds GODOTTSX_TYPED_MAX_ARGS.");
      }
      return 0;
    }
    return undefined;
  };
  nativeMetaProto.call = function () {
    return undefined;
  };

  Object.setPrototypeOf(TypedGodotObject.prototype, nativeMetaProto);

  let nextId = 1000;
  let constructCalls = 0;
  const protoByClassName = {
    Node: Node.prototype,
    Node3D: Node3D.prototype,
    Area3D: Area3D.prototype,
    Node2D: Node2D.prototype,
    AnimationPlayer: AnimationPlayer.prototype,
  };

  const mockBridge = {
    directNativeObjectInstances: true,
    constructObject(classId, className) {
      constructCalls += 1;
      const proto = protoByClassName[className] || Node3D.prototype;
      const obj = Object.create(proto);
      directNativeSet.add(obj);
      stateByNative.set(obj, {
        classId,
        className,
        instanceId: ++nextId,
        name: `${className}_${nextId}`,
        pos: { x: 0, y: 0, z: 0 },
        freed: false,
        freeCount: 0,
        calls: [],
        propWrites: [],
      });
      return obj;
    },
    callSingletonTypedMethod() { return undefined; },
    callStaticTypedMethod() { return undefined; },
    callUtilityFunction() { return undefined; },
    callBuiltinMethod() { return undefined; },
    callStaticBuiltinMethod() { return undefined; },
  };

  const prevGlobalTyped = globalThis.__godottsxTypedGodot;
  globalThis.__godottsxTypedGodot = { directNativeObjectInstances: true };
  runtimeCtx.setGodotRuntimeBridge(mockBridge);

  try {
    // 1. User subclass extends Node3D: single construct, prototype, own field, method, override + super, free
    class GameNode extends Node3D {
      constructor(tag = "base") {
        super();
        this.tag = tag;
      }
      label() {
        return 123;
      }
      getName() {
        return `game:${super.getName()}`;
      }
    }

    const beforeGameConstruct = constructCalls;
    const owned = new GameNode("hero");
    assert.equal(constructCalls - beforeGameConstruct, 1, "User subclass must construct underlying Godot object exactly once.");
    assert.equal(owned instanceof GameNode, true);
    assert.equal(owned instanceof Node3D, true);
    assert.equal(owned instanceof Node, true);
    assert.equal(owned instanceof TypedGodotObject, true);
    assert.equal(typeof owned.label, "function");
    assert.equal(owned.label(), 123);
    assert.equal(owned.tag, "hero");
    assert.equal(owned.typedClassId, ids.GODOT_TYPED_CLASS_IDS.Node3D);
    assert.match(owned.getName(), /^game:Node3D_/);
    const ownedNative = owned.toNativeTypedObject();
    assert.notEqual(ownedNative, owned, "User subclass instance must keep its own wrapper object with GameNode.prototype.");
    assert.equal(ownedNative instanceof Node3D, true);
    assert.equal(ownedNative instanceof GameNode, false);
    assert.equal(ownedNative.label, undefined);

    // 2. Two-level user inheritance (SubGameNode extends GameNode extends Node3D)
    class SubGameNode extends GameNode {
      constructor() {
        super("sub");
        this.level = 2;
      }
      label() {
        return super.label() + 1;
      }
    }
    const beforeSubConstruct = constructCalls;
    const sub = new SubGameNode();
    assert.equal(constructCalls - beforeSubConstruct, 1, "Two-level user subclass must construct underlying Godot object exactly once.");
    assert.equal(sub instanceof SubGameNode, true);
    assert.equal(sub instanceof GameNode, true);
    assert.equal(sub instanceof Node3D, true);
    assert.equal(sub.label(), 124);
    assert.equal(sub.tag, "sub");
    assert.equal(sub.level, 2);
    sub.free();
    assert.equal(stateByNative.get(sub.toNativeTypedObject()).freeCount, 1);

    // 3. Built-in nodes return direct native objects & shared Node3D.prototype is unpolluted
    const beforePlainConstruct = constructCalls;
    const plain = new Node3D();
    assert.equal(constructCalls - beforePlainConstruct, 1);
    assert.equal(directNativeSet.has(plain), true, "Direct new Node3D() must stay wrapperless.");
    assert.equal(plain instanceof Node3D, true);
    assert.equal(plain instanceof GameNode, false);
    assert.equal(plain.label, undefined);
    const area = new Area3D();
    assert.equal(directNativeSet.has(area), true, "Direct built-in subclass new Area3D() must stay wrapperless.");
    assert.equal(area instanceof Area3D, true);
    assert.equal(area instanceof Node3D, true);

    // 4. wrapObject preserves direct native built-ins and still wraps user subclasses
    const api = new GodotTypedApi(mockBridge);
    const rawEngineNode = mockBridge.constructObject(ids.GODOT_TYPED_CLASS_IDS.Node3D, "Node3D");
    assert.equal(api.wrapObject(Node3D, rawEngineNode), rawEngineNode);
    const wrappedAsGame = api.wrapObject(GameNode, rawEngineNode);
    assert.equal(wrappedAsGame instanceof GameNode, true);
    assert.equal(wrappedAsGame.label(), 123);
    assert.equal(wrappedAsGame.toNativeTypedObject(), rawEngineNode);

    // 5. Free on user subclass frees native backing once and subsequent access fails disposed
    owned.free();
    assert.equal(stateByNative.get(ownedNative).freeCount, 1);
    assert.throws(() => owned.getInstanceId(), /JSB_OBJECT_DISPOSED/);
    plain.free();
    area.free();

    // 6. SDK property & signal argument encoding (single call, throw propagates without writeback/dispatch)
    const target = new Node3D();
    let encCalls = 0;
    target.position = {
      toGodotVariant() {
        encCalls += 1;
        return new Vector3(4, 5, 6).toGodotVariant();
      },
    };
    assert.equal(encCalls, 1);
    assert.equal(target.position.x, 4);

    let throwCalls = 0;
    const writesBeforeThrow = stateByNative.get(target).propWrites.length;
    assert.throws(() => {
      target.position = {
        toGodotVariant() {
          throwCalls += 1;
          throw new Error("ENCODER_STOP");
        },
      };
    }, /ENCODER_STOP/);
    assert.equal(throwCalls, 1);
    assert.equal(stateByNative.get(target).propWrites.length, writesBeforeThrow);

    const anim = new AnimationPlayer();
    let sigEncCalls = 0;
    anim.emitSignal("animation_changed", {
      toGodotVariant() {
        sigEncCalls += 1;
        return "idle";
      },
    }, "run");
    assert.equal(sigEncCalls, 1);
    const lastEmit = stateByNative.get(anim).calls.at(-1);
    assert.deepEqual(lastEmit[1], ["animation_changed", "idle", "run"]);

    let sigThrowCalls = 0;
    const callsBeforeThrow = stateByNative.get(anim).calls.length;
    assert.throws(() => {
      anim.emitSignal("animation_changed", {
        toGodotVariant() {
          sigThrowCalls += 1;
          throw new Error("ENCODER_STOP");
        },
      }, "run");
    }, /ENCODER_STOP/);
    assert.equal(sigThrowCalls, 1);
    assert.equal(stateByNative.get(anim).calls.length, callsBeforeThrow);

    // 7. Signal max argument boundary: 14 & 15 payload args succeed, 16 rejected
    assert.equal(anim.emitSignal("custom", ...Array(14).fill(7)), 0);
    assert.equal(anim.emitSignal("custom", ...Array(15).fill(7)), 0);
    assert.throws(() => anim.emitSignal("custom", ...Array(16).fill(7)), /GODOTTSX_TYPED_MAX_ARGS/);

    // 8. Proxy getPrototypeOf / prototype getOwnPropertyDescriptor throws & direct toNativeTypedObject override in SDK
    {
      let traps = 0;
      let enc = 0;
      const propErr = new Error("PROP_STOP");
      const proxyVal = new Proxy(
        {
          toGodotVariant() {
            enc += 1;
            return new Vector3(98, 97, 96).toGodotVariant();
          },
        },
        {
          getPrototypeOf() {
            traps += 1;
            throw propErr;
          },
        },
      );
      const writesBefore = stateByNative.get(target).propWrites.length;
      assert.throws(() => {
        target.position = proxyVal;
      }, (err) => err === propErr);
      assert.equal(traps, 1);
      assert.equal(enc, 0);
      assert.equal(stateByNative.get(target).propWrites.length, writesBefore);

      traps = 0;
      enc = 0;
      const descErr = new Error("DESC_STOP");
      const guardedProto = new Proxy(
        {},
        {
          getOwnPropertyDescriptor() {
            traps += 1;
            throw descErr;
          },
        },
      );
      const guardedObj = Object.create(guardedProto);
      Object.defineProperty(guardedObj, "toGodotVariant", {
        value() {
          enc += 1;
          return "idle";
        },
      });
      const callsBefore = stateByNative.get(anim).calls.length;
      assert.throws(() => {
        anim.emitSignal("animation_changed", guardedObj, "run");
      }, (err) => err === descErr);
      assert.equal(traps, 1);
      assert.equal(enc, 0);
      assert.equal(stateByNative.get(anim).calls.length, callsBefore);

      const directArg = new Node3D();
      const altArg = new Node3D();
      let ovCalls = 0;
      const ovErr = new Error("OVERRIDE_STOP");
      Object.defineProperty(directArg, "toNativeTypedObject", {
        configurable: true,
        value() {
          ovCalls += 1;
          throw ovErr;
        },
      });
      const callsBeforeOv = stateByNative.get(anim).calls.length;
      assert.throws(() => {
        anim.emitSignal("body_entered", directArg);
      }, (err) => err === ovErr);
      assert.equal(ovCalls, 1);
      assert.equal(stateByNative.get(anim).calls.length, callsBeforeOv);

      ovCalls = 0;
      Object.defineProperty(directArg, "toNativeTypedObject", {
        configurable: true,
        value() {
          ovCalls += 1;
          return altArg;
        },
      });
      assert.equal(anim.emitSignal("body_entered", directArg), 0);
      assert.equal(ovCalls, 1);
      assert.equal(stateByNative.get(anim).calls.at(-1)[1][1], altArg);
      directArg.free();
      altArg.free();
    }

    // 9. Signal callback lookup & removal hook
    const removedIds = [];
    globalThis.__godottsxOnSdkSignalCallbackRemoved = (id) => removedIds.push(id);
    const cbId = sdk.registerTypedSignalCallback((x) => x * 2);
    assert.equal(sdk.getTypedSignalCallback(cbId)(21), 42);
    assert.equal(sdk.unregisterTypedSignalCallback(cbId), true);
    assert.equal(sdk.getTypedSignalCallback(cbId), undefined);
    assert.deepEqual(removedIds, [cbId]);
    delete globalThis.__godottsxOnSdkSignalCallbackRemoved;

    target.free();
    anim.free();
    console.log("[PASS] minigame-quickjs-hotpath-behavior-regression (all executable SDK & subclass behavior checks passed)");
  } finally {
    Object.setPrototypeOf(TypedGodotObject.prototype, origTypedProtoParent);
    if (prevGlobalTyped === undefined) {
      delete globalThis.__godottsxTypedGodot;
    } else {
      globalThis.__godottsxTypedGodot = prevGlobalTyped;
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
