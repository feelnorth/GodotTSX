#!/usr/bin/env python3
"""
Executable behavior & parity regression suite for colocated guarded Tier-2 VM
Vec2 method dispatch (P3.1a) against an explicit Godot Web + colocated WASM fixture.

Compares same-source pure QuickJS (TVM section stripped) against the full dual-tier
candidate across Chrome and desktop WebKit in both split (vendor + logic) and single
(.jse) bundle modes covering:
  1. Free functions (pre-binding function/getter/delete/mutated-import overrides,
     post-binding override + restore, own getter, array-like, sparse/getter/non-array/
     short/count-overflow containers, unread disposed tail, first-write-once before
     disposed throw with JS TypeError/JSB_OBJECT_DISPOSED parity, disposed+recycled
     isolation, valueOf scalar arg, reentrancy, and hot-reload stale closure).
  2. Mounted @gdclass instances (tick=1 then tick=3) under pre-binding translate,
     _process, owner getter, getNativeNode, missing descriptor, clean, post-binding
     override + restore, disposed owner, and forged writable tag attempts.
  3. Real Godot engine lifecycle `_process` direct ticks driven by SceneTree frames
     (both clean execution and throwing override with zero host double-dispatch).

If no explicit fixture is provided via CLI args / environment variables, this script
reports SKIPPED (exit 0, or exit 2 when --require-fixture is set).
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

PRE_MUTATOR_TS = r"""
import * as sdk from "godottsx/godot";
const mode: string = "__MODE__";
const g: any = globalThis;
g.__p3Fix1ImportVec2Hits = 0;
if (mode === "preMutatedImportVec2") {
  const OrigVec2 = sdk.Vector2;
  g.__p3Fix1OrigVec2 = OrigVec2;
  (sdk as any).Vector2 = class MutatedImportVector2 extends OrigVec2 {
    constructor(x: number, y: number) {
      g.__p3Fix1ImportVec2Hits += 1;
      super(x * 10, y * 10);
    }
  };
}
"""

SUITE_TS = r"""
import {
  ClassDB,
  Engine,
  GodotBehaviour,
  Node,
  Node2D,
  Node3D,
  SceneTree,
  Sprite2D,
  Vector2,
  gdclass,
} from "godottsx/godot";

const mode: string = "__MODE__";
const g: any = globalThis;
const proto: any = Node2D.prototype;
const savedTranslate = Object.getOwnPropertyDescriptor(proto, "translate")!;
const savedOwner = Object.getOwnPropertyDescriptor(GodotBehaviour.prototype, "owner")!;
const savedGetNativeNode = Object.getOwnPropertyDescriptor(GodotBehaviour.prototype, "getNativeNode")!;
const stopErr = new Error("P3_FIX1_SENTINEL_" + mode);

let selectedNode: any = null;
let guardHits = 0;
let instHits = 0;
let lifecycleHits = 0;

const throwingTranslateOverride = function (this: any, offset: any) {
  if (this === selectedNode) {
    guardHits += 1;
    throw stopErr;
  }
  return savedTranslate.value.call(this, offset);
};

const throwingTranslateGetter = function (this: any) {
  if (this === selectedNode) {
    guardHits += 1;
    throw stopErr;
  }
  return savedTranslate.value;
};

const scaledTranslateOverride = function (this: any, offset: any) {
  instHits += 1;
  return savedTranslate.value.call(this, new Vector2(offset.x * 100, offset.y * 100));
};

if (mode === "preFunction") {
  Object.defineProperty(proto, "translate", { ...savedTranslate, value: throwingTranslateOverride });
} else if (mode === "preGetter") {
  Object.defineProperty(proto, "translate", { configurable: true, get: throwingTranslateGetter });
} else if (mode === "preDelete") {
  delete proto.translate;
} else if (mode === "instPreTranslate") {
  Object.defineProperty(proto, "translate", { ...savedTranslate, value: scaledTranslateOverride });
} else if (mode === "instPreOwner") {
  Object.defineProperty(GodotBehaviour.prototype, "owner", {
    ...savedOwner,
    get() {
      instHits += 1;
      return savedOwner.get!.call(this);
    },
  });
} else if (mode === "instPreGetNativeNode") {
  Object.defineProperty(GodotBehaviour.prototype, "getNativeNode", {
    ...savedGetNativeNode,
    value() {
      instHits += 1;
      return savedGetNativeNode.value.call(this);
    },
  });
} else if (mode === "instPreDeleteTranslate") {
  delete proto.translate;
}

export function direct(node: Node2D, delta: number): void {
  node.translate(new Vector2(delta, 1));
}

export function first(nodes: Node2D[], delta: number): void {
  nodes[0].translate(new Vector2(delta, 1));
}

export function pair(nodes: Node2D[], delta: number): void {
  nodes[0].translate(new Vector2(delta, 1));
  nodes[1].translate(new Vector2(delta, 1));
}

export function stepBatch(nodes: Node2D[], count: number, delta: number): void {
  for (let i = 0; i < count; i++) {
    nodes[i].translate(new Vector2(delta, 1));
  }
}

export function stepBatchPos(nodes: Node2D[], count: number, delta: number): number {
  let acc = 0;
  for (let i = 0; i < count; i++) {
    const n = nodes[i];
    n.translate(new Vector2(delta, 1));
    const p = n.position;
    acc += p.x + p.y;
  }
  return acc;
}

// Fix2 boundary functions: mixed calls (MUST fall back) + array-bounds shadowing/mutation (MUST fall back) + plain (MUST compile)
const offset = 0;

export function mixedRotateThenTranslate(node: Node2D): void {
  node.rotate(0.125);
  node.translate(new Vector2(1, 1));
}

export function mixedTranslateThenRotate(node: Node2D): void {
  node.translate(new Vector2(1, 1));
  node.rotate(0.125);
}

export function mixedVisibleThenTranslate(node: Node2D): void {
  node.visible = false;
  node.translate(new Vector2(1, 1));
}

export function shadowOffset(nodes: Node2D[], offset: number): void {
  nodes[offset].translate(new Vector2(1, 1));
}

export function shiftedCount(nodes: Node2D[], count: number): void {
  count += 1;
  for (let i = 0; i < count; ++i) {
    nodes[i].translate(new Vector2(1, 1));
  }
}

export function plainLoop(nodes: Node2D[], count: number): void {
  for (let i = 0; i < count; ++i) {
    nodes[i].translate(new Vector2(1, 1));
  }
}

@gdclass({ name: "P3Fix1Mover", base: "Node2D" })
export class P3Fix1Mover extends GodotBehaviour<Node2D> {
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1));
  }
}

@gdclass({ name: "P3Fix1SpriteMover", base: "Sprite2D" })
export class P3Fix1SpriteMover extends GodotBehaviour<Sprite2D> {
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, -0.5));
  }
}

@gdclass({ name: "P3Fix1ForgedTagMover", base: "Node2D" })
export class P3Fix1ForgedTagMover extends GodotBehaviour<Node2D> {
  _process(_delta: number): void {
    instHits += 1;
  }
}

if (mode === "instPreProcess") {
  P3Fix1Mover.prototype._process = function (delta: number) {
    instHits += 1;
    this.owner.translate(new Vector2(delta * 100, 100));
  };
}

if (mode === "clean") {
  (P3Fix1ForgedTagMover as any).__tvmUpdateSlot = 0;
  (P3Fix1ForgedTagMover as any).__tvmUpdateGuardId = 0;
  g.__p3Fix1SavedDirect = direct;
}

function normalizeErr(err: any): string {
  if (err === stopErr) return "sameException";
  const name = err && err.name ? String(err.name) : "Error";
  const msg = err && err.message ? String(err.message) : String(err);
  const codeMatch = msg.match(/JSB_[A-Z0-9_]+/g);
  if (codeMatch && codeMatch.length > 0) {
    return name + ":" + codeMatch.join(":");
  }
  return name + ":" + msg.slice(0, 64);
}

function executeFreeCase(work: (node: any) => void, mkNode: () => Node2D = () => new Node2D()) {
  const node = mkNode();
  selectedNode = node;
  guardHits = 0;
  g.__p3Fix1ImportVec2Hits = 0;
  let state = "ok";
  try {
    work(node);
  } catch (err: any) {
    state = normalizeErr(err);
  }
  try {
    const p = node.position;
    return [state, guardHits, g.__p3Fix1ImportVec2Hits, Number(p.x), Number(p.y)];
  } finally {
    selectedNode = null;
    node.free();
  }
}

export function getMeta(): Record<string, any> {
  const gd: any = g.__jb_gdclasses || {};
  return {
    moverSlot: typeof gd.P3Fix1Mover?.__tvmUpdateSlot === "number" ? gd.P3Fix1Mover.__tvmUpdateSlot : -1,
    moverGuard: typeof gd.P3Fix1Mover?.__tvmUpdateGuardId === "number" ? gd.P3Fix1Mover.__tvmUpdateGuardId : -1,
    spriteSlot: typeof gd.P3Fix1SpriteMover?.__tvmUpdateSlot === "number" ? gd.P3Fix1SpriteMover.__tvmUpdateSlot : -1,
  };
}

export function runFreeChecks(): Record<string, any> {
  const out: Record<string, any> = {};
  const refCall = (node: any) => node.translate(new Vector2(0.25, 1));
  const candCall = (node: any) => direct(node, 0.25);

  if (mode === "preFunction" || mode === "preGetter" || mode === "preDelete" || mode === "preMutatedImportVec2") {
    out[mode] = [executeFreeCase(refCall), executeFreeCase(candCall)];
    return out;
  }

  // Clean mode: full free-function behavioral matrix
  out.cleanNode2D = [executeFreeCase(refCall), executeFreeCase(candCall)];
  out.cleanRotatedScaled = [
    executeFreeCase((n) => {
      n.rotation = 0.5;
      n.scale = new Vector2(2, 0.5);
      refCall(n);
    }),
    executeFreeCase((n) => {
      n.rotation = 0.5;
      n.scale = new Vector2(2, 0.5);
      candCall(n);
    }),
  ];
  out.cleanSprite2D = [
    executeFreeCase(refCall, () => new Sprite2D()),
    executeFreeCase(candCall, () => new Sprite2D()),
  ];

  // Post-binding override -> restore back to fast path
  Object.defineProperty(proto, "translate", { ...savedTranslate, value: throwingTranslateOverride });
  out.postFunction = [executeFreeCase(refCall), executeFreeCase(candCall)];
  Object.defineProperty(proto, "translate", savedTranslate);
  out.restoredAfterPost = [executeFreeCase(refCall), executeFreeCase(candCall)];

  // Own getter on receiver
  const ownRun = (work: (n: any) => void) =>
    executeFreeCase((n) => {
      Object.defineProperty(n, "translate", { configurable: true, get: throwingTranslateGetter });
      work(n);
    });
  out.ownGetter = [ownRun(refCall), ownRun(candCall)];

  // Unread disposed tail & first-write-once before disposed throw
  const disposed = new Node2D();
  disposed.free();
  out.unreadDisposedTail = [
    executeFreeCase(refCall),
    executeFreeCase((n) => first([n, disposed], 0.25)),
  ];
  out.firstWriteBeforeDisposed = [
    executeFreeCase((n) => {
      refCall(n);
      refCall(disposed);
    }),
    executeFreeCase((n) => pair([n, disposed], 0.25)),
  ];

  // Disposed & recycled isolation
  const victim = new Node2D();
  victim.free();
  const recycled = new Node2D();
  let recErrRef = "ok";
  try { refCall(victim); } catch (e) { recErrRef = normalizeErr(e); }
  let recErrCand = "ok";
  try { candCall(victim); } catch (e) { recErrCand = normalizeErr(e); }
  const recPos = [Number(recycled.position.x), Number(recycled.position.y)];
  recycled.free();
  out.disposedRecycled = [
    [recErrRef, 0, 0],
    [recErrCand, recPos[0], recPos[1]],
  ];

  // Array-like, sparse array, element getter, non-array, short array, count overflow, valueOf arg
  const makeLike = (n: any) => ({
    get 0() {
      guardHits += 1;
      return n;
    },
    length: 1,
  });
  out.arrayLike = [
    executeFreeCase((n) => refCall(makeLike(n)[0])),
    executeFreeCase((n) => first(makeLike(n) as any, 0.25)),
  ];

  out.sparseArray = [
    executeFreeCase(() => {
      const a: any[] = [];
      a.length = 1;
      refCall(a[0]);
    }),
    executeFreeCase(() => {
      const a: any[] = [];
      a.length = 1;
      first(a as any, 0.25);
    }),
  ];

  out.elemGetter = [
    executeFreeCase((n) => {
      const a: any[] = [];
      Object.defineProperty(a, 0, { configurable: true, get() { guardHits += 1; return n; } });
      refCall(a[0]);
    }),
    executeFreeCase((n) => {
      const a: any[] = [];
      Object.defineProperty(a, 0, { configurable: true, get() { guardHits += 1; return n; } });
      first(a as any, 0.25);
    }),
  ];

  out.nonArray = [
    executeFreeCase(() => refCall((null as any)[0])),
    executeFreeCase(() => first(null as any, 0.25)),
  ];

  out.shortArray = [
    executeFreeCase((n) => {
      refCall(n);
      refCall((undefined as any));
    }),
    executeFreeCase((n) => pair([n], 0.25)),
  ];

  out.countExceedsLen = [
    executeFreeCase((n) => {
      const arr: any[] = [n];
      for (let i = 0; i < 2; i++) refCall(arr[i]);
    }),
    executeFreeCase((n) => stepBatch([n], 2, 0.25)),
  ];

  out.valueOfArg = [
    executeFreeCase((n) => {
      const obj = { valueOf() { guardHits += 1; return 0.5; } };
      n.translate(new Vector2(obj as any, 1));
    }),
    executeFreeCase((n) => {
      const obj = { valueOf() { guardHits += 1; return 0.5; } };
      direct(n, obj as any);
    }),
  ];

  // Reentrant override calling direct recursively once
  out.reentrant = [
    executeFreeCase((n) => {
      let depth = 0;
      const reFn = function (this: any, v: any) {
        depth += 1;
        guardHits += 1;
        savedTranslate.value.call(this, v);
        if (depth === 1) refCall(this);
      };
      Object.defineProperty(n, "translate", { configurable: true, value: reFn });
      refCall(n);
    }),
    executeFreeCase((n) => {
      let depth = 0;
      const reFn = function (this: any, v: any) {
        depth += 1;
        guardHits += 1;
        savedTranslate.value.call(this, v);
        if (depth === 1) candCall(this);
      };
      Object.defineProperty(n, "translate", { configurable: true, value: reFn });
      candCall(n);
    }),
  ];

  // stepBatchPos (reads n.position via A2 fast accessor + calls n.translate): clean, proto position override, own position getter
  const savedPosition = Object.getOwnPropertyDescriptor(proto, "position")!;
  out.stepBatchClean = [
    executeFreeCase((n) => {
      n.translate(new Vector2(0.25, 1));
      const p = n.position;
      if (!Number.isFinite(p.x + p.y)) throw new Error("bad pos");
    }),
    executeFreeCase((n) => {
      stepBatchPos([n], 1, 0.25);
    }),
  ];

  out.stepBatchProtoPosOverride = [
    executeFreeCase((n) => {
      Object.defineProperty(proto, "position", {
        ...savedPosition,
        get() {
          guardHits += 1;
          return savedPosition.get!.call(this);
        },
      });
      try {
        n.translate(new Vector2(0.25, 1));
        void n.position.x;
      } finally {
        Object.defineProperty(proto, "position", savedPosition);
      }
    }),
    executeFreeCase((n) => {
      Object.defineProperty(proto, "position", {
        ...savedPosition,
        get() {
          guardHits += 1;
          return savedPosition.get!.call(this);
        },
      });
      try {
        stepBatchPos([n], 1, 0.25);
      } finally {
        Object.defineProperty(proto, "position", savedPosition);
      }
    }),
  ];

  out.stepBatchOwnPosGetter = [
    executeFreeCase((n) => {
      Object.defineProperty(n, "position", {
        configurable: true,
        get() {
          guardHits += 1;
          return savedPosition.get!.call(this);
        },
      });
      n.translate(new Vector2(0.25, 1));
      void n.position.x;
    }),
    executeFreeCase((n) => {
      Object.defineProperty(n, "position", {
        configurable: true,
        get() {
          guardHits += 1;
          return savedPosition.get!.call(this);
        },
      });
      stepBatchPos([n], 1, 0.25);
    }),
  ];

  // Fix2 boundary checks: real Godot position + rotation + visibility + exact sentinel + write-once-then-throw + array bounds
  const savedRotate = Object.getOwnPropertyDescriptor(proto, "rotate")!;
  const execPairRot = (work: (first: any, second: any) => void) => {
    const first = new Node2D();
    const second = new Node2D();
    selectedNode = first;
    guardHits = 0;
    let state = "ok";
    try {
      work(first, second);
    } catch (err: any) {
      state = normalizeErr(err);
    }
    try {
      const p1 = first.position;
      const p2 = second.position;
      return [
        state,
        guardHits,
        Number(p1.x),
        Number(p1.y),
        Number(first.rotation),
        Boolean(first.visible),
        Number(p2.x),
        Number(p2.y),
      ];
    } finally {
      selectedNode = null;
      first.free();
      second.free();
    }
  };
  const throwingRotate = function (this: any, angle: number) {
    if (this === selectedNode) {
      guardHits += 1;
      throw stopErr;
    }
    return savedRotate.value.call(this, angle);
  };

  out.mixedRotateBeforeClean = [
    execPairRot((a) => { a.rotate(0.125); a.translate(new Vector2(1, 1)); }),
    execPairRot((a) => mixedRotateThenTranslate(a)),
  ];
  out.mixedRotateBeforeInst = [
    execPairRot((a) => { a.rotate = throwingRotate; a.rotate(0.125); a.translate(new Vector2(1, 1)); }),
    execPairRot((a) => { a.rotate = throwingRotate; mixedRotateThenTranslate(a); }),
  ];
  out.mixedRotateBeforeProto = [
    execPairRot((a) => {
      Object.defineProperty(proto, "rotate", { ...savedRotate, value: throwingRotate });
      try { a.rotate(0.125); a.translate(new Vector2(1, 1)); } finally { Object.defineProperty(proto, "rotate", savedRotate); }
    }),
    execPairRot((a) => {
      Object.defineProperty(proto, "rotate", { ...savedRotate, value: throwingRotate });
      try { mixedRotateThenTranslate(a); } finally { Object.defineProperty(proto, "rotate", savedRotate); }
    }),
  ];
  out.mixedRotateAfterClean = [
    execPairRot((a) => { a.translate(new Vector2(1, 1)); a.rotate(0.125); }),
    execPairRot((a) => mixedTranslateThenRotate(a)),
  ];
  out.mixedRotateAfterInst = [
    execPairRot((a) => { a.rotate = throwingRotate; a.translate(new Vector2(1, 1)); a.rotate(0.125); }),
    execPairRot((a) => { a.rotate = throwingRotate; mixedTranslateThenRotate(a); }),
  ];
  out.mixedRotateAfterProto = [
    execPairRot((a) => {
      Object.defineProperty(proto, "rotate", { ...savedRotate, value: throwingRotate });
      try { a.translate(new Vector2(1, 1)); a.rotate(0.125); } finally { Object.defineProperty(proto, "rotate", savedRotate); }
    }),
    execPairRot((a) => {
      Object.defineProperty(proto, "rotate", { ...savedRotate, value: throwingRotate });
      try { mixedTranslateThenRotate(a); } finally { Object.defineProperty(proto, "rotate", savedRotate); }
    }),
  ];
  out.mixedVisibleSignalReentrant = [
    execPairRot((a) => {
      a.connectVisibilityChanged(() => { a.translate = throwingTranslateOverride; });
      a.visible = false;
      a.translate(new Vector2(1, 1));
    }),
    execPairRot((a) => {
      a.connectVisibilityChanged(() => { a.translate = throwingTranslateOverride; });
      mixedVisibleThenTranslate(a);
    }),
  ];
  out.shadowOffsetValid = [
    execPairRot((a, b) => { const arr = [a, b]; arr[1].translate(new Vector2(1, 1)); }),
    execPairRot((a, b) => shadowOffset([a, b], 1)),
  ];
  out.shadowOffsetMissing = [
    execPairRot((a) => { const arr: any[] = [a]; arr[1].translate(new Vector2(1, 1)); }),
    execPairRot((a) => shadowOffset([a], 1)),
  ];
  out.shiftedCountWriteOnceOob = [
    execPairRot((a) => {
      const arr: any[] = [a];
      let c = 1;
      c += 1;
      for (let i = 0; i < c; ++i) arr[i].translate(new Vector2(1, 1));
    }),
    execPairRot((a) => shiftedCount([a], 1)),
  ];
  out.plainLoopTwoNodes = [
    execPairRot((a, b) => { const arr = [a, b]; for (let i = 0; i < 2; ++i) arr[i].translate(new Vector2(1, 1)); }),
    execPairRot((a, b) => plainLoop([a, b], 2)),
  ];
  out.plainLoopWriteOnceOob = [
    execPairRot((a) => { const arr: any[] = [a]; for (let i = 0; i < 2; ++i) arr[i].translate(new Vector2(1, 1)); }),
    execPairRot((a) => plainLoop([a], 2)),
  ];
  out.plainLoopEmptyZero = [
    execPairRot(() => { const arr: any[] = []; for (let i = 0; i < 0; ++i) arr[i].translate(new Vector2(1, 1)); }),
    execPairRot(() => plainLoop([], 0)),
  ];
  out.plainLoopEmptyOne = [
    execPairRot(() => { const arr: any[] = []; for (let i = 0; i < 1; ++i) arr[i].translate(new Vector2(1, 1)); }),
    execPairRot(() => plainLoop([], 1)),
  ];

  return out;
}

export function runStaleReloadClosureCheck(): Record<string, any> {
  const saved = g.__p3Fix1SavedDirect;
  if (typeof saved !== "function") throw new Error("missing saved pre-reload direct");
  const n = new Node2D();
  saved(n, 0.5);
  const p = [Number(n.position.x), Number(n.position.y)];
  n.free();
  return { pos: p };
}

// Mounted @gdclass instance helpers
let collectedIds: number[] = [];
let collectedInsts: any[] = [];
let prevReady: any = undefined;
let hadOwnReady = false;
let hostContainer: Node3D | null = null;
let mountedNode: Node2D | null = null;
let mountedInstId = -1;
let mountedInstObj: any = null;

function beginCollect(): void {
  collectedIds = [];
  collectedInsts = [];
  hadOwnReady = Object.prototype.hasOwnProperty.call(GodotBehaviour.prototype, "_ready");
  prevReady = (GodotBehaviour.prototype as any)._ready;
  (GodotBehaviour.prototype as any)._ready = function (this: any) {
    collectedIds.push(Number(this.__jbInstId || 0));
    collectedInsts.push(this);
  };
}

function endCollect(): { ids: number[]; insts: any[] } {
  if (hadOwnReady) (GodotBehaviour.prototype as any)._ready = prevReady;
  else delete (GodotBehaviour.prototype as any)._ready;
  const out = { ids: collectedIds.slice(), insts: collectedInsts.slice() };
  collectedIds = [];
  collectedInsts = [];
  return out;
}

function findSceneParentAndRuntimePath(): { parent: Node; runtimeRel: string } {
  const tree = Engine.getMainLoop() as SceneTree;
  const root = tree.getRoot();
  // Walk BFS to find the scene's GodotTSXRuntime node so `runtime` path resolves on any fixture scene!
  const queue: Node[] = [root];
  for (let qi = 0; qi < queue.length && qi < 128; qi++) {
    const cur = queue[qi];
    const cnt = cur.getChildCount();
    for (let i = 0; i < cnt; i++) {
      const ch = cur.getChild(i);
      if (!ch) continue;
      if (String(ch.name) === "GodotTSXRuntime") {
        return { parent: cur, runtimeRel: "../../GodotTSXRuntime" };
      }
      queue.push(ch);
    }
  }
  return { parent: root, runtimeRel: "../../GodotTSXRuntime" };
}

export function setupMountedInstance(className: string, baseClass: string, enableProcess: boolean): { instId: number } {
  teardownMountedInstance();
  const { parent, runtimeRel } = findSceneParentAndRuntimePath();
  hostContainer = new Node3D();
  hostContainer.name = "P3Fix1Mount_" + className;
  parent.addChild(hostContainer);
  beginCollect();
  const srcText = [
    "@gdclass({ name: '" + className + "', base: '" + baseClass + "', manifest: 'res://game-ts/godottsx.bundle.json', runtime: '" + runtimeRel + "' })",
    "export class " + className + " extends GodotBehaviour {",
    "  _process(delta: number): void {}",
    "}",
  ].join("\n");
  const scr: any = ClassDB.instantiate("GodotTSXScript");
  scr.set("source_code", srcText);
  const node: Node2D = baseClass === "Sprite2D" ? new Sprite2D() : new Node2D();
  node.position = new Vector2(0, 0);
  node.setScript(scr);
  hostContainer.addChild(node);
  node.setProcess(Boolean(enableProcess));
  const { ids, insts } = endCollect();
  mountedInstId = ids[0] ?? -1;
  mountedInstObj = insts[0] ?? null;
  mountedNode = node;
  instHits = 0;
  lifecycleHits = 0;
  return { instId: mountedInstId };
}

export function takeInstHitsAndPos(): { hits: number; pos: number[] } {
  const h = instHits;
  instHits = 0;
  const p = mountedNode ? mountedNode.position : new Vector2(0, 0);
  return { hits: h, pos: [Number(p.x), Number(p.y)] };
}

export function freeMountedOwnerOnly(): string {
  if (mountedInstObj && mountedInstObj.owner && typeof mountedInstObj.owner.free === "function") {
    mountedInstObj.owner.free();
  }
  return "ok";
}

export function callSavedInstProcessAfterFree(): Record<string, any> {
  if (!mountedInstObj) return { errName: "no_inst", isJsDisposed: false };
  try {
    mountedInstObj._process(0.25);
    return { errName: "ok", isJsDisposed: false };
  } catch (e: any) {
    const msg = String(e && e.message ? e.message : e);
    return {
      errName: String(e && e.name ? e.name : typeof e),
      isJsDisposed: msg.includes("JSB_OBJECT_DISPOSED") && !msg.includes("JB_TVM_TRAP"),
    };
  }
}

export function installPostOverrideOnMover(enabled: boolean): string {
  if (enabled) {
    Object.defineProperty(proto, "translate", { ...savedTranslate, value: scaledTranslateOverride });
  } else {
    Object.defineProperty(proto, "translate", savedTranslate);
  }
  return "ok";
}

export function installThrowingLifecycleOverride(enabled: boolean): string {
  const gd: any = g.__jb_gdclasses || {};
  const mProto = gd.P3Fix1Mover && gd.P3Fix1Mover.prototype;
  if (!mProto) return "no_proto";
  if (enabled) {
    if (!g.__p3Fix1SavedMoverProc) g.__p3Fix1SavedMoverProc = mProto._process;
    lifecycleHits = 0;
    mProto._process = function () {
      lifecycleHits += 1;
      throw stopErr;
    };
  } else if (g.__p3Fix1SavedMoverProc) {
    mProto._process = g.__p3Fix1SavedMoverProc;
  }
  return "ok";
}

export function readLifecycleState(): { hits: number; pos: number[] } {
  const p = mountedNode ? mountedNode.position : new Vector2(0, 0);
  return { hits: lifecycleHits, pos: [Number(p.x), Number(p.y)] };
}

export function teardownMountedInstance(): string {
  if (mode === "clean") {
    Object.defineProperty(proto, "translate", savedTranslate);
    installThrowingLifecycleOverride(false);
  }
  if (hostContainer) {
    const p = hostContainer.getParent();
    if (p) p.removeChild(hostContainer);
    hostContainer.queueFree();
    hostContainer = null;
  }
  mountedNode = null;
  mountedInstId = -1;
  return "ok";
}
"""

COMPILE_DRIVER_JS = r"""
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { compileProjectMinigameHotUpdateJse } = require("./tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");

function replaceTvmSectionInJse(jseBuf, masterKey32, newTvmBinary) {
  const JSE_FLAG_QJS_BYTECODE = 1 << 5;
  const JSE_FLAG_TYPED_VM = 1 << 6;
  const hkdf = (ikm, salt, info) => {
    const prk = crypto.createHmac("sha256", salt).update(ikm).digest();
    const out = crypto.createHmac("sha256", prk).update(info).update(Buffer.from([0x01])).digest();
    prk.fill(0);
    return out;
  };
  const oldHeader = jseBuf.subarray(0, 52);
  const oldSalt = oldHeader.subarray(0, 16);
  const oldNonce = oldHeader.subarray(16, 28);
  const oldCiphertext = jseBuf.subarray(52, jseBuf.length - 16);
  const oldTag = jseBuf.subarray(jseBuf.length - 16);
  const oldKey = hkdf(masterKey32, oldSalt, Buffer.from("jb-c2", "utf8"));
  const dec = crypto.createDecipheriv("chacha20-poly1305", oldKey, oldNonce, { authTagLength: 16 });
  dec.setAAD(oldHeader, { plaintextLength: oldCiphertext.length });
  dec.setAuthTag(oldTag);
  const inner = Buffer.concat([dec.update(oldCiphertext), dec.final()]);
  let off = 4;
  off += 4 + inner.readUInt32LE(off);
  off += 4 + inner.readUInt32LE(off);
  const modCount = inner.readUInt32LE(off);
  off += 4;
  for (let i = 0; i < modCount; i++) {
    off += 4 + inner.readUInt32LE(off);
    const bcLen = inner.readUInt32LE(off + 4);
    off += 8 + bcLen;
  }
  const prefixNoTag = inner.subarray(4, off);
  const newSalt = crypto.randomBytes(16);
  const newNonce = crypto.randomBytes(12);
  const newKey = hkdf(masterKey32, newSalt, Buffer.from("jb-c2", "utf8"));
  const newTag4 = crypto.createHash("sha256").update(newKey).digest().subarray(0, 4);
  const hasTvm = Buffer.isBuffer(newTvmBinary) && newTvmBinary.length > 0;
  const parts = [newTag4, prefixNoTag];
  if (hasTvm) {
    const tlen = Buffer.alloc(4);
    tlen.writeUInt32LE(newTvmBinary.length >>> 0, 0);
    parts.push(tlen, newTvmBinary);
  }
  const newInner = Buffer.concat(parts);
  const plainMeta = Buffer.alloc(16);
  plainMeta.writeUInt32LE(2, 0);
  plainMeta.writeUInt32LE((JSE_FLAG_QJS_BYTECODE | (hasTvm ? JSE_FLAG_TYPED_VM : 0)) >>> 0, 4);
  plainMeta.writeUInt32LE(1, 8);
  plainMeta.writeUInt32LE(newInner.length >>> 0, 12);
  const mask = crypto.createHash("sha256").update(masterKey32).update(newSalt).update(Buffer.from("jb-m2", "utf8")).digest();
  const hdr = Buffer.alloc(52);
  newSalt.copy(hdr, 0);
  newNonce.copy(hdr, 16);
  for (let i = 0; i < 16; i++) hdr[28 + i] = (plainMeta[i] ^ mask[i]) & 0xff;
  crypto.createHmac("sha256", masterKey32).update(hdr.subarray(0, 44)).digest().subarray(0, 8).copy(hdr, 44);
  const enc = crypto.createCipheriv("chacha20-poly1305", newKey, newNonce, { authTagLength: 16 });
  enc.setAAD(hdr, { plaintextLength: newInner.length });
  const ct = Buffer.concat([enc.update(newInner), enc.final()]);
  return Buffer.concat([hdr, ct, enc.getAuthTag()]);
}

const projectDir = process.argv[1];
const outPrefix = process.argv[2];
const key = crypto.randomBytes(32);
const res = compileProjectMinigameHotUpdateJse({
  projectDir,
  masterKey32: key,
  splitVendor: true,
  enforceFastContract: false,
});
fs.writeFileSync(outPrefix + ".key", key);
fs.writeFileSync(outPrefix + ".candidate.jse", res.jseBuffer);
fs.writeFileSync(outPrefix + ".qjs.jse", replaceTvmSectionInJse(res.jseBuffer, key, Buffer.alloc(0)));
fs.writeFileSync(outPrefix + ".vendor.jse", res.vendorSplit.vendorJseBuffer);
fs.writeFileSync(outPrefix + ".candidate.logic.jse", res.vendorSplit.logicJseBuffer);
fs.writeFileSync(outPrefix + ".qjs.logic.jse", replaceTvmSectionInJse(res.vendorSplit.logicJseBuffer, key, Buffer.alloc(0)));
const syms = res.tvmStats.acceleratedDetails.map((d) => d.symbol);
const fallbackSyms = (res.hotspotDiagnostics && res.hotspotDiagnostics.fallbackWarnings || []).map((w) => w.symbol);
console.log(JSON.stringify({ compiledSymbols: syms, fallbackSymbols: fallbackSyms }));
"""


def build_client_browser_js():
    src = (REPO_ROOT / "mini-game-host" / "shared-sdk" / "hotupdate-wasm-client.js").read_text(encoding="utf-8")
    return (
        "globalThis.__godottsxHotUpdateClient = (function() {\n"
        "  const module = { exports: {} };\n"
        "  const exports = module.exports;\n"
        + src
        + "\n  return module.exports;\n})();\n"
    ).encode("utf-8")


def build_h5_config_bytes(web_h5_dir: Path, wasm_size: int) -> bytes:
    cfg_path = web_h5_dir / "assets" / "h5-config.js"
    if not cfg_path.exists():
        return b""
    base_cfg_text = cfg_path.read_text(encoding="utf-8")
    prefix = "window.__GODOTTSX_H5_CONFIG__ = "
    idx = base_cfg_text.find(prefix)
    if idx < 0:
        return base_cfg_text.encode("utf-8")
    cfg = json.loads(base_cfg_text[idx + len(prefix):].strip().rstrip(";"))
    cfg["compression"] = "raw"
    cfg["enableIdbCache"] = False
    cfg.setdefault("fileSizes", {})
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
            if cfg_bytes and clean == "/assets/h5-config.js":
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
            return super().do_GET()

        def translate_path(self, path):
            clean = path.split("?", 1)[0]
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


def boot_page_and_load(page, base: str, mode_name: str, kind: str, pack_mode: str):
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
    page.evaluate(
        """async ({ modeName, kind, packMode }) => {
            const { MiniGameDualHotUpdateVm } = globalThis.__godottsxHotUpdateClient;
            const load = async (suffix) => {
                const r = await fetch(`/__suite/${modeName}.${suffix}`);
                if (!r.ok) throw new Error("fetch " + suffix + " -> " + r.status);
                return new Uint8Array(await r.arrayBuffer());
            };
            const vm = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
            const key = await load("key");
            vm.setMasterKey(key);
            if (packMode === "split") {
                vm.loadVendorJseBundle(await load("vendor.jse"));
                vm.loadJseBundle(await load(`${kind}.logic.jse`));
            } else {
                vm.loadJseBundle(await load(`${kind}.jse`));
            }
            globalThis.__p3Fix1Vm = vm;
            globalThis.__p3Fix1Mode = modeName;
            globalThis.__p3Fix1Kind = kind;
            globalThis.__p3Fix1Pack = packMode;
        }""",
        {"modeName": mode_name, "kind": kind, "packMode": pack_mode},
    )


def eval_mode(page, mode_name: str):
    return page.evaluate(
        """async (modeName) => {
            const vm = globalThis.__p3Fix1Vm;
            const dec = new TextDecoder("utf-8");
            const readLastError = () => {
                const ptr = vm.exports.jb_hu_get_last_error ? vm.exports.jb_hu_get_last_error() : 0;
                if (!ptr) return "";
                const u8 = new Uint8Array(vm.exports.memory.buffer);
                let end = ptr >>> 0;
                while (end < u8.length && u8[end] !== 0) end++;
                return dec.decode(u8.subarray(ptr >>> 0, end));
            };
            const call = (name, args = []) => vm.callModuleExport("scripts/ts/01_suite.js", name, args);
            const meta = call("getMeta");
            const out = { meta };

            if (["preFunction", "preGetter", "preDelete", "preMutatedImportVec2"].includes(modeName)) {
                out.free = call("runFreeChecks");
                return out;
            }

            if (modeName.startsWith("instPre")) {
                const { instId } = call("setupMountedInstance", ["P3Fix1Mover", "Node2D", false]);
                if (!(instId > 0)) throw new Error("setupMountedInstance failed: " + instId);
                try {
                    const steps = [];
                    for (const frames of [1, 3]) {
                        const rc = vm.exports.jb_hu_tick_instance_n(instId, 0.25, frames);
                        const err = rc !== 0 ? readLastError() : "";
                        const st = call("takeInstHitsAndPos");
                        steps.push({ frames, rc, hasErr: err.length > 0, hits: st.hits, pos: st.pos });
                    }
                    out.instSteps = steps;
                } finally {
                    call("teardownMountedInstance");
                }
                return out;
            }

            // Clean mode: free checks + mounted instance checks + hot reload + real Godot lifecycle!
            out.free = call("runFreeChecks");

            // Mounted instance checks: clean (tick=1, tick=3), post-override, restore, disposed owner, forged tag
            {
                const { instId } = call("setupMountedInstance", ["P3Fix1Mover", "Node2D", false]);
                if (!(instId > 0)) throw new Error("clean setupMountedInstance failed");
                try {
                    const cleanSteps = [];
                    for (const frames of [1, 3]) {
                        const rc = vm.exports.jb_hu_tick_instance_n(instId, 0.25, frames);
                        if (rc !== 0) throw new Error("clean tick failed: " + rc + " " + readLastError());
                        cleanSteps.push({ frames, ...call("takeInstHitsAndPos") });
                    }
                    call("installPostOverrideOnMover", [true]);
                    const postRc = vm.exports.jb_hu_tick_instance_n(instId, 0.25, 2);
                    const postState = call("takeInstHitsAndPos");
                    call("installPostOverrideOnMover", [false]);
                    const restoreRc = vm.exports.jb_hu_tick_instance_n(instId, 0.25, 1);
                    const restoreState = call("takeInstHitsAndPos");

                    // Dispose the real bound owner handle (`rec.bound_owner_js`) directly without shadowing `owner`:
                    // MUST fall back cleanly to JS TypeError: JSB_OBJECT_DISPOSED (rc === -4, NOT -3 trap!)
                    call("freeMountedOwnerOnly");
                    const dispRc = vm.exports.jb_hu_tick_instance_n(instId, 0.25, 1);
                    const dispErr = readLastError();
                    const postFreeDirect = call("callSavedInstProcessAfterFree");
                    out.mountedClean = {
                        cleanSteps,
                        postRc,
                        postState,
                        restoreRc,
                        restoreState,
                        dispRc,
                        dispIsJsDisposed: dispErr.includes("JSB_OBJECT_DISPOSED") && !dispErr.includes("JB_TVM_TRAP"),
                        postFreeDirect,
                    };
                } finally {
                    call("teardownMountedInstance");
                }
            }

            // Mounted inherited Sprite2D instance
            {
                const { instId } = call("setupMountedInstance", ["P3Fix1SpriteMover", "Sprite2D", false]);
                try {
                    const rc1 = vm.exports.jb_hu_tick_instance_n(instId, 0.25, 1);
                    const s1 = call("takeInstHitsAndPos");
                    const rc3 = vm.exports.jb_hu_tick_instance_n(instId, 0.25, 3);
                    const s3 = call("takeInstHitsAndPos");
                    out.mountedSprite = { rc1, s1, rc3, s3 };
                } finally {
                    call("teardownMountedInstance");
                }
            }

            // Forged __tvmUpdateSlot / __tvmUpdateGuardId MUST be ignored
            {
                const { instId } = call("setupMountedInstance", ["P3Fix1ForgedTagMover", "Node2D", false]);
                try {
                    const rc = vm.exports.jb_hu_tick_instance_n(instId, 0.25, 3);
                    const st = call("takeInstHitsAndPos");
                    out.forgedTag = { rc, hits: st.hits, pos: st.pos };
                } finally {
                    call("teardownMountedInstance");
                }
            }

            // Real Godot engine lifecycle `_process` direct tick (enableProcess=true, driven by real SceneTree frames!)
            {
                const { instId } = call("setupMountedInstance", ["P3Fix1Mover", "Node2D", true]);
                if (!(instId > 0)) throw new Error("lifecycle setupMountedInstance failed");
                try {
                    // Wait a few animation frames so Godot's real SceneTree main loop ticks `_process`
                    for (let f = 0; f < 5; f++) {
                        await new Promise((r) => requestAnimationFrame(r));
                    }
                    const cleanLife = call("readLifecycleState");
                    const cleanMoved = cleanLife.pos[0] > 0 && cleanLife.pos[1] >= 1;

                    // Now install throwing override and verify real engine frames invoke JS override cleanly
                    // with zero position advance and zero host double-dispatch crashes
                    call("installThrowingLifecycleOverride", [true]);
                    const posBeforeThrow = call("readLifecycleState").pos;
                    for (let f = 0; f < 4; f++) {
                        await new Promise((r) => requestAnimationFrame(r));
                    }
                    const throwLife = call("readLifecycleState");
                    call("installThrowingLifecycleOverride", [false]);
                    out.realLifecycle = {
                        cleanMoved,
                        throwHitsPositive: throwLife.hits >= 1,
                        posUnchangedDuringThrow:
                            throwLife.pos[0] === posBeforeThrow[0] && throwLife.pos[1] === posBeforeThrow[1],
                    };
                } finally {
                    call("teardownMountedInstance");
                }
            }

            // Hot-reload stale closure safety
            {
                const load = async (suffix) => {
                    const r = await fetch(`/__suite/${modeName}.${suffix}`);
                    return new Uint8Array(await r.arrayBuffer());
                };
                if (globalThis.__p3Fix1Pack === "split") {
                    vm.loadJseBundle(await load(`${globalThis.__p3Fix1Kind}.logic.jse`));
                } else {
                    vm.loadJseBundle(await load(`${globalThis.__p3Fix1Kind}.jse`));
                }
                out.staleReload = vm.callModuleExport("scripts/ts/01_suite.js", "runStaleReloadClosureCheck", []);
            }

            return out;
        }""",
        mode_name,
    )


def main():
    ap = argparse.ArgumentParser(description="Real colocated P3.1a guarded Vec2 behavior & parity regression")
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
        print("[SKIPPED] run-minigame-p3-1a-colocated-behavior: explicit colocated fixture (--wasm/--js/--web-h5-dir) not provided.")
        sys.exit(2 if args.require_fixture else 0)

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        print(f"[SKIPPED] playwright not installed: {exc}")
        sys.exit(2 if args.require_fixture else 0)

    modes = [
        "preFunction",
        "preGetter",
        "preDelete",
        "preMutatedImportVec2",
        "instPreTranslate",
        "instPreProcess",
        "instPreOwner",
        "instPreGetNativeNode",
        "instPreDeleteTranslate",
        "clean",
    ]
    engines = [e.strip() for e in args.engines.split(",") if e.strip()]
    client_bytes = build_client_browser_js()

    with tempfile.TemporaryDirectory(prefix="godottsx-p3-1a-coloc-") as scratch:
        suite_dir = Path(scratch)
        for mode_name in modes:
            proj = suite_dir / f"proj_{mode_name}"
            (proj / "scripts" / "ts").mkdir(parents=True)
            (proj / "project.godot").write_text(f'config_version=5\n[application]\nconfig/name="p3_1a_{mode_name}"\n', encoding="utf-8")
            (proj / "scripts" / "ts" / "00_pre_mutator.ts").write_text(PRE_MUTATOR_TS.replace("__MODE__", mode_name), encoding="utf-8")
            (proj / "scripts" / "ts" / "01_suite.ts").write_text(SUITE_TS.replace("__MODE__", mode_name), encoding="utf-8")
            cp = subprocess.run(
                ["node", "-e", COMPILE_DRIVER_JS, str(proj), str(suite_dir / mode_name)],
                cwd=str(REPO_ROOT),
                capture_output=True,
                text=True,
                check=True,
            )
            info = json.loads(cp.stdout.strip().splitlines()[-1])
            for expected_sym in ("direct", "first", "pair", "stepBatch", "stepBatchPos", "plainLoop", "P3Fix1Mover._process", "P3Fix1SpriteMover._process"):
                if expected_sym not in info["compiledSymbols"]:
                    raise AssertionError(f"Expected {expected_sym} compiled in {mode_name}, got {info['compiledSymbols']}")
            for forbidden_sym in ("mixedRotateThenTranslate", "mixedTranslateThenRotate", "mixedVisibleThenTranslate", "shadowOffset", "shiftedCount"):
                if forbidden_sym in info["compiledSymbols"]:
                    raise AssertionError(f"Forbidden mixed/unproven symbol {forbidden_sym} compiled in {mode_name}: {info['compiledSymbols']}")
                if forbidden_sym not in info.get("fallbackSymbols", []):
                    raise AssertionError(f"Missing fallback diagnostic for {forbidden_sym} in {mode_name}: {info.get('fallbackSymbols')}")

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
                                for mode_name in modes:
                                    results = {}
                                    for kind in ("qjs", "candidate"):
                                        ctx = browser.new_context(viewport={"width": 640, "height": 480})
                                        page = ctx.new_page()
                                        try:
                                            boot_page_and_load(page, base, mode_name, kind, pack_mode)
                                            results[kind] = eval_mode(page, mode_name)
                                            page.evaluate("() => { if (globalThis.__p3Fix1Vm) globalThis.__p3Fix1Vm.dispose(); }")
                                        finally:
                                            ctx.close()

                                    qjs_res = results["qjs"]
                                    cand_res = results["candidate"]
                                    assert qjs_res["meta"]["moverSlot"] == -1, f"qjs must not bind TVM slot: {qjs_res['meta']}"

                                    if mode_name == "instPreProcess":
                                        assert cand_res["meta"]["moverSlot"] == -1, f"instPreProcess must NOT bind TVM slot: {cand_res['meta']}"
                                    elif mode_name == "clean":
                                        assert cand_res["meta"]["moverSlot"] >= 0 and cand_res["meta"]["moverGuard"] >= 0, (
                                            f"clean mode must bind guarded slot: {cand_res['meta']}"
                                        )

                                    # Assert 100% behavioral parity between same-source pure QJS and candidate!
                                    qjs_cmp = {k: v for k, v in qjs_res.items() if k != "meta"}
                                    cand_cmp = {k: v for k, v in cand_res.items() if k != "meta"}
                                    if qjs_cmp != cand_cmp:
                                        raise AssertionError(
                                            f"PARITY MISMATCH [{engine}/{pack_mode}/{mode_name}]:\n"
                                            f"  qjs      = {json.dumps(qjs_cmp)}\n"
                                            f"  candidate= {json.dumps(cand_cmp)}"
                                        )
                                    # Also verify every [ref, cand] pair inside free checks matched identically!
                                    for k, pair_val in cand_cmp.get("free", {}).items():
                                        if pair_val[0] != pair_val[1]:
                                            raise AssertionError(
                                                f"SELF-PARITY MISMATCH [{engine}/{pack_mode}/{mode_name}] case={k}: "
                                                f"ref={pair_val[0]} vs cand={pair_val[1]}"
                                            )
                                    if mode_name == "clean":
                                        f_free = cand_cmp["free"]
                                        assert f_free["mixedRotateBeforeInst"][1] == ["sameException", 1, 0, 0, 0, True, 0, 0], f"mixedRotateBeforeInst wrong: {f_free['mixedRotateBeforeInst']}"
                                        assert f_free["mixedRotateBeforeProto"][1] == ["sameException", 1, 0, 0, 0, True, 0, 0], f"mixedRotateBeforeProto wrong: {f_free['mixedRotateBeforeProto']}"
                                        assert f_free["mixedRotateAfterInst"][1] == ["sameException", 1, 1, 1, 0, True, 0, 0], f"mixedRotateAfterInst wrong: {f_free['mixedRotateAfterInst']}"
                                        assert f_free["mixedRotateAfterProto"][1] == ["sameException", 1, 1, 1, 0, True, 0, 0], f"mixedRotateAfterProto wrong: {f_free['mixedRotateAfterProto']}"
                                        assert f_free["mixedVisibleSignalReentrant"][1] == ["sameException", 1, 0, 0, 0, False, 0, 0], f"mixedVisibleSignalReentrant wrong: {f_free['mixedVisibleSignalReentrant']}"
                                        assert f_free["shadowOffsetValid"][1] == ["ok", 0, 0, 0, 0, True, 1, 1], f"shadowOffsetValid wrong: {f_free['shadowOffsetValid']}"
                                        assert f_free["shadowOffsetMissing"][1][0].startswith("TypeError:") and f_free["shadowOffsetMissing"][1][1:] == [0, 0, 0, 0, True, 0, 0], f"shadowOffsetMissing wrong: {f_free['shadowOffsetMissing']}"
                                        assert f_free["shiftedCountWriteOnceOob"][1][0].startswith("TypeError:") and f_free["shiftedCountWriteOnceOob"][1][1:] == [0, 1, 1, 0, True, 0, 0], f"shiftedCountWriteOnceOob wrong: {f_free['shiftedCountWriteOnceOob']}"
                                        assert f_free["plainLoopTwoNodes"][1] == ["ok", 0, 1, 1, 0, True, 1, 1], f"plainLoopTwoNodes wrong: {f_free['plainLoopTwoNodes']}"
                                        assert f_free["plainLoopWriteOnceOob"][1][0].startswith("TypeError:") and f_free["plainLoopWriteOnceOob"][1][1:] == [0, 1, 1, 0, True, 0, 0], f"plainLoopWriteOnceOob wrong: {f_free['plainLoopWriteOnceOob']}"
                                        assert f_free["plainLoopEmptyZero"][1] == ["ok", 0, 0, 0, 0, True, 0, 0], f"plainLoopEmptyZero wrong: {f_free['plainLoopEmptyZero']}"
                                        assert f_free["plainLoopEmptyOne"][1][0].startswith("TypeError:") and f_free["plainLoopEmptyOne"][1][1:] == [0, 0, 0, 0, True, 0, 0], f"plainLoopEmptyOne wrong: {f_free['plainLoopEmptyOne']}"
                                        mc = cand_cmp["mountedClean"]
                                        assert mc["dispRc"] == -4 and mc["dispIsJsDisposed"] is True, f"disposed owner failed: {mc}"
                                        assert cand_cmp["forgedTag"] == {"rc": 0, "hits": 3, "pos": [0, 0]}, f"forged tag failed: {cand_cmp['forgedTag']}"
                                        rl = cand_cmp["realLifecycle"]
                                        assert rl["cleanMoved"] is True and rl["throwHitsPositive"] is True and rl["posUnchangedDuringThrow"] is True, (
                                            f"real lifecycle check failed: {rl}"
                                        )
                                    print(f"[PASS] {engine} ({browser.version}) pack={pack_mode} mode={mode_name}", flush=True)
                        finally:
                            browser.close()
            finally:
                server.shutdown()

    print("[PASS] run-minigame-p3-1a-colocated-behavior")


if __name__ == "__main__":
    main()
