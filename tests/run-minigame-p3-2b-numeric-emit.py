#!/usr/bin/env python3
"""
Portable semantic, differential, and diagnostic path-verification suite for the
colocated QuickJS 1-arg primitive-numeric `emitSignal` fast-path experiment
(B5-P32B-NUMERIC-EMIT/R1).

Reuses the portable bundle compiler, HTTP harness, browser client wrapper, and
diag counter schema from `tests/run-minigame-p3-2-signal-baseline.py` without
modifying or duplicating the P3.2a suite.

Coverage summary (real mounted `@gdclass` `_process` + real Godot nodes + full SDK):
  - N1: Mounted `P32bEmit1CustomNum` (`p32a_num`) no-listener & with-listener
        (4 ticks, return codes, exact received values, synchronous writeback,
        exact trace, and OFF vs ON `qjsFastEmitSignalFallback` path proof).
  - N2: Numeric value matrix with explicit non-flattening encoding (`+int`, `-int`,
        `+frac`, `-frac`, `+0`, `-0`, `MAX_SAFE_INTEGER`, `MIN_SAFE_INTEGER`,
        beyond-safe `2^53`, `-2^53`, `1e20`, `NaN`, `+Infinity`, `-Infinity`,
        small fractions `1e-7`, `-1e-7`) proving exact OFF/ON equivalence.
  - N3: Dynamic signal name (`"p32a_" + "num"`) & nonexistent signal name (`rc=2`).
  - N4: Single-level reentrancy, mid-callback disconnect with peer survival, and
        listener exception (`rc=37`) with subsequent peer listener survival.
  - N5: Disposed receiver (`JSB_OBJECT_DISPOSED`) & same-VM hot-reload rebinding.
  - N6: Non-target argument types (boolean, BigInt, boxed `new Number`, custom
        `toGodotVariant`, `{ valueOf }`, 2-arg, >max-args, non-string signal name)
        proving single-eval and conservative fallback on BOTH OFF and ON.
  - N7: Overridable SDK call entries, accessors, receivers, and built-ins
        (`emitSignal` own/proto/throwing getter, `callDirectTypedMethod` own/proto/
        throwing getter, `getDirectNativeObject` own/proto/throwing getter,
        `nativeObject` own throwing getter, `__godottsxCallById` own/proto/throwing
        getter, `Proxy` receiver, `Proxy` in prototype chain, non-direct wrapper
        receiver, `Array.prototype.map`, `Array.prototype[Symbol.iterator]`,
        `TypedGodotObject[Symbol.hasInstance]`, `Vector2[Symbol.hasInstance]`)
        proving single-eval, zero replay, and post-restore fast-path recovery.
  - N8: Control verification that existing 0-arg, `null`, and direct-object
        `quickjs_fast_emit_signal` paths remain untouched.

When no explicit fixture is provided via CLI args / environment variables, this
script reports SKIPPED (exit 0, or exit 2 when `--require-fixture` is set).
"""

import argparse
import http.server
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]


def _load_p32a_helpers():
    p32a_path = REPO_ROOT / "tests" / "run-minigame-p3-2-signal-baseline.py"
    spec = importlib.util.spec_from_file_location("_p32a_signal_baseline_helpers", str(p32a_path))
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Failed to load helper module from {p32a_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


P32A = _load_p32a_helpers()
COMPILE_DRIVER_JS = P32A.COMPILE_DRIVER_JS
DIAG_COUNTER_KEYS = P32A.DIAG_COUNTER_KEYS
CLEANUP_DIAG_KEYS = P32A.CLEANUP_DIAG_KEYS
file_sha256 = P32A.file_sha256
build_client_browser_js = P32A.build_client_browser_js
make_handler = P32A.make_handler
require = P32A.require
is_exact_int = P32A.is_exact_int
require_diag_dict = P32A.require_diag_dict

SUITE_TS = r"""
import {
  Area3D,
  ClassDB,
  Color,
  Engine,
  GodotBehaviour,
  Node,
  Node2D,
  Node3D,
  SceneTree,
  Timer,
  TypedGodotObject,
  Vector2,
  Vector3,
  gdclass,
  registerTypedSignalCallback,
  unregisterTypedSignalCallback,
} from "godottsx/godot";
import { GODOT_TYPED_SIGNAL_IDS } from "godottsx/generated/godot.typed.ids";

const g: any = globalThis;

function r4(v: number): number {
  return Math.round(Number(v) * 10000) / 10000;
}

function normalizeErr(err: any): { name: string; code: string; message: string } {
  const name = err && err.name ? String(err.name) : typeof err;
  const msg = err && err.message ? String(err.message) : String(err);
  const m = msg.match(/(JSB_[A-Z0-9_]+|GODOTTSX_[A-Z0-9_]+|P32B_[A-Z0-9_]+)/g);
  return {
    name,
    code: m && m.length > 0 ? m.join(":") : "",
    message: msg.slice(0, 180),
  };
}

// Explicit value encoding so JSON serialization NEVER flattens -0, NaN, +/-Infinity,
// or BigInt/number distinctions.
function encodeVal(v: any): Record<string, any> {
  const t = typeof v;
  if (t === "number") {
    return {
      type: "number",
      isNaN: Number.isNaN(v),
      isFinite: Number.isFinite(v),
      isNegZero: Object.is(v, -0),
      isPosZero: Object.is(v, 0),
      isInfPos: v === Infinity,
      isInfNeg: v === -Infinity,
      isSafeInt: Number.isSafeInteger(v),
      repr: Object.is(v, -0) ? "-0" : String(v),
    };
  }
  if (t === "bigint") {
    return { type: "bigint", repr: v.toString() + "n" };
  }
  if (t === "boolean") {
    return { type: "boolean", value: v };
  }
  if (v === null) {
    return { type: "null", repr: "null" };
  }
  if (v === undefined) {
    return { type: "undefined", repr: "undefined" };
  }
  if (t === "string") {
    return { type: "string", repr: v };
  }
  return { type: t, repr: String(v) };
}

function findProtoHolder(sampleObj: any, propName: string): { holder: any; desc: PropertyDescriptor } {
  let cur = Object.getPrototypeOf(sampleObj);
  while (cur) {
    const desc = Object.getOwnPropertyDescriptor(cur, propName);
    if (desc) {
      return { holder: cur, desc };
    }
    cur = Object.getPrototypeOf(cur);
  }
  throw new Error("Property descriptor not found on prototype chain: " + propName);
}

// ---------------------------------------------------------------------------
// Mounted @gdclass classes for N1-N8
// ---------------------------------------------------------------------------

@gdclass({ name: "P32bEmit1CustomNum", base: "Node2D" })
export class P32bEmit1CustomNum extends GodotBehaviour<Node2D> {
  amount = 0;
  emitCount = 0;
  lastEmitRc = -999;
  emitRcs: number[] = [];
  cbWriteback = 0;
  postTrace: string[] = [];

  _process(delta: number): void {
    this.amount += delta;
    this.postTrace.push("pre:" + this.emitCount + ":" + r4(this.amount));
    const rc = Number(this.owner.emitSignal("p32a_num", this.amount));
    this.lastEmitRc = rc;
    this.emitRcs.push(rc);
    this.postTrace.push("post:" + this.emitCount + ":wb=" + r4(this.cbWriteback) + ":rc=" + rc);
    this.emitCount += 1;
  }
}

@gdclass({ name: "P32bMatrixEmitter", base: "Node2D" })
export class P32bMatrixEmitter extends GodotBehaviour<Node2D> {
  queue: Array<{ label: string; val: number }> = [];
  cursor = 0;
  results: Array<Record<string, any>> = [];

  _process(_delta: number): void {
    const item = this.queue[this.cursor];
    this.cursor += 1;
    let threw = false;
    let err: any = null;
    let rc: any = null;
    try {
      rc = Number(this.owner.emitSignal("p32a_num", item.val));
    } catch (e: any) {
      threw = true;
      err = normalizeErr(e);
    }
    this.results.push({ label: item.label, threw, err, rc });
  }
}

@gdclass({ name: "P32bSimpleNumEmitter", base: "Node2D" })
export class P32bSimpleNumEmitter extends GodotBehaviour<Node2D> {
  signalName = "p32a_num";
  payloadNum = 0;
  emitCount = 0;
  lastEmitRc = -999;
  emitRcs: number[] = [];
  trace: string[] = [];

  _process(delta: number): void {
    const val = this.payloadNum !== 0 ? this.payloadNum : delta;
    this.trace.push("pre:" + val);
    const rc = Number(this.owner.emitSignal(this.signalName, val));
    this.lastEmitRc = rc;
    this.emitRcs.push(rc);
    this.emitCount += 1;
    this.trace.push("post:" + val + ":rc=" + rc);
  }
}

// ---------------------------------------------------------------------------
// Real SceneTree mount helper
// ---------------------------------------------------------------------------

let collectedIds: number[] = [];
let collectedInsts: any[] = [];
let prevReady: any = undefined;
let hadOwnReady = false;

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

interface MountedHandle {
  container: Node3D;
  node: any;
  instId: number;
  inst: any;
  cleanups: Array<() => void>;
}

let activeMount: MountedHandle | null = null;

function createBaseNode(baseClass: string): any {
  if (baseClass === "Timer") return new Timer();
  if (baseClass === "Area3D") return new Area3D();
  if (baseClass === "Node3D") return new Node3D();
  return new Node2D();
}

function mountGdClass(className: string, baseClass: string): MountedHandle {
  teardownActive();
  const { parent, runtimeRel } = findSceneParentAndRuntimePath();
  const container = new Node3D();
  container.name = "P32bMount_" + className;
  parent.addChild(container);
  beginCollect();
  const srcText = [
    "@gdclass({ name: '" +
      className +
      "', base: '" +
      baseClass +
      "', manifest: 'res://game-ts/godottsx.bundle.json', runtime: '" +
      runtimeRel +
      "' })",
    "export class " + className + " extends GodotBehaviour {",
    "  _process(delta: number): void {}",
    "}",
  ].join("\n");
  const scr: any = ClassDB.instantiate("GodotTSXScript");
  scr.set("source_code", srcText);
  const node = createBaseNode(baseClass);
  node.name = "Target_" + className;
  node.setScript(scr);
  container.addChild(node);
  node.setProcess(false);
  const { ids, insts } = endCollect();
  const instId = ids[0] ?? -1;
  const inst = insts[0] ?? null;
  if (!(instId > 0) || !inst) {
    parent.removeChild(container);
    container.free();
    throw new Error("mountGdClass failed for " + className + " instId=" + instId);
  }
  activeMount = { container, node, instId, inst, cleanups: [] };
  return activeMount;
}

export function teardownActive(): string {
  if (!activeMount) return "ok";
  const m = activeMount;
  activeMount = null;
  for (let i = m.cleanups.length - 1; i >= 0; i--) {
    try {
      m.cleanups[i]();
    } catch (_e) {}
  }
  try {
    const p = m.container.getParent();
    if (p) p.removeChild(m.container);
    m.container.free();
  } catch (_e) {}
  return "ok";
}

// ---------------------------------------------------------------------------
// Shared observers reset per scenario
// ---------------------------------------------------------------------------

let cbHits = 0;
let cbSum = 0;
let cbReceived: Array<Record<string, any>> = [];
let cbTrace: string[] = [];
let cbPeerHits = 0;

function resetObs(): void {
  cbHits = 0;
  cbSum = 0;
  cbReceived = [];
  cbTrace = [];
  cbPeerHits = 0;
}

// ---------------------------------------------------------------------------
// N1: Core mounted p32a_num no-listener & with-listener
// ---------------------------------------------------------------------------

export function setupN1CustomNum(withListener: boolean): { instId: number } {
  resetObs();
  const m = mountGdClass("P32bEmit1CustomNum", "Node2D");
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  if (withListener) {
    const fn = (v: any) => {
      const idx = cbHits;
      cbHits += 1;
      cbReceived.push(encodeVal(v));
      if (typeof v === "number") {
        cbSum = r4(cbSum + v);
        (m.inst as P32bEmit1CustomNum).cbWriteback = r4(
          (m.inst as P32bEmit1CustomNum).cbWriteback + v
        );
      }
      (m.inst as P32bEmit1CustomNum).postTrace.push("cb:" + idx + ":" + r4(Number(v)));
    };
    m.node.connect("p32a_num", fn as any, 0);
    m.cleanups.push(() => {
      try {
        m.node.disconnect("p32a_num", fn as any);
      } catch (_e) {}
    });
  }
  return { instId: m.instId };
}

export function readN1CustomNum(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32bEmit1CustomNum;
  return {
    hasUserSignal: Boolean(activeMount.node.hasUserSignal("p32a_num")),
    hasSignal: Boolean(activeMount.node.hasSignal("p32a_num")),
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    emitRcs: inst.emitRcs.slice(),
    amount: r4(inst.amount),
    cbHits,
    cbSum,
    cbWriteback: r4(inst.cbWriteback),
    received: cbReceived.slice(),
    postTrace: inst.postTrace.slice(),
  };
}

// ---------------------------------------------------------------------------
// N2: Numeric value matrix with explicit non-flattening encoding
// ---------------------------------------------------------------------------

export function setupN2NumericMatrix(): { instId: number; count: number } {
  resetObs();
  const m = mountGdClass("P32bMatrixEmitter", "Node2D");
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const inst = m.inst as P32bMatrixEmitter;
  inst.queue = [
    { label: "pos_int", val: 42 },
    { label: "neg_int", val: -42 },
    { label: "pos_frac", val: 0.25 },
    { label: "neg_frac", val: -3.5 },
    { label: "pos_zero", val: 0 },
    { label: "neg_zero", val: -0 },
    { label: "max_safe_int", val: Number.MAX_SAFE_INTEGER },
    { label: "min_safe_int", val: Number.MIN_SAFE_INTEGER },
    { label: "over_safe_pos", val: 9007199254740992 },
    { label: "over_safe_neg", val: -9007199254740992 },
    { label: "over_safe_huge", val: 1e20 },
    { label: "nan", val: Number.NaN },
    { label: "pos_inf", val: Number.POSITIVE_INFINITY },
    { label: "neg_inf", val: Number.NEGATIVE_INFINITY },
    { label: "tiny_pos_frac", val: 1e-7 },
    { label: "tiny_neg_frac", val: -1e-7 },
  ];
  const fn = (v: any) => {
    cbHits += 1;
    cbReceived.push(encodeVal(v));
  };
  m.node.connect("p32a_num", fn as any, 0);
  m.cleanups.push(() => {
    try {
      m.node.disconnect("p32a_num", fn as any);
    } catch (_e) {}
  });
  return { instId: m.instId, count: inst.queue.length };
}

export function readN2NumericMatrix(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32bMatrixEmitter;
  return {
    cursor: inst.cursor,
    cbHits,
    results: inst.results.slice(),
    received: cbReceived.slice(),
  };
}

// ---------------------------------------------------------------------------
// N3: Dynamic signal name & nonexistent signal name (numeric arg)
// ---------------------------------------------------------------------------

export function runN3DynamicAndNonexistent(): Record<string, any> {
  resetObs();
  const n2 = new Node2D();
  n2.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const fn = (v: any) => {
    cbHits += 1;
    cbReceived.push(encodeVal(v));
  };
  n2.connect("p32a_num", fn as any, 0);
  const dynName = ["p32a", "num"].join("_");
  const dynRc = Number(n2.emitSignal(dynName, 7.5));
  const missingName = "p32b_missing_" + "signal";
  let missingThrew = false;
  let missingErr: any = null;
  let missingRc: any = null;
  try {
    missingRc = Number(n2.emitSignal(missingName, 99));
  } catch (e: any) {
    missingThrew = true;
    missingErr = normalizeErr(e);
  }
  n2.disconnect("p32a_num", fn as any);
  n2.free();
  return {
    dynRc,
    dynHits: cbHits,
    dynReceived: cbReceived.slice(),
    missingThrew,
    missingErr,
    missingRc,
  };
}

// ---------------------------------------------------------------------------
// N4: Reentrancy, mid-callback disconnect, listener exception + peer
// ---------------------------------------------------------------------------

export function setupN4aReentrancy(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32bSimpleNumEmitter", "Node2D");
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const inst = m.inst as P32bSimpleNumEmitter;
  inst.signalName = "p32a_num";
  inst.payloadNum = 10;
  let depth = 0;
  const fn = (v: any) => {
    const d = depth;
    depth += 1;
    cbHits += 1;
    cbReceived.push(encodeVal(v));
    inst.trace.push("enter:" + d + ":" + v);
    if (d === 0) {
      const innerRc = Number(m.node.emitSignal("p32a_num", 20));
      inst.trace.push("innerRc:" + innerRc);
    }
    inst.trace.push("exit:" + d + ":" + v);
    depth -= 1;
  };
  m.node.connect("p32a_num", fn as any, 0);
  m.cleanups.push(() => {
    try {
      m.node.disconnect("p32a_num", fn as any);
    } catch (_e) {}
  });
  return { instId: m.instId };
}

export function readN4Simple(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32bSimpleNumEmitter;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    emitRcs: inst.emitRcs.slice(),
    cbHits,
    cbPeerHits,
    received: cbReceived.slice(),
    trace: inst.trace.slice(),
    cbTrace: cbTrace.slice(),
  };
}

export function setupN4bMidCallbackDisconnect(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32bSimpleNumEmitter", "Node2D");
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const inst = m.inst as P32bSimpleNumEmitter;
  inst.signalName = "p32a_num";
  inst.payloadNum = 0;
  let disconnected = false;
  const fnA = (v: any) => {
    cbHits += 1;
    cbTrace.push("fnA:" + v);
    if (!disconnected) {
      disconnected = true;
      m.node.disconnect("p32a_num", fnA as any);
      cbTrace.push("disconnectedA");
    }
  };
  const fnB = (v: any) => {
    cbPeerHits += 1;
    cbTrace.push("fnB:" + v);
  };
  m.node.connect("p32a_num", fnA as any, 0);
  m.node.connect("p32a_num", fnB as any, 0);
  m.cleanups.push(() => {
    try {
      m.node.disconnect("p32a_num", fnA as any);
    } catch (_e) {}
    try {
      m.node.disconnect("p32a_num", fnB as any);
    } catch (_e) {}
  });
  return { instId: m.instId };
}

export function setupN4cListenerException(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32bSimpleNumEmitter", "Node2D");
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const inst = m.inst as P32bSimpleNumEmitter;
  inst.signalName = "p32a_num";
  inst.payloadNum = 3.25;
  const fnThrow = (v: any) => {
    cbHits += 1;
    inst.trace.push("fnThrow:" + v);
    throw new Error("P32B_NUM_LISTENER_BOOM");
  };
  const fnPeer = (v: any) => {
    cbPeerHits += 1;
    cbReceived.push(encodeVal(v));
    inst.trace.push("fnPeer:" + v);
  };
  m.node.connect("p32a_num", fnThrow as any, 0);
  m.node.connect("p32a_num", fnPeer as any, 0);
  m.cleanups.push(() => {
    try {
      m.node.disconnect("p32a_num", fnThrow as any);
    } catch (_e) {}
    try {
      m.node.disconnect("p32a_num", fnPeer as any);
    } catch (_e) {}
  });
  return { instId: m.instId };
}

// ---------------------------------------------------------------------------
// N5: Disposed receiver
// ---------------------------------------------------------------------------

export function setupN5aDisposedReceiver(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32bSimpleNumEmitter", "Node2D");
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const fn = () => {
    cbHits += 1;
  };
  m.node.connect("p32a_num", fn as any, 0);
  // Dispose the mounted instance's bound owner handle directly so _process hits a disposed receiver.
  m.inst.owner.free();
  return { instId: m.instId };
}

export function callN5aDirectAfterFree(): Record<string, any> {
  const detached = new Node2D();
  detached.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  let directHits = 0;
  detached.connect(
    "p32a_num",
    (() => {
      directHits += 1;
    }) as any,
    0
  );
  detached.free();
  let threw = false;
  let err: any = null;
  let rc: any = null;
  try {
    rc = Number(detached.emitSignal("p32a_num", 1));
  } catch (e: any) {
    threw = true;
    err = normalizeErr(e);
  }
  return { threw, err, rc, cbHits: cbHits + directHits };
}

// ---------------------------------------------------------------------------
// N6: Non-target arg types & single-eval (MUST fallback on BOTH OFF & ON)
// ---------------------------------------------------------------------------

export function runN6NonTargetArgs(): Record<string, any> {
  const n2 = new Node2D();
  n2.addUserSignal("p32b_any", [{ name: "v", type: 0 }] as any);
  n2.addUserSignal("p32b_two", [
    { name: "a", type: 3 },
    { name: "b", type: 3 },
  ] as any);
  n2.addUserSignal("p32b_over", [] as any);

  const gotAny: Array<Record<string, any>> = [];
  const fnAny = (v: any) => {
    gotAny.push(encodeVal(v));
  };
  n2.connect("p32b_any", fnAny as any, 0);

  const gotTwo: Array<Array<Record<string, any>>> = [];
  const fnTwo = (...args: any[]) => {
    gotTwo.push(args.map((x) => encodeVal(x)));
  };
  n2.connect("p32b_two", fnTwo as any, 0);

  let overHits = 0;
  const fnOver = () => {
    overHits += 1;
  };
  n2.connect("p32b_over", fnOver as any, 0);

  const runOne = (label: string, fn: () => any) => {
    const startLen = gotAny.length;
    let threw = false;
    let err: any = null;
    let rc: any = null;
    try {
      rc = Number(fn());
    } catch (e: any) {
      threw = true;
      err = normalizeErr(e);
    }
    return { label, threw, err, rc, received: gotAny.slice(startLen) };
  };

  const boolTrue = runOne("bool_true", () => n2.emitSignal("p32b_any", true as any));
  const boolFalse = runOne("bool_false", () => n2.emitSignal("p32b_any", false as any));
  const bigPos = runOne("bigint_pos", () => n2.emitSignal("p32b_any", BigInt(123) as any));
  const bigNeg = runOne("bigint_neg_over_safe", () =>
    n2.emitSignal("p32b_any", BigInt("-9007199254740993") as any)
  );

  // Boxed Number object (typeof === "object", NOT primitive number)
  const boxedNum = runOne("boxed_number", () => n2.emitSignal("p32b_any", new Number(7.25) as any));

  // Custom toGodotVariant encoder (must evaluate ONCE)
  let encCalls = 0;
  const customEnc = runOne("custom_encoder", () =>
    n2.emitSignal("p32b_any", {
      toGodotVariant() {
        encCalls += 1;
        return 42.5;
      },
    } as any)
  );

  // Plain object with valueOf() (NOT coerced to number by SDK, valueOf NOT invoked)
  let valOfCalls = 0;
  const plainValOf = runOne("plain_valueOf", () =>
    n2.emitSignal("p32b_any", {
      valueOf() {
        valOfCalls += 1;
        return 99.25;
      },
    } as any)
  );

  // Non-string signal name via custom encoder (single eval)
  let nameEncCalls = 0;
  const nonStrName = runOne("non_string_name_enc", () =>
    n2.emitSignal(
      {
        toGodotVariant() {
          nameEncCalls += 1;
          return "p32b_any";
        },
      } as any,
      5.5
    )
  );

  // 2-arg numeric custom signal
  const twoRc = Number(n2.emitSignal("p32b_two", 1.5, 2.5));

  // > GODOTTSX_TYPED_MAX_ARGS
  let overThrew = false;
  let overErr: any = null;
  let overRc: any = null;
  try {
    overRc = Number(n2.emitSignal("p32b_over", ...Array(16).fill(1)));
  } catch (e: any) {
    overThrew = true;
    overErr = normalizeErr(e);
  }

  n2.disconnect("p32b_any", fnAny as any);
  n2.disconnect("p32b_two", fnTwo as any);
  n2.disconnect("p32b_over", fnOver as any);
  n2.free();

  return {
    boolTrue,
    boolFalse,
    bigPos,
    bigNeg,
    boxedNum,
    customEnc: { ...customEnc, encCalls },
    plainValOf: { ...plainValOf, valOfCalls },
    nonStrName: { ...nonStrName, nameEncCalls },
    twoArg: { rc: twoRc, received: gotTwo },
    overMaxArgs: { threw: overThrew, err: overErr, rc: overRc, overHits },
  };
}

// ---------------------------------------------------------------------------
// N7: Overridable SDK call entries, accessors, receivers, and built-ins
//     Each subcase runs in its own isolated diag window from the host page.
// ---------------------------------------------------------------------------

function withNode2DNum(body: (n2: Node2D, getHits: () => number, getVals: () => any[]) => any): any {
  const n2 = new Node2D();
  n2.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  let hits = 0;
  const vals: any[] = [];
  const fn = (v: any) => {
    hits += 1;
    vals.push(encodeVal(v));
  };
  n2.connect("p32a_num", fn as any, 0);
  try {
    return body(n2, () => hits, () => vals.slice());
  } finally {
    try {
      n2.disconnect("p32a_num", fn as any);
    } catch (_e) {}
    try {
      n2.free();
    } catch (_e) {}
  }
}

export function runN7Subcase(subName: string): Record<string, any> {
  if (subName === "own_emitSignal_replace") {
    return withNode2DNum((n2, getHits) => {
      let calls = 0;
      let seenArgs: any[] = [];
      (n2 as any).emitSignal = function (...args: any[]) {
        calls += 1;
        seenArgs = args.map((x) => encodeVal(x));
        return 701;
      };
      const rc = Number(n2.emitSignal("p32a_num", 11));
      delete (n2 as any).emitSignal;
      return { rc, calls, seenArgs, cbHits: getHits() };
    });
  }

  if (subName === "proto_emitSignal_replace") {
    return withNode2DNum((n2, getHits) => {
      const { holder, desc } = findProtoHolder(n2, "emitSignal");
      let calls = 0;
      try {
        Object.defineProperty(holder, "emitSignal", {
          configurable: true,
          writable: true,
          value: function () {
            calls += 1;
            return 702;
          },
        });
        const rc = Number(n2.emitSignal("p32a_num", 12));
        return { rc, calls, cbHits: getHits() };
      } finally {
        Object.defineProperty(holder, "emitSignal", desc);
      }
    });
  }

  if (subName === "own_emitSignal_throwing_getter") {
    return withNode2DNum((n2, getHits) => {
      let getterHits = 0;
      Object.defineProperty(n2, "emitSignal", {
        configurable: true,
        get() {
          getterHits += 1;
          throw new Error("P32B_EMIT_GETTER_BOOM");
        },
      });
      let threw = false;
      let err: any = null;
      try {
        n2.emitSignal("p32a_num", 13);
      } catch (e: any) {
        threw = true;
        err = normalizeErr(e);
      } finally {
        delete (n2 as any).emitSignal;
      }
      return { threw, err, getterHits, cbHits: getHits() };
    });
  }

  if (subName === "own_callDirectTypedMethod_replace") {
    return withNode2DNum((n2, getHits) => {
      let calls = 0;
      let seenName = "";
      let seenMethodId = -1;
      let seenArgs: any[] = [];
      (n2 as any).callDirectTypedMethod = function (name: string, mid: number, args: any[]) {
        calls += 1;
        seenName = String(name);
        seenMethodId = Number(mid);
        seenArgs = (args || []).map((x) => encodeVal(x));
        return 801;
      };
      const rc = Number(n2.emitSignal("p32a_num", 21));
      delete (n2 as any).callDirectTypedMethod;
      return { rc, calls, seenName, seenMethodId, seenArgs, cbHits: getHits() };
    });
  }

  if (subName === "own_callDirectTypedMethod_throwing_getter") {
    return withNode2DNum((n2, getHits) => {
      let getterHits = 0;
      Object.defineProperty(n2, "callDirectTypedMethod", {
        configurable: true,
        get() {
          getterHits += 1;
          throw new Error("P32B_CDTM_GETTER_BOOM");
        },
      });
      let threw = false;
      let err: any = null;
      try {
        n2.emitSignal("p32a_num", 22);
      } catch (e: any) {
        threw = true;
        err = normalizeErr(e);
      } finally {
        delete (n2 as any).callDirectTypedMethod;
      }
      return { threw, err, getterHits, cbHits: getHits() };
    });
  }

  if (subName === "proto_callDirectTypedMethod_replace") {
    return withNode2DNum((n2, getHits) => {
      const desc = Object.getOwnPropertyDescriptor(
        TypedGodotObject.prototype,
        "callDirectTypedMethod"
      )!;
      let calls = 0;
      try {
        Object.defineProperty(TypedGodotObject.prototype, "callDirectTypedMethod", {
          configurable: true,
          writable: true,
          value: function () {
            calls += 1;
            return 802;
          },
        });
        const rc = Number(n2.emitSignal("p32a_num", 23));
        return { rc, calls, cbHits: getHits() };
      } finally {
        Object.defineProperty(TypedGodotObject.prototype, "callDirectTypedMethod", desc);
      }
    });
  }

  if (subName === "own_getDirectNativeObject_replace") {
    return withNode2DNum((n2, getHits) => {
      let calls = 0;
      let fakeEmitCalls = 0;
      (n2 as any).getDirectNativeObject = function () {
        calls += 1;
        return {
          emitSignal(_sig: string, _num: number) {
            fakeEmitCalls += 1;
            return 803;
          },
        };
      };
      const rc = Number(n2.emitSignal("p32a_num", 24));
      delete (n2 as any).getDirectNativeObject;
      return { rc, calls, fakeEmitCalls, cbHits: getHits() };
    });
  }

  if (subName === "own_getDirectNativeObject_throwing_getter") {
    return withNode2DNum((n2, getHits) => {
      let getterHits = 0;
      Object.defineProperty(n2, "getDirectNativeObject", {
        configurable: true,
        get() {
          getterHits += 1;
          throw new Error("P32B_GDNO_GETTER_BOOM");
        },
      });
      let threw = false;
      let err: any = null;
      try {
        n2.emitSignal("p32a_num", 25);
      } catch (e: any) {
        threw = true;
        err = normalizeErr(e);
      } finally {
        delete (n2 as any).getDirectNativeObject;
      }
      return { threw, err, getterHits, cbHits: getHits() };
    });
  }

  if (subName === "proto_getDirectNativeObject_replace") {
    return withNode2DNum((n2, getHits) => {
      const desc = Object.getOwnPropertyDescriptor(
        TypedGodotObject.prototype,
        "getDirectNativeObject"
      )!;
      let calls = 0;
      try {
        Object.defineProperty(TypedGodotObject.prototype, "getDirectNativeObject", {
          configurable: true,
          writable: true,
          value: function () {
            calls += 1;
            return {
              emitSignal() {
                return 804;
              },
            };
          },
        });
        const rc = Number(n2.emitSignal("p32a_num", 26));
        return { rc, calls, cbHits: getHits() };
      } finally {
        Object.defineProperty(TypedGodotObject.prototype, "getDirectNativeObject", desc);
      }
    });
  }

  if (subName === "own_nativeObject_throwing_getter") {
    return withNode2DNum((n2, getHits) => {
      let getterHits = 0;
      Object.defineProperty(n2, "nativeObject", {
        configurable: true,
        get() {
          getterHits += 1;
          throw new Error("P32B_NATIVE_GETTER_BOOM");
        },
      });
      let threw = false;
      let err: any = null;
      try {
        n2.emitSignal("p32a_num", 27);
      } catch (e: any) {
        threw = true;
        err = normalizeErr(e);
      } finally {
        delete (n2 as any).nativeObject;
      }
      return { threw, err, getterHits, cbHits: getHits() };
    });
  }

  if (subName === "own_callById_replace") {
    return withNode2DNum((n2, getHits) => {
      let calls = 0;
      let seenArgs: any[] = [];
      (n2 as any).__godottsxCallById = function (...args: any[]) {
        calls += 1;
        seenArgs = args.map((x) => encodeVal(x));
        return 805;
      };
      const rc = Number(n2.emitSignal("p32a_num", 31));
      delete (n2 as any).__godottsxCallById;
      return { rc, calls, seenArgs, cbHits: getHits() };
    });
  }

  if (subName === "own_callById_throwing_getter") {
    return withNode2DNum((n2, getHits) => {
      let getterHits = 0;
      Object.defineProperty(n2, "__godottsxCallById", {
        configurable: true,
        get() {
          getterHits += 1;
          throw new Error("P32B_CALLBYID_GETTER_BOOM");
        },
      });
      let threw = false;
      let err: any = null;
      try {
        n2.emitSignal("p32a_num", 32);
      } catch (e: any) {
        threw = true;
        err = normalizeErr(e);
      } finally {
        delete (n2 as any).__godottsxCallById;
      }
      return { threw, err, getterHits, cbHits: getHits() };
    });
  }

  if (subName === "proto_callById_replace") {
    return withNode2DNum((n2, getHits) => {
      const { holder, desc } = findProtoHolder(n2, "__godottsxCallById");
      let calls = 0;
      try {
        Object.defineProperty(holder, "__godottsxCallById", {
          configurable: true,
          writable: true,
          value: function () {
            calls += 1;
            return 806;
          },
        });
        const rc = Number(n2.emitSignal("p32a_num", 33));
        return { rc, calls, cbHits: getHits() };
      } finally {
        Object.defineProperty(holder, "__godottsxCallById", desc);
      }
    });
  }

  if (subName === "proxy_receiver") {
    return withNode2DNum((n2, getHits, getVals) => {
      const trapProps: string[] = [];
      const proxy = new Proxy(n2 as any, {
        get(target, prop, receiver) {
          trapProps.push(String(prop));
          const val = Reflect.get(target, prop, target);
          return typeof val === "function" ? val : val;
        },
      });
      const rc = Number(proxy.emitSignal("p32a_num", 41));
      return { rc, trapProps, cbHits: getHits(), received: getVals() };
    });
  }

  if (subName === "proxy_in_proto_chain") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origProto = Object.getPrototypeOf(n2);
      const trapProps: string[] = [];
      const proxyProto = new Proxy(origProto, {
        get(target, prop, receiver) {
          trapProps.push(String(prop));
          return Reflect.get(target, prop, receiver);
        },
      });
      Object.setPrototypeOf(n2, proxyProto);
      try {
        const rc = Number(n2.emitSignal("p32a_num", 42));
        return { rc, trapProps, cbHits: getHits(), received: getVals() };
      } finally {
        Object.setPrototypeOf(n2, origProto);
      }
    });
  }

  if (subName === "non_direct_wrapper_receiver") {
    return withNode2DNum((n2, getHits, getVals) => {
      let nativeGetterHits = 0;
      const wrapper: any = Object.create(Node2D.prototype);
      Object.defineProperty(wrapper, "nativeObject", {
        configurable: true,
        get() {
          nativeGetterHits += 1;
          return n2;
        },
      });
      const rc = Number(wrapper.emitSignal("p32a_num", 43));
      return { rc, nativeGetterHits, cbHits: getHits(), received: getVals() };
    });
  }

  if (subName === "array_map_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origMap = Array.prototype.map;
      let mapCalls = 0;
      try {
        (Array.prototype as any).map = function (this: any, fn: any, thisArg?: any) {
          mapCalls += 1;
          return origMap.call(this, fn, thisArg);
        };
        const rc = Number(n2.emitSignal("p32a_num", 51));
        return { rc, mapCalls, cbHits: getHits(), received: getVals() };
      } finally {
        Array.prototype.map = origMap;
      }
    });
  }

  if (subName === "array_iterator_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origIter = Array.prototype[Symbol.iterator];
      let iterCalls = 0;
      try {
        (Array.prototype as any)[Symbol.iterator] = function (this: any) {
          iterCalls += 1;
          return origIter.call(this);
        };
        const rc = Number(n2.emitSignal("p32a_num", 52));
        return { rc, iterCalls, cbHits: getHits(), received: getVals() };
      } finally {
        Array.prototype[Symbol.iterator] = origIter;
      }
    });
  }

  if (
    subName === "array_iterator_next_throw" ||
    subName === "array_iterator_next_getter" ||
    subName === "array_iterator_next_forward"
  ) {
    return withNode2DNum((n2, getHits, getVals) => {
      const holder = Object.getPrototypeOf([][Symbol.iterator]());
      const origDesc = Object.getOwnPropertyDescriptor(holder, "next")!;
      const fault = new Error("P32B_ARRAY_ITER_NEXT_" + subName.toUpperCase());
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      const hook = function (this: any) {
        calls += 1;
        if (subName === "array_iterator_next_forward") {
          return origDesc.value.call(this);
        }
        throw fault;
      };
      Object.defineProperty(
        holder,
        "next",
        subName === "array_iterator_next_getter"
          ? { configurable: true, get: hook }
          : { configurable: true, writable: true, value: hook }
      );
      try {
        rc = Number(n2.emitSignal("p32a_num", 57));
      } catch (e: any) {
        caught = e;
      } finally {
        Object.defineProperty(holder, "next", origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "array_iterator_next_deleted") {
    return withNode2DNum((n2, getHits, getVals) => {
      const holder = Object.getPrototypeOf([][Symbol.iterator]());
      const iterProto = Object.getPrototypeOf(holder);
      const origDesc = Object.getOwnPropertyDescriptor(holder, "next")!;
      const hadIterNext = Object.prototype.hasOwnProperty.call(iterProto, "next");
      const prevIterDesc = hadIterNext ? Object.getOwnPropertyDescriptor(iterProto, "next") : undefined;
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      delete holder.next;
      Object.defineProperty(iterProto, "next", {
        configurable: true,
        writable: true,
        value: function (this: any) {
          calls += 1;
          return origDesc.value.call(this);
        },
      });
      try {
        rc = Number(n2.emitSignal("p32a_num", 58));
      } catch (e: any) {
        caught = e;
      } finally {
        Object.defineProperty(holder, "next", origDesc);
        if (hadIterNext && prevIterDesc) {
          Object.defineProperty(iterProto, "next", prevIterDesc);
        } else {
          delete iterProto.next;
        }
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: false,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "array_constructor_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origDesc = Object.getOwnPropertyDescriptor(Array.prototype, "constructor")!;
      const fault = new Error("P32B_ARRAY_CTOR_GETTER");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      Object.defineProperty(Array.prototype, "constructor", {
        configurable: true,
        get() {
          calls += 1;
          throw fault;
        },
      });
      try {
        rc = Number(n2.emitSignal("p32a_num", 58.25));
      } catch (e: any) {
        caught = e;
      } finally {
        Object.defineProperty(Array.prototype, "constructor", origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "array_species_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origDesc = Object.getOwnPropertyDescriptor(Array, Symbol.species)!;
      const fault = new Error("P32B_ARRAY_SPECIES_GETTER");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      Object.defineProperty(Array, Symbol.species, {
        configurable: true,
        get() {
          calls += 1;
          throw fault;
        },
      });
      try {
        rc = Number(n2.emitSignal("p32a_num", 58.5));
      } catch (e: any) {
        caught = e;
      } finally {
        Object.defineProperty(Array, Symbol.species, origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "array_constructor_data_species_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origDesc = Object.getOwnPropertyDescriptor(Array.prototype, "constructor")!;
      const fault = new Error("P32B_ARRAY_CTOR_CUSTOM_SPECIES");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      const customCtor: any = function CustomArray() {};
      Object.defineProperty(customCtor, Symbol.species, {
        configurable: true,
        get() {
          calls += 1;
          throw fault;
        },
      });
      Object.defineProperty(Array.prototype, "constructor", {
        configurable: true,
        writable: true,
        value: customCtor,
      });
      try {
        rc = Number(n2.emitSignal("p32a_num", 59));
      } catch (e: any) {
        caught = e;
      } finally {
        Object.defineProperty(Array.prototype, "constructor", origDesc);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "typed_godot_object_hasInstance_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const hadOwn = Object.prototype.hasOwnProperty.call(TypedGodotObject, Symbol.hasInstance);
      const prevDesc = hadOwn
        ? Object.getOwnPropertyDescriptor(TypedGodotObject, Symbol.hasInstance)
        : undefined;
      let hasInstCalls = 0;
      const seenTypes: string[] = [];
      try {
        Object.defineProperty(TypedGodotObject, Symbol.hasInstance, {
          configurable: true,
          value: function (val: any) {
            hasInstCalls += 1;
            seenTypes.push(typeof val);
            return false;
          },
        });
        const rc = Number(n2.emitSignal("p32a_num", 53));
        return { rc, hasInstCalls, seenTypes, cbHits: getHits(), received: getVals() };
      } finally {
        if (hadOwn && prevDesc) {
          Object.defineProperty(TypedGodotObject, Symbol.hasInstance, prevDesc);
        } else {
          delete (TypedGodotObject as any)[Symbol.hasInstance];
        }
      }
    });
  }

  if (subName === "vector2_hasInstance_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const hadOwn = Object.prototype.hasOwnProperty.call(Vector2, Symbol.hasInstance);
      const prevDesc = hadOwn ? Object.getOwnPropertyDescriptor(Vector2, Symbol.hasInstance) : undefined;
      let hasInstCalls = 0;
      const seenTypes: string[] = [];
      try {
        Object.defineProperty(Vector2, Symbol.hasInstance, {
          configurable: true,
          value: function (val: any) {
            hasInstCalls += 1;
            seenTypes.push(typeof val);
            return false;
          },
        });
        const rc = Number(n2.emitSignal("p32a_num", 54));
        return { rc, hasInstCalls, seenTypes, cbHits: getHits(), received: getVals() };
      } finally {
        if (hadOwn && prevDesc) {
          Object.defineProperty(Vector2, Symbol.hasInstance, prevDesc);
        } else {
          delete (Vector2 as any)[Symbol.hasInstance];
        }
      }
    });
  }

  if (subName === "vector3_hasInstance_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const hadOwn = Object.prototype.hasOwnProperty.call(Vector3, Symbol.hasInstance);
      const prevDesc = hadOwn ? Object.getOwnPropertyDescriptor(Vector3, Symbol.hasInstance) : undefined;
      const fault = new Error("P32B_VEC3_HAS_INSTANCE");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      Object.defineProperty(Vector3, Symbol.hasInstance, {
        configurable: true,
        value: function () {
          calls += 1;
          throw fault;
        },
      });
      try {
        rc = Number(n2.emitSignal("p32a_num", 55));
      } catch (e: any) {
        caught = e;
      } finally {
        if (hadOwn && prevDesc) {
          Object.defineProperty(Vector3, Symbol.hasInstance, prevDesc);
        } else {
          delete (Vector3 as any)[Symbol.hasInstance];
        }
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "color_hasInstance_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const hadOwn = Object.prototype.hasOwnProperty.call(Color, Symbol.hasInstance);
      const prevDesc = hadOwn ? Object.getOwnPropertyDescriptor(Color, Symbol.hasInstance) : undefined;
      let calls = 0;
      const seenTypes: string[] = [];
      try {
        Object.defineProperty(Color, Symbol.hasInstance, {
          configurable: true,
          value: function (val: any) {
            calls += 1;
            seenTypes.push(typeof val);
            return false;
          },
        });
        const rc = Number(n2.emitSignal("p32a_num", 60));
        return { rc, calls, seenTypes, cbHits: getHits(), received: getVals() };
      } finally {
        if (hadOwn && prevDesc) {
          Object.defineProperty(Color, Symbol.hasInstance, prevDesc);
        } else {
          delete (Color as any)[Symbol.hasInstance];
        }
      }
    });
  }

  if (subName === "ctor_proto_chain_override") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origProto = Object.getPrototypeOf(Vector2);
      const fault = new Error("P32B_CTOR_PROTO_CHAIN");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      const customFnProto = Object.create(origProto);
      Object.defineProperty(customFnProto, Symbol.hasInstance, {
        configurable: true,
        value: function () {
          calls += 1;
          throw fault;
        },
      });
      Object.setPrototypeOf(Vector2, customFnProto);
      try {
        rc = Number(n2.emitSignal("p32a_num", 60.25));
      } catch (e: any) {
        caught = e;
      } finally {
        Object.setPrototypeOf(Vector2, origProto);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "typed_godot_object_proto_reparent") {
    return withNode2DNum((n2, getHits, getVals) => {
      const origNativeProto = Object.getPrototypeOf(TypedGodotObject.prototype);
      const fault = new Error("P32B_REPARENT_CALLBYID");
      let calls = 0;
      let caught: any = null;
      let rc: any = null;
      const customNativeProto = Object.create(origNativeProto);
      Object.defineProperty(customNativeProto, "__godottsxCallById", {
        configurable: true,
        get() {
          calls += 1;
          throw fault;
        },
      });
      Object.setPrototypeOf(TypedGodotObject.prototype, customNativeProto);
      try {
        rc = Number(n2.emitSignal("p32a_num", 60.5));
      } catch (e: any) {
        caught = e;
      } finally {
        Object.setPrototypeOf(TypedGodotObject.prototype, origNativeProto);
      }
      return {
        rc,
        calls,
        threw: caught !== null,
        sameError: caught === fault,
        err: caught !== null ? normalizeErr(caught) : null,
        cbHits: getHits(),
        received: getVals(),
      };
    });
  }

  if (subName === "post_restore_recovery_emit") {
    return withNode2DNum((n2, getHits, getVals) => {
      const rc = Number(n2.emitSignal("p32a_num", 66.5));
      return { rc, cbHits: getHits(), received: getVals() };
    });
  }

  throw new Error("Unknown N7 subcase: " + subName);
}

// ---------------------------------------------------------------------------
// N7b: Post-init re-invocation of registerMathPrototypes & installDirectClassPrototypes
//      Run in isolated fresh VMs to prove repeat init calls never adopt script objects
//      as originals and conservatively fall back to OFF.
// ---------------------------------------------------------------------------

export function runN7bRepeatRegisterMathPrototypes(): Record<string, any> {
  return withNode2DNum((n2, getHits, getVals) => {
    const ns = g.__godottsxTypedGodot;
    const hadOwn = Object.prototype.hasOwnProperty.call(Vector2, Symbol.hasInstance);
    const prevDesc = hadOwn ? Object.getOwnPropertyDescriptor(Vector2, Symbol.hasInstance) : undefined;
    const fault = new Error("P32B_REPEAT_MATH_VEC2");
    let calls = 0;
    let caught: any = null;
    let rc1: any = null;
    let rc2: any = null;
    Object.defineProperty(Vector2, Symbol.hasInstance, {
      configurable: true,
      value: function () {
        calls += 1;
        throw fault;
      },
    });
    const fakeV2Proto = { constructor: function FakeVec2() {} };
    const fakeV3Proto = { constructor: function FakeVec3() {} };
    const fakeColorProto = { constructor: function FakeColor() {} };
    try {
      ns.registerMathPrototypes(fakeV2Proto, fakeV3Proto, fakeColorProto);
      try {
        rc1 = Number(n2.emitSignal("p32a_num", 61));
      } catch (e: any) {
        caught = e;
      }
    } finally {
      if (hadOwn && prevDesc) {
        Object.defineProperty(Vector2, Symbol.hasInstance, prevDesc);
      } else {
        delete (Vector2 as any)[Symbol.hasInstance];
      }
    }
    const hitsAfterFirst = getHits();
    const valsAfterFirst = getVals();
    rc2 = Number(n2.emitSignal("p32a_num", 62));
    return {
      rc1,
      calls,
      threw: caught !== null,
      sameError: caught === fault,
      err: caught !== null ? normalizeErr(caught) : null,
      cbHitsAfterFirst: hitsAfterFirst,
      receivedAfterFirst: valsAfterFirst,
      rc2,
      cbHitsTotal: getHits(),
      receivedTotal: getVals(),
    };
  });
}

export function runN7bRepeatInstallDirectClassPrototypes(): Record<string, any> {
  return withNode2DNum((n2, getHits, getVals) => {
    const ns = g.__godottsxTypedGodot;
    const fault = new Error("P32B_REPEAT_INSTALL_EMIT");
    let calls = 0;
    class FakeObject extends TypedGodotObject {
      emitSignal() {
        calls += 1;
        throw fault;
      }
    }
    const installed = ns.installDirectClassPrototypes(
      (cid: number) => (cid === 1000 ? FakeObject : null),
      TypedGodotObject.prototype
    );
    let caught: any = null;
    let rc: any = null;
    try {
      rc = Number(n2.emitSignal("p32a_num", 63));
    } catch (e: any) {
      caught = e;
    }
    return {
      installed,
      rc,
      calls,
      threw: caught !== null,
      sameError: caught === fault,
      err: caught !== null ? normalizeErr(caught) : null,
      cbHits: getHits(),
      received: getVals(),
    };
  });
}

// ---------------------------------------------------------------------------
// N8: Control verification (existing 0-arg, null, and direct-object fast paths)
// ---------------------------------------------------------------------------

export function runN8ExistingFastPathControls(): Record<string, any> {
  const timer = new Timer();
  const sigTimer = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  let timerHits = 0;
  const cbTimer = registerTypedSignalCallback(() => {
    timerHits += 1;
  });
  timer.connectTimeout(cbTimer);
  const rcTimer = Number(timer.emitSignal("timeout"));
  try {
    (timer.toNativeTypedObject() as any).disconnectSignal(sigTimer, cbTimer);
  } catch (_e) {}
  unregisterTypedSignalCallback(cbTimer);
  timer.free();

  const area = new Area3D();
  const body = new Node3D();
  body.name = "P32bCtrlBody";
  const expectedBodyId = String(body.getInstanceId());
  const sigArea = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
  const seenArea: string[] = [];
  const cbArea = registerTypedSignalCallback((arg: any) => {
    seenArea.push(arg ? String(arg.getInstanceId()) : "null");
  });
  area.connectBodyEntered(cbArea);
  const rcNull = Number(area.emitSignal("body_entered", null as any));
  const rcObj = Number(area.emitSignal("body_entered", body as any));
  try {
    (area.toNativeTypedObject() as any).disconnectSignal(sigArea, cbArea);
  } catch (_e) {}
  unregisterTypedSignalCallback(cbArea);
  body.free();
  area.free();

  return {
    rcTimer,
    timerHits,
    rcNull,
    rcObj,
    expectedBodyId,
    seenArea,
  };
}
"""

N7_SUBCASES = (
    "own_emitSignal_replace",
    "proto_emitSignal_replace",
    "own_emitSignal_throwing_getter",
    "own_callDirectTypedMethod_replace",
    "own_callDirectTypedMethod_throwing_getter",
    "proto_callDirectTypedMethod_replace",
    "own_getDirectNativeObject_replace",
    "own_getDirectNativeObject_throwing_getter",
    "proto_getDirectNativeObject_replace",
    "own_nativeObject_throwing_getter",
    "own_callById_replace",
    "own_callById_throwing_getter",
    "proto_callById_replace",
    "proxy_receiver",
    "proxy_in_proto_chain",
    "non_direct_wrapper_receiver",
    "array_map_override",
    "array_iterator_override",
    "array_iterator_next_throw",
    "array_iterator_next_getter",
    "array_iterator_next_forward",
    "array_iterator_next_deleted",
    "array_constructor_override",
    "array_constructor_data_species_override",
    "array_species_override",
    "typed_godot_object_hasInstance_override",
    "vector2_hasInstance_override",
    "vector3_hasInstance_override",
    "color_hasInstance_override",
    "ctor_proto_chain_override",
    "typed_godot_object_proto_reparent",
    "post_restore_recovery_emit",
)


def run_browser_session(page, base: str, pack_mode: str, diag_mode: bool) -> dict:
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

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

    result = page.evaluate(
        """async ({ packMode, diagMode, n7Subcases }) => {
            const { MiniGameDualHotUpdateVm } = globalThis.__godottsxHotUpdateClient;
            const load = async (suffix) => {
                const r = await fetch(`/__suite/p32b.${suffix}`);
                if (!r.ok) throw new Error("fetch " + suffix + " -> " + r.status);
                return new Uint8Array(await r.arrayBuffer());
            };
            const vm = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
            if (!vm.isColocated()) {
                throw new Error("NOT_COLOCATED_VM: fixture did not instantiate colocated dual VM");
            }
            const exp = vm.exports;
            const mod = globalThis.__godottsxGodotWasmModule || globalThis.__godottsxGodotModule;
            const rawExp = (mod && mod.__godottsxStaticWasmExports) || exp;
            const dec = new TextDecoder("utf-8");
            const readCStr = (ptr) => {
                if (!ptr) return "";
                const u8 = new Uint8Array((rawExp.memory || exp.memory).buffer);
                let end = ptr >>> 0;
                while (end < u8.length && u8[end] !== 0) end++;
                return dec.decode(u8.subarray(ptr >>> 0, end));
            };
            const readLastError = () => {
                const fn = rawExp.jb_hu_get_last_error || exp.jb_hu_get_last_error;
                return typeof fn === "function" ? readCStr(fn()) : "";
            };
            const diagCtrl = rawExp.jb_hu_p3_diag_control || rawExp._jb_hu_p3_diag_control;
            const diagJson = rawExp.jb_hu_p3_diag_json || rawExp._jb_hu_p3_diag_json;
            const hasDiagCtrl = typeof diagCtrl === "function";
            const hasDiagJson = typeof diagJson === "function";
            const hasAnyDiag = hasDiagCtrl || hasDiagJson;
            const hasDiag = hasDiagCtrl && hasDiagJson;
            if (diagMode && !hasDiag) {
                throw new Error("DIAG_EXPORTS_MISSING: --diag-mode requested on non-diag fixture");
            }
            if (!diagMode && hasAnyDiag) {
                throw new Error("UNEXPECTED_DIAG_EXPORTS: release mode refuses instrumented diag fixture (pass --diag-mode for diag fixtures)");
            }
            const pickDiag = (raw) => {
                if (!raw) return null;
                return {
                    moduleExportCalls: raw.moduleExportCalls,
                    instanceTickCalls: raw.instanceTickCalls,
                    instanceTickRequestedTicks: raw.instanceTickRequestedTicks,
                    instanceTickTvmDirectTicks: raw.instanceTickTvmDirectTicks,
                    instanceTickQjsTicks: raw.instanceTickQjsTicks,
                    instanceTickGuardFallbacks: raw.instanceTickGuardFallbacks,
                    instanceTickQjsExceptions: raw.instanceTickQjsExceptions,
                    directLifecycleTicks: raw.directLifecycleTicks,
                    tvmGdCall1Num: raw.tvmGdCall1Num,
                    qjsFastEmitSignal: raw.qjsFastEmitSignal,
                    qjsFastEmitSignalFallback: raw.qjsFastEmitSignalFallback,
                    qjsTypedMethodCall: raw.qjsTypedMethodCall,
                    qjsSignalDispatch: raw.qjsSignalDispatch,
                    qjsFastPropGet: raw.qjsFastPropGet,
                    qjsFastPropSet: raw.qjsFastPropSet,
                    qjsTypedPropGet: raw.qjsTypedPropGet,
                    qjsTypedPropSet: raw.qjsTypedPropSet,
                };
            };
            const pickCleanupDiag = (raw) => {
                if (!raw) return null;
                return {
                    colocatedSignalHandlerCount: raw.colocatedSignalHandlerCount,
                    sdkSignalCallbackIds: raw.sdkSignalCallbackIds,
                    sdkSignalTrackedCallbackCount: raw.sdkSignalTrackedCallbackCount,
                    sdkSignalTrackedConnCount: raw.sdkSignalTrackedConnCount,
                    sdkSignalTrackedObjectCount: raw.sdkSignalTrackedObjectCount,
                    sdkSignalCachedNumFnCount: raw.sdkSignalCachedNumFnCount,
                    sdkSignalCachedStrFnCount: raw.sdkSignalCachedStrFnCount,
                    sdkSignalHostConnCount: raw.sdkSignalHostConnCount,
                    sdkSignalHostObjectCount: raw.sdkSignalHostObjectCount,
                    sdkSignalPendingHostCleanupCount: raw.sdkSignalPendingHostCleanupCount,
                    sdkSignalResidualHostConnCount: raw.sdkSignalResidualHostConnCount,
                    sdkSignalCallableLiveCount: raw.sdkSignalCallableLiveCount,
                    sdkSignalCleanupFailureCount: raw.sdkSignalCleanupFailureCount,
                };
            };
            const diagBegin = () => {
                if (!diagMode) return;
                diagCtrl(3);
                diagCtrl(1);
            };
            const diagEnd = () => {
                if (!diagMode) return null;
                diagCtrl(0);
                const raw = JSON.parse(readCStr(diagJson()));
                return pickDiag(raw);
            };
            const diagSnapshotCleanup = () => {
                if (!diagMode) return null;
                const gcFn = rawExp.jb_hu_run_gc || exp.jb_hu_run_gc;
                if (typeof gcFn === "function") gcFn();
                const raw = JSON.parse(readCStr(diagJson()));
                return pickCleanupDiag(raw);
            };

            const key = await load("key");
            const singleBuf = packMode === "single" ? await load("single.jse") : null;
            const vendorBuf = packMode === "split" ? await load("vendor.jse") : null;
            const logicBuf = packMode === "split" ? await load("logic.jse") : null;

            const MOD = "scripts/ts/01_numeric_emit.js";
            const call = (fn, args = []) => vm.callModuleExport(MOD, fn, args);

            let vendorLoaded = false;
            const loadGeneration = () => {
                if (packMode === "single") {
                    vm.loadJseBundle(singleBuf);
                } else {
                    if (!vendorLoaded) {
                        vm.loadVendorJseBundle(vendorBuf);
                        vendorLoaded = true;
                    }
                    vm.loadJseBundle(logicBuf);
                }
            };

            try {
                vm.setMasterKey(key);
                loadGeneration();
                const cases = {};

                // N1: Core mounted p32a_num no-listener & with-listener
                for (const withL of [false, true]) {
                    const { instId } = call("setupN1CustomNum", [withL]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc3 = exp.jb_hu_tick_instance_n(instId, 0.25, 3);
                        const d = diagEnd();
                        cases[withL ? "N1_custom_num_with_listener" : "N1_custom_num_no_listener"] = {
                            rc1,
                            rc3,
                            ...call("readN1CustomNum"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // N2: Numeric matrix (16 ticks)
                {
                    const { instId, count } = call("setupN2NumericMatrix");
                    try {
                        diagBegin();
                        const rc = exp.jb_hu_tick_instance_n(instId, 0.25, count);
                        const d = diagEnd();
                        cases.N2_numeric_matrix = {
                            tickRc: rc,
                            ...call("readN2NumericMatrix"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // N3: Dynamic & nonexistent signal name
                {
                    diagBegin();
                    const res = call("runN3DynamicAndNonexistent");
                    const d = diagEnd();
                    cases.N3_dynamic_and_nonexistent = { ...res, diag: d };
                }

                // N4a: Reentrancy
                {
                    const { instId } = call("setupN4aReentrancy");
                    try {
                        diagBegin();
                        const rc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        cases.N4a_reentrancy = { tickRc: rc, ...call("readN4Simple"), diag: d };
                    } finally {
                        call("teardownActive");
                    }
                }

                // N4b: Mid-callback disconnect
                {
                    const { instId } = call("setupN4bMidCallbackDisconnect");
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 1.5, 1);
                        const rc2 = exp.jb_hu_tick_instance_n(instId, 2.5, 1);
                        const d = diagEnd();
                        cases.N4b_mid_callback_disconnect = {
                            rc1,
                            rc2,
                            ...call("readN4Simple"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // N4c: Listener exception + peer survival
                {
                    const { instId } = call("setupN4cListenerException");
                    try {
                        diagBegin();
                        const rc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        const lastError = readLastError();
                        cases.N4c_listener_exception = {
                            tickRc: rc,
                            lastError,
                            ...call("readN4Simple"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // N5a: Disposed receiver
                {
                    const { instId } = call("setupN5aDisposedReceiver");
                    try {
                        diagBegin();
                        const tickRc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        const tickLastError = readLastError();
                        const directRes = call("callN5aDirectAfterFree");
                        cases.N5a_disposed_receiver = {
                            tickRc,
                            tickLastError,
                            directRes,
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // N6: Non-target arg types & single-eval
                {
                    diagBegin();
                    const res = call("runN6NonTargetArgs");
                    const d = diagEnd();
                    cases.N6_non_target_args = { ...res, diag: d };
                }

                // N7: Overridable SDK call entries, accessors, receivers, built-ins
                //     Each subcase also verifies post-restore fast-path re-hit in its own diag window.
                for (const subName of n7Subcases) {
                    diagBegin();
                    const res = call("runN7Subcase", [subName]);
                    const d = diagEnd();
                    cases["N7_" + subName] = { ...res, diag: d };
                    if (subName !== "post_restore_recovery_emit") {
                        diagBegin();
                        const rec = call("runN7Subcase", ["post_restore_recovery_emit"]);
                        const recDiag = diagEnd();
                        cases["N7_" + subName + "__recovery"] = { ...rec, diag: recDiag };
                    }
                }

                // N8: Existing 0-arg, null, and direct-object fast-path controls
                {
                    diagBegin();
                    const res = call("runN8ExistingFastPathControls");
                    const d = diagEnd();
                    cases.N8_existing_fast_path_controls = { ...res, diag: d };
                }

                // N5b: Same-VM hot-reload rebinding (generation 2)
                {
                    call("teardownActive");
                    loadGeneration();
                    const { instId } = call("setupN1CustomNum", [true]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc3 = exp.jb_hu_tick_instance_n(instId, 0.25, 3);
                        const d = diagEnd();
                        cases.N5b_hot_reload_rebind = {
                            rc1,
                            rc3,
                            ...call("readN1CustomNum"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                const cleanupDiagPrimary = diagSnapshotCleanup();
                const colocated = vm.isColocated();
                const colocatedCapabilities = vm.getColocatedCapabilities();
                try {
                    call("teardownActive");
                } catch (_e) {}
                vm.dispose();

                // N7b: Isolated fresh VMs for post-init repeat calls to registerMathPrototypes
                //      and installDirectClassPrototypes (must never adopt script objects as originals).
                const runFreshVmCase = async (exportFnName) => {
                    const vmIso = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
                    try {
                        vmIso.setMasterKey(key);
                        if (packMode === "single") {
                            vmIso.loadJseBundle(singleBuf);
                        } else {
                            vmIso.loadVendorJseBundle(vendorBuf);
                            vmIso.loadJseBundle(logicBuf);
                        }
                        diagBegin();
                        const r = vmIso.callModuleExport(MOD, exportFnName, []);
                        const d = diagEnd();
                        const cdiag = diagSnapshotCleanup();
                        return { ...r, diag: d, cleanupDiagAfterCase: cdiag };
                    } finally {
                        vmIso.dispose();
                    }
                };
                cases.N7b_repeat_registerMathPrototypes_taint = await runFreshVmCase("runN7bRepeatRegisterMathPrototypes");
                cases.N7b_repeat_installDirectClassPrototypes_taint = await runFreshVmCase("runN7bRepeatInstallDirectClassPrototypes");

                const cleanupDiag = diagSnapshotCleanup();
                return {
                    colocated,
                    colocatedCapabilities,
                    hasDiag,
                    cases,
                    cleanupDiagPrimary,
                    cleanupDiag,
                };
            } finally {
                try {
                    call("teardownActive");
                } catch (_e) {}
                try {
                    vm.dispose();
                } catch (_e) {}
            }
        }""",
        {"packMode": pack_mode, "diagMode": diag_mode, "n7Subcases": list(N7_SUBCASES)},
    )
    result["pageErrors"] = page_errors
    return result


def assert_session_results(
    engine: str,
    pack_mode: str,
    diag_mode: bool,
    expect_fast: str,
    res: dict,
) -> None:
    tag = f"[{engine}/{pack_mode}{'/diag' if diag_mode else ''}]"
    require(res.get("colocated") is True, f"{tag} expected colocated VM")
    require(res.get("pageErrors") == [], f"{tag} unexpected pageErrors: {res.get('pageErrors')}")
    if diag_mode:
        require(res.get("hasDiag") is True, f"{tag} diag mode expected hasDiag=True")
    else:
        require(res.get("hasDiag") is False, f"{tag} release mode expected hasDiag=False")
        require(res.get("cleanupDiag") is None, f"{tag} release mode expected cleanupDiag=None")

    c = res["cases"]
    expect_on = expect_fast == "on"

    # N1 no-listener & with-listener
    n1_no = c["N1_custom_num_no_listener"]
    n1_yes = c["N1_custom_num_with_listener"]
    require(
        n1_no["rc1"] == 0
        and n1_no["rc3"] == 0
        and n1_no["hasUserSignal"] is True
        and n1_no["hasSignal"] is True
        and n1_no["emitCount"] == 4
        and n1_no["lastEmitRc"] == 0
        and n1_no["emitRcs"] == [0, 0, 0, 0]
        and n1_no["amount"] == 1.0
        and n1_no["cbHits"] == 0
        and n1_no["cbWriteback"] == 0
        and n1_no["received"] == [],
        f"{tag} N1 no-listener: {n1_no}",
    )
    require(
        n1_yes["rc1"] == 0
        and n1_yes["rc3"] == 0
        and n1_yes["hasUserSignal"] is True
        and n1_yes["hasSignal"] is True
        and n1_yes["emitCount"] == 4
        and n1_yes["lastEmitRc"] == 0
        and n1_yes["emitRcs"] == [0, 0, 0, 0]
        and n1_yes["amount"] == 1.0
        and n1_yes["cbHits"] == 4
        and n1_yes["cbSum"] == 2.5
        and n1_yes["cbWriteback"] == 2.5
        and [x["repr"] for x in n1_yes["received"]] == ["0.25", "0.5", "0.75", "1"]
        and all(x["type"] == "number" for x in n1_yes["received"])
        and n1_yes["postTrace"] == [
            "pre:0:0.25", "cb:0:0.25", "post:0:wb=0.25:rc=0",
            "pre:1:0.5", "cb:1:0.5", "post:1:wb=0.75:rc=0",
            "pre:2:0.75", "cb:2:0.75", "post:2:wb=1.5:rc=0",
            "pre:3:1", "cb:3:1", "post:3:wb=2.5:rc=0",
        ],
        f"{tag} N1 with-listener: {n1_yes}",
    )

    # N2 numeric matrix
    n2 = c["N2_numeric_matrix"]
    require(n2["tickRc"] == 0 and n2["cursor"] == 16, f"{tag} N2 matrix tick/cursor: {n2}")
    by_label = {r["label"]: r for r in n2["results"]}
    throw_labels = ("over_safe_pos", "over_safe_neg", "over_safe_huge")
    for lbl in throw_labels:
        r = by_label[lbl]
        require(
            r["threw"] is True and "JSB_TYPE_MISMATCH" in r["err"]["code"],
            f"{tag} N2 {lbl} expected JSB_TYPE_MISMATCH: {r}",
        )
    ok_labels = [r["label"] for r in n2["results"] if r["label"] not in throw_labels]
    for lbl in ok_labels:
        r = by_label[lbl]
        require(r["threw"] is False and r["rc"] == 0, f"{tag} N2 {lbl} expected rc=0: {r}")
    require(n2["cbHits"] == 13 and len(n2["received"]) == 13, f"{tag} N2 cbHits expected 13: {n2}")
    rec_by_label = dict(zip(ok_labels, n2["received"]))
    require(rec_by_label["pos_int"]["repr"] == "42" and rec_by_label["pos_int"]["isSafeInt"] is True, f"{tag} pos_int: {rec_by_label['pos_int']}")
    require(rec_by_label["neg_int"]["repr"] == "-42" and rec_by_label["neg_int"]["isSafeInt"] is True, f"{tag} neg_int: {rec_by_label['neg_int']}")
    require(rec_by_label["pos_frac"]["repr"] == "0.25", f"{tag} pos_frac: {rec_by_label['pos_frac']}")
    require(rec_by_label["neg_frac"]["repr"] == "-3.5", f"{tag} neg_frac: {rec_by_label['neg_frac']}")
    require(rec_by_label["pos_zero"]["isPosZero"] is True and rec_by_label["pos_zero"]["isNegZero"] is False, f"{tag} pos_zero: {rec_by_label['pos_zero']}")
    # QuickJS SDK encodes integer -0 as int64(0) -> received as +0 on both OFF and ON
    require(rec_by_label["neg_zero"]["isPosZero"] is True and rec_by_label["neg_zero"]["isNegZero"] is False and rec_by_label["neg_zero"]["repr"] == "0", f"{tag} neg_zero: {rec_by_label['neg_zero']}")
    require(rec_by_label["max_safe_int"]["repr"] == "9007199254740991" and rec_by_label["max_safe_int"]["isSafeInt"] is True, f"{tag} max_safe_int: {rec_by_label['max_safe_int']}")
    require(rec_by_label["min_safe_int"]["repr"] == "-9007199254740991" and rec_by_label["min_safe_int"]["isSafeInt"] is True, f"{tag} min_safe_int: {rec_by_label['min_safe_int']}")
    require(rec_by_label["nan"]["isNaN"] is True and rec_by_label["nan"]["repr"] == "NaN", f"{tag} nan: {rec_by_label['nan']}")
    require(rec_by_label["pos_inf"]["isInfPos"] is True and rec_by_label["pos_inf"]["repr"] == "Infinity", f"{tag} pos_inf: {rec_by_label['pos_inf']}")
    require(rec_by_label["neg_inf"]["isInfNeg"] is True and rec_by_label["neg_inf"]["repr"] == "-Infinity", f"{tag} neg_inf: {rec_by_label['neg_inf']}")
    require(rec_by_label["tiny_pos_frac"]["repr"] == "1e-7", f"{tag} tiny_pos_frac: {rec_by_label['tiny_pos_frac']}")
    require(rec_by_label["tiny_neg_frac"]["repr"] == "-1e-7", f"{tag} tiny_neg_frac: {rec_by_label['tiny_neg_frac']}")

    # N3 dynamic & nonexistent
    n3 = c["N3_dynamic_and_nonexistent"]
    require(
        n3["dynRc"] == 0
        and n3["dynHits"] == 1
        and len(n3["dynReceived"]) == 1
        and n3["dynReceived"][0]["repr"] == "7.5"
        and n3["missingThrew"] is False
        and n3["missingRc"] == 2,
        f"{tag} N3: {n3}",
    )

    # N4a reentrancy
    n4a = c["N4a_reentrancy"]
    require(
        n4a["tickRc"] == 0
        and n4a["emitCount"] == 1
        and n4a["lastEmitRc"] == 0
        and n4a["cbHits"] == 2
        and [x["repr"] for x in n4a["received"]] == ["10", "20"]
        and n4a["trace"] == ["pre:10", "enter:0:10", "enter:1:20", "exit:1:20", "innerRc:0", "exit:0:10", "post:10:rc=0"],
        f"{tag} N4a: {n4a}",
    )

    # N4b mid-callback disconnect
    n4b = c["N4b_mid_callback_disconnect"]
    require(
        n4b["rc1"] == 0
        and n4b["rc2"] == 0
        and n4b["emitCount"] == 2
        and n4b["emitRcs"] == [0, 0]
        and n4b["cbHits"] == 1
        and n4b["cbPeerHits"] == 2
        and n4b["cbTrace"] == ["fnA:1.5", "disconnectedA", "fnB:1.5", "fnB:2.5"],
        f"{tag} N4b: {n4b}",
    )

    # N4c listener exception + peer survival
    n4c = c["N4c_listener_exception"]
    require(
        n4c["tickRc"] == 0
        and n4c["emitCount"] == 1
        and n4c["lastEmitRc"] == 37
        and n4c["lastError"] == ""
        and n4c["cbHits"] == 1
        and n4c["cbPeerHits"] == 1
        and len(n4c["received"]) == 1
        and n4c["received"][0]["repr"] == "3.25"
        and n4c["trace"] == ["pre:3.25", "fnThrow:3.25", "fnPeer:3.25", "post:3.25:rc=37"],
        f"{tag} N4c: {n4c}",
    )

    # N5a disposed receiver
    n5a = c["N5a_disposed_receiver"]
    require(n5a["tickRc"] == -4 and "JSB_OBJECT_DISPOSED" in n5a["tickLastError"], f"{tag} N5a tick: {n5a}")
    require(
        n5a["directRes"]["threw"] is True
        and "JSB_OBJECT_DISPOSED" in n5a["directRes"]["err"]["code"]
        and n5a["directRes"]["cbHits"] == 0,
        f"{tag} N5a direct: {n5a}",
    )

    # N5b hot-reload rebind (generation 2)
    n5b = c["N5b_hot_reload_rebind"]
    require(
        n5b["rc1"] == 0
        and n5b["rc3"] == 0
        and n5b["emitCount"] == 4
        and n5b["emitRcs"] == [0, 0, 0, 0]
        and n5b["cbHits"] == 4
        and n5b["cbSum"] == 2.5
        and n5b["cbWriteback"] == 2.5
        and [x["repr"] for x in n5b["received"]] == ["0.25", "0.5", "0.75", "1"],
        f"{tag} N5b hot-reload: {n5b}",
    )

    # N6 non-target args
    n6 = c["N6_non_target_args"]
    require(n6["boolTrue"]["rc"] == 0 and n6["boolTrue"]["received"] == [{"type": "boolean", "value": True}], f"{tag} N6 boolTrue: {n6['boolTrue']}")
    require(n6["boolFalse"]["rc"] == 0 and n6["boolFalse"]["received"] == [{"type": "boolean", "value": False}], f"{tag} N6 boolFalse: {n6['boolFalse']}")
    require(n6["bigPos"]["rc"] == 0 and n6["bigPos"]["received"][0]["repr"] == "123", f"{tag} N6 bigPos: {n6['bigPos']}")
    require(n6["bigNeg"]["rc"] == 0 and n6["bigNeg"]["received"] == [{"type": "bigint", "repr": "-9007199254740993n"}], f"{tag} N6 bigNeg: {n6['bigNeg']}")
    require(n6["boxedNum"]["threw"] is False and n6["boxedNum"]["rc"] == 0, f"{tag} N6 boxedNum: {n6['boxedNum']}")
    require(n6["customEnc"]["encCalls"] == 1 and n6["customEnc"]["rc"] == 0 and n6["customEnc"]["received"][0]["repr"] == "42.5", f"{tag} N6 customEnc: {n6['customEnc']}")
    require(n6["plainValOf"]["valOfCalls"] == 0 and n6["plainValOf"]["threw"] is False and n6["plainValOf"]["rc"] == 0, f"{tag} N6 plainValOf: {n6['plainValOf']}")
    require(n6["nonStrName"]["nameEncCalls"] == 1 and n6["nonStrName"]["rc"] == 0 and n6["nonStrName"]["received"][0]["repr"] == "5.5", f"{tag} N6 nonStrName: {n6['nonStrName']}")
    require(n6["twoArg"]["rc"] == 0 and len(n6["twoArg"]["received"]) == 1 and [x["repr"] for x in n6["twoArg"]["received"][0]] == ["1.5", "2.5"], f"{tag} N6 twoArg: {n6['twoArg']}")
    require(n6["overMaxArgs"]["threw"] is True and "GODOTTSX_TYPED_MAX_ARGS" in n6["overMaxArgs"]["err"]["code"] and n6["overMaxArgs"]["overHits"] == 0, f"{tag} N6 overMaxArgs: {n6['overMaxArgs']}")

    # N7 overridable SDK entries, accessors, receivers, and built-ins
    require(c["N7_own_emitSignal_replace"]["rc"] == 701 and c["N7_own_emitSignal_replace"]["calls"] == 1 and c["N7_own_emitSignal_replace"]["cbHits"] == 0, f"{tag} N7 own_emitSignal: {c['N7_own_emitSignal_replace']}")
    require(c["N7_proto_emitSignal_replace"]["rc"] == 702 and c["N7_proto_emitSignal_replace"]["calls"] == 1 and c["N7_proto_emitSignal_replace"]["cbHits"] == 0, f"{tag} N7 proto_emitSignal: {c['N7_proto_emitSignal_replace']}")
    require(c["N7_own_emitSignal_throwing_getter"]["threw"] is True and "P32B_EMIT_GETTER_BOOM" in c["N7_own_emitSignal_throwing_getter"]["err"]["code"] and c["N7_own_emitSignal_throwing_getter"]["getterHits"] == 1 and c["N7_own_emitSignal_throwing_getter"]["cbHits"] == 0, f"{tag} N7 emitSignal getter: {c['N7_own_emitSignal_throwing_getter']}")

    require(c["N7_own_callDirectTypedMethod_replace"]["rc"] == 801 and c["N7_own_callDirectTypedMethod_replace"]["calls"] == 1 and c["N7_own_callDirectTypedMethod_replace"]["seenName"] == "emitSignal" and c["N7_own_callDirectTypedMethod_replace"]["cbHits"] == 0, f"{tag} N7 own_cdtm: {c['N7_own_callDirectTypedMethod_replace']}")
    require(c["N7_own_callDirectTypedMethod_throwing_getter"]["threw"] is True and "P32B_CDTM_GETTER_BOOM" in c["N7_own_callDirectTypedMethod_throwing_getter"]["err"]["code"] and c["N7_own_callDirectTypedMethod_throwing_getter"]["getterHits"] == 1 and c["N7_own_callDirectTypedMethod_throwing_getter"]["cbHits"] == 0, f"{tag} N7 own_cdtm getter: {c['N7_own_callDirectTypedMethod_throwing_getter']}")
    require(c["N7_proto_callDirectTypedMethod_replace"]["rc"] == 802 and c["N7_proto_callDirectTypedMethod_replace"]["calls"] == 1 and c["N7_proto_callDirectTypedMethod_replace"]["cbHits"] == 0, f"{tag} N7 proto_cdtm: {c['N7_proto_callDirectTypedMethod_replace']}")

    require(c["N7_own_getDirectNativeObject_replace"]["rc"] == 803 and c["N7_own_getDirectNativeObject_replace"]["calls"] == 1 and c["N7_own_getDirectNativeObject_replace"]["fakeEmitCalls"] == 1 and c["N7_own_getDirectNativeObject_replace"]["cbHits"] == 0, f"{tag} N7 own_gdno: {c['N7_own_getDirectNativeObject_replace']}")
    require(c["N7_own_getDirectNativeObject_throwing_getter"]["threw"] is True and "P32B_GDNO_GETTER_BOOM" in c["N7_own_getDirectNativeObject_throwing_getter"]["err"]["code"] and c["N7_own_getDirectNativeObject_throwing_getter"]["getterHits"] == 1 and c["N7_own_getDirectNativeObject_throwing_getter"]["cbHits"] == 0, f"{tag} N7 own_gdno getter: {c['N7_own_getDirectNativeObject_throwing_getter']}")
    require(c["N7_proto_getDirectNativeObject_replace"]["rc"] == 804 and c["N7_proto_getDirectNativeObject_replace"]["calls"] == 1 and c["N7_proto_getDirectNativeObject_replace"]["cbHits"] == 0, f"{tag} N7 proto_gdno: {c['N7_proto_getDirectNativeObject_replace']}")

    require(c["N7_own_nativeObject_throwing_getter"]["threw"] is True and "P32B_NATIVE_GETTER_BOOM" in c["N7_own_nativeObject_throwing_getter"]["err"]["code"] and c["N7_own_nativeObject_throwing_getter"]["getterHits"] == 1 and c["N7_own_nativeObject_throwing_getter"]["cbHits"] == 0, f"{tag} N7 own_nativeObject getter: {c['N7_own_nativeObject_throwing_getter']}")

    require(c["N7_own_callById_replace"]["rc"] == 805 and c["N7_own_callById_replace"]["calls"] == 1 and c["N7_own_callById_replace"]["cbHits"] == 0, f"{tag} N7 own_callById: {c['N7_own_callById_replace']}")
    require(c["N7_own_callById_throwing_getter"]["threw"] is True and "P32B_CALLBYID_GETTER_BOOM" in c["N7_own_callById_throwing_getter"]["err"]["code"] and c["N7_own_callById_throwing_getter"]["getterHits"] == 1 and c["N7_own_callById_throwing_getter"]["cbHits"] == 0, f"{tag} N7 own_callById getter: {c['N7_own_callById_throwing_getter']}")
    require(c["N7_proto_callById_replace"]["rc"] == 806 and c["N7_proto_callById_replace"]["calls"] == 1 and c["N7_proto_callById_replace"]["cbHits"] == 0, f"{tag} N7 proto_callById: {c['N7_proto_callById_replace']}")

    require(c["N7_proxy_receiver"]["rc"] == 0 and c["N7_proxy_receiver"]["cbHits"] == 1 and c["N7_proxy_receiver"]["received"][0]["repr"] == "41" and c["N7_proxy_receiver"]["trapProps"] == ["emitSignal", "getDirectNativeObject", "nativeObject", "nativeObject"], f"{tag} N7 proxy_receiver: {c['N7_proxy_receiver']}")
    require(c["N7_proxy_in_proto_chain"]["rc"] == 0 and c["N7_proxy_in_proto_chain"]["cbHits"] == 1 and c["N7_proxy_in_proto_chain"]["received"][0]["repr"] == "42" and "emitSignal" in c["N7_proxy_in_proto_chain"]["trapProps"] and "callDirectTypedMethod" in c["N7_proxy_in_proto_chain"]["trapProps"], f"{tag} N7 proxy_in_proto_chain: {c['N7_proxy_in_proto_chain']}")
    require(c["N7_non_direct_wrapper_receiver"]["rc"] == 0 and c["N7_non_direct_wrapper_receiver"]["nativeGetterHits"] == 2 and c["N7_non_direct_wrapper_receiver"]["cbHits"] == 1 and c["N7_non_direct_wrapper_receiver"]["received"][0]["repr"] == "43", f"{tag} N7 non_direct_wrapper: {c['N7_non_direct_wrapper_receiver']}")

    require(c["N7_array_map_override"]["rc"] == 0 and c["N7_array_map_override"]["mapCalls"] == 1 and c["N7_array_map_override"]["cbHits"] == 1 and c["N7_array_map_override"]["received"][0]["repr"] == "51", f"{tag} N7 array_map: {c['N7_array_map_override']}")
    require(c["N7_array_iterator_override"]["rc"] == 0 and c["N7_array_iterator_override"]["iterCalls"] >= 1 and c["N7_array_iterator_override"]["cbHits"] == 1 and c["N7_array_iterator_override"]["received"][0]["repr"] == "52", f"{tag} N7 array_iterator: {c['N7_array_iterator_override']}")
    require(
        c["N7_array_iterator_next_throw"]["rc"] is None
        and c["N7_array_iterator_next_throw"]["calls"] == 1
        and c["N7_array_iterator_next_throw"]["threw"] is True
        and c["N7_array_iterator_next_throw"]["sameError"] is True
        and c["N7_array_iterator_next_throw"]["cbHits"] == 0
        and c["N7_array_iterator_next_throw"]["received"] == [],
        f"{tag} N7 array_iterator_next_throw: {c['N7_array_iterator_next_throw']}",
    )
    require(
        c["N7_array_iterator_next_getter"]["rc"] is None
        and c["N7_array_iterator_next_getter"]["calls"] == 1
        and c["N7_array_iterator_next_getter"]["threw"] is True
        and c["N7_array_iterator_next_getter"]["sameError"] is True
        and c["N7_array_iterator_next_getter"]["cbHits"] == 0
        and c["N7_array_iterator_next_getter"]["received"] == [],
        f"{tag} N7 array_iterator_next_getter: {c['N7_array_iterator_next_getter']}",
    )
    require(
        c["N7_array_iterator_next_forward"]["rc"] == 0
        and c["N7_array_iterator_next_forward"]["calls"] == 5
        and c["N7_array_iterator_next_forward"]["threw"] is False
        and c["N7_array_iterator_next_forward"]["cbHits"] == 1
        and [x["repr"] for x in c["N7_array_iterator_next_forward"]["received"]] == ["57"],
        f"{tag} N7 array_iterator_next_forward: {c['N7_array_iterator_next_forward']}",
    )
    require(
        c["N7_array_iterator_next_deleted"]["rc"] == 0
        and c["N7_array_iterator_next_deleted"]["calls"] == 5
        and c["N7_array_iterator_next_deleted"]["threw"] is False
        and c["N7_array_iterator_next_deleted"]["cbHits"] == 1
        and [x["repr"] for x in c["N7_array_iterator_next_deleted"]["received"]] == ["58"],
        f"{tag} N7 array_iterator_next_deleted: {c['N7_array_iterator_next_deleted']}",
    )
    require(
        c["N7_array_constructor_override"]["rc"] is None
        and c["N7_array_constructor_override"]["calls"] == 1
        and c["N7_array_constructor_override"]["threw"] is True
        and c["N7_array_constructor_override"]["sameError"] is True
        and c["N7_array_constructor_override"]["cbHits"] == 0
        and c["N7_array_constructor_override"]["received"] == [],
        f"{tag} N7 array_constructor_override: {c['N7_array_constructor_override']}",
    )
    require(
        c["N7_array_species_override"]["rc"] is None
        and c["N7_array_species_override"]["calls"] == 1
        and c["N7_array_species_override"]["threw"] is True
        and c["N7_array_species_override"]["sameError"] is True
        and c["N7_array_species_override"]["cbHits"] == 0
        and c["N7_array_species_override"]["received"] == [],
        f"{tag} N7 array_species_override: {c['N7_array_species_override']}",
    )
    require(
        c["N7_array_constructor_data_species_override"]["rc"] is None
        and c["N7_array_constructor_data_species_override"]["calls"] == 1
        and c["N7_array_constructor_data_species_override"]["threw"] is True
        and c["N7_array_constructor_data_species_override"]["sameError"] is True
        and c["N7_array_constructor_data_species_override"]["cbHits"] == 0
        and c["N7_array_constructor_data_species_override"]["received"] == [],
        f"{tag} N7 array_constructor_data_species_override: {c['N7_array_constructor_data_species_override']}",
    )
    require(c["N7_typed_godot_object_hasInstance_override"]["rc"] == 0 and c["N7_typed_godot_object_hasInstance_override"]["hasInstCalls"] == 2 and c["N7_typed_godot_object_hasInstance_override"]["seenTypes"] == ["string", "number"] and c["N7_typed_godot_object_hasInstance_override"]["cbHits"] == 1 and c["N7_typed_godot_object_hasInstance_override"]["received"][0]["repr"] == "53", f"{tag} N7 TypedGodotObject[Symbol.hasInstance]: {c['N7_typed_godot_object_hasInstance_override']}")
    require(c["N7_vector2_hasInstance_override"]["rc"] == 0 and c["N7_vector2_hasInstance_override"]["hasInstCalls"] == 2 and c["N7_vector2_hasInstance_override"]["seenTypes"] == ["string", "number"] and c["N7_vector2_hasInstance_override"]["cbHits"] == 1 and c["N7_vector2_hasInstance_override"]["received"][0]["repr"] == "54", f"{tag} N7 Vector2[Symbol.hasInstance]: {c['N7_vector2_hasInstance_override']}")
    require(
        c["N7_vector3_hasInstance_override"]["rc"] is None
        and c["N7_vector3_hasInstance_override"]["calls"] == 1
        and c["N7_vector3_hasInstance_override"]["threw"] is True
        and c["N7_vector3_hasInstance_override"]["sameError"] is True
        and c["N7_vector3_hasInstance_override"]["cbHits"] == 0
        and c["N7_vector3_hasInstance_override"]["received"] == [],
        f"{tag} N7 vector3_hasInstance_override: {c['N7_vector3_hasInstance_override']}",
    )
    require(
        c["N7_color_hasInstance_override"]["rc"] == 0
        and c["N7_color_hasInstance_override"]["calls"] == 2
        and c["N7_color_hasInstance_override"]["seenTypes"] == ["string", "number"]
        and c["N7_color_hasInstance_override"]["cbHits"] == 1
        and [x["repr"] for x in c["N7_color_hasInstance_override"]["received"]] == ["60"],
        f"{tag} N7 color_hasInstance_override: {c['N7_color_hasInstance_override']}",
    )
    require(
        c["N7_ctor_proto_chain_override"]["rc"] is None
        and c["N7_ctor_proto_chain_override"]["calls"] == 1
        and c["N7_ctor_proto_chain_override"]["threw"] is True
        and c["N7_ctor_proto_chain_override"]["sameError"] is True
        and c["N7_ctor_proto_chain_override"]["cbHits"] == 0
        and c["N7_ctor_proto_chain_override"]["received"] == [],
        f"{tag} N7 ctor_proto_chain_override: {c['N7_ctor_proto_chain_override']}",
    )
    require(
        c["N7_typed_godot_object_proto_reparent"]["rc"] is None
        and c["N7_typed_godot_object_proto_reparent"]["calls"] == 1
        and c["N7_typed_godot_object_proto_reparent"]["threw"] is True
        and c["N7_typed_godot_object_proto_reparent"]["sameError"] is True
        and c["N7_typed_godot_object_proto_reparent"]["cbHits"] == 0
        and c["N7_typed_godot_object_proto_reparent"]["received"] == [],
        f"{tag} N7 typed_godot_object_proto_reparent: {c['N7_typed_godot_object_proto_reparent']}",
    )
    require(c["N7_post_restore_recovery_emit"]["rc"] == 0 and c["N7_post_restore_recovery_emit"]["cbHits"] == 1 and c["N7_post_restore_recovery_emit"]["received"][0]["repr"] == "66.5", f"{tag} N7 post_restore: {c['N7_post_restore_recovery_emit']}")

    # Per-subcase post-restore recovery semantic check
    for sub_name in N7_SUBCASES:
        if sub_name == "post_restore_recovery_emit":
            continue
        rkey = f"N7_{sub_name}__recovery"
        require(rkey in c, f"{tag} missing per-subcase recovery {rkey}")
        robj = c[rkey]
        require(
            robj["rc"] == 0 and robj["cbHits"] == 1 and [x["repr"] for x in robj["received"]] == ["66.5"],
            f"{tag} {rkey} semantic failure: {robj}",
        )

    # N7b post-init repeat registerMathPrototypes / installDirectClassPrototypes taint subcases
    n7b_math = c["N7b_repeat_registerMathPrototypes_taint"]
    require(
        n7b_math["rc1"] is None
        and n7b_math["calls"] == 1
        and n7b_math["threw"] is True
        and n7b_math["sameError"] is True
        and n7b_math["cbHitsAfterFirst"] == 0
        and n7b_math["receivedAfterFirst"] == []
        and n7b_math["rc2"] == 0
        and n7b_math["cbHitsTotal"] == 1
        and [x["repr"] for x in n7b_math["receivedTotal"]] == ["62"],
        f"{tag} N7b repeat registerMathPrototypes: {n7b_math}",
    )
    n7b_inst = c["N7b_repeat_installDirectClassPrototypes_taint"]
    require(
        n7b_inst["installed"] is True
        and n7b_inst["rc"] is None
        and n7b_inst["calls"] == 1
        and n7b_inst["threw"] is True
        and n7b_inst["sameError"] is True
        and n7b_inst["cbHits"] == 0
        and n7b_inst["received"] == [],
        f"{tag} N7b repeat installDirectClassPrototypes: {n7b_inst}",
    )

    # N8 existing fast-path controls
    n8 = c["N8_existing_fast_path_controls"]
    require(
        n8["rcTimer"] == 0
        and n8["timerHits"] == 1
        and n8["rcNull"] == 0
        and n8["rcObj"] == 0
        and n8["seenArea"] == ["null", n8["expectedBodyId"]],
        f"{tag} N8 controls: {n8}",
    )

    # Diag counter assertions (completeness + exact OFF vs ON path invariants + all 13 cleanup keys == 0)
    if diag_mode:
        for cname, cobj in c.items():
            require_diag_dict(cobj.get("diag"), f"{tag} {cname}.diag")

        # Expected fallback count for target primitive-numeric direct emits
        def exp_fb(n: int) -> int:
            return 0 if expect_on else n

        # N1: 4 target numeric emits
        require(
            n1_no["diag"]["qjsFastEmitSignal"] == 4
            and n1_no["diag"]["qjsFastEmitSignalFallback"] == exp_fb(4)
            and n1_no["diag"]["qjsTypedMethodCall"] == 4
            and n1_no["diag"]["qjsSignalDispatch"] == 0,
            f"{tag} N1 no-listener diag (expect_fast={expect_fast}): {n1_no['diag']}",
        )
        require(
            n1_yes["diag"]["qjsFastEmitSignal"] == 4
            and n1_yes["diag"]["qjsFastEmitSignalFallback"] == exp_fb(4)
            and n1_yes["diag"]["qjsTypedMethodCall"] == 4
            and n1_yes["diag"]["qjsSignalDispatch"] == 0,
            f"{tag} N1 with-listener diag (expect_fast={expect_fast}): {n1_yes['diag']}",
        )

        # N2: 16 target numeric emits (including 3 beyond-safe throwing inside quickjs_typed_method_call)
        require(
            n2["diag"]["qjsFastEmitSignal"] == 16
            and n2["diag"]["qjsFastEmitSignalFallback"] == exp_fb(16)
            and n2["diag"]["qjsTypedMethodCall"] == 16
            and n2["diag"]["qjsSignalDispatch"] == 0,
            f"{tag} N2 matrix diag (expect_fast={expect_fast}): {n2['diag']}",
        )

        # N3: 2 target numeric emits (1 dynamic + 1 nonexistent)
        require(
            n3["diag"]["qjsFastEmitSignal"] == 2
            and n3["diag"]["qjsFastEmitSignalFallback"] == exp_fb(2)
            and n3["diag"]["qjsTypedMethodCall"] >= 2,
            f"{tag} N3 diag (expect_fast={expect_fast}): {n3['diag']}",
        )

        # N4a: 2 target numeric emits (outer + inner)
        require(
            n4a["diag"]["qjsFastEmitSignal"] == 2
            and n4a["diag"]["qjsFastEmitSignalFallback"] == exp_fb(2)
            and n4a["diag"]["qjsTypedMethodCall"] == 2,
            f"{tag} N4a diag (expect_fast={expect_fast}): {n4a['diag']}",
        )

        # N4b: 2 target numeric emits + 1 disconnect inside callback
        require(
            n4b["diag"]["qjsFastEmitSignal"] == 2
            and n4b["diag"]["qjsFastEmitSignalFallback"] == exp_fb(2)
            and n4b["diag"]["qjsTypedMethodCall"] >= 2,
            f"{tag} N4b diag (expect_fast={expect_fast}): {n4b['diag']}",
        )

        # N4c: 1 target numeric emit
        require(
            n4c["diag"]["qjsFastEmitSignal"] == 1
            and n4c["diag"]["qjsFastEmitSignalFallback"] == exp_fb(1)
            and n4c["diag"]["qjsTypedMethodCall"] == 1,
            f"{tag} N4c diag (expect_fast={expect_fast}): {n4c['diag']}",
        )

        # N5b: 4 target numeric emits after same-VM hot-reload.
        # Split mode keeps vendor.jse resident (no repeat installDirectClassPrototypes/registerMathPrototypes)
        # so ON retains fast path (fallback=0). Single mode reloads the full SDK module inside the same JSContext,
        # triggering a 2nd installDirectClassPrototypes/registerMathPrototypes call which conservatively taints
        # the numeric branch to fallback=4 on both OFF and ON.
        expected_n5b_fb = exp_fb(4) if pack_mode == "split" else 4
        require(
            n5b["diag"]["qjsFastEmitSignal"] == 4
            and n5b["diag"]["qjsFastEmitSignalFallback"] == expected_n5b_fb
            and n5b["diag"]["qjsTypedMethodCall"] == 4
            and n5b["diag"]["qjsSignalDispatch"] == 0,
            f"{tag} N5b hot-reload diag (expect_fast={expect_fast}, pack={pack_mode}): {n5b['diag']}",
        )

        # N6: 10 non-target emits MUST ALL fallback on BOTH OFF and ON
        require(
            n6["diag"]["qjsFastEmitSignal"] == 10
            and n6["diag"]["qjsFastEmitSignalFallback"] == 10,
            f"{tag} N6 non-target diag (must always fallback=10): {n6['diag']}",
        )

        # N7: emitSignal own/proto/getter overrides bypass quickjs_fast_emit_signal altogether
        for nm in ("N7_own_emitSignal_replace", "N7_proto_emitSignal_replace", "N7_own_emitSignal_throwing_getter"):
            require(
                c[nm]["diag"]["qjsFastEmitSignal"] == 0 and c[nm]["diag"]["qjsFastEmitSignalFallback"] == 0,
                f"{tag} {nm} diag: {c[nm]['diag']}",
            )

        # N7: all guarded SDK/intrinsic/receiver mutations MUST fallback=1 on BOTH OFF and ON
        for nm in (
            "N7_own_callDirectTypedMethod_replace",
            "N7_own_callDirectTypedMethod_throwing_getter",
            "N7_proto_callDirectTypedMethod_replace",
            "N7_own_getDirectNativeObject_replace",
            "N7_own_getDirectNativeObject_throwing_getter",
            "N7_proto_getDirectNativeObject_replace",
            "N7_own_nativeObject_throwing_getter",
            "N7_own_callById_replace",
            "N7_own_callById_throwing_getter",
            "N7_proto_callById_replace",
            "N7_proxy_in_proto_chain",
            "N7_array_map_override",
            "N7_array_iterator_override",
            "N7_array_iterator_next_throw",
            "N7_array_iterator_next_getter",
            "N7_array_iterator_next_forward",
            "N7_array_iterator_next_deleted",
            "N7_array_constructor_override",
            "N7_array_constructor_data_species_override",
            "N7_array_species_override",
            "N7_typed_godot_object_hasInstance_override",
            "N7_vector2_hasInstance_override",
            "N7_vector3_hasInstance_override",
            "N7_color_hasInstance_override",
            "N7_ctor_proto_chain_override",
            "N7_typed_godot_object_proto_reparent",
        ):
            require(
                c[nm]["diag"]["qjsFastEmitSignal"] == 1 and c[nm]["diag"]["qjsFastEmitSignalFallback"] == 1,
                f"{tag} {nm} diag (must fallback=1): {c[nm]['diag']}",
            )

        # Non-direct receivers (Proxy / JS wrapper) hand off immediately to JS fallback_emit_signal_fn
        # with zero prior property reads, which then delegates nativeObject["emitSignal"].apply(nativeObject, ...).
        # Thus outer call always falls back (1), and inner direct-receiver call hits fast path on ON (0) vs fallback on OFF (1).
        for nm in ("N7_proxy_receiver", "N7_non_direct_wrapper_receiver"):
            require(
                c[nm]["diag"]["qjsFastEmitSignal"] == 2
                and c[nm]["diag"]["qjsFastEmitSignalFallback"] == (1 + exp_fb(1)),
                f"{tag} {nm} diag (expect_fast={expect_fast}): {c[nm]['diag']}",
            )

        # Every N7 subcase's post-restore recovery MUST re-enter numeric fast path on ON
        for sub_name in N7_SUBCASES:
            if sub_name == "post_restore_recovery_emit":
                continue
            rkey = f"N7_{sub_name}__recovery"
            require(
                c[rkey]["diag"]["qjsFastEmitSignal"] == 1
                and c[rkey]["diag"]["qjsFastEmitSignalFallback"] == exp_fb(1),
                f"{tag} {rkey} diag (expect_fast={expect_fast}): {c[rkey]['diag']}",
            )

        # N7b post-init repeat registerMathPrototypes & installDirectClassPrototypes MUST stay tainted (fallback on BOTH OFF and ON)
        require(
            n7b_math["diag"]["qjsFastEmitSignal"] == 2
            and n7b_math["diag"]["qjsFastEmitSignalFallback"] == 2,
            f"{tag} N7b repeat registerMathPrototypes diag (must fallback=2): {n7b_math['diag']}",
        )
        require(
            n7b_inst["diag"]["qjsFastEmitSignal"] == 1
            and n7b_inst["diag"]["qjsFastEmitSignalFallback"] == 1,
            f"{tag} N7b repeat installDirectClassPrototypes diag (must fallback=1): {n7b_inst['diag']}",
        )

        # N7 post-restore recovery: MUST re-enter numeric fast path on ON
        require(
            c["N7_post_restore_recovery_emit"]["diag"]["qjsFastEmitSignal"] == 1
            and c["N7_post_restore_recovery_emit"]["diag"]["qjsFastEmitSignalFallback"] == exp_fb(1),
            f"{tag} N7 post-restore diag (expect_fast={expect_fast}): {c['N7_post_restore_recovery_emit']['diag']}",
        )

        # N8 existing 0-arg, null, direct-obj controls MUST stay fallback=0 on BOTH OFF and ON
        require(
            n8["diag"]["qjsFastEmitSignal"] == 3
            and n8["diag"]["qjsFastEmitSignalFallback"] == 0
            and n8["diag"]["qjsSignalDispatch"] == 3,
            f"{tag} N8 controls diag: {n8['diag']}",
        )

        # Post-cleanup all 13 keys == 0 (both primary VM and post-N7b VMs)
        for cd_name, cd in (
            ("cleanupDiagPrimary", res.get("cleanupDiagPrimary")),
            ("cleanupDiag", res.get("cleanupDiag")),
            ("N7b_math.cleanupDiagAfterCase", n7b_math.get("cleanupDiagAfterCase")),
            ("N7b_inst.cleanupDiagAfterCase", n7b_inst.get("cleanupDiagAfterCase")),
        ):
            require(isinstance(cd, dict), f"{tag} missing {cd_name} dict: {cd!r}")
            for k in CLEANUP_DIAG_KEYS:
                require(k in cd, f"{tag} missing {cd_name} key {k!r}: {cd}")
                require(is_exact_int(cd[k]) and cd[k] == 0, f"{tag} {cd_name} non-zero/invalid {k}={cd[k]!r}: {cd}")


def _is_hex64(val) -> bool:
    return isinstance(val, str) and len(val) == 64 and all(ch in "0123456789abcdef" for ch in val)


def _validate_payload_identity(data: dict, label: str) -> dict:
    require(isinstance(data, dict), f"{label}: JSON payload must be an object")
    ident = data.get("identity")
    require(isinstance(ident, dict), f"{label}: missing required 'identity' object")
    require(ident.get("schemaVersion") == 2, f"{label}: unsupported identity.schemaVersion={ident.get('schemaVersion')!r}")
    require(ident.get("suite") == "run-minigame-p3-2b-numeric-emit", f"{label}: invalid identity.suite={ident.get('suite')!r}")
    require(_is_hex64(ident.get("suiteSha256")), f"{label}: invalid identity.suiteSha256={ident.get('suiteSha256')!r}")
    bmode = ident.get("buildMode")
    dmode = ident.get("diagMode")
    require(bmode in ("release", "diag"), f"{label}: invalid identity.buildMode={bmode!r}")
    require(isinstance(dmode, bool) and dmode == (bmode == "diag"), f"{label}: identity.diagMode/buildMode mismatch")
    exp_fp = ident.get("expectedNumericFastPath")
    require(exp_fp in ("off", "on"), f"{label}: invalid identity.expectedNumericFastPath={exp_fp!r}")
    w_sha = ident.get("wasmSha256")
    j_sha = ident.get("jsSha256")
    require(_is_hex64(w_sha), f"{label}: invalid identity.wasmSha256={w_sha!r}")
    require(_is_hex64(j_sha), f"{label}: invalid identity.jsSha256={j_sha!r}")
    fix = data.get("fixture")
    require(isinstance(fix, dict), f"{label}: missing required 'fixture' object")
    require(fix.get("wasmSha256") == w_sha, f"{label}: identity.wasmSha256 disagrees with fixture.wasmSha256")
    require(fix.get("jsSha256") == j_sha, f"{label}: identity.jsSha256 disagrees with fixture.jsSha256")
    require(data.get("diagMode") is dmode, f"{label}: top-level diagMode disagrees with identity.diagMode")
    require(
        data.get("expectNumericFastPath") == exp_fp,
        f"{label}: top-level expectNumericFastPath={data.get('expectNumericFastPath')!r} disagrees with identity={exp_fp!r}",
    )
    sessions = data.get("sessions")
    require(isinstance(sessions, dict) and len(sessions) > 0, f"{label}: missing or empty 'sessions' object")
    return ident


def strip_diag_for_semantic_diff(cases: dict) -> dict:
    out = {}
    for k, v in cases.items():
        if isinstance(v, dict):
            out[k] = {fk: fv for fk, fv in v.items() if fk not in ("diag", "cleanupDiagAfterCase")}
        else:
            out[k] = v
    return out


def compare_against_off_json(
    off_path: Path,
    payload: dict,
    expected_off_wasm_sha: str,
    expected_off_js_sha: str,
    expected_suite_sha: str = "",
) -> None:
    want_off_wasm = (expected_off_wasm_sha or "").strip().lower()
    want_off_js = (expected_off_js_sha or "").strip().lower()
    require(
        _is_hex64(want_off_wasm) and _is_hex64(want_off_js),
        "--compare-off-json requires valid 64-hex --compare-off-wasm-sha and --compare-off-js-sha locked on CLI",
    )
    require(off_path.exists() and off_path.is_file(), f"--compare-off-json file not found: {off_path}")
    try:
        off_data = json.loads(off_path.read_text(encoding="utf-8"))
    except Exception as exc:
        raise AssertionError(f"--compare-off-json corrupt/unreadable JSON ({off_path}): {exc}") from exc

    off_id = _validate_payload_identity(off_data, "OFF baseline JSON")
    cur_id = _validate_payload_identity(payload, "current ON payload")

    suite_sha = expected_suite_sha or file_sha256(Path(__file__).resolve())
    require(
        off_id["suiteSha256"] == suite_sha and cur_id["suiteSha256"] == suite_sha,
        f"--compare-off-json suite SHA-256 mismatch: off={off_id['suiteSha256']} cur={cur_id['suiteSha256']} expected={suite_sha}",
    )

    # Pre-locked CLI baseline build identity check (do not trust self-reported JSON labels alone)
    require(
        off_id["wasmSha256"] == want_off_wasm and off_id["jsSha256"] == want_off_js,
        f"--compare-off-json baseline digest mismatch vs CLI lock: "
        f"off=({off_id['wasmSha256']}, {off_id['jsSha256']}) != locked=({want_off_wasm}, {want_off_js})",
    )

    # Mode & role checks (OFF baseline vs ON candidate, same release/diag mode)
    require(
        off_id["expectedNumericFastPath"] == "off",
        f"--compare-off-json baseline must be expectedNumericFastPath='off', got {off_id['expectedNumericFastPath']!r}",
    )
    require(
        cur_id["expectedNumericFastPath"] == "on",
        f"--compare-off-json current run must be expectedNumericFastPath='on', got {cur_id['expectedNumericFastPath']!r}",
    )
    require(
        off_id["diagMode"] == cur_id["diagMode"] and off_id["buildMode"] == cur_id["buildMode"],
        f"--compare-off-json buildMode mismatch: off={off_id['buildMode']} vs cur={cur_id['buildMode']}",
    )

    # Reject self-comparison (identical wasm artifact digests)
    require(
        off_id["wasmSha256"] != cur_id["wasmSha256"],
        f"--compare-off-json self-comparison rejected: off and current share identical wasmSha256={cur_id['wasmSha256']}",
    )

    off_sessions = off_data["sessions"]
    cur_sessions = payload["sessions"]
    is_diag = cur_id["diagMode"]

    for sess_key, sess in cur_sessions.items():
        require(sess_key in off_sessions, f"--compare-off-json missing session {sess_key!r}")
        off_sess = off_sessions[sess_key]
        require(isinstance(off_sess, dict) and isinstance(off_sess.get("cases"), dict), f"--compare-off-json corrupt OFF session {sess_key!r}")
        require(isinstance(sess, dict) and isinstance(sess.get("cases"), dict), f"--compare-off-json corrupt current session {sess_key!r}")

        if is_diag:
            require(off_sess.get("hasDiag") is True, f"--compare-off-json OFF session {sess_key!r} missing hasDiag=True")
            require(sess.get("hasDiag") is True, f"--compare-off-json current session {sess_key!r} missing hasDiag=True")
            # Cross-check actual OFF-path diagnostic counters to defeat forged JSON labels
            off_cases = off_sess["cases"]
            cur_cases = sess["cases"]
            for cname, exp_total in (
                ("N1_custom_num_no_listener", 4),
                ("N1_custom_num_with_listener", 4),
                ("N2_numeric_matrix", 16),
                ("N7_post_restore_recovery_emit", 1),
            ):
                require(cname in off_cases and isinstance(off_cases[cname], dict), f"--compare-off-json OFF {sess_key} missing diag case {cname}")
                od = off_cases[cname].get("diag")
                require_diag_dict(od, f"OFF {sess_key} {cname}.diag")
                require(
                    od["qjsFastEmitSignal"] == exp_total and od["qjsFastEmitSignalFallback"] == exp_total,
                    f"--compare-off-json OFF {sess_key} {cname} failed OFF fallback counter check: "
                    f"qjsFastEmitSignal={od['qjsFastEmitSignal']} qjsFastEmitSignalFallback={od['qjsFastEmitSignalFallback']} expected={exp_total}",
                )
                require(cname in cur_cases and isinstance(cur_cases[cname], dict), f"--compare-off-json ON {sess_key} missing diag case {cname}")
                cd = cur_cases[cname].get("diag")
                require_diag_dict(cd, f"ON {sess_key} {cname}.diag")
                require(
                    cd["qjsFastEmitSignal"] == exp_total and cd["qjsFastEmitSignalFallback"] == 0,
                    f"--compare-off-json ON {sess_key} {cname} failed ON fast-path counter check: "
                    f"qjsFastEmitSignal={cd['qjsFastEmitSignal']} qjsFastEmitSignalFallback={cd['qjsFastEmitSignalFallback']} expected=0",
                )
        else:
            require(off_sess.get("hasDiag") is False and off_sess.get("cleanupDiag") is None, f"--compare-off-json release OFF session {sess_key!r} has diag data")
            require(sess.get("hasDiag") is False and sess.get("cleanupDiag") is None, f"--compare-off-json release ON session {sess_key!r} has diag data")

        off_sem = strip_diag_for_semantic_diff(off_sess["cases"])
        cur_sem = strip_diag_for_semantic_diff(sess["cases"])
        # Exclude dynamic ObjectID in N8_existing_fast_path_controls (which differs across runs)
        for sem in (off_sem, cur_sem):
            n8 = sem.get("N8_existing_fast_path_controls")
            if isinstance(n8, dict):
                bid = n8.get("expectedBodyId")
                n8["expectedBodyId"] = "<OBJ_ID>"
                if isinstance(n8.get("seenArea"), list):
                    n8["seenArea"] = ["<OBJ_ID>" if x == bid else x for x in n8["seenArea"]]
        require(
            cur_sem == off_sem,
            f"Semantic diff vs OFF baseline in {sess_key}:\n"
            + "\n".join(
                f"  case {ck}: cur={cur_sem.get(ck)!r} != off={off_sem.get(ck)!r}"
                for ck in sorted(set(cur_sem) | set(off_sem))
                if cur_sem.get(ck) != off_sem.get(ck)
            ),
        )


def run_compare_gate_self_tests() -> dict:
    suite_sha = file_sha256(Path(__file__).resolve())
    off_wasm = "1" * 64
    on_wasm = "2" * 64
    rel_js = "3" * 64
    diag_js = "4" * 64
    other_sha = "9" * 64

    def mk_diag(total: int, fallback: int) -> dict:
        d = {k: 0 for k in DIAG_COUNTER_KEYS}
        d["qjsFastEmitSignal"] = total
        d["qjsFastEmitSignalFallback"] = fallback
        d["qjsTypedMethodCall"] = total
        return d

    def mk_payload(role: str, diag_mode: bool, wasm_sha: str, js_sha: str, *, s_sha: str = suite_sha, fake_diag_on: bool = False, mutate_case: bool = False) -> dict:
        fb_is_on = (role == "on") or fake_diag_on
        cases = {
            "N1_custom_num_no_listener": {"emitCount": 4, "cbHits": 0, "diag": mk_diag(4, 0 if fb_is_on else 4) if diag_mode else None},
            "N1_custom_num_with_listener": {"emitCount": 4, "cbHits": 4, "diag": mk_diag(4, 0 if fb_is_on else 4) if diag_mode else None},
            "N2_numeric_matrix": {"cursor": 16, "cbHits": 13, "diag": mk_diag(16, 0 if fb_is_on else 16) if diag_mode else None},
            "N7_post_restore_recovery_emit": {"rc": 0, "cbHits": 1 if not mutate_case else 0, "diag": mk_diag(1, 0 if fb_is_on else 1) if diag_mode else None},
            "N8_existing_fast_path_controls": {"expectedBodyId": "101" if role == "off" else "202", "seenArea": ["null", "101" if role == "off" else "202"], "diag": mk_diag(3, 0) if diag_mode else None},
        }
        return {
            "suite": "run-minigame-p3-2b-numeric-emit",
            "diagMode": diag_mode,
            "expectNumericFastPath": role,
            "identity": {
                "schemaVersion": 2,
                "suite": "run-minigame-p3-2b-numeric-emit",
                "suiteSha256": s_sha,
                "buildMode": "diag" if diag_mode else "release",
                "diagMode": diag_mode,
                "expectedNumericFastPath": role,
                "wasmSha256": wasm_sha,
                "jsSha256": js_sha,
            },
            "fixture": {
                "wasmName": "index.wasm",
                "wasmBytes": 123,
                "wasmSha256": wasm_sha,
                "jsName": "index.patched.js",
                "jsBytes": 45,
                "jsSha256": js_sha,
                "shaVerifiedByCli": True,
            },
            "sessions": {
                "chrome_split": {
                    "engine": "chrome",
                    "packMode": "split",
                    "hasDiag": diag_mode,
                    "cleanupDiag": ({k: 0 for k in CLEANUP_DIAG_KEYS} if diag_mode else None),
                    "cases": cases,
                }
            },
        }

    results = []
    with tempfile.TemporaryDirectory(prefix="p32b-compare-selftest-") as td:
        tmp = Path(td)

        def check_expect_reject(name: str, off_obj, cur_obj: dict, lock_w: str, lock_j: str, want_substr: str):
            p = tmp / f"{name}.json"
            if isinstance(off_obj, str):
                p.write_text(off_obj, encoding="utf-8")
            else:
                p.write_text(json.dumps(off_obj), encoding="utf-8")
            try:
                compare_against_off_json(p, cur_obj, lock_w, lock_j, expected_suite_sha=suite_sha)
            except AssertionError as exc:
                msg = str(exc)
                require(want_substr in msg, f"self-test {name} wrong error: {msg!r} (expected {want_substr!r})")
                results.append({"case": name, "kind": "negative", "passed": True, "error": msg[:160]})
                return
            raise AssertionError(f"self-test {name} unexpectedly PASSED instead of rejecting!")

        def check_expect_pass(name: str, off_obj: dict, cur_obj: dict, lock_w: str, lock_j: str):
            p = tmp / f"{name}.json"
            p.write_text(json.dumps(off_obj), encoding="utf-8")
            compare_against_off_json(p, cur_obj, lock_w, lock_j, expected_suite_sha=suite_sha)
            results.append({"case": name, "kind": "positive", "passed": True})

        rel_off = mk_payload("off", False, off_wasm, rel_js)
        rel_on = mk_payload("on", False, on_wasm, rel_js)
        diag_off = mk_payload("off", True, off_wasm, diag_js)
        diag_on = mk_payload("on", True, on_wasm, diag_js)

        # Positive cases: same mode, distinct OFF vs ON
        check_expect_pass("pos_valid_release_off_vs_on", rel_off, rel_on, off_wasm, rel_js)
        check_expect_pass("pos_valid_diag_off_vs_on", diag_off, diag_on, off_wasm, diag_js)

        # Negative cases: every required rejection category
        check_expect_reject("neg_self_compare_same_wasm_sha", rel_off, mk_payload("on", False, off_wasm, rel_js), off_wasm, rel_js, "self-comparison rejected")
        check_expect_reject("neg_wrong_off_wasm_sha", rel_off, rel_on, other_sha, rel_js, "baseline digest mismatch")
        check_expect_reject("neg_wrong_off_js_sha", rel_off, rel_on, off_wasm, other_sha, "baseline digest mismatch")
        no_id_off = json.loads(json.dumps(rel_off))
        del no_id_off["identity"]
        check_expect_reject("neg_missing_identity", no_id_off, rel_on, off_wasm, rel_js, "missing required 'identity'")
        check_expect_reject("neg_missing_cli_locked_sha", rel_off, rel_on, "", "", "requires valid 64-hex")
        check_expect_reject("neg_corrupt_json_data", "{not-valid-json", rel_on, off_wasm, rel_js, "corrupt/unreadable JSON")
        check_expect_reject("neg_mode_mismatch_release_vs_diag", diag_off, rel_on, off_wasm, diag_js, "buildMode mismatch")
        check_expect_reject("neg_mode_mismatch_off_label_is_on", mk_payload("on", False, off_wasm, rel_js), rel_on, off_wasm, rel_js, "baseline must be expectedNumericFastPath='off'")
        check_expect_reject("neg_mode_mismatch_cur_label_is_off", rel_off, mk_payload("off", False, on_wasm, rel_js), off_wasm, rel_js, "current run must be expectedNumericFastPath='on'")
        check_expect_reject("neg_suite_sha_mismatch", mk_payload("off", False, off_wasm, rel_js, s_sha=other_sha), rel_on, off_wasm, rel_js, "suite SHA-256 mismatch")
        check_expect_reject("neg_diag_forged_off_label_on_counters", mk_payload("off", True, off_wasm, diag_js, fake_diag_on=True), diag_on, off_wasm, diag_js, "failed OFF fallback counter check")
        check_expect_reject("neg_semantic_diff_detected", rel_off, mk_payload("on", False, on_wasm, rel_js, mutate_case=True), off_wasm, rel_js, "Semantic diff vs OFF baseline")

    return {"ok": True, "suiteSha256": suite_sha, "total": len(results), "cases": results}


def main():
    if not __debug__:
        print(
            "[FAIL] run-minigame-p3-2b-numeric-emit refuses to run under Python -O (optimized mode disables assert).",
            file=sys.stderr,
        )
        sys.exit(2)

    ap = argparse.ArgumentParser(
        description="Portable colocated P3.2b 1-arg numeric emitSignal semantic & diag verification suite"
    )
    ap.add_argument("--wasm", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_WASM", ""))
    ap.add_argument("--js", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_JS", ""))
    ap.add_argument("--wasm-sha", default="")
    ap.add_argument("--js-sha", default="")
    ap.add_argument("--web-h5-dir", default=os.environ.get("GODOTTSX_COLOCATED_FIXTURE_WEB_H5", ""))
    ap.add_argument("--chrome-exe", default=os.environ.get("GODOTTSX_CHROME_EXE", ""))
    ap.add_argument("--engines", default="chrome,webkit")
    ap.add_argument("--packs", default="single,split")
    ap.add_argument("--require-fixture", action="store_true")
    ap.add_argument("--diag-mode", action="store_true")
    ap.add_argument("--expect-numeric-fast-path", choices=("off", "on"), default="")
    ap.add_argument("--compare-off-json", default="")
    ap.add_argument("--compare-off-wasm-sha", default="")
    ap.add_argument("--compare-off-js-sha", default="")
    ap.add_argument("--self-test-compare", action="store_true")
    ap.add_argument("--json-out", default="")
    args = ap.parse_args()

    if args.self_test_compare:
        st_res = run_compare_gate_self_tests()
        if args.json_out:
            out_path = Path(args.json_out)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            out_path.write_text(json.dumps(st_res, indent=2) + "\n", encoding="utf-8")
        print(f"[PASS] compare_against_off_json self-tests passed ({st_res['total']}/{st_res['total']})")
        return

    if args.diag_mode and not args.expect_numeric_fast_path:
        print(
            "[FAIL] --diag-mode requires explicit --expect-numeric-fast-path {off|on}.",
            file=sys.stderr,
        )
        sys.exit(2)
    if args.compare_off_json and not args.expect_numeric_fast_path:
        print(
            "[FAIL] --compare-off-json requires explicit --expect-numeric-fast-path {off|on}.",
            file=sys.stderr,
        )
        sys.exit(2)
    expect_fast = args.expect_numeric_fast_path or "off"

    want_off_wasm_sha = args.compare_off_wasm_sha.strip().lower()
    want_off_js_sha = args.compare_off_js_sha.strip().lower()
    if args.compare_off_json:
        if not (_is_hex64(want_off_wasm_sha) and _is_hex64(want_off_js_sha)):
            print(
                "[FAIL] --compare-off-json requires explicit 64-hex --compare-off-wasm-sha and --compare-off-js-sha.",
                file=sys.stderr,
            )
            sys.exit(2)

    want_wasm_sha = args.wasm_sha.strip().lower()
    want_js_sha = args.js_sha.strip().lower()
    if bool(want_wasm_sha) != bool(want_js_sha):
        print("[FAIL] --wasm-sha and --js-sha must be provided together as a pair.", file=sys.stderr)
        sys.exit(2)
    if want_wasm_sha:
        for flag_name, digest in (("--wasm-sha", want_wasm_sha), ("--js-sha", want_js_sha)):
            if len(digest) != 64 or any(ch not in "0123456789abcdef" for ch in digest):
                print(
                    f"[FAIL] {flag_name} must be a 64-character lowercase/uppercase hex SHA-256 digest.",
                    file=sys.stderr,
                )
                sys.exit(2)

    wasm_path = Path(args.wasm) if args.wasm else None
    js_path = Path(args.js) if args.js else None
    web_h5_dir = Path(args.web_h5_dir) if args.web_h5_dir else None

    if (
        not wasm_path
        or not js_path
        or not web_h5_dir
        or not wasm_path.exists()
        or not js_path.exists()
        or not web_h5_dir.exists()
    ):
        print(
            "[SKIPPED] run-minigame-p3-2b-numeric-emit: explicit colocated fixture (--wasm/--js/--web-h5-dir) not provided."
        )
        sys.exit(2 if args.require_fixture else 0)

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        print(f"[SKIPPED] playwright not installed: {exc}")
        sys.exit(2 if args.require_fixture else 0)

    engines = [e.strip() for e in args.engines.split(",") if e.strip()]
    packs = [pk.strip() for pk in args.packs.split(",") if pk.strip()]
    if not engines or not packs:
        raise SystemExit("engines and packs must be non-empty")
    for pk in packs:
        if pk not in ("single", "split"):
            raise SystemExit(f"Unsupported pack mode: {pk}")

    wasm_sha = file_sha256(wasm_path)
    js_sha = file_sha256(js_path)
    if want_wasm_sha and wasm_sha != want_wasm_sha:
        print(f"[FAIL] --wasm-sha mismatch: actual={wasm_sha} expected={want_wasm_sha}", file=sys.stderr)
        sys.exit(2)
    if want_js_sha and js_sha != want_js_sha:
        print(f"[FAIL] --js-sha mismatch: actual={js_sha} expected={want_js_sha}", file=sys.stderr)
        sys.exit(2)

    client_bytes = build_client_browser_js()
    suite_sha = file_sha256(Path(__file__).resolve())

    summary_payload = {
        "suite": "run-minigame-p3-2b-numeric-emit",
        "diagMode": bool(args.diag_mode),
        "expectNumericFastPath": expect_fast,
        "identity": {
            "schemaVersion": 2,
            "suite": "run-minigame-p3-2b-numeric-emit",
            "suiteSha256": suite_sha,
            "buildMode": "diag" if args.diag_mode else "release",
            "diagMode": bool(args.diag_mode),
            "expectedNumericFastPath": expect_fast,
            "wasmSha256": wasm_sha,
            "jsSha256": js_sha,
        },
        "fixture": {
            "wasmName": wasm_path.name,
            "wasmBytes": wasm_path.stat().st_size,
            "wasmSha256": wasm_sha,
            "jsName": js_path.name,
            "jsBytes": js_path.stat().st_size,
            "jsSha256": js_sha,
            "shaVerifiedByCli": bool(want_wasm_sha),
        },
        "enginesRequested": engines,
        "packsRequested": packs,
        "compiler": None,
        "sessions": {},
    }

    with tempfile.TemporaryDirectory(prefix="godottsx-p3-2b-num-") as scratch:
        suite_dir = Path(scratch)
        proj = suite_dir / "proj_p32b"
        (proj / "scripts" / "ts").mkdir(parents=True)
        (proj / "project.godot").write_text(
            'config_version=5\n[application]\nconfig/name="p3_2b_numeric_emit"\n',
            encoding="utf-8",
        )
        (proj / "scripts" / "ts" / "01_numeric_emit.ts").write_text(SUITE_TS, encoding="utf-8")

        cp = subprocess.run(
            ["node", "-e", COMPILE_DRIVER_JS, str(proj), str(suite_dir / "p32b")],
            cwd=str(REPO_ROOT),
            capture_output=True,
            check=False,
        )
        stdout_text = cp.stdout.decode("utf-8", errors="strict")
        stderr_text = cp.stderr.decode("utf-8", errors="strict")
        if cp.returncode != 0:
            raise RuntimeError(
                f"Hot-update bundle compile driver failed (rc={cp.returncode}):\n"
                f"stderr:\n{stderr_text}\nstdout:\n{stdout_text}"
            )
        lines = [ln for ln in stdout_text.splitlines() if ln.strip()]
        if not lines:
            raise RuntimeError(f"Hot-update bundle compile driver produced empty stdout (stderr={stderr_text!r})")
        summary_payload["compiler"] = json.loads(lines[-1])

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
                            browser_ver = browser.version
                            for pack_mode in packs:
                                ctx = browser.new_context(viewport={"width": 640, "height": 480})
                                page = ctx.new_page()
                                try:
                                    res = run_browser_session(page, base, pack_mode, args.diag_mode)
                                finally:
                                    ctx.close()
                                sess_key = f"{engine}_{pack_mode}"
                                summary_payload["sessions"][sess_key] = {
                                    "engine": engine,
                                    "browserVersion": browser_ver,
                                    "packMode": pack_mode,
                                    **res,
                                }
                                assert_session_results(engine, pack_mode, args.diag_mode, expect_fast, res)
                                print(
                                    f"[PASS] {engine} ({browser_ver}) pack={pack_mode} diag={args.diag_mode} "
                                    f"expectFast={args.expect_numeric_fast_path or 'n/a'} "
                                    f"cases={len(res['cases'])} pageErrors=0",
                                    flush=True,
                                )
                        finally:
                            browser.close()
            finally:
                server.shutdown()

    expected_sessions = {f"{e}_{pk}" for e in engines for pk in packs}
    if set(summary_payload["sessions"].keys()) != expected_sessions:
        raise AssertionError(
            f"Incomplete sessions: got={sorted(summary_payload['sessions'].keys())} expected={sorted(expected_sessions)}"
        )

    if args.compare_off_json:
        compare_against_off_json(
            Path(args.compare_off_json),
            summary_payload,
            want_off_wasm_sha,
            want_off_js_sha,
            expected_suite_sha=suite_sha,
        )
        print(f"[PASS] exact semantic parity verified against OFF JSON: {args.compare_off_json}", flush=True)

    if args.json_out:
        out_path = Path(args.json_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(summary_payload, indent=2) + "\n", encoding="utf-8")

    print("[PASS] run-minigame-p3-2b-numeric-emit")


if __name__ == "__main__":
    main()
