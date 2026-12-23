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
  Engine,
  GodotBehaviour,
  SceneTree,
  Timer,
  Vector2,
  Vector3,
  Color,
  gdclass,
  fast,
  registerTypedSignalCallback,
  unregisterTypedSignalCallback,
} from "godottsx/godot";
import { getGodotRuntimeBridge } from "godottsx/godot-runtime-context";
import { GODOT_TYPED_SIGNAL_IDS } from "godottsx/generated/godot.typed.ids";

const LIFECYCLE_GEN: string = "__LIFECYCLE_GEN__";
const TVM_MARKER_VALUE: number = __TVM_MARKER_VALUE__;

@gdclass({ name: "SharedSignalLifecycleProbe", base: "Node" })
export class SharedSignalLifecycleProbe extends GodotBehaviour<Node> {
  @fast
  readMarker(): number {
    return TVM_MARKER_VALUE;
  }
}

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

  // 7. Shared registered callbackId dispatch & edge matrix:
  //    original [2,3,true] + reverse, unrelated 3rd ID, same target different signals (0-arg & 1-arg),
  //    signal-ID alias (AnimationMixer vs AnimationPlayer animation_finished), multi-target 1-arg real object
  //    + alternate wrapper disconnect, duplicate connect/disconnect/never-connected/last-disconnect+reconnect,
  //    failed disconnects must not remove live connections, and separate plain JS function vs manual string ID tests
  {
    const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
    const nodeRenamedSig = (GODOT_TYPED_SIGNAL_IDS as any)["Node.renamed"];
    const areaEnteredSig = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
    const areaExitedSig = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_exited"];
    const animPlayerFinSig = (GODOT_TYPED_SIGNAL_IDS as any)["AnimationPlayer.animation_finished"];
    const animMixerFinSig = (GODOT_TYPED_SIGNAL_IDS as any)["AnimationMixer.animation_finished"];

    // 7a. Original repro ([2,3,true]) + reverse (disconnect second, emit first) + unrelated third ID
    {
      const first = new Timer();
      const second = new Timer();
      const third = new Timer();
      let count = 0;
      let unrelatedCount = 0;
      const sharedId = registerTypedSignalCallback(() => {
        count += 1;
      });
      const unrelatedId = registerTypedSignalCallback(() => {
        unrelatedCount += 1;
      });
      try {
        first.connectTimeout(sharedId);
        second.connectTimeout(sharedId);
        third.connectTimeout(unrelatedId);
        assertEq(first.emitSignal("timeout"), 0, "7a first emit rc");
        assertEq(second.emitSignal("timeout"), 0, "7a second emit rc");
        assertEq(third.emitSignal("timeout"), 0, "7a third emit rc");
        const before = count;
        (first.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, sharedId);
        assertEq(first.isTimeoutConnected(sharedId), false, "7a first disconnected");
        const stillConnected = second.isTimeoutConnected(sharedId);
        first.emitSignal("timeout");
        assertEq(second.emitSignal("timeout"), 0, "7a surviving second emit rc");
        assertEq([before, count, stillConnected], [2, 3, true], "7a sharedId [2,3,true]");
        assertEq(third.isTimeoutConnected(unrelatedId), true, "7a unrelated still connected");
        assertEq(third.emitSignal("timeout"), 0, "7a unrelated emit after first disconnect");
        assertEq(unrelatedCount, 2, "7a unrelated count after first disconnect");

        (second.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, sharedId);
        second.emitSignal("timeout");
        assertEq(count, 3, "7a last disconnect stops sharedId");
        assertEq(third.emitSignal("timeout"), 0, "7a unrelated emit after sharedId last disconnect");
        assertEq(unrelatedCount, 3, "7a unrelated unaffected by sharedId last disconnect");

        assertEq(unregisterTypedSignalCallback(sharedId), true, "7a unregister sharedId");
        assertEq(third.emitSignal("timeout"), 0, "7a unrelated emit after sharedId unregister");
        assertEq(unrelatedCount, 4, "7a unrelated unaffected by sharedId unregister");
      } finally {
        unregisterTypedSignalCallback(sharedId);
        unregisterTypedSignalCallback(unrelatedId);
        first.free();
        second.free();
        third.free();
      }

      // Reverse: disconnect second, emit first
      const r1 = new Timer();
      const r2 = new Timer();
      let revCount = 0;
      const revId = registerTypedSignalCallback(() => {
        revCount += 1;
      });
      try {
        r1.connectTimeout(revId);
        r2.connectTimeout(revId);
        r1.emitSignal("timeout");
        r2.emitSignal("timeout");
        const revBefore = revCount;
        (r2.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, revId);
        assertEq(r2.isTimeoutConnected(revId), false, "7a rev r2 disconnected");
        const r1Still = r1.isTimeoutConnected(revId);
        r2.emitSignal("timeout");
        r1.emitSignal("timeout");
        assertEq([revBefore, revCount, r1Still], [2, 3, true], "7a reverse sharedId [2,3,true]");
      } finally {
        unregisterTypedSignalCallback(revId);
        r1.free();
        r2.free();
      }
    }

    // 7b. Same target, different signals sharing one callbackId (0-arg Timer.timeout + Node.renamed,
    //     and 1-arg Area3D.body_entered + Area3D.body_exited with real Node3D payloads)
    {
      const t = new Timer();
      let hits0 = 0;
      const cbSame0 = registerTypedSignalCallback(() => {
        hits0 += 1;
      });
      try {
        t.connectTimeout(cbSame0);
        t.connectRenamed(cbSame0);
        t.emitSignal("timeout");
        t.emitSignal("renamed");
        assertEq(hits0, 2, "7b same-target 0-arg both signals fire");
        (t.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbSame0);
        assertEq(t.isTimeoutConnected(cbSame0), false, "7b timeout disconnected");
        assertEq(t.isRenamedConnected(cbSame0), true, "7b renamed still connected");
        t.emitSignal("timeout");
        assertEq(hits0, 2, "7b disconnected timeout gives 0");
        t.emitSignal("renamed");
        assertEq(hits0, 3, "7b surviving renamed still fires");
        (t.toNativeTypedObject() as any).disconnectSignal(nodeRenamedSig, cbSame0);
        t.emitSignal("renamed");
        assertEq(hits0, 3, "7b last signal disconnected gives 0");
        t.connectTimeout(cbSame0);
        t.emitSignal("timeout");
        assertEq(hits0, 4, "7b reconnect timeout fires again");
      } finally {
        unregisterTypedSignalCallback(cbSame0);
        t.free();
      }

      const area = new Area3D();
      const bodyA = new Node3D();
      const bodyB = new Node3D();
      bodyA.name = "SameTargetBodyA";
      bodyB.name = "SameTargetBodyB";
      const bodyAId = String(bodyA.getInstanceId());
      const bodyBId = String(bodyB.getInstanceId());
      const log1: Array<[string, string]> = [];
      const cbSame1 = registerTypedSignalCallback((body: any) => {
        log1.push([String(body?.name), String(body?.getInstanceId?.())]);
      });
      try {
        area.connectBodyEntered(cbSame1);
        area.connectBodyExited(cbSame1);
        assertEq(area.emitSignal("body_entered", bodyA), 0, "7b area enter emit");
        assertEq(area.emitSignal("body_exited", bodyB), 0, "7b area exit emit");
        assertEq(log1, [["SameTargetBodyA", bodyAId], ["SameTargetBodyB", bodyBId]], "7b same-target 1-arg both fire");
        (area.toNativeTypedObject() as any).disconnectSignal(areaEnteredSig, cbSame1);
        assertEq(area.isBodyEnteredConnected(cbSame1), false, "7b entered disconnected");
        assertEq(area.isBodyExitedConnected(cbSame1), true, "7b exited still connected");
        log1.length = 0;
        area.emitSignal("body_entered", bodyA);
        area.emitSignal("body_exited", bodyB);
        assertEq(log1, [["SameTargetBodyB", bodyBId]], "7b surviving exited receives exact bodyB identity");
        (area.toNativeTypedObject() as any).disconnectSignal(areaExitedSig, cbSame1);
        log1.length = 0;
        area.emitSignal("body_exited", bodyB);
        assertEq(log1, [], "7b both disconnected gives 0");
        area.connectBodyEntered(cbSame1);
        area.emitSignal("body_entered", bodyA);
        assertEq(log1, [["SameTargetBodyA", bodyAId]], "7b reconnect entered receives exact bodyA identity");
      } finally {
        unregisterTypedSignalCallback(cbSame1);
        bodyA.free();
        bodyB.free();
        area.free();
      }
    }

    // 7c. Signal-ID alias (AnimationMixer.animation_finished 400003 vs AnimationPlayer.animation_finished 5006)
    {
      const ap1 = new AnimationPlayer();
      const ap2 = new AnimationPlayer();
      const animLog: string[] = [];
      const cbAlias = registerTypedSignalCallback((animName: any) => {
        animLog.push(String(animName));
      });
      try {
        // Connect ap1 via AnimationMixer ID + duplicate connect via AnimationPlayer ID
        ap1.connectAnimationFinished(cbAlias);
        ap1.connectAnimationFinished2(cbAlias);
        ap2.connectAnimationFinished2(cbAlias);
        assertEq(ap1.isAnimationFinishedConnected(cbAlias), true, "7c ap1 connected via mixer id");
        assertEq(ap1.isAnimationFinishedConnected2(cbAlias), true, "7c ap1 connected via player id");
        ap1.emitSignal("animation_finished", "walk");
        ap2.emitSignal("animation_finished", "run");
        assertEq(animLog, ["walk", "run"], "7c alias dedup emits once per player");

        // Disconnect ap1 via the OTHER alias (5006)
        (ap1.toNativeTypedObject() as any).disconnectSignal(animPlayerFinSig, cbAlias);
        assertEq(ap1.isAnimationFinishedConnected(cbAlias), false, "7c ap1 disconnected across alias");
        assertEq(ap2.isAnimationFinishedConnected2(cbAlias), true, "7c ap2 still connected");
        animLog.length = 0;
        ap1.emitSignal("animation_finished", "dead");
        ap2.emitSignal("animation_finished", "jump");
        assertEq(animLog, ["jump"], "7c ap2 survives after ap1 alias disconnect");

        // Disconnect ap2 via the OTHER alias (400003) -> last connection removed
        (ap2.toNativeTypedObject() as any).disconnectSignal(animMixerFinSig, cbAlias);
        assertEq(ap2.isAnimationFinishedConnected2(cbAlias), false, "7c ap2 disconnected across alias");
        animLog.length = 0;
        ap2.emitSignal("animation_finished", "silent");
        assertEq(animLog, [], "7c last alias disconnect yields 0 calls");

        // Reconnect ap2 via mixer alias
        ap2.connectAnimationFinished(cbAlias);
        ap2.emitSignal("animation_finished", "victory");
        assertEq(animLog, ["victory"], "7c reconnect after alias disconnect works");
      } finally {
        unregisterTypedSignalCallback(cbAlias);
        ap1.free();
        ap2.free();
      }
    }

    // 7d. Same callbackId across multiple targets (1-arg Area3D.body_entered + alternate getNode wrapper disconnect)
    {
      const holder = new Node3D();
      const area1 = new Area3D();
      const area2 = new Area3D();
      area1.name = "SharedArea1";
      holder.addChild(area1);
      const b1 = new Node3D();
      const b2 = new Node3D();
      b1.name = "MultiBody1";
      b2.name = "MultiBody2";
      const b1Id = String(b1.getInstanceId());
      const b2Id = String(b2.getInstanceId());
      const multiLog: Array<[string, string]> = [];
      const cbMulti = registerTypedSignalCallback((body: any) => {
        multiLog.push([String(body?.name), String(body?.getInstanceId?.())]);
      });
      try {
        area1.connectBodyEntered(cbMulti);
        area2.connectBodyEntered(cbMulti);
        area1.emitSignal("body_entered", b1);
        area2.emitSignal("body_entered", b2);
        assertEq(multiLog, [["MultiBody1", b1Id], ["MultiBody2", b2Id]], "7d multi-target 1-arg both fire");

        // Disconnect area1 via an alternate wrapper obtained from holder.getNode(...)
        const area1Alias = holder.getNode("SharedArea1");
        (area1Alias.toNativeTypedObject() as any).disconnectSignal(areaEnteredSig, cbMulti);
        assertEq(area1.isBodyEnteredConnected(cbMulti), false, "7d area1 disconnected via alternate wrapper");
        assertEq(area2.isBodyEnteredConnected(cbMulti), true, "7d area2 remains connected");
        multiLog.length = 0;
        area1.emitSignal("body_entered", b1);
        area2.emitSignal("body_entered", b2);
        assertEq(multiLog, [["MultiBody2", b2Id]], "7d area2 still delivers exact body2 identity");
      } finally {
        unregisterTypedSignalCallback(cbMulti);
        b1.free();
        b2.free();
        area2.free();
        holder.free();
      }
    }

    // 7e. Duplicate connect, duplicate disconnect, never-connected disconnect, last disconnect + reconnect,
    //     and failed disconnects (disposed target / invalid signal id / incompatible class signal / empty callback id)
    {
      const t1 = new Timer();
      const t2 = new Timer();
      const neverConn = new Timer();
      const disposedTarget = new Timer();
      disposedTarget.free();
      let dupCount = 0;
      const cbDup = registerTypedSignalCallback(() => {
        dupCount += 1;
      });
      try {
        // Duplicate connect x3 on t1, x2 on t2
        t1.connectTimeout(cbDup);
        t1.connectTimeout(cbDup);
        t1.connectTimeout(cbDup);
        t2.connectTimeout(cbDup);
        t2.connectTimeout(cbDup);
        t1.emitSignal("timeout");
        t2.emitSignal("timeout");
        assertEq(dupCount, 2, "7e duplicate connect still emits once per target");

        // Never-connected disconnect must not affect t1 or t2
        (neverConn.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbDup);
        t1.emitSignal("timeout");
        t2.emitSignal("timeout");
        assertEq(dupCount, 4, "7e never-connected disconnect leaves live targets intact");

        // Duplicate disconnect x3 on t1 must not drop t2
        (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbDup);
        (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbDup);
        (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbDup);
        assertEq(t1.isTimeoutConnected(cbDup), false, "7e t1 disconnected after 1st disconnect");
        assertEq(t2.isTimeoutConnected(cbDup), true, "7e t2 survives triple disconnect of t1");
        t1.emitSignal("timeout");
        t2.emitSignal("timeout");
        assertEq(dupCount, 5, "7e only t2 fires after triple disconnect of t1");

        // Failed disconnect operations must throw and must NOT remove t2's live connection
        assertThrows(
          () => (disposedTarget.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbDup),
          /JSB_OBJECT_DISPOSED/,
          "7e disposed target disconnect throws",
        );
        assertThrows(
          () => (t1.toNativeTypedObject() as any).disconnectSignal(99999999, cbDup),
          /JSB_METHOD_NOT_BOUND/,
          "7e invalid signal id disconnect throws",
        );
        assertThrows(
          () => (t1.toNativeTypedObject() as any).disconnectSignal(areaEnteredSig, cbDup),
          /JSB_TYPE_MISMATCH|JSB_METHOD_NOT_BOUND/,
          "7e incompatible class signal id disconnect throws",
        );
        assertThrows(
          () => (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, ""),
          /JSB_TYPE_MISMATCH/,
          "7e empty callback id disconnect throws",
        );
        assertEq(t2.isTimeoutConnected(cbDup), true, "7e t2 still connected after failed disconnects");
        t2.emitSignal("timeout");
        assertEq(dupCount, 6, "7e t2 still fires after failed disconnects");

        // Single disconnect on t2 removes last connection (even though t2 was duplicate-connected x2!)
        (t2.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbDup);
        assertEq(t2.isTimeoutConnected(cbDup), false, "7e t2 disconnected cleanly");
        t2.emitSignal("timeout");
        assertEq(dupCount, 6, "7e last disconnect yields 0 calls");

        // Reconnect after last disconnect
        t2.connectTimeout(cbDup);
        assertEq(t2.isTimeoutConnected(cbDup), true, "7e reconnected");
        t2.emitSignal("timeout");
        assertEq(dupCount, 7, "7e reconnect after last disconnect fires cleanly");
      } finally {
        unregisterTypedSignalCallback(cbDup);
        t1.free();
        t2.free();
        neverConn.free();
      }
    }

    // 7f. Ordinary JS function callbacks tested separately from manually registered string IDs
    {
      const ft1 = new Timer();
      const ft2 = new Timer();
      const fa1 = new Area3D();
      const fa2 = new Area3D();
      const fb1 = new Node3D();
      const fb2 = new Node3D();
      fb1.name = "PlainFnBody1";
      fb2.name = "PlainFnBody2";
      const fb1Id = String(fb1.getInstanceId());
      const fb2Id = String(fb2.getInstanceId());
      let fnTimerCount = 0;
      const fnAreaLog: Array<[string, string]> = [];
      const sharedPlainTimerFn = () => {
        fnTimerCount += 1;
      };
      const sharedPlainAreaFn = (body: any) => {
        fnAreaLog.push([String(body?.name), String(body?.getInstanceId?.())]);
      };
      try {
        ft1.connectTimeout(sharedPlainTimerFn);
        ft2.connectTimeout(sharedPlainTimerFn);
        ft1.emitSignal("timeout");
        ft2.emitSignal("timeout");
        assertEq(fnTimerCount, 2, "7f plain fn both timers fire");
        ft1.free();
        assertEq(ft2.isTimeoutConnected(sharedPlainTimerFn), true, "7f plain fn ft2 survives ft1.free()");
        ft2.emitSignal("timeout");
        assertEq(fnTimerCount, 3, "7f plain fn ft2 still fires after ft1.free()");

        fa1.connectBodyEntered(sharedPlainAreaFn);
        fa2.connectBodyEntered(sharedPlainAreaFn);
        fa1.emitSignal("body_entered", fb1);
        fa2.emitSignal("body_entered", fb2);
        assertEq(fnAreaLog, [["PlainFnBody1", fb1Id], ["PlainFnBody2", fb2Id]], "7f plain fn both areas fire");
        fa1.free();
        fnAreaLog.length = 0;
        fa2.emitSignal("body_entered", fb2);
        assertEq(fnAreaLog, [["PlainFnBody2", fb2Id]], "7f plain fn fa2 survives fa1.free() with exact body identity");
      } finally {
        fb1.free();
        fb2.free();
        fa2.free();
        ft2.free();
      }
    }

    passed.push("7_shared_callback_id_dispatch_and_edge_matrix");
  }

  // 8. Re-entrant self-disconnect + nested emit, target free (direct & indirect parent.free),
  //    explicit unregister (0 calls to old closure), handle reuse, and create/destroy/reconnect loop stress
  {
    const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
    const areaEnteredSig = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];

    // 8a. Re-entrant self-disconnect + nested emit (0-arg Timer + 1-arg Area3D)
    {
      const first = new Timer();
      const second = new Timer();
      const trace: string[] = [];
      let depth = 0;
      let cbReent0 = "";
      cbReent0 = registerTypedSignalCallback(() => {
        if (depth === 0) {
          depth = 1;
          trace.push("outer:enter");
          (first.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbReent0);
          assertEq(first.isTimeoutConnected(cbReent0), false, "8a first disconnected inside callback");
          assertEq(second.isTimeoutConnected(cbReent0), true, "8a second still connected inside callback");
          // Re-emitting disconnected first must not re-enter or replay
          first.emitSignal("timeout");
          // Nested emit to surviving second MUST dispatch synchronously
          second.emitSignal("timeout");
          trace.push("outer:exit");
          depth = 2;
        } else if (depth === 1) {
          trace.push("inner:enter");
          // Disconnect the LAST connection inside the nested callback too!
          (second.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbReent0);
          second.emitSignal("timeout");
          trace.push("inner:exit");
        } else {
          trace.push("unexpected:" + String(depth));
        }
      });
      try {
        first.connectTimeout(cbReent0);
        second.connectTimeout(cbReent0);
        assertEq(first.emitSignal("timeout"), 0, "8a outer emit rc");
        assertEq(
          trace,
          ["outer:enter", "inner:enter", "inner:exit", "outer:exit"],
          "8a 0-arg reentrant self-disconnect + nested emit ordering",
        );
        // After both disconnected inside callback, further emits must produce 0 calls
        first.emitSignal("timeout");
        second.emitSignal("timeout");
        assertEq(trace.length, 4, "8a no replay after nested last-disconnect");
      } finally {
        unregisterTypedSignalCallback(cbReent0);
        first.free();
        second.free();
      }

      // 1-arg Area3D re-entrant self-disconnect + nested emit with distinct real Node3D payloads
      const a1 = new Area3D();
      const a2 = new Area3D();
      const ob1 = new Node3D();
      const ob2 = new Node3D();
      ob1.name = "ReentrantOuterBody";
      ob2.name = "ReentrantInnerBody";
      const ob1Id = String(ob1.getInstanceId());
      const ob2Id = String(ob2.getInstanceId());
      const trace1: string[] = [];
      let stage = 0;
      let cbReent1 = "";
      cbReent1 = registerTypedSignalCallback((body: any) => {
        const tag = `${String(body?.name)}#${String(body?.getInstanceId?.())}`;
        if (stage === 0) {
          stage = 1;
          trace1.push("outer:start:" + tag);
          (a1.toNativeTypedObject() as any).disconnectSignal(areaEnteredSig, cbReent1);
          a1.emitSignal("body_entered", ob1);
          a2.emitSignal("body_entered", ob2);
          trace1.push("outer:end:" + tag);
          stage = 2;
        } else if (stage === 1) {
          trace1.push("inner:" + tag);
        } else {
          trace1.push("unexpected:" + tag);
        }
      });
      try {
        a1.connectBodyEntered(cbReent1);
        a2.connectBodyEntered(cbReent1);
        a1.emitSignal("body_entered", ob1);
        assertEq(
          trace1,
          [
            `outer:start:ReentrantOuterBody#${ob1Id}`,
            `inner:ReentrantInnerBody#${ob2Id}`,
            `outer:end:ReentrantOuterBody#${ob1Id}`,
          ],
          "8a 1-arg reentrant self-disconnect + nested emit exact order and body identity",
        );
      } finally {
        unregisterTypedSignalCallback(cbReent1);
        ob1.free();
        ob2.free();
        a1.free();
        a2.free();
      }
    }

    // 8b. Target free (direct first.free() AND indirect child free via parent.free()) does not affect survivor
    {
      const direct1 = new Timer();
      const direct2 = new Timer();
      let directCount = 0;
      const cbDirect = registerTypedSignalCallback(() => {
        directCount += 1;
      });
      try {
        direct1.connectTimeout(cbDirect);
        direct2.connectTimeout(cbDirect);
        direct1.emitSignal("timeout");
        direct1.free();
        assertEq(direct2.isTimeoutConnected(cbDirect), true, "8b direct2 survives direct1.free()");
        direct2.emitSignal("timeout");
        assertEq(directCount, 2, "8b direct2 still fires after direct1.free()");
      } finally {
        unregisterTypedSignalCallback(cbDirect);
        direct2.free();
      }

      const parent = new Node3D();
      const childTimer = new Timer();
      const survivor = new Timer();
      parent.addChild(childTimer);
      let indirectCount = 0;
      const cbIndirect = registerTypedSignalCallback(() => {
        indirectCount += 1;
      });
      try {
        childTimer.connectTimeout(cbIndirect);
        survivor.connectTimeout(cbIndirect);
        childTimer.emitSignal("timeout");
        parent.free();
        assertEq(survivor.isTimeoutConnected(cbIndirect), true, "8b survivor stays connected after parent.free()");
        survivor.emitSignal("timeout");
        assertEq(indirectCount, 2, "8b survivor fires after indirect child free");
        (survivor.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbIndirect);
        survivor.emitSignal("timeout");
        assertEq(indirectCount, 2, "8b survivor stops after last disconnect following indirect free");
        survivor.connectTimeout(cbIndirect);
        survivor.emitSignal("timeout");
        assertEq(indirectCount, 3, "8b survivor reconnects cleanly after indirect free + disconnect");
      } finally {
        unregisterTypedSignalCallback(cbIndirect);
        survivor.free();
      }
    }

    // 8c. Explicit unregisterTypedSignalCallback -> 0 calls to old closure even while targets stay connected,
    //     plus nested unregister inside callback, duplicate unregister, and no reactivation on reconnect
    {
      const u1 = new Timer();
      const u2 = new Timer();
      let oldClosureCalls = 0;
      const cbUnreg = registerTypedSignalCallback(() => {
        oldClosureCalls += 1;
      });
      try {
        u1.connectTimeout(cbUnreg);
        u2.connectTimeout(cbUnreg);
        u1.emitSignal("timeout");
        u2.emitSignal("timeout");
        assertEq(oldClosureCalls, 2, "8c calls before unregister");
        assertEq(unregisterTypedSignalCallback(cbUnreg), true, "8c unregister returns true");
        assertEq(unregisterTypedSignalCallback(cbUnreg), false, "8c second unregister returns false");
        assertEq(u2.isTimeoutConnected(cbUnreg), true, "8c same-gen host connection query stays true after unregister");
        u1.emitSignal("timeout");
        u2.emitSignal("timeout");
        assertEq(oldClosureCalls, 2, "8c old closure gets 0 calls after unregister");
        // Reconnecting an already-unregistered ID must NOT reactivate the old callback
        u2.connectTimeout(cbUnreg);
        u2.emitSignal("timeout");
        assertEq(oldClosureCalls, 2, "8c reconnect of unregistered ID must not reactivate");
      } finally {
        u1.free();
        u2.free();
      }

      // Nested unregister inside callback must safely prevent inner nested dispatch without UAF or replay
      const nu1 = new Timer();
      const nu2 = new Timer();
      const nuTrace: string[] = [];
      let cbNestedUnreg = "";
      cbNestedUnreg = registerTypedSignalCallback(() => {
        nuTrace.push("outer:start");
        assertEq(unregisterTypedSignalCallback(cbNestedUnreg), true, "8c nested unregister true");
        assertEq(unregisterTypedSignalCallback(cbNestedUnreg), false, "8c nested duplicate unregister false");
        nu2.emitSignal("timeout");
        nuTrace.push("outer:end");
      });
      try {
        nu1.connectTimeout(cbNestedUnreg);
        nu2.connectTimeout(cbNestedUnreg);
        nu1.emitSignal("timeout");
        assertEq(nuTrace, ["outer:start", "outer:end"], "8c nested unregister suppresses inner dispatch");
        nu1.emitSignal("timeout");
        nu2.emitSignal("timeout");
        assertEq(nuTrace.length, 2, "8c no replay after nested unregister");
      } finally {
        nu1.free();
        nu2.free();
      }
    }

    // 8d. Handle reuse + 150-iteration create/connect/disconnect/free/indirect-free/reconnect stress
    {
      let reuseCalls = 0;
      const cbReuse = registerTypedSignalCallback(() => {
        reuseCalls += 1;
      });
      try {
        const oldT = new Timer();
        oldT.connectTimeout(cbReuse);
        oldT.emitSignal("timeout");
        assertEq(reuseCalls, 1, "8d oldT fires before free");
        oldT.free();
        const newT = new Timer();
        try {
          assertEq(newT.isTimeoutConnected(cbReuse), false, "8d fresh timer not falsely connected");
          newT.connectTimeout(cbReuse);
          newT.emitSignal("timeout");
          assertEq(reuseCalls, 2, "8d newT fires after handle reuse");
          (newT.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbReuse);
          newT.emitSignal("timeout");
          assertEq(reuseCalls, 2, "8d newT stops after disconnect");
        } finally {
          newT.free();
        }
      } finally {
        unregisterTypedSignalCallback(cbReuse);
      }

      for (let i = 0; i < 150; i += 1) {
        let iterHits = 0;
        const cbIter = registerTypedSignalCallback(() => {
          iterHits += 1;
        });
        const p = new Node3D();
        const c = new Timer();
        p.addChild(c);
        const s1 = new Timer();
        const s2 = new Timer();
        try {
          c.connectTimeout(cbIter);
          s1.connectTimeout(cbIter);
          s2.connectTimeout(cbIter);
          c.emitSignal("timeout");
          s1.emitSignal("timeout");
          s2.emitSignal("timeout");
          assertEq(iterHits, 3, `8d stress[${i}] initial 3`);
          (s1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbIter);
          p.free();
          s2.emitSignal("timeout");
          assertEq(iterHits, 4, `8d stress[${i}] s2 survives disconnect + indirect free`);
          (s2.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbIter);
          s2.emitSignal("timeout");
          assertEq(iterHits, 4, `8d stress[${i}] s2 stopped`);
          s2.connectTimeout(cbIter);
          s2.emitSignal("timeout");
          assertEq(iterHits, 5, `8d stress[${i}] s2 reconnected`);
          (s2.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbIter);
        } finally {
          unregisterTypedSignalCallback(cbIter);
          s1.free();
          s2.free();
        }
      }
    }

    passed.push("8_shared_callback_id_reentrancy_free_unregister_and_cleanup_stress");
  }

  return { ok: true, passed };
}

function getOrCreateSharedSignalAnchor(): { anchor: Node3D; t1: Timer; t2: Timer; t3: Timer } {
  const tree = Engine.getMainLoop() as SceneTree;
  const root = tree.getRoot();
  const anchorName = "__godottsx_shared_sig_lifecycle_anchor";
  let anchor = root.getNodeOrNull(anchorName) as Node3D | null;
  if (!anchor) {
    anchor = new Node3D();
    anchor.name = anchorName;
    const t1 = new Timer();
    t1.name = "SharedT1";
    const t2 = new Timer();
    t2.name = "SharedT2";
    const t3 = new Timer();
    t3.name = "SharedT3";
    anchor.addChild(t1);
    anchor.addChild(t2);
    anchor.addChild(t3);
    root.addChild(anchor);
  }
  return {
    anchor,
    t1: anchor.getNode("SharedT1") as Timer,
    t2: anchor.getNode("SharedT2") as Timer,
    t3: anchor.getNode("SharedT3") as Timer,
  };
}

export function lifecycleSetupSharedSignal() {
  const g: any = globalThis;
  if (!Array.isArray(g.__sharedSigLifecycleLog)) {
    g.__sharedSigLifecycleLog = [];
  }
  const { t1, t2, t3 } = getOrCreateSharedSignalAnchor();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const myGen = LIFECYCLE_GEN;
  const cbId = registerTypedSignalCallback(() => {
    g.__sharedSigLifecycleLog.push(myGen);
  });
  const dualCbId = registerTypedSignalCallback(() => {
    g.__sharedSigLifecycleLog.push("dual:" + myGen);
  });
  let unregHits = 0;
  const unregCbId = registerTypedSignalCallback(() => {
    unregHits += 1;
    g.__sharedSigLifecycleLog.push("unreg:" + myGen);
  });
  g.__sharedSigLastCbId = cbId;
  t1.connectTimeout(cbId);
  t2.connectTimeout(cbId);
  // Real second distinct callbackId on the SAME Timer (t2) & SAME signal ("timeout")
  t2.connectTimeout(dualCbId);
  // Independent persistent Timer (t3) for explicit-unregister control
  t3.connectTimeout(unregCbId);
  assertEq(t2.isTimeoutConnected(cbId), true, "lifecycleSetup t2 cbId connected");
  assertEq(t2.isTimeoutConnected(dualCbId), true, "lifecycleSetup t2 dualCbId connected");
  assertEq(t1.isTimeoutConnected(dualCbId), false, "lifecycleSetup t1 must not falsely match dualCbId");
  t1.emitSignal("timeout");
  t2.emitSignal("timeout");
  t3.emitSignal("timeout");
  assertEq(unregHits, 1, "lifecycleSetup unregCbId initial fire");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === "dual:" + myGen).length, 1, "lifecycleSetup dualCbId initial fire on same Timer");
  assertEq(unregisterTypedSignalCallback(unregCbId), true, "lifecycleSetup unregister unregCbId");
  const before = g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length;
  (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbId);
  const t2Still = t2.isTimeoutConnected(cbId);
  const t2DualStill = t2.isTimeoutConnected(dualCbId);
  t2.emitSignal("timeout");
  t3.emitSignal("timeout");
  assertEq(unregHits, 1, "lifecycleSetup unregCbId silent after unregister");
  const after = g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length;
  const dualAfter = g.__sharedSigLifecycleLog.filter((x: string) => x === "dual:" + myGen).length;
  assertEq([before, after, t2Still], [2, 3, true], `lifecycleSetupSharedSignal(${myGen}) [2,3,true]`);
  assertEq([dualAfter, t2DualStill], [2, true], `lifecycleSetupSharedSignal(${myGen}) dual on t2`);
  const probe = new SharedSignalLifecycleProbe();
  const marker = probe.readMarker();
  return { ok: true, gen: myGen, cbId, dualCbId, unregCbId, before, after, t2Still, marker };
}

export function lifecycleVerifyAfterTvmOnlySwap(cbId: string, dualCbId: string, unregCbId: string) {
  const g: any = globalThis;
  const { t1, t2, t3 } = getOrCreateSharedSignalAnchor();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const myGen = LIFECYCLE_GEN;
  const before = g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length;
  const dualBefore = g.__sharedSigLifecycleLog.filter((x: string) => x === "dual:" + myGen).length;
  const unregBefore = g.__sharedSigLifecycleLog.filter((x: string) => x === "unreg:" + myGen).length;
  assertEq(t2.isTimeoutConnected(cbId), true, "tvm-only t2 cbId remains connected");
  assertEq(t2.isTimeoutConnected(dualCbId), true, "tvm-only t2 dualCbId remains connected");
  assertEq(t3.isTimeoutConnected(unregCbId), true, "tvm-only unregistered host conn on t3 still present before full reload");
  t2.emitSignal("timeout");
  t3.emitSignal("timeout");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length, before + 1, "tvm-only t2 cbId still fires");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === "dual:" + myGen).length, dualBefore + 1, "tvm-only t2 dualCbId still fires");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === "unreg:" + myGen).length, unregBefore, "tvm-only must not reactivate unregistered callback");
  t1.connectTimeout(cbId);
  t1.emitSignal("timeout");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length, before + 2, "tvm-only t1 reconnect fires");
  (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbId);
  t2.emitSignal("timeout");
  t3.emitSignal("timeout");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length, before + 3, "tvm-only t2 cbId survives t1 disconnect");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === "dual:" + myGen).length, dualBefore + 2, "tvm-only t2 dualCbId survives t1 disconnect");
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === "unreg:" + myGen).length, unregBefore, "tvm-only unregistered still silent");
  const probe = new SharedSignalLifecycleProbe();
  assertThrows(
    () => probe.readMarker(),
    /JSB_OBJECT_DISPOSED/,
    "tvm-only swap invalidates pre-swap TVM function binding",
  );
  const tvmFn0 = Array.isArray(g.__jb_tvm_fns) ? g.__jb_tvm_fns[0] : null;
  assertEq(typeof tvmFn0, "function", "tvm-only new __jb_tvm_fns[0] installed");
  const marker = tvmFn0();
  return { ok: true, gen: myGen, marker, logLen: g.__sharedSigLifecycleLog.length };
}

export function lifecycleVerifyAfterReload(oldCbId: string, oldDualCbId: string, oldUnregCbId: string) {
  const g: any = globalThis;
  if (!Array.isArray(g.__sharedSigLifecycleLog)) {
    g.__sharedSigLifecycleLog = [];
  }
  const { t1, t2, t3 } = getOrCreateSharedSignalAnchor();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const myGen = LIFECYCLE_GEN;

  // Old generation connections (live dual IDs AND previously unregistered!) on persistent timers must be disconnected
  const oldGen1Before = g.__sharedSigLifecycleLog.filter((x: string) => x === "gen1").length;
  const oldDualBefore = g.__sharedSigLifecycleLog.filter((x: string) => x === "dual:gen1").length;
  const oldUnregBefore = g.__sharedSigLifecycleLog.filter((x: string) => x === "unreg:gen1").length;
  assertEq(t1.isTimeoutConnected(oldCbId), false, `reload(${myGen}) t1 oldCbId disconnected`);
  assertEq(t2.isTimeoutConnected(oldCbId), false, `reload(${myGen}) t2 oldCbId disconnected`);
  assertEq(t2.isTimeoutConnected(oldDualCbId), false, `reload(${myGen}) t2 oldDualCbId disconnected`);
  assertEq(t3.isTimeoutConnected(oldUnregCbId), false, `reload(${myGen}) t3 oldUnregCbId disconnected`);
  assertEq(t1.emitSignal("timeout"), 2, `reload(${myGen}) t1 disconnected returns ERR_UNAVAILABLE(2)`);
  assertEq(t2.emitSignal("timeout"), 2, `reload(${myGen}) t2 disconnected returns ERR_UNAVAILABLE(2)`);
  assertEq(t3.emitSignal("timeout"), 2, `reload(${myGen}) t3 disconnected returns ERR_UNAVAILABLE(2)`);
  const oldGen1After = g.__sharedSigLifecycleLog.filter((x: string) => x === "gen1").length;
  const oldDualAfter = g.__sharedSigLifecycleLog.filter((x: string) => x === "dual:gen1").length;
  const oldUnregAfter = g.__sharedSigLifecycleLog.filter((x: string) => x === "unreg:gen1").length;
  assertEq(oldGen1After, oldGen1Before, `reload(${myGen}) old gen1 closure gets 0 calls`);
  assertEq(oldDualAfter, oldDualBefore, `reload(${myGen}) old dual closure gets 0 calls`);
  assertEq(oldUnregAfter, oldUnregBefore, `reload(${myGen}) old unregistered closure gets 0 calls`);

  // Register fresh callback in new generation and verify shared-ID semantics
  const newCbId = registerTypedSignalCallback(() => {
    g.__sharedSigLifecycleLog.push(myGen);
  });
  t1.connectTimeout(newCbId);
  t2.connectTimeout(newCbId);
  t1.emitSignal("timeout");
  t2.emitSignal("timeout");
  const before = g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length;
  (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, newCbId);
  const t2Still = t2.isTimeoutConnected(newCbId);
  t2.emitSignal("timeout");
  const after = g.__sharedSigLifecycleLog.filter((x: string) => x === myGen).length;
  assertEq([before, after, t2Still], [2, 3, true], `reload(${myGen}) fresh sharedId [2,3,true]`);
  assertEq(g.__sharedSigLifecycleLog.filter((x: string) => x === "gen1").length, oldGen1Before, `reload(${myGen}) gen1 still untouched`);
  const probe = new SharedSignalLifecycleProbe();
  return { ok: true, gen: myGen, newCbId, marker: probe.readMarker(), t2Still };
}

export function lifecycleVerifyAfterDisposeRebuild() {
  const { anchor, t1, t2, t3 } = getOrCreateSharedSignalAnchor();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  let vm2Count = 0;
  // Fresh JSContext starts callback numbering at jsb_qjs_signal_cb_1, matching VM #1's first ID!
  const vm2CbId = registerTypedSignalCallback(() => {
    vm2Count += 1;
  });
  const freshTimer = new Timer();
  try {
    freshTimer.connectTimeout(vm2CbId);
    // Emitting on old persistent t1/t2/t3 (which were connected in disposed VM #1) MUST NOT fire vm2CbId!
    assertEq(t1.isTimeoutConnected(vm2CbId), false, "dispose-rebuild t1 must not carry stale connection");
    assertEq(t2.isTimeoutConnected(vm2CbId), false, "dispose-rebuild t2 must not carry stale connection");
    assertEq(t3.isTimeoutConnected(vm2CbId), false, "dispose-rebuild t3 must not carry stale connection");
    t1.emitSignal("timeout");
    t2.emitSignal("timeout");
    t3.emitSignal("timeout");
    assertEq(vm2Count, 0, "dispose-rebuild stale persistent timers produce 0 calls in fresh VM");

    // Fresh timer fires normally
    freshTimer.emitSignal("timeout");
    assertEq(vm2Count, 1, "dispose-rebuild fresh timer fires");

    // Reconnect t1 & t2 in VM #2 and verify full shared-ID behavior
    t1.connectTimeout(vm2CbId);
    t2.connectTimeout(vm2CbId);
    t1.emitSignal("timeout");
    t2.emitSignal("timeout");
    assertEq(vm2Count, 3, "dispose-rebuild t1+t2 fire");
    (t1.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, vm2CbId);
    assertEq(t2.isTimeoutConnected(vm2CbId), true, "dispose-rebuild t2 still connected");
    t2.emitSignal("timeout");
    assertEq(vm2Count, 4, "dispose-rebuild t2 fires after t1 disconnect");
    (t2.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, vm2CbId);
    (freshTimer.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, vm2CbId);
    freshTimer.emitSignal("timeout");
    t2.emitSignal("timeout");
    assertEq(vm2Count, 4, "dispose-rebuild all disconnected gives 0 calls");
    return { ok: true, vm2CbId, vm2Count };
  } finally {
    unregisterTypedSignalCallback(vm2CbId);
    freshTimer.free();
    anchor.free();
  }
}

export function verifyFreeWithoutUnregisterStageA(anchorName: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const g: any = globalThis;
  g.__stageAHits = 0;
  const cbId = registerTypedSignalCallback(() => {
    g.__stageAHits += 1;
  });
  const anchor = new Node3D();
  anchor.name = anchorName;
  const p = new Node3D();
  p.name = "P";
  const c = new Timer();
  c.name = "C";
  p.addChild(c);
  const t1 = new Timer();
  t1.name = "T1";
  const t2 = new Timer();
  t2.name = "T2";
  anchor.addChild(p);
  anchor.addChild(t1);
  anchor.addChild(t2);
  root.addChild(anchor);
  const childObjId = String(c.getInstanceId());
  c.connectTimeout(cbId);
  t1.connectTimeout(cbId);
  t2.connectTimeout(cbId);
  c.emitSignal("timeout");
  t1.emitSignal("timeout");
  t2.emitSignal("timeout");
  assertEq(g.__stageAHits, 3, "stageA initial 3");
  // Handle-only free on parent & t1 does NOT destroy Godot SceneTree nodes
  p.free();
  t1.free();
  const cLive = root.getNodeOrNull(anchorName + "/P/C") as Timer | null;
  assertEq(cLive ? String(cLive.getInstanceId()) : null, childObjId, "stageA child ObjectID preserved after parent.free()");
  assertEq(cLive ? cLive.isTimeoutConnected(cbId) : false, true, "stageA child stays connected after parent.free()");
  assertEq(cLive ? cLive.emitSignal("timeout") : -1, 0, "stageA child emitSignal returns 0 after parent.free()");
  assertEq(g.__stageAHits, 4, "stageA live child STILL fires after parent.free()");
  t2.emitSignal("timeout");
  assertEq(g.__stageAHits, 5, "stageA survivor t2 fires");
  (t2.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, cbId);
  t2.free();
  // Save live child handle so Stage B can verify real Godot host destruction after queueFree() + frames
  g.__stageAChildRef = cLive;
  // Intentionally DO NOT call unregisterTypedSignalCallback(cbId) before real host destruction!
  return { ok: true, cbId, childObjId, hits: g.__stageAHits };
}

export function verifyRealHostDestructionStageBQueueFree(anchorName: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const anchor = root.getNodeOrNull(anchorName);
  assertEq(anchor !== null, true, "stageB anchor exists before queueFree");
  anchor!.queueFree();
  return { ok: true };
}

export function verifyRealHostDestructionStageBCheck(anchorName: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const g: any = globalThis;
  assertEq(root.getNodeOrNull(anchorName), null, "stageB anchor really destroyed by Godot SceneTree");
  const oldChild = g.__stageAChildRef as Timer | null;
  g.__stageAChildRef = null;
  assertEq(oldChild !== null, true, "stageB saved old child wrapper exists");
  assertThrows(
    () => oldChild!.getInstanceId(),
    /JSB_OBJECT_DISPOSED/,
    "stageB old child wrapper invalidated after real host destruction",
  );
  return { ok: true };
}

export function runSurvivingChildAndMultiIdSuite(prefix: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const areaBodyEnteredSig = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
  const disconnectTimer = (t: Timer, id: string) => {
    (t.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, id);
  };
  const disconnectArea = (a: Area3D, id: string) => {
    (a.toNativeTypedObject() as any).disconnectSignal(areaBodyEnteredSig, id);
  };

  // 11a. Surviving child after parent.free(): manual / function / shared x release=false/true
  let idx = 0;
  for (const mode of ["manual", "function", "shared"]) {
    for (const release of [false, true]) {
      const label = `${prefix}_Child_${idx++}`;
      const parent = new Node();
      const child = new Timer();
      const other = new Timer();
      parent.name = label;
      child.name = "Child";
      parent.addChild(child);
      root.addChild(parent);
      const objectId = String(child.getInstanceId());
      let calls = 0;
      const handler = () => {
        calls += 1;
      };
      const binding: any = mode === "function" ? handler : registerTypedSignalCallback(handler);
      child.connectTimeout(binding);
      if (mode === "shared") other.connectTimeout(binding);
      const trace: number[] = [];
      const connFlags: boolean[] = [];
      const fire = () => {
        connFlags.push(child.isTimeoutConnected(binding));
        const rc = child.emitSignal("timeout");
        trace.push(rc, calls);
      };
      fire();
      if (release) parent.free();
      const current = root.getNodeOrNull(label + "/Child") as Timer | null;
      assertEq(current ? String(current.getInstanceId()) : null, objectId, `11a(${mode},${release}) live ObjectID`);
      fire();
      if (mode === "shared" && typeof binding === "string") disconnectTimer(other, binding);
      fire();
      if (mode === "shared") other.connectTimeout(binding);
      fire();
      assertEq(connFlags, [true, true, true, true], `11a(${mode},${release}) connected flags`);
      assertEq(trace, [0, 1, 0, 2, 0, 3, 0, 4], `11a(${mode},${release}) trace [0,1,0,2,0,3,0,4]`);
      if (typeof binding === "string") {
        if (mode === "shared") disconnectTimer(other, binding);
        disconnectTimer(child, binding);
        unregisterTypedSignalCallback(binding);
      } else {
        // Queue-free anchor so function-mode host connection is genuinely destroyed in Godot
      }
      other.free();
      const anchor = root.getNodeOrNull(label);
      if (anchor) anchor.queueFree();
    }
  }

  // 11b. Distinct callback identity: foreign ID, same-source dual ID (forward, reverse, reconnect,
  //      duplicate idempotent, normal functions, 1-arg Area3D object, in-callback disconnect/unregister,
  //      and independent external Object.connect listener untouched)
  {
    // Foreign ID query & no-op disconnect
    const target = new Timer();
    const other = new Timer();
    let countA = 0;
    let countB = 0;
    const idA = registerTypedSignalCallback(() => { countA += 1; });
    const idB = registerTypedSignalCallback(() => { countB += 1; });
    try {
      target.connectTimeout(idA);
      other.connectTimeout(idB);
      assertEq(target.isTimeoutConnected(idA), true, "11b foreign target idA true");
      assertEq(target.isTimeoutConnected(idB), false, "11b foreign target idB false");
      assertEq(other.isTimeoutConnected(idA), false, "11b foreign other idA false");
      target.emitSignal("timeout");
      other.emitSignal("timeout");
      assertEq([countA, countB], [1, 1], "11b foreign before [1,1]");
      disconnectTimer(target, idB);
      assertEq(target.isTimeoutConnected(idA), true, "11b foreign disconnect idB must not drop idA");
      assertEq(other.isTimeoutConnected(idB), true, "11b foreign disconnect on target must not drop other");
      target.emitSignal("timeout");
      other.emitSignal("timeout");
      assertEq([countA, countB], [2, 2], "11b foreign after [2,2]");
    } finally {
      disconnectTimer(target, idA);
      disconnectTimer(other, idB);
      unregisterTypedSignalCallback(idA);
      unregisterTypedSignalCallback(idB);
      target.free();
      other.free();
    }

    // Same-source dual ID: order, duplicate idempotency, forward disconnect, reverse disconnect, reconnect,
    // and independent Object.connect external listener untouched
    const t = new Timer();
    const calls: string[] = [];
    const id1 = registerTypedSignalCallback(() => { calls.push("A"); });
    const id2 = registerTypedSignalCallback(() => { calls.push("B"); });
    let extHits = 0;
    try {
      t.connect("timeout", () => {
        extHits += 1;
        calls.push("EXT");
      });
      t.connectTimeout(id1);
      t.connectTimeout(id1); // duplicate connect must be idempotent
      t.connectTimeout(id2);
      assertEq([t.isTimeoutConnected(id1), t.isTimeoutConnected(id2)], [true, true], "11b multi both true");
      t.emitSignal("timeout");
      assertEq(calls, ["EXT", "A", "B"], "11b multi exact connection order + idempotent");
      disconnectTimer(t, id1);
      assertEq([t.isTimeoutConnected(id1), t.isTimeoutConnected(id2)], [false, true], "11b multi disconnect first");
      t.emitSignal("timeout");
      assertEq(calls, ["EXT", "A", "B", "EXT", "B"], "11b multi second + external still fire");
      // Reconnect id1 (now appended after id2) & reverse-disconnect id2 first
      t.connectTimeout(id1);
      t.emitSignal("timeout");
      assertEq(calls, ["EXT", "A", "B", "EXT", "B", "EXT", "B", "A"], "11b multi reconnect preserves order");
      disconnectTimer(t, id2);
      assertEq([t.isTimeoutConnected(id1), t.isTimeoutConnected(id2)], [true, false], "11b multi reverse disconnect");
      t.emitSignal("timeout");
      assertEq(calls, ["EXT", "A", "B", "EXT", "B", "EXT", "B", "A", "EXT", "A"], "11b multi id1 survives reverse disconnect");
      disconnectTimer(t, id1);
      t.emitSignal("timeout");
      assertEq(extHits, 5, "11b external Object.connect listener unaffected by typed disconnects");
    } finally {
      disconnectTimer(t, id1);
      disconnectTimer(t, id2);
      unregisterTypedSignalCallback(id1);
      unregisterTypedSignalCallback(id2);
      root.addChild(t);
      t.queueFree();
    }

    // Normal JS functions on same Timer & same signal
    const tf = new Timer();
    const fnCalls: string[] = [];
    const fnA = () => { fnCalls.push("fnA"); };
    const fnB = () => { fnCalls.push("fnB"); };
    try {
      tf.connectTimeout(fnA);
      tf.connectTimeout(fnB);
      assertEq([tf.isTimeoutConnected(fnA), tf.isTimeoutConnected(fnB)], [true, true], "11b normal fns both true");
      tf.emitSignal("timeout");
      assertEq(fnCalls, ["fnA", "fnB"], "11b normal fns order");
    } finally {
      root.addChild(tf);
      tf.queueFree();
    }

    // 1-arg real Godot Object signal (Area3D.body_entered) with TWO distinct IDs on same Area3D
    const area = new Area3D();
    const body = new Node3D();
    body.name = "DualBodyProbe";
    const expectedBodyId = String(body.getInstanceId());
    const argLog: string[] = [];
    const a1 = registerTypedSignalCallback((b: any) => {
      argLog.push("1:" + String(b.getInstanceId()) + ":" + b.name);
    });
    const a2 = registerTypedSignalCallback((b: any) => {
      argLog.push("2:" + String(b.getInstanceId()) + ":" + b.name);
    });
    try {
      area.connectBodyEntered(a1);
      area.connectBodyEntered(a2);
      assertEq([area.isBodyEnteredConnected(a1), area.isBodyEnteredConnected(a2)], [true, true], "11b Area3D dual connected");
      area.emitSignal("body_entered", body);
      assertEq(argLog, [`1:${expectedBodyId}:DualBodyProbe`, `2:${expectedBodyId}:DualBodyProbe`], "11b Area3D dual 1-arg identity & order");
      disconnectArea(area, a1);
      assertEq([area.isBodyEnteredConnected(a1), area.isBodyEnteredConnected(a2)], [false, true], "11b Area3D disconnect a1 keeps a2");
      area.emitSignal("body_entered", body);
      assertEq(argLog.length, 3, "11b Area3D a2 fires alone after a1 disconnect");
      assertEq(argLog[2], `2:${expectedBodyId}:DualBodyProbe`, "11b Area3D a2 object arg preserved");
    } finally {
      disconnectArea(area, a1);
      disconnectArea(area, a2);
      unregisterTypedSignalCallback(a1);
      unregisterTypedSignalCallback(a2);
      body.free();
      area.free();
    }

    // In-callback self-disconnect and cross-ID unregister on same Timer
    const tc = new Timer();
    const cbTrace: string[] = [];
    let cSelf = "";
    let cPeer = "";
    cSelf = registerTypedSignalCallback(() => {
      cbTrace.push("self");
      disconnectTimer(tc, cSelf);
    });
    cPeer = registerTypedSignalCallback(() => {
      cbTrace.push("peer");
    });
    try {
      tc.connectTimeout(cSelf);
      tc.connectTimeout(cPeer);
      tc.emitSignal("timeout");
      assertEq(cbTrace, ["self", "peer"], "11b in-callback self-disconnect still delivers peer");
      tc.emitSignal("timeout");
      assertEq(cbTrace, ["self", "peer", "peer"], "11b self stays disconnected on next emit");
    } finally {
      disconnectTimer(tc, cSelf);
      disconnectTimer(tc, cPeer);
      unregisterTypedSignalCallback(cSelf);
      unregisterTypedSignalCallback(cPeer);
      tc.free();
    }

    const tu = new Timer();
    const unregTrace: string[] = [];
    let uFirst = "";
    let uSecond = "";
    uFirst = registerTypedSignalCallback(() => {
      unregTrace.push("first");
      assertEq(unregisterTypedSignalCallback(uSecond), true, "11b in-callback unregister peer true");
    });
    uSecond = registerTypedSignalCallback(() => {
      unregTrace.push("second");
    });
    try {
      tu.connectTimeout(uFirst);
      tu.connectTimeout(uSecond);
      tu.emitSignal("timeout");
      assertEq(unregTrace, ["first"], "11b in-callback unregister suppresses peer synchronously");
    } finally {
      disconnectTimer(tu, uFirst);
      disconnectTimer(tu, uSecond);
      unregisterTypedSignalCallback(uFirst);
      unregisterTypedSignalCallback(uSecond);
      tu.free();
    }
  }
  return { ok: true };
}

export function runRealDestructionStressStart(anchorName: string, count: number) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const anchor = new Node3D();
  anchor.name = anchorName;
  root.addChild(anchor);
  let totalHits = 0;
  for (let i = 0; i < count; i += 1) {
    const p = new Node3D();
    const t = new Timer();
    p.addChild(t);
    anchor.addChild(p);
    let localHits = 0;
    let id1 = "";
    let id2 = "";
    id1 = registerTypedSignalCallback(() => {
      localHits += 1;
      totalHits += 1;
      if (localHits === 1) {
        (t.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, id1);
      }
    });
    id2 = registerTypedSignalCallback(() => {
      totalHits += 1;
    });
    t.connectTimeout(id1);
    t.connectTimeout(id2);
    t.emitSignal("timeout"); // id1 self-disconnects + id2 fires
    t.connectTimeout(id1); // reconnect
    t.emitSignal("timeout"); // both fire
    p.free(); // repeated handle-only free before real destruction
    assertThrows(() => p.free(), /JSB_OBJECT_DISPOSED/, "stress repeated free throws");
    // Intentionally leave id1/id2 connected & unregistered; anchor.queueFree() will destroy all nodes
  }
  anchor.queueFree();
  return { ok: true, count, totalHits };
}

export function runRealDestructionStressVerify(anchorName: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  assertEq(root.getNodeOrNull(anchorName), null, "stress anchor destroyed by SceneTree");
  return { ok: true };
}

export function diagFailureSetup(label: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const parent = new Node();
  parent.name = label;
  const timer = new Timer();
  timer.name = "Target";
  parent.addChild(timer);
  root.addChild(parent);
  let hits = 0;
  const id = registerTypedSignalCallback(() => {
    hits += 1;
  });
  timer.connectTimeout(id);
  assertEq(timer.emitSignal("timeout"), 0, "diagFailureSetup initial emit");
  assertEq(hits, 1, "diagFailureSetup initial hit");
  return { id, object: String(timer.getInstanceId()) };
}

export function diagFailureVerifyRecovered(label: string, oldId: string, oldObject: string, expectSameId: boolean) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const parent = root.getNodeOrNull(label);
  const timer = root.getNodeOrNull(label + "/Target") as Timer | null;
  assertEq(timer ? String(timer.getInstanceId()) : null, oldObject, "diagFailureVerify ObjectID preserved");
  assertEq(timer ? timer.isTimeoutConnected(oldId) : true, false, "diagFailureVerify old host conn disconnected after recovery");
  let hits = 0;
  const newId = registerTypedSignalCallback(() => {
    hits += 1;
  });
  if (expectSameId) {
    assertEq(newId, oldId, "diagFailureVerify fresh VM reuses callbackId");
  }
  const fresh = new Timer();
  try {
    fresh.connectTimeout(newId);
    assertEq(timer ? timer.emitSignal("timeout") : -1, 2, "diagFailureVerify old timer disconnected ERR_UNAVAILABLE(2)");
    assertEq(hits, 0, "diagFailureVerify old timer triggers 0 calls in recovered VM");
    assertEq(fresh.emitSignal("timeout"), 0, "diagFailureVerify fresh timer fires");
    assertEq(hits, 1, "diagFailureVerify fresh timer hit=1");
    return { ok: true, newId, hits };
  } finally {
    (fresh.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, newId);
    unregisterTypedSignalCallback(newId);
    fresh.free();
    if (parent) parent.queueFree();
  }
}

export function lifecycleCleanupAnchorOnly() {
  const tree = Engine.getMainLoop() as SceneTree;
  const root = tree.getRoot();
  const anchor = root.getNodeOrNull("__godottsx_shared_sig_lifecycle_anchor");
  if (anchor) {
    anchor.queueFree();
  }
  return { ok: true };
}

// Group 10: Cross-generation host-connection cleanup matrix exports (control / unregister / free / parentFree
// x dispose+rebuild & same-VM reload). Designed to start on a fresh VM so rebuild deterministically reuses jsb_qjs_signal_cb_1.
export function crossGenHostCleanupSetup(label: string, mode: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const first = new Timer();
  const retained = new Timer();
  const parent = new Node();
  parent.name = label;
  retained.name = "Retained";
  parent.addChild(retained);
  root.addChild(parent);
  let hits = 0;
  const id = registerTypedSignalCallback(() => {
    hits += 1;
  });
  first.connectTimeout(id);
  retained.connectTimeout(id);
  first.emitSignal("timeout");
  retained.emitSignal("timeout");
  const before = hits;
  (first.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, id);
  retained.emitSignal("timeout");
  const after = hits;
  const object = String(retained.getInstanceId());
  const removed = mode === "unregister" ? unregisterTypedSignalCallback(id) : false;
  const connected = retained.isTimeoutConnected(id);
  if (mode === "unregister") {
    assertEq(unregisterTypedSignalCallback(id), false, "crossGen duplicate unregister returns false");
    retained.emitSignal("timeout");
    // Reconnecting an unregistered ID must not reactivate the closure
    first.connectTimeout(id);
    first.emitSignal("timeout");
  }
  if (mode === "free") {
    retained.free();
  }
  if (mode === "parentFree") {
    parent.free();
  }
  first.free();
  assertEq([before, after, hits], [2, 3, 3], `crossGenSetup(${label},${mode}) [2,3,3]`);
  assertEq(removed, mode === "unregister", `crossGenSetup(${label},${mode}) removed`);
  assertEq(connected, true, `crossGenSetup(${label},${mode}) same-gen connected`);
  return { id, before, after, removed, connected, finalHits: hits, object };
}

export function crossGenHostCleanupObserve(label: string, oldId: string, oldObject: string, expectSameId: boolean) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const parent = root.getNodeOrNull(label);
  const retained = root.getNodeOrNull(label + "/Retained") as Timer | null;
  const fresh = new Timer();
  let hits = 0;
  const id = registerTypedSignalCallback(() => {
    hits += 1;
  });
  try {
    if (expectSameId) {
      assertEq(id, oldId, `crossGenObserve(${label}) must deterministically reuse callbackId on rebuild`);
    }
    fresh.connectTimeout(id);
    const object = retained ? String(retained.getInstanceId()) : null;
    assertEq(object, oldObject, `crossGenObserve(${label}) retained node ObjectID preserved`);
    const connected = retained ? retained.isTimeoutConnected(oldId) : false;
    assertEq(connected, false, `crossGenObserve(${label}) old host connection must be disconnected`);
    const before = hits;
    const oldRc = retained ? retained.emitSignal("timeout") : null;
    const afterOld = hits;
    const freshRc = fresh.emitSignal("timeout");
    const afterFresh = hits;
    assertEq([before, afterOld, freshRc, afterFresh], [0, 0, 0, 1], `crossGenObserve(${label}) [0,0,0,1]`);
    assertEq(oldRc, 2, `crossGenObserve(${label}) disconnected old source returns ERR_UNAVAILABLE(2)`);
    return { id, object, connected, before, oldRc, afterOld, freshRc, afterFresh };
  } finally {
    (fresh.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, id);
    unregisterTypedSignalCallback(id);
    fresh.free();
    if (parent) {
      root.removeChild(parent);
      parent.free();
    }
  }
}

// Group 13: Host-held Callable copy cross-generation invalidation (meta direct call & independent Relay emit,
// TVM-only swap & pre-commit rejected load preservation, same-target same-ID rebind & identity isolation,
// external native listener preservation, and honest callable live-count + full cleanup zeroing).
let gCopiedCallableState: {
  label: string;
  mode: string;
  id: string;
  hits: () => number;
  probe: SharedSignalLifecycleProbe;
} | null = null;

function extractFirstCallableFromList(list: any): any {
  const item = typeof list.get === "function" ? list.get(0) : list[0];
  return typeof item.get === "function" ? item.get("callable") : item.callable;
}

export function copiedCallableSetup(label: string, mode: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const source = new Timer();
  const relay = new Timer();
  const extTimer = new Timer();
  source.name = label;
  relay.name = "Relay";
  extTimer.name = "ExtListener";
  source.addChild(relay);
  source.addChild(extTimer);
  root.addChild(source);

  let hits = 0;
  const id = registerTypedSignalCallback(() => {
    hits += 1;
  });
  source.connectTimeout(id);
  source.emitSignal("timeout");
  assertEq(hits, 1, `copiedCallableSetup(${label},${mode}) source emit hit=1`);

  // Extract genuine Godot Callable copy via public getSignalConnectionList API
  const list = source.getSignalConnectionList("timeout") as any;
  const saved = extractFirstCallableFromList(list);
  assertEq(saved.isValid(), true, `copiedCallableSetup(${label},${mode}) initial saved.isValid()`);

  // Attach independent external native Godot Callable listener on source AFTER extracting saved
  extTimer.start(60.0);
  assertEq(extTimer.isStopped(), false, `copiedCallableSetup(${label},${mode}) extTimer running`);
  const extCallable: any = { __godotType: "Callable", target: extTimer, method: "stop" };
  assertEq(source.connect("timeout", extCallable, 0), 0, `copiedCallableSetup(${label},${mode}) connect ext native listener`);

  if (mode === "meta") {
    source.setMeta("saved_timeout", saved);
    (source.getMeta("saved_timeout", null) as any).call();
  } else {
    relay.connect("timeout", saved, 0);
    relay.emitSignal("timeout");
  }
  assertEq(hits, 2, `copiedCallableSetup(${label},${mode}) same-gen copy invoke hit=2`);

  const probe = new SharedSignalLifecycleProbe();
  gCopiedCallableState = { label, mode, id, hits: () => hits, probe };
  return {
    id,
    hits,
    object: String(source.getInstanceId()),
    marker: probe.readMarker(),
  };
}

export function copiedCallableVerifyStillLive(
  label: string,
  mode: string,
  expectedHits: number,
  expectedMarker: number,
) {
  if (!gCopiedCallableState || gCopiedCallableState.label !== label) {
    throw new Error(`copiedCallableVerifyStillLive missing state for ${label}`);
  }
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const source = root.getNode(label) as Timer;
  const relay = source.getNode("Relay") as Timer;
  const g: any = globalThis;
  const tvmFn0 = Array.isArray(g.__jb_tvm_fns) ? g.__jb_tvm_fns[0] : null;
  assertEq(typeof tvmFn0, "function", `copiedCallableVerifyStillLive(${label},${mode}) __jb_tvm_fns[0] installed`);
  const marker = tvmFn0();
  assertEq(marker, expectedMarker, `copiedCallableVerifyStillLive(${label},${mode}) TVM marker`);
  assertEq(source.isTimeoutConnected(gCopiedCallableState.id), true, `copiedCallableVerifyStillLive(${label},${mode}) source still connected`);
  if (mode === "meta") {
    const saved = source.getMeta("saved_timeout", null) as any;
    assertEq(saved.isValid(), true, `copiedCallableVerifyStillLive(${label},${mode}) saved still valid`);
    saved.call();
  } else {
    const relaySaved = extractFirstCallableFromList(relay.getSignalConnectionList("timeout") as any);
    assertEq(relaySaved.isValid(), true, `copiedCallableVerifyStillLive(${label},${mode}) relay saved still valid`);
    relay.emitSignal("timeout");
  }
  const curHits = gCopiedCallableState.hits();
  assertEq(curHits, expectedHits, `copiedCallableVerifyStillLive(${label},${mode}) hit count`);
  return { hits: curHits, marker };
}

export function copiedCallableCheckAfterGen(
  label: string,
  mode: string,
  oldId: string,
  oldObject: string,
  expectSameId: boolean,
  doSameTargetRebind: boolean,
) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const source = root.getNode(label) as Timer;
  const relay = source.getNode("Relay") as Timer;
  const extTimer = source.getNode("ExtListener") as Timer;
  const fresh = new Timer();
  const freshName = label + "_Fresh";
  fresh.name = freshName;
  root.addChild(fresh);

  let hits = 0;
  const id = registerTypedSignalCallback(() => {
    hits += 1;
  });
  if (expectSameId) {
    assertEq(id, oldId, `copiedCallableCheck(${label},${mode}) must deterministically reuse callbackId on rebuild`);
  }
  fresh.connectTimeout(id);
  const object = String(source.getInstanceId());
  assertEq(object, oldObject, `copiedCallableCheck(${label},${mode}) source ObjectID preserved`);

  const oldConnection = source.isTimeoutConnected(oldId);
  assertEq(oldConnection, false, `copiedCallableCheck(${label},${mode}) original host connection disconnected`);

  // Emitting old source must NOT trigger new callback, while external native Godot listener MUST still fire
  assertEq(extTimer.isStopped(), false, `copiedCallableCheck(${label},${mode}) extTimer still running before emit`);
  source.emitSignal("timeout");
  const before = hits;
  const extFiredAfterGen = extTimer.isStopped();
  assertEq(before, 0, `copiedCallableCheck(${label},${mode}) old source emit before=0`);
  assertEq(extFiredAfterGen, true, `copiedCallableCheck(${label},${mode}) external native listener unaffected`);

  let valid: boolean | null = null;
  let error = "";
  let oldSaved: any = null;
  if (mode === "meta") {
    oldSaved = source.getMeta("saved_timeout", null) as any;
    valid = oldSaved.isValid();
    try {
      oldSaved.call();
    } catch (reason) {
      error = String(reason);
    }
    assertEq(valid, false, `copiedCallableCheck(${label},${mode}) meta saved.isValid() must be false`);
    if (!error) {
      throw new Error(`copiedCallableCheck(${label},${mode}) expected explicit invalid error on expired saved.call()`);
    }
  } else {
    const relayList = relay.getSignalConnectionList("timeout") as any;
    const relayCount = typeof relayList.size === "function" ? relayList.size() : relayList.length;
    assertEq(relayCount >= 1, true, `copiedCallableCheck(${label},${mode}) business Relay connection kept intact`);
    oldSaved = extractFirstCallableFromList(relayList);
    valid = oldSaved.isValid();
    assertEq(valid, false, `copiedCallableCheck(${label},${mode}) relay saved.isValid() must be false`);
    relay.emitSignal("timeout");
  }
  const afterOld = hits;
  const newRc = fresh.emitSignal("timeout");
  const afterNew = hits;
  assertEq([before, afterOld, newRc, afterNew], [0, 0, 0, 1], `copiedCallableCheck(${label},${mode}) [0,0,0,1]`);

  let rebindOk = false;
  if (doSameTargetRebind) {
    // Rebind the SAME surviving source with the new generation's callbackId (identical string ID on rebuild!)
    source.connectTimeout(id);
    assertEq(source.isTimeoutConnected(id), true, `copiedCallableCheck(${label},${mode}) same-target rebind connected`);
    // Old copy MUST NOT match or disconnect the new-gen same-ID binding
    assertEq(source.isConnected("timeout", oldSaved), false, `copiedCallableCheck(${label},${mode}) oldSaved must not spoof new-gen isConnected`);
    source.disconnect("timeout", oldSaved);
    assertEq(source.isTimeoutConnected(id), true, `copiedCallableCheck(${label},${mode}) disconnecting oldSaved must not harm new-gen binding`);
    source.emitSignal("timeout");
    assertEq(hits, 2, `copiedCallableCheck(${label},${mode}) same-target new-gen binding fires cleanly`);
    (source.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, id);
    assertEq(source.isTimeoutConnected(id), false, `copiedCallableCheck(${label},${mode}) same-target new-gen disconnect exact`);
    rebindOk = true;
  }

  // Disconnect fresh & unregister id, while intentionally keeping oldSaved on source/relay until cleanup step
  // so diagnostic mode can prove sdkSignalCallableLiveCount is NOT faked to 0 while business holds the copy!
  (fresh.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, id);
  unregisterTypedSignalCallback(id);
  return {
    id,
    object,
    oldConnection,
    before,
    valid,
    error,
    afterOld,
    newRc,
    afterNew,
    extFiredAfterGen,
    rebindOk,
    freshName,
  };
}

export function copiedCallableCleanup(label: string, mode: string, freshName: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const source = root.getNodeOrNull(label) as Timer | null;
  if (source) {
    if (mode === "meta" && source.hasMeta("saved_timeout")) {
      source.removeMeta("saved_timeout");
    } else if (mode === "relay") {
      const relay = source.getNodeOrNull("Relay") as Timer | null;
      if (relay) {
        const relayList = relay.getSignalConnectionList("timeout") as any;
        const relayCount = typeof relayList.size === "function" ? relayList.size() : relayList.length;
        if (relayCount >= 1) {
          const relaySaved = extractFirstCallableFromList(relayList);
          relay.disconnect("timeout", relaySaved);
        }
      }
    }
    source.queueFree();
  }
  const fresh = root.getNodeOrNull(freshName) as Timer | null;
  if (fresh) {
    fresh.queueFree();
  }
  return { ok: true };
}

export function diagFailureCopiedSetup(label: string) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const source = new Timer();
  const relay = new Timer();
  source.name = label;
  relay.name = "Relay";
  source.addChild(relay);
  root.addChild(source);
  let hits = 0;
  const id = registerTypedSignalCallback(() => {
    hits += 1;
  });
  source.connectTimeout(id);
  source.emitSignal("timeout");
  const saved = extractFirstCallableFromList(source.getSignalConnectionList("timeout") as any);
  source.setMeta("saved_timeout", saved);
  relay.connect("timeout", saved, 0);
  (source.getMeta("saved_timeout", null) as any).call();
  relay.emitSignal("timeout");
  assertEq(hits, 3, `diagFailureCopiedSetup(${label}) initial hits=3`);
  return { id, object: String(source.getInstanceId()) };
}

export function diagFailureCopiedVerify(label: string, oldId: string, oldObject: string, expectSameId: boolean) {
  const root = (Engine.getMainLoop() as SceneTree).getRoot();
  const timerTimeoutSig = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  const source = root.getNode(label) as Timer;
  const relay = source.getNode("Relay") as Timer;
  assertEq(String(source.getInstanceId()), oldObject, `diagFailureCopiedVerify(${label}) ObjectID preserved`);
  assertEq(source.isTimeoutConnected(oldId), false, `diagFailureCopiedVerify(${label}) old host conn disconnected on retry`);

  let hits = 0;
  const newId = registerTypedSignalCallback(() => {
    hits += 1;
  });
  if (expectSameId) {
    assertEq(newId, oldId, `diagFailureCopiedVerify(${label}) rebuild reuses same callbackId`);
  }
  const fresh = new Timer();
  root.addChild(fresh);
  try {
    fresh.connectTimeout(newId);
    assertEq(source.emitSignal("timeout"), 2, `diagFailureCopiedVerify(${label}) old source ERR_UNAVAILABLE(2)`);
    assertEq(hits, 0, `diagFailureCopiedVerify(${label}) old source 0 hits`);
    const saved = source.getMeta("saved_timeout", null) as any;
    assertEq(saved.isValid(), false, `diagFailureCopiedVerify(${label}) meta saved.isValid() false`);
    let metaErr = "";
    try { saved.call(); } catch (e) { metaErr = String(e); }
    if (!metaErr) throw new Error(`diagFailureCopiedVerify(${label}) expected error on expired meta saved.call()`);
    const relaySaved = extractFirstCallableFromList(relay.getSignalConnectionList("timeout") as any);
    assertEq(relaySaved.isValid(), false, `diagFailureCopiedVerify(${label}) relay saved.isValid() false`);
    relay.emitSignal("timeout");
    assertEq(hits, 0, `diagFailureCopiedVerify(${label}) expired copies 0 hits`);
    assertEq(fresh.emitSignal("timeout"), 0, `diagFailureCopiedVerify(${label}) fresh emit ok`);
    assertEq(hits, 1, `diagFailureCopiedVerify(${label}) fresh emit hit=1`);

    // Same-target same-ID rebind works cleanly after residual cleanup recovery
    source.connectTimeout(newId);
    assertEq(source.isTimeoutConnected(newId), true, `diagFailureCopiedVerify(${label}) same-target rebind connected`);
    assertEq(source.isConnected("timeout", saved), false, `diagFailureCopiedVerify(${label}) old saved does not match rebind`);
    source.emitSignal("timeout");
    assertEq(hits, 2, `diagFailureCopiedVerify(${label}) same-target rebind fires`);
    (source.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, newId);
    assertEq(source.isTimeoutConnected(newId), false, `diagFailureCopiedVerify(${label}) same-target rebind disconnected`);

    // Clear test's held copies and destroy nodes
    source.removeMeta("saved_timeout");
    relay.disconnect("timeout", relaySaved);
    return { ok: true, newId, hits };
  } finally {
    (fresh.toNativeTypedObject() as any).disconnectSignal(timerTimeoutSig, newId);
    unregisterTypedSignalCallback(newId);
    fresh.queueFree();
    source.queueFree();
  }
}
"""

COMPILE_DRIVER_JS = r"""
const fs = require("node:fs");
const crypto = require("node:crypto");
const path = require("node:path");
const { compileProjectMinigameHotUpdateJse } = require("./tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");

const folder = process.argv[1];
const masterKey32 = crypto.randomBytes(32);

function compileOne(projDir, prefix) {
  const result = compileProjectMinigameHotUpdateJse({
    projectDir: projDir,
    masterKey32,
    enforceFastContract: false,
    splitVendor: true,
  });
  fs.writeFileSync(path.join(folder, `${prefix}.jse`), result.jseBuffer);
  fs.writeFileSync(path.join(folder, `${prefix}.vendor.jse`), result.vendorSplit.vendorJseBuffer);
  fs.writeFileSync(path.join(folder, `${prefix}.logic.jse`), result.vendorSplit.logicJseBuffer);
  return result.vendorSplit.vendorContentId;
}

const v1VendorId = compileOne(path.join(folder, "proj_v1"), "suite");
const v2VendorId = compileOne(path.join(folder, "proj_v2"), "suite_v2");
if (v1VendorId !== v2VendorId) {
  throw new Error(`Expected matching vendorContentId between v1 and v2: ${v1VendorId} vs ${v2VendorId}`);
}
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


RAW_COLOCATED_RESOLVER_JS = r"""
const resolveRawColocatedHost = (root, expectedRuntimeId = 0) => {
    const safeGet = (obj, key) => {
        if (!obj || typeof obj !== "object") return undefined;
        const desc = Object.getOwnPropertyDescriptor(obj, key);
        if (desc) {
            if ("value" in desc) return desc.value;
            if (typeof desc.get === "function") {
                const src = String(desc.get);
                if (src.indexOf("abort(") >= 0 || src.indexOf("was not exported") >= 0) return undefined;
                try { return obj[key]; } catch (_e) { return undefined; }
            }
            return undefined;
        }
        try { return obj[key]; } catch (_e) { return undefined; }
    };
    const getFn = (bag, name) => {
        if (!bag || typeof bag !== "object") return null;
        const fn = safeGet(bag, name) || safeGet(bag, "_" + name);
        return typeof fn === "function" ? fn : null;
    };
    const hasColocated = (bag) =>
        Boolean(getFn(bag, "jb_hu_init") && getFn(bag, "jb_hu_alloc") && getFn(bag, "jb_hu_load_jse"));
    const getRid = (bag) => {
        const ridFn = getFn(bag, "godottsx_typed_abi_runtime_id");
        if (!ridFn) return 0;
        try { return Number(ridFn()) >>> 0; } catch (_e) { return 0; }
    };
    const buildEntry = (candidate, hostMain, bag, rid) => ({
        host: candidate,
        mainModule: hostMain,
        rawExports: bag,
        runtimeId: rid,
        getFn: (name) => getFn(bag, name),
        getMemoryBuffer: () => {
            const memCandidates = [
                safeGet(bag, "memory"),
                safeGet(candidate, "HEAPU8"),
                safeGet(hostMain, "HEAPU8"),
                safeGet(candidate, "wasmMemory"),
                safeGet(hostMain, "wasmMemory"),
                safeGet(candidate, "memory"),
                safeGet(hostMain, "memory"),
                safeGet(candidate, "HEAP8"),
                safeGet(hostMain, "HEAP8"),
            ];
            for (let j = 0; j < memCandidates.length; j += 1) {
                const c = memCandidates[j];
                if (!c) continue;
                if (c instanceof ArrayBuffer) return c;
                if (c.buffer instanceof ArrayBuffer) return c.buffer;
            }
            return null;
        },
    });
    const r = root || globalThis;
    const gg = r && (safeGet(r, "GameGlobal") || safeGet(r, "$global"));
    const eng = r && safeGet(r, "__engine");
    const ggEng = gg && safeGet(gg, "__engine");
    const hosts = [
        r && safeGet(r, "__godottsxGodotWasmModule"),
        r && safeGet(r, "__godottsxGodotModule"),
        eng && safeGet(eng, "module"),
        gg && safeGet(gg, "__godottsxGodotWasmModule"),
        gg && safeGet(gg, "__godottsxGodotModule"),
        ggEng && safeGet(ggEng, "module"),
    ];
    const wantRid = Number(expectedRuntimeId) >>> 0;
    const probePass = (allowFlat) => {
        let unreadyFallback = null;
        for (let i = 0; i < hosts.length; i += 1) {
            const candidate = hosts[i];
            if (!candidate || typeof candidate !== "object") continue;
            const mainMod = safeGet(candidate, "mainModule");
            const hostMain = (mainMod && typeof mainMod === "object") ? mainMod : candidate;
            const rawCandRid = safeGet(candidate, "runtimeId");
            const candRid = (typeof rawCandRid === "number" && rawCandRid > 0) ? (rawCandRid >>> 0) : getRid(candidate);
            const probes = allowFlat
                ? [{ bag: candidate, fromMain: false }]
                : [
                    { bag: safeGet(candidate, "__godottsxStaticWasmExports"), fromMain: false },
                    { bag: safeGet(candidate, "exports"), fromMain: false },
                    { bag: safeGet(candidate, "wasmExports"), fromMain: false },
                    { bag: mainMod && safeGet(mainMod, "__godottsxStaticWasmExports"), fromMain: true },
                    { bag: mainMod && safeGet(mainMod, "wasmExports"), fromMain: true },
                    { bag: mainMod && safeGet(mainMod, "asm"), fromMain: true },
                ];
            for (let p = 0; p < probes.length; p += 1) {
                const { bag, fromMain } = probes[p];
                if (!hasColocated(bag)) continue;
                const rid = getRid(bag);
                if (fromMain && candRid > 0 && rid !== candRid) continue;
                if (wantRid > 0) {
                    if (rid === wantRid) return buildEntry(candidate, hostMain, bag, rid);
                    continue;
                }
                if (rid > 0) return buildEntry(candidate, hostMain, bag, rid);
                if (!unreadyFallback) unreadyFallback = buildEntry(candidate, hostMain, bag, rid);
            }
        }
        return unreadyFallback;
    };
    const fromTable = probePass(false);
    if (fromTable && (wantRid > 0 || fromTable.runtimeId > 0)) return fromTable;
    const fromFlat = probePass(true);
    if (fromFlat && (wantRid > 0 || fromFlat.runtimeId > 0)) return fromFlat;
    return fromTable || fromFlat;
};
"""

RAW_COLOCATED_WAIT_JS = "() => {\n" + RAW_COLOCATED_RESOLVER_JS + """
    const resolved = resolveRawColocatedHost(globalThis);
    return Boolean(resolved && resolved.runtimeId > 0);
}"""


def main():
    ap = argparse.ArgumentParser(description="Real colocated QuickJS hot-path behavior regression")
    ap.add_argument("--wasm", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_WASM", ""))
    ap.add_argument("--js", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_JS", ""))
    ap.add_argument("--web-h5-dir", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_WEB_H5", ""))
    ap.add_argument("--chrome-exe", default=os.environ.get("GODOTTSX_CHROME_EXE", ""))
    ap.add_argument("--engines", default="chrome,webkit")
    ap.add_argument("--require-fixture", action="store_true")
    ap.add_argument("--require-diag-cleanup", action="store_true")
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
        for tag, gen_name, marker_val in (("proj_v1", "gen1", "10"), ("proj_v2", "gen2", "200")):
            proj_dir = suite_dir / tag
            (proj_dir / "scripts" / "ts").mkdir(parents=True)
            (proj_dir / "project.godot").write_text(
                'config_version=5\n[application]\nconfig/name="coloc_behavior"\n',
                encoding="utf-8",
            )
            src_text = (
                PROBE_TS_SOURCE
                .replace("__LIFECYCLE_GEN__", gen_name)
                .replace("__TVM_MARKER_VALUE__", marker_val)
            )
            (proj_dir / "scripts" / "ts" / "suite.ts").write_text(src_text, encoding="utf-8")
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
                                page_errors = []
                                page.on("pageerror", lambda e: page_errors.append(str(e)))
                                try:
                                    page.goto(f"{base}/index.html", wait_until="domcontentloaded", timeout=60000)
                                    page.wait_for_function(
                                        RAW_COLOCATED_WAIT_JS,
                                        timeout=90000,
                                    )
                                    page.add_script_tag(url=f"{base}/__client/hotupdate-wasm-client.browser.js")
                                    out = page.evaluate(
                                        "async ({ isSplit, requireDiagCleanup }) => {\n"
                                        + RAW_COLOCATED_RESOLVER_JS
                                        + """
                                            const { MiniGameDualHotUpdateVm } = globalThis.__godottsxHotUpdateClient;
                                            const load = async (name) => {
                                                const r = await fetch("/__suite/" + name);
                                                if (!r.ok) throw new Error("fetch " + name + " -> " + r.status);
                                                return new Uint8Array(await r.arrayBuffer());
                                            };
                                            const keyBytes = await load("suite.key");
                                            const v1Full = await load("suite.jse");
                                            const v1Vendor = await load("suite.vendor.jse");
                                            const v1Logic = await load("suite.logic.jse");
                                            const v2Full = await load("suite_v2.jse");
                                            const v2Logic = await load("suite_v2.logic.jse");

                                            let activeVmRid = 0;
                                            const resolveRawHost = () => {
                                                const resolved = resolveRawColocatedHost(globalThis, activeVmRid);
                                                if (!resolved) {
                                                    throw new Error(`RAW_COLOCATED_EXPORTS_MISSING: unable to resolve raw colocated WASM exports (expectedRuntimeId=${activeVmRid})`);
                                                }
                                                return resolved;
                                            };

                                            const readDiag = () => {
                                                const resolved = resolveRawHost();
                                                const diagFn = resolved.getFn("jb_hu_p3_diag_json");
                                                if (!diagFn) return null;
                                                const ptr = diagFn() >>> 0;
                                                if (!ptr) return null;
                                                const buf = resolved.getMemoryBuffer();
                                                if (!buf) throw new Error("RAW_COLOCATED_MEMORY_MISSING: unable to read WASM linear memory in readDiag");
                                                const u8 = new Uint8Array(buf, ptr);
                                                let end = 0;
                                                while (end < 131072 && u8[end] !== 0) end += 1;
                                                return JSON.parse(new TextDecoder().decode(u8.subarray(0, end)));
                                            };

                                            const readLastError = () => {
                                                const resolved = resolveRawHost();
                                                const errFn = resolved.getFn("jb_hu_get_last_error");
                                                if (!errFn) return "";
                                                const ptr = errFn() >>> 0;
                                                if (!ptr) return "";
                                                const buf = resolved.getMemoryBuffer();
                                                if (!buf) throw new Error("RAW_COLOCATED_MEMORY_MISSING: unable to read WASM linear memory in readLastError");
                                                const u8 = new Uint8Array(buf, ptr);
                                                let end = 0;
                                                while (end < 4096 && u8[end] !== 0) end += 1;
                                                return new TextDecoder().decode(u8.subarray(0, end));
                                            };

                                            const diagControl = (action) => {
                                                const resolved = resolveRawHost();
                                                const ctrlFn = resolved.getFn("jb_hu_p3_diag_control");
                                                if (!ctrlFn) return null;
                                                return ctrlFn(action);
                                            };

                                            const waitFrames = (n = 3) => new Promise((resolve) => {
                                                let left = n;
                                                const step = () => {
                                                    left -= 1;
                                                    if (left <= 0) resolve();
                                                    else requestAnimationFrame(step);
                                                };
                                                requestAnimationFrame(step);
                                            });

                                            const assertDiagClean = (phase, diag, opts = {}) => {
                                                const checkHostZero = opts.checkHostZero !== false;
                                                const expectPendingMin = opts.expectPendingMin || 0;
                                                const allowActive = opts.allowActive === true;
                                                if (!diag) {
                                                    if (requireDiagCleanup) throw new Error("jb_hu_p3_diag_json missing in " + phase);
                                                    return;
                                                }
                                                const activeFields = [
                                                    "colocatedSignalHandlerCount",
                                                    "sdkSignalCallbackIds",
                                                    "sdkSignalTrackedCallbackCount",
                                                    "sdkSignalTrackedConnCount",
                                                    "sdkSignalTrackedObjectCount",
                                                    "sdkSignalCachedNumFnCount",
                                                    "sdkSignalCachedStrFnCount",
                                                    "sdkSignalCleanupFailureCount",
                                                    "sdkSignalResidualHostConnCount",
                                                ];
                                                for (const f of activeFields) {
                                                    if (typeof diag[f] !== "number") {
                                                        throw new Error(`Missing diag field ${f} in ${phase}`);
                                                    }
                                                    if (!allowActive && diag[f] !== 0) {
                                                        throw new Error(`Non-zero active signal state ${f}=${diag[f]} in ${phase}: ${JSON.stringify(diag)}`);
                                                    }
                                                }
                                                const hostFields = [
                                                    "sdkSignalHostConnCount",
                                                    "sdkSignalHostObjectCount",
                                                    "sdkSignalPendingHostCleanupCount",
                                                    "sdkSignalCallableLiveCount",
                                                ];
                                                for (const f of hostFields) {
                                                    if (typeof diag[f] !== "number") {
                                                        throw new Error(`Missing host diag field ${f} in ${phase}`);
                                                    }
                                                }
                                                if (checkHostZero) {
                                                    for (const f of hostFields) {
                                                        if (diag[f] !== 0) {
                                                            throw new Error(`Non-zero host cleanup state ${f}=${diag[f]} in ${phase}: ${JSON.stringify(diag)}`);
                                                        }
                                                    }
                                                } else if (expectPendingMin > 0 && diag.sdkSignalPendingHostCleanupCount < expectPendingMin) {
                                                    throw new Error(`Expected sdkSignalPendingHostCleanupCount >= ${expectPendingMin} in ${phase}, got ${diag.sdkSignalPendingHostCleanupCount}: ${JSON.stringify(diag)}`);
                                                }
                                            };

                                            const diagSnapshots = {};
                                            let res = null;
                                            let lifecycle = {};
                                            const vm = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                                            if (!vm.isColocated()) throw new Error("Expected colocated hot-update VM");
                                            activeVmRid = typeof vm.exports.godottsx_typed_abi_runtime_id === "function"
                                                ? (Number(vm.exports.godottsx_typed_abi_runtime_id()) >>> 0)
                                                : 0;
                                            if (activeVmRid <= 0) throw new Error("COLOCATED_RUNTIME_ID_MISSING: vm runtimeId <= 0");
                                            resolveRawHost();
                                            try {
                                                vm.setMasterKey(keyBytes);
                                                if (isSplit) {
                                                    vm.loadVendorJseBundle(v1Vendor);
                                                    vm.loadJseBundle(v1Logic);
                                                } else {
                                                    vm.loadJseBundle(v1Full);
                                                }
                                                res = vm.callModuleExport("scripts/ts/suite.js", "runColocatedBehaviorSuite", []);
                                                vm.runGc();
                                                diagSnapshots.afterSuite1to8 = readDiag();
                                                // Active dispatch & closure tables must be 0; live un-disconnected handle-freed/unregistered Nodes stay in transitional host ledger until reload/dispose.
                                                assertDiagClean("afterSuite1to8", diagSnapshots.afterSuite1to8, { checkHostZero: false, expectPendingMin: 1 });

                                                // Group 9: cross-lifecycle (TVM-only swap, full/split reload, dispose + rebuild) with true same-source dual IDs on SharedT2 + SharedT3 unregister control
                                                const g1 = vm.callModuleExport("scripts/ts/suite.js", "lifecycleSetupSharedSignal", []);
                                                if (!g1 || g1.marker !== 10) {
                                                    throw new Error("Expected gen1 TVM marker 10, got: " + JSON.stringify(g1));
                                                }
                                                diagSnapshots.duringGen1Active = readDiag();
                                                if (diagSnapshots.duringGen1Active) {
                                                    if (diagSnapshots.duringGen1Active.sdkSignalTrackedConnCount !== 2 ||
                                                        diagSnapshots.duringGen1Active.sdkSignalCallbackIds !== 2 ||
                                                        diagSnapshots.duringGen1Active.sdkSignalPendingHostCleanupCount < 1 ||
                                                        diagSnapshots.duringGen1Active.sdkSignalCleanupFailureCount !== 0) {
                                                        throw new Error("Expected 2 live tracked conns (cbId + dualCbId on SharedT2) + >=1 pending (SharedT3) in gen1 active: " + JSON.stringify(diagSnapshots.duringGen1Active));
                                                    }
                                                }

                                                // TVM-only swap preserves JS modules & live dual signal connections, and must NOT reactivate unregistered callback
                                                vm.loadTvmJseBundle(v2Full);
                                                const afterTvm = vm.callModuleExport("scripts/ts/suite.js", "lifecycleVerifyAfterTvmOnlySwap", [g1.cbId, g1.dualCbId, g1.unregCbId]);
                                                if (!afterTvm || afterTvm.marker !== 200) {
                                                    throw new Error("Expected TVM-only marker 200, got: " + JSON.stringify(afterTvm));
                                                }

                                                // Full single-pack reload OR same-vendor split logic reload MUST disconnect all Gen 1 host connections (active dual + transitional pending)
                                                if (isSplit) {
                                                    vm.loadJseBundle(v2Logic);
                                                } else {
                                                    vm.loadJseBundle(v2Full);
                                                }
                                                diagSnapshots.rightAfterReload = readDiag();
                                                assertDiagClean("rightAfterReload", diagSnapshots.rightAfterReload, { checkHostZero: true });

                                                const afterReload = vm.callModuleExport("scripts/ts/suite.js", "lifecycleVerifyAfterReload", [g1.cbId, g1.dualCbId, g1.unregCbId]);
                                                if (!afterReload || afterReload.marker !== 200 || afterReload.t2Still !== true) {
                                                    throw new Error("Reload verification failed: " + JSON.stringify(afterReload));
                                                }
                                                lifecycle = { g1, afterTvm, afterReload };
                                                vm.runGc();
                                            } finally {
                                                vm.dispose();
                                            }

                                            // Dispose + rebuild fresh VM (nextTypedSignalCallbackId resets to 1)
                                            const vm2 = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                                            if (!vm2.isColocated()) throw new Error("Expected colocated hot-update VM #2");
                                            try {
                                                vm2.setMasterKey(keyBytes);
                                                if (isSplit) {
                                                    vm2.loadVendorJseBundle(v1Vendor);
                                                    vm2.loadJseBundle(v2Logic);
                                                } else {
                                                    vm2.loadJseBundle(v2Full);
                                                }
                                                const afterRebuild = vm2.callModuleExport("scripts/ts/suite.js", "lifecycleVerifyAfterDisposeRebuild", []);
                                                lifecycle.afterRebuild = afterRebuild;
                                                vm2.runGc();
                                                diagSnapshots.afterDisposeRebuild = readDiag();
                                                assertDiagClean("afterDisposeRebuild", diagSnapshots.afterDisposeRebuild, { checkHostZero: true });
                                            } finally {
                                                try {
                                                    vm2.callModuleExport("scripts/ts/suite.js", "lifecycleCleanupAnchorOnly", []);
                                                } catch (_) {}
                                                vm2.dispose();
                                            }
                                            await waitFrames(3);
                                            res.passed.push("9_shared_callback_id_lifecycle_tvm_reload_dispose_rebuild");

                                            // Group 10: Cross-generation host-connection cleanup matrix (4 modes x rebuild/reload = 8 cases per engine/pack => 32 total)
                                            const crossGenCases = [];
                                            const createFreshVm = async () => {
                                                const inst = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                                                if (!inst.isColocated()) throw new Error("Expected colocated hot-update VM (group 10)");
                                                inst.setMasterKey(keyBytes);
                                                if (isSplit) {
                                                    inst.loadVendorJseBundle(v1Vendor);
                                                    inst.loadJseBundle(v1Logic);
                                                } else {
                                                    inst.loadJseBundle(v1Full);
                                                }
                                                return inst;
                                            };
                                            let caseIdx = 0;
                                            for (const rebuild of [true, false]) {
                                                for (const mode of ["control", "unregister", "free", "parentFree"]) {
                                                    const label = `CrossGenTimer_${isSplit ? "split" : "single"}_${caseIdx++}`;
                                                    let curVm = await createFreshVm();
                                                    try {
                                                        const oldInfo = curVm.callModuleExport("scripts/ts/suite.js", "crossGenHostCleanupSetup", [label, mode]);
                                                        const preDiag = readDiag();
                                                        if (preDiag) {
                                                            if (mode === "unregister") {
                                                                assertDiagClean(`group10_pre_${mode}_${rebuild ? "rebuild" : "reload"}`, preDiag, { checkHostZero: false, expectPendingMin: 1 });
                                                                if (preDiag.sdkSignalCallableLiveCount < 1) {
                                                                    throw new Error("Expected >=1 live callable before unregister transition: " + JSON.stringify(preDiag));
                                                                }
                                                            } else {
                                                                // control / free / parentFree keep live SceneTree host node -> honestly tracked in BOTH active & host ledger until reload/dispose
                                                                if (preDiag.sdkSignalTrackedConnCount !== 1 ||
                                                                    preDiag.sdkSignalHostConnCount !== 1 ||
                                                                    preDiag.sdkSignalPendingHostCleanupCount !== 0 ||
                                                                    preDiag.sdkSignalCallableLiveCount !== 1) {
                                                                    throw new Error(`Unexpected live pre-transition diag for ${mode}: ${JSON.stringify(preDiag)}`);
                                                                }
                                                            }
                                                        }
                                                        if (rebuild) {
                                                            curVm.dispose();
                                                            curVm = null;
                                                            curVm = await createFreshVm();
                                                        } else {
                                                            curVm.loadJseBundle(isSplit ? v2Logic : v2Full);
                                                        }
                                                        const postTransitionDiag = readDiag();
                                                        assertDiagClean(`group10_post_${mode}_${rebuild ? "rebuild" : "reload"}`, postTransitionDiag, { checkHostZero: true });
                                                        const liveInfo = curVm.callModuleExport("scripts/ts/suite.js", "crossGenHostCleanupObserve", [label, oldInfo.id, oldInfo.object, rebuild]);
                                                        const postObserveDiag = readDiag();
                                                        assertDiagClean(`group10_done_${mode}_${rebuild ? "rebuild" : "reload"}`, postObserveDiag, { checkHostZero: true });
                                                        crossGenCases.push({ label, mode, rebuild, oldId: oldInfo.id, liveId: liveInfo.id, object: liveInfo.object });
                                                    } finally {
                                                        if (curVm) curVm.dispose();
                                                    }
                                                }
                                            }
                                            res.passed.push("10_shared_callback_id_cross_gen_host_cleanup_matrix");

                                            // Group 11: Surviving child after parent.free(), same-source multi-ID + foreign ID + external listener,
                                            //           and honest two-stage handle-free vs real SceneTree host destruction (queueFree + frames -> all 13 counters == 0 without unregister!)
                                            const vm11 = await createFreshVm();
                                            try {
                                                vm11.callModuleExport("scripts/ts/suite.js", "runSurvivingChildAndMultiIdSuite", [`Live_${isSplit ? "split" : "single"}`]);
                                                await waitFrames(3);
                                                vm11.runGc();
                                                diagSnapshots.afterLiveAndMultiSuite = readDiag();
                                                assertDiagClean("afterLiveAndMultiSuite", diagSnapshots.afterLiveAndMultiSuite, { checkHostZero: true });

                                                // Two-stage verifyFreeWithoutUnregisterCleanup:
                                                // Stage A: handle-only free keeps live SceneTree child firing & honestly tracked
                                                const stageAnchor = `RealDestroyAnchor_${isSplit ? "split" : "single"}`;
                                                vm11.callModuleExport("scripts/ts/suite.js", "verifyFreeWithoutUnregisterStageA", [stageAnchor]);
                                                diagSnapshots.afterStageAHandleFree = readDiag();
                                                if (diagSnapshots.afterStageAHandleFree) {
                                                    if (diagSnapshots.afterStageAHandleFree.sdkSignalTrackedConnCount !== 2 ||
                                                        diagSnapshots.afterStageAHandleFree.sdkSignalCallbackIds !== 1 ||
                                                        diagSnapshots.afterStageAHandleFree.sdkSignalHostConnCount !== 2 ||
                                                        diagSnapshots.afterStageAHandleFree.sdkSignalCallableLiveCount !== 2) {
                                                        throw new Error("Stage A expected 2 live tracked/host/callable conns after handle-only free: " + JSON.stringify(diagSnapshots.afterStageAHandleFree));
                                                    }
                                                }

                                                // Stage B: real Godot SceneTree destruction (queueFree + engine frames) cleans up ALL 13 counters to 0 WITHOUT unregister & WITHOUT reload!
                                                vm11.callModuleExport("scripts/ts/suite.js", "verifyRealHostDestructionStageBQueueFree", [stageAnchor]);
                                                await waitFrames(3);
                                                vm11.callModuleExport("scripts/ts/suite.js", "verifyRealHostDestructionStageBCheck", [stageAnchor]);
                                                vm11.runGc();
                                                diagSnapshots.afterStageBRealDestruction = readDiag();
                                                assertDiagClean("afterStageBRealDestruction", diagSnapshots.afterStageBRealDestruction, { checkHostZero: true });

                                                // Cross-frame real-destruction stress loop (32 mounted nodes, reconnect, reentrancy, repeated free, queueFree -> 0 residual)
                                                const stressAnchor = `RealDestroyStress_${isSplit ? "split" : "single"}`;
                                                vm11.callModuleExport("scripts/ts/suite.js", "runRealDestructionStressStart", [stressAnchor, 32]);
                                                await waitFrames(3);
                                                vm11.callModuleExport("scripts/ts/suite.js", "runRealDestructionStressVerify", [stressAnchor]);
                                                vm11.runGc();
                                                diagSnapshots.afterRealDestructionStress = readDiag();
                                                assertDiagClean("afterRealDestructionStress", diagSnapshots.afterRealDestructionStress, { checkHostZero: true });
                                            } finally {
                                                vm11.dispose();
                                            }
                                            res.passed.push("11_surviving_child_same_source_multi_id_and_real_destruction_cleanup");

                                            // Group 12 (Diagnostic build ONLY): fault-injected cleanup failure persistence across dispose & reload, reuse refusal (-12), and full recovery
                                            if (requireDiagCleanup) {
                                                // 12a. Dispose failure survives delete g_vm -> blocks jb_hu_init (-12) -> recovers after fault cleared
                                                const disposeLabel = `DiagFailDispose_${isSplit ? "split" : "single"}`;
                                                const vmF1 = await createFreshVm();
                                                const f1Setup = vmF1.callModuleExport("scripts/ts/suite.js", "diagFailureSetup", [disposeLabel]);
                                                diagControl(10); // inject cleanup disconnect failure
                                                try {
                                                    vmF1.dispose();
                                                    const errAfterDispose = readLastError();
                                                    if (!errAfterDispose.includes("colocated_signal_cleanup_disconnect_failed")) {
                                                        throw new Error("Expected cleanup error to persist after dispose, got: " + errAfterDispose);
                                                    }
                                                    const diagAfterFailedDispose = readDiag();
                                                    if (!diagAfterFailedDispose ||
                                                        diagAfterFailedDispose.sdkSignalResidualHostConnCount !== 1 ||
                                                        diagAfterFailedDispose.sdkSignalCleanupFailureCount < 1 ||
                                                        diagAfterFailedDispose.sdkSignalCallableLiveCount !== 1) {
                                                        throw new Error("Expected residual=1, failures>=1, callableLive=1 after failed dispose: " + JSON.stringify(diagAfterFailedDispose));
                                                    }
                                                    // Attempting fresh init while fault is still active MUST refuse reuse (-12)
                                                    let initBlocked = false;
                                                    try {
                                                        await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                                                    } catch (e) {
                                                        initBlocked = String(e).includes("-12");
                                                    }
                                                    if (!initBlocked) {
                                                        throw new Error("Expected jb_hu_init to reject with -12 while residual cleanup fault persists");
                                                    }
                                                } finally {
                                                    diagControl(11); // clear fault
                                                }
                                                // Now retry fresh VM instantiate -> auto-drains residual & succeeds!
                                                const vmF1Rec = await createFreshVm();
                                                try {
                                                    const diagRec1 = readDiag();
                                                    if (!diagRec1 ||
                                                        diagRec1.sdkSignalResidualHostConnCount !== 0 ||
                                                        diagRec1.sdkSignalCallableLiveCount !== 0) {
                                                        throw new Error("Expected residual=0 & callableLive=0 after dispose recovery: " + JSON.stringify(diagRec1));
                                                    }
                                                    vmF1Rec.callModuleExport("scripts/ts/suite.js", "diagFailureVerifyRecovered", [disposeLabel, f1Setup.id, f1Setup.object, true]);
                                                } finally {
                                                    vmF1Rec.dispose();
                                                }
                                                await waitFrames(3);

                                                // 12b. Reload failure returns -12 -> refuses new bundle -> recovers on retry
                                                const reloadLabel = `DiagFailReload_${isSplit ? "split" : "single"}`;
                                                const vmF2 = await createFreshVm();
                                                try {
                                                    const f2Setup = vmF2.callModuleExport("scripts/ts/suite.js", "diagFailureSetup", [reloadLabel]);
                                                    diagControl(10);
                                                    let reloadBlocked = false;
                                                    try {
                                                        vmF2.loadJseBundle(isSplit ? v2Logic : v2Full);
                                                    } catch (e) {
                                                        reloadBlocked = String(e).includes("-12");
                                                    } finally {
                                                        diagControl(11);
                                                    }
                                                    if (!reloadBlocked) {
                                                        throw new Error("Expected loadJseBundle to reject with -12 on cleanup failure");
                                                    }
                                                    const diagAfterFailedReload = readDiag();
                                                    if (!diagAfterFailedReload || diagAfterFailedReload.sdkSignalResidualHostConnCount !== 1) {
                                                        throw new Error("Expected residual=1 after failed reload: " + JSON.stringify(diagAfterFailedReload));
                                                    }
                                                    // Retry reload after fault cleared -> succeeds & drains residual
                                                    vmF2.loadJseBundle(isSplit ? v2Logic : v2Full);
                                                    vmF2.callModuleExport("scripts/ts/suite.js", "diagFailureVerifyRecovered", [reloadLabel, f2Setup.id, f2Setup.object, false]);
                                                } finally {
                                                    vmF2.dispose();
                                                }
                                                 // 12c. Cleanup failure + retry with host-held Callable copies (meta + Relay) across dispose & reload
                                                for (const failRebuild of [true, false]) {
                                                    const cLabel = `DiagFailCopied_${failRebuild ? "dispose" : "reload"}_${isSplit ? "split" : "single"}`;
                                                    let vmFc = await createFreshVm();
                                                    let fcSetup = null;
                                                    try {
                                                        fcSetup = vmFc.callModuleExport("scripts/ts/suite.js", "diagFailureCopiedSetup", [cLabel]);
                                                        diagControl(10);
                                                        if (failRebuild) {
                                                            vmFc.dispose();
                                                            vmFc = null;
                                                            const diagFail = readDiag();
                                                            if (!diagFail || diagFail.sdkSignalResidualHostConnCount !== 1 || diagFail.sdkSignalCallableLiveCount < 1) {
                                                                throw new Error(`12c dispose expected residual=1, callableLive>=1: ${JSON.stringify(diagFail)}`);
                                                            }
                                                            let blocked = false;
                                                            try {
                                                                await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                                                            } catch (e) {
                                                                blocked = String(e).includes("-12");
                                                            }
                                                            if (!blocked) throw new Error("12c dispose expected -12 init refusal");
                                                            diagControl(11);
                                                            vmFc = await createFreshVm();
                                                        } else {
                                                            let blocked = false;
                                                            try {
                                                                vmFc.loadJseBundle(isSplit ? v2Logic : v2Full);
                                                            } catch (e) {
                                                                blocked = String(e).includes("-12");
                                                            } finally {
                                                                diagControl(11);
                                                            }
                                                            if (!blocked) throw new Error("12c reload expected -12 refusal");
                                                            const diagFail = readDiag();
                                                            if (!diagFail || diagFail.sdkSignalResidualHostConnCount !== 1 || diagFail.sdkSignalCallableLiveCount < 1) {
                                                                throw new Error(`12c reload expected residual=1, callableLive>=1: ${JSON.stringify(diagFail)}`);
                                                            }
                                                            vmFc.loadJseBundle(isSplit ? v2Logic : v2Full);
                                                        }
                                                        const diagAfterRec = readDiag();
                                                        if (!diagAfterRec || diagAfterRec.sdkSignalResidualHostConnCount !== 0 || diagAfterRec.sdkSignalHostConnCount !== 0 || diagAfterRec.sdkSignalCallableLiveCount < 1) {
                                                            throw new Error(`12c after recovery expected residual=0, host=0, honest callableLive>=1 while copy held: ${JSON.stringify(diagAfterRec)}`);
                                                        }
                                                        vmFc.callModuleExport("scripts/ts/suite.js", "diagFailureCopiedVerify", [cLabel, fcSetup.id, fcSetup.object, failRebuild]);
                                                        await waitFrames(3);
                                                        vmFc.runGc();
                                                    } finally {
                                                        diagControl(11);
                                                        if (vmFc) vmFc.dispose();
                                                    }
                                                }
                                                await waitFrames(3);
                                                diagControl(12); // reset failure count now that residual == 0
                                                diagSnapshots.afterFailureBranchRecovery = readDiag();
                                                assertDiagClean("afterFailureBranchRecovery", diagSnapshots.afterFailureBranchRecovery, { checkHostZero: true });
                                                res.passed.push("12_diag_only_cleanup_failure_persistence_and_recovery");
                                            }

                                            // Group 13: Host-held Callable copy cross-generation invalidation (meta direct call & Relay emit
                                            //           x rebuild & same-VM reload, TVM-only swap + pre-commit rejected load preservation,
                                            //           same-target same-ID rebind isolation, external native listener untouched, honest diag live count -> 0)
                                            const copiedCallableCases = [];
                                            for (const rebuild of [true, false]) {
                                                for (const mode of ["meta", "relay"]) {
                                                    const label = `CopyCallable_${isSplit ? "split" : "single"}_${rebuild ? "rebuild" : "reload"}_${mode}`;
                                                    let curVm = await createFreshVm();
                                                    try {
                                                        const oldInfo = curVm.callModuleExport("scripts/ts/suite.js", "copiedCallableSetup", [label, mode]);
                                                        if (!oldInfo || oldInfo.hits !== 2 || oldInfo.marker !== 10) {
                                                            throw new Error(`Group 13 setup mismatch for ${label}: ${JSON.stringify(oldInfo)}`);
                                                        }
                                                        // TVM-only swap MUST preserve current-gen saved Callable copy validity & dispatch
                                                        curVm.loadTvmJseBundle(v2Full);
                                                        const afterTvm = curVm.callModuleExport("scripts/ts/suite.js", "copiedCallableVerifyStillLive", [label, mode, 3, 200]);
                                                        if (!afterTvm || afterTvm.hits !== 3 || afterTvm.marker !== 200) {
                                                            throw new Error(`Group 13 TVM-only swap broke saved copy for ${label}: ${JSON.stringify(afterTvm)}`);
                                                        }
                                                        // Pre-commit rejected bundle load MUST NOT invalidate current-gen connections or saved Callable copies
                                                        let preCommitRejected = false;
                                                        try {
                                                            curVm.loadJseBundle(new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04]));
                                                        } catch (_e) {
                                                            preCommitRejected = true;
                                                        }
                                                        if (!preCommitRejected) {
                                                            throw new Error(`Group 13 expected tampered JSE load to reject before commit for ${label}`);
                                                        }
                                                        const afterReject = curVm.callModuleExport("scripts/ts/suite.js", "copiedCallableVerifyStillLive", [label, mode, 4, 200]);
                                                        if (!afterReject || afterReject.hits !== 4) {
                                                            throw new Error(`Group 13 pre-commit rejected load broke saved copy for ${label}: ${JSON.stringify(afterReject)}`);
                                                        }

                                                        if (rebuild) {
                                                            curVm.dispose();
                                                            curVm = null;
                                                            curVm = await createFreshVm();
                                                        } else {
                                                            curVm.loadJseBundle(isSplit ? v2Logic : v2Full);
                                                        }

                                                        // While business still holds the copy in meta/Relay, host ledger must be 0,
                                                        // while sdkSignalCallableLiveCount MUST stay >= 1 (never faked to 0).
                                                        const diagWhileCopyHeld = readDiag();
                                                        if (diagWhileCopyHeld) {
                                                            if (diagWhileCopyHeld.sdkSignalHostConnCount !== 0 ||
                                                                diagWhileCopyHeld.sdkSignalResidualHostConnCount !== 0 ||
                                                                diagWhileCopyHeld.sdkSignalCallableLiveCount < 1) {
                                                                throw new Error(`Group 13 expected host=0, residual=0, honest callableLive>=1 while copy held (${label}): ${JSON.stringify(diagWhileCopyHeld)}`);
                                                            }
                                                        }

                                                        const liveInfo = curVm.callModuleExport(
                                                            "scripts/ts/suite.js",
                                                            "copiedCallableCheckAfterGen",
                                                            [label, mode, oldInfo.id, oldInfo.object, rebuild, true],
                                                        );
                                                        curVm.callModuleExport("scripts/ts/suite.js", "copiedCallableCleanup", [label, mode, liveInfo.freshName]);
                                                        await waitFrames(3);
                                                        curVm.runGc();
                                                        const diagAfterCleanup = readDiag();
                                                        assertDiagClean(`group13_done_${label}`, diagAfterCleanup, { checkHostZero: true });
                                                        copiedCallableCases.push({
                                                            label,
                                                            mode,
                                                            rebuild,
                                                            oldId: oldInfo.id,
                                                            liveId: liveInfo.id,
                                                            object: liveInfo.object,
                                                            valid: liveInfo.valid,
                                                            before: liveInfo.before,
                                                            afterOld: liveInfo.afterOld,
                                                            afterNew: liveInfo.afterNew,
                                                            extFiredAfterGen: liveInfo.extFiredAfterGen,
                                                            rebindOk: liveInfo.rebindOk,
                                                        });
                                                    } finally {
                                                        if (curVm) curVm.dispose();
                                                    }
                                                }
                                            }
                                            diagSnapshots.afterCopiedCallableMatrix = readDiag();
                                            assertDiagClean("afterCopiedCallableMatrix", diagSnapshots.afterCopiedCallableMatrix, { checkHostZero: true });
                                            res.passed.push("13_host_held_callable_copy_cross_gen_invalidation");
                                            return { ...res, lifecycle, crossGenCases, copiedCallableCases, diagSnapshots };
                                        }""",
                                        {"isSplit": pack_mode == "split", "requireDiagCleanup": bool(args.require_diag_cleanup)},
                                    )
                                    if page_errors:
                                        raise AssertionError(f"[{engine}/{pack_mode}] uncaught page errors: {page_errors}")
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
