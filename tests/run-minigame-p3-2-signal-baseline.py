#!/usr/bin/env python3
"""
Portable semantic & diagnostic baseline suite for synchronous fixed-name 0/1-arg
signals on real mounted `@gdclass` `_process` instances in colocated Godot Web
+ full SDK mode (B5-P32A-SIGNAL-BASELINE/R1).

Coverage summary (complements without duplicating existing signal suites such as
`tests/run-minigame-quickjs-hotpath-colocated-behavior.py` Groups 2 and 10-13):
  - Compiler observation probe (normal compile diagnostics / TVM symbol listing;
    observed current status only, not a permanent future contract).
  - Group A (Core mounted `@gdclass` `_process` matrix on real SceneTree nodes):
      A1. No-signal equal-compute control (`Node2D.rotate`, TVM-compiled)
      A2. Built-in 0-arg `Timer.timeout` (0-listener vs with-listener + return codes)
      A3. Built-in 0-arg `Node2D.visibility_changed` (0-listener vs with-listener)
      A4. Built-in 1-arg Object `Area3D.body_entered` with live `Node3D` payload
          (verifies exact `ObjectID` & `name`)
      A5. Registered custom 1-arg numeric signal `p32a_num` via `addUserSignal`
          (verifies `hasUserSignal` & exact numeric values received)
      A6. Mixed sync read/write on `Node2D.visibility_changed` (pre-emit writes
          visible to callback; callback mutates both script field & node property;
          post-emit half immediately reads both mutations; exact ordered trace)
      A7. Mixed sync read/write on `Area3D.body_entered` (same bidirectional sync
          visibility with live `Node3D` payload)
      A8. Real Godot `SceneTree` lifecycle `_process` frames (`setProcess(true)`)
          emitting and dispatching synchronously
  - Group B (Reentrancy, mid-callback disconnect, shared-ID peer survival,
             and listener exception semantics):
      B1. Single-level synchronous reentrancy (exact nested trace, zero drop/replay/
          coalesce/defer)
      B2. Mid-callback disconnect of one route while peer listener on same node
          and peer node sharing the same callback ID continue firing synchronously
      B3. Listener exception semantics for both typed-signal callback and
          `Object.connect` JS function listener (captures actual SDK semantics
          including `lastError` without assuming outward throw)
  - Group C (Negative & edge cases, zero double-evaluation):
      C1. Disposed receiver (`JSB_OBJECT_DISPOSED`)
      C2. Disposed payload object on `Area3D.body_entered`
      C3. Dynamic signal name (`"time" + "out"`) and nonexistent signal name
      C4. Prototype `emitSignal` replacement & restore (single call, zero double-eval)
      C5. Own throwing `emitSignal` getter on mounted receiver (single eval)
      C6. Custom arg conversion (`toGodotVariant`, `{ toString }`, `{ valueOf }`)
          with single-eval verification
      C7. Unsupported / multi-arg counts (2-arg custom signal, extra args on 0-arg
          built-in signal, >max-args `GODOTTSX_TYPED_MAX_ARGS` boundary)
  - Optional `--diag-mode`: verifies per-scenario colocated diag counters
    (`instanceTickCalls`, `instanceTickTvmDirectTicks`, `instanceTickQjsTicks`,
    `directLifecycleTicks`, `qjsFastEmitSignal`, `qjsFastEmitSignalFallback`,
    `qjsTypedMethodCall`, `qjsSignalDispatch`, `qjsFastPropGet`, `qjsFastPropSet`)
    and post-cleanup `sdkSignal* == 0`.

When no explicit fixture is provided via CLI args / environment variables, this
script reports SKIPPED (exit 0, or exit 2 when `--require-fixture` is set).
"""

import argparse
import hashlib
import http.server
import json
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]

SUITE_TS = r"""
import {
  Area3D,
  ClassDB,
  Engine,
  GodotBehaviour,
  Node,
  Node2D,
  Node3D,
  SceneTree,
  Timer,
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
  const m = msg.match(/(JSB_[A-Z0-9_]+|GODOTTSX_[A-Z0-9_]+|P32A_[A-Z0-9_]+)/g);
  return {
    name,
    code: m && m.length > 0 ? m.join(":") : "",
    message: msg.slice(0, 160),
  };
}

function findEmitSignalProtoHolder(sampleObj: any): { holder: any; desc: PropertyDescriptor } {
  let cur = Object.getPrototypeOf(sampleObj);
  while (cur) {
    const desc = Object.getOwnPropertyDescriptor(cur, "emitSignal");
    if (desc) {
      return { holder: cur, desc };
    }
    cur = Object.getPrototypeOf(cur);
  }
  throw new Error("emitSignal descriptor not found on prototype chain");
}

// ---------------------------------------------------------------------------
// Mounted @gdclass classes for Group A / B / C
// ---------------------------------------------------------------------------

@gdclass({ name: "P32aControlRotate", base: "Node2D" })
export class P32aControlRotate extends GodotBehaviour<Node2D> {
  _process(delta: number): void {
    this.owner.rotate(delta);
  }
}

@gdclass({ name: "P32aEmit0Timer", base: "Timer" })
export class P32aEmit0Timer extends GodotBehaviour<Timer> {
  emitCount = 0;
  lastEmitRc = -999;
  emitRcs: number[] = [];

  _process(_delta: number): void {
    const rc = Number(this.owner.emitSignal("timeout"));
    this.lastEmitRc = rc;
    this.emitRcs.push(rc);
    this.emitCount += 1;
  }
}

@gdclass({ name: "P32aEmit0Node2D", base: "Node2D" })
export class P32aEmit0Node2D extends GodotBehaviour<Node2D> {
  emitCount = 0;
  lastEmitRc = -999;
  emitRcs: number[] = [];
  cbField = 0;
  trace: string[] = [];

  _process(delta: number): void {
    this.owner.rotate(delta);
    this.trace.push("pre:" + this.emitCount);
    const rc = Number(this.owner.emitSignal("visibility_changed"));
    this.lastEmitRc = rc;
    this.emitRcs.push(rc);
    this.emitCount += 1;
    this.trace.push("post:" + (this.emitCount - 1) + ":rc=" + rc);
  }
}

@gdclass({ name: "P32aEmit1AreaObj", base: "Area3D" })
export class P32aEmit1AreaObj extends GodotBehaviour<Area3D> {
  payload: Node3D | null = null;
  emitCount = 0;
  lastEmitRc = -999;
  emitRcs: number[] = [];

  _process(_delta: number): void {
    const rc = Number(this.owner.emitSignal("body_entered", this.payload as any));
    this.lastEmitRc = rc;
    this.emitRcs.push(rc);
    this.emitCount += 1;
  }
}

@gdclass({ name: "P32aEmit1CustomNum", base: "Node2D" })
export class P32aEmit1CustomNum extends GodotBehaviour<Node2D> {
  amount = 0;
  emitCount = 0;
  lastEmitRc = -999;
  emitRcs: number[] = [];

  _process(delta: number): void {
    this.amount += delta;
    const rc = Number(this.owner.emitSignal("p32a_num", this.amount));
    this.lastEmitRc = rc;
    this.emitRcs.push(rc);
    this.emitCount += 1;
  }
}

@gdclass({ name: "P32aMixedEmit0", base: "Node2D" })
export class P32aMixedEmit0 extends GodotBehaviour<Node2D> {
  stepCount = 0;
  preField = 0;
  cbField = 0;
  postSum = 0;
  lastEmitRc = -999;
  trace: string[] = [];

  _process(delta: number): void {
    this.owner.rotate(delta);
    this.preField = (this.stepCount + 1) * 10;
    this.trace.push(
      "pre:" + this.stepCount + ":rot=" + r4(this.owner.rotation) + ":preF=" + this.preField
    );
    const rc = Number(this.owner.emitSignal("visibility_changed"));
    this.lastEmitRc = rc;
    const rotAfter = r4(this.owner.rotation);
    this.postSum = r4(this.postSum + this.cbField + rotAfter);
    this.trace.push(
      "post:" + this.stepCount + ":rot=" + rotAfter + ":cbF=" + this.cbField + ":rc=" + rc
    );
    this.stepCount += 1;
  }
}

@gdclass({ name: "P32aMixedEmit1AreaObj", base: "Area3D" })
export class P32aMixedEmit1AreaObj extends GodotBehaviour<Area3D> {
  payload: Node3D | null = null;
  stepCount = 0;
  preField = 0;
  cbField = 0;
  postSum = 0;
  lastEmitRc = -999;
  trace: string[] = [];

  _process(delta: number): void {
    const p0 = this.owner.position;
    this.owner.position = new Vector3(p0.x + delta, p0.y, p0.z);
    this.preField = (this.stepCount + 1) * 100;
    this.trace.push(
      "pre:" + this.stepCount + ":px=" + r4(this.owner.position.x) + ":preF=" + this.preField
    );
    const rc = Number(this.owner.emitSignal("body_entered", this.payload as any));
    this.lastEmitRc = rc;
    const pxAfter = r4(this.owner.position.x);
    this.postSum = r4(this.postSum + this.cbField + pxAfter);
    this.trace.push(
      "post:" + this.stepCount + ":px=" + pxAfter + ":cbF=" + this.cbField + ":rc=" + rc
    );
    this.stepCount += 1;
  }
}

// ---------------------------------------------------------------------------
// Real SceneTree mount helper (matches run-minigame-p3-1a-colocated-behavior)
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

function findSceneParentAndRuntimePath(): {
  parent: Node;
  runtimeRel: string;
  manifestPath: string;
} {
  const defaultManifestPath = "res://game-ts/godottsx.bundle.json";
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
        const snap: any = (ch as any).call("get_runtime_snapshot");
        if (!snap || typeof snap !== "object" || Array.isArray(snap)) {
          throw new TypeError("P32A_MANIFEST_SNAPSHOT_INVALID: expected Dictionary/object from get_runtime_snapshot");
        }
        const lbm: any =
          typeof snap.get === "function" ? snap.get("loadedBundleManifest") : snap.loadedBundleManifest;
        let manifestPath = defaultManifestPath;
        if (lbm !== null && lbm !== undefined) {
          if (typeof lbm !== "object" || Array.isArray(lbm)) {
            throw new TypeError("P32A_MANIFEST_SNAPSHOT_INVALID: expected Dictionary/object for loadedBundleManifest");
          }
          const rawManifestPath: any =
            typeof lbm.get === "function" ? lbm.get("manifestPath") : lbm.manifestPath;
          if (rawManifestPath !== null && rawManifestPath !== undefined) {
            if (typeof rawManifestPath !== "string") {
              throw new TypeError(
                "P32A_MANIFEST_PATH_INVALID_TYPE: expected string manifestPath, got " + typeof rawManifestPath
              );
            }
            const trimmed = rawManifestPath.trim();
            if (trimmed.length > 0) {
              manifestPath = trimmed;
            }
          }
        }
        return { parent: cur, runtimeRel: "../../GodotTSXRuntime", manifestPath };
      }
      queue.push(ch);
    }
  }
  return { parent: root, runtimeRel: "../../GodotTSXRuntime", manifestPath: defaultManifestPath };
}

interface MountedHandle {
  container: Node3D;
  node: any;
  instId: number;
  inst: any;
  extras: Node[];
  cleanups: Array<() => void>;
}

let activeMount: MountedHandle | null = null;

function createBaseNode(baseClass: string): any {
  if (baseClass === "Timer") return new Timer();
  if (baseClass === "Area3D") return new Area3D();
  if (baseClass === "Node3D") return new Node3D();
  return new Node2D();
}

function mountGdClass(className: string, baseClass: string, enableProcess: boolean): MountedHandle {
  teardownActive();
  const { parent, runtimeRel, manifestPath } = findSceneParentAndRuntimePath();
  const container = new Node3D();
  container.name = "P32aMount_" + className;
  parent.addChild(container);
  beginCollect();
  const srcText = [
    "@gdclass({ name: '" +
      className +
      "', base: '" +
      baseClass +
      "', manifest: " +
      JSON.stringify(manifestPath) +
      ", runtime: '" +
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
  node.setProcess(Boolean(enableProcess));
  const { ids, insts } = endCollect();
  const instId = ids[0] ?? -1;
  const inst = insts[0] ?? null;
  if (!(instId > 0) || !inst) {
    parent.removeChild(container);
    container.free();
    throw new Error("mountGdClass failed for " + className + " instId=" + instId);
  }
  activeMount = { container, node, instId, inst, extras: [], cleanups: [] };
  return activeMount;
}

export function teardownActive(): string {
  if (!activeMount) return "ok";
  const m = activeMount;
  activeMount = null;
  for (let i = m.cleanups.length - 1; i >= 0; i--) {
    try {
      m.cleanups[i]();
    } catch (_e) {
      // cleanup best-effort
    }
  }
  try {
    const p = m.container.getParent();
    if (p) p.removeChild(m.container);
    m.container.free();
  } catch (_e) {
    // node may already have been freed in negative test
  }
  return "ok";
}

export function getMeta(): Record<string, any> {
  const gd: any = g.__jb_gdclasses || {};
  const slotOf = (name: string) =>
    typeof gd[name]?.__tvmUpdateSlot === "number" ? gd[name].__tvmUpdateSlot : -1;
  return {
    controlRotateSlot: slotOf("P32aControlRotate"),
    emit0TimerSlot: slotOf("P32aEmit0Timer"),
    emit0Node2DSlot: slotOf("P32aEmit0Node2D"),
    emit1AreaObjSlot: slotOf("P32aEmit1AreaObj"),
    emit1CustomNumSlot: slotOf("P32aEmit1CustomNum"),
    mixedEmit0Slot: slotOf("P32aMixedEmit0"),
    mixedEmit1AreaObjSlot: slotOf("P32aMixedEmit1AreaObj"),
  };
}

// ---------------------------------------------------------------------------
// Scenario setups & readers driven by host page so jb_hu_tick_instance_n and
// jb_hu_p3_diag_control bracket ONLY the exact target tick window!
// ---------------------------------------------------------------------------

let cbHits = 0;
let cbTrace: string[] = [];
let cbReceivedIds: string[] = [];
let cbReceivedNames: string[] = [];
let cbReceivedNums: number[] = [];
let cbPeerHits = 0;
let cbPeerB = 0;

function resetObs(): void {
  cbHits = 0;
  cbTrace = [];
  cbReceivedIds = [];
  cbReceivedNames = [];
  cbReceivedNums = [];
  cbPeerHits = 0;
  cbPeerB = 0;
}

export function setupA1ControlRotate(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aControlRotate", "Node2D", false);
  m.node.rotation = 0;
  return { instId: m.instId };
}

export function readA1ControlRotate(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  return { rotation: r4(activeMount.node.rotation) };
}

export function setupA2Emit0Timer(withListener: boolean): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aEmit0Timer", "Timer", false);
  if (withListener) {
    const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
    const cbId = registerTypedSignalCallback(() => {
      cbHits += 1;
    });
    m.node.connectTimeout(cbId);
    m.cleanups.push(() => {
      try {
        (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
      } catch (_e) {}
      unregisterTypedSignalCallback(cbId);
    });
  }
  return { instId: m.instId };
}

export function readA2Emit0Timer(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aEmit0Timer;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    emitRcs: inst.emitRcs.slice(),
    cbHits,
  };
}

export function setupA3Emit0Node2D(withListener: boolean): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aEmit0Node2D", "Node2D", false);
  m.node.rotation = 0;
  if (withListener) {
    const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
    const cbId = registerTypedSignalCallback(() => {
      cbHits += 1;
      m.inst.trace.push("cb:" + cbHits);
    });
    m.node.connectVisibilityChanged(cbId);
    m.cleanups.push(() => {
      try {
        (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
      } catch (_e) {}
      unregisterTypedSignalCallback(cbId);
    });
  }
  return { instId: m.instId };
}

export function readA3Emit0Node2D(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aEmit0Node2D;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    emitRcs: inst.emitRcs.slice(),
    rotation: r4(activeMount.node.rotation),
    cbHits,
    trace: inst.trace.slice(),
  };
}

export function setupA4Emit1AreaObj(withListener: boolean): {
  instId: number;
  expectedBodyId: string;
} {
  resetObs();
  const m = mountGdClass("P32aEmit1AreaObj", "Area3D", false);
  const body = new Node3D();
  body.name = "P32aHeroBody";
  m.container.addChild(body);
  m.extras.push(body);
  m.inst.payload = body;
  const expectedBodyId = String(body.getInstanceId());
  if (withListener) {
    const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
    const cbId = registerTypedSignalCallback((arg: any) => {
      cbHits += 1;
      cbReceivedIds.push(arg ? String(arg.getInstanceId()) : "null");
      cbReceivedNames.push(arg ? String(arg.name) : "null");
    });
    m.node.connectBodyEntered(cbId);
    m.cleanups.push(() => {
      try {
        (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
      } catch (_e) {}
      unregisterTypedSignalCallback(cbId);
    });
  }
  return { instId: m.instId, expectedBodyId };
}

export function readA4Emit1AreaObj(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aEmit1AreaObj;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    emitRcs: inst.emitRcs.slice(),
    cbHits,
    receivedIds: cbReceivedIds.slice(),
    receivedNames: cbReceivedNames.slice(),
  };
}

export function setupA5Emit1CustomNum(withListener: boolean): {
  instId: number;
  hasUserSignal: boolean;
  hasSignal: boolean;
} {
  resetObs();
  const m = mountGdClass("P32aEmit1CustomNum", "Node2D", false);
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const hasUserSignal = Boolean(m.node.hasUserSignal("p32a_num"));
  const hasSignal = Boolean(m.node.hasSignal("p32a_num"));
  if (withListener) {
    const fn = (val: any) => {
      cbHits += 1;
      cbReceivedNums.push(r4(Number(val)));
    };
    const connRc = Number(m.node.connect("p32a_num", fn as any, 0));
    if (connRc !== 0) {
      throw new Error("connect p32a_num failed rc=" + connRc);
    }
    m.cleanups.push(() => {
      try {
        m.node.disconnect("p32a_num", fn as any);
      } catch (_e) {}
    });
  }
  return { instId: m.instId, hasUserSignal, hasSignal };
}

export function readA5Emit1CustomNum(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aEmit1CustomNum;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    emitRcs: inst.emitRcs.slice(),
    amount: r4(inst.amount),
    cbHits,
    receivedNums: cbReceivedNums.slice(),
  };
}

export function setupA6MixedEmit0(withListener: boolean): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aMixedEmit0", "Node2D", false);
  m.node.rotation = 0;
  if (withListener) {
    const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
    const cbId = registerTypedSignalCallback(() => {
      cbHits += 1;
      const inst = m.inst as P32aMixedEmit0;
      const seenRot = r4(m.node.rotation);
      const seenPre = inst.preField;
      inst.trace.push("cb:" + inst.stepCount + ":seenRot=" + seenRot + ":seenPreF=" + seenPre);
      // Mutate BOTH script field and Godot node property synchronously inside callback
      inst.cbField += 100;
      m.node.rotate(0.5);
    });
    m.node.connectVisibilityChanged(cbId);
    m.cleanups.push(() => {
      try {
        (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
      } catch (_e) {}
      unregisterTypedSignalCallback(cbId);
    });
  }
  return { instId: m.instId };
}

export function readA6MixedEmit0(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aMixedEmit0;
  return {
    stepCount: inst.stepCount,
    preField: inst.preField,
    cbField: inst.cbField,
    postSum: inst.postSum,
    lastEmitRc: inst.lastEmitRc,
    rotation: r4(activeMount.node.rotation),
    cbHits,
    trace: inst.trace.slice(),
  };
}

export function setupA7MixedEmit1AreaObj(withListener: boolean): {
  instId: number;
  expectedBodyId: string;
} {
  resetObs();
  const m = mountGdClass("P32aMixedEmit1AreaObj", "Area3D", false);
  m.node.position = new Vector3(0, 0, 0);
  const body = new Node3D();
  body.name = "P32aMixedBody";
  m.container.addChild(body);
  m.extras.push(body);
  m.inst.payload = body;
  const expectedBodyId = String(body.getInstanceId());
  if (withListener) {
    const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
    const cbId = registerTypedSignalCallback((arg: any) => {
      cbHits += 1;
      const inst = m.inst as P32aMixedEmit1AreaObj;
      const gotId = arg ? String(arg.getInstanceId()) : "null";
      const seenPx = r4(m.node.position.x);
      cbReceivedIds.push(gotId);
      inst.trace.push(
        "cb:" +
          inst.stepCount +
          ":seenPx=" +
          seenPx +
          ":seenPreF=" +
          inst.preField +
          ":idMatch=" +
          (gotId === expectedBodyId)
      );
      inst.cbField += 1000;
      const p = m.node.position;
      m.node.position = new Vector3(p.x + 1.0, p.y, p.z);
    });
    m.node.connectBodyEntered(cbId);
    m.cleanups.push(() => {
      try {
        (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
      } catch (_e) {}
      unregisterTypedSignalCallback(cbId);
    });
  }
  return { instId: m.instId, expectedBodyId };
}

export function readA7MixedEmit1AreaObj(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aMixedEmit1AreaObj;
  return {
    stepCount: inst.stepCount,
    preField: inst.preField,
    cbField: inst.cbField,
    postSum: inst.postSum,
    lastEmitRc: inst.lastEmitRc,
    posX: r4(activeMount.node.position.x),
    cbHits,
    receivedIds: cbReceivedIds.slice(),
    trace: inst.trace.slice(),
  };
}

export function setupA8RealLifecycleEmit0(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aEmit0Node2D", "Node2D", true);
  m.node.rotation = 0;
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
  const cbId = registerTypedSignalCallback(() => {
    cbHits += 1;
  });
  m.node.connectVisibilityChanged(cbId);
  m.cleanups.push(() => {
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
    } catch (_e) {}
    unregisterTypedSignalCallback(cbId);
  });
  return { instId: m.instId };
}

export function readA8RealLifecycleEmit0(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aEmit0Node2D;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    cbHits,
    rotation: r4(activeMount.node.rotation),
  };
}

// ---------------------------------------------------------------------------
// Group B: Reentrancy, mid-callback disconnect + shared ID, listener exception
// ---------------------------------------------------------------------------

export function setupB1Reentrancy(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aEmit0Node2D", "Node2D", false);
  m.node.rotation = 0;
  let depth = 0;
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
  const cbId = registerTypedSignalCallback(() => {
    const curDepth = depth;
    depth += 1;
    cbHits += 1;
    m.inst.trace.push("enter:" + curDepth);
    if (curDepth === 0) {
      const innerRc = Number(m.node.emitSignal("visibility_changed"));
      m.inst.trace.push("innerRc:" + innerRc);
    } else if (curDepth === 1) {
      m.node.rotate(1.0);
      m.inst.cbField += 7;
    }
    m.inst.trace.push("exit:" + curDepth);
    depth -= 1;
  });
  m.node.connectVisibilityChanged(cbId);
  m.cleanups.push(() => {
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
    } catch (_e) {}
    unregisterTypedSignalCallback(cbId);
  });
  return { instId: m.instId };
}

export function readB1Reentrancy(): Record<string, any> {
  if (!activeMount) throw new Error("no active mount");
  const inst = activeMount.inst as P32aEmit0Node2D;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    cbHits,
    cbField: inst.cbField,
    rotation: r4(activeMount.node.rotation),
    trace: inst.trace.slice(),
  };
}

let b2PeerNode: Timer | null = null;
let b2SharedId = "";
let b2PeerId = "";

export function setupB2MidCallbackDisconnectSharedId(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aEmit0Timer", "Timer", false);
  const timerB = new Timer();
  timerB.name = "TimerB_SharedPeer";
  m.container.addChild(timerB);
  m.extras.push(timerB);
  b2PeerNode = timerB;

  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  let disconnectedOnce = false;
  const sharedId = registerTypedSignalCallback(() => {
    cbHits += 1;
    cbTrace.push("shared:" + cbHits);
    if (!disconnectedOnce) {
      disconnectedOnce = true;
      // Disconnect timerA's route for sharedId mid-callback; timerA's peerId AND timerB's sharedId must remain alive
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, sharedId);
      cbTrace.push("disconnectedA");
    }
  });
  const peerId = registerTypedSignalCallback(() => {
    cbPeerHits += 1;
    cbTrace.push("peer:" + cbPeerHits);
  });
  b2SharedId = sharedId;
  b2PeerId = peerId;

  m.node.connectTimeout(sharedId);
  m.node.connectTimeout(peerId);
  timerB.connectTimeout(sharedId);

  m.cleanups.push(() => {
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, sharedId);
    } catch (_e) {}
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, peerId);
    } catch (_e) {}
    try {
      (timerB.toNativeTypedObject() as any).disconnectSignal(sigId, sharedId);
    } catch (_e) {}
    unregisterTypedSignalCallback(sharedId);
    unregisterTypedSignalCallback(peerId);
    b2PeerNode = null;
    b2SharedId = "";
    b2PeerId = "";
  });
  return { instId: m.instId };
}

export function triggerB2PeerTimerAndRead(): Record<string, any> {
  if (!activeMount || !b2PeerNode) throw new Error("B2 not active");
  const aStillConnectedShared = Boolean(activeMount.node.isTimeoutConnected(b2SharedId));
  const aStillConnectedPeer = Boolean(activeMount.node.isTimeoutConnected(b2PeerId));
  const bStillConnectedShared = Boolean(b2PeerNode.isTimeoutConnected(b2SharedId));
  const peerBRc = Number(b2PeerNode.emitSignal("timeout"));
  const inst = activeMount.inst as P32aEmit0Timer;
  return {
    aEmitCount: inst.emitCount,
    aEmitRcs: inst.emitRcs.slice(),
    aStillConnectedShared,
    aStillConnectedPeer,
    bStillConnectedShared,
    peerBRc,
    sharedHits: cbHits,
    peerHits: cbPeerHits,
    trace: cbTrace.slice(),
  };
}

export function runB3ListenerExceptionTyped(): Record<string, any> {
  resetObs();
  const m = mountGdClass("P32aEmit0Node2D", "Node2D", false);
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
  let throwCbHits = 0;
  let peerCbHits = 0;
  const throwId = registerTypedSignalCallback(() => {
    throwCbHits += 1;
    m.inst.trace.push("throwCb");
    throw new Error("P32A_LISTENER_BOOM_TYPED");
  });
  const peerId = registerTypedSignalCallback(() => {
    peerCbHits += 1;
    m.inst.trace.push("peerCb");
  });
  m.node.connectVisibilityChanged(throwId);
  m.node.connectVisibilityChanged(peerId);
  m.cleanups.push(() => {
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, throwId);
    } catch (_e) {}
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, peerId);
    } catch (_e) {}
    unregisterTypedSignalCallback(throwId);
    unregisterTypedSignalCallback(peerId);
  });
  return { instId: m.instId };
}

export function readB3TypedState(): Record<string, any> {
  if (!activeMount) throw new Error("B3 typed not active");
  const inst = activeMount.inst as P32aEmit0Node2D;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    trace: inst.trace.slice(),
  };
}

export function setupB3ListenerExceptionCustomFn(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aEmit1CustomNum", "Node2D", false);
  m.node.addUserSignal("p32a_num", [{ name: "amount", type: 3 }] as any);
  const fnThrow = (v: any) => {
    cbTrace.push("fnThrow:" + r4(Number(v)));
    throw new Error("P32A_LISTENER_BOOM_FN");
  };
  const fnPeer = (v: any) => {
    cbPeerHits += 1;
    cbTrace.push("fnPeer:" + r4(Number(v)));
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

export function readB3CustomFnState(): Record<string, any> {
  if (!activeMount) throw new Error("B3 fn not active");
  const inst = activeMount.inst as P32aEmit1CustomNum;
  return {
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    peerHits: cbPeerHits,
    trace: cbTrace.slice(),
  };
}

// ---------------------------------------------------------------------------
// Group C: Negative & edge cases
// ---------------------------------------------------------------------------

export function setupC1DisposedReceiver(): { instId: number } {
  resetObs();
  const m = mountGdClass("P32aEmit0Timer", "Timer", false);
  // Dispose the mounted instance's bound `owner` handle directly so `_process`'s
  // very first call (`this.owner.emitSignal("timeout")`) hits a disposed receiver.
  m.inst.owner.free();
  return { instId: m.instId };
}

export function callC1DirectAfterFree(): Record<string, any> {
  const detached = new Node2D();
  detached.free();
  try {
    const rc = detached.emitSignal("visibility_changed");
    return { threw: false, rc };
  } catch (e: any) {
    return { threw: true, err: normalizeErr(e) };
  }
}

export function runC2DisposedPayloadArg(): Record<string, any> {
  const area = new Area3D();
  const body = new Node3D();
  body.name = "WillBeDisposed";
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Area3D.body_entered"];
  let hits = 0;
  let argSummary = "not_called";
  const cbId = registerTypedSignalCallback((arg: any) => {
    hits += 1;
    argSummary = arg === null ? "null" : arg === undefined ? "undefined" : typeof arg;
  });
  area.connectBodyEntered(cbId);
  body.free();
  let threw = false;
  let err: any = null;
  let rc: any = null;
  try {
    rc = Number(area.emitSignal("body_entered", body));
  } catch (e: any) {
    threw = true;
    err = normalizeErr(e);
  } finally {
    try {
      (area.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
    } catch (_e) {}
    unregisterTypedSignalCallback(cbId);
    area.free();
  }
  return { threw, err, rc, hits, argSummary };
}

export function runC3DynamicAndNonexistentNames(): Record<string, any> {
  const timer = new Timer();
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  let hits = 0;
  const cbId = registerTypedSignalCallback(() => {
    hits += 1;
  });
  timer.connectTimeout(cbId);
  const dynName = "time" + "out";
  const dynRc = Number(timer.emitSignal(dynName));

  const n2 = new Node2D();
  let missingThrew = false;
  let missingErr: any = null;
  let missingRc: any = null;
  try {
    missingRc = Number(n2.emitSignal("p32a_nonexistent_sig_" + 99));
  } catch (e: any) {
    missingThrew = true;
    missingErr = normalizeErr(e);
  }

  try {
    (timer.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
  } catch (_e) {}
  unregisterTypedSignalCallback(cbId);
  timer.free();
  n2.free();
  return { dynRc, dynHits: hits, missingThrew, missingErr, missingRc };
}

let c4SavedHolder: any = null;
let c4SavedDesc: PropertyDescriptor | null = null;
let c4OverrideHits = 0;

export function setupC4ProtoOverride(): { instId: number } {
  resetObs();
  c4OverrideHits = 0;
  const m = mountGdClass("P32aEmit0Node2D", "Node2D", false);
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
  const cbId = registerTypedSignalCallback(() => {
    cbHits += 1;
  });
  m.node.connectVisibilityChanged(cbId);
  const { holder, desc } = findEmitSignalProtoHolder(m.node);
  c4SavedHolder = holder;
  c4SavedDesc = desc;
  Object.defineProperty(holder, "emitSignal", {
    ...desc,
    value: function (this: any, _sig: string) {
      c4OverrideHits += 1;
      return 777;
    },
  });
  m.cleanups.push(() => {
    if (c4SavedHolder && c4SavedDesc) {
      Object.defineProperty(c4SavedHolder, "emitSignal", c4SavedDesc);
      c4SavedHolder = null;
      c4SavedDesc = null;
    }
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
    } catch (_e) {}
    unregisterTypedSignalCallback(cbId);
  });
  return { instId: m.instId };
}

export function restoreC4ProtoOverride(): string {
  if (c4SavedHolder && c4SavedDesc) {
    Object.defineProperty(c4SavedHolder, "emitSignal", c4SavedDesc);
    c4SavedHolder = null;
    c4SavedDesc = null;
  }
  return "ok";
}

export function readC4ProtoOverride(): Record<string, any> {
  if (!activeMount) throw new Error("C4 not active");
  const inst = activeMount.inst as P32aEmit0Node2D;
  return {
    overrideHits: c4OverrideHits,
    cbHits,
    emitCount: inst.emitCount,
    lastEmitRc: inst.lastEmitRc,
    emitRcs: inst.emitRcs.slice(),
  };
}

let c5GetterHits = 0;

export function setupC5OwnThrowingGetter(): { instId: number } {
  resetObs();
  c5GetterHits = 0;
  const m = mountGdClass("P32aEmit0Node2D", "Node2D", false);
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
  const cbId = registerTypedSignalCallback(() => {
    cbHits += 1;
  });
  m.node.connectVisibilityChanged(cbId);
  const boundOwner = m.inst.owner;
  Object.defineProperty(boundOwner, "emitSignal", {
    configurable: true,
    get() {
      c5GetterHits += 1;
      throw new Error("P32A_OWN_GETTER_BOOM");
    },
  });
  m.cleanups.push(() => {
    try {
      delete (boundOwner as any).emitSignal;
    } catch (_e) {}
    try {
      (m.node.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
    } catch (_e) {}
    unregisterTypedSignalCallback(cbId);
  });
  return { instId: m.instId };
}

export function readC5OwnThrowingGetter(): Record<string, any> {
  if (!activeMount) throw new Error("C5 not active");
  const inst = activeMount.inst as P32aEmit0Node2D;
  return {
    getterHits: c5GetterHits,
    cbHits,
    emitCount: inst.emitCount,
  };
}

export function runC6CustomArgConversions(): Record<string, any> {
  const timer = new Timer();
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["Timer.timeout"];
  let timerHits = 0;
  const cbId = registerTypedSignalCallback(() => {
    timerHits += 1;
  });
  timer.connectTimeout(cbId);

  // 1. toGodotVariant() on signal name (single eval)
  let encNameCalls = 0;
  let encNameRc: any = null;
  let encNameThrew = false;
  let encNameErr: any = null;
  try {
    encNameRc = Number(
      timer.emitSignal({
        toGodotVariant() {
          encNameCalls += 1;
          return "timeout";
        },
      } as any)
    );
  } catch (e: any) {
    encNameThrew = true;
    encNameErr = normalizeErr(e);
  }
  const timerHitsAfterEnc = timerHits;

  // 2. Plain { toString() } on signal name (capture actual SDK semantics + single eval)
  let toStrCalls = 0;
  let toStrRc: any = null;
  let toStrThrew = false;
  let toStrErr: any = null;
  try {
    toStrRc = Number(
      timer.emitSignal({
        toString() {
          toStrCalls += 1;
          return "timeout";
        },
      } as any)
    );
  } catch (e: any) {
    toStrThrew = true;
    toStrErr = normalizeErr(e);
  }
  const timerHitsAfterToStr = timerHits;

  // 3. Numeric custom signal with toGodotVariant() payload & plain { valueOf() } payload
  const n2 = new Node2D();
  n2.addUserSignal("p32a_conv", [{ name: "amount", type: 3 }] as any);
  const received: any[] = [];
  const fn = (v: any) => {
    received.push({ type: typeof v, val: typeof v === "number" ? r4(v) : String(v) });
  };
  n2.connect("p32a_conv", fn as any, 0);

  let argEncCalls = 0;
  const argEncRc = Number(
    n2.emitSignal("p32a_conv", {
      toGodotVariant() {
        argEncCalls += 1;
        return 42.5;
      },
    } as any)
  );

  let valOfCalls = 0;
  let valOfRc: any = null;
  let valOfThrew = false;
  let valOfErr: any = null;
  try {
    valOfRc = Number(
      n2.emitSignal("p32a_conv", {
        valueOf() {
          valOfCalls += 1;
          return 99.25;
        },
      } as any)
    );
  } catch (e: any) {
    valOfThrew = true;
    valOfErr = normalizeErr(e);
  }

  let exprEvalCalls = 0;
  const makeNum = () => {
    exprEvalCalls += 1;
    return 12.75;
  };
  const exprRc = Number(n2.emitSignal("p32a_conv", makeNum()));

  n2.disconnect("p32a_conv", fn as any);
  n2.free();
  try {
    (timer.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
  } catch (_e) {}
  unregisterTypedSignalCallback(cbId);
  timer.free();

  return {
    encName: {
      calls: encNameCalls,
      threw: encNameThrew,
      err: encNameErr,
      rc: encNameRc,
      hits: timerHitsAfterEnc,
    },
    toStrName: {
      calls: toStrCalls,
      threw: toStrThrew,
      err: toStrErr,
      rc: toStrRc,
      hitsDelta: timerHitsAfterToStr - timerHitsAfterEnc,
    },
    argEnc: { calls: argEncCalls, rc: argEncRc },
    valOfArg: { calls: valOfCalls, threw: valOfThrew, err: valOfErr, rc: valOfRc },
    exprEval: { calls: exprEvalCalls, rc: exprRc },
    received,
  };
}

export function runC7UnsupportedArgCounts(): Record<string, any> {
  const n2 = new Node2D();
  n2.addUserSignal("p32a_two", [
    { name: "a", type: 3 },
    { name: "b", type: 3 },
  ] as any);
  let twoGot: any[] = [];
  const fnTwo = (...args: any[]) => {
    twoGot = args.map((x) => (typeof x === "number" ? r4(x) : String(x)));
  };
  n2.connect("p32a_two", fnTwo as any, 0);
  const twoRc = Number(n2.emitSignal("p32a_two", 10.5, 20.25));

  // Extra args passed to built-in 0-arg signal
  const sigId = (GODOT_TYPED_SIGNAL_IDS as any)["CanvasItem.visibility_changed"];
  let visHits = 0;
  let visArgCount = -1;
  const cbId = registerTypedSignalCallback((...args: any[]) => {
    visHits += 1;
    visArgCount = args.length;
  });
  n2.connectVisibilityChanged(cbId);
  let extraThrew = false;
  let extraErr: any = null;
  let extraRc: any = null;
  try {
    extraRc = Number(n2.emitSignal("visibility_changed", 1, 2));
  } catch (e: any) {
    extraThrew = true;
    extraErr = normalizeErr(e);
  }

  // > GODOTTSX_TYPED_MAX_ARGS (16 total including signal name => 16 payload args exceeds limit)
  let maxArgsThrew = false;
  let maxArgsErr: any = null;
  let maxArgsRc: any = null;
  let overHits = 0;
  const fnOver = () => {
    overHits += 1;
  };
  n2.addUserSignal("p32a_over", [] as any);
  n2.connect("p32a_over", fnOver as any, 0);
  try {
    maxArgsRc = Number(n2.emitSignal("p32a_over", ...Array(16).fill(1)));
  } catch (e: any) {
    maxArgsThrew = true;
    maxArgsErr = normalizeErr(e);
  }

  n2.disconnect("p32a_two", fnTwo as any);
  n2.disconnect("p32a_over", fnOver as any);
  try {
    (n2.toNativeTypedObject() as any).disconnectSignal(sigId, cbId);
  } catch (_e) {}
  unregisterTypedSignalCallback(cbId);
  n2.free();

  return {
    twoArg: { rc: twoRc, got: twoGot },
    extraOnZeroArg: { threw: extraThrew, err: extraErr, rc: extraRc, visHits, visArgCount },
    overMaxArgs: { threw: maxArgsThrew, err: maxArgsErr, rc: maxArgsRc, overHits },
  };
}
"""

COMPILE_DRIVER_JS = r"""
const crypto = require("node:crypto");
const fs = require("node:fs");
const { compileProjectMinigameHotUpdateJse } = require("./tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");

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
fs.writeFileSync(outPrefix + ".single.jse", res.jseBuffer);
fs.writeFileSync(outPrefix + ".vendor.jse", res.vendorSplit.vendorJseBuffer);
fs.writeFileSync(outPrefix + ".logic.jse", res.vendorSplit.logicJseBuffer);

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const compiledDetails = (res.tvmStats && res.tvmStats.acceleratedDetails) || [];
const fallbackWarnings = (res.hotspotDiagnostics && res.hotspotDiagnostics.fallbackWarnings) || [];
console.log(JSON.stringify({
  compiledSymbols: compiledDetails.map((d) => ({
    slotId: d.slotId,
    symbol: d.symbol,
    instCount: d.instCount,
    fastContract: Boolean(d.fastContract),
    guarded: Boolean(d.guarded),
  })),
  fallbackWarnings: fallbackWarnings.map((w) => ({
    symbol: w.symbol,
    reason: w.reason,
    line: w.line,
  })),
  bundles: {
    singleBytes: res.jseBuffer.length,
    singleSha256: sha(res.jseBuffer),
    vendorBytes: res.vendorSplit.vendorJseBuffer.length,
    vendorSha256: sha(res.vendorSplit.vendorJseBuffer),
    logicBytes: res.vendorSplit.logicJseBuffer.length,
    logicSha256: sha(res.vendorSplit.logicJseBuffer),
  },
}));
"""


def file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def build_client_browser_js() -> bytes:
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


def run_browser_session(page, base: str, pack_mode: str, diag_mode: bool) -> dict:
    page_errors: list[str] = []
    page.on("pageerror", lambda err: page_errors.append(str(err)))

    page.goto(f"{base}/index.html", wait_until="domcontentloaded", timeout=60000)
    page.wait_for_function(
        RAW_COLOCATED_WAIT_JS,
        timeout=90000,
    )
    page.add_script_tag(url=f"{base}/__client/hotupdate-wasm-client.browser.js")

    result = page.evaluate(
        "async ({ packMode, diagMode }) => {\n"
        + RAW_COLOCATED_RESOLVER_JS
        + """
            const { MiniGameDualHotUpdateVm } = globalThis.__godottsxHotUpdateClient;
            const load = async (suffix) => {
                const r = await fetch(`/__suite/p32a.${suffix}`);
                if (!r.ok) throw new Error("fetch " + suffix + " -> " + r.status);
                return new Uint8Array(await r.arrayBuffer());
            };
            const vm = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
            if (!vm.isColocated()) {
                throw new Error("NOT_COLOCATED_VM: fixture did not instantiate colocated dual VM");
            }
            const exp = vm.exports;
            const vmRid = typeof exp.godottsx_typed_abi_runtime_id === "function"
                ? (Number(exp.godottsx_typed_abi_runtime_id()) >>> 0)
                : 0;
            if (vmRid <= 0) {
                throw new Error("COLOCATED_RUNTIME_ID_MISSING: colocated VM runtimeId <= 0");
            }
            const resolved = resolveRawColocatedHost(globalThis, vmRid);
            if (!resolved) {
                throw new Error(`RAW_COLOCATED_EXPORTS_MISSING: unable to resolve raw colocated WASM exports (expectedRuntimeId=${vmRid})`);
            }
            const dec = new TextDecoder("utf-8");
            const readCStr = (ptr) => {
                if (!ptr) return "";
                const buf = resolved.getMemoryBuffer();
                if (!buf) throw new Error("RAW_COLOCATED_MEMORY_MISSING: unable to read WASM linear memory");
                const u8 = new Uint8Array(buf);
                let end = ptr >>> 0;
                while (end < u8.length && u8[end] !== 0) end++;
                return dec.decode(u8.subarray(ptr >>> 0, end));
            };
            const readLastError = () => {
                const fn = resolved.getFn("jb_hu_get_last_error");
                return fn ? readCStr(fn()) : "";
            };
            const diagCtrl = resolved.getFn("jb_hu_p3_diag_control");
            const diagJson = resolved.getFn("jb_hu_p3_diag_json");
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
                return pickDiag(JSON.parse(readCStr(diagJson())));
            };
            const diagSnapshotCleanup = () => {
                if (!diagMode) return null;
                return pickCleanupDiag(JSON.parse(readCStr(diagJson())));
            };

            const call = (name, args = []) => vm.callModuleExport("scripts/ts/01_signal_baseline.js", name, args);
            const cases = {};
            try {
                vm.setMasterKey(await load("key"));
                if (packMode === "split") {
                    vm.loadVendorJseBundle(await load("vendor.jse"));
                    vm.loadJseBundle(await load("logic.jse"));
                } else {
                    vm.loadJseBundle(await load("single.jse"));
                }
                const meta = call("getMeta");

                // ---- Group A ----
                // A1: Control rotate (no signal)
                {
                    const { instId } = call("setupA1ControlRotate");
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc3 = exp.jb_hu_tick_instance_n(instId, 0.25, 3);
                        const d = diagEnd();
                        cases.A1_control_rotate = { rc1, rc3, ...call("readA1ControlRotate"), diag: d };
                    } finally {
                        call("teardownActive");
                    }
                }

                // A2: Timer.timeout (0-listener vs with-listener)
                for (const withListener of [false, true]) {
                    const key = withListener ? "A2_emit0_timer_with_listener" : "A2_emit0_timer_no_listener";
                    const { instId } = call("setupA2Emit0Timer", [withListener]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc3 = exp.jb_hu_tick_instance_n(instId, 0.25, 3);
                        const d = diagEnd();
                        cases[key] = { rc1, rc3, ...call("readA2Emit0Timer"), diag: d };
                    } finally {
                        call("teardownActive");
                    }
                }

                // A3: Node2D.visibility_changed (0-listener vs with-listener)
                for (const withListener of [false, true]) {
                    const key = withListener ? "A3_emit0_node2d_with_listener" : "A3_emit0_node2d_no_listener";
                    const { instId } = call("setupA3Emit0Node2D", [withListener]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc3 = exp.jb_hu_tick_instance_n(instId, 0.25, 3);
                        const d = diagEnd();
                        cases[key] = { rc1, rc3, ...call("readA3Emit0Node2D"), diag: d };
                    } finally {
                        call("teardownActive");
                    }
                }

                // A4: Area3D.body_entered with live Node3D payload (0-listener vs with-listener)
                for (const withListener of [false, true]) {
                    const key = withListener ? "A4_emit1_area3d_with_listener" : "A4_emit1_area3d_no_listener";
                    const { instId, expectedBodyId } = call("setupA4Emit1AreaObj", [withListener]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc3 = exp.jb_hu_tick_instance_n(instId, 0.25, 3);
                        const d = diagEnd();
                        const st = call("readA4Emit1AreaObj");
                        cases[key] = {
                            rc1,
                            rc3,
                            expectedBodyId,
                            allIdsMatched: withListener
                                ? st.receivedIds.length === 4 && st.receivedIds.every((id) => id === expectedBodyId)
                                : st.receivedIds.length === 0,
                            ...st,
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // A5: Registered custom 1-arg numeric signal p32a_num (0-listener vs with-listener)
                for (const withListener of [false, true]) {
                    const key = withListener ? "A5_emit1_custom_num_with_listener" : "A5_emit1_custom_num_no_listener";
                    const { instId, hasUserSignal, hasSignal } = call("setupA5Emit1CustomNum", [withListener]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc3 = exp.jb_hu_tick_instance_n(instId, 0.25, 3);
                        const d = diagEnd();
                        cases[key] = {
                            rc1,
                            rc3,
                            hasUserSignal,
                            hasSignal,
                            ...call("readA5Emit1CustomNum"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // A6: Mixed sync read/write on Node2D.visibility_changed (0-listener vs with-listener)
                for (const withListener of [false, true]) {
                    const key = withListener ? "A6_mixed_emit0_with_listener" : "A6_mixed_emit0_no_listener";
                    const { instId } = call("setupA6MixedEmit0", [withListener]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc2 = exp.jb_hu_tick_instance_n(instId, 0.25, 2);
                        const d = diagEnd();
                        cases[key] = { rc1, rc2, ...call("readA6MixedEmit0"), diag: d };
                    } finally {
                        call("teardownActive");
                    }
                }

                // A7: Mixed sync read/write on Area3D.body_entered (0-listener vs with-listener)
                for (const withListener of [false, true]) {
                    const key = withListener ? "A7_mixed_area3d_with_listener" : "A7_mixed_area3d_no_listener";
                    const { instId, expectedBodyId } = call("setupA7MixedEmit1AreaObj", [withListener]);
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc2 = exp.jb_hu_tick_instance_n(instId, 0.25, 2);
                        const d = diagEnd();
                        const st = call("readA7MixedEmit1AreaObj");
                        cases[key] = {
                            rc1,
                            rc2,
                            expectedBodyId,
                            allIdsMatched: withListener
                                ? st.receivedIds.length === 3 && st.receivedIds.every((id) => id === expectedBodyId)
                                : st.receivedIds.length === 0,
                            ...st,
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // A8: Real SceneTree lifecycle `_process` frames
                {
                    call("setupA8RealLifecycleEmit0");
                    try {
                        await new Promise((r) => requestAnimationFrame(r));
                        const before = call("readA8RealLifecycleEmit0");
                        diagBegin();
                        for (let f = 0; f < 6; f++) {
                            await new Promise((r) => requestAnimationFrame(r));
                        }
                        const d = diagEnd();
                        const after = call("readA8RealLifecycleEmit0");
                        cases.A8_real_scenetree_lifecycle_emit0 = {
                            deltaEmits: after.emitCount - before.emitCount,
                            deltaCbHits: after.cbHits - before.cbHits,
                            lastEmitRc: after.lastEmitRc,
                            rotationAdvanced: after.rotation > before.rotation,
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // ---- Group B ----
                // B1: Single-level synchronous reentrancy
                {
                    const { instId } = call("setupB1Reentrancy");
                    try {
                        diagBegin();
                        const rc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        cases.B1_reentrancy_single_level = { rc, ...call("readB1Reentrancy"), diag: d };
                    } finally {
                        call("teardownActive");
                    }
                }

                // B2: Mid-callback disconnect + shared-ID survival across nodes
                {
                    const { instId } = call("setupB2MidCallbackDisconnectSharedId");
                    try {
                        diagBegin();
                        const rc1 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const rc2 = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        const st = call("triggerB2PeerTimerAndRead");
                        cases.B2_mid_callback_disconnect_shared_id = { rc1, rc2, ...st, diag: d };
                    } finally {
                        call("teardownActive");
                    }
                }

                // B3: Listener exception semantics (typed signal & Object.connect JS function)
                {
                    const { instId } = call("runB3ListenerExceptionTyped");
                    try {
                        diagBegin();
                        const rc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        const lastError = readLastError();
                        cases.B3_listener_exception_typed = {
                            tickRc: rc,
                            lastError,
                            ...call("readB3TypedState"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }
                {
                    const { instId } = call("setupB3ListenerExceptionCustomFn");
                    try {
                        diagBegin();
                        const rc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        const lastError = readLastError();
                        cases.B3_listener_exception_custom_fn = {
                            tickRc: rc,
                            lastError,
                            ...call("readB3CustomFnState"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // ---- Group C ----
                // C1: Disposed receiver
                {
                    const { instId } = call("setupC1DisposedReceiver");
                    try {
                        diagBegin();
                        const tickRc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        const tickLastError = readLastError();
                        const directRes = call("callC1DirectAfterFree");
                        cases.C1_disposed_receiver = {
                            tickRc,
                            tickLastError,
                            directRes,
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // C2: Disposed payload arg
                {
                    diagBegin();
                    const res = call("runC2DisposedPayloadArg");
                    const d = diagEnd();
                    cases.C2_disposed_payload_arg = { ...res, diag: d };
                }

                // C3: Dynamic & nonexistent signal names
                {
                    diagBegin();
                    const res = call("runC3DynamicAndNonexistentNames");
                    const d = diagEnd();
                    cases.C3_dynamic_and_nonexistent_names = { ...res, diag: d };
                }

                // C4: Prototype emitSignal replacement & restore
                {
                    const { instId } = call("setupC4ProtoOverride");
                    try {
                        diagBegin();
                        const rcOv = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const dOv = diagEnd();
                        const stateOv = call("readC4ProtoOverride");
                        call("restoreC4ProtoOverride");
                        diagBegin();
                        const rcRest = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const dRest = diagEnd();
                        const stateRest = call("readC4ProtoOverride");
                        cases.C4_proto_override_and_restore = {
                            rcOv,
                            stateOv,
                            diagOv: dOv,
                            rcRest,
                            stateRest,
                            diagRest: dRest,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // C5: Own throwing getter on mounted receiver
                {
                    const { instId } = call("setupC5OwnThrowingGetter");
                    try {
                        diagBegin();
                        const tickRc = exp.jb_hu_tick_instance_n(instId, 0.25, 1);
                        const d = diagEnd();
                        const tickLastError = readLastError();
                        cases.C5_own_throwing_getter = {
                            tickRc,
                            tickLastError,
                            ...call("readC5OwnThrowingGetter"),
                            diag: d,
                        };
                    } finally {
                        call("teardownActive");
                    }
                }

                // C6: Custom arg conversion single-eval
                {
                    diagBegin();
                    const res = call("runC6CustomArgConversions");
                    const d = diagEnd();
                    cases.C6_custom_arg_conversions = { ...res, diag: d };
                }

                // C7: Unsupported & multi-arg counts
                {
                    diagBegin();
                    const res = call("runC7UnsupportedArgCounts");
                    const d = diagEnd();
                    cases.C7_unsupported_arg_counts = { ...res, diag: d };
                }

                const cleanupDiag = diagSnapshotCleanup();
                return {
                    colocated: vm.isColocated(),
                    colocatedCapabilities: vm.getColocatedCapabilities(),
                    hasDiag,
                    meta,
                    cases,
                    cleanupDiag,
                };
            } finally {
                try {
                    call("teardownActive");
                } catch (_e) {}
                vm.dispose();
            }
        }""",
        {"packMode": pack_mode, "diagMode": diag_mode},
    )
    result["pageErrors"] = page_errors
    return result


DIAG_COUNTER_KEYS = (
    "moduleExportCalls",
    "instanceTickCalls",
    "instanceTickRequestedTicks",
    "instanceTickTvmDirectTicks",
    "instanceTickQjsTicks",
    "instanceTickGuardFallbacks",
    "instanceTickQjsExceptions",
    "directLifecycleTicks",
    "tvmGdCall1Num",
    "qjsFastEmitSignal",
    "qjsFastEmitSignalFallback",
    "qjsTypedMethodCall",
    "qjsSignalDispatch",
    "qjsFastPropGet",
    "qjsFastPropSet",
    "qjsTypedPropGet",
    "qjsTypedPropSet",
)

CLEANUP_DIAG_KEYS = (
    "colocatedSignalHandlerCount",
    "sdkSignalCallbackIds",
    "sdkSignalTrackedCallbackCount",
    "sdkSignalTrackedConnCount",
    "sdkSignalTrackedObjectCount",
    "sdkSignalCachedNumFnCount",
    "sdkSignalCachedStrFnCount",
    "sdkSignalHostConnCount",
    "sdkSignalHostObjectCount",
    "sdkSignalPendingHostCleanupCount",
    "sdkSignalResidualHostConnCount",
    "sdkSignalCallableLiveCount",
    "sdkSignalCleanupFailureCount",
)


def require(cond: bool, msg: str) -> None:
    if not cond:
        raise AssertionError(msg)


def is_exact_int(val) -> bool:
    return isinstance(val, int) and not isinstance(val, bool)


def require_diag_dict(d, label: str) -> None:
    require(isinstance(d, dict), f"{label} expected diag dict, got {type(d).__name__}")
    for k in DIAG_COUNTER_KEYS:
        require(k in d and is_exact_int(d[k]), f"{label} missing or non-int diag key {k!r}: {d}")


def assert_session_results(engine: str, pack_mode: str, diag_mode: bool, res: dict) -> None:
    tag = f"[{engine}/{pack_mode}{'/diag' if diag_mode else ''}]"
    require(res.get("colocated") is True, f"{tag} expected colocated VM")
    require(res.get("pageErrors") == [], f"{tag} unexpected pageErrors: {res.get('pageErrors')}")
    if diag_mode:
        require(res.get("hasDiag") is True, f"{tag} diag mode expected hasDiag=True, got {res.get('hasDiag')!r}")
    else:
        require(res.get("hasDiag") is False, f"{tag} release mode expected hasDiag=False, got {res.get('hasDiag')!r}")
        require(res.get("cleanupDiag") is None, f"{tag} release mode expected cleanupDiag=None")

    meta = res["meta"]
    require(is_exact_int(meta.get("controlRotateSlot")) and meta["controlRotateSlot"] >= 0, f"{tag} expected P32aControlRotate compiled to TVM slot: {meta}")

    c = res["cases"]

    # A1
    a1 = c["A1_control_rotate"]
    require(a1["rc1"] == 0 and a1["rc3"] == 0, f"{tag} A1 rc: {a1}")
    require(a1["rotation"] == 1.0, f"{tag} A1 rotation expected 1.0: {a1}")

    # A2 Timer.timeout (built-in 0-arg: no-listener returns ERR_UNAVAILABLE(2), with-listener returns OK(0))
    a2_no = c["A2_emit0_timer_no_listener"]
    a2_yes = c["A2_emit0_timer_with_listener"]
    require(
        a2_no["rc1"] == 0
        and a2_no["rc3"] == 0
        and a2_no["emitCount"] == 4
        and a2_no["cbHits"] == 0
        and a2_no["lastEmitRc"] == 2
        and a2_no["emitRcs"] == [2, 2, 2, 2],
        f"{tag} A2 no-listener: {a2_no}",
    )
    require(
        a2_yes["rc1"] == 0
        and a2_yes["rc3"] == 0
        and a2_yes["emitCount"] == 4
        and a2_yes["cbHits"] == 4
        and a2_yes["lastEmitRc"] == 0
        and a2_yes["emitRcs"] == [0, 0, 0, 0],
        f"{tag} A2 with-listener: {a2_yes}",
    )

    # A3 Node2D.visibility_changed (built-in 0-arg: no-listener rc=2, with-listener rc=0)
    a3_no = c["A3_emit0_node2d_no_listener"]
    a3_yes = c["A3_emit0_node2d_with_listener"]
    require(
        a3_no["rc1"] == 0
        and a3_no["rc3"] == 0
        and a3_no["emitCount"] == 4
        and a3_no["cbHits"] == 0
        and a3_no["rotation"] == 1.0
        and a3_no["lastEmitRc"] == 2
        and a3_no["emitRcs"] == [2, 2, 2, 2],
        f"{tag} A3 no-listener: {a3_no}",
    )
    require(
        a3_no["trace"] == [
            "pre:0", "post:0:rc=2",
            "pre:1", "post:1:rc=2",
            "pre:2", "post:2:rc=2",
            "pre:3", "post:3:rc=2",
        ],
        f"{tag} A3 no-listener trace mismatch: {a3_no['trace']}",
    )
    require(
        a3_yes["rc1"] == 0
        and a3_yes["rc3"] == 0
        and a3_yes["emitCount"] == 4
        and a3_yes["cbHits"] == 4
        and a3_yes["rotation"] == 1.0
        and a3_yes["lastEmitRc"] == 0
        and a3_yes["emitRcs"] == [0, 0, 0, 0],
        f"{tag} A3 with-listener: {a3_yes}",
    )
    require(
        a3_yes["trace"] == [
            "pre:0", "cb:1", "post:0:rc=0",
            "pre:1", "cb:2", "post:1:rc=0",
            "pre:2", "cb:3", "post:2:rc=0",
            "pre:3", "cb:4", "post:3:rc=0",
        ],
        f"{tag} A3 trace mismatch: {a3_yes['trace']}",
    )

    # A4 Area3D.body_entered (built-in 1-arg Object: no-listener rc=2, with-listener rc=0)
    a4_no = c["A4_emit1_area3d_no_listener"]
    a4_yes = c["A4_emit1_area3d_with_listener"]
    require(
        a4_no["rc1"] == 0
        and a4_no["rc3"] == 0
        and a4_no["emitCount"] == 4
        and a4_no["cbHits"] == 0
        and a4_no["lastEmitRc"] == 2
        and a4_no["emitRcs"] == [2, 2, 2, 2]
        and a4_no["allIdsMatched"] is True
        and a4_no["receivedIds"] == []
        and a4_no["receivedNames"] == [],
        f"{tag} A4 no-listener: {a4_no}",
    )
    require(
        a4_yes["rc1"] == 0
        and a4_yes["rc3"] == 0
        and a4_yes["emitCount"] == 4
        and a4_yes["cbHits"] == 4
        and a4_yes["lastEmitRc"] == 0
        and a4_yes["emitRcs"] == [0, 0, 0, 0]
        and a4_yes["allIdsMatched"] is True
        and a4_yes["receivedIds"] == [a4_yes["expectedBodyId"]] * 4
        and a4_yes["receivedNames"] == ["P32aHeroBody"] * 4,
        f"{tag} A4 with-listener: {a4_yes}",
    )

    # A5 Custom 1-arg numeric signal (registered user signal: BOTH no-listener and with-listener return OK(0))
    a5_no = c["A5_emit1_custom_num_no_listener"]
    a5_yes = c["A5_emit1_custom_num_with_listener"]
    require(
        a5_no["rc1"] == 0
        and a5_no["rc3"] == 0
        and a5_no["hasUserSignal"] is True
        and a5_no["hasSignal"] is True
        and a5_no["emitCount"] == 4
        and a5_no["cbHits"] == 0
        and a5_no["amount"] == 1.0
        and a5_no["lastEmitRc"] == 0
        and a5_no["emitRcs"] == [0, 0, 0, 0]
        and a5_no["receivedNums"] == [],
        f"{tag} A5 no-listener: {a5_no}",
    )
    require(
        a5_yes["rc1"] == 0
        and a5_yes["rc3"] == 0
        and a5_yes["hasUserSignal"] is True
        and a5_yes["hasSignal"] is True
        and a5_yes["emitCount"] == 4
        and a5_yes["cbHits"] == 4
        and a5_yes["amount"] == 1.0
        and a5_yes["lastEmitRc"] == 0
        and a5_yes["emitRcs"] == [0, 0, 0, 0]
        and a5_yes["receivedNums"] == [0.25, 0.5, 0.75, 1.0],
        f"{tag} A5 with-listener: {a5_yes}",
    )

    # A6 Mixed sync read/write emit0
    a6_no = c["A6_mixed_emit0_no_listener"]
    a6_yes = c["A6_mixed_emit0_with_listener"]
    require(
        a6_no["rc1"] == 0
        and a6_no["rc2"] == 0
        and a6_no["stepCount"] == 3
        and a6_no["preField"] == 30
        and a6_no["cbField"] == 0
        and a6_no["rotation"] == 0.75
        and a6_no["postSum"] == 1.5
        and a6_no["lastEmitRc"] == 2
        and a6_no["cbHits"] == 0,
        f"{tag} A6 no-listener: {a6_no}",
    )
    require(
        a6_no["trace"] == [
            "pre:0:rot=0.25:preF=10", "post:0:rot=0.25:cbF=0:rc=2",
            "pre:1:rot=0.5:preF=20", "post:1:rot=0.5:cbF=0:rc=2",
            "pre:2:rot=0.75:preF=30", "post:2:rot=0.75:cbF=0:rc=2",
        ],
        f"{tag} A6 no-listener trace mismatch: {a6_no['trace']}",
    )
    require(
        a6_yes["rc1"] == 0
        and a6_yes["rc2"] == 0
        and a6_yes["stepCount"] == 3
        and a6_yes["preField"] == 30
        and a6_yes["cbHits"] == 3
        and a6_yes["cbField"] == 300
        and a6_yes["rotation"] == 2.25
        and a6_yes["lastEmitRc"] == 0
        and a6_yes["postSum"] == 604.5,
        f"{tag} A6 with-listener: {a6_yes}",
    )
    require(
        a6_yes["trace"] == [
            "pre:0:rot=0.25:preF=10", "cb:0:seenRot=0.25:seenPreF=10", "post:0:rot=0.75:cbF=100:rc=0",
            "pre:1:rot=1:preF=20", "cb:1:seenRot=1:seenPreF=20", "post:1:rot=1.5:cbF=200:rc=0",
            "pre:2:rot=1.75:preF=30", "cb:2:seenRot=1.75:seenPreF=30", "post:2:rot=2.25:cbF=300:rc=0",
        ],
        f"{tag} A6 trace mismatch: {a6_yes['trace']}",
    )

    # A7 Mixed sync read/write Area3D
    a7_no = c["A7_mixed_area3d_no_listener"]
    a7_yes = c["A7_mixed_area3d_with_listener"]
    require(
        a7_no["rc1"] == 0
        and a7_no["rc2"] == 0
        and a7_no["stepCount"] == 3
        and a7_no["preField"] == 300
        and a7_no["cbField"] == 0
        and a7_no["posX"] == 0.75
        and a7_no["postSum"] == 1.5
        and a7_no["lastEmitRc"] == 2
        and a7_no["cbHits"] == 0
        and a7_no["allIdsMatched"] is True
        and a7_no["receivedIds"] == [],
        f"{tag} A7 no-listener: {a7_no}",
    )
    require(
        a7_no["trace"] == [
            "pre:0:px=0.25:preF=100", "post:0:px=0.25:cbF=0:rc=2",
            "pre:1:px=0.5:preF=200", "post:1:px=0.5:cbF=0:rc=2",
            "pre:2:px=0.75:preF=300", "post:2:px=0.75:cbF=0:rc=2",
        ],
        f"{tag} A7 no-listener trace mismatch: {a7_no['trace']}",
    )
    require(
        a7_yes["rc1"] == 0
        and a7_yes["rc2"] == 0
        and a7_yes["stepCount"] == 3
        and a7_yes["preField"] == 300
        and a7_yes["cbHits"] == 3
        and a7_yes["cbField"] == 3000
        and a7_yes["posX"] == 3.75
        and a7_yes["lastEmitRc"] == 0
        and a7_yes["postSum"] == 6007.5
        and a7_yes["allIdsMatched"] is True
        and a7_yes["receivedIds"] == [a7_yes["expectedBodyId"]] * 3,
        f"{tag} A7 with-listener: {a7_yes}",
    )
    require(
        a7_yes["trace"] == [
            "pre:0:px=0.25:preF=100", "cb:0:seenPx=0.25:seenPreF=100:idMatch=true", "post:0:px=1.25:cbF=1000:rc=0",
            "pre:1:px=1.5:preF=200", "cb:1:seenPx=1.5:seenPreF=200:idMatch=true", "post:1:px=2.5:cbF=2000:rc=0",
            "pre:2:px=2.75:preF=300", "cb:2:seenPx=2.75:seenPreF=300:idMatch=true", "post:2:px=3.75:cbF=3000:rc=0",
        ],
        f"{tag} A7 trace mismatch: {a7_yes['trace']}",
    )

    # A8 Real SceneTree lifecycle
    a8 = c["A8_real_scenetree_lifecycle_emit0"]
    require(
        a8["deltaEmits"] >= 1
        and a8["deltaCbHits"] == a8["deltaEmits"]
        and a8["lastEmitRc"] == 0
        and a8["rotationAdvanced"] is True,
        f"{tag} A8 real lifecycle: {a8}",
    )

    # B1 Reentrancy
    b1 = c["B1_reentrancy_single_level"]
    require(
        b1["rc"] == 0
        and b1["emitCount"] == 1
        and b1["lastEmitRc"] == 0
        and b1["cbHits"] == 2
        and b1["cbField"] == 7
        and b1["rotation"] == 1.25,
        f"{tag} B1 reentrancy: {b1}",
    )
    require(
        b1["trace"] == [
            "pre:0", "enter:0", "enter:1", "exit:1", "innerRc:0", "exit:0", "post:0:rc=0",
        ],
        f"{tag} B1 trace mismatch: {b1['trace']}",
    )

    # B2 Mid-callback disconnect + shared ID
    b2 = c["B2_mid_callback_disconnect_shared_id"]
    require(b2["rc1"] == 0 and b2["rc2"] == 0 and b2["aEmitCount"] == 2 and b2["aEmitRcs"] == [0, 0], f"{tag} B2 ticks: {b2}")
    require(b2["aStillConnectedShared"] is False and b2["aStillConnectedPeer"] is True and b2["bStillConnectedShared"] is True, f"{tag} B2 conn states: {b2}")
    require(b2["peerBRc"] == 0 and b2["sharedHits"] == 2 and b2["peerHits"] == 2, f"{tag} B2 hit counts: {b2}")
    require(b2["trace"] == ["shared:1", "disconnectedA", "peer:1", "peer:2", "shared:2"], f"{tag} B2 trace: {b2['trace']}")

    # B3 Listener exceptions (actual observed SDK semantics: caught in signal bridge, peer & post-emit still run)
    b3_t = c["B3_listener_exception_typed"]
    require(b3_t["tickRc"] == 0 and b3_t["emitCount"] == 1 and b3_t["lastEmitRc"] == 0, f"{tag} B3 typed: {b3_t}")
    require("P32A_LISTENER_BOOM_TYPED" in b3_t["lastError"], f"{tag} B3 typed lastError missing sentinel: {b3_t}")
    require(b3_t["trace"] == ["pre:0", "throwCb", "peerCb", "post:0:rc=0"], f"{tag} B3 typed trace: {b3_t}")

    b3_f = c["B3_listener_exception_custom_fn"]
    require(
        b3_f["tickRc"] == 0
        and b3_f["emitCount"] == 1
        and b3_f["lastEmitRc"] == 37
        and b3_f["lastError"] == ""
        and b3_f["peerHits"] == 1,
        f"{tag} B3 custom fn: {b3_f}",
    )
    require(b3_f["trace"] == ["fnThrow:0.25", "fnPeer:0.25"], f"{tag} B3 custom fn trace: {b3_f}")

    # C1 Disposed receiver
    c1 = c["C1_disposed_receiver"]
    require(c1["tickRc"] == -4 and "JSB_OBJECT_DISPOSED" in c1["tickLastError"], f"{tag} C1 tick disposed: {c1}")
    require(c1["directRes"]["threw"] is True and "JSB_OBJECT_DISPOSED" in c1["directRes"]["err"]["code"], f"{tag} C1 direct disposed: {c1}")

    # C2 Disposed payload arg (assert deterministic no-crash and capture exact behavior)
    c2 = c["C2_disposed_payload_arg"]
    require(c2["threw"] is True and "JSB_OBJECT_DISPOSED" in c2["err"]["code"] and c2["hits"] == 0, f"{tag} C2 disposed payload: {c2}")

    # C3 Dynamic & nonexistent signal names
    c3 = c["C3_dynamic_and_nonexistent_names"]
    require(c3["dynRc"] == 0 and c3["dynHits"] == 1 and c3["missingThrew"] is False and c3["missingRc"] == 2, f"{tag} C3 names: {c3}")

    # C4 Prototype override & restore (zero double-eval)
    c4 = c["C4_proto_override_and_restore"]
    require(
        c4["rcOv"] == 0
        and c4["stateOv"]["overrideHits"] == 1
        and c4["stateOv"]["cbHits"] == 0
        and c4["stateOv"]["emitCount"] == 1
        and c4["stateOv"]["lastEmitRc"] == 777
        and c4["stateOv"]["emitRcs"] == [777],
        f"{tag} C4 override: {c4}",
    )
    require(
        c4["rcRest"] == 0
        and c4["stateRest"]["overrideHits"] == 1
        and c4["stateRest"]["cbHits"] == 1
        and c4["stateRest"]["emitCount"] == 2
        and c4["stateRest"]["lastEmitRc"] == 0
        and c4["stateRest"]["emitRcs"] == [777, 0],
        f"{tag} C4 restore: {c4}",
    )

    # C5 Own throwing getter (single eval)
    c5 = c["C5_own_throwing_getter"]
    require(
        c5["tickRc"] == -4
        and "P32A_OWN_GETTER_BOOM" in c5["tickLastError"]
        and c5["getterHits"] == 1
        and c5["cbHits"] == 0
        and c5["emitCount"] == 0,
        f"{tag} C5 own getter: {c5}",
    )

    # C6 Custom arg conversion single-eval
    c6 = c["C6_custom_arg_conversions"]
    require(c6["encName"]["calls"] == 1 and c6["encName"]["threw"] is False and c6["encName"]["rc"] == 0 and c6["encName"]["hits"] == 1, f"{tag} C6 encName: {c6}")
    require(c6["toStrName"]["calls"] == 0 and c6["toStrName"]["threw"] is True and "JSB_TYPE_MISMATCH" in c6["toStrName"]["err"]["code"], f"{tag} C6 toStrName: {c6}")
    require(c6["argEnc"]["calls"] == 1 and c6["argEnc"]["rc"] == 0, f"{tag} C6 argEnc: {c6}")
    require(c6["valOfArg"]["calls"] == 0 and c6["valOfArg"]["threw"] is False and c6["valOfArg"]["rc"] == 0, f"{tag} C6 valOfArg: {c6}")
    require(c6["exprEval"]["calls"] == 1 and c6["exprEval"]["rc"] == 0, f"{tag} C6 exprEval: {c6}")
    require(c6["received"][0] == {"type": "number", "val": 42.5}, f"{tag} C6 argEnc received: {c6}")
    require(c6["received"][-1] == {"type": "number", "val": 12.75}, f"{tag} C6 exprEval received: {c6}")

    # C7 Unsupported & multi-arg counts
    c7 = c["C7_unsupported_arg_counts"]
    require(c7["twoArg"] == {"rc": 0, "got": [10.5, 20.25]}, f"{tag} C7 twoArg: {c7}")
    require(c7["extraOnZeroArg"]["threw"] is False and c7["extraOnZeroArg"]["rc"] == 0 and c7["extraOnZeroArg"]["visHits"] == 1 and c7["extraOnZeroArg"]["visArgCount"] == 0, f"{tag} C7 extraOnZeroArg: {c7}")
    require(c7["overMaxArgs"]["threw"] is True and "GODOTTSX_TYPED_MAX_ARGS" in c7["overMaxArgs"]["err"]["code"] and c7["overMaxArgs"]["overHits"] == 0, f"{tag} C7 overMaxArgs: {c7}")

    # Optional diag counter assertions (completeness + path invariants + all 13 cleanup keys == 0)
    if diag_mode:
        for cname, cobj in c.items():
            if cname == "C4_proto_override_and_restore":
                require_diag_dict(cobj.get("diagOv"), f"{tag} {cname}.diagOv")
                require_diag_dict(cobj.get("diagRest"), f"{tag} {cname}.diagRest")
            else:
                require_diag_dict(cobj.get("diag"), f"{tag} {cname}.diag")

        require(a1["diag"]["instanceTickTvmDirectTicks"] == 4 and a1["diag"]["instanceTickQjsTicks"] == 0 and a1["diag"]["tvmGdCall1Num"] == 4 and a1["diag"]["qjsFastEmitSignal"] == 0, f"{tag} A1 diag: {a1['diag']}")

        require(a2_no["diag"]["instanceTickQjsTicks"] == 4 and a2_no["diag"]["instanceTickTvmDirectTicks"] == 0, f"{tag} A2 no-listener diag: {a2_no['diag']}")
        require(a2_no["diag"]["qjsFastEmitSignal"] == 4 and a2_no["diag"]["qjsFastEmitSignalFallback"] == 0 and a2_no["diag"]["qjsTypedMethodCall"] == 0 and a2_no["diag"]["qjsSignalDispatch"] == 0, f"{tag} A2 no-listener emit diag: {a2_no['diag']}")

        require(a2_yes["diag"]["instanceTickQjsTicks"] == 4 and a2_yes["diag"]["qjsFastEmitSignal"] == 4 and a2_yes["diag"]["qjsFastEmitSignalFallback"] == 0 and a2_yes["diag"]["qjsTypedMethodCall"] == 0 and a2_yes["diag"]["qjsSignalDispatch"] == 4, f"{tag} A2 with-listener diag: {a2_yes['diag']}")

        require(a3_no["diag"]["qjsFastEmitSignal"] == 4 and a3_no["diag"]["qjsFastEmitSignalFallback"] == 0 and a3_no["diag"]["qjsSignalDispatch"] == 0, f"{tag} A3 no-listener diag: {a3_no['diag']}")
        require(a3_yes["diag"]["qjsFastEmitSignal"] == 4 and a3_yes["diag"]["qjsFastEmitSignalFallback"] == 0 and a3_yes["diag"]["qjsSignalDispatch"] == 4, f"{tag} A3 with-listener diag: {a3_yes['diag']}")

        require(a4_no["diag"]["qjsFastEmitSignal"] == 4 and a4_no["diag"]["qjsFastEmitSignalFallback"] == 0 and a4_no["diag"]["qjsTypedMethodCall"] == 0 and a4_no["diag"]["qjsSignalDispatch"] == 0, f"{tag} A4 no-listener diag: {a4_no['diag']}")
        require(a4_yes["diag"]["qjsFastEmitSignal"] == 4 and a4_yes["diag"]["qjsFastEmitSignalFallback"] == 0 and a4_yes["diag"]["qjsTypedMethodCall"] == 4 and a4_yes["diag"]["qjsFastPropGet"] == 4 and a4_yes["diag"]["qjsSignalDispatch"] == 4, f"{tag} A4 with-listener diag: {a4_yes['diag']}")

        # Custom 1-arg numeric hits quickjs_fast_emit_signal -> fallback -> qjsTypedMethodCall;
        # JS function listener uses QuickJsFunctionCallable (not counted in qjsSignalDispatch).
        require(a5_no["diag"]["qjsFastEmitSignal"] == 4 and a5_no["diag"]["qjsFastEmitSignalFallback"] == 4 and a5_no["diag"]["qjsTypedMethodCall"] == 4 and a5_no["diag"]["qjsSignalDispatch"] == 0, f"{tag} A5 no-listener diag: {a5_no['diag']}")
        require(a5_yes["diag"]["qjsFastEmitSignal"] == 4 and a5_yes["diag"]["qjsFastEmitSignalFallback"] == 4 and a5_yes["diag"]["qjsTypedMethodCall"] == 4 and a5_yes["diag"]["qjsSignalDispatch"] == 0, f"{tag} A5 with-listener diag: {a5_yes['diag']}")

        require(a6_no["diag"]["instanceTickQjsTicks"] == 3 and a6_no["diag"]["qjsFastEmitSignal"] == 3 and a6_no["diag"]["qjsFastEmitSignalFallback"] == 0 and a6_no["diag"]["qjsSignalDispatch"] == 0, f"{tag} A6 no-listener diag: {a6_no['diag']}")
        require(a6_yes["diag"]["instanceTickQjsTicks"] == 3 and a6_yes["diag"]["qjsFastEmitSignal"] == 3 and a6_yes["diag"]["qjsFastEmitSignalFallback"] == 0 and a6_yes["diag"]["qjsSignalDispatch"] == 3, f"{tag} A6 diag: {a6_yes['diag']}")
        require(a7_no["diag"]["instanceTickQjsTicks"] == 3 and a7_no["diag"]["qjsFastEmitSignal"] == 3 and a7_no["diag"]["qjsFastEmitSignalFallback"] == 0 and a7_no["diag"]["qjsSignalDispatch"] == 0, f"{tag} A7 no-listener diag: {a7_no['diag']}")
        require(a7_yes["diag"]["instanceTickQjsTicks"] == 3 and a7_yes["diag"]["qjsFastEmitSignal"] == 3 and a7_yes["diag"]["qjsFastEmitSignalFallback"] == 0 and a7_yes["diag"]["qjsSignalDispatch"] == 3, f"{tag} A7 diag: {a7_yes['diag']}")

        require(a8["diag"]["directLifecycleTicks"] == a8["deltaEmits"] and a8["diag"]["qjsFastEmitSignal"] == a8["deltaEmits"] and a8["diag"]["qjsSignalDispatch"] == a8["deltaEmits"], f"{tag} A8 diag: {a8['diag']}")
        require(b1["diag"]["qjsFastEmitSignal"] == 2 and b1["diag"]["qjsSignalDispatch"] == 2, f"{tag} B1 diag: {b1['diag']}")
        require(c4["diagOv"]["qjsFastEmitSignal"] == 0 and c4["diagRest"]["qjsFastEmitSignal"] == 1 and c4["diagRest"]["qjsSignalDispatch"] == 1, f"{tag} C4 diag: {c4}")

        cd = res.get("cleanupDiag")
        require(isinstance(cd, dict), f"{tag} missing cleanupDiag dict: {cd!r}")
        for k in CLEANUP_DIAG_KEYS:
            require(k in cd, f"{tag} missing post-cleanup diag key {k!r}: {cd}")
            require(is_exact_int(cd[k]) and cd[k] == 0, f"{tag} post-cleanup diag non-zero/invalid {k}={cd[k]!r}: {cd}")


def main():
    if not __debug__:
        print(
            "[FAIL] run-minigame-p3-2-signal-baseline refuses to run under Python -O (optimized mode disables assert).",
            file=sys.stderr,
        )
        sys.exit(2)

    ap = argparse.ArgumentParser(description="Portable colocated P3.2a synchronous signal semantic & diag baseline suite")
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
    ap.add_argument("--json-out", default="")
    args = ap.parse_args()

    want_wasm_sha = args.wasm_sha.strip().lower()
    want_js_sha = args.js_sha.strip().lower()
    if bool(want_wasm_sha) != bool(want_js_sha):
        print("[FAIL] --wasm-sha and --js-sha must be provided together as a pair.", file=sys.stderr)
        sys.exit(2)
    if want_wasm_sha:
        for flag_name, digest in (("--wasm-sha", want_wasm_sha), ("--js-sha", want_js_sha)):
            if len(digest) != 64 or any(ch not in "0123456789abcdef" for ch in digest):
                print(f"[FAIL] {flag_name} must be a 64-character lowercase/uppercase hex SHA-256 digest.", file=sys.stderr)
                sys.exit(2)

    wasm_path = Path(args.wasm) if args.wasm else None
    js_path = Path(args.js) if args.js else None
    web_h5_dir = Path(args.web_h5_dir) if args.web_h5_dir else None

    if not wasm_path or not js_path or not web_h5_dir or not wasm_path.exists() or not js_path.exists() or not web_h5_dir.exists():
        print("[SKIPPED] run-minigame-p3-2-signal-baseline: explicit colocated fixture (--wasm/--js/--web-h5-dir) not provided.")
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

    summary_payload = {
        "suite": "run-minigame-p3-2-signal-baseline",
        "diagMode": bool(args.diag_mode),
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

    with tempfile.TemporaryDirectory(prefix="godottsx-p3-2a-sig-") as scratch:
        suite_dir = Path(scratch)
        proj = suite_dir / "proj_p32a"
        (proj / "scripts" / "ts").mkdir(parents=True)
        (proj / "project.godot").write_text(
            'config_version=5\n[application]\nconfig/name="p3_2a_signal_baseline"\n',
            encoding="utf-8",
        )
        (proj / "scripts" / "ts" / "01_signal_baseline.ts").write_text(SUITE_TS, encoding="utf-8")

        cp = subprocess.run(
            ["node", "-e", COMPILE_DRIVER_JS, str(proj), str(suite_dir / "p32a")],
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
        compile_info = json.loads(lines[-1])
        summary_payload["compiler"] = compile_info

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
                                assert_session_results(engine, pack_mode, args.diag_mode, res)
                                sess_key = f"{engine}_{pack_mode}"
                                summary_payload["sessions"][sess_key] = {
                                    "engine": engine,
                                    "browserVersion": browser_ver,
                                    "packMode": pack_mode,
                                    **res,
                                }
                                print(
                                    f"[PASS] {engine} ({browser_ver}) pack={pack_mode} diag={args.diag_mode} "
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

    if args.json_out:
        out_path = Path(args.json_out)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(summary_payload, indent=2) + "\n", encoding="utf-8")

    print("[PASS] run-minigame-p3-2-signal-baseline")


if __name__ == "__main__":
    main()
