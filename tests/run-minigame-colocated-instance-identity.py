#!/usr/bin/env python3
"""
Portable, explicit-fixture regression test for GodotTSX Colocated VM
Field-Order & Cross-Generation Instance Identity.

Coverage:
  1. 64-pair field-order matrix (Chrome & desktop WebKit x single & same-vendor split
     x 4x4 layouts A/B/C JBTV v1 and D JBTV v2):
       - Real SceneTree Node2D mounting (`GodotTSXScript` + `node.setScript` + `addChild`)
       - Explicit named JSON restore (reversed keys, zero/negative/bool/CJK/nested/host pos)
       - Same-generation descriptor + Reflect + single valueOf + subsequent step usability
       - Isolated cross-reload stale direct access, saved old descriptor `.call(newUnit)`,
         and `Reflect.get/set(oldUnit, 'hp', ..., newUnit)` (zero valueOf, zero field/host mutation)
  2. 16-case representative cross-instance, method & edge-case suite (A->A/B/C/D):
       - Constructor `initialProps` restore (`vm.instantiateClass`)
       - Live same-gen `hitOne` / `hitWave` + bystander isolation + JBTV v2 `moveNode2D`
       - Same-gen descriptor borrow across live instances & reverse borrow onto stale object
       - Forged `{__jbInstId}`, Proxy wrapper, raw `Int32Array` against script-array param
       - Throwing `valueOf` runs exactly once and leaves field intact
       - Cross-reload stale TVM methods (`old.step()`, `NewProto.step.call(old)` -> JSB_OBJECT_DISPOSED),
         stale single/array args (zero collision), plain JS method intact, alive old host Node2D intact
  3. 24-case cross-generation TVM slot mis-dispatch & host-write lock (A->A, A->D):
       - `current`, `oldReceiver`, `newReceiver` with `(liveNode, { valueOf() { return 6; } })`
       - Verifies A's `step` at slot 0, D's `moveNode2D` at slot 0 and `step` at slot 1
       - Old functions (on both old and valid new receivers) throw `JSB_OBJECT_DISPOSED`
         with 0 conversions, 0 node movement, 0 field/bystander mutation, and healthy recovery
  4. 4-session TVM-only swap (`loadTvmJseBundle`) compatibility check:
       - Preserves loaded JS modules while invalidating stale pre-swap TVM function slots
  5. 24-case TVM-only lifecycle slot identity suite (Chrome & desktop WebKit x single & split):
       - Reordered `@fast _process` / `_physics_process` vs non-equivalent `unrelated*`
       - Full-bundle A->B / B->A positive controls, TVM-only A->B (same slot, different
         semantics), B->A (out-of-range), A->A (same version), A->B->A rollback, and
         full-bundle recovery
       - Covers single & batch `jb_hu_tick_instance_n`, real Godot SceneTree
         `_physics_process` (`NOTIFICATION_PHYSICS_PROCESS`), inheritance, JS overrides,
         `_ready()` overrides, plain JS lifecycle, writable tag tampering, and old-instance
         stale-field omission recording.

Exit codes:
  0 - all planned checks executed and passed with 0 failures, 0 blocks, 0 uncaught page errors
  1 - deterministic semantic assertion failure
  2 - missing fixture, SHA-256 mismatch, environment/browser error, or unexecuted case
"""

import argparse
import hashlib
import http.server
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]

LAYOUTS = [
    {"name": "A", "fields": ["hp", "x", "energy"], "atoms": ["hp", "x", "energy"], "format": 1},
    {"name": "B", "fields": ["energy", "x", "hp"], "atoms": ["hp", "x", "energy"], "format": 1},
    {"name": "C", "fields": ["hp", "x", "energy"], "atoms": ["x", "energy", "hp"], "format": 1},
    {"name": "D", "fields": ["x", "energy", "hp"], "atoms": ["energy", "hp", "x"], "format": 2},
]

COMPILE_PACKS_JS = r"""
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { compileProjectMinigameHotUpdateJse } = require(path.join(process.cwd(), "tools", "godottsx-hotupdate", "compile-hotupdate-bundle.cjs"));

const outDir = process.argv[2];
const layouts = JSON.parse(process.argv[3]);
const delta = { hp: -7.5, x: 2.25, energy: 3.5 };
const masterKey32 = crypto.randomBytes(32);

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "ephemeral.key"), masterKey32);

const meta = {
  keyBytes: masterKey32.length,
  vendorContentId: "",
  packs: [],
};

for (let idx = 0; idx < layouts.length; idx++) {
  const layout = layouts[idx];
  const projDir = path.join(outDir, "proj_" + layout.name);
  fs.mkdirSync(path.join(projDir, "scripts", "ts"), { recursive: true });
  fs.writeFileSync(
    path.join(projDir, "project.godot"),
    `config_version=5\n[application]\nconfig/name="coloc_id_${layout.name}"\n`,
    "utf8",
  );

  const tsSource = `import {
  ClassDB,
  Engine,
  GodotBehaviour,
  Node,
  Node2D,
  Node3D,
  SceneTree,
  Vector2,
  gdclass,
  gdexport,
  fast,
} from "godottsx/godot";

const LAYOUT_NAME: string = ${JSON.stringify(layout.name)};
const LAYOUT_VERSION: string = "1.${idx}.0";
const g: any = globalThis;

@gdclass({ name: "OrderUnit", base: "Node2D" })
export class OrderUnit extends GodotBehaviour<Node2D> {
  ${layout.fields.map((f) => `@gdexport("float")\n  ${f} = 9;`).join("\n  ")}
  label = "unset";
  enabled = true;
  state: any = {};

  @fast
  step(): void {
    ${layout.atoms.map((f) => `this.${f} += (${delta[f]});`).join("\n    ")}
  }

  @fast
  hitOne(target: OrderUnit): number {
    target.x += 2.25;
    target.hp = Math.max(0, target.hp - 7.5);
    return target.hp;
  }

  @fast
  hitWave(targets: OrderUnit[]): number {
    let alive: int = 0;
    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      t.x += 2.25;
      t.hp = Math.max(0, t.hp - 7.5);
      if (t.hp > 0) alive = (alive + 1) | 0;
    }
    return alive;
  }

  plainJsTag(): string {
    return "plain_js:" + LAYOUT_NAME + ":" + LAYOUT_VERSION;
  }

  restoreNamed(named: Record<string, any>): void {
    for (const key of Object.keys(named)) {
      (this as any)[key] = named[key];
    }
  }

  snapshot(): Record<string, any> {
    return {
      hp: this.hp,
      x: this.x,
      energy: this.energy,
      enabled: this.enabled,
      label: this.label,
      state: this.state,
    };
  }
}

${layout.format === 2 ? '/** @fast */\nexport function moveNode2D(node: Node2D, dx: number): void {\n  node.translate(new Vector2(dx, 1));\n}\n' : ""}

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

function ensureHostContainer(): Node3D {
  if (!g.__colocProbeContainer) {
    const { parent } = findSceneParentAndRuntimePath();
    const c = new Node3D();
    c.name = "ColocIdentityRegressionHost";
    parent.addChild(c);
    g.__colocProbeContainer = c;
    g.__colocProbeNodes = [];
  }
  return g.__colocProbeContainer as Node3D;
}

function readNodePos(node: any): number[] | null {
  if (!node) return null;
  try {
    const p = node.position;
    return [Number(p.x), Number(p.y)];
  } catch {
    return null;
  }
}

function readNodeId(node: any): string {
  if (!node) return "";
  try {
    if (typeof node.getInstanceId === "function") return String(node.getInstanceId());
    if (typeof node.get_instance_id === "function") return String(node.get_instance_id());
    return String(node.name || "");
  } catch {
    return "";
  }
}

export function getLayoutTag(): string {
  return LAYOUT_NAME + ":" + LAYOUT_VERSION;
}

export function cleanupMountedScene(): boolean {
  if (g.__colocProbeContainer) {
    try {
      const c = g.__colocProbeContainer;
      const p = c.getParent ? c.getParent() : null;
      if (p) p.removeChild(c);
      c.free();
    } catch {}
  }
  g.__colocProbeContainer = null;
  g.__colocProbeNodes = [];
  g.__colocUnits = {};
  g.__colocNodes = {};
  return true;
}

export function mountOrderUnit(tag: string, initX: number, initY: number): Record<string, any> {
  const { runtimeRel } = findSceneParentAndRuntimePath();
  const container = ensureHostContainer();
  if (!g.__colocUnits) g.__colocUnits = {};
  if (!g.__colocNodes) g.__colocNodes = {};

  const collectedIds: number[] = [];
  const collectedInsts: any[] = [];
  const hadOwnReady = Object.prototype.hasOwnProperty.call(GodotBehaviour.prototype, "_ready");
  const prevReady = (GodotBehaviour.prototype as any)._ready;
  (GodotBehaviour.prototype as any)._ready = function (this: any) {
    collectedIds.push(Number(this.__jbInstId || 0));
    collectedInsts.push(this);
  };
  let node: Node2D;
  try {
    const srcText = [
      "@gdclass({ name: 'OrderUnit', base: 'Node2D', manifest: 'res://game-ts/godottsx.bundle.json', runtime: '" + runtimeRel + "' })",
      "export class OrderUnit extends GodotBehaviour {",
      "  _process(delta: number): void {}",
      "}",
    ].join("\\n");
    const scr: any = ClassDB.instantiate("GodotTSXScript");
    scr.set("source_code", srcText);
    node = new Node2D();
    node.name = "OU_" + LAYOUT_NAME + "_" + tag;
    node.position = new Vector2(initX, initY);
    node.setScript(scr);
    container.addChild(node);
    node.setProcess(false);
  } finally {
    if (hadOwnReady) (GodotBehaviour.prototype as any)._ready = prevReady;
    else delete (GodotBehaviour.prototype as any)._ready;
  }

  const inst = collectedInsts[0] || null;
  const instId = collectedIds[0] || -1;
  g.__colocUnits[tag] = inst;
  g.__colocNodes[tag] = node;
  if (Array.isArray(g.__colocProbeNodes)) g.__colocProbeNodes.push(node);

  const hpDesc = inst ? Object.getOwnPropertyDescriptor(inst, "hp") : null;
  return {
    layout: LAYOUT_NAME,
    version: LAYOUT_VERSION,
    tag,
    instId,
    nodeHandle: inst ? Number(inst.__nodeHandle) : -1,
    nodeInstanceId: readNodeId(node),
    nodePos: readNodePos(node),
    ownerMatchesNode: Boolean(inst && inst.owner && readNodeId(inst.owner) === readNodeId(node)),
    stepNative: String(OrderUnit.prototype.step).includes("[native code]"),
    hitOneNative: String(OrderUnit.prototype.hitOne).includes("[native code]"),
    hitWaveNative: String(OrderUnit.prototype.hitWave).includes("[native code]"),
    hasFastHpAccessor: Boolean(hpDesc && typeof hpDesc.get === "function" && typeof hpDesc.set === "function"),
    hpConfigurable: Boolean(hpDesc && hpDesc.configurable),
    hpEnumerable: Boolean(hpDesc && hpDesc.enumerable),
  };
}

export function restoreUnitByProps(tag: string, jsonText: string): Record<string, any> {
  const unit = g.__colocUnits && g.__colocUnits[tag];
  if (!unit) throw new Error("missing unit: " + tag);
  const parsed = JSON.parse(jsonText);
  unit.restoreNamed(parsed);
  return {
    keysOrder: Object.keys(parsed),
    snapshot: unit.snapshot(),
  };
}

export function stepUnit(tag: string): Record<string, any> {
  const unit = g.__colocUnits && g.__colocUnits[tag];
  if (!unit) throw new Error("missing unit: " + tag);
  unit.step();
  return unit.snapshot();
}

export function snapshotUnit(tag: string): Record<string, any> {
  const unit = g.__colocUnits && g.__colocUnits[tag];
  const node = g.__colocNodes && g.__colocNodes[tag];
  if (!unit) throw new Error("missing unit: " + tag);
  return {
    instId: Number(unit.__jbInstId),
    nodeHandle: Number(unit.__nodeHandle),
    nodeInstanceId: readNodeId(node),
    nodePos: readNodePos(node),
    snapshot: unit.snapshot(),
  };
}

export function writeHostPosViaOwner(tag: string, nx: number, ny: number): Record<string, any> {
  const unit = g.__colocUnits && g.__colocUnits[tag];
  const node = g.__colocNodes && g.__colocNodes[tag];
  if (!unit || !unit.owner) throw new Error("missing unit/owner: " + tag);
  unit.owner.position = new Vector2(nx, ny);
  return {
    ownerPos: readNodePos(unit.owner),
    nodePos: readNodePos(node),
  };
}

export function checkCurrentGenAccessors(tag: string, probeVal: number): Record<string, any> {
  const unit = g.__colocUnits && g.__colocUnits[tag];
  if (!unit) throw new Error("missing unit: " + tag);
  const desc = Object.getOwnPropertyDescriptor(unit, "hp")!;
  const before = desc.get!.call(unit);
  let valueOfHits = 0;
  desc.set!.call(unit, {
    valueOf() {
      valueOfHits += 1;
      return probeVal;
    },
  } as any);
  const afterDescSet = Reflect.get(unit, "hp", unit);
  Reflect.set(unit, "hp", before, unit);
  const afterReflectRestore = unit.hp;

  // Conversion throwing error must execute valueOf() exactly once and leave field intact
  let throwHits = 0;
  let throwMsg = "";
  try {
    unit.hp = {
      valueOf() {
        throwHits += 1;
        throw new Error("E_CONV_ONCE");
      },
    } as any;
  } catch (e: any) {
    throwMsg = String(e && e.message ? e.message : e);
  }

  return {
    configurable: desc.configurable === true,
    enumerable: desc.enumerable === true,
    before,
    afterDescSet,
    afterReflectRestore,
    valueOfHits,
    throwHits,
    throwMsg,
    snapshot: unit.snapshot(),
  };
}

export function saveOldRefsAcrossReload(tag: string): Record<string, any> {
  const unit = g.__colocUnits && g.__colocUnits[tag];
  const node = g.__colocNodes && g.__colocNodes[tag];
  if (!unit) throw new Error("missing unit: " + tag);
  const desc = Object.getOwnPropertyDescriptor(unit, "hp");
  const fns = Array.isArray(g.__jb_tvm_fns) ? g.__jb_tvm_fns : [];
  g.__savedOld = {
    layout: LAYOUT_NAME,
    version: LAYOUT_VERSION,
    instId: Number(unit.__jbInstId),
    nodeHandle: Number(unit.__nodeHandle),
    nodeInstanceId: readNodeId(node),
    unit,
    node,
    hpDesc: desc,
    stepFn: unit.step,
    oldSlot: fns.indexOf(unit.step),
    hitOneFn: unit.hitOne,
    hitWaveFn: unit.hitWave,
  };
  return {
    saved: true,
    instId: Number(unit.__jbInstId),
    nodeInstanceId: readNodeId(node),
    oldSlot: g.__savedOld.oldSlot,
    hasGet: Boolean(desc && typeof desc.get === "function"),
    hasSet: Boolean(desc && typeof desc.set === "function"),
  };
}

export function probeStaleAccessor(mode: string, newTag: string): Record<string, any> {
  const saved = g.__savedOld;
  const newUnit = g.__colocUnits && g.__colocUnits[newTag];
  const newNode = g.__colocNodes && g.__colocNodes[newTag];
  if (!saved || !saved.unit || !newUnit) {
    return { missing: true };
  }
  const before = newUnit.snapshot();
  const beforeNewPos = readNodePos(newNode);
  const beforeOldPos = readNodePos(saved.node);

  const wrapRead = (fn: () => any) => {
    try {
      const v = fn();
      return {
        threw: false,
        error: null,
        isUndefined: v === undefined,
        valueType: typeof v,
        value: v === undefined ? null : v,
      };
    } catch (e: any) {
      return {
        threw: true,
        error: String(e && e.message ? e.message : e),
        isUndefined: false,
        valueType: "error",
        value: null,
      };
    }
  };

  let valueOfHits = 0;
  const evilVal: any = {
    valueOf() {
      valueOfHits += 1;
      return 777;
    },
  };

  const wrapWrite = (fn: () => void) => {
    try {
      fn();
      return { threw: false, error: null };
    } catch (e: any) {
      return { threw: true, error: String(e && e.message ? e.message : e) };
    }
  };

  let readRes: any;
  let writeRes: any;
  if (mode === "direct") {
    readRes = wrapRead(() => saved.unit.hp);
    writeRes = wrapWrite(() => { saved.unit.hp = evilVal; });
  } else if (mode === "saved") {
    readRes = wrapRead(() => saved.hpDesc.get.call(newUnit));
    writeRes = wrapWrite(() => { saved.hpDesc.set.call(newUnit, evilVal); });
  } else if (mode === "reflect") {
    readRes = wrapRead(() => Reflect.get(saved.unit, "hp", newUnit));
    writeRes = wrapWrite(() => { Reflect.set(saved.unit, "hp", evilVal, newUnit); });
  } else {
    throw new Error("unknown stale mode: " + mode);
  }

  const after = newUnit.snapshot();
  const afterNewPos = readNodePos(newNode);
  const afterOldPos = readNodePos(saved.node);
  const changed = ["hp", "x", "energy"].filter((k) => before[k] !== after[k]);
  return {
    mode,
    oldInstId: saved.instId,
    newInstId: Number(newUnit.__jbInstId),
    reusedInstId: saved.instId === Number(newUnit.__jbInstId),
    read: readRes,
    write: { ...writeRes, valueOfHits },
    before,
    after,
    changed,
    beforeNewPos,
    afterNewPos,
    beforeOldPos,
    afterOldPos,
  };
}

export function testLiveCrossInstance(bossTag: string, t1Tag: string, t2Tag: string, byTag: string): Record<string, any> {
  const boss = g.__colocUnits[bossTag];
  const t1 = g.__colocUnits[t1Tag];
  const t2 = g.__colocUnits[t2Tag];
  const by = g.__colocUnits[byTag];
  const before = {
    t1: t1.snapshot(),
    t2: t2.snapshot(),
    by: by.snapshot(),
    byPos: readNodePos(g.__colocNodes[byTag]),
  };
  // Also test valid same-gen descriptor borrowing across live instances
  const descT1 = Object.getOwnPropertyDescriptor(t1, "hp")!;
  const borrowedReadT2 = descT1.get!.call(t2);
  descT1.set!.call(t2, 42);
  const borrowedAfterSetT2 = t2.hp;
  descT1.set!.call(t2, borrowedReadT2);
  const sameGenBorrowOk = borrowedReadT2 === 40 && borrowedAfterSetT2 === 42 && t2.hp === 40 && t1.hp === 100;

  const singleRet = boss.hitOne(t1);
  const afterSingle = {
    t1: t1.snapshot(),
    t2: t2.snapshot(),
    by: by.snapshot(),
  };
  const waveRet = boss.hitWave([t1, t2]);
  const afterWave = {
    t1: t1.snapshot(),
    t2: t2.snapshot(),
    by: by.snapshot(),
    byPos: readNodePos(g.__colocNodes[byTag]),
  };
  let jbtv2Translate: Record<string, any> | null = null;
  ${layout.format === 2 ? 'const beforeT1Pos = readNodePos(g.__colocNodes[t1Tag]);\n  moveNode2D(g.__colocNodes[t1Tag], 5);\n  const afterT1Pos = readNodePos(g.__colocNodes[t1Tag]);\n  jbtv2Translate = {\n    native: String(moveNode2D).includes("[native code]"),\n    beforeT1Pos,\n    afterT1Pos,\n    byPosAfter: readNodePos(g.__colocNodes[byTag]),\n  };' : ""}
  return {
    bossId: Number(boss.__jbInstId),
    t1Id: Number(t1.__jbInstId),
    t2Id: Number(t2.__jbInstId),
    byId: Number(by.__jbInstId),
    sameGenBorrowOk,
    singleRet,
    waveRet,
    before,
    afterSingle,
    afterWave,
    jbtv2Translate,
  };
}

export function probeCrossGenMethodAndArg(
  action: string,
  bossTag: string,
  new1Tag: string,
  byTag: string,
): Record<string, any> {
  const saved = g.__savedOld;
  const boss = g.__colocUnits[bossTag];
  const new1 = g.__colocUnits[new1Tag];
  const by = g.__colocUnits[byTag];
  const before = {
    new1: new1.snapshot(),
    by: by.snapshot(),
    new1Pos: readNodePos(g.__colocNodes[new1Tag]),
    oldPos: readNodePos(saved.node),
    byPos: readNodePos(g.__colocNodes[byTag]),
  };

  let threw = false;
  let errorName: string | null = null;
  let error: string | null = null;
  let ret: any = null;
  let valueOfHits = 0;
  const evilNum: any = {
    valueOf() {
      valueOfHits += 1;
      return 777;
    },
  };

  try {
    if (action === "oldPlainJsMethod") {
      ret = saved.unit.plainJsTag();
    } else if (action === "oldTvmMethodOnOldThis") {
      ret = saved.unit.step();
    } else if (action === "newProtoTvmMethodOnOldThis") {
      ret = OrderUnit.prototype.step.call(saved.unit);
    } else if (action === "staleSingleArg") {
      ret = boss.hitOne(saved.unit);
    } else if (action === "staleArrayArg") {
      ret = boss.hitWave([saved.unit]);
    } else if (action === "oldOwnerPosWriteAliveNode") {
      saved.unit.owner.position = new Vector2(33, 44);
      ret = readNodePos(saved.node);
    } else if (action === "reverseBorrowNewDescOnOld") {
      const newDesc = Object.getOwnPropertyDescriptor(new1, "hp")!;
      const r1 = newDesc.get!.call(saved.unit);
      newDesc.set!.call(saved.unit, evilNum);
      const r2 = Reflect.get(new1, "hp", saved.unit);
      Reflect.set(new1, "hp", evilNum, saved.unit);
      ret = { r1Undef: r1 === undefined, r2Undef: r2 === undefined };
    } else if (action === "forgedSameIdObject") {
      const forged: any = { __jbInstId: Number(new1.__jbInstId) };
      const newDesc = Object.getOwnPropertyDescriptor(new1, "hp")!;
      const rGet = newDesc.get!.call(forged);
      newDesc.set!.call(forged, evilNum);
      let stepErr = "";
      try {
        OrderUnit.prototype.step.call(forged);
      } catch (e: any) {
        stepErr = String(e && e.message ? e.message : e);
      }
      const hitOneRet = boss.hitOne(forged);
      const hitWaveRet = boss.hitWave([forged]);
      const rawBufRet = boss.hitWave(new Int32Array([Number(new1.__jbInstId)]) as any);
      ret = {
        rGetUndef: rGet === undefined,
        stepErr,
        hitOneRet,
        hitWaveRet,
        rawBufRet,
      };
    } else if (action === "proxyWrappingLive") {
      const proxied: any = new Proxy(new1, {});
      const newDesc = Object.getOwnPropertyDescriptor(new1, "hp")!;
      const rGet = newDesc.get!.call(proxied);
      newDesc.set!.call(proxied, evilNum);
      let stepErr = "";
      try {
        OrderUnit.prototype.step.call(proxied);
      } catch (e: any) {
        stepErr = String(e && e.message ? e.message : e);
      }
      const hitOneRet = boss.hitOne(proxied);
      const hitWaveRet = boss.hitWave([proxied]);
      ret = {
        rGetUndef: rGet === undefined,
        stepErr,
        hitOneRet,
        hitWaveRet,
      };
    } else {
      throw new Error("unknown action: " + action);
    }
  } catch (e: any) {
    threw = true;
    errorName = e && e.name ? String(e.name) : null;
    error = String(e && e.message ? e.message : e);
  }

  const after = {
    new1: new1.snapshot(),
    by: by.snapshot(),
    new1Pos: readNodePos(g.__colocNodes[new1Tag]),
    oldPos: readNodePos(saved.node),
    byPos: readNodePos(g.__colocNodes[byTag]),
  };
  const new1Changed = ["hp", "x", "energy"].filter((k) => before.new1[k] !== after.new1[k]);
  const byChanged = ["hp", "x", "energy"].filter((k) => before.by[k] !== after.by[k]);

  // Verify live instance still executes normally after the probe
  new1.step();
  const afterRecovery = new1.snapshot();

  return {
    action,
    oldInstId: saved.instId,
    new1InstId: Number(new1.__jbInstId),
    reusedInstId: saved.instId === Number(new1.__jbInstId),
    threw,
    errorName,
    error,
    valueOfHits,
    ret: ret === undefined ? null : ret,
    before,
    after,
    afterRecovery,
    new1Changed,
    byChanged,
  };
}

export function observeSlotDispatch(mode: string, liveTag: string, byTag: string): Record<string, any> {
  const saved = g.__savedOld;
  const live = g.__colocUnits[liveTag];
  const node = g.__colocNodes[liveTag];
  const by = g.__colocUnits[byTag];
  const byNode = g.__colocNodes[byTag];
  const snap = () => ({
    fields: live.snapshot(),
    pos: readNodePos(node),
    oldPos: readNodePos(saved.node),
    byFields: by.snapshot(),
    byPos: readNodePos(byNode),
  });
  const before = snap();
  let conversions = 0;
  let errorName = "";
  let error = "";
  const distance: any = {
    valueOf() {
      conversions += 1;
      return 6;
    },
  };
  try {
    if (mode === "oldReceiver") (saved.unit as any).step(node, distance);
    else if (mode === "newReceiver") saved.stepFn.call(live, node, distance);
    else if (mode === "current") (live as any).step(node, distance);
    else throw new Error("bad mode: " + mode);
  } catch (err: any) {
    errorName = err && err.name ? String(err.name) : "";
    error = String(err && err.message ? err.message : err);
  }
  const after = snap();
  live.step();
  const recovery = snap();
  const fns = Array.isArray(g.__jb_tvm_fns) ? g.__jb_tvm_fns : [];
  return {
    before,
    after,
    recovery,
    conversions,
    errorName,
    error,
    oldSlot: saved.oldSlot,
    sameOldMethod: saved.stepFn === saved.unit.step,
    newMethod: live.step !== saved.stepFn,
    liveSlot: fns.indexOf(live.step),
  };
}

export function probeTvmOnlyAfterSwap(): Record<string, any> {
  const saved = g.__savedOld;
  let oldStepErr = "";
  try {
    saved.unit.step();
  } catch (e: any) {
    oldStepErr = String(e && e.message ? e.message : e);
  }
  const fns = Array.isArray(g.__jb_tvm_fns) ? g.__jb_tvm_fns : [];
  return {
    layoutTagStillLoaded: getLayoutTag(),
    oldStepErr,
    newTvmFnCount: fns.length,
    newFn0Native: Boolean(fns[0] && String(fns[0]).includes("[native code]")),
  };
}
`;

  fs.writeFileSync(path.join(projDir, "scripts", "ts", "OrderUnit.ts"), tsSource, "utf8");

  const compiled = compileProjectMinigameHotUpdateJse({
    projectDir: projDir,
    masterKey32,
    version: `1.${idx}.0`,
    enforceFastContract: true,
    splitVendor: true,
  });

  const bin = compiled.tvmBinary;
  assert.equal(bin.toString("ascii", 0, 4), "JBTV", `bad JBTV magic for ${layout.name}`);
  const jbtvFormat = bin.readUInt32LE(4);
  assert.equal(jbtvFormat, layout.format, `expected JBTV v${layout.format} for ${layout.name}, got v${jbtvFormat}`);

  const atomCount = bin.readUInt32LE(8);
  const physicalAtoms = [];
  let off = 12;
  for (let i = 0; i < atomCount; i++) {
    const slen = bin.readUInt32LE(off);
    off += 4;
    physicalAtoms.push(bin.toString("utf8", off, off + slen));
    off += slen;
  }
  assert.deepEqual(physicalAtoms, layout.atoms, `physical atoms mismatch for ${layout.name}`);
  assert.deepEqual(compiled.symbolMap.atoms, physicalAtoms, `symbolMap.atoms mismatch for ${layout.name}`);

  const accel = compiled.tvmStats.acceleratedDetails.map((d) => d.symbol);
  const slots = compiled.symbolMap.functions.map((f) => [f.symbol, f.funcId]);
  assert.ok(accel.includes("OrderUnit.step"), `missing TVM OrderUnit.step on ${layout.name}`);
  assert.ok(accel.includes("OrderUnit.hitOne"), `missing TVM OrderUnit.hitOne on ${layout.name}`);
  assert.ok(accel.includes("OrderUnit.hitWave"), `missing TVM OrderUnit.hitWave on ${layout.name}`);
  if (layout.format === 2) {
    assert.ok(accel.includes("moveNode2D"), `missing TVM moveNode2D on ${layout.name}`);
  }

  if (idx === 0) {
    meta.vendorContentId = compiled.vendorSplit.vendorContentId;
    fs.writeFileSync(path.join(outDir, "shared.vendor.jse"), compiled.vendorSplit.vendorJseBuffer);
  } else {
    assert.equal(compiled.vendorSplit.vendorContentId, meta.vendorContentId, `vendorContentId drift on ${layout.name}`);
  }

  fs.writeFileSync(path.join(outDir, `${layout.name}.single.jse`), compiled.jseBuffer);
  fs.writeFileSync(path.join(outDir, `${layout.name}.logic.jse`), compiled.vendorSplit.logicJseBuffer);

  meta.packs.push({
    name: layout.name,
    version: `1.${idx}.0`,
    fields: layout.fields,
    physicalAtoms,
    jbtvFormat,
    acceleratedSymbols: accel,
    slots,
    singleBytes: compiled.jseBuffer.length,
    logicBytes: compiled.vendorSplit.logicJseBuffer.length,
    vendorBytes: compiled.vendorSplit.vendorJseBuffer.length,
  });
}

const tvmLifeSpecs = [
  { name: "TvmA", version: "2.0.0", fields: ["hp", "procCalls", "phyCalls", "wrongCalls", "x"], insertUnrelated: false },
  { name: "TvmB", version: "2.1.0", fields: ["wrongCalls", "x", "phyCalls", "hp", "procCalls"], insertUnrelated: true },
];
meta.tvmLifePacks = [];

for (const spec of tvmLifeSpecs) {
  const projDir = path.join(outDir, "proj_" + spec.name);
  fs.mkdirSync(path.join(projDir, "scripts", "ts"), { recursive: true });
  fs.writeFileSync(
    path.join(projDir, "project.godot"),
    `config_version=5\n[application]\nconfig/name="coloc_tvmlife_${spec.name}"\n`,
    "utf8",
  );

  const unrelatedDecls = spec.insertUnrelated
    ? [
        "  @fast",
        "  unrelatedProcess(delta: number): void {",
        "    this.hp += 321;",
        "    this.wrongCalls += 1;",
        "  }",
        "  @fast",
        "  unrelatedPhysics(delta: number): void {",
        "    this.hp += 777;",
        "    this.wrongCalls += 1;",
        "  }",
      ].join("\n")
    : "";

  const lifeTs = `import {
  ClassDB,
  Engine,
  GodotBehaviour,
  Node,
  Node2D,
  Node3D,
  SceneTree,
  Vector2,
  gdclass,
  gdexport,
  fast,
} from "godottsx/godot";

const PACK_NAME: string = ${JSON.stringify(spec.name)};
const g: any = globalThis;

@gdclass({ name: "TvmLifeUnit", base: "Node2D" })
export class TvmLifeUnit extends GodotBehaviour<Node2D> {
  ${spec.fields.map((f) => `@gdexport("float")\n  ${f} = 0;`).join("\n  ")}
${unrelatedDecls}
  @fast
  _process(delta: number): void {
    this.hp += delta;
    this.procCalls += 1;
  }

  @fast
  _physics_process(delta: number): void {
    this.hp += delta;
    this.phyCalls += 1;
  }

  plainJsTag(): string {
    return "plain:" + PACK_NAME;
  }
}

@gdclass({ name: "ChildTvmLifeUnit", base: "Node2D" })
export class ChildTvmLifeUnit extends TvmLifeUnit {}

@gdclass({ name: "OverrideTvmLifeUnit", base: "Node2D" })
export class OverrideTvmLifeUnit extends TvmLifeUnit {
  lastJsNote = "";

  _process(delta: number): void {
    this.lastJsNote = "override:" + PACK_NAME;
    this.hp += delta * 2;
    this.procCalls += 1;
  }

  _physics_process(delta: number): void {
    this.lastJsNote = "override_phy:" + PACK_NAME;
    this.hp += delta * 2;
    this.phyCalls += 1;
  }
}

@gdclass({ name: "ReadyOverrideUnit", base: "Node2D" })
export class ReadyOverrideUnit extends TvmLifeUnit {
  _ready(): void {
    (this as any)._process = (delta: number): void => {
      this.hp += delta * 3;
      this.procCalls += 1;
    };
    (this as any)._physics_process = (delta: number): void => {
      this.hp += delta * 3;
      this.phyCalls += 1;
    };
  }
}

@gdclass({ name: "PlainLifeUnit", base: "Node2D" })
export class PlainLifeUnit extends GodotBehaviour<Node2D> {
  hp = 0;
  procCalls = 0;
  phyCalls = 0;
  wrongCalls = 0;
  lastJsNote = "";

  _process(delta: number): void {
    this.lastJsNote = "plain:" + PACK_NAME;
    this.hp += delta;
    this.procCalls += 1;
  }

  _physics_process(delta: number): void {
    this.lastJsNote = "plain_phy:" + PACK_NAME;
    this.hp += delta;
    this.phyCalls += 1;
  }
}

function findSceneParentAndRuntime(): { parent: Node; runtimeRel: string } {
  const tree = Engine.getMainLoop() as SceneTree;
  const root = tree.root;
  const q: Node[] = [root];
  while (q.length > 0) {
    const cur = q.shift()!;
    const cnt = cur.getChildCount();
    for (let i = 0; i < cnt; i++) {
      const ch = cur.getChild(i);
      if (ch && ch.name === "GodotTSXRuntime") {
        return { parent: cur, runtimeRel: "../GodotTSXRuntime" };
      }
      if (ch) q.push(ch);
    }
  }
  return { parent: root, runtimeRel: "../../GodotTSXRuntime" };
}

function ensureLifeHost(): Node3D {
  if (g.__colocTvmLifeHost && typeof g.__colocTvmLifeHost.isInsideTree === "function" && g.__colocTvmLifeHost.isInsideTree()) {
    return g.__colocTvmLifeHost;
  }
  const { parent, runtimeRel } = findSceneParentAndRuntime();
  g.__colocTvmLifeRuntimeRel = runtimeRel;
  const host = new Node3D();
  host.name = "ColocTvmLifeHost";
  parent.addChild(host);
  g.__colocTvmLifeHost = host;
  return host;
}

export function cleanupTvmLifeScene(): string {
  const nodes: Record<string, any> = g.__colocTvmLifeNodes || {};
  for (const k of Object.keys(nodes)) {
    const n = nodes[k];
    try {
      if (n && typeof n.setProcess === "function") n.setProcess(false);
      if (n && typeof n.setPhysicsProcess === "function") n.setPhysicsProcess(false);
      if (n && typeof n.getParent === "function" && n.getParent()) n.getParent().removeChild(n);
      if (n && typeof n.free === "function") n.free();
    } catch (_e) {}
  }
  g.__colocTvmLifeNodes = {};
  g.__colocTvmLifeUnits = {};
  if (g.__colocTvmLifeHost) {
    try {
      const h = g.__colocTvmLifeHost;
      if (typeof h.getParent === "function" && h.getParent()) h.getParent().removeChild(h);
      if (typeof h.free === "function") h.free();
    } catch (_e) {}
    g.__colocTvmLifeHost = null;
  }
  return "ok";
}

export function mountLifeUnit(className: string, tag: string, initHp: number, tamperTags: boolean): any {
  const host = ensureLifeHost();
  const runtimeRel = String(g.__colocTvmLifeRuntimeRel || "../../GodotTSXRuntime");
  const reg: Record<string, any> = g.__jb_gdclasses || {};
  const ctor = reg[className];
  if (typeof ctor !== "function") {
    throw new Error("missing ctor for " + className);
  }
  if (tamperTags) {
    try {
      (ctor as any).__tvmUpdateSlot = 0;
      (ctor as any).__tvmPhysicsSlot = 1;
    } catch (_e) {}
  }

  let captured: any = null;
  const origCtor = reg[className];
  reg[className] = function WrappedLifeCtor(...args: any[]) {
    const inst = new origCtor(...args);
    captured = inst;
    return inst;
  };
  Object.setPrototypeOf(reg[className], origCtor);
  reg[className].prototype = origCtor.prototype;

  let node: Node2D | null = null;
  try {
    const srcText = [
      "@gdclass({ name: '" + className + "', base: 'Node2D', manifest: 'res://game-ts/godottsx.bundle.json', runtime: '" + runtimeRel + "' })",
      "export class " + className + " extends GodotBehaviour {",
      "  _process(delta: number): void {}",
      "  _physics_process(delta: number): void {}",
      "}",
    ].join("\\n");
    const scr: any = ClassDB.instantiate("GodotTSXScript");
    scr.set("source_code", srcText);
    node = new Node2D();
    node.position = new Vector2(10, 20);
    node.setScript(scr);
    host.addChild(node);
    node.setProcess(false);
    node.setPhysicsProcess(false);
  } finally {
    reg[className] = origCtor;
  }

  if (!captured || !node) {
    throw new Error("failed to capture mounted " + className);
  }
  captured.hp = initHp;
  captured.procCalls = 0;
  captured.phyCalls = 0;
  captured.wrongCalls = 0;
  if (!g.__colocTvmLifeUnits) g.__colocTvmLifeUnits = {};
  if (!g.__colocTvmLifeNodes) g.__colocTvmLifeNodes = {};
  g.__colocTvmLifeUnits[tag] = captured;
  g.__colocTvmLifeNodes[tag] = node;
  return {
    pack: PACK_NAME,
    className,
    instId: Number(captured.__jbInstId),
    phyDelta: Number(node.getPhysicsProcessDeltaTime()),
    procDelta: Number(node.getProcessDeltaTime()),
  };
}

export function inspectLifeUnit(tag: string): any {
  const inst = (g.__colocTvmLifeUnits || {})[tag];
  if (!inst) return { missing: true };
  const fns = Array.isArray(g.__jb_tvm_fns) ? g.__jb_tvm_fns : [];
  const hpVal = inst.hp;
  const serialized = JSON.stringify({ hp: hpVal, procCalls: inst.procCalls, phyCalls: inst.phyCalls, wrongCalls: inst.wrongCalls });
  return {
    module: PACK_NAME,
    id: Number(inst.__jbInstId),
    hp: hpVal,
    hpIsUndefined: hpVal === undefined,
    jsonOmitsHp: !serialized.includes('"hp"'),
    procCalls: inst.procCalls,
    phyCalls: inst.phyCalls,
    wrongCalls: inst.wrongCalls,
    updateSlotTag: (inst.constructor as any).__tvmUpdateSlot,
    physicsSlotTag: (inst.constructor as any).__tvmPhysicsSlot,
    currentProcIndex: fns.indexOf(inst._process),
    currentPhyIndex: fns.indexOf(inst._physics_process),
    plainTag: typeof inst.plainJsTag === "function" ? String(inst.plainJsTag()) : "",
  };
}

export function fireHostPhysicsTick(tag: string): any {
  const node = (g.__colocTvmLifeNodes || {})[tag];
  if (!node) throw new Error("missing node for " + tag);
  const phyDelta = Number(node.getPhysicsProcessDeltaTime());
  // Node.NOTIFICATION_PHYSICS_PROCESS = 16 -> GodotTSXScriptInstance::_notification -> godottsx_web_colocated_try_direct_tick(ptr, 3, delta)
  node.notification(16);
  return { phyDelta };
}

export function fireHostProcessTick(tag: string): any {
  const node = (g.__colocTvmLifeNodes || {})[tag];
  if (!node) throw new Error("missing node for " + tag);
  const procDelta = Number(node.getProcessDeltaTime());
  // Node.NOTIFICATION_PROCESS = 17 -> GodotTSXScriptInstance::_notification -> godottsx_web_colocated_try_direct_tick(ptr, 2, delta)
  node.notification(17);
  return { procDelta };
}
`;

  fs.writeFileSync(path.join(projDir, "scripts", "ts", "TvmLifeUnit.ts"), lifeTs, "utf8");
  const compiled = compileProjectMinigameHotUpdateJse({
    projectDir: projDir,
    masterKey32,
    bundleVersion: spec.version,
    includeTier2Tvm: true,
    splitVendor: true,
    entryModuleId: "scripts/ts/TvmLifeUnit.js",
  });
  assert.equal(compiled.vendorSplit.vendorContentId, meta.vendorContentId, `vendorContentId drift on ${spec.name}`);
  const slots = compiled.symbolMap.functions.map((f) => [f.symbol, f.funcId]);
  fs.writeFileSync(path.join(outDir, `${spec.name}.single.jse`), compiled.jseBuffer);
  fs.writeFileSync(path.join(outDir, `${spec.name}.logic.jse`), compiled.vendorSplit.logicJseBuffer);
  meta.tvmLifePacks.push({
    name: spec.name,
    version: spec.version,
    fields: spec.fields,
    slots,
    fnCount: slots.length,
    singleBytes: compiled.jseBuffer.length,
    logicBytes: compiled.vendorSplit.logicJseBuffer.length,
  });
}

process.stdout.write(JSON.stringify(meta) + "\n");
"""


def sha256_file(path: Path) -> str:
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
    cfg = json.loads(base_cfg_text[idx + len(prefix) :].strip().rstrip(";"))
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
            if clean in ("/godot/index.wasm", "/index.wasm"):
                return str(wasm_path)
            if clean in ("/godot/index.js", "/index.js"):
                return str(js_path)
            if clean.startswith("/__suite/"):
                return str(suite_dir / clean[len("/__suite/") :])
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

        def log_message(self, fmt, *args):
            pass

    return Handler


BOOT_AND_INIT_VM_JS = r"""async ({ packMode, layoutNames }) => {
  const { MiniGameDualHotUpdateVm } = globalThis.__godottsxHotUpdateClient;
  const fetchBytes = async (name) => {
    const r = await fetch("/__suite/" + name);
    if (!r.ok) throw new Error("fetch " + name + " -> " + r.status);
    return new Uint8Array(await r.arrayBuffer());
  };
  const m = globalThis.__godottsxGodotWasmModule || globalThis.__godottsxGodotModule;
  const exp = m && m.__godottsxStaticWasmExports;
  const ridFn = exp && (exp.godottsx_typed_abi_runtime_id || exp._godottsx_typed_abi_runtime_id);
  const runtimeId = typeof ridFn === "function" ? (ridFn() >>> 0) : 0;

  const vm = await MiniGameDualHotUpdateVm.instantiate({ root: globalThis, preferColocated: true });
  const isColocated = typeof vm.isColocated === "function" ? Boolean(vm.isColocated()) : Boolean(vm._colocated);
  if (!isColocated) {
    throw new Error("ABORT: VM fell back to non-colocated standalone mode!");
  }
  const key = await fetchBytes("ephemeral.key");
  vm.setMasterKey(key);
  const packBytes = {};
  if (packMode === "split") {
    const vendorBytes = await fetchBytes("shared.vendor.jse");
    vm.loadVendorJseBundle(vendorBytes);
    for (const ln of layoutNames) {
      packBytes[ln] = await fetchBytes(`${ln}.logic.jse`);
    }
  } else {
    for (const ln of layoutNames) {
      packBytes[ln] = await fetchBytes(`${ln}.single.jse`);
    }
  }
  globalThis.__colocProbeState = {
    vm,
    packMode,
    runtimeId,
    isColocated,
    packBytes,
    vendorReloadCount: packMode === "split" ? 1 : 0,
  };
  return { isColocated, runtimeId, packMode, vendorReloadCount: globalThis.__colocProbeState.vendorReloadCount };
}"""


RUN_SINGLE_PAIR_JS = r"""async ({ fromName, toName }) => {
  const st = globalThis.__colocProbeState;
  const vm = st.vm;
  const MOD = "scripts/ts/OrderUnit.js";
  const call = (fn, args = []) => vm.callModuleExport(MOD, fn, args);

  const initial = {
    energy: 0,
    x: -12.5,
    hp: 100.25,
    enabled: false,
    label: "测试-42",
    state: { slot: 5, items: [3, 2, 1] },
  };
  const delta = { hp: -7.5, x: 2.25, energy: 3.5 };
  const stepExpected = (s) => ({
    ...s,
    hp: s.hp + delta.hp,
    x: s.x + delta.x,
    energy: s.energy + delta.energy,
  });
  const afterStep1 = stepExpected(initial);
  const expected = stepExpected(afterStep1);
  const afterStep3 = stepExpected(expected);

  const deepEq = (a, b) => {
    if (Object.is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) {
        if (!deepEq(a[i], b[i])) return false;
      }
      return true;
    }
    if (typeof a === "object") {
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (const k of ka) {
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!deepEq(a[k], b[k])) return false;
      }
      return true;
    }
    return false;
  };

  const runCycle = (subMode) => {
    vm.loadJseBundle(st.packBytes[fromName]);
    call("cleanupMountedScene");
    const mOld = call("mountOrderUnit", ["old", 10, 20]);
    call("restoreUnitByProps", ["old", JSON.stringify(initial)]);
    const oldInitSnap = call("snapshotUnit", ["old"]).snapshot;
    const oldStep1Snap = call("stepUnit", ["old"]);
    const oldHostWrite = call("writeHostPosViaOwner", ["old", 11, 22]);
    const savedMeta = call("saveOldRefsAcrossReload", ["old"]);
    const reversedObj = Object.fromEntries(Object.entries(oldStep1Snap).reverse());
    const reversedJson = JSON.stringify(reversedObj);

    vm.loadJseBundle(st.packBytes[toName]);
    const mNew = call("mountOrderUnit", ["new", 50, 60]);
    const restored = call("restoreUnitByProps", ["new", reversedJson]);
    const newStep2Snap = call("stepUnit", ["new"]);
    const newHostWrite = call("writeHostPosViaOwner", ["new", 55, 66]);

    if (subMode === "current") {
      const currentRes = call("checkCurrentGenAccessors", ["new", 61.5]);
      const currentPostStepSnap = call("stepUnit", ["new"]);
      call("cleanupMountedScene");
      return {
        mOld,
        mNew,
        oldInitMatches: deepEq(oldInitSnap, initial),
        oldStep1Matches: deepEq(oldStep1Snap, afterStep1),
        oldHostWrite,
        savedMeta,
        restoredMatchesStep1: deepEq(restored.snapshot, afterStep1),
        restoredKeysOrder: restored.keysOrder,
        newStep2Snap,
        newStep2MatchesExpected: deepEq(newStep2Snap, expected),
        newHostWrite,
        currentRes,
        currentPostStepMatchesExpected3: deepEq(currentPostStepSnap, afterStep3),
      };
    }

    const staleRes = call("probeStaleAccessor", [subMode, "new"]);
    const postStaleStep = call("stepUnit", ["new"]);
    call("cleanupMountedScene");
    return {
      mOld,
      mNew,
      oldInitMatches: deepEq(oldInitSnap, initial),
      oldStep1Matches: deepEq(oldStep1Snap, afterStep1),
      oldHostWrite,
      savedMeta,
      restoredMatchesStep1: deepEq(restored.snapshot, afterStep1),
      restoredKeysOrder: restored.keysOrder,
      newStep2Snap,
      newStep2MatchesExpected: deepEq(newStep2Snap, expected),
      newHostWrite,
      staleRes,
      postStaleStepMatchesExpected3: deepEq(postStaleStep, afterStep3),
    };
  };

  const currentCycle = runCycle("current");
  const directCycle = runCycle("direct");
  const savedCycle = runCycle("saved");
  const reflectCycle = runCycle("reflect");

  const isInvalidAccess = (entry) => {
    if (!entry) return false;
    if (entry.threw) {
      return typeof entry.error === "string" && entry.error.includes("JSB_OBJECT_DISPOSED");
    }
    return entry.isUndefined === true;
  };
  const isInvalidWrite = (cycle) => {
    const stale = cycle.staleRes;
    if (!stale || !stale.write) return false;
    const writeSafe = stale.write.threw
      ? typeof stale.write.error === "string" && stale.write.error.includes("JSB_OBJECT_DISPOSED")
      : true;
    return (
      stale.reusedInstId === true &&
      writeSafe &&
      stale.write.valueOfHits === 0 &&
      stale.changed.length === 0 &&
      deepEq(stale.after, expected) &&
      deepEq(stale.afterNewPos, stale.beforeNewPos) &&
      deepEq(stale.afterOldPos, stale.beforeOldPos) &&
      cycle.postStaleStepMatchesExpected3 === true
    );
  };

  const namedOk =
    currentCycle.oldInitMatches &&
    currentCycle.oldStep1Matches &&
    currentCycle.restoredMatchesStep1 &&
    currentCycle.newStep2MatchesExpected &&
    deepEq(currentCycle.oldHostWrite.nodePos, [11, 22]) &&
    deepEq(currentCycle.newHostWrite.nodePos, [55, 66]) &&
    currentCycle.mOld.stepNative === true &&
    currentCycle.mNew.stepNative === true &&
    currentCycle.mOld.ownerMatchesNode === true &&
    currentCycle.mNew.ownerMatchesNode === true &&
    currentCycle.mOld.nodeInstanceId !== currentCycle.mNew.nodeInstanceId;

  const cur = currentCycle.currentRes;
  const currentOk = Boolean(
    cur &&
    cur.configurable === true &&
    cur.enumerable === true &&
    cur.before === expected.hp &&
    cur.afterDescSet === 61.5 &&
    cur.afterReflectRestore === expected.hp &&
    cur.valueOfHits === 1 &&
    cur.throwHits === 1 &&
    typeof cur.throwMsg === "string" &&
    cur.throwMsg.includes("E_CONV_ONCE") &&
    deepEq(cur.snapshot, expected) &&
    currentCycle.currentPostStepMatchesExpected3 === true
  );

  const directReadOk = isInvalidAccess(directCycle.staleRes.read);
  const directWriteOk = isInvalidWrite(directCycle);
  const savedReadOk = isInvalidAccess(savedCycle.staleRes.read);
  const savedWriteOk = isInvalidWrite(savedCycle);
  const reflectReadOk = isInvalidAccess(reflectCycle.staleRes.read);
  const reflectWriteOk = isInvalidWrite(reflectCycle);

  return {
    from: fromName,
    to: toName,
    reusedInstId: {
      direct: directCycle.staleRes.reusedInstId,
      saved: savedCycle.staleRes.reusedInstId,
      reflect: reflectCycle.staleRes.reusedInstId,
      oldInstId: directCycle.mOld.instId,
      newInstId: directCycle.mNew.instId,
    },
    hostNodes: {
      oldNodeId: directCycle.mOld.nodeInstanceId,
      newNodeId: directCycle.mNew.nodeInstanceId,
      oldNodeHandle: directCycle.mOld.nodeHandle,
      newNodeHandle: directCycle.mNew.nodeHandle,
      oldPosAfterWrite: directCycle.oldHostWrite.nodePos,
      newPosAfterWrite: directCycle.newHostWrite.nodePos,
    },
    tvmEvidence: {
      fromStepNative: directCycle.mOld.stepNative,
      toStepNative: directCycle.mNew.stepNative,
      toHasFastHpAccessor: directCycle.mNew.hasFastHpAccessor,
    },
    checks: {
      named: namedOk,
      current: currentOk,
      directRead: directReadOk,
      directWrite: directWriteOk,
      direct: directReadOk && directWriteOk,
      savedRead: savedReadOk,
      savedWrite: savedWriteOk,
      reflectRead: reflectReadOk,
      reflectWrite: reflectWriteOk,
    },
    details: {
      direct: directCycle.staleRes,
      saved: savedCycle.staleRes,
      reflect: reflectCycle.staleRes,
      restoredKeysOrder: directCycle.restoredKeysOrder,
    },
  };
}"""


RUN_EXTRA_IDENTITY_JS = r"""async ({ fromName, toName }) => {
  const st = globalThis.__colocProbeState;
  const vm = st.vm;
  const MOD = "scripts/ts/OrderUnit.js";
  const call = (fn, args = []) => vm.callModuleExport(MOD, fn, args);

  const initial = {
    energy: 0,
    x: -12.5,
    hp: 100.25,
    enabled: false,
    label: "测试-42",
    state: { slot: 5, items: [3, 2, 1] },
  };
  const deepEq = (a, b) => {
    if (Object.is(a, b)) return true;
    if (typeof a !== typeof b || a === null || b === null) return false;
    if (Array.isArray(a) || Array.isArray(b)) {
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) {
        if (!deepEq(a[i], b[i])) return false;
      }
      return true;
    }
    if (typeof a === "object") {
      const ka = Object.keys(a);
      const kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (const k of ka) {
        if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
        if (!deepEq(a[k], b[k])) return false;
      }
      return true;
    }
    return false;
  };

  let ctorInitialPropsRes = null;
  try {
    vm.loadJseBundle(st.packBytes[toName]);
    const revProps = Object.fromEntries(Object.entries(initial).reverse());
    const cid = vm.instantiateClass("OrderUnit", 0, revProps);
    const snapBefore = vm.callInstanceMethod(cid, "snapshot", []);
    vm.callInstanceMethod(cid, "step", []);
    const snapAfter = vm.callInstanceMethod(cid, "snapshot", []);
    ctorInitialPropsRes = {
      ok:
        cid === 1 &&
        deepEq(snapBefore, initial) &&
        snapAfter.hp === 92.75 &&
        snapAfter.x === -10.25 &&
        snapAfter.energy === 3.5,
      instId: cid,
      snapBefore,
      snapAfter,
    };
  } catch (e) {
    ctorInitialPropsRes = { ok: false, error: String(e && e.message ? e.message : e) };
  }

  vm.loadJseBundle(st.packBytes[toName]);
  call("cleanupMountedScene");
  const mBoss = call("mountOrderUnit", ["boss", 1, 2]);
  call("mountOrderUnit", ["t1", 10, 20]);
  call("mountOrderUnit", ["t2", 30, 40]);
  call("mountOrderUnit", ["by", 70, 80]);
  call("restoreUnitByProps", ["t1", JSON.stringify({ hp: 100, x: 0, energy: 5, enabled: true, label: "t1", state: { id: 1 } })]);
  call("restoreUnitByProps", ["t2", JSON.stringify({ hp: 40, x: 10, energy: 6, enabled: true, label: "t2", state: { id: 2 } })]);
  call("restoreUnitByProps", ["by", JSON.stringify({ hp: 170, x: 50, energy: 9, enabled: true, label: "by", state: { id: 3 } })]);
  const liveCross = call("testLiveCrossInstance", ["boss", "t1", "t2", "by"]);
  call("cleanupMountedScene");

  const liveCrossOk =
    mBoss.hitOneNative === true &&
    mBoss.hitWaveNative === true &&
    liveCross.sameGenBorrowOk === true &&
    liveCross.singleRet === 92.5 &&
    liveCross.afterSingle.t1.hp === 92.5 &&
    liveCross.afterSingle.t1.x === 2.25 &&
    liveCross.afterSingle.t2.hp === 40 &&
    liveCross.afterSingle.by.hp === 170 &&
    liveCross.waveRet === 2 &&
    liveCross.afterWave.t1.hp === 85 &&
    liveCross.afterWave.t1.x === 4.5 &&
    liveCross.afterWave.t2.hp === 32.5 &&
    liveCross.afterWave.t2.x === 12.25 &&
    liveCross.afterWave.by.hp === 170 &&
    liveCross.afterWave.by.x === 50 &&
    deepEq(liveCross.afterWave.byPos, [70, 80]) &&
    (toName !== "D" ||
      Boolean(
        liveCross.jbtv2Translate &&
        liveCross.jbtv2Translate.native === true &&
        deepEq(liveCross.jbtv2Translate.beforeT1Pos, [10, 20]) &&
        deepEq(liveCross.jbtv2Translate.afterT1Pos, [15, 21]) &&
        deepEq(liveCross.jbtv2Translate.byPosAfter, [70, 80])
      ));

  const actions = [
    "oldPlainJsMethod",
    "oldTvmMethodOnOldThis",
    "newProtoTvmMethodOnOldThis",
    "staleSingleArg",
    "staleArrayArg",
    "oldOwnerPosWriteAliveNode",
    "reverseBorrowNewDescOnOld",
    "forgedSameIdObject",
    "proxyWrappingLive",
  ];
  const crossGenResults = {};
  for (const action of actions) {
    vm.loadJseBundle(st.packBytes[fromName]);
    call("cleanupMountedScene");
    const mOld = call("mountOrderUnit", ["old1", 11, 22]);
    call("restoreUnitByProps", ["old1", JSON.stringify({ hp: 100.25, x: -12.5, energy: 0, enabled: false, label: "old", state: { g: 1 } })]);
    call("saveOldRefsAcrossReload", ["old1"]);

    vm.loadJseBundle(st.packBytes[toName]);
    const mNew1 = call("mountOrderUnit", ["new1", 50, 60]);
    const mNewBoss = call("mountOrderUnit", ["nboss", 51, 61]);
    const mNewBy = call("mountOrderUnit", ["nby", 90, 100]);
    call("restoreUnitByProps", ["new1", JSON.stringify({ hp: 170, x: 5, energy: 12, enabled: true, label: "new1", state: { g: 2 } })]);
    call("restoreUnitByProps", ["nby", JSON.stringify({ hp: 210, x: 88, energy: 15, enabled: true, label: "nby", state: { g: 2 } })]);
    const res = call("probeCrossGenMethodAndArg", [action, "nboss", "new1", "nby"]);
    call("cleanupMountedScene");

    const rec = {
      ...res,
      oldNodeId: mOld.nodeInstanceId,
      new1NodeId: mNew1.nodeInstanceId,
      bossInstId: mNewBoss.instId,
      byInstId: mNewBy.instId,
    };

    const recoveryOk =
      rec.afterRecovery.hp === 162.5 &&
      rec.afterRecovery.x === 7.25 &&
      rec.afterRecovery.energy === 15.5;
    const baseClean =
      rec.reusedInstId === true &&
      rec.oldNodeId !== rec.new1NodeId &&
      rec.new1Changed.length === 0 &&
      rec.byChanged.length === 0 &&
      deepEq(rec.after.new1Pos, [50, 60]) &&
      deepEq(rec.after.byPos, [90, 100]) &&
      recoveryOk;

    let ok = false;
    if (action === "oldPlainJsMethod") {
      ok = baseClean && !rec.threw && rec.ret === "plain_js:A:1.0.0" && deepEq(rec.after.oldPos, [11, 22]);
    } else if (action === "oldOwnerPosWriteAliveNode") {
      ok = baseClean && !rec.threw && deepEq(rec.after.oldPos, [33, 44]);
    } else if (action === "oldTvmMethodOnOldThis" || action === "newProtoTvmMethodOnOldThis") {
      ok =
        baseClean &&
        rec.threw === true &&
        typeof rec.error === "string" &&
        rec.error.includes("JSB_OBJECT_DISPOSED") &&
        deepEq(rec.after.oldPos, [11, 22]);
    } else if (action === "staleSingleArg" || action === "staleArrayArg") {
      ok = baseClean && deepEq(rec.after.oldPos, [11, 22]);
    } else if (action === "reverseBorrowNewDescOnOld") {
      ok =
        baseClean &&
        !rec.threw &&
        rec.valueOfHits === 0 &&
        rec.ret &&
        rec.ret.r1Undef === true &&
        rec.ret.r2Undef === true &&
        deepEq(rec.after.oldPos, [11, 22]);
    } else if (action === "forgedSameIdObject") {
      ok =
        baseClean &&
        !rec.threw &&
        rec.valueOfHits === 0 &&
        rec.ret &&
        rec.ret.rGetUndef === true &&
        typeof rec.ret.stepErr === "string" &&
        rec.ret.stepErr.includes("JSB_OBJECT_DISPOSED") &&
        deepEq(rec.after.oldPos, [11, 22]);
    } else if (action === "proxyWrappingLive") {
      ok =
        baseClean &&
        !rec.threw &&
        rec.valueOfHits === 0 &&
        rec.ret &&
        rec.ret.rGetUndef === true &&
        typeof rec.ret.stepErr === "string" &&
        rec.ret.stepErr.includes("JSB_OBJECT_DISPOSED") &&
        deepEq(rec.after.oldPos, [11, 22]);
    }
    rec.ok = ok;
    crossGenResults[action] = rec;
  }

  return {
    from: fromName,
    to: toName,
    ctorInitialProps: ctorInitialPropsRes,
    liveCross: { ok: liveCrossOk, ...liveCross },
    crossGen: crossGenResults,
  };
}"""


RUN_SLOT_DISPATCH_CASE_JS = r"""async ({ targetName, mode }) => {
  const st = globalThis.__colocProbeState;
  const vm = st.vm;
  const MOD = "scripts/ts/OrderUnit.js";
  const call = (fn, args = []) => vm.callModuleExport(MOD, fn, args);

  vm.loadJseBundle(st.packBytes["A"]);
  call("cleanupMountedScene");
  const oldMount = call("mountOrderUnit", ["old", 11, 22]);
  call("saveOldRefsAcrossReload", ["old"]);

  vm.loadJseBundle(st.packBytes[targetName]);
  const liveMount = call("mountOrderUnit", ["live", 50, 60]);
  call("mountOrderUnit", ["by", 90, 100]);
  call("restoreUnitByProps", ["live", JSON.stringify({ hp: 170, x: 5, energy: 12 })]);
  call("restoreUnitByProps", ["by", JSON.stringify({ hp: 210, x: 88, energy: 15 })]);
  const result = call("observeSlotDispatch", [mode, "live", "by"]);
  call("cleanupMountedScene");
  return { oldMount, liveMount, result };
}"""


RUN_TVM_ONLY_COMPAT_JS = r"""async () => {
  const st = globalThis.__colocProbeState;
  const vm = st.vm;
  const MOD = "scripts/ts/OrderUnit.js";
  const call = (fn, args = []) => vm.callModuleExport(MOD, fn, args);

  vm.loadJseBundle(st.packBytes["A"]);
  call("cleanupMountedScene");
  call("mountOrderUnit", ["old", 11, 22]);
  call("saveOldRefsAcrossReload", ["old"]);

  vm.loadTvmJseBundle(st.packBytes["D"]);
  const res = call("probeTvmOnlyAfterSwap", []);
  call("cleanupMountedScene");
  return res;
}"""

RUN_TVM_ONLY_LIFECYCLE_JS = r"""async ({ scenario, slots }) => {
  const st = globalThis.__colocProbeState;
  const vm = st.vm;
  const MOD = "scripts/ts/TvmLifeUnit.js";
  const call = (fn, args = []) => vm.callModuleExport(MOD, fn, args);
  const readLastError = () => {
    const ptr = vm.exports.jb_hu_get_last_error();
    if (!ptr) return "";
    const mem = new Uint8Array(vm.exports.memory.buffer);
    let end = ptr;
    while (end < mem.length && mem[end] !== 0) end++;
    return new TextDecoder().decode(mem.subarray(ptr, end));
  };
  const near = (a, b) => Math.abs(Number(a) - Number(b)) < 1e-6;
  const loadFull = (name) => vm.loadJseBundle(st.packBytes[name]);
  const loadPartial = (name) => vm.loadTvmJseBundle(st.packBytes[name]);

  const checkDisposedProcess = (id, tag, ticks) => {
    const before = call("inspectLifeUnit", [tag]);
    const rc = vm.exports.jb_hu_tick_instance_n(id, 0.25, ticks);
    const err = readLastError();
    const after = call("inspectLifeUnit", [tag]);
    const ok = (
      rc === -4 &&
      err.includes("JSB_OBJECT_DISPOSED") &&
      near(after.hp, before.hp) &&
      after.procCalls === before.procCalls &&
      after.wrongCalls === 0
    );
    return { ok, rc, err, before, after, ticks };
  };

  const checkDisposedPhysics = (tag) => {
    const before = call("inspectLifeUnit", [tag]);
    const fired = call("fireHostPhysicsTick", [tag]);
    const err = readLastError();
    const after = call("inspectLifeUnit", [tag]);
    const ok = (
      fired.phyDelta > 0 &&
      err.includes("JSB_OBJECT_DISPOSED") &&
      near(after.hp, before.hp) &&
      after.phyCalls === before.phyCalls &&
      after.wrongCalls === 0
    );
    return { ok, err, phyDelta: fired.phyDelta, before, after, executionMode: "real_godot_scenetree_notification_16" };
  };

  const checkValidLifecycle = (id, tag, expectedPack, expectedProcSlot, expectedPhySlot, mult = 1) => {
    const before = call("inspectLifeUnit", [tag]);
    const rc1 = vm.exports.jb_hu_tick_instance_n(id, 0.25, 1);
    const err1 = readLastError();
    const after1 = call("inspectLifeUnit", [tag]);
    const rc3 = vm.exports.jb_hu_tick_instance_n(id, 0.25, 3);
    const after3 = call("inspectLifeUnit", [tag]);
    const firedPhy = call("fireHostPhysicsTick", [tag]);
    const phyErr = readLastError();
    const afterPhy = call("inspectLifeUnit", [tag]);
    const firedProc = call("fireHostProcessTick", [tag]);
    const procErr = readLastError();
    const afterProc = call("inspectLifeUnit", [tag]);
    const ok = (
      before.module === expectedPack &&
      (expectedProcSlot === null || before.currentProcIndex === expectedProcSlot) &&
      (expectedPhySlot === null || before.currentPhyIndex === expectedPhySlot) &&
      rc1 === 0 &&
      err1 === "" &&
      near(after1.hp, before.hp + 0.25 * mult) &&
      after1.procCalls === before.procCalls + 1 &&
      after1.wrongCalls === 0 &&
      rc3 === 0 &&
      near(after3.hp, after1.hp + 0.75 * mult) &&
      after3.procCalls === after1.procCalls + 3 &&
      after3.wrongCalls === 0 &&
      firedPhy.phyDelta > 0 &&
      phyErr === "" &&
      near(afterPhy.hp, after3.hp + firedPhy.phyDelta * mult) &&
      afterPhy.phyCalls === after3.phyCalls + 1 &&
      afterPhy.wrongCalls === 0 &&
      procErr === "" &&
      near(afterProc.hp, afterPhy.hp + firedProc.procDelta * mult) &&
      afterProc.procCalls === afterPhy.procCalls + 1 &&
      afterProc.wrongCalls === 0
    );
    return {
      ok,
      rc1,
      rc3,
      err1,
      phyErr,
      procErr,
      phyDelta: firedPhy.phyDelta,
      procDelta: firedProc.procDelta,
      before,
      after1,
      after3,
      afterPhy,
      afterProc,
      physicsExecutionMode: "real_godot_scenetree_notification_16",
    };
  };

  if (scenario === "full_A_to_B" || scenario === "full_B_to_A") {
    const from = scenario === "full_A_to_B" ? "TvmA" : "TvmB";
    const to = scenario === "full_A_to_B" ? "TvmB" : "TvmA";
    loadFull(from);
    call("cleanupTvmLifeScene");
    const m1 = call("mountLifeUnit", ["TvmLifeUnit", "first", 100, false]);
    const firstCheck = checkValidLifecycle(
      m1.instId, "first", from,
      slots[from]["TvmLifeUnit._process"],
      slots[from]["TvmLifeUnit._physics_process"],
      1
    );
    loadFull(to);
    call("cleanupTvmLifeScene");
    const m2 = call("mountLifeUnit", ["TvmLifeUnit", "next", 100, false]);
    const nextCheck = checkValidLifecycle(
      m2.instId, "next", to,
      slots[to]["TvmLifeUnit._process"],
      slots[to]["TvmLifeUnit._physics_process"],
      1
    );
    const mChild = call("mountLifeUnit", ["ChildTvmLifeUnit", "child", 100, false]);
    const childCheck = checkValidLifecycle(
      mChild.instId, "child", to,
      slots[to]["TvmLifeUnit._process"],
      slots[to]["TvmLifeUnit._physics_process"],
      1
    );
    const mOver = call("mountLifeUnit", ["OverrideTvmLifeUnit", "over", 100, false]);
    const overCheck = checkValidLifecycle(mOver.instId, "over", to, -1, -1, 2);
    const mReady = call("mountLifeUnit", ["ReadyOverrideUnit", "readyOver", 100, false]);
    const readyCheck = checkValidLifecycle(mReady.instId, "readyOver", to, -1, -1, 3);
    const mPlain = call("mountLifeUnit", ["PlainLifeUnit", "plainTampered", 100, true]);
    const plainCheck = checkValidLifecycle(mPlain.instId, "plainTampered", to, -1, -1, 1);
    call("cleanupTvmLifeScene");
    const ok = firstCheck.ok && nextCheck.ok && childCheck.ok && overCheck.ok && readyCheck.ok && plainCheck.ok;
    return { scenario, from, to, partial: false, ok, firstCheck, nextCheck, childCheck, overCheck, readyCheck, plainCheck };
  }

  if (scenario === "partial_A_to_B" || scenario === "partial_B_to_A" || scenario === "partial_A_to_A") {
    const from = scenario === "partial_B_to_A" ? "TvmB" : "TvmA";
    const to = scenario === "partial_A_to_B" ? "TvmB" : "TvmA";
    loadFull(from);
    call("cleanupTvmLifeScene");
    const m1 = call("mountLifeUnit", ["TvmLifeUnit", "first", 100, false]);
    const firstCheck = checkValidLifecycle(
      m1.instId, "first", from,
      slots[from]["TvmLifeUnit._process"],
      slots[from]["TvmLifeUnit._physics_process"],
      1
    );

    loadPartial(to);
    const retainedOld = call("inspectLifeUnit", ["first"]);
    const retainedOldTickRc = vm.exports.jb_hu_tick_instance_n(m1.instId, 0.25, 1);
    const retainedOldTickErr = readLastError();
    const retainedOldOk = (
      retainedOld.hpIsUndefined === true &&
      retainedOld.jsonOmitsHp === true &&
      retainedOld.currentProcIndex === -1 &&
      retainedOld.currentPhyIndex === -1 &&
      retainedOldTickRc === -4 &&
      retainedOldTickErr.includes("JSB_OBJECT_DISPOSED")
    );

    const m2 = call("mountLifeUnit", ["TvmLifeUnit", "next", 100, false]);
    const proc1 = checkDisposedProcess(m2.instId, "next", 1);
    const proc3 = checkDisposedProcess(m2.instId, "next", 3);
    const phy1 = checkDisposedPhysics("next");
    const nextFinal = call("inspectLifeUnit", ["next"]);
    const nextMetaOk = (
      nextFinal.module === from &&
      nextFinal.plainTag === "plain:" + from &&
      nextFinal.currentProcIndex === -1 &&
      nextFinal.currentPhyIndex === -1 &&
      near(nextFinal.hp, 100) &&
      nextFinal.procCalls === 0 &&
      nextFinal.phyCalls === 0 &&
      nextFinal.wrongCalls === 0
    );

    const mChild = call("mountLifeUnit", ["ChildTvmLifeUnit", "child", 100, false]);
    const childProc = checkDisposedProcess(mChild.instId, "child", 1);
    const childPhy = checkDisposedPhysics("child");

    const mOver = call("mountLifeUnit", ["OverrideTvmLifeUnit", "over", 100, false]);
    const overCheck = checkValidLifecycle(mOver.instId, "over", from, -1, -1, 2);

    const mPlain = call("mountLifeUnit", ["PlainLifeUnit", "plain", 100, true]);
    const plainCheck = checkValidLifecycle(mPlain.instId, "plain", from, -1, -1, 1);

    call("cleanupTvmLifeScene");
    const ok = (
      firstCheck.ok &&
      retainedOldOk &&
      proc1.ok &&
      proc3.ok &&
      phy1.ok &&
      nextMetaOk &&
      childProc.ok &&
      childPhy.ok &&
      overCheck.ok &&
      plainCheck.ok
    );
    return {
      scenario,
      from,
      to,
      partial: true,
      ok,
      firstCheck,
      retainedOld: { ...retainedOld, tickRc: retainedOldTickRc, tickErr: retainedOldTickErr, ok: retainedOldOk },
      proc1,
      proc3,
      phy1,
      nextFinal,
      childProc,
      childPhy,
      overCheck,
      plainCheck,
    };
  }

  // scenario === "rollback_A_B_A_and_full_recover_B"
  loadFull("TvmA");
  call("cleanupTvmLifeScene");
  const mInit = call("mountLifeUnit", ["TvmLifeUnit", "initA", 100, false]);
  const initCheck = checkValidLifecycle(
    mInit.instId, "initA", "TvmA",
    slots["TvmA"]["TvmLifeUnit._process"],
    slots["TvmA"]["TvmLifeUnit._physics_process"],
    1
  );

  loadPartial("TvmB");
  const mSwapB = call("mountLifeUnit", ["TvmLifeUnit", "afterSwapB", 100, false]);
  const swapBProc = checkDisposedProcess(mSwapB.instId, "afterSwapB", 1);
  const swapBPhy = checkDisposedPhysics("afterSwapB");

  // Roll back TVM-only back to TvmA: retained E1 ctor must STILL NOT match E3!
  loadPartial("TvmA");
  const mRollback = call("mountLifeUnit", ["TvmLifeUnit", "afterRollbackA", 100, false]);
  const rollbackProc = checkDisposedProcess(mRollback.instId, "afterRollbackA", 1);
  const rollbackPhy = checkDisposedPhysics("afterRollbackA");

  // Full bundle recovery to TvmB restores verified fast slots and single-write semantics
  loadFull("TvmB");
  call("cleanupTvmLifeScene");
  const mRecover = call("mountLifeUnit", ["TvmLifeUnit", "recoveredB", 100, false]);
  const recoverCheck = checkValidLifecycle(
    mRecover.instId, "recoveredB", "TvmB",
    slots["TvmB"]["TvmLifeUnit._process"],
    slots["TvmB"]["TvmLifeUnit._physics_process"],
    1
  );
  call("cleanupTvmLifeScene");
  const ok = initCheck.ok && swapBProc.ok && swapBPhy.ok && rollbackProc.ok && rollbackPhy.ok && recoverCheck.ok;
  return {
    scenario,
    from: "TvmA",
    to: "TvmB",
    partial: true,
    ok,
    initCheck,
    swapBProc,
    swapBPhy,
    rollbackProc,
    rollbackPhy,
    recoverCheck,
  };
}"""


def resolve_chrome_exe(explicit_exe: str) -> str:
    candidates = []
    if explicit_exe:
        candidates.append(explicit_exe)
    env_exe = os.environ.get("GODOTTSX_CHROME_EXE", "")
    if env_exe:
        candidates.append(env_exe)
    for pf_var in ("PROGRAMFILES", "PROGRAMFILES(X86)"):
        pf = os.environ.get(pf_var, "")
        if pf:
            candidates.append(os.path.join(pf, "Google", "Chrome", "Application", "chrome.exe"))
    for name in ("google-chrome", "chromium", "chrome"):
        w = shutil.which(name)
        if w:
            candidates.append(w)
    for c in candidates:
        if c and Path(c).is_file():
            return c
    return ""


def parse_pairs(spec: str):
    if spec == "all":
        names = [l["name"] for l in LAYOUTS]
        return [(a, b) for a in names for b in names]
    pairs = []
    for item in spec.split(","):
        item = item.strip()
        if not item:
            continue
        a, b = item.split(":", 1)
        pairs.append((a.strip().upper(), b.strip().upper()))
    return pairs


def tick_state(state):
    f = state["fields"]
    return {
        **state,
        "fields": {
            **f,
            "hp": f["hp"] - 7.5,
            "x": f["x"] + 2.25,
            "energy": f["energy"] + 3.5,
        },
    }


def main():
    ap = argparse.ArgumentParser(description="Portable colocated VM field-order & cross-generation instance identity regression")
    ap.add_argument("--build-dir", default="", help="Directory containing formal colocated index.wasm and index.patched.js")
    ap.add_argument("--wasm", default="", help="Explicit path to colocated index.wasm")
    ap.add_argument("--js", default="", help="Explicit path to colocated index.patched.js")
    ap.add_argument("--web-h5-dir", required=True, help="Explicit path to Godot Web-H5 scene directory")
    ap.add_argument("--expected-wasm-sha256", default="", help="Optional required SHA-256 of index.wasm")
    ap.add_argument("--expected-js-sha256", default="", help="Optional required SHA-256 of index.patched.js")
    ap.add_argument("--chrome-exe", default="", help="Optional Chrome executable path")
    ap.add_argument("--engines", default="chrome,webkit")
    ap.add_argument("--packs", default="single,split")
    ap.add_argument("--pairs", default="all")
    ap.add_argument("--json-out", default="", help="Optional JSON report output path")
    args = ap.parse_args()

    wasm_str = args.wasm or (str(Path(args.build_dir) / "index.wasm") if args.build_dir else "")
    js_str = args.js or (str(Path(args.build_dir) / "index.patched.js") if args.build_dir else "")
    if not wasm_str or not js_str:
        print("[BLOCKED] Must provide --build-dir or both --wasm and --js", file=sys.stderr)
        sys.exit(2)

    wasm_path = Path(wasm_str).resolve()
    js_path = Path(js_str).resolve()
    web_h5_dir = Path(args.web_h5_dir).resolve()
    for label, p in [("wasm", wasm_path), ("js", js_path), ("web-h5-dir", web_h5_dir)]:
        if not p.exists():
            print(f"[BLOCKED] Missing required fixture {label}", file=sys.stderr)
            sys.exit(2)
    if not (web_h5_dir / "index.html").is_file():
        print("[BLOCKED] web-h5-dir does not contain index.html", file=sys.stderr)
        sys.exit(2)

    wasm_sha = sha256_file(wasm_path)
    js_sha = sha256_file(js_path)
    if args.expected_wasm_sha256 and wasm_sha != args.expected_wasm_sha256.lower():
        print(f"[BLOCKED] WASM SHA-256 mismatch: got {wasm_sha}, expected {args.expected_wasm_sha256.lower()}", file=sys.stderr)
        sys.exit(2)
    if args.expected_js_sha256 and js_sha != args.expected_js_sha256.lower():
        print(f"[BLOCKED] JS SHA-256 mismatch: got {js_sha}, expected {args.expected_js_sha256.lower()}", file=sys.stderr)
        sys.exit(2)

    try:
        from playwright.sync_api import sync_playwright
    except ImportError as exc:
        print(f"[BLOCKED] playwright not installed: {exc}", file=sys.stderr)
        sys.exit(2)

    engines = [e.strip() for e in args.engines.split(",") if e.strip()]
    packs = [p.strip() for p in args.packs.split(",") if p.strip()]
    pairs = parse_pairs(args.pairs)
    extra_pairs = [("A", "A"), ("A", "B"), ("A", "C"), ("A", "D")] if args.pairs == "all" else pairs
    slot_targets = ("A", "D")
    slot_modes = ("current", "oldReceiver", "newReceiver")

    client_bytes = build_client_browser_js()
    t_start = time.monotonic()

    with tempfile.TemporaryDirectory(prefix="godottsx-coloc-id-reg-") as scratch:
        suite_dir = Path(scratch)
        compile_script = suite_dir / "compile_packs.cjs"
        compile_script.write_text(COMPILE_PACKS_JS, encoding="utf-8")
        cp = subprocess.run(
            ["node", str(compile_script), str(suite_dir), json.dumps(LAYOUTS)],
            cwd=str(REPO_ROOT),
            capture_output=True,
            text=True,
            encoding="utf-8",
        )
        if cp.returncode != 0:
            print(f"[BLOCKED] bundle compilation failed rc={cp.returncode}:\n{cp.stderr or cp.stdout}", file=sys.stderr)
            sys.exit(2)
        compile_meta = json.loads(cp.stdout.strip().splitlines()[-1])
        slots_by_layout = {item["name"]: dict(item["slots"]) for item in compile_meta["packs"]}
        tvm_life_slots = {item["name"]: dict(item["slots"]) for item in compile_meta["tvmLifePacks"]}
        tvm_life_fn_counts = {item["name"]: int(item["fnCount"]) for item in compile_meta["tvmLifePacks"]}
        if not (
            slots_by_layout["A"].get("OrderUnit.step") == 0
            and slots_by_layout["D"].get("moveNode2D") == 0
            and slots_by_layout["D"].get("OrderUnit.step") == 1
        ):
            print(f"[BLOCKED] Unexpected TVM slot layout: {slots_by_layout}", file=sys.stderr)
            sys.exit(2)
        if not (
            tvm_life_slots["TvmA"].get("TvmLifeUnit._process") == 0
            and tvm_life_slots["TvmA"].get("TvmLifeUnit._physics_process") == 1
            and tvm_life_slots["TvmB"].get("TvmLifeUnit.unrelatedProcess") == 0
            and tvm_life_slots["TvmB"].get("TvmLifeUnit.unrelatedPhysics") == 1
            and tvm_life_slots["TvmB"].get("TvmLifeUnit._process") == 2
            and tvm_life_slots["TvmB"].get("TvmLifeUnit._physics_process") == 3
            and tvm_life_slots["TvmB"]["TvmLifeUnit._process"] >= tvm_life_fn_counts["TvmA"]
            and tvm_life_slots["TvmB"]["TvmLifeUnit._physics_process"] >= tvm_life_fn_counts["TvmA"]
        ):
            print(f"[BLOCKED] Unexpected TVM-only lifecycle slot layout: {tvm_life_slots}", file=sys.stderr)
            sys.exit(2)

        tvm_life_scenarios = [
            "full_A_to_B",
            "full_B_to_A",
            "partial_A_to_B",
            "partial_B_to_A",
            "partial_A_to_A",
            "rollback_A_B_A_and_full_recover_B",
        ]

        report = {
            "digests": {
                "wasmBytes": wasm_path.stat().st_size,
                "wasmSha256": wasm_sha,
                "jsBytes": js_path.stat().st_size,
                "jsSha256": js_sha,
            },
            "compileMeta": compile_meta,
            "sessions": [],
            "matrixRows": [],
            "extraRows": [],
            "slotDispatchRows": [],
            "tvmOnlyRows": [],
            "tvmOnlyLifecycleRows": [],
            "summary": {
                "matrixPlanned": len(engines) * len(packs) * len(pairs),
                "matrixExecuted": 0,
                "matrixFailed": 0,
                "totals": {
                    "named": 0,
                    "current": 0,
                    "directRead": 0,
                    "directWrite": 0,
                    "direct": 0,
                    "savedRead": 0,
                    "savedWrite": 0,
                    "reflectRead": 0,
                    "reflectWrite": 0,
                },
                "failedPairCounts": {"named": 0, "current": 0, "direct": 0, "saved": 0, "reflect": 0},
                "changedFields": {"direct": {}, "saved": {}, "reflect": {}},
                "valueOfTriggeredCounts": {"direct": 0, "saved": 0, "reflect": 0},
                "extraPlanned": len(engines) * len(packs) * len(extra_pairs),
                "extraExecuted": 0,
                "extraFailed": 0,
                "extraPassed": {
                    "ctorInitialProps": 0,
                    "liveCross": 0,
                },
                "extraActionFailed": {},
                "slotPlanned": len(engines) * len(packs) * len(slot_targets) * len(slot_modes),
                "slotExecuted": 0,
                "slotFailed": 0,
                "tvmOnlyPlanned": len(engines) * len(packs),
                "tvmOnlyExecuted": 0,
                "tvmOnlyFailed": 0,
                "tvmOnlyLifecyclePlanned": len(engines) * len(packs) * len(tvm_life_scenarios),
                "tvmOnlyLifecycleExecuted": 0,
                "tvmOnlyLifecycleFailed": 0,
                "blockedSessions": 0,
                "uncaughtPageErrors": [],
                "consoleErrors": [],
            },
        }

        print(
            json.dumps(
                {
                    "suite": "run-minigame-colocated-instance-identity",
                    "wasmSha256": wasm_sha,
                    "jsSha256": js_sha,
                    "vendorContentId": compile_meta["vendorContentId"],
                    "slots": slots_by_layout,
                    "tvmLifeSlots": tvm_life_slots,
                }
            ),
            flush=True,
        )

        handler = make_handler(wasm_path, js_path, web_h5_dir, suite_dir, client_bytes)
        blocked_any = False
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
                                    "--disable-background-timer-throttling",
                                    "--disable-renderer-backgrounding",
                                    "--disable-backgrounding-occluded-windows",
                                ],
                            }
                            resolved_chrome = resolve_chrome_exe(args.chrome_exe)
                            if resolved_chrome:
                                launch_kw["executable_path"] = resolved_chrome
                            else:
                                launch_kw["channel"] = "chrome"
                            browser = p.chromium.launch(**launch_kw)
                        elif engine == "webkit":
                            browser = p.webkit.launch(headless=True)
                        else:
                            print(f"[BLOCKED] Unsupported engine: {engine}", file=sys.stderr)
                            sys.exit(2)

                        browser_version = browser.version
                        try:
                            for pack_mode in packs:
                                ctx = browser.new_context(viewport={"width": 640, "height": 480})
                                page = ctx.new_page()
                                sess_page_errors = []
                                sess_console_errors = []
                                page.on("pageerror", lambda err: sess_page_errors.append(f"pageerror: {err}"))
                                page.on(
                                    "console",
                                    lambda msg: sess_console_errors.append(f"console.{msg.type}: {msg.text}")
                                    if msg.type == "error"
                                    else None,
                                )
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
                                    init_info = page.evaluate(
                                        BOOT_AND_INIT_VM_JS,
                                        {"packMode": pack_mode, "layoutNames": [l["name"] for l in LAYOUTS] + ["TvmA", "TvmB"]},
                                    )
                                    if not (
                                        init_info["isColocated"]
                                        and init_info["runtimeId"] > 0
                                        and init_info["vendorReloadCount"] == int(pack_mode == "split")
                                    ):
                                        raise RuntimeError(f"Invalid colocated session init: {init_info}")

                                    sess_rec = {
                                        "engine": engine,
                                        "browserVersion": browser_version,
                                        "packMode": pack_mode,
                                        "isColocated": init_info["isColocated"],
                                        "runtimeId": init_info["runtimeId"],
                                        "vendorReloadCount": init_info["vendorReloadCount"],
                                        "uncaughtPageErrorCount": 0,
                                        "consoleErrorCount": 0,
                                    }
                                    report["sessions"].append(sess_rec)
                                    sm = report["summary"]

                                    # Suite 1: 64-pair field-order matrix
                                    for from_name, to_name in pairs:
                                        row = page.evaluate(
                                            RUN_SINGLE_PAIR_JS,
                                            {"fromName": from_name, "toName": to_name},
                                        )
                                        row["engine"] = engine
                                        row["browserVersion"] = browser_version
                                        row["packMode"] = pack_mode
                                        report["matrixRows"].append(row)
                                        sm["matrixExecuted"] += 1
                                        chk = row["checks"]
                                        for k in sm["totals"]:
                                            if chk.get(k):
                                                sm["totals"][k] += 1
                                        if not chk["named"]:
                                            sm["failedPairCounts"]["named"] += 1
                                        if not chk["current"]:
                                            sm["failedPairCounts"]["current"] += 1
                                        if not chk["direct"]:
                                            sm["failedPairCounts"]["direct"] += 1
                                        if not (chk["savedRead"] and chk["savedWrite"]):
                                            sm["failedPairCounts"]["saved"] += 1
                                        if not (chk["reflectRead"] and chk["reflectWrite"]):
                                            sm["failedPairCounts"]["reflect"] += 1
                                        for mk in ("direct", "saved", "reflect"):
                                            det = row["details"][mk]
                                            for fld in det.get("changed", []):
                                                sm["changedFields"][mk][fld] = sm["changedFields"][mk].get(fld, 0) + 1
                                            if det.get("write", {}).get("valueOfHits", 0) > 0:
                                                sm["valueOfTriggeredCounts"][mk] += 1
                                        row_ok = all(chk.values())
                                        if not row_ok:
                                            sm["matrixFailed"] += 1

                                    # Suite 2: 16 representative cross-instance/method/edge cases
                                    for from_name, to_name in extra_pairs:
                                        ex = page.evaluate(
                                            RUN_EXTRA_IDENTITY_JS,
                                            {"fromName": from_name, "toName": to_name},
                                        )
                                        ex["engine"] = engine
                                        ex["browserVersion"] = browser_version
                                        ex["packMode"] = pack_mode
                                        report["extraRows"].append(ex)
                                        sm["extraExecuted"] += 1
                                        ctor_ok = bool(ex["ctorInitialProps"] and ex["ctorInitialProps"].get("ok"))
                                        live_ok = bool(ex["liveCross"] and ex["liveCross"].get("ok"))
                                        if ctor_ok:
                                            sm["extraPassed"]["ctorInitialProps"] += 1
                                        if live_ok:
                                            sm["extraPassed"]["liveCross"] += 1
                                        all_act_ok = True
                                        for act, ares in ex["crossGen"].items():
                                            if not ares.get("ok"):
                                                all_act_ok = False
                                                sm["extraActionFailed"][act] = sm["extraActionFailed"].get(act, 0) + 1
                                        if not (ctor_ok and live_ok and all_act_ok):
                                            sm["extraFailed"] += 1

                                    # Suite 3: 24-case cross-gen slot mis-dispatch & host-write lock
                                    for target_name in slot_targets:
                                        for mode in slot_modes:
                                            sr = page.evaluate(
                                                RUN_SLOT_DISPATCH_CASE_JS,
                                                {"targetName": target_name, "mode": mode},
                                            )
                                            om, lm, res = sr["oldMount"], sr["liveMount"], sr["result"]
                                            before = res["before"]
                                            after = res["after"]
                                            recovery = res["recovery"]
                                            pre_ok = (
                                                om["layout"] == "A"
                                                and lm["layout"] == target_name
                                                and om["stepNative"] is True
                                                and lm["stepNative"] is True
                                                and om["instId"] == 1
                                                and lm["instId"] == 1
                                                and om["nodeInstanceId"] != lm["nodeInstanceId"]
                                                and res["sameOldMethod"] is True
                                                and res["newMethod"] is True
                                                and res["oldSlot"] == 0
                                                and res["liveSlot"] == slots_by_layout[target_name]["OrderUnit.step"]
                                                and before["pos"] == [50, 60]
                                                and before["oldPos"] == [11, 22]
                                                and before["byPos"] == [90, 100]
                                                and [before["fields"][k] for k in ("hp", "x", "energy")] == [170, 5, 12]
                                                and [before["byFields"][k] for k in ("hp", "x", "energy")] == [210, 88, 15]
                                            )
                                            bystander_ok = (
                                                after["byFields"] == before["byFields"]
                                                and after["byPos"] == [90, 100]
                                                and recovery["byFields"] == before["byFields"]
                                                and recovery["byPos"] == [90, 100]
                                            )
                                            good = pre_ok and bystander_ok and res["conversions"] == 0 and recovery == tick_state(after)
                                            if mode == "current":
                                                good = good and (not res["error"]) and after == tick_state(before)
                                            else:
                                                good = (
                                                    good
                                                    and ("JSB_OBJECT_DISPOSED" in res["error"])
                                                    and after == before
                                                )
                                            slot_row = {
                                                "engine": engine,
                                                "packMode": pack_mode,
                                                "from": "A",
                                                "to": target_name,
                                                "mode": mode,
                                                "ok": good,
                                                "oldInstId": om["instId"],
                                                "liveInstId": lm["instId"],
                                                "oldNodeId": om["nodeInstanceId"],
                                                "liveNodeId": lm["nodeInstanceId"],
                                                "result": res,
                                            }
                                            report["slotDispatchRows"].append(slot_row)
                                            sm["slotExecuted"] += 1
                                            if not good:
                                                sm["slotFailed"] += 1

                                    # Suite 4: TVM-only loadTvmJseBundle compatibility check
                                    tvm_res = page.evaluate(RUN_TVM_ONLY_COMPAT_JS)
                                    tvm_ok = (
                                        tvm_res.get("layoutTagStillLoaded") == "A:1.0.0"
                                        and "JSB_OBJECT_DISPOSED" in str(tvm_res.get("oldStepErr", ""))
                                        and tvm_res.get("newTvmFnCount", 0) >= 4
                                        and tvm_res.get("newFn0Native") is True
                                    )
                                    report["tvmOnlyRows"].append(
                                        {"engine": engine, "packMode": pack_mode, "ok": tvm_ok, **tvm_res}
                                    )
                                    sm["tvmOnlyExecuted"] += 1
                                    if not tvm_ok:
                                        sm["tvmOnlyFailed"] += 1

                                    # Suite 5: Expanded TVM-only lifecycle (_process + real _physics_process) identity suite
                                    for life_scen in tvm_life_scenarios:
                                        lres = page.evaluate(
                                            RUN_TVM_ONLY_LIFECYCLE_JS,
                                            {"scenario": life_scen, "slots": tvm_life_slots},
                                        )
                                        lok = bool(lres.get("ok"))
                                        report["tvmOnlyLifecycleRows"].append(
                                            {"engine": engine, "packMode": pack_mode, **lres}
                                        )
                                        sm["tvmOnlyLifecycleExecuted"] += 1
                                        if not lok:
                                            sm["tvmOnlyLifecycleFailed"] += 1

                                    page.evaluate(
                                        "() => { if (globalThis.__colocProbeState && globalThis.__colocProbeState.vm) globalThis.__colocProbeState.vm.dispose(); }"
                                    )
                                    sess_rec["uncaughtPageErrorCount"] = len(sess_page_errors)
                                    sess_rec["consoleErrorCount"] = len(sess_console_errors)
                                    print(
                                        json.dumps(
                                            {
                                                "sessionDone": f"{engine}/{pack_mode}",
                                                "browserVersion": browser_version,
                                                "isColocated": init_info["isColocated"],
                                                "runtimeId": init_info["runtimeId"],
                                                "matrixExecuted": sm["matrixExecuted"],
                                                "matrixFailed": sm["matrixFailed"],
                                                "extraFailed": sm["extraFailed"],
                                                "slotFailed": sm["slotFailed"],
                                                "tvmOnlyFailed": sm["tvmOnlyFailed"],
                                                "tvmOnlyLifecycleExecuted": sm["tvmOnlyLifecycleExecuted"],
                                                "tvmOnlyLifecycleFailed": sm["tvmOnlyLifecycleFailed"],
                                                "uncaughtPageErrors": len(sess_page_errors),
                                                "consoleErrors": len(sess_console_errors),
                                            }
                                        ),
                                        flush=True,
                                    )
                                except Exception as exc:
                                    blocked_any = True
                                    report["summary"]["blockedSessions"] += 1
                                    sess_page_errors.append(f"exception: {exc}")
                                    print(f"[BLOCKED] {engine}/{pack_mode}: {exc}", file=sys.stderr, flush=True)
                                finally:
                                    if sess_page_errors:
                                        report["summary"]["uncaughtPageErrors"].append(
                                            {"engine": engine, "packMode": pack_mode, "errors": list(sess_page_errors)}
                                        )
                                    if sess_console_errors:
                                        report["summary"]["consoleErrors"].append(
                                            {
                                                "engine": engine,
                                                "packMode": pack_mode,
                                                "count": len(sess_console_errors),
                                                "sample": sess_console_errors[0],
                                            }
                                        )
                                    ctx.close()
                        finally:
                            browser.close()
            finally:
                server.shutdown()

    report["durationSec"] = round(time.monotonic() - t_start, 2)
    sm = report["summary"]
    unexecuted = (
        sm["matrixExecuted"] < sm["matrixPlanned"]
        or sm["extraExecuted"] < sm["extraPlanned"]
        or sm["slotExecuted"] < sm["slotPlanned"]
        or sm["tvmOnlyExecuted"] < sm["tvmOnlyPlanned"]
        or sm["tvmOnlyLifecycleExecuted"] < sm["tvmOnlyLifecyclePlanned"]
    )
    any_semantic_fail = (
        sm["matrixFailed"] > 0
        or sm["extraFailed"] > 0
        or sm["slotFailed"] > 0
        or sm["tvmOnlyFailed"] > 0
        or sm["tvmOnlyLifecycleFailed"] > 0
        or len(sm["uncaughtPageErrors"]) > 0
    )
    if blocked_any or unexecuted:
        exit_code = 2
    elif any_semantic_fail:
        exit_code = 1
    else:
        exit_code = 0
    report["exitCode"] = exit_code

    if args.json_out:
        out_p = Path(args.json_out)
        out_p.parent.mkdir(parents=True, exist_ok=True)
        out_p.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(
        json.dumps(
            {
                "FINAL_SUMMARY": {
                    "exitCode": exit_code,
                    "durationSec": report["durationSec"],
                    "matrix": f"{sm['matrixExecuted'] - sm['matrixFailed']}/{sm['matrixPlanned']}",
                    "extra": f"{sm['extraExecuted'] - sm['extraFailed']}/{sm['extraPlanned']}",
                    "slotDispatch": f"{sm['slotExecuted'] - sm['slotFailed']}/{sm['slotPlanned']}",
                    "tvmOnly": f"{sm['tvmOnlyExecuted'] - sm['tvmOnlyFailed']}/{sm['tvmOnlyPlanned']}",
                    "tvmOnlyLifecycle": f"{sm['tvmOnlyLifecycleExecuted'] - sm['tvmOnlyLifecycleFailed']}/{sm['tvmOnlyLifecyclePlanned']}",
                    "failedPairCounts": sm["failedPairCounts"],
                    "extraActionFailed": sm["extraActionFailed"],
                    "blockedSessions": sm["blockedSessions"],
                    "uncaughtPageErrorSessions": len(sm["uncaughtPageErrors"]),
                    "consoleErrorSessions": len(sm["consoleErrors"]),
                }
            },
            ensure_ascii=False,
        ),
        flush=True,
    )
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
