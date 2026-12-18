#!/usr/bin/env python3
"""
Executable behavior regression test for colocated QuickJS hot-path semantics
running against an explicit Godot Web + colocated QuickJS WASM fixture.

Kept separate from regular unit tests because it requires a built colocated
Web WASM template and Playwright browser runtime. If no fixture is supplied
via CLI args / environment variables, the script explicitly reports SKIPPED.
"""

import argparse
import http.server
import json
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]

PROBE_TS_SOURCE = r"""
import {
  Node,
  Node2D,
  Node3D,
  Area3D,
  AnimationPlayer,
  ColorRect,
  Timer,
  Vector2,
  Vector3,
  Color,
  registerTypedSignalCallback,
  unregisterTypedSignalCallback,
} from "godottsx/godot";
import { getGodotRuntimeBridge } from "godottsx/godot-runtime-context";
import { GODOT_TYPED_SIGNAL_IDS } from "godottsx/generated/godot.typed.ids";

function assertEq(actual: any, expected: any, label: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`ASSERT_EQ failed [${label}]: actual=${a}, expected=${e}`);
  }
}

function assertThrows(fn: () => any, pattern: RegExp, label: string): string {
  try {
    fn();
  } catch (err: any) {
    const msg = String(err?.message ?? err);
    if (!pattern.test(msg)) {
      throw new Error(`ASSERT_THROWS pattern mismatch [${label}]: got=${msg}`);
    }
    return msg;
  }
  throw new Error(`ASSERT_THROWS did not throw [${label}]`);
}

export function runColocatedBehaviorSuite() {
  const passed: string[] = [];

  // 1. User subclass (GameNode extends Node3D), two-level inheritance, field, method override + super,
  //    single underlying construct, built-in & engine-returned object isolation, normal free + disposed rejection
  {
    const bridge: any = getGodotRuntimeBridge();
    const origConstruct = bridge.constructObject;
    let constructCount = 0;
    bridge.constructObject = function (...args: any[]) {
      constructCount += 1;
      return origConstruct.apply(this, args);
    };
    try {
      class GameNode extends Node3D {
        tag: string;
        constructor(tag = "g1") {
          super();
          this.tag = tag;
        }
        label(): number {
          return 123;
        }
        getName(): string {
          return "custom:" + super.getName();
        }
      }
      class SubGameNode extends GameNode {
        level = 2;
        constructor() {
          super("sub");
        }
        label(): number {
          return super.label() + 1;
        }
      }

      const c0 = constructCount;
      const g = new GameNode("hero");
      assertEq(constructCount - c0, 1, "GameNode single constructObject");
      assertEq(g instanceof GameNode, true, "g instanceof GameNode");
      assertEq(g instanceof Node3D, true, "g instanceof Node3D");
      assertEq(g instanceof Node, true, "g instanceof Node");
      assertEq(g.tag, "hero", "g.tag");
      assertEq(g.label(), 123, "g.label()");
      g.name = "HeroNode";
      assertEq(g.getName(), "custom:HeroNode", "g.getName() super override");
      g.position = new Vector3(1.5, 2.5, 3.5);
      const gp = g.position;
      assertEq([gp.x, gp.y, gp.z], [1.5, 2.5, 3.5], "g.position readback");

      const c1 = constructCount;
      const s = new SubGameNode();
      assertEq(constructCount - c1, 1, "SubGameNode single constructObject");
      assertEq(s instanceof SubGameNode, true, "s instanceof SubGameNode");
      assertEq(s instanceof GameNode, true, "s instanceof GameNode");
      assertEq(s instanceof Node3D, true, "s instanceof Node3D");
      assertEq(s.tag, "sub", "s.tag");
      assertEq(s.level, 2, "s.level");
      assertEq(s.label(), 124, "s.label() two-level super");

      // Built-in node and engine-returned node must not be polluted by user subclasses
      const parent = new Node3D();
      const child = new Node3D();
      child.name = "probe";
      parent.addChild(child);
      assertEq(parent instanceof Node3D, true, "parent instanceof Node3D");
      assertEq(parent instanceof GameNode, false, "parent not instanceof GameNode");
      assertEq((parent as any).label, undefined, "parent.label undefined");
      const found = parent.getNode("probe");
      assertEq(String(found.getInstanceId()), String(child.getInstanceId()), "getNode identity");
      assertEq(found instanceof Node3D, true, "found instanceof Node3D");
      assertEq(found instanceof GameNode, false, "found not instanceof GameNode");
      assertEq(child.getParent() instanceof Node3D, true, "getParent instanceof Node3D");

      // Passing user subclass into Godot signal & freeing properly
      const area = new Area3D();
      let seenSubName = "";
      area.connectBodyEntered((body: any) => {
        seenSubName = body ? String(body.name) : "";
      });
      area.emitSignal("body_entered", g);
      assertEq(seenSubName, "HeroNode", "emitSignal accepts user subclass GameNode");

      g.free();
      assertThrows(() => g.position, /JSB_OBJECT_DISPOSED/, "disposed GameNode throws");
      s.free();
      area.free();
      parent.free();
    } finally {
      bridge.constructObject = origConstruct;
    }
    passed.push("1_user_subclass_and_two_level_inheritance");
  }

  // 2. Signal argument normalization, single encoder invocation, throw propagation (0 dispatch),
  //    object encoder, encoded signal name, and 14/15/16 payload argument boundaries
  {
    const parent = new Node3D();
    const child = new Node3D();
    child.name = "probe";
    parent.addChild(child);

    const player = new AnimationPlayer();
    let pair: any = null;
    player.connectAnimationChanged((first: any, second: any) => {
      pair = [String(first), String(second)];
    });
    assertEq(player.emitSignal("animation_changed", "idle", "run"), 0, "normal signal rc");
    assertEq(pair, ["idle", "run"], "normal signal payload");

    let encodes = 0;
    pair = null;
    const from = {
      toGodotVariant() {
        encodes += 1;
        return "idle";
      },
    };
    assertEq(player.emitSignal("animation_changed", from, "run"), 0, "encoded signal rc");
    assertEq(encodes, 1, "encoded signal single toGodotVariant call");
    assertEq(pair, ["idle", "run"], "encoded signal payload");

    let throwCalls = 0;
    pair = null;
    assertThrows(
      () =>
        player.emitSignal(
          "animation_changed",
          {
            toGodotVariant() {
              throwCalls += 1;
              throw new Error("ENCODER_STOP");
            },
          },
          "run",
        ),
      /ENCODER_STOP/,
      "throwing signal encoder propagates",
    );
    assertEq(throwCalls, 1, "throwing signal encoder called once");
    assertEq(pair, null, "throwing signal encoder does not dispatch");

    let getterThrowCalls = 0;
    pair = null;
    const badGetter = {};
    Object.defineProperty(badGetter, "toGodotVariant", {
      get() {
        getterThrowCalls += 1;
        throw new Error("GETTER_STOP");
      },
    });
    assertThrows(
      () => player.emitSignal("animation_changed", badGetter, "run"),
      /GETTER_STOP/,
      "throwing toGodotVariant getter propagates",
    );
    assertEq(getterThrowCalls, 1, "throwing toGodotVariant getter called once");
    assertEq(pair, null, "throwing toGodotVariant getter does not dispatch");

    const area = new Area3D();
    let bodyName = "none";
    area.connectBodyEntered((body: any) => {
      bodyName = body ? String(body.name) : "null";
    });
    let objEncCalls = 0;
    const objRc = area.emitSignal("body_entered", {
      toGodotVariant() {
        objEncCalls += 1;
        return child.toNativeTypedObject();
      },
    });
    assertEq(objRc, 0, "object encoder signal rc");
    assertEq(objEncCalls, 1, "object encoder called once");
    assertEq(bodyName, "probe", "object encoder delivers node");

    const timer = new Timer();
    let timerHits = 0;
    timer.connectTimeout(() => {
      timerHits += 1;
    });
    let nameEncCalls = 0;
    timer.emitSignal({
      toGodotVariant() {
        nameEncCalls += 1;
        return "timeout";
      },
    } as any);
    assertEq(nameEncCalls, 1, "encoded signal name called once");
    assertEq(timerHits, 1, "encoded signal name dispatched");

    // 14, 15, 16 payload args against GODOTTSX_TYPED_MAX_ARGS (16 including signal name)
    parent.addUserSignal("custom");
    let received = 0;
    parent.connect("custom", (...values: any[]) => {
      received = values.length;
    });
    received = 0;
    assertEq(parent.emitSignal("custom", ...Array(14).fill(7)), 0, "14 payload args rc");
    assertEq(received, 14, "14 payload args received");

    received = 0;
    assertEq(parent.emitSignal("custom", ...Array(15).fill(7)), 0, "15 payload args rc");
    assertEq(received, 15, "15 payload args received");

    received = 0;
    assertThrows(
      () => parent.emitSignal("custom", ...Array(16).fill(7)),
      /GODOTTSX_TYPED_MAX_ARGS/,
      "16 payload args rejected",
    );
    assertEq(received, 0, "16 payload args does not dispatch");

    timer.free();
    area.free();
    player.free();
    parent.free();
    passed.push("2_signal_encoding_exceptions_and_max_args");
  }

  // 3. Property assignment type checks, structured inputs, encoders, throwing getters, wrong-dimension rejection
  {
    const n3 = new Node3D();
    const n2 = new Node2D();
    const rect = new ColorRect();

    // Valid Vector3 / Vector2 / Color & structured objects
    n3.position = new Vector3(1, 2, 3);
    assertEq([n3.position.x, n3.position.y, n3.position.z], [1, 2, 3], "valid Vector3");
    n3.position = { x: 7, y: 8, z: 9 } as any;
    assertEq([n3.position.x, n3.position.y, n3.position.z], [7, 8, 9], "structured 3D object");
    n2.position = new Vector2(10, 20);
    assertEq([n2.position.x, n2.position.y], [10, 20], "valid Vector2");
    n2.position = { x: 11, y: 22 } as any;
    assertEq([n2.position.x, n2.position.y], [11, 22], "structured 2D object");
    rect.modulate = new Color(0.25, 0.5, 0.75, 1.0);
    assertEq([rect.modulate.r, rect.modulate.g, rect.modulate.b], [0.25, 0.5, 0.75], "valid Color");

    // Encodable vector on Node3D.position & Node2D.position & Node.name (called once)
    let v3Calls = 0;
    n3.position = {
      toGodotVariant() {
        v3Calls += 1;
        return new Vector3(4, 5, 6).toGodotVariant();
      },
    } as any;
    assertEq(v3Calls, 1, "Node3D.position encoder called once");
    assertEq([n3.position.x, n3.position.y, n3.position.z], [4, 5, 6], "Node3D.position encoded write");

    let v2Calls = 0;
    n2.position = {
      toGodotVariant() {
        v2Calls += 1;
        return new Vector2(30, 40).toGodotVariant();
      },
    } as any;
    assertEq(v2Calls, 1, "Node2D.position encoder called once");
    assertEq([n2.position.x, n2.position.y], [30, 40], "Node2D.position encoded write");

    let nameCalls = 0;
    n3.name = {
      toGodotVariant() {
        nameCalls += 1;
        return "EncodedNodeName";
      },
    } as any;
    assertEq(nameCalls, 1, "Node.name encoder called once");
    assertEq(String(n3.name), "EncodedNodeName", "Node.name encoded write");

    // Throwing encoder on property: called once, no writeback
    let propThrowCalls = 0;
    assertThrows(
      () => {
        n3.position = {
          toGodotVariant() {
            propThrowCalls += 1;
            throw new Error("PROP_ENCODER_STOP");
          },
        } as any;
      },
      /PROP_ENCODER_STOP/,
      "throwing property encoder propagates",
    );
    assertEq(propThrowCalls, 1, "throwing property encoder called once");
    assertEq(n3.position.x, 4, "throwing property encoder did not write back");

    // Throwing getter on Vector3 coordinate: called once, no second read, no writeback
    let xGetterCalls = 0;
    const badVec3 = Object.create(Vector3.prototype);
    Object.defineProperty(badVec3, "x", {
      get() {
        xGetterCalls += 1;
        throw new Error("VEC3_X_GETTER_STOP");
      },
    });
    assertThrows(
      () => {
        n3.position = badVec3;
      },
      /VEC3_X_GETTER_STOP/,
      "throwing Vector3 x getter propagates",
    );
    assertEq(xGetterCalls, 1, "throwing Vector3 x getter called once");
    assertEq(n3.position.x, 4, "throwing Vector3 x getter did not write back");

    // Wrong-dimension vectors must throw JSB_TYPE_MISMATCH without truncation
    assertThrows(
      () => {
        n2.position = new Vector3(4, 5, 6) as any;
      },
      /JSB_TYPE_MISMATCH/,
      "Node2D.position rejects Vector3",
    );
    assertEq([n2.position.x, n2.position.y], [30, 40], "Node2D.position unchanged after Vector3 reject");
    assertThrows(
      () => {
        n2.position = { x: 4, y: 5, z: 6 } as any;
      },
      /JSB_TYPE_MISMATCH/,
      "Node2D.position rejects 3D structured object",
    );
    assertThrows(
      () => {
        n3.position = new Vector2(4, 5) as any;
      },
      /JSB_TYPE_MISMATCH/,
      "Node3D.position rejects Vector2",
    );
    assertThrows(
      () => {
        n3.position = { __godotType: "Vector4", x: 1, y: 2, z: 3, w: 4 } as any;
      },
      /JSB_TYPE_MISMATCH/,
      "Node3D.position rejects Vector4",
    );

    rect.free();
    n2.free();
    n3.free();
    passed.push("3_property_type_checks_encoders_and_exceptions");
  }

  // 4. Same-context repeated installDirectClassPrototypes (must not self-cache C fast functions as fallback),
  //    plus signal unregister and nested reentrant callbacks
  {
    const ns: any = (globalThis as any).__godottsxTypedGodot;
    const GodotObjectCtor: any = Object.getPrototypeOf(Node);
    const resolveCtor = (cid: number) => {
      if (cid === (GodotObjectCtor as any)?.typedClassId) return GodotObjectCtor;
      if (cid === (Node3D as any).typedClassId) return Node3D;
      if (cid === (Node as any).typedClassId) return Node;
      if (cid === (Node2D as any).typedClassId) return Node2D;
      if (cid === (Area3D as any).typedClassId) return Area3D;
      if (cid === (AnimationPlayer as any).typedClassId) return AnimationPlayer;
      if (cid === (ColorRect as any).typedClassId) return ColorRect;
      if (cid === (Timer as any).typedClassId) return Timer;
      return undefined;
    };
    const typedProto = Object.getPrototypeOf(Object.getPrototypeOf(Node.prototype));
    if (typeof ns.installDirectClassPrototypes === "function") {
      // Re-install twice on already-patched prototypes
      assertEq(ns.installDirectClassPrototypes(resolveCtor, typedProto), true, "reload install #1");
      assertEq(ns.installDirectClassPrototypes(resolveCtor, typedProto), true, "reload install #2");
    }

    // Non-typed mock receiver must invoke original JS fallback without infinite recursion
    let mockGetCalls = 0;
    let mockSetCalls = 0;
    let mockEmitCalls = 0;
    const mockReceiver = Object.create(Node3D.prototype);
    mockReceiver.nativeObject = {
      getProperty() {
        mockGetCalls += 1;
        return new Vector3(9, 8, 7);
      },
      setProperty() {
        mockSetCalls += 1;
      },
      __godottsxCallById() {
        mockEmitCalls += 1;
        return 0;
      },
    };
    const mp = mockReceiver.position;
    assertEq([mp.x, mp.y, mp.z], [9, 8, 7], "non-typed mock getter fallback after reload");
    mockReceiver.position = new Vector3(1, 2, 3);
    assertEq(mockGetCalls, 1, "mockGetCalls");
    assertEq(mockSetCalls, 1, "mockSetCalls");
    assertEq(mockReceiver.emitSignal("custom_mock", 1), 0, "non-typed mock emitSignal fallback after reload");
    assertEq(mockEmitCalls, 1, "mockEmitCalls");

    // Signal disconnect, unregister & nested reentrant callback
    const outerArea = new Area3D();
    const innerArea = new Area3D();
    const b1 = new Node3D();
    b1.name = "OuterBody";
    const b2 = new Node3D();
    b2.name = "InnerBody";
    const trace: string[] = [];
    const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
    const innerCbId = registerTypedSignalCallback((body: any) => {
      trace.push("inner:" + String(body.name));
    });
    const outerCbId = registerTypedSignalCallback((body: any) => {
      trace.push("outer_start:" + String(body.name));
      innerArea.emitSignal("body_entered", b2);
      trace.push("outer_end:" + String(body.name));
    });
    outerArea.connectBodyEntered(outerCbId);
    innerArea.connectBodyEntered(innerCbId);
    outerArea.emitSignal("body_entered", b1);
    assertEq(trace, ["outer_start:OuterBody", "inner:InnerBody", "outer_end:OuterBody"], "reentrant signal trace");

    (innerArea.toNativeTypedObject() as any).disconnectSignal(sigId, innerCbId);
    unregisterTypedSignalCallback(innerCbId);
    trace.length = 0;
    outerArea.emitSignal("body_entered", b1);
    assertEq(trace, ["outer_start:OuterBody", "outer_end:OuterBody"], "disconnected inner callback skipped");

    (outerArea.toNativeTypedObject() as any).disconnectSignal(sigId, outerCbId);
    unregisterTypedSignalCallback(outerCbId);
    b1.free();
    b2.free();
    innerArea.free();
    outerArea.free();
    passed.push("4_same_context_reload_and_reentrant_signal_lifecycle");
  }

  // 5. Proxy getPrototypeOf / prototype getOwnPropertyDescriptor throws (identity, 1 trap, 0 encoder/write/dispatch,
  //    clean recovery), direct native object toNativeTypedObject() override (single-arg & multi-arg, throw & redirect),
  //    and exact-Vector2-prototype mutation with extra z / rgb rejected with 0 writeback
  {
    const expectExactError = (fn: () => any, expectedErr: Error, label: string) => {
      let caught: any = null;
      let threw = false;
      try {
        fn();
      } catch (err) {
        threw = true;
        caught = err;
      }
      if (!threw) {
        throw new Error(`EXPECT_EXACT_ERROR did not throw [${label}]`);
      }
      if (caught !== expectedErr) {
        throw new Error(
          `EXPECT_EXACT_ERROR identity mismatch [${label}]: got=${String(caught?.message ?? caught)}, expected=${expectedErr.message}`,
        );
      }
    };

    // 5a. Property assignment: getPrototypeOf throwing Proxy
    const n3 = new Node3D();
    n3.position = new Vector3(12, 13, 14);
    let traps = 0;
    let conversions = 0;
    const propStopErr = new Error("PROP_STOP");
    const propProxy = new Proxy(
      {
        toGodotVariant() {
          conversions += 1;
          return new Vector3(98, 97, 96).toGodotVariant();
        },
      },
      {
        getPrototypeOf() {
          traps += 1;
          throw propStopErr;
        },
      },
    );
    expectExactError(() => {
      n3.position = propProxy as any;
    }, propStopErr, "Node3D.position getPrototypeOf Proxy");
    assertEq([traps, conversions, n3.position.x, n3.position.y, n3.position.z], [1, 0, 12, 13, 14], "propProxy state");
    // Clean recovery on subsequent normal write
    n3.position = new Vector3(21, 22, 23);
    assertEq([n3.position.x, n3.position.y, n3.position.z], [21, 22, 23], "propProxy recovery");

    // 5b. Property assignment: prototype getOwnPropertyDescriptor throwing Proxy
    traps = 0;
    conversions = 0;
    const propDescStopErr = new Error("PROP_DESC_STOP");
    const guardedPropProto = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          traps += 1;
          throw propDescStopErr;
        },
      },
    );
    const guardedPropObj = Object.create(guardedPropProto);
    Object.defineProperty(guardedPropObj, "toGodotVariant", {
      value() {
        conversions += 1;
        return new Vector3(99, 98, 97).toGodotVariant();
      },
    });
    expectExactError(() => {
      n3.position = guardedPropObj;
    }, propDescStopErr, "Node3D.position prototype getOwnPropertyDescriptor Proxy");
    assertEq([traps, conversions, n3.position.x, n3.position.y, n3.position.z], [1, 0, 21, 22, 23], "guardedPropObj state");
    n3.position = new Vector3(31, 32, 33);
    assertEq([n3.position.x, n3.position.y, n3.position.z], [31, 32, 33], "guardedPropObj recovery");

    // 5c. Non-throwing Proxy with counted getter must not double-read getter
    let proxyXReads = 0;
    const countedObj: any = { y: 6, z: 7 };
    Object.defineProperty(countedObj, "x", {
      enumerable: true,
      get() {
        proxyXReads += 1;
        return 5;
      },
    });
    const countedProxy = new Proxy(countedObj, {});
    n3.position = countedProxy;
    assertEq([proxyXReads, n3.position.x, n3.position.y, n3.position.z], [1, 5, 6, 7], "non-throwing Proxy single getter read");

    // 5d. Signal: getPrototypeOf throwing Proxy (multi-arg & single-arg)
    const player = new AnimationPlayer();
    const received: any[] = [];
    player.connectAnimationChanged((first: any, second: any) => {
      received.push([String(first), String(second)]);
    });
    traps = 0;
    conversions = 0;
    const protoStopErr = new Error("PROTO_STOP");
    const guardedSig = new Proxy(
      {
        toGodotVariant() {
          conversions += 1;
          return "idle";
        },
      },
      {
        getPrototypeOf() {
          traps += 1;
          throw protoStopErr;
        },
      },
    );
    expectExactError(() => {
      player.emitSignal("animation_changed", guardedSig, "run");
    }, protoStopErr, "emitSignal multi-arg getPrototypeOf Proxy");
    assertEq([traps, conversions, received.length], [1, 0, 0], "guardedSig multi-arg state");
    assertEq(player.emitSignal("animation_changed", "idle", "run"), 0, "guardedSig recovery rc");
    assertEq(received, [["idle", "run"]], "guardedSig recovery dispatch");

    const singleArea = new Area3D();
    const areaCalls: string[] = [];
    singleArea.connectBodyEntered((b: any) => {
      areaCalls.push(b ? String(b.name) : "null");
    });
    traps = 0;
    conversions = 0;
    expectExactError(() => {
      singleArea.emitSignal("body_entered", guardedSig);
    }, protoStopErr, "emitSignal single-arg getPrototypeOf Proxy");
    assertEq([traps, conversions, areaCalls.length], [1, 0, 0], "guardedSig single-arg state");

    // 5e. Signal: prototype getOwnPropertyDescriptor throwing Proxy (multi-arg & single-arg)
    received.length = 0;
    traps = 0;
    conversions = 0;
    const descStopErr = new Error("DESC_STOP");
    const guardedSigProto = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          traps += 1;
          throw descStopErr;
        },
      },
    );
    const guardedSigDesc = Object.create(guardedSigProto);
    Object.defineProperty(guardedSigDesc, "toGodotVariant", {
      value() {
        conversions += 1;
        return "idle";
      },
    });
    expectExactError(() => {
      player.emitSignal("animation_changed", guardedSigDesc, "run");
    }, descStopErr, "emitSignal multi-arg prototype getOwnPropertyDescriptor Proxy");
    assertEq([traps, conversions, received.length], [1, 0, 0], "guardedSigDesc multi-arg state");
    assertEq(player.emitSignal("animation_changed", "walk", "jump"), 0, "guardedSigDesc recovery rc");
    assertEq(received, [["walk", "jump"]], "guardedSigDesc recovery dispatch");

    traps = 0;
    conversions = 0;
    expectExactError(() => {
      singleArea.emitSignal("body_entered", guardedSigDesc);
    }, descStopErr, "emitSignal single-arg prototype getOwnPropertyDescriptor Proxy");
    assertEq([traps, conversions, areaCalls.length], [1, 0, 0], "guardedSigDesc single-arg state");

    // 5f. Direct native node argument with overridden toNativeTypedObject() on single-arg & multi-arg paths
    const directChild = new Node3D();
    directChild.name = "native";
    const altNode = new Node3D();
    altNode.name = "alt_target";
    let overrides = 0;
    const overrideStopErr = new Error("OVERRIDE_STOP");
    Object.defineProperty(directChild, "toNativeTypedObject", {
      configurable: true,
      value() {
        overrides += 1;
        throw overrideStopErr;
      },
    });
    areaCalls.length = 0;
    expectExactError(() => {
      singleArea.emitSignal("body_entered", directChild);
    }, overrideStopErr, "direct native node single-arg toNativeTypedObject throw");
    assertEq([overrides, areaCalls.length], [1, 0], "override single-arg throw state");

    // Redirecting to another valid native node on single-arg path
    overrides = 0;
    Object.defineProperty(directChild, "toNativeTypedObject", {
      configurable: true,
      value() {
        overrides += 1;
        return altNode.toNativeTypedObject();
      },
    });
    const receivedIds: string[] = [];
    const redirectArea = new Area3D();
    redirectArea.connectBodyEntered((b: any) => {
      areaCalls.push(b ? String(b.name) : "null");
      receivedIds.push(b ? String(b.getInstanceId()) : "null");
    });
    assertEq(redirectArea.emitSignal("body_entered", directChild), 0, "override single-arg redirect rc");
    assertEq(overrides, 1, "override single-arg redirect count");
    assertEq(areaCalls, ["alt_target"], "override single-arg redirect name");
    assertEq(receivedIds, [String(altNode.getInstanceId())], "override single-arg redirect id");

    // Multi-argument general path with throwing & redirecting direct native node override
    const multiHub = new Node3D();
    multiHub.addUserSignal("multi_obj");
    const multiSeen: any[] = [];
    multiHub.connect("multi_obj", (a: any, b: any) => {
      multiSeen.push([
        a && typeof a.getInstanceId === "function" ? String(a.getInstanceId()) : String(a),
        b && typeof b.getInstanceId === "function" ? String(b.getInstanceId()) : String(b),
      ]);
    });
    overrides = 0;
    Object.defineProperty(directChild, "toNativeTypedObject", {
      configurable: true,
      value() {
        overrides += 1;
        throw overrideStopErr;
      },
    });
    expectExactError(() => {
      multiHub.emitSignal("multi_obj", directChild, "tag");
    }, overrideStopErr, "direct native node multi-arg arg0 toNativeTypedObject throw");
    assertEq([overrides, multiSeen.length], [1, 0], "override multi-arg arg0 throw state");

    overrides = 0;
    expectExactError(() => {
      multiHub.emitSignal("multi_obj", "tag", directChild);
    }, overrideStopErr, "direct native node multi-arg arg1 toNativeTypedObject throw");
    assertEq([overrides, multiSeen.length], [1, 0], "override multi-arg arg1 throw state");

    overrides = 0;
    Object.defineProperty(directChild, "toNativeTypedObject", {
      configurable: true,
      value() {
        overrides += 1;
        return altNode.toNativeTypedObject();
      },
    });
    assertEq(multiHub.emitSignal("multi_obj", directChild, "ok"), 0, "override multi-arg redirect rc");
    assertEq(overrides, 1, "override multi-arg redirect count");
    assertEq(multiSeen, [[String(altNode.getInstanceId()), "ok"]], "override multi-arg redirect payload");

    // Direct native node override returning a disposed node must throw JSB_OBJECT_DISPOSED with 0 dispatch
    const deadNode = new Node3D();
    const deadNative = deadNode.toNativeTypedObject();
    deadNode.free();
    overrides = 0;
    Object.defineProperty(directChild, "toNativeTypedObject", {
      configurable: true,
      value() {
        overrides += 1;
        return deadNative;
      },
    });
    areaCalls.length = 0;
    assertThrows(
      () => redirectArea.emitSignal("body_entered", directChild),
      /JSB_OBJECT_DISPOSED/,
      "override returning disposed node rejected",
    );
    assertEq([overrides, areaCalls.length], [1, 0], "override returning disposed node state");

    // Disposed direct native node with throwing toNativeTypedObject() must still invoke override first
    const deadOverrideNode = new Node3D();
    deadOverrideNode.free();
    overrides = 0;
    Object.defineProperty(deadOverrideNode, "toNativeTypedObject", {
      configurable: true,
      value() {
        overrides += 1;
        throw overrideStopErr;
      },
    });
    expectExactError(() => {
      redirectArea.emitSignal("body_entered", deadOverrideNode);
    }, overrideStopErr, "disposed direct node still invokes toNativeTypedObject override");
    assertEq(overrides, 1, "disposed direct node override count");

    // Override freeing receiver during conversion must reject with JSB_OBJECT_DISPOSED and 0 dispatch
    const doomedArea = new Area3D();
    let doomedCalls = 0;
    doomedArea.connectBodyEntered(() => {
      doomedCalls += 1;
    });
    overrides = 0;
    Object.defineProperty(directChild, "toNativeTypedObject", {
      configurable: true,
      value() {
        overrides += 1;
        doomedArea.free();
        return altNode.toNativeTypedObject();
      },
    });
    assertThrows(
      () => doomedArea.emitSignal("body_entered", directChild),
      /JSB_OBJECT_DISPOSED/,
      "override freeing receiver rejects with JSB_OBJECT_DISPOSED",
    );
    assertEq([overrides, doomedCalls], [1, 0], "override freeing receiver state");

    // 5g. Node2D.position readback + extra numeric z (and Node3D.position + extra numeric w) must throw JSB_TYPE_MISMATCH with 0 writeback
    const n2 = new Node2D();
    n2.position = new Vector2(15, 25);
    const posPlusZ: any = n2.position;
    posPlusZ.x = 9;
    posPlusZ.z = 4;
    assertThrows(
      () => {
        n2.position = posPlusZ;
      },
      /JSB_TYPE_MISMATCH/,
      "Node2D.position rejects Vector2 mutated with numeric z",
    );
    assertEq([n2.position.x, n2.position.y], [15, 25], "Node2D.position unchanged after plusZ reject");

    n3.position = new Vector3(41, 42, 43);
    const pos3AsVec4: any = n3.position;
    pos3AsVec4.__godotType = "Vector4";
    pos3AsVec4.x = 8;
    pos3AsVec4.w = 1;
    assertThrows(
      () => {
        n3.position = pos3AsVec4;
      },
      /JSB_TYPE_MISMATCH/,
      "Node3D.position rejects Vector3 mutated to Vector4",
    );
    assertEq([n3.position.x, n3.position.y, n3.position.z], [41, 42, 43], "Node3D.position unchanged after vec4 mutation reject");

    // Vector2 with throwing x getter: exact error identity, single getter read, 0 writeback
    let vec2GetterCalls = 0;
    const vec2GetterErr = new Error("VEC2_X_GETTER_STOP");
    const badVec2 = Object.create(Vector2.prototype);
    Object.defineProperty(badVec2, "x", {
      get() {
        vec2GetterCalls += 1;
        throw vec2GetterErr;
      },
    });
    expectExactError(() => {
      n2.position = badVec2;
    }, vec2GetterErr, "Node2D.position throwing x getter");
    assertEq([vec2GetterCalls, n2.position.x, n2.position.y], [1, 15, 25], "badVec2 single getter read and 0 writeback");

    // Normal Vector2 & structured input recovery after rejections
    n2.position = new Vector2(33, 44);
    assertEq([n2.position.x, n2.position.y], [33, 44], "Node2D.position normal Vector2 recovery");
    n2.position = { x: 55, y: 66 } as any;
    assertEq([n2.position.x, n2.position.y], [55, 66], "Node2D.position structured input recovery");

    n2.free();
    multiHub.free();
    redirectArea.free();
    altNode.free();
    directChild.free();
    singleArea.free();
    player.free();
    n3.free();
    passed.push("5_proxy_traps_direct_override_and_plus_z_rejection");
  }

  // 6. Same-context reinstall using real __godottsxResolveTypedClassCtor must NEVER treat
  //    a user-replaced nativeObject getter on the native base prototype as trusted native,
  //    and must NOT overwrite the user's descriptor; restoring original descriptor resumes cleanly.
  {
    const ns: any = (globalThis as any).__godottsxTypedGodot;
    const resolve: any = (globalThis as any).__godottsxResolveTypedClassCtor;
    const typedProto: any = Object.getPrototypeOf(Object.getPrototypeOf(Node.prototype));
    const nativeProto: any = Object.getPrototypeOf(typedProto);
    const saved = nativeProto ? Object.getOwnPropertyDescriptor(nativeProto, "nativeObject") : undefined;
    if (
      !saved ||
      typeof saved.get !== "function" ||
      !saved.configurable ||
      typeof resolve !== "function" ||
      !ns ||
      typeof ns.installDirectClassPrototypes !== "function"
    ) {
      throw new Error(
        "Suite 6 requires direct native prototypes, configurable nativeObject getter, and real __godottsxResolveTypedClassCtor",
      );
    }

    const expectExactError = (fn: () => any, expectedErr: Error, label: string) => {
      let caught: any = null;
      let threw = false;
      try {
        fn();
      } catch (err) {
        threw = true;
        caught = err;
      }
      if (!threw) {
        throw new Error(`EXPECT_EXACT_ERROR did not throw [${label}]`);
      }
      if (caught !== expectedErr) {
        throw new Error(
          `EXPECT_EXACT_ERROR identity mismatch [${label}]: got=${String(caught?.message ?? caught)}, expected=${expectedErr.message}`,
        );
      }
    };

    const original = new Node3D();
    const redirected = new Node3D();
    const area = new Area3D();
    const hub = new Node3D();
    original.name = "reinstall_orig";
    redirected.name = "reinstall_redir";
    const origId = String(original.getInstanceId());
    const redirId = String(redirected.getInstanceId());

    const singleEvents: Array<[string, string]> = [];
    const multiEvents: Array<[string, string, string]> = [];
    area.connectBodyEntered((node: any) => {
      singleEvents.push([node ? String(node.name) : "null", node ? String(node.getInstanceId()) : "null"]);
    });
    hub.addUserSignal("reinstall_pair");
    hub.connect("reinstall_pair", (node: any, tag: any) => {
      multiEvents.push([
        node ? String(node.name) : "null",
        node && typeof node.getInstanceId === "function" ? String(node.getInstanceId()) : "null",
        String(tag),
      ]);
    });

    const stopErr = new Error("NATIVE_OBJECT_GETTER_STOP");
    let hits = 0;

    const assertThrowMode = (phase: string) => {
      hits = 0;
      singleEvents.length = 0;
      multiEvents.length = 0;
      expectExactError(() => original.toNativeTypedObject(), stopErr, `${phase}: sdk toNativeTypedObject`);
      assertEq(hits, 1, `${phase}: sdk hits`);

      hits = 0;
      singleEvents.length = 0;
      expectExactError(() => area.emitSignal("body_entered", original), stopErr, `${phase}: single body_entered`);
      assertEq([hits, singleEvents.length], [1, 0], `${phase}: single state`);

      hits = 0;
      multiEvents.length = 0;
      expectExactError(() => hub.emitSignal("reinstall_pair", original, "ok"), stopErr, `${phase}: multi reinstall_pair`);
      assertEq([hits, multiEvents.length], [1, 0], `${phase}: multi state`);
    };

    const assertRedirectMode = (phase: string) => {
      hits = 0;
      const converted = original.toNativeTypedObject();
      assertEq(converted === redirected, true, `${phase}: sdk redirected identity`);
      assertEq(hits, 1, `${phase}: sdk redirect hits`);

      hits = 0;
      singleEvents.length = 0;
      assertEq(area.emitSignal("body_entered", original), 0, `${phase}: single redirect rc`);
      assertEq(hits, 1, `${phase}: single redirect hits`);
      assertEq(singleEvents, [["reinstall_redir", redirId]], `${phase}: single redirect payload`);

      hits = 0;
      multiEvents.length = 0;
      assertEq(hub.emitSignal("reinstall_pair", original, "ok"), 0, `${phase}: multi redirect rc`);
      assertEq(hits, 1, `${phase}: multi redirect hits`);
      assertEq(multiEvents, [["reinstall_redir", redirId, "ok"]], `${phase}: multi redirect payload`);
    };

    const assertRestoredMode = (phase: string) => {
      hits = 0;
      assertEq(original.toNativeTypedObject() === original, true, `${phase}: sdk restored identity`);
      assertEq(hits, 0, `${phase}: sdk restored hits`);

      singleEvents.length = 0;
      assertEq(area.emitSignal("body_entered", original), 0, `${phase}: single restored rc`);
      assertEq(hits, 0, `${phase}: single restored hits`);
      assertEq(singleEvents, [["reinstall_orig", origId]], `${phase}: single restored payload`);

      multiEvents.length = 0;
      assertEq(hub.emitSignal("reinstall_pair", original, "ok"), 0, `${phase}: multi restored rc`);
      assertEq(hits, 0, `${phase}: multi restored hits`);
      assertEq(multiEvents, [["reinstall_orig", origId, "ok"]], `${phase}: multi restored payload`);
    };

    try {
      // 6a. Throwing wrapped getter before and after reinstall
      const throwGetter = function (this: any) {
        if (this !== original) return saved.get!.call(this);
        hits += 1;
        throw stopErr;
      };
      Object.defineProperty(nativeProto, "nativeObject", { ...saved, get: throwGetter });
      assertThrowMode("throwBefore");
      assertEq(ns.installDirectClassPrototypes(resolve, typedProto), true, "reinstall under throwGetter");
      assertEq(
        Object.getOwnPropertyDescriptor(nativeProto, "nativeObject")?.get === throwGetter,
        true,
        "reinstall must not overwrite user throwGetter descriptor",
      );
      assertThrowMode("throwAfter");

      // 6b. Redirecting wrapped getter before and after reinstall
      const redirectGetter = function (this: any) {
        if (this !== original) return saved.get!.call(this);
        hits += 1;
        return redirected;
      };
      Object.defineProperty(nativeProto, "nativeObject", { ...saved, get: redirectGetter });
      assertRedirectMode("redirectBefore");
      assertEq(ns.installDirectClassPrototypes(resolve, typedProto), true, "reinstall under redirectGetter");
      assertEq(
        Object.getOwnPropertyDescriptor(nativeProto, "nativeObject")?.get === redirectGetter,
        true,
        "reinstall must not overwrite user redirectGetter descriptor",
      );
      assertRedirectMode("redirectAfter");

      // 6c. Prototype-level toNativeTypedObject override remains honored even after reinstall
      const savedProtoConv = Object.getOwnPropertyDescriptor(Node3D.prototype, "toNativeTypedObject");
      let protoConvHits = 0;
      const protoConvErr = new Error("PROTO_CONV_STOP");
      try {
        Object.defineProperty(Node3D.prototype, "toNativeTypedObject", {
          configurable: true,
          writable: true,
          value() {
            protoConvHits += 1;
            throw protoConvErr;
          },
        });
        singleEvents.length = 0;
        expectExactError(
          () => area.emitSignal("body_entered", original),
          protoConvErr,
          "Node3D.prototype.toNativeTypedObject throw after reinstall",
        );
        assertEq([protoConvHits, singleEvents.length], [1, 0], "Node3D.prototype.toNativeTypedObject state");
      } finally {
        if (savedProtoConv) {
          Object.defineProperty(Node3D.prototype, "toNativeTypedObject", savedProtoConv);
        } else {
          delete (Node3D.prototype as any).toNativeTypedObject;
        }
      }

      // 6d. Restore original descriptor, verify normal calls, then repeat reinstall and verify again
      Object.defineProperty(nativeProto, "nativeObject", saved);
      assertRestoredMode("restoredBeforeReinstall");
      assertEq(ns.installDirectClassPrototypes(resolve, typedProto), true, "reinstall #1 after restore");
      assertEq(ns.installDirectClassPrototypes(resolve, typedProto), true, "reinstall #2 after restore");
      assertRestoredMode("restoredAfterReinstall");
    } finally {
      Object.defineProperty(nativeProto, "nativeObject", saved);
      ns.installDirectClassPrototypes(resolve, typedProto);
      hub.free();
      area.free();
      original.free();
      redirected.free();
    }
    passed.push("6_reinstall_preserves_native_object_getter_identity");
  }

  return { ok: true, passed };
}
"""

COMPILE_DRIVER_JS = r"""
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { compileProjectMinigameHotUpdateJse } = require("./tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");

const folder = process.argv[1];
const masterKey32 = crypto.randomBytes(32);
const result = compileProjectMinigameHotUpdateJse({
  projectDir: folder,
  masterKey32,
  enforceFastContract: false,
  splitVendor: true,
});
fs.writeFileSync(path.join(folder, "suite.jse"), result.jseBuffer);
fs.writeFileSync(path.join(folder, "suite.vendor.jse"), result.vendorSplit.vendorJseBuffer);
fs.writeFileSync(path.join(folder, "suite.logic.jse"), result.vendorSplit.logicJseBuffer);
fs.writeFileSync(path.join(folder, "suite.key"), masterKey32);
"""


def build_client_browser_js() -> bytes:
    src = (REPO_ROOT / "mini-game-host" / "shared-sdk" / "hotupdate-wasm-client.js").read_text(encoding="utf-8")
    wrapped = (
        "(function(){\n"
        "  const module = { exports: {} };\n"
        "  const exports = module.exports;\n"
        f"{src}\n"
        "  globalThis.__godottsxHotUpdateClient = module.exports;\n"
        "})();\n"
    )
    return wrapped.encode("utf-8")


def build_h5_config_bytes(web_h5_dir: Path, wasm_size: int) -> bytes:
    base_cfg_text = (web_h5_dir / "assets" / "h5-config.js").read_text(encoding="utf-8")
    prefix = "window.__GODOTTSX_H5_CONFIG__ = "
    idx = base_cfg_text.find(prefix)
    cfg = json.loads(base_cfg_text[idx + len(prefix):].strip().rstrip(";"))
    cfg["compression"] = "raw"
    cfg["enableIdbCache"] = False
    cfg["fileSizes"]["./godot/index.wasm"] = wasm_size
    cfg["fileSizes"]["godot/index.wasm"] = wasm_size
    if "compressedAssets" in cfg and "godot/index.wasm" in cfg["compressedAssets"]:
        cfg["compressedAssets"]["godot/index.wasm"] = {
            "kind": "wasm",
            "mimeType": "application/wasm",
            "rawBytes": wasm_size,
            "rawSha256": "",
            "brUrl": None,
            "brBytes": 0,
            "gzUrl": None,
            "gzBytes": 0,
            "rawUrl": "./godot/index.wasm",
        }
    return (prefix + json.dumps(cfg, indent=2) + ";\n").encode("utf-8")


def make_handler(wasm_path: Path, js_path: Path, web_h5_dir: Path, suite_dir: Path, client_bytes: bytes):
    cfg_bytes = build_h5_config_bytes(web_h5_dir, wasm_path.stat().st_size)

    class Handler(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            clean = self.path.split("?", 1)[0].split("#", 1)[0]
            if clean == "/favicon.ico":
                self.send_response(204)
                self.end_headers()
                return
            if clean == "/assets/h5-config.js":
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript")
                self.send_header("Content-Length", str(len(cfg_bytes)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(cfg_bytes)
                return
            if clean == "/__client/hotupdate-wasm-client.browser.js":
                self.send_response(200)
                self.send_header("Content-Type", "application/javascript")
                self.send_header("Content-Length", str(len(client_bytes)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(client_bytes)
                return
            super().do_GET()

        def translate_path(self, path):
            clean = path.split("?", 1)[0].split("#", 1)[0]
            if clean == "/godot/index.wasm":
                return str(wasm_path)
            if clean == "/godot/index.js":
                return str(js_path)
            if clean.startswith("/__suite/"):
                return str(suite_dir / clean[len("/__suite/"):])
            return str(web_h5_dir / clean.lstrip("/"))

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def guess_type(self, path):
            if path.endswith(".wasm"):
                return "application/wasm"
            if path.endswith(".js"):
                return "application/javascript"
            if path.endswith((".pck", ".jse", ".key")):
                return "application/octet-stream"
            return super().guess_type(path)

        def log_message(self, format, *args):
            pass

    return Handler


def main():
    ap = argparse.ArgumentParser(description="Real colocated QuickJS hot-path behavior regression")
    ap.add_argument("--wasm", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_WASM", ""))
    ap.add_argument("--js", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_JS", ""))
    ap.add_argument("--web-h5-dir", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_WEB_H5", ""))
    ap.add_argument("--chrome-exe", default=os.environ.get("GODOTTSX_CHROME_EXE", ""))
    ap.add_argument("--engines", default="chrome,webkit")
    ap.add_argument("--require-fixture", action="store_true")
    args = ap.parse_args()

    wasm_path = Path(args.wasm) if args.wasm else None
    js_path = Path(args.js) if args.js else None
    web_h5_dir = Path(args.web_h5_dir) if args.web_h5_dir else None

    if not wasm_path or not js_path or not web_h5_dir or not wasm_path.exists() or not js_path.exists() or not web_h5_dir.exists():
        msg = "[SKIPPED] run-minigame-quickjs-hotpath-colocated-behavior: explicit colocated fixture (--wasm/--js/--web-h5-dir) not provided."
        print(msg)
        if args.require_fixture:
            sys.exit(2)
        sys.exit(0)

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        print(f"[SKIPPED] playwright not installed: {exc}")
        if args.require_fixture:
            sys.exit(2)
        sys.exit(0)

    client_bytes = build_client_browser_js()
    engines = [e.strip() for e in args.engines.split(",") if e.strip()]

    with tempfile.TemporaryDirectory(prefix="godottsx-coloc-behavior-") as scratch:
        suite_dir = Path(scratch)
        (suite_dir / "scripts" / "ts").mkdir(parents=True)
        (suite_dir / "project.godot").write_text('config_version=5\n[application]\nconfig/name="coloc_behavior"\n', encoding="utf-8")
        (suite_dir / "scripts" / "ts" / "suite.ts").write_text(PROBE_TS_SOURCE, encoding="utf-8")
        subprocess.run(["node", "-e", COMPILE_DRIVER_JS, str(suite_dir)], cwd=str(REPO_ROOT), check=True)

        handler = make_handler(wasm_path, js_path, web_h5_dir, suite_dir, client_bytes)
        with http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            base = f"http://127.0.0.1:{server.server_port}"
            try:
                with sync_playwright() as p:
                    for engine in engines:
                        if engine == "chrome":
                            launch_kw = {
                                "headless": True,
                                "args": [
                                    "--enable-webgl",
                                    "--ignore-gpu-blocklist",
                                    "--use-angle=swiftshader",
                                    "--enable-unsafe-swiftshader",
                                ],
                            }
                            if args.chrome_exe and Path(args.chrome_exe).exists():
                                launch_kw["executable_path"] = args.chrome_exe
                            browser = p.chromium.launch(**launch_kw)
                        elif engine == "webkit":
                            browser = p.webkit.launch(headless=True)
                        else:
                            raise ValueError(f"Unsupported engine: {engine}")
                        try:
                            for pack_mode in ("split", "single"):
                                ctx = browser.new_context(viewport={"width": 640, "height": 480})
                                page = ctx.new_page()
                                try:
                                    page.goto(f"{base}/index.html", wait_until="domcontentloaded", timeout=60000)
                                    page.wait_for_function(
                                        """() => {
                                            const m = globalThis.__godottsxGodotWasmModule || globalThis.__godottsxGodotModule;
                                            const exp = m && m.__godottsxStaticWasmExports;
                                            if (!exp || typeof exp.jb_hu_init !== "function") return false;
                                            const ridFn = exp.godottsx_typed_abi_runtime_id || exp._godottsx_typed_abi_runtime_id;
                                            return typeof ridFn === "function" ? (ridFn() >>> 0) > 0 : true;
                                        }""",
                                        timeout=90000,
                                    )
                                    page.add_script_tag(url=f"{base}/__client/hotupdate-wasm-client.browser.js")
                                    out = page.evaluate(
                                        """async (isSplit) => {
                                            const { MiniGameDualHotUpdateVm } = globalThis.__godottsxHotUpdateClient;
                                            const load = async (name) => {
                                                const r = await fetch("/__suite/suite." + name);
                                                if (!r.ok) throw new Error("fetch " + name + " -> " + r.status);
                                                return new Uint8Array(await r.arrayBuffer());
                                            };
                                            const vm = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                                            try {
                                                vm.setMasterKey(await load("key"));
                                                if (isSplit) {
                                                    vm.loadVendorJseBundle(await load("vendor.jse"));
                                                    vm.loadJseBundle(await load("logic.jse"));
                                                } else {
                                                    vm.loadJseBundle(await load("jse"));
                                                }
                                                const res = vm.callModuleExport("scripts/ts/suite.js", "runColocatedBehaviorSuite", []);
                                                vm.runGc();
                                                return res;
                                            } finally {
                                                vm.dispose();
                                            }
                                        }""",
                                        pack_mode == "split",
                                    )
                                    if not out or out.get("ok") is not True:
                                        raise AssertionError(f"[{engine}/{pack_mode}] behavior suite failed: {out}")
                                    print(f"[PASS] {engine} ({browser.version}) pack={pack_mode}: {out['passed']}", flush=True)
                                finally:
                                    ctx.close()
                        finally:
                            browser.close()
            finally:
                server.shutdown()

    print("[PASS] run-minigame-quickjs-hotpath-colocated-behavior")


if __name__ == "__main__":
    main()
