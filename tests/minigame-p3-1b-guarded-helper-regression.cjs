#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const { buildHotUpdateWasmArtifacts } = require("../tools/godottsx-hotupdate/build-hotupdate-wasm-vm.cjs");
const { compileProjectMinigameHotUpdateJse } = require("../tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");
const {
  OP,
  FastContractViolationError,
  compileProjectTypedTsBytecode,
} = require("../tools/godottsx-hotupdate/compile-typed-ts-bytecode.cjs");
const { MiniGameDualHotUpdateVm } = require("../mini-game-host/shared-sdk/hotupdate-wasm-client.js");

function compileSingleTs(tsSource, enforceFastContract = true, enableGuardedClassHelperCalls = false) {
  return compileProjectTypedTsBytecode({
    repoRoot,
    tsFiles: [{ relPath: "scripts/ts/p3_1b_case.ts", sourceText: tsSource }],
    enforceFastContract,
    enableGuardedClassHelperCalls,
  });
}

function parseOpcodesFromTvm(buf) {
  let off = 0;
  assert.strictEqual(buf.readUInt32LE(off), 0x5654424a, "expected JBTV magic");
  off += 4;
  const version = buf.readUInt32LE(off);
  off += 4;
  const atomCount = buf.readUInt32LE(off);
  off += 4;
  for (let i = 0; i < atomCount; i += 1) {
    const len = buf.readUInt32LE(off);
    off += 4 + len;
  }
  const funcCount = buf.readUInt32LE(off);
  off += 4;
  const funcOpcodes = [];
  for (let f = 0; f < funcCount; f += 1) {
    off += 8 + 32;
    const kfCount = buf.readUInt32LE(off);
    off += 4 + kfCount * 8;
    const ksCount = buf.readUInt32LE(off);
    off += 4;
    for (let s = 0; s < ksCount; s += 1) {
      const slen = buf.readUInt32LE(off);
      off += 4 + slen;
    }
    const ic = buf.readUInt32LE(off);
    off += 4;
    const ops = [];
    for (let ip = 0; ip < ic; ip += 1) {
      ops.push(buf[off]);
      off += 8;
    }
    funcOpcodes.push(ops);
  }
  return { version, funcOpcodes };
}

async function main() {
  const declOrderSrc = `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";

@gdclass({ name: "MoverHelperBefore", base: "Node2D" })
export class MoverHelperBefore extends GodotBehaviour<Node2D> {
  advance(delta: number): void {
    this.owner.rotation += delta;
  }
  /** @fast */
  _process(delta: number): void {
    this.advance(delta);
  }
}

@gdclass({ name: "MoverHelperAfter", base: "Node2D" })
export class MoverHelperAfter extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.advance(delta);
  }
  advance(delta: number): void {
    this.owner.rotation += delta;
  }
}
`;

  // 0. Default mode (`enableGuardedClassHelperCalls = false`):
  //    - Plain `_process(delta) { this.advance(delta); }` MUST stay on QuickJS with diagnostic (NOT enabled by default)
  //    - Explicit `@fast` MUST reject with FastContractViolationError (NO silent downgrade!)
  assert.throws(
    () => compileSingleTs(declOrderSrc, true, false),
    (err) => err instanceof FastContractViolationError,
    "default mode MUST reject @fast _process calling this.advance(delta) (no silent downgrade)",
  );
  const defaultPlainRes = compileSingleTs(declOrderSrc.replace(/\/\*\* @fast \*\//g, ""), false, false);
  const defaultSyms = defaultPlainRes.symbolMapFunctions.map((f) => f.symbol);
  assert(!defaultSyms.includes("MoverHelperBefore._process"), "default mode MUST NOT compile MoverHelperBefore._process");
  assert(!defaultSyms.includes("MoverHelperAfter._process"), "default mode MUST NOT compile MoverHelperAfter._process");
  assert(
    defaultPlainRes.stats.hotspotDiagnostics.fallbackWarnings.some((w) => w.symbol === "MoverHelperBefore._process"),
    "default mode MUST emit fallback diagnostic for MoverHelperBefore._process",
  );
  assert(
    defaultPlainRes.stats.hotspotDiagnostics.fallbackWarnings.some((w) => w.symbol === "MoverHelperAfter._process"),
    "default mode MUST emit fallback diagnostic for MoverHelperAfter._process",
  );

  // 1. Opt-in experimental mode (`enableGuardedClassHelperCalls = true`):
  //    Both declaration orders (helper BEFORE _process AND helper AFTER _process) compile with OP.CALL_TVM
  const declOrderRes = compileSingleTs(declOrderSrc, true, true);

  assert.strictEqual(declOrderRes.hasTypedVmFunctions, true);
  const syms = declOrderRes.symbolMapFunctions.map((f) => f.symbol);
  assert(syms.includes("MoverHelperBefore.advance"), `missing MoverHelperBefore.advance: ${JSON.stringify(syms)}`);
  assert(syms.includes("MoverHelperBefore._process"), `missing MoverHelperBefore._process: ${JSON.stringify(syms)}`);
  assert(syms.includes("MoverHelperAfter.advance"), `missing MoverHelperAfter.advance: ${JSON.stringify(syms)}`);
  assert(syms.includes("MoverHelperAfter._process"), `missing MoverHelperAfter._process: ${JSON.stringify(syms)}`);

  const parsedDecl = parseOpcodesFromTvm(declOrderRes.binaryPayload);
  // Uses existing OP.CALL_TVM (140) without needing v2 header!
  assert.strictEqual(parsedDecl.version, 1, "P3.1b guarded helper call should remain JBTV v1");
  const beforeProcIdx = declOrderRes.symbolMapFunctions.find((f) => f.symbol === "MoverHelperBefore._process").funcId;
  const afterProcIdx = declOrderRes.symbolMapFunctions.find((f) => f.symbol === "MoverHelperAfter._process").funcId;
  assert(parsedDecl.funcOpcodes[beforeProcIdx].includes(OP.CALL_TVM), "MoverHelperBefore._process must emit OP.CALL_TVM");
  assert(parsedDecl.funcOpcodes[afterProcIdx].includes(OP.CALL_TVM), "MoverHelperAfter._process must emit OP.CALL_TVM");

  // 2. Negative / unguardable helper cases:
  //    - Ordinary path -> QuickJS fallback + diagnostic
  //    - Explicit @fast -> MUST throw FastContractViolationError (NO silent downgrade!)
  const unguardableCases = [
    {
      name: "non_tvm_dynamic_helper",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
@gdclass({ name: "DynHelperMover", base: "Node2D" })
export class DynHelperMover extends GodotBehaviour<Node2D> {
  advance(delta: number): void {
    (globalThis as any).__dynSideEffect = delta;
    this.owner.rotation += delta;
  }
  /** @fast */
  _process(delta: number): void {
    this.advance(delta);
  }
}`,
    },
    {
      name: "recursive_helper",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
@gdclass({ name: "RecHelperMover", base: "Node2D" })
export class RecHelperMover extends GodotBehaviour<Node2D> {
  advance(delta: number): void {
    if (delta > 1.0) this.advance(delta * 0.5);
    this.owner.rotation += delta;
  }
  /** @fast */
  _process(delta: number): void {
    this.advance(delta);
  }
}`,
    },
    {
      name: "helper_after_potentially_reentrant_godot_call",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
@gdclass({ name: "ReentrantCallBeforeHelper", base: "Node2D" })
export class ReentrantCallBeforeHelper extends GodotBehaviour<Node2D> {
  advance(delta: number): void {
    this.owner.rotation += delta;
  }
  /** @fast */
  _process(delta: number): void {
    this.owner.hide();
    this.advance(delta);
  }
}`,
    },
    {
      name: "wrong_arg_count_to_helper",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
@gdclass({ name: "WrongArgHelper", base: "Node2D" })
export class WrongArgHelper extends GodotBehaviour<Node2D> {
  advance(delta: number, scale: number): void {
    this.owner.rotation += delta * scale;
  }
  /** @fast */
  _process(delta: number): void {
    (this as any).advance(delta);
  }
}`,
    },
  ];

  for (const uc of unguardableCases) {
    assert.throws(
      () => compileSingleTs(uc.code, true, true),
      (err) => err instanceof FastContractViolationError,
      `unguardable case "${uc.name}" MUST reject under @fast (no silent downgrade)`,
    );
    const fb = compileSingleTs(uc.code.replace("/** @fast */", ""), false, true);
    const procCompiled = fb.symbolMapFunctions.some((f) => f.symbol.endsWith("._process"));
    assert.strictEqual(procCompiled, false, `unguardable case "${uc.name}" without @fast must keep _process in QuickJS`);
    assert(
      fb.stats.hotspotDiagnostics.fallbackWarnings.some((w) => w.symbol.endsWith("._process")),
      `unguardable case "${uc.name}" without @fast must record fallback diagnostic for _process`,
    );
  }

  // 3. Standalone VM runtime adversarial suite (declaration order, subclass override, instance/proto replace,
  //    throwing getters, proxy, reentrancy, hot-reload epoch, mid-batch invalidation!)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-p3-1b-"));
  try {
    const wasmArtifacts = buildHotUpdateWasmArtifacts({ root: repoRoot, outDir: tmpDir });
    const wasmBytes = fs.readFileSync(wasmArtifacts.shippingWasmPath);

    const projDir = path.join(tmpDir, "proj");
    fs.mkdirSync(path.join(projDir, "scripts", "ts"), { recursive: true });
    fs.writeFileSync(path.join(projDir, "project.godot"), '[application]\nconfig/name="P31bStandalone"\n', "utf8");
    fs.writeFileSync(path.join(projDir, "scripts", "ts", "p3_1b_runtime.ts"), `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";

@gdclass({ name: "P31bBaseMover", base: "Node2D" })
export class P31bBaseMover extends GodotBehaviour<Node2D> {
  acc: number = 0;

  advance(delta: number): void {
    this.acc += delta;
    this.owner.rotation += delta;
  }

  _process(delta: number): void {
    this.advance(delta);
  }
}

@gdclass({ name: "P31bAfterMover", base: "Node2D" })
export class P31bAfterMover extends GodotBehaviour<Node2D> {
  acc: number = 0;

  _process(delta: number): void {
    this.advance(delta);
  }

  advance(delta: number): void {
    this.acc += delta;
    this.owner.rotation += delta;
  }
}

@gdclass({ name: "P31bSubOverride", base: "Node2D" })
export class P31bSubOverride extends P31bBaseMover {
  overrideHits: number = 0;
  advance(delta: number): void {
    this.overrideHits += 1;
    this.acc += delta * 10.0;
  }
}

/** @fast */
export function readRot(n: Node2D): number {
  return n.rotation;
}

export function getMeta(): Record<string, any> {
  const g: any = globalThis;
  const gd: any = g.__jb_gdclasses || {};
  return {
    baseSlot: typeof gd.P31bBaseMover?.__tvmUpdateSlot === "number" ? gd.P31bBaseMover.__tvmUpdateSlot : -1,
    baseGuard: typeof gd.P31bBaseMover?.__tvmUpdateGuardId === "number" ? gd.P31bBaseMover.__tvmUpdateGuardId : -1,
    afterSlot: typeof gd.P31bAfterMover?.__tvmUpdateSlot === "number" ? gd.P31bAfterMover.__tvmUpdateSlot : -1,
    afterGuard: typeof gd.P31bAfterMover?.__tvmUpdateGuardId === "number" ? gd.P31bAfterMover.__tvmUpdateGuardId : -1,
    subSlot: typeof gd.P31bSubOverride?.__tvmUpdateSlot === "number" ? gd.P31bSubOverride.__tvmUpdateSlot : -1,
    subGuard: typeof gd.P31bSubOverride?.__tvmUpdateGuardId === "number" ? gd.P31bSubOverride.__tvmUpdateGuardId : -1,
  };
}

export function runDirectCallAdversarialChecks(): Record<string, any> {
  const g: any = globalThis;
  const Base = g.__jb_gdclasses.P31bBaseMover;
  const Sub = g.__jb_gdclasses.P31bSubOverride;

  // Save pre-reload closure for reload epoch check
  g.__p31bSavedProc = Base.prototype._process;

  // Subclass override via direct call on non-registered JS instance
  const fakeOwner = { rotation: 0 };
  const sub = new Sub(fakeOwner, {});
  sub._process(0.5);
  if (sub.overrideHits !== 1 || Math.abs(sub.acc - 5.0) > 1e-9) {
    throw new Error("Sub direct call failed: hits=" + sub.overrideHits + " acc=" + sub.acc);
  }

  // Throwing getter on instance.advance -> 1 hit, exact sentinel, 0 writes!
  const inst = new Base(fakeOwner, {});
  const sentinel = new Error("P31B_GETTER_SENTINEL");
  let hits = 0;
  Object.defineProperty(inst, "advance", {
    configurable: true,
    get() {
      hits += 1;
      throw sentinel;
    },
  });
  let caught: any = null;
  try {
    inst._process(0.25);
  } catch (e) {
    caught = e;
  }
  if (caught !== sentinel || hits !== 1 || inst.acc !== 0 || fakeOwner.rotation !== 0) {
    throw new Error("Instance getter throw failed: exact=" + (caught === sentinel) + " hits=" + hits + " acc=" + inst.acc);
  }

  // Reentrant override: advance calls _process recursively once
  const rOwner = { rotation: 0 };
  const rInst = new Base(rOwner, {});
  let depth = 0;
  rInst.advance = function (this: any, d: number) {
    depth += 1;
    this.acc += d;
    if (depth === 1) this._process(d * 2.0);
  };
  rInst._process(1.0);
  if (depth !== 2 || Math.abs(rInst.acc - 3.0) > 1e-9) {
    throw new Error("Reentrant override failed: depth=" + depth + " acc=" + rInst.acc);
  }

  // Proxy receiver -> falls back cleanly
  const pOwner = { rotation: 0 };
  const pTarget = new Base(pOwner, {});
  let proxyGets = 0;
  const p = new Proxy(pTarget, {
    get(t, k, r) {
      if (k === "advance") proxyGets += 1;
      return Reflect.get(t, k, r);
    },
  });
  p._process(0.5);
  if (proxyGets < 1 || Math.abs(pTarget.acc - 0.5) > 1e-9) {
    throw new Error("Proxy fallback failed: proxyGets=" + proxyGets + " acc=" + pTarget.acc);
  }

  return { pass: true, subAcc: sub.acc, getterHits: hits, reentrantAcc: rInst.acc, proxyGets };
}

export function mutateInstanceForMidBatch(instObj: any): string {
  return typeof instObj;
}

export function installMidBatchProtoSelfMutate(): string {
  const g: any = globalThis;
  const proto = g.__jb_gdclasses.P31bBaseMover.prototype;
  const origAdv = proto.advance;
  g.__p31bOrigAdv = origAdv;
  g.__p31bMidBatchLog = [];
  let calls = 0;
  proto.advance = function (this: any, delta: number) {
    calls += 1;
    g.__p31bMidBatchLog.push("override:" + calls);
    this.acc += delta * 100.0;
    if (calls === 2) {
      // Restore original advance mid-batch so remaining ticks resume TVM!
      proto.advance = origAdv;
    }
  };
  return "ok";
}

export function readMidBatchLog(): string[] {
  return ((globalThis as any).__p31bMidBatchLog || []).slice();
}

export function restoreProtoAdvance(): string {
  const g: any = globalThis;
  if (g.__p31bOrigAdv) {
    g.__jb_gdclasses.P31bBaseMover.prototype.advance = g.__p31bOrigAdv;
  }
  return "ok";
}

export function verifySavedProcAfterReload(): Record<string, any> {
  const g: any = globalThis;
  const saved = g.__p31bSavedProc;
  if (typeof saved !== "function") throw new Error("missing saved pre-reload _process");
  let advCalls = 0;
  const fake = {
    advance(d: number) { advCalls += d; },
  };
  saved.call(fake, 3.0);
  if (advCalls !== 3.0) throw new Error("stale pre-reload _process did not invoke JS fallback: " + advCalls);
  return { pass: true, advCalls };
}
`, "utf8");

    const key = crypto.randomBytes(32);
    const bundle = compileProjectMinigameHotUpdateJse({
      repoRoot,
      projectDir: projDir,
      masterKey32: key,
      version: "5.2.0-p3-1b-test",
      enforceFastContract: false,
      enableGuardedClassHelperCalls: true,
    });

    const vm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes });
    try {
      vm.setMasterKey(key);
      vm.loadJseBundle(bundle.jseBuffer);

      const meta = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "getMeta", []);
      assert(meta.baseSlot >= 0 && meta.baseGuard >= 0, `expected base guarded slot: ${JSON.stringify(meta)}`);
      assert(meta.afterSlot >= 0 && meta.afterGuard >= 0, `expected after guarded slot: ${JSON.stringify(meta)}`);

      const advRes = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "runDirectCallAdversarialChecks", []);
      assert.strictEqual(advRes.pass, true);

      // Tick P31bBaseMover & P31bAfterMover via jb_hu_tick_instance_n -> both hit guarded TVM!
      const idBase = vm.instantiateClass("P31bBaseMover", 11);
      const idAfter = vm.instantiateClass("P31bAfterMover", 12);
      const idSub = vm.instantiateClass("P31bSubOverride", 13);

      assert.strictEqual(vm.exports.jb_hu_tick_instance_n(idBase, 0.25, 4), 0);
      assert.strictEqual(vm.exports.jb_hu_tick_instance_n(idAfter, 0.25, 4), 0);
      assert.strictEqual(vm.exports.jb_hu_tick_instance_n(idSub, 0.25, 4), 0);

      const rotBase = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "readRot", [{ __nodeHandle: 11 }]);
      const rotAfter = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "readRot", [{ __nodeHandle: 12 }]);
      const rotSub = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "readRot", [{ __nodeHandle: 13 }]);
      assert(Math.abs(rotBase - 1.0) < 1e-6, `unexpected rotBase=${rotBase}`);
      assert(Math.abs(rotAfter - 1.0) < 1e-6, `unexpected rotAfter=${rotAfter}`);
      // Sub overrides advance (does NOT touch owner.rotation!) -> rotSub MUST stay 0!
      assert(Math.abs(rotSub - 0.0) < 1e-6, `P31bSubOverride MUST NOT run base TVM advance! rotSub=${rotSub}`);

      // Mid-batch tick invalidation & recovery (ticks=5: ticks 0..1 run override, tick 1 restores proto.advance, ticks 2..4 resume guarded TVM!)
      vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "installMidBatchProtoSelfMutate", []);
      assert.strictEqual(vm.exports.jb_hu_tick_instance_n(idBase, 0.25, 5), 0);
      const midLog = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "readMidBatchLog", []);
      assert.deepStrictEqual(midLog, ["override:1", "override:2"], `expected exactly 2 override ticks before mid-batch restore, got ${JSON.stringify(midLog)}`);
      const rotBaseAfterMid = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "readRot", [{ __nodeHandle: 11 }]);
      // Initial 1.0 + 3 resumed TVM ticks * 0.25 = 1.75 (ticks 0..1 ran override which did not touch owner.rotation!)
      assert(Math.abs(rotBaseAfterMid - 1.75) < 1e-6, `expected rotBase=1.75 after mid-batch transition, got ${rotBaseAfterMid}`);

      // Hot-reload epoch invalidation
      vm.loadJseBundle(bundle.jseBuffer);
      const relRes = vm.callModuleExport("scripts/ts/p3_1b_runtime.js", "verifySavedProcAfterReload", []);
      assert.strictEqual(relRes.pass, true);
    } finally {
      vm.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log("[PASS] minigame-p3-1b-guarded-helper-regression (decl order + negative/@fast + subclass + getters + reentrancy + mid-batch + reload epoch)");
}

main().catch((err) => {
  console.error("[FAIL] minigame-p3-1b-guarded-helper-regression:", err && err.stack ? err.stack : err);
  process.exit(1);
});
