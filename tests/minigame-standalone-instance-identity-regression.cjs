"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const { MiniGameDualHotUpdateVm } = require("../mini-game-host/shared-sdk/hotupdate-wasm-client.js");
const { compileProjectMinigameHotUpdateJse } = require("../tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");

async function runUnguardedIdentitySuite(wasmSource) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jb-standalone-id-unguarded-"));
  try {
    const scriptsDir = path.join(tmpDir, "scripts", "ts");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "project.godot"),
      'config_version=5\n[application]\nconfig/name="standalone-identity-unguarded"\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(scriptsDir, "IdentitySuite.ts"),
      `import { GodotBehaviour, Node2D, Vector2, gdclass, gdexport, fast } from "godottsx/godot";

export enum CombatPhase {
  Warmup = 0,
  Frenzy = 1,
  Execute = 2,
}

@gdclass("BaseCombatUnit")
export class BaseCombatUnit extends GodotBehaviour {
  @gdexport("float")
  hp = 100;

  @gdexport("float")
  armor = 10;

  @gdexport("float")
  x = 0;

  @gdexport("float")
  vx = 10;

  registerUnitSlot(slot: number): number {
    const g = globalThis as any;
    if (!g.__jb_units) g.__jb_units = {};
    g.__jb_units[slot] = this;
    return slot;
  }

  @fast
  computeMitigated(rawDmg: number, mult: number): number {
    const eff = rawDmg * mult - this.armor * 0.5;
    return eff > 1.0 ? eff : 1.0;
  }
}

@gdclass("RaidMonster")
export class RaidMonster extends BaseCombatUnit {
  @gdexport("float")
  rage = 0;

  @fast
  hitSelf(dt: number): number {
    this.x += this.vx * dt;
    this.hp = Math.max(0, this.hp - 55);
    return this.hp;
  }
}

@gdclass("RaidBoss")
export class RaidBoss extends BaseCombatUnit {
  @gdexport("float")
  baseAtk = 40;

  @fast
  cleaveWave(monsters: RaidMonster[], phase: CombatPhase, dt: number): number {
    let mult = 1.0;
    switch (phase) {
      case CombatPhase.Warmup: mult = 1.0; break;
      case CombatPhase.Frenzy: mult = 1.5; break;
      case CombatPhase.Execute: mult = 2.5; break;
    }
    const hitDmg = this.computeMitigated(this.baseAtk, mult);
    let survivors: int = 0;
    for (let i = 0; i < monsters.length; i++) {
      const m = monsters[i];
      m.x += m.vx * dt;
      m.hp = Math.max(0, m.hp - hitDmg);
      if (m.hp > 0) survivors = (survivors + 1) | 0;
    }
    return survivors;
  }

  @fast
  hitOne(monster: RaidMonster, dt: number): number {
    monster.x += monster.vx * dt;
    monster.hp = Math.max(0, monster.hp - 55);
    return monster.hp;
  }

  executeArray(slots: number[]): object {
    const g = globalThis as any;
    const arr = slots.map((s) => g.__jb_units[s]);
    const survivors = this.cleaveWave(arr, CombatPhase.Frenzy, 0.5);
    return {
      survivors,
      states: slots.map((s) => {
        const m = g.__jb_units[s];
        return [m.__jbInstId, m.__nodeHandle, m.hp, m.x];
      }),
    };
  }

  executeSingle(slot: number): object {
    const m = (globalThis as any).__jb_units[slot];
    return { result: this.hitOne(m, 0.5) };
  }

  observe(slot: number): object {
    const m = (globalThis as any).__jb_units[slot];
    return [m.__jbInstId, m.__nodeHandle, m.hp, m.x];
  }

  saveOldRefs(monsterSlot: number): boolean {
    const g = globalThis as any;
    g.__saved_old_boss = this;
    g.__saved_old_monster = g.__jb_units[monsterSlot];
    g.__saved_old_hit_self = g.__saved_old_monster.hitSelf;
    return true;
  }

  runStaleProbe(mode: string): object {
    const g = globalThis as any;
    const oldM = g.__saved_old_monster;
    const oldBoss = g.__saved_old_boss;
    const newM = g.__jb_units[7];
    if (mode === "single") return { result: this.hitOne(oldM, 0.5) };
    if (mode === "array") return { result: this.cleaveWave([oldM], CombatPhase.Frenzy, 0.5) };
    if (mode === "read") return { first: oldM.hp };
    if (mode === "accessor") {
      const first = oldM.hp;
      oldM.hp = 17;
      return { first };
    }
    if (mode === "self") return { result: oldM.hitSelf(0.5) };
    if (mode === "selfNewProto") {
      const NewCtor = g.__jb_gdclasses.RaidMonster;
      return { result: NewCtor.prototype.hitSelf.call(oldM, 0.5) };
    }
    if (mode === "oldFnOnNew") {
      return { result: oldBoss.hitOne(newM, 0.5) };
    }
    if (mode === "oldMethodDirect") {
      return { result: g.__saved_old_hit_self.call(newM, 0.5) };
    }
    if (mode === "staleToNodeOp") {
      return { result: moveNode2DDirect(oldM as any, 5, 6) };
    }
    return { unknown: true };
  }

  runAdversarialEdges(liveSlot: number): object {
    const g = globalThis as any;
    const live = g.__jb_units[liveSlot];
    const targetId = live.__jbInstId;
    const snap = () => [live.__jbInstId, live.__nodeHandle, live.hp, live.x];
    const initial = snap();

    // 1. Non-identical object copying live __jbInstId (with and without __nodeHandle)
    const forgedA: any = { __jbInstId: targetId };
    const forgedB: any = { __jbInstId: targetId, __nodeHandle: targetId };
    const fSingle = this.hitOne(forgedA, 0.5);
    const fArray = this.cleaveWave([forgedA, forgedB], CombatPhase.Frenzy, 0.5);
    const fRead = Reflect.get(live, "hp", forgedA);
    Reflect.set(live, "hp", 11, forgedA);
    let fSelfThrew = false;
    try {
      g.__jb_gdclasses.RaidMonster.prototype.hitSelf.call(forgedA, 0.5);
    } catch (e: any) {
      fSelfThrew = String(e && e.message).includes("JSB_OBJECT_DISPOSED");
    }
    const afterForged = snap();

    // 2. Invalid __jbInstId tags (paired with colliding __nodeHandle)
    const badTags: any[] = [
      { __jbInstId: null, __nodeHandle: targetId },
      { __jbInstId: String(targetId), __nodeHandle: targetId },
      { __jbInstId: NaN, __nodeHandle: targetId },
      { __jbInstId: Infinity, __nodeHandle: targetId },
      { __jbInstId: targetId + 0.5, __nodeHandle: targetId },
      { __jbInstId: -1, __nodeHandle: targetId },
      { __jbInstId: 9999, __nodeHandle: targetId },
    ];
    for (const bad of badTags) {
      this.hitOne(bad, 0.5);
      this.cleaveWave([bad], CombatPhase.Frenzy, 0.5);
    }
    const afterBadTags = snap();

    // 3. Valid Godot node fixture colliding numerically with live script ID
    const collidingNode: any = { __nodeHandle: targetId };
    const nodeMove1 = moveNode2DDirect(collidingNode, 5.0, -2.0);
    const nodeMove2 = moveNode2DDirect(collidingNode, 1.5, 4.0);
    const mockToSingle = this.hitOne(collidingNode, 0.5);
    const mockToArray = this.cleaveWave([collidingNode], CombatPhase.Frenzy, 0.5);
    const rawNumToSingle = this.hitOne(targetId as any, 0.5);
    const int32ArrToArray = this.cleaveWave(new Int32Array([targetId]) as any, CombatPhase.Frenzy, 0.5);
    const afterCollision = snap();

    // 4. Throwing getters (zero replay, exact sentinel error)
    const testThrowing = (fn: (obj: any) => void) => {
      const sentinel = new Error("GETTER_SENTINEL");
      let hits = 0;
      const obj: any = {};
      Object.defineProperty(obj, "__jbInstId", {
        get() {
          hits += 1;
          throw sentinel;
        },
      });
      let same = false;
      try { fn(obj); } catch (e) { same = e === sentinel; }
      return { same, hits };
    };
    const throwSingle = testThrowing((o) => this.hitOne(o, 0.5));
    const throwArray = testThrowing((o) => this.cleaveWave([o], CombatPhase.Frenzy, 0.5));
    const throwRead = testThrowing((o) => { void Reflect.get(live, "hp", o); });
    const throwWrite = testThrowing((o) => { Reflect.set(live, "hp", 12, o); });
    const throwSelf = testThrowing((o) => g.__jb_gdclasses.RaidMonster.prototype.hitSelf.call(o, 0.5));

    // Throwing __nodeHandle getter on node-only TVM function
    const nhSentinel = new Error("NH_GETTER_SENTINEL");
    let nhHits = 0;
    const badNhObj: any = {};
    Object.defineProperty(badNhObj, "__nodeHandle", {
      get() {
        nhHits += 1;
        throw nhSentinel;
      },
    });
    let throwNodeSame = false;
    try { moveNode2DDirect(badNhObj, 1, 2); } catch (e) { throwNodeSame = e === nhSentinel; }

    // Throwing valueOf on live fast_setter
    const valSentinel = new Error("VAL_SENTINEL");
    let valHits = 0;
    let throwValSame = false;
    try {
      live.hp = {
        valueOf() {
          valHits += 1;
          throw valSentinel;
        },
      } as any;
    } catch (e) {
      throwValSame = e === valSentinel;
    }
    const afterThrows = snap();

    return {
      initial,
      fSingle,
      fArray,
      fRead: fRead === undefined ? "undefined" : fRead,
      fSelfThrew,
      afterForged,
      afterBadTags,
      nodeMove1,
      nodeMove2,
      mockToSingle,
      mockToArray,
      rawNumToSingle,
      int32ArrToArray,
      afterCollision,
      throwSingle,
      throwArray,
      throwRead,
      throwWrite,
      throwSelf,
      throwNode: { same: throwNodeSame, hits: nhHits },
      throwVal: { same: throwValSame, hits: valHits },
      afterThrows,
    };
  }
}

/** @fast */
export function moveNode2DDirect(n: Node2D, dx: number, dy: number): number {
  const p = n.position;
  n.position = new Vector2(p.x + dx, p.y + dy);
  const q = n.position;
  return q.x * 100.0 + q.y;
}
`,
      "utf8",
    );

    const key = crypto.randomBytes(32);
    const bundle = compileProjectMinigameHotUpdateJse({
      repoRoot: path.resolve(__dirname, ".."),
      projectDir: tmpDir,
      masterKey32: key,
      version: "5.2.0-standalone-identity",
      enforceFastContract: true,
    });
    const accelerated = bundle.tvmStats.acceleratedDetails.map((d) => d.symbol);
    for (const sym of ["RaidBoss.cleaveWave", "RaidBoss.hitOne", "RaidMonster.hitSelf", "moveNode2DDirect"]) {
      assert.ok(accelerated.includes(sym), `Expected ${sym} to be compiled to TVM, got: ${accelerated.join(", ")}`);
    }

    const vm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource });
    try {
      vm.setMasterKey(key);
      const createMonster = (slot, handle, hp, vx) => {
        const id = vm.instantiateClass("RaidMonster", handle, { hp, vx, x: 0 });
        vm.callInstanceMethod(id, "registerUnitSlot", [slot]);
        return id;
      };
      const setup = (handles) => {
        vm.loadJseBundle(bundle.jseBuffer);
        assert.equal(createMonster(10, 41, 180, 11), 1);
        const boss = vm.instantiateClass("RaidBoss", 20, { baseAtk: 40, armor: 10 });
        assert.equal(boss, 2);
        assert.equal(createMonster(1, handles[0], 100, 12), 3);
        assert.equal(createMonster(2, handles[1], 40, 8), 4);
        assert.equal(createMonster(3, 81, 170, 14), 5);
        assert.equal(createMonster(4, 82, 140, 18), 6);
        return boss;
      };

      // 1. Live single & array across distinct / collision / zero / aligned handles
      for (const [scenario, handles] of Object.entries({
        distinct: [21, 22],
        collision: [5, 6],
        zero: [0, 0],
        aligned: [3, 4],
      })) {
        for (const mode of ["array", "single"]) {
          const boss = setup(handles);
          const capture = () => [1, 2, 3, 4].map((slot) => vm.callInstanceMethod(boss, "observe", [slot]));
          const before = capture();
          assert.deepEqual(before, [
            [3, handles[0], 100, 0],
            [4, handles[1], 40, 0],
            [5, 81, 170, 0],
            [6, 82, 140, 0],
          ]);
          const res =
            mode === "array"
              ? vm.callInstanceMethod(boss, "executeArray", [[1, 2]])
              : vm.callInstanceMethod(boss, "executeSingle", [1]);
          const after = capture();
          const expected = [
            [3, handles[0], 45, 6],
            mode === "array" ? [4, handles[1], 0, 4] : before[1],
            before[2],
            before[3],
          ];
          assert.deepEqual(after, expected, `${scenario}:${mode} state mismatch`);
          if (mode === "array") {
            assert.equal(res.survivors, 1, `${scenario}:array survivors mismatch`);
          } else {
            assert.equal(res.result, 45, `${scenario}:single return mismatch`);
          }
        }
      }

      // 2. Duplicate element order `[m1, m1]`
      {
        const boss = setup([21, 22]);
        const dup = vm.callInstanceMethod(boss, "executeArray", [[1, 1]]);
        assert.equal(dup.survivors, 1, "First hit leaves hp=45 (>0), second hit clamps hp=0 => 1 survivor increment");
        assert.deepEqual(vm.callInstanceMethod(boss, "observe", [1]), [3, 21, 0, 12]);
        assert.deepEqual(vm.callInstanceMethod(boss, "observe", [3]), [5, 81, 170, 0]);
        assert.deepEqual(vm.callInstanceMethod(boss, "observe", [4]), [6, 82, 140, 0]);
      }

      // 3. Cross-reload stale object & stale function isolation (all paths + host op isolation + post-probe usability)
      for (const mode of [
        "single",
        "array",
        "read",
        "accessor",
        "self",
        "selfNewProto",
        "oldFnOnNew",
        "oldMethodDirect",
        "staleToNodeOp",
      ]) {
        const oldBoss = setup([3, 4]);
        vm.callInstanceMethod(oldBoss, "saveOldRefs", [1]);
        const nodeBefore = vm.callModuleExport("scripts/ts/IdentitySuite.js", "moveNode2DDirect", [
          { __nodeHandle: 3 },
          1.0,
          2.0,
        ]);

        // Reload bundle and reuse exact ID 3 with a brand-new RaidMonster
        vm.loadJseBundle(bundle.jseBuffer);
        assert.equal(createMonster(10, 41, 180, 11), 1);
        const boss = vm.instantiateClass("RaidBoss", 20, { baseAtk: 40, armor: 10 });
        assert.equal(boss, 2);
        assert.equal(createMonster(7, 91, 170, 14), 3);
        const before = vm.callInstanceMethod(boss, "observe", [7]);
        assert.deepEqual(before, [3, 91, 170, 0]);

        let result;
        let threw = false;
        try {
          result = vm.callInstanceMethod(boss, "runStaleProbe", [mode]);
        } catch (err) {
          threw = true;
          result = { threw: true, message: String(err && err.message ? err.message : err) };
        }
        const after = vm.callInstanceMethod(boss, "observe", [7]);
        assert.deepEqual(after, before, `reload-stale:${mode} corrupted new live instance #3!`);
        if (mode === "self" || mode === "selfNewProto" || mode === "oldFnOnNew" || mode === "oldMethodDirect") {
          assert.equal(threw, true, `reload-stale:${mode} should throw JSB_OBJECT_DISPOSED`);
          assert.ok(result.message.includes("JSB_OBJECT_DISPOSED"), `unexpected error: ${result.message}`);
        } else if (mode === "staleToNodeOp") {
          assert.equal(threw, true, "stale object passed to node op must trap rather than touch node handle 3");
          const nodeAfter = vm.callModuleExport("scripts/ts/IdentitySuite.js", "moveNode2DDirect", [
            { __nodeHandle: 3 },
            0.0,
            0.0,
          ]);
          assert.equal(nodeAfter, nodeBefore, "stale object mutated standalone node handle 3!");
        } else if (mode === "read" || mode === "accessor") {
          assert.notEqual(result.first, 170, `reload-stale:${mode} leaked new instance hp!`);
        } else {
          assert.notEqual(result.result, 115, `reload-stale:${mode} hit new instance!`);
        }

        // Verify new instance #3 remains fully usable after stale attempt
        const usable = vm.callInstanceMethod(boss, "executeSingle", [7]);
        assert.equal(usable.result, 115);
        assert.deepEqual(vm.callInstanceMethod(boss, "observe", [7]), [3, 91, 115, 7]);
      }

      // 4. Forged copied ID, invalid tags, mock-node numeric collision, Int32Array bypass, throwing getters
      {
        const boss = setup([21, 22]);
        const adv = vm.callInstanceMethod(boss, "runAdversarialEdges", [1]);
        assert.deepEqual(adv.initial, [3, 21, 100, 0]);
        assert.equal(adv.fRead, "undefined");
        assert.equal(adv.fSelfThrew, true);
        assert.deepEqual(adv.afterForged, adv.initial, "Forged copied __jbInstId mutated live instance!");
        assert.deepEqual(adv.afterBadTags, adv.initial, "Invalid __jbInstId tag mutated live instance!");
        assert.equal(adv.nodeMove2 - adv.nodeMove1, 154, "Colliding { __nodeHandle: 3 } must still work on Godot node op");
        assert.equal(adv.mockToSingle, 0);
        assert.equal(adv.mockToArray, 0);
        assert.equal(adv.rawNumToSingle, 0);
        assert.equal(adv.int32ArrToArray, 0);
        assert.deepEqual(adv.afterCollision, adv.initial, "Colliding { __nodeHandle: 3 } / number / Int32Array corrupted live script ID 3!");
        for (const k of ["throwSingle", "throwArray", "throwRead", "throwWrite", "throwSelf", "throwNode", "throwVal"]) {
          assert.equal(adv[k].same, true, `${k} must propagate exact sentinel error`);
          assert.equal(adv[k].hits, 1, `${k} must execute getter/valueOf exactly once (no replay)`);
        }
        assert.deepEqual(adv.afterThrows, adv.initial, "Throwing getters mutated live instance!");
      }
    } finally {
      vm.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runGuardedIdentitySuite(wasmSource) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jb-standalone-id-guarded-"));
  try {
    const scriptsDir = path.join(tmpDir, "scripts", "ts");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "project.godot"),
      'config_version=5\n[application]\nconfig/name="standalone-identity-guarded"\n',
      "utf8",
    );
    fs.writeFileSync(
      path.join(scriptsDir, "GuardedIdentity.ts"),
      `import { GodotBehaviour, Node2D, Vector2, gdclass, gdexport, fast } from "godottsx/godot";

@gdclass({ name: "GuardedMonster", base: "Node2D" })
export class GuardedMonster extends GodotBehaviour<Node2D> {
  @gdexport("float")
  hp = 100;

  @gdexport("float")
  x = 0;

  @gdexport("float")
  vx = 12;

  registerSlot(slot: number): number {
    const g = globalThis as any;
    if (!g.__g_units) g.__g_units = {};
    g.__g_units[slot] = this;
    return slot;
  }
}

@gdclass({ name: "GuardedBoss", base: "Node2D" })
export class GuardedBoss extends GodotBehaviour<Node2D> {
  @gdexport("float")
  dmg = 55;

  @fast
  guardedHitOne(m: GuardedMonster, dt: number): number {
    m.x += m.vx * dt;
    m.hp = Math.max(0, m.hp - this.dmg);
    return m.hp;
  }

  @fast
  guardedCleave(ms: GuardedMonster[], dt: number): number {
    let survivors: int = 0;
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i];
      m.x += m.vx * dt;
      m.hp = Math.max(0, m.hp - this.dmg);
      if (m.hp > 0) survivors = (survivors + 1) | 0;
    }
    return survivors;
  }

  observe(slot: number): object {
    const m = (globalThis as any).__g_units[slot];
    return [m.__jbInstId, m.__nodeHandle, m.hp, m.x];
  }

  runGuardedSingle(slot: number): object {
    const m = (globalThis as any).__g_units[slot];
    return {
      result: this.guardedHitOne(m, 0.5),
      isNativeSingle: String(GuardedBoss.prototype.guardedHitOne).includes("[native code]"),
      isNativeArray: String(GuardedBoss.prototype.guardedCleave).includes("[native code]"),
      isNativeNode: String(guardedTranslateNode).includes("[native code]"),
    };
  }

  runGuardedArray(slots: number[]): object {
    const g = globalThis as any;
    const ms = slots.map((s) => g.__g_units[s]);
    return { result: this.guardedCleave(ms, 0.5) };
  }

  saveOld(slot: number): boolean {
    const g = globalThis as any;
    g.__g_old_monster = g.__g_units[slot];
    return true;
  }

  runGuardedAdversarial(liveSlot: number): object {
    const g = globalThis as any;
    const live = g.__g_units[liveSlot];
    const id = live.__jbInstId;
    const snap = () => [live.__jbInstId, live.__nodeHandle, live.hp, live.x];
    const initial = snap();

    // 1. Stale object from previous reload (falls back to JS where fast_getter/fast_setter also reject!)
    if (g.__g_old_monster) {
      this.guardedHitOne(g.__g_old_monster, 0.5);
      this.guardedCleave([g.__g_old_monster], 0.5);
    }
    const afterStale = snap();

    // 2. Forged copied ID object (falls back cleanly; never touches live fast_fields!)
    this.guardedHitOne({ __jbInstId: id, hp: 90, x: 0, vx: 4 } as any, 0.5);
    this.guardedCleave([{ __jbInstId: id, hp: 90, x: 0, vx: 4 }] as any, 0.5);
    const afterForged = snap();

    // 3. Valid Godot node fixture colliding numerically with live script ID
    const mockNode: any = { __nodeHandle: id };
    const rNode1 = guardedTranslateNode(mockNode, 2.5, -1.5);
    const rNode2 = guardedTranslateNode(mockNode, 0.5, 3.5);
    const afterNodeOp = snap();

    // Passing mockNode to guarded script helper must fall back to JS without touching live script #3!
    this.guardedHitOne({ __nodeHandle: id, hp: 80, x: 1, vx: 2 } as any, 0.5);
    this.guardedCleave([{ __nodeHandle: id, hp: 80, x: 1, vx: 2 }] as any, 0.5);
    const afterMockToScript = snap();

    // 4. Throwing getter on __jbInstId in guarded path -> zero premature getter invocation!
    let instGetterHits = 0;
    const objWithInstGetter: any = { hp: 80, x: 0, vx: 4 };
    Object.defineProperty(objWithInstGetter, "__jbInstId", {
      get() {
        instGetterHits += 1;
        throw new Error("MUST_NOT_RUN_BEFORE_FALLBACK");
      },
    });
    const rGetterFallback = this.guardedHitOne(objWithInstGetter, 0.5);
    const rGetterArrayFallback = this.guardedCleave([objWithInstGetter], 0.5);
    const afterGetter = snap();

    // Throwing getter on guarded Node2D.translate -> exact error once (no replay)
    const trSentinel = new Error("GUARDED_TRANSLATE_SENTINEL");
    let trHits = 0;
    const objWithTranslateGetter: any = { __nodeHandle: id };
    Object.defineProperty(objWithTranslateGetter, "translate", {
      get() {
        trHits += 1;
        throw trSentinel;
      },
    });
    let trSame = false;
    try { guardedTranslateNode(objWithTranslateGetter, 1, 1); } catch (e) { trSame = e === trSentinel; }

    return {
      initial,
      afterStale,
      afterForged,
      rNode1,
      rNode2,
      afterNodeOp,
      afterMockToScript,
      instGetterHits,
      rGetterFallback,
      rGetterArrayFallback,
      afterGetter,
      trSame,
      trHits,
    };
  }
}

/** @fast */
export function guardedTranslateNode(n: Node2D, dx: number, dy: number): number {
  n.translate(new Vector2(dx, dy));
  const p = n.position;
  return Math.round((p.x * 100.0 + p.y) * 1000.0) / 1000.0;
}
`,
      "utf8",
    );

    const key = crypto.randomBytes(32);
    // Opt-in `enableGuardedClassHelperCalls: true` proves guarded script-object single/array paths are reachable & fixed!
    const bundle = compileProjectMinigameHotUpdateJse({
      repoRoot: path.resolve(__dirname, ".."),
      projectDir: tmpDir,
      masterKey32: key,
      version: "5.2.0-standalone-guarded-identity",
      enforceFastContract: true,
      enableGuardedClassHelperCalls: true,
    });
    const accelerated = bundle.tvmStats.acceleratedDetails.map((d) => d.symbol);
    for (const sym of ["GuardedBoss.guardedHitOne", "GuardedBoss.guardedCleave", "guardedTranslateNode"]) {
      assert.ok(accelerated.includes(sym), `Expected guarded ${sym} in TVM, got: ${accelerated.join(", ")}`);
    }

    const vm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource });
    try {
      vm.setMasterKey(key);
      const createM = (slot, handle, hp, vx) => {
        const id = vm.instantiateClass("GuardedMonster", handle, { hp, vx, x: 0 });
        vm.callInstanceMethod(id, "registerSlot", [slot]);
        return id;
      };
      const setup = (handles) => {
        vm.loadJseBundle(bundle.jseBuffer);
        assert.equal(createM(10, 41, 180, 11), 1);
        const boss = vm.instantiateClass("GuardedBoss", 20, { dmg: 55 });
        assert.equal(boss, 2);
        assert.equal(createM(1, handles[0], 100, 12), 3);
        assert.equal(createM(2, handles[1], 40, 8), 4);
        assert.equal(createM(3, 81, 170, 14), 5);
        assert.equal(createM(4, 82, 140, 18), 6);
        return boss;
      };

      // Live guarded single & array across distinct / collision / zero handles
      for (const [scenario, handles] of Object.entries({
        distinct: [21, 22],
        collision: [5, 6],
        zero: [0, 0],
      })) {
        for (const mode of ["single", "array"]) {
          const boss = setup(handles);
          const res =
            mode === "single"
              ? vm.callInstanceMethod(boss, "runGuardedSingle", [1])
              : vm.callInstanceMethod(boss, "runGuardedArray", [[1, 2]]);
          assert.equal(res.result, mode === "single" ? 45 : 1, `guarded ${scenario}:${mode} return mismatch`);
          if (mode === "single") {
            assert.equal(res.isNativeSingle, true, "GuardedBoss.guardedHitOne must be bound to native qjs_tvm_guarded_trampoline");
            assert.equal(res.isNativeArray, true, "GuardedBoss.guardedCleave must be bound to native qjs_tvm_guarded_trampoline");
            assert.equal(res.isNativeNode, true, "guardedTranslateNode must be bound to native qjs_tvm_guarded_trampoline");
          }
          assert.deepEqual(vm.callInstanceMethod(boss, "observe", [1]), [3, handles[0], 45, 6]);
          assert.deepEqual(
            vm.callInstanceMethod(boss, "observe", [2]),
            mode === "array" ? [4, handles[1], 0, 4] : [4, handles[1], 40, 0],
          );
          assert.deepEqual(vm.callInstanceMethod(boss, "observe", [3]), [5, 81, 170, 0]);
          assert.deepEqual(vm.callInstanceMethod(boss, "observe", [4]), [6, 82, 140, 0]);
        }
      }

      // Cross-reload stale + forged + numeric node collision + zero-side-effect getter fallback on guarded paths
      const oldBoss = setup([3, 4]);
      vm.callInstanceMethod(oldBoss, "saveOld", [1]);
      vm.loadJseBundle(bundle.jseBuffer);
      assert.equal(createM(10, 41, 180, 11), 1);
      const boss = vm.instantiateClass("GuardedBoss", 20, { dmg: 55 });
      assert.equal(boss, 2);
      assert.equal(createM(7, 91, 170, 14), 3);

      const adv = vm.callInstanceMethod(boss, "runGuardedAdversarial", [7]);
      assert.deepEqual(adv.initial, [3, 91, 170, 0]);
      assert.deepEqual(adv.afterStale, adv.initial, "Guarded stale object mutated live #3!");
      assert.deepEqual(adv.afterForged, adv.initial, "Guarded forged object mutated live #3!");
      assert.equal(adv.rNode1, 248.5);
      assert.equal(adv.rNode2, 302);
      assert.deepEqual(adv.afterNodeOp, adv.initial, "Guarded Godot node op with colliding handle 3 mutated live #3!");
      assert.deepEqual(adv.afterMockToScript, adv.initial, "Guarded mockNode on script helper mutated live #3!");
      assert.equal(adv.instGetterHits, 0, "Guarded trampoline must not invoke __jbInstId getter before fallback!");
      assert.equal(adv.rGetterFallback, 25);
      assert.equal(adv.rGetterArrayFallback, 0);
      assert.deepEqual(adv.afterGetter, adv.initial);
      assert.equal(adv.trSame, true);
      assert.equal(adv.trHits, 1, "Guarded Node2D.translate throwing getter must execute exactly once!");
    } finally {
      vm.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function runFieldOrderCrossGenAccessorSuite(wasmSource) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jb-standalone-field-order-"));
  try {
    const scriptsDir = path.join(tmpDir, "scripts", "ts");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, "project.godot"),
      'config_version=5\n[application]\nconfig/name="standalone-field-order"\n',
      "utf8",
    );

    const key = crypto.randomBytes(32);
    const repoRoot = path.resolve(__dirname, "..");
    const delta = { hp: -7.5, x: 2.25, energy: 3.5 };
    const initial = {
      energy: 0,
      x: -12.5,
      hp: 100.25,
      enabled: false,
      label: "测试-42",
      state: { slot: 5, items: [3, 2, 1] },
    };
    const stepState = (s) => ({
      ...s,
      hp: s.hp + delta.hp,
      x: s.x + delta.x,
      energy: s.energy + delta.energy,
    });

    const layouts = [
      { name: "A", fields: ["hp", "x", "energy"], atoms: ["hp", "x", "energy"], format: 1 },
      { name: "B", fields: ["energy", "x", "hp"], atoms: ["hp", "x", "energy"], format: 1 },
      { name: "C", fields: ["hp", "x", "energy"], atoms: ["x", "energy", "hp"], format: 1 },
      { name: "D", fields: ["x", "energy", "hp"], atoms: ["energy", "hp", "x"], format: 2 },
    ];

    const packs = layouts.map((layout, idx) => {
      const tsSource = `import { GodotBehaviour, gdclass, gdexport, fast, Node2D, Vector2 } from "godottsx/godot";

@gdclass("OrderUnit")
export class OrderUnit extends GodotBehaviour {
  ${layout.fields.map((f) => `@gdexport("float")\n  ${f} = 9;`).join("\n  ")}
  label = "unset";
  enabled = true;
  state: any = {};

  @fast
  step(): void {
    ${layout.atoms.map((f) => `this.${f} += (${delta[f]});`).join("\n    ")}
  }

  snapshot(): object {
    return {
      hp: this.hp,
      x: this.x,
      energy: this.energy,
      enabled: this.enabled,
      label: this.label,
      state: this.state,
    };
  }

  remember(): object {
    const g = globalThis as any;
    g.__fo_saved_unit = this;
    g.__fo_saved_hp_desc = Object.getOwnPropertyDescriptor(this, "hp");
    return {
      hasGet: typeof g.__fo_saved_hp_desc.get === "function",
      hasSet: typeof g.__fo_saved_hp_desc.set === "function",
      configurable: g.__fo_saved_hp_desc.configurable === true,
      enumerable: g.__fo_saved_hp_desc.enumerable === true,
      isStepNative: String(OrderUnit.prototype.step).includes("[native code]"),
    };
  }

  checkCurrentAccessors(testVal: number): object {
    const desc = Object.getOwnPropertyDescriptor(this, "hp")!;
    const before = desc.get!.call(this);
    let currentCoerceHits = 0;
    desc.set!.call(this, {
      valueOf() {
        currentCoerceHits += 1;
        return testVal;
      },
    } as any);
    const mid = Reflect.get(this, "hp", this);
    Reflect.set(this, "hp", before, this);
    const restored = this.hp;
    return {
      configurable: desc.configurable === true,
      enumerable: desc.enumerable === true,
      before,
      mid,
      restored,
      currentCoerceHits,
    };
  }

  probeStaleAccessors(): object {
    const g = globalThis as any;
    const oldUnit = g.__fo_saved_unit;
    const oldDesc = g.__fo_saved_hp_desc;
    // Ensure script-level property tampering on old descriptor cannot revive stale epoch
    try { (oldDesc.get as any).__epoch = 999999; } catch {}
    try { (oldDesc.set as any).__epoch = 999999; } catch {}

    let directHits = 0;
    const directRead = oldUnit.hp;
    oldUnit.hp = {
      valueOf() {
        directHits += 1;
        return 777;
      },
    } as any;

    let savedHits = 0;
    const savedRead = oldDesc.get.call(this);
    oldDesc.set.call(this, {
      valueOf() {
        savedHits += 1;
        return 777;
      },
    });

    let reflectHits = 0;
    const reflectRead = Reflect.get(oldUnit, "hp", this);
    Reflect.set(
      oldUnit,
      "hp",
      {
        valueOf() {
          reflectHits += 1;
          return 777;
        },
      },
      this,
    );

    return {
      directReadIsUndefined: directRead === undefined,
      directHits,
      savedReadIsUndefined: savedRead === undefined,
      savedHits,
      reflectReadIsUndefined: reflectRead === undefined,
      reflectHits,
      after: this.snapshot(),
    };
  }
}
${layout.format === 2 ? '/** @fast */\nexport function moveLayoutNode(node: Node2D, dx: number): void { node.translate(new Vector2(dx, 1)); }\n' : ""}
`;
      fs.writeFileSync(path.join(scriptsDir, "OrderUnit.ts"), tsSource, "utf8");
      const compiled = compileProjectMinigameHotUpdateJse({
        repoRoot,
        projectDir: tmpDir,
        masterKey32: key,
        version: `1.${idx}.0`,
        enforceFastContract: true,
        splitVendor: true,
      });
      const bin = compiled.tvmBinary;
      assert.equal(bin.toString("ascii", 0, 4), "JBTV");
      assert.equal(bin.readUInt32LE(4), layout.format, `Layout ${layout.name} JBTV format mismatch`);
      const physical = [];
      let off = 12;
      const atomCnt = bin.readUInt32LE(8);
      for (let i = 0; i < atomCnt; i++) {
        const len = bin.readUInt32LE(off);
        off += 4;
        physical.push(bin.toString("utf8", off, off + len));
        off += len;
      }
      assert.deepEqual(physical, layout.atoms, `Layout ${layout.name} physical atom table mismatch`);
      assert.deepEqual(physical, compiled.symbolMap.atoms, `Layout ${layout.name} symbolMap.atoms mismatch`);
      assert.ok(
        compiled.tvmStats.acceleratedDetails.some((d) => d.symbol === "OrderUnit.step"),
        `Layout ${layout.name} must compile OrderUnit.step to TVM`,
      );
      return { ...layout, compiled };
    });

    assert.equal(
      new Set(packs.map((p) => p.compiled.vendorSplit.vendorContentId)).size,
      1,
      "All 4 layouts must share identical deterministic vendorContentId",
    );

    let verifiedPairs = 0;
    for (const kind of ["mono", "split"]) {
      const vm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource });
      try {
        vm.setMasterKey(key);
        if (kind === "split") {
          vm.loadVendorJseBundle(packs[0].compiled.vendorSplit.vendorJseBuffer);
        }
        const loadUnit = (pack, props, handle) => {
          vm.loadJseBundle(kind === "mono" ? pack.compiled.jseBuffer : pack.compiled.vendorSplit.logicJseBuffer);
          const id = vm.instantiateClass("OrderUnit", handle, props);
          assert.equal(id, 1, "Instance ID must deterministically reuse 1 across reload");
          return id;
        };

        for (const from of packs) {
          for (const to of packs) {
            const oldId = loadUnit(from, initial, 31);
            assert.deepEqual(vm.callInstanceMethod(oldId, "snapshot", []), initial);
            vm.callInstanceMethod(oldId, "step", []);
            const afterStep1 = stepState(initial);
            const savedSnap = vm.callInstanceMethod(oldId, "snapshot", []);
            assert.deepEqual(savedSnap, afterStep1);

            const rem = vm.callInstanceMethod(oldId, "remember", []);
            assert.equal(rem.hasGet, true);
            assert.equal(rem.hasSet, true);
            assert.equal(rem.configurable, true);
            assert.equal(rem.enumerable, true);
            assert.equal(rem.isStepNative, true, `${kind} ${from.name} OrderUnit.step must hit native TVM`);

            // Named JSON restore with reversed key order
            const reversedNamed = JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(savedSnap).reverse())));
            const newId = loadUnit(to, reversedNamed, 92);
            assert.deepEqual(vm.callInstanceMethod(newId, "snapshot", []), afterStep1);
            vm.callInstanceMethod(newId, "step", []);
            const expected = stepState(afterStep1);
            assert.deepEqual(vm.callInstanceMethod(newId, "snapshot", []), expected);

            // Positive current-generation descriptor & Reflect accessors (preserving valueOf & property flags)
            const cur = vm.callInstanceMethod(newId, "checkCurrentAccessors", [61.5]);
            assert.deepEqual(cur, {
              configurable: true,
              enumerable: true,
              before: expected.hp,
              mid: 61.5,
              restored: expected.hp,
              currentCoerceHits: 1,
            });
            assert.deepEqual(vm.callInstanceMethod(newId, "snapshot", []), expected);

            // Negative cross-generation checks: direct old object, saved descriptor, Reflect explicit receiver
            const stale = vm.callInstanceMethod(newId, "probeStaleAccessors", []);
            assert.equal(stale.directReadIsUndefined, true, `${kind} ${from.name}->${to.name} directRead leaked`);
            assert.equal(stale.directHits, 0, `${kind} ${from.name}->${to.name} stale direct setter ran valueOf`);
            assert.equal(stale.savedReadIsUndefined, true, `${kind} ${from.name}->${to.name} saved descriptor get leaked`);
            assert.equal(stale.savedHits, 0, `${kind} ${from.name}->${to.name} stale saved setter ran valueOf`);
            assert.equal(stale.reflectReadIsUndefined, true, `${kind} ${from.name}->${to.name} Reflect.get leaked`);
            assert.equal(stale.reflectHits, 0, `${kind} ${from.name}->${to.name} stale Reflect.set ran valueOf`);
            assert.equal(stale.after.hp, expected.hp, `${kind} ${from.name}->${to.name} hp corrupted`);
            assert.equal(stale.after.x, expected.x, `${kind} ${from.name}->${to.name} x corrupted`);
            assert.equal(stale.after.energy, expected.energy, `${kind} ${from.name}->${to.name} energy corrupted`);
            assert.deepEqual(stale.after, expected);

            // Verify new instance remains completely usable after stale probes
            vm.callInstanceMethod(newId, "step", []);
            const afterStep3 = stepState(expected);
            assert.deepEqual(vm.callInstanceMethod(newId, "snapshot", []), afterStep3);
            verifiedPairs += 1;
          }
        }
      } finally {
        vm.dispose();
      }
    }
    assert.equal(verifiedPairs, 32, "Expected all 32 mono+split field-order transition pairs verified");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const binDir = path.resolve(__dirname, "..", "tools", "godottsx-hotupdate", "bin");
  const rawPath = path.join(binDir, "godottsx_hotupdate_vm.wasm");
  const brPath = path.join(binDir, "godottsx_hotupdate_vm.wasm.br");

  const rawBytes = fs.readFileSync(rawPath);
  const brBytes = fs.readFileSync(brPath);
  const decompressed = zlib.brotliDecompressSync(brBytes);
  assert.ok(decompressed.equals(rawBytes), "Shipping .wasm.br must decompress byte-for-byte equal to .wasm");
  assert.ok(brBytes.length < 260 * 1024, `Shipping .wasm.br (${brBytes.length} B) must stay below 260 KiB`);

  await runUnguardedIdentitySuite(decompressed);
  await runGuardedIdentitySuite(decompressed);
  await runFieldOrderCrossGenAccessorSuite(decompressed);

  console.log(
    JSON.stringify({
      ok: true,
      suite: "minigame-standalone-instance-identity-regression",
      shippingWasmBytes: rawBytes.length,
      shippingBrotliBytes: brBytes.length,
      shippingWasmSha256: crypto.createHash("sha256").update(rawBytes).digest("hex"),
      shippingBrotliSha256: crypto.createHash("sha256").update(brBytes).digest("hex"),
      guardedScriptObjectPathReachable: true,
      fieldOrderPairsVerified: 32,
    }),
  );
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
