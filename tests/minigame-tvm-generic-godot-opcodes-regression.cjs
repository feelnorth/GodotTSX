#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { buildHotUpdateWasmArtifacts } = require("../tools/godottsx-hotupdate/build-hotupdate-wasm-vm.cjs");
const { compileProjectMinigameHotUpdateJse } = require("../tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");
const {
  OP,
  compileProjectTypedTsBytecode,
  serializeTvProgram,
} = require("../tools/godottsx-hotupdate/compile-typed-ts-bytecode.cjs");
const { MiniGameDualHotUpdateVm } = require("../mini-game-host/shared-sdk/hotupdate-wasm-client.js");

function parseOpcodesAndMembersFromTvm(buf) {
  let off = 0;
  assert.strictEqual(buf.readUInt32LE(off), 0x5654424a, "expected JBTV magic");
  off += 4;
  assert.strictEqual(buf.readUInt32LE(off), 1, "expected JBTV version 1");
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
  const members = [];
  if (off + 8 <= buf.length && buf.readUInt32LE(off) === 0x4d44474a) {
    off += 4;
    const mc = buf.readUInt32LE(off);
    off += 4;
    for (let m = 0; m < mc; m += 1) {
      members.push({
        classId: buf.readUInt32LE(off),
        memberId: buf.readUInt32LE(off + 4),
      });
      off += 8;
    }
  }
  return { funcOpcodes, members, endOffset: off };
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-b3-sec2-tvm-"));
  try {
    const projectDir = path.join(tmpDir, "proj");
    const scriptsDir = path.join(projectDir, "scripts", "ts");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, "project.godot"), '[application]\nconfig/name="Sec2TvmTest"\n', "utf8");

    const tsSource = `
import {
  Node3D,
  Node2D,
  CanvasItem,
  Vector3,
  Vector2,
  Color,
  GodotBehaviour,
  gdclass,
} from "godottsx/godot";

declare function __jb_gd_set_pos3d(h: number, x: number, y: number, z: number): void;
declare function __jb_gd_get_pos3d_buf(h: number, out: Float32Array, offset: number): void;
declare function __jb_gd_set_rot3d(h: number, x: number, y: number, z: number): void;
declare function __jb_gd_get_rot3d_buf(h: number, out: Float32Array, offset: number): void;

/** @fast */
export function stepGenericSdk3D(
  nodes: Node3D[],
  vx: Float32Array,
  vy: Float32Array,
  vz: Float32Array,
  count: number,
  dt: number
): number {
  let h = 2166136261 | 0;
  for (let i = 0; i < count; i++) {
    const n = nodes[i];
    const p = n.position;
    const nx = p.x + vx[i] * dt;
    const ny = p.y + vy[i] * dt;
    const nz = p.z + vz[i] * dt;
    n.position = new Vector3(nx, ny, nz);
    const r = n.rotation;
    n.rotation = new Vector3(r.x + 0.01, r.y + 0.02, r.z + 0.03);
    n.visible = (i & 1) === 0;
    const vis = n.visible;
    n.rotateY(dt);
    n.translate(new Vector3(0.25, 0.5, 0.75));
    const qx = Math.floor(nx * 64.0) | 0;
    const qy = Math.floor(ny * 64.0) | 0;
    const qz = Math.floor(nz * 64.0) | 0;
    h = Math.imul((h ^ qx) >>> 0, 16777619) | 0;
    h = Math.imul((h ^ qy) >>> 0, 16777619) | 0;
    h = Math.imul((h ^ qz) >>> 0, 16777619) | 0;
    h = Math.imul((h ^ (vis ? 1 : 0)) >>> 0, 16777619) | 0;
  }
  return h >>> 0;
}

/** @fast */
export function stepGeneric2dAndUi(
  n2: Node2D,
  item: CanvasItem,
  parent: Node3D,
  child: Node3D
): number {
  const p2 = n2.position;
  n2.position = new Vector2(p2.x + 1.5, p2.y - 2.5);
  n2.rotation += 0.5;
  const p2After = n2.position;
  const rotAfter = n2.rotation;

  item.visible = true;
  const v1 = item.visible;
  item.modulate = new Color(0.25, 0.5, 0.75, 0.875);
  const c = item.modulate;

  parent.addChild(child);
  parent.show();
  const cnt = parent.getChildCount();

  let acc = Math.floor((p2After.x + p2After.y + rotAfter + c.r + c.g + c.b + c.a) * 1000.0) | 0;
  acc = (acc + (v1 ? 10 : 0) + cnt) | 0;
  return acc;
}

/** @fast */
export function stepLegacyPosAndRot(
  h: number,
  dx: number,
  dy: number,
  dz: number,
  scratch: Float32Array
): number {
  __jb_gd_get_pos3d_buf(h, scratch, 0);
  const nx = scratch[0] + dx;
  const ny = scratch[1] + dy;
  const nz = scratch[2] + dz;
  __jb_gd_set_pos3d(h, nx, ny, nz);
  __jb_gd_set_rot3d(h, 0.1, 0.2, 0.3);
  __jb_gd_get_rot3d_buf(h, scratch, 3);
  return Math.floor((nx + ny + nz + scratch[3] + scratch[4] + scratch[5]) * 100.0) | 0;
}

@gdclass({ name: "Sec2FastOwnerMover", base: "Node3D" })
export class Sec2FastOwnerMover extends GodotBehaviour<Node3D> {
  speed: number = 4.0;
  /** @fast */
  _process(delta: number): void {
    const p = this.owner.position;
    this.owner.position = new Vector3(p.x + this.speed * delta, p.y + 1.0, p.z - 0.5);
  }
}

export function runAllSec2Checks(): Record<string, any> {
  const n = 8;
  const nodes = [];
  for (let i = 0; i < n; i++) nodes.push({ __nodeHandle: i + 10 });
  const vx = new Float32Array(n);
  const vy = new Float32Array(n);
  const vz = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    vx[i] = 1.0 + i * 0.25;
    vy[i] = -0.5 + i * 0.125;
    vz[i] = 0.75 - i * 0.0625;
  }
  const h1 = stepGenericSdk3D(nodes as any, vx, vy, vz, n, 0.5);
  const h2 = stepGenericSdk3D(nodes as any, vx, vy, vz, n, 0.5);

  const uiRes = stepGeneric2dAndUi(
    { __nodeHandle: 100 } as any,
    { __nodeHandle: 101 } as any,
    { __nodeHandle: 102 } as any,
    { __nodeHandle: 103 } as any
  );

  const scratch = new Float32Array(6);
  const leg1 = stepLegacyPosAndRot(200, 3.0, 4.0, 5.0, scratch);
  const leg2 = stepLegacyPosAndRot(200, 1.0, 2.0, 3.0, scratch);

  let invalidTrapped = "";
  try {
    stepGenericSdk3D([{ __nodeHandle: -5 }] as any, vx, vy, vz, 1, 0.5);
  } catch (e: any) {
    invalidTrapped = String(e && e.message ? e.message : e);
  }

  return { h1: h1 >>> 0, h2: h2 >>> 0, uiRes, leg1, leg2, invalidTrapped };
}
`;
    fs.writeFileSync(path.join(scriptsDir, "sec2_entry.ts"), tsSource, "utf8");

    // 1. Verify TVM bytecode emission: full 32-bit JGDM table + all generic & legacy opcodes
    const compiled = compileProjectTypedTsBytecode({
      repoRoot: root,
      tsFiles: [{ relPath: "scripts/ts/sec2_entry.ts", sourceText: tsSource }],
      enforceFastContract: true,
    });
    assert.strictEqual(compiled.hasTypedVmFunctions, true);
    assert.strictEqual(compiled.stats.compiledFunctionCount, 3);
    assert.strictEqual(compiled.stats.compiledClassMethodCount, 1);

    const parsed = parseOpcodesAndMembersFromTvm(compiled.binaryPayload);
    assert.strictEqual(parsed.endOffset, compiled.binaryPayload.length, "entire TVM payload including JGDM parsed");
    assert.ok(parsed.members.length >= 10, "expected >= 10 generic (classId, memberId) descriptors");
    assert.ok(
      parsed.members.some((m) => m.memberId > 65535),
      "JGDM table must preserve >16-bit member IDs (e.g. Node3D.rotation=303591)",
    );

    const allOps = new Set(parsed.funcOpcodes.flat());
    for (const requiredOp of [
      OP.GD_PROP_GET_VEC3,
      OP.GD_PROP_SET_VEC3,
      OP.GD_PROP_GET_VEC2,
      OP.GD_PROP_SET_VEC2,
      OP.GD_PROP_GET_F64_EX,
      OP.GD_PROP_SET_F64_EX,
      OP.GD_PROP_GET_BOOL,
      OP.GD_PROP_SET_BOOL,
      OP.GD_PROP_GET_COLOR,
      OP.GD_PROP_SET_COLOR,
      OP.GD_CALL_0_EX,
      OP.GD_CALL_1_F64_EX,
      OP.GD_CALL_1_VEC3_EX,
      OP.GD_CALL_1_OBJ_EX,
      OP.GD_SELF_HANDLE,
      OP.GD_SET_POS3D,
      OP.GD_GET_POS3D,
      OP.GD_SET_ROT3D,
      OP.GD_GET_ROT3D,
    ]) {
      assert.ok(allOps.has(requiredOp), `expected TVM opcode ${requiredOp} to be emitted`);
    }

    // Also verify v1 legacy serialization without JGDM still produces a valid buffer
    const legacyOnlyBuf = serializeTvProgram(compiled.atomList, [
      {
        funcId: 0,
        paramCount: 0,
        returnKind: 0,
        paramKinds: Buffer.alloc(16),
        paramRegs: Buffer.alloc(16),
        constF64: [],
        constStrings: [],
        insts: [{ op: OP.RET_VOID, r0: 0, r1: 0, r2: 0, imm: 0 }],
      },
    ]);
    assert.strictEqual(parseOpcodesAndMembersFromTvm(legacyOnlyBuf).members.length, 0);

    // 2. Build fresh standalone hot-update WASM into tmpDir and execute real compiled .jse end-to-end!
    const wasmOutDir = path.join(tmpDir, "wasm-bin");
    const builtWasm = buildHotUpdateWasmArtifacts({ root, outDir: wasmOutDir });
    const masterKey = crypto.randomBytes(32);
    const builtJse = compileProjectMinigameHotUpdateJse({
      repoRoot: root,
      projectDir,
      masterKey32: masterKey,
      enforceFastContract: true,
    });

    const hostPosWrites = [];
    const vm = await MiniGameDualHotUpdateVm.instantiate({
      wasmSource: fs.readFileSync(builtWasm.shippingWasmPath),
      hostBridge: {
        onSetNodePosition3D: (h, x, y, z) => hostPosWrites.push([h, x, y, z]),
      },
    });
    vm.setMasterKey(masterKey);
    vm.loadJseBundle(builtJse.jseBuffer);

    const res = vm.callModuleExport("scripts/ts/sec2_entry.js", "runAllSec2Checks", []);

    // Verify bit-exact equivalence against pure JS reference for stepGenericSdk3D!
    const refStep = (pos, vx, vy, vz, dt) => {
      let h = 2166136261 | 0;
      for (let i = 0; i < pos.length; i += 1) {
        const nx = Math.fround(pos[i][0] + vx[i] * dt);
        const ny = Math.fround(pos[i][1] + vy[i] * dt);
        const nz = Math.fround(pos[i][2] + vz[i] * dt);
        pos[i] = [nx, ny, nz];
        const vis = (i & 1) === 0;
        const qx = Math.floor(nx * 64.0) | 0;
        const qy = Math.floor(ny * 64.0) | 0;
        const qz = Math.floor(nz * 64.0) | 0;
        h = Math.imul((h ^ qx) >>> 0, 16777619) | 0;
        h = Math.imul((h ^ qy) >>> 0, 16777619) | 0;
        h = Math.imul((h ^ qz) >>> 0, 16777619) | 0;
        h = Math.imul((h ^ (vis ? 1 : 0)) >>> 0, 16777619) | 0;
      }
      return h >>> 0;
    };
    const refPos = Array.from({ length: 8 }, () => [0, 0, 0]);
    const vx = Float32Array.from({ length: 8 }, (_, i) => 1.0 + i * 0.25);
    const vy = Float32Array.from({ length: 8 }, (_, i) => -0.5 + i * 0.125);
    const vz = Float32Array.from({ length: 8 }, (_, i) => 0.75 - i * 0.0625);
    const refH1 = refStep(refPos, vx, vy, vz, 0.5);
    const refH2 = refStep(refPos, vx, vy, vz, 0.5);
    assert.strictEqual(res.h1, refH1, "frame 1 TVM generic SDK hash must match JS reference bit-for-bit");
    assert.strictEqual(res.h2, refH2, "frame 2 TVM generic SDK hash must match JS reference bit-for-bit");

    // Verify stepGeneric2dAndUi exact readback:
    // p2After = (1.5, -2.5) -> sum -1.0; rotAfter = 0.5; c = (0.25, 0.5, 0.75, 0.875) -> sum 2.375
    // (-1.0 + 0.5 + 2.375) * 1000 = 1875; v1=true (+10);
    // cnt = standalone_generic_call_count = 2*(8 rotateY + 8 translate) + 1 addChild + 1 show + 1 getChildCount = 35!
    assert.strictEqual(res.uiRes, 1875 + 10 + 35, `expected exact uiRes=1920 (got ${res.uiRes})`);

    // Verify legacy GD_SET/GET_POS3D & GD_SET/GET_ROT3D
    assert.strictEqual(res.leg1, 1200, "legacy pos write 1: (3+4+5)*100");
    assert.strictEqual(res.leg2, 1800, "legacy pos write 2 accumulated: (4+6+8)*100");

    // Verify invalid handle trapped cleanly (fail-closed)
    assert.ok(
      res.invalidTrapped.includes("JB_TVM_TRAP") && res.invalidTrapped.includes("code=-100"),
      `invalid handle must trap with code=-100, got: ${res.invalidTrapped}`,
    );

    // Verify every per-node position write actually reached host onSetNodePosition3D callback!
    assert.strictEqual(hostPosWrites.length, 18, `expected exact 18 host position writes (16 generic + 2 legacy), got ${hostPosWrites.length}`);

    // Verify @gdclass @fast _process(delta) using `this.owner.position = new Vector3(...)` via GD_SELF_HANDLE!
    const beforeWrites = hostPosWrites.length;
    const instId = vm.instantiateClass("Sec2FastOwnerMover", 305, {});
    assert.ok(instId > 0);
    vm.tickInstance(instId, 0.25); // x = 0 + 4.0*0.25 = 1.0, y = 1.0, z = -0.5
    vm.tickInstance(instId, 0.5);  // x = 1.0 + 4.0*0.5 = 3.0, y = 2.0, z = -1.0
    const ownerWrites = hostPosWrites.slice(beforeWrites).filter((w) => w[0] === 305);
    assert.strictEqual(ownerWrites.length, 2, "expected 2 per-tick writes on owner node handle 305");
    assert.deepStrictEqual(ownerWrites[0], [305, 1, 1, -0.5]);
    assert.deepStrictEqual(ownerWrites[1], [305, 3, 2, -1]);

    vm.dispose();
    console.log(
      "[PASS] Batch 3 §2 TVM generic (class_id, member_id) Godot opcodes, legacy compatibility, bit-exact equivalence & handle trap regression passed.",
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
