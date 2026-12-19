#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const repoRoot = path.resolve(__dirname, "..");
const { buildHotUpdateWasmArtifacts } = require("../tools/godottsx-hotupdate/build-hotupdate-wasm-vm.cjs");
const { compileProjectMinigameHotUpdateJse } = require("../tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs");
const { runHotUpdateBuild } = require("../tools/godottsx-cli/godottsx-cli.cjs");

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
  let off = 4; // skip innerTag4
  off += 4 + inner.readUInt32LE(off); // manifest
  off += 4 + inner.readUInt32LE(off); // scriptMeta
  const modCount = inner.readUInt32LE(off);
  off += 4;
  for (let i = 0; i < modCount; i++) {
    off += 4 + inner.readUInt32LE(off); // moduleId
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
const {
  OP,
  PARAM_KIND,
  RET_KIND,
  FastContractViolationError,
  compileProjectTypedTsBytecode,
  serializeTvProgram,
} = require("../tools/godottsx-hotupdate/compile-typed-ts-bytecode.cjs");
const { MiniGameDualHotUpdateVm } = require("../mini-game-host/shared-sdk/hotupdate-wasm-client.js");

function parseTvmBinary(buf) {
  let off = 0;
  const magic = buf.readUInt32LE(off);
  off += 4;
  assert.strictEqual(magic, 0x5654424a, "expected JBTV magic");
  const version = buf.readUInt32LE(off);
  off += 4;
  const atomCount = buf.readUInt32LE(off);
  off += 4;
  const atoms = [];
  for (let i = 0; i < atomCount; i += 1) {
    const len = buf.readUInt32LE(off);
    off += 4;
    atoms.push(buf.subarray(off, off + len).toString("utf8"));
    off += len;
  }
  const funcCount = buf.readUInt32LE(off);
  off += 4;
  const functions = [];
  for (let f = 0; f < funcCount; f += 1) {
    const funcId = buf.readUInt32LE(off);
    const paramCount = buf[off + 4];
    const returnKind = buf[off + 5];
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
    const insts = [];
    for (let ip = 0; ip < ic; ip += 1) {
      insts.push({
        op: buf[off],
        r0: buf[off + 1],
        r1: buf[off + 2],
        r2: buf[off + 3],
        imm: buf.readInt32LE(off + 4),
      });
      off += 8;
    }
    functions.push({ funcId, paramCount, returnKind, insts });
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
  return { version, atoms, functions, members, endOffset: off };
}

function compileSingleTs(tsSource, enforceFastContract = true) {
  return compileProjectTypedTsBytecode({
    repoRoot,
    tsFiles: [{ relPath: "scripts/ts/p3_1a_case.ts", sourceText: tsSource }],
    enforceFastContract,
  });
}

async function main() {
  // 1. Metadata ground-truth verification (real declaringClassId & full 32-bit methodId)
  const manifestPath = path.join(repoRoot, "mini-game-host", "shared-sdk", "generated", "godot-typed-object-model.manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const node2d = manifest.classes.Node2D;
  assert(node2d, "Node2D class missing from typed object model manifest");
  const translateMeta = node2d.methods && node2d.methods.translate;
  assert(translateMeta, "Node2D.translate missing from manifest");
  assert.strictEqual(node2d.classId, 1017, "Node2D classId should be 1017");
  assert.strictEqual(translateMeta.methodId, 202003, "Node2D.translate methodId should be full 32-bit 202003");
  assert.strictEqual(translateMeta.isStatic, false);
  assert.strictEqual(translateMeta.isVararg, false);
  assert.strictEqual(translateMeta.requiredArgumentCount, 1);
  assert.strictEqual(translateMeta.fixedArgumentCount, 1);
  assert.strictEqual(translateMeta.returnTag, "void");
  assert.strictEqual(translateMeta.arguments[0].tag, "vector2");

  // 2. Opcode constant verification (appended, no renumbering)
  assert.strictEqual(OP.GD_SELF_HANDLE, 186, "existing OP.GD_SELF_HANDLE must not be renumbered");
  assert.strictEqual(OP.GD_CALL_1_VEC2_EX, 187, "OP.GD_CALL_1_VEC2_EX must be appended at 187");

  // 3. Positive compilation: @gdclass Node2D, inherited Sprite2D, and free @fast batch function
  const posRes = compileSingleTs(`
import { GodotBehaviour, Node2D, Sprite2D, Vector2, gdclass } from "godottsx/godot";

@gdclass({ name: "P31aVec2Mover", base: "Node2D" })
export class P31aVec2Mover extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1.0));
  }
}

@gdclass({ name: "P31aSprite2DSubMover", base: "Sprite2D" })
export class P31aSprite2DSubMover extends GodotBehaviour<Sprite2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta * -0.5, 0.25));
  }
}

/** @fast */
export function stepP31aVec2Nodes(nodes: Node2D[], count: number, dx: number, dy: number): number {
  let acc = 0.0;
  for (let i = 0; i < count; i++) {
    const n = nodes[i];
    n.translate(new Vector2(dx, dy));
    const p = n.position;
    acc = acc + p.x + p.y;
  }
  return acc;
}
`, true);

  assert.strictEqual(posRes.hasTypedVmFunctions, true);
  assert.strictEqual(posRes.symbolMapFunctions.length, 3, "all 3 positive Vec2->void functions must compile");
  const parsedPos = parseTvmBinary(posRes.binaryPayload);
  assert.strictEqual(parsedPos.version, 2, "JBTV program emitting OP.GD_CALL_1_VEC2_EX must emit version 2");

  const translateMemberIdx = parsedPos.members.findIndex((m) => m.classId === 1017 && m.memberId === 202003);
  assert(translateMemberIdx >= 0, `expected JGDM member {classId:1017, memberId:202003}, got ${JSON.stringify(parsedPos.members)}`);

  const moverFn = parsedPos.functions[1]; // P31aVec2Mover._process
  const spriteFn = parsedPos.functions[2]; // P31aSprite2DSubMover._process
  assert(moverFn.insts.some((i) => i.op === OP.GD_CALL_1_VEC2_EX && i.imm === translateMemberIdx),
    "P31aVec2Mover._process must emit OP.GD_CALL_1_VEC2_EX targeting real (1017, 202003)");
  assert(!moverFn.insts.some((i) => i.op === OP.GD_PROP_GET_VEC2 || i.op === OP.GD_PROP_SET_VEC2),
    "P31aVec2Mover._process must NOT emulate translate via position get/set");
  assert(spriteFn.insts.some((i) => i.op === OP.GD_CALL_1_VEC2_EX && i.imm === translateMemberIdx),
    "inherited Sprite2D.translate must resolve declaringClassId=1017, methodId=202003");

  // 4. Pure v1 program must keep JBTV version === 1 for old-runtime backward compatibility
  //    and legacy non-Vec2 Godot calls/writes MUST remain unaffected by Vec2 narrowing
  const v1Res = compileSingleTs(`
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
@gdclass({ name: "P31aLegacyV1", base: "Node2D" })
export class P31aLegacyV1 extends GodotBehaviour<Node2D> {
  _process(delta: number): void {
    this.owner.rotation += delta;
  }
}
export function legacyRotateNode2D(node: Node2D, angle: number): void {
  node.rotate(angle);
}
`, true);
  const parsedV1 = parseTvmBinary(v1Res.binaryPayload);
  assert.strictEqual(parsedV1.version, 1, "program without v2 opcodes must remain JBTV version 1");
  assert(
    v1Res.symbolMapFunctions.some((f) => f.symbol === "legacyRotateNode2D"),
    "legacy non-Vec2 function using node.rotate must remain compiled",
  );

  // 4b. Unshadowed file-level const index & unmodified loop bound MUST still compile
  const validBoundsRes = compileSingleTs(`
import { Node2D, Vector2 } from "godottsx/godot";
const UNSHADOWED_IDX = 0;
/** @fast */
export function unshadowedConstIdx(nodes: Node2D[], dx: number): void {
  nodes[UNSHADOWED_IDX].translate(new Vector2(dx, 1));
}
/** @fast */
export function plainLoopBound(nodes: Node2D[], count: number): void {
  for (let i = 0; i < count; ++i) {
    nodes[i].translate(new Vector2(1, 1));
  }
}
`, true);
  assert.deepStrictEqual(
    validBoundsRes.symbolMapFunctions.map((f) => f.symbol),
    ["unshadowedConstIdx", "plainLoopBound"],
    "unshadowed file const index and unmodified loop bound must compile",
  );

  // 5. Negative / adversarial compile cases (MUST reject under @fast!)
  const negativeCases = [
    {
      name: "wrong_arg_dim_vec3_on_node2d",
      code: `
import { GodotBehaviour, Node2D, Vector3, gdclass } from "godottsx/godot";
@gdclass({ name: "NegDim", base: "Node2D" })
export class NegDim extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    (this.owner as any).translate(new Vector3(delta, 1, 0));
  }
}`,
    },
    {
      name: "wrong_arg_type_scalar",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
@gdclass({ name: "NegScalar", base: "Node2D" })
export class NegScalar extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(delta as any);
  }
}`,
    },
    {
      name: "wrong_arg_count_zero",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
@gdclass({ name: "NegZero", base: "Node2D" })
export class NegZero extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(_delta: number): void {
    (this.owner.translate as any)();
  }
}`,
    },
    {
      name: "wrong_arg_count_two",
      code: `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
@gdclass({ name: "NegTwo", base: "Node2D" })
export class NegTwo extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    (this.owner.translate as any)(new Vector2(delta, 1), 2);
  }
}`,
    },
    {
      name: "wrong_class_node3d_with_vec2",
      code: `
import { GodotBehaviour, Node3D, Vector2, gdclass } from "godottsx/godot";
@gdclass({ name: "NegNode3D", base: "Node3D" })
export class NegNode3D extends GodotBehaviour<Node3D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1) as any);
  }
}`,
    },
    {
      name: "non_void_return_vec2_to_local",
      code: `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
@gdclass({ name: "NegNonVoid", base: "Node2D" })
export class NegNonVoid extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.toLocal(new Vector2(delta, 1));
  }
}`,
    },
    {
      name: "dynamic_vararg_call_translate",
      code: `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
@gdclass({ name: "NegDynamicCall", base: "Node2D" })
export class NegDynamicCall extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.call("translate", new Vector2(delta, 1));
  }
}`,
    },
    {
      name: "shadowed_local_vector2",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
class Vector2 { constructor(public x: number, public y: number) {} }
@gdclass({ name: "NegShadowVec2", base: "Node2D" })
export class NegShadowVec2 extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1) as any);
  }
}`,
    },
    {
      name: "non_sdk_imported_vector2",
      code: `
import { GodotBehaviour, Node2D, gdclass } from "godottsx/godot";
import { Vector2 } from "./custom_vec";
@gdclass({ name: "NegCustomImportVec2", base: "Node2D" })
export class NegCustomImportVec2 extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1));
  }
}`,
    },
    {
      name: "non_sdk_imported_node2d_param",
      isFreeFn: true,
      code: `
import { Vector2 } from "godottsx/godot";
import { Node2D } from "./custom_node";
/** @fast */
export function negCustomNode(n: Node2D, d: number): void {
  n.translate(new Vector2(d, 1));
}`,
    },
    {
      name: "custom_class_decorator",
      code: `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
function customDec(c: any) { return c; }
@gdclass({ name: "NegCustomDec", base: "Node2D" })
@customDec
export class NegCustomDec extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1));
  }
}`,
    },
    {
      name: "class_static_block",
      code: `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
@gdclass({ name: "NegStaticBlock", base: "Node2D" })
export class NegStaticBlock extends GodotBehaviour<Node2D> {
  static { (globalThis as any).__sb = 1; }
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1));
  }
}`,
    },
    {
      name: "unproven_obj_array_index",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function negUnprovenIdx(nodes: Node2D[], k: number, d: number): void {
  nodes[(k * 2 + 1) | 0].translate(new Vector2(d, 1));
}`,
    },
    {
      name: "mixed_rotate_before_translate_free",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function mixedRotateBefore(node: Node2D): void {
  node.rotate(0.125);
  node.translate(new Vector2(1, 1));
}`,
    },
    {
      name: "mixed_translate_before_rotate_free",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function mixedRotateAfter(node: Node2D): void {
  node.translate(new Vector2(1, 1));
  node.rotate(0.125);
}`,
    },
    {
      name: "mixed_rotate_and_translate_gdclass",
      code: `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
@gdclass({ name: "NegMixedClass", base: "Node2D" })
export class NegMixedClass extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.rotate(delta);
    this.owner.translate(new Vector2(delta, 1));
  }
}`,
    },
    {
      name: "mixed_prop_write_visible_and_translate",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function mixedVisibleWrite(node: Node2D): void {
  node.visible = false;
  node.translate(new Vector2(1, 1));
}`,
    },
    {
      name: "mixed_call0_hide_and_translate",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function mixedHideCall(node: Node2D): void {
  node.hide();
  node.translate(new Vector2(1, 1));
}`,
    },
    {
      name: "mixed_sibling_helper_and_translate",
      isFreeFn: true,
      expectFreeDiag: true,
      allowOtherCompiled: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
function helperScale(x: number): number {
  return x * 2.0;
}
/** @fast */
export function mixedSibling(node: Node2D, d: number): void {
  node.translate(new Vector2(helperScale(d), 1));
}`,
    },
    {
      name: "mixed_sibling_noninline_helper_and_translate",
      isFreeFn: true,
      expectFreeDiag: true,
      allowOtherCompiled: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
function helperLoop(n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) s += i;
  return s;
}
/** @fast */
export function mixedSibling(node: Node2D, n: number): void {
  node.translate(new Vector2(helperLoop(n), 1));
}`,
    },
    {
      name: "array_bounds_param_shadows_file_const",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
const offset = 0;
/** @fast */
export function shadowParam(nodes: Node2D[], offset: number): void {
  nodes[offset].translate(new Vector2(1, 1));
}`,
    },
    {
      name: "array_bounds_expr_shadows_file_const",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
const offset = 0;
/** @fast */
export function shadowParamExpr(nodes: Node2D[], offset: number): void {
  nodes[offset + 0].translate(new Vector2(1, 1));
}`,
    },
    {
      name: "array_bounds_local_shadows_loop_index",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function shadowLoopIdx(nodes: Node2D[], count: number): void {
  for (let i = 0; i < count; i++) {
    {
      const i = count + 1;
      nodes[i].translate(new Vector2(1, 1));
    }
  }
}`,
    },
    {
      name: "array_bounds_preloop_mutated_count_plus_eq",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function shiftedPlusEq(nodes: Node2D[], count: number): void {
  count += 1;
  for (let i = 0; i < count; ++i) {
    nodes[i].translate(new Vector2(1, 1));
  }
}`,
    },
    {
      name: "array_bounds_preloop_mutated_count_plusplus",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function shiftedPlusPlus(nodes: Node2D[], count: number): void {
  ++count;
  for (let i = 0; i < count; ++i) {
    nodes[i].translate(new Vector2(1, 1));
  }
}`,
    },
    {
      name: "array_bounds_preloop_mutated_count_parens",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function shiftedParens(nodes: Node2D[], count: number): void {
  (count) += 1;
  for (let i = 0; i < count; ++i) {
    nodes[i].translate(new Vector2(1, 1));
  }
}`,
    },
    {
      name: "array_bounds_reassigned_array_param",
      isFreeFn: true,
      expectFreeDiag: false,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function reassignedArr(nodes: Node2D[], other: Node2D[]): void {
  nodes = other;
  for (let i = 0; i < nodes.length; ++i) {
    nodes[i].translate(new Vector2(1, 1));
  }
}`,
    },
    {
      name: "array_bounds_local_let_index",
      isFreeFn: true,
      expectFreeDiag: true,
      code: `
import { Node2D, Vector2 } from "godottsx/godot";
/** @fast */
export function localLetIdx(nodes: Node2D[]): void {
  let idx = 0;
  idx += 1;
  nodes[idx].translate(new Vector2(1, 1));
}`,
    },
  ];

  for (const nc of negativeCases) {
    assert.throws(
      () => compileSingleTs(nc.code, true),
      (err) => err instanceof FastContractViolationError,
      `negative case "${nc.name}" MUST throw FastContractViolationError under @fast`,
    );
    // Without @fast, ordinary path must NOT crash compilation; it must gracefully fall back to QuickJS with diagnostic!
    const fallbackRes = compileSingleTs(nc.code.replace("/** @fast */", ""), false);
    if (!nc.allowOtherCompiled) {
      assert.strictEqual(
        fallbackRes.symbolMapFunctions.length,
        0,
        `negative case "${nc.name}" without @fast must not compile to TVM`,
      );
    } else {
      assert.strictEqual(
        fallbackRes.symbolMapFunctions.some((f) => f.symbol === "mixedSibling"),
        false,
        `negative case "${nc.name}" without @fast must not compile mixedSibling to TVM`,
      );
    }
    if (!nc.isFreeFn || nc.expectFreeDiag) {
      assert(
        fallbackRes.stats.hotspotDiagnostics.fallbackWarnings.length >= 1,
        `negative case "${nc.name}" without @fast must record a fallback diagnostic`,
      );
    }
  }

  // 6. Standalone WASM dual-VM execution & adversarial bytecode tests
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-p3-1a-"));
  try {
    const wasmArtifacts = buildHotUpdateWasmArtifacts({ root: repoRoot, outDir: tmpDir });
    const wasmBytes = fs.readFileSync(wasmArtifacts.shippingWasmPath);
    const projDir = path.join(tmpDir, "proj");
    fs.mkdirSync(path.join(projDir, "scripts", "ts"), { recursive: true });
    fs.writeFileSync(path.join(projDir, "project.godot"), '[application]\nconfig/name="P31aStandalone"\n', "utf8");
    fs.writeFileSync(path.join(projDir, "scripts", "ts", "p3_1a_standalone.ts"), `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";

@gdclass({ name: "P31aStandaloneMover", base: "Node2D" })
export class P31aStandaloneMover extends GodotBehaviour<Node2D> {
  /** @fast */
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, -0.75));
  }
}

/** @fast */
export function readPos2D(n: Node2D): number {
  const p = n.position;
  return Math.round((p.x * 1000.0 + p.y) * 1000.0) / 1000.0;
}

/** @fast */
export function callTranslateDirect(n: Node2D, dx: number, dy: number): number {
  n.translate(new Vector2(dx, dy));
  const p = n.position;
  return Math.round((p.x * 1000.0 + p.y) * 1000.0) / 1000.0;
}

export function runStandaloneChecks(): Record<string, any> {
  const g: any = globalThis;
  const cls = g.__jb_gdclasses.P31aStandaloneMover;
  const slot = typeof cls?.__tvmUpdateSlot === "number" ? cls.__tvmUpdateSlot : -1;
  const r1 = callTranslateDirect({ __nodeHandle: 10 } as any, 1.25, -0.5);
  const r2 = callTranslateDirect({ __nodeHandle: 10 } as any, -0.75, 2.25);
  let badSlotTrap = "";
  try {
    callTranslateDirect({ __nodeHandle: -1 } as any, 1.0, 1.0);
  } catch (e: any) {
    badSlotTrap = String(e && e.message ? e.message : e);
  }
  return { slot, r1, r2, badSlotTrap };
}
`, "utf8");

    const key = crypto.randomBytes(32);
    const bundle = compileProjectMinigameHotUpdateJse({
      repoRoot,
      projectDir: projDir,
      masterKey32: key,
      version: "5.1.0-p3-1a-test",
      enforceFastContract: true,
    });
    const vm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes });
    try {
      vm.setMasterKey(key);
      vm.loadJseBundle(bundle.jseBuffer);
      const res = vm.callModuleExport("scripts/ts/p3_1a_standalone.js", "runStandaloneChecks", []);
      assert(res.slot >= 0, `expected P31aStandaloneMover.__tvmUpdateSlot >= 0, got ${res.slot}`);
      assert(Math.abs(res.r1 - 1249.5) < 1e-6, `unexpected r1=${res.r1}`);
      assert(Math.abs(res.r2 - 501.75) < 1e-6, `unexpected r2=${res.r2}`);
      assert(res.badSlotTrap.includes("JB_TVM_TRAP") && res.badSlotTrap.includes(":op=187:"),
        `expected op=187 trap on invalid handle, got ${res.badSlotTrap}`);

      // Tick @gdclass instance via jb_hu_tick_instance_n
      const instId = vm.instantiateClass("P31aStandaloneMover", 25);
      assert(instId > 0);
      assert.strictEqual(vm.exports.jb_hu_tick_instance_n(instId, 0.5, 4), 0);
      const afterTick = vm.callModuleExport("scripts/ts/p3_1a_standalone.js", "readPos2D", [{ __nodeHandle: 25 }]);
      // 4 ticks of (0.5, -0.75) -> (2.0, -3.0) => 2000 - 3 = 1997
      assert(Math.abs(afterTick - 1997.0) < 1e-6, `unexpected afterTick=${afterTick}`);
    } finally {
      vm.dispose();
    }

    // 6b. Standalone VM pre-binding mutation, array-like, mutated-imported-module, and forged-tag checks
    const guardModes = [
      "preTranslateFn",
      "preTranslateGetter",
      "preTranslateDelete",
      "preProcess",
      "preOwnerGetter",
      "preGetNativeNode",
      "preMutatedSdkVec2",
      "forgedTagAndArrayLike",
    ];
    for (const gmode of guardModes) {
      const gProj = path.join(tmpDir, `proj-guard-${gmode}`);
      fs.mkdirSync(path.join(gProj, "scripts", "ts"), { recursive: true });
      fs.writeFileSync(path.join(gProj, "project.godot"), `[application]\nconfig/name="Guard_${gmode}"\n`, "utf8");
      fs.writeFileSync(path.join(gProj, "scripts", "ts", "00_pre_mutator.ts"), `
import * as sdk from "godottsx/godot";
const mode: string = ${JSON.stringify(gmode)};
const g: any = globalThis;
g.__gHits = 0;
g.__gStop = new Error("STANDALONE_GUARD_STOP_" + mode);
if (mode === "preMutatedSdkVec2") {
  const OrigV2 = sdk.Vector2;
  (sdk as any).Vector2 = class CustomVec2 extends OrigV2 {
    constructor(x: number, y: number) {
      g.__gHits += 1;
      super(x * 10, y * 10);
    }
  };
}
`, "utf8");
      fs.writeFileSync(path.join(gProj, "scripts", "ts", "01_target.ts"), `
import { GodotBehaviour, Node2D, Vector2, gdclass } from "godottsx/godot";
const mode: string = ${JSON.stringify(gmode)};
const g: any = globalThis;
const origProtoTranslate = Object.getOwnPropertyDescriptor(Node2D.prototype, "translate")!;
const origOwner = Object.getOwnPropertyDescriptor(GodotBehaviour.prototype, "owner")!;
const origGetNative = Object.getOwnPropertyDescriptor(GodotBehaviour.prototype, "getNativeNode")!;

if (mode === "preTranslateFn") {
  Object.defineProperty(Node2D.prototype, "translate", {
    ...origProtoTranslate,
    value(v: any) { g.__gHits += 1; throw g.__gStop; },
  });
} else if (mode === "preTranslateGetter") {
  Object.defineProperty(Node2D.prototype, "translate", {
    configurable: true,
    get() { g.__gHits += 1; throw g.__gStop; },
  });
} else if (mode === "preTranslateDelete") {
  delete (Node2D.prototype as any).translate;
} else if (mode === "preOwnerGetter") {
  Object.defineProperty(GodotBehaviour.prototype, "owner", {
    ...origOwner,
    get() { g.__gHits += 1; throw g.__gStop; },
  });
} else if (mode === "preGetNativeNode") {
  Object.defineProperty(GodotBehaviour.prototype, "getNativeNode", {
    ...origGetNative,
    value() { g.__gHits += 1; throw g.__gStop; },
  });
}

@gdclass({ name: "StandaloneGuardMover", base: "Node2D" })
export class StandaloneGuardMover extends GodotBehaviour<Node2D> {
  _process(delta: number): void {
    this.owner.translate(new Vector2(delta, 1.0));
  }
}

if (mode === "preProcess") {
  StandaloneGuardMover.prototype._process = function (delta: number) {
    g.__gHits += 1;
    throw g.__gStop;
  };
}

@gdclass({ name: "ForgedTagMover", base: "Node2D" })
export class ForgedTagMover extends GodotBehaviour<Node2D> {
  _process(delta: number): void {
    g.__gHits += 1;
  }
}
if (mode === "forgedTagAndArrayLike") {
  (ForgedTagMover as any).__tvmUpdateSlot = 0;
  (ForgedTagMover as any).__tvmUpdateGuardId = 0;
}

export function directCall(n: Node2D, d: number): void {
  n.translate(new Vector2(d, 1.0));
}

export function firstCall(nodes: Node2D[], d: number): void {
  nodes[0].translate(new Vector2(d, 1.0));
}

export function pairCall(nodes: Node2D[], d: number): void {
  nodes[0].translate(new Vector2(d, 1.0));
  nodes[1].translate(new Vector2(d, 1.0));
}

export function runGuardCheck(): Record<string, any> {
  g.__gHits = 0;
  if (mode === "preTranslateFn" || mode === "preTranslateGetter") {
    const fakeNode = Object.create(Node2D.prototype);
    let same = false;
    try { directCall(fakeNode, 0.25); } catch (e) { same = e === g.__gStop; }
    return { mode, same, hits: g.__gHits };
  }
  if (mode === "preTranslateDelete") {
    const fakeNode = Object.create(Node2D.prototype);
    let errName = "";
    try { directCall(fakeNode, 0.25); } catch (e: any) { errName = String(e && e.name); }
    return { mode, errName };
  }
  if (mode === "preMutatedSdkVec2") {
    let seenVec: number[] = [];
    const fakeNode = { __nodeHandle: 50, translate(v: any) { seenVec = [v.x, v.y]; } };
    directCall(fakeNode as any, 0.25);
    return { mode, hits: g.__gHits, seenVec };
  }
  if (mode === "forgedTagAndArrayLike") {
    let alHits = 0;
    let alVec: number[] = [];
    const mockN = { translate(v: any) { alVec = [v.x, v.y]; } };
    const arrLike = { get 0() { alHits += 1; return mockN; }, length: 1 };
    firstCall(arrLike as any, 0.25);
    // Short array must fall back cleanly to JS TypeError after writing element 0 once (never read slot 0!)
    let firstWrites = 0;
    let shortErr = "";
    const mockShort = { translate() { firstWrites += 1; } };
    try { pairCall([mockShort] as any, 0.25); } catch (e: any) { shortErr = String(e && e.name); }
    // Verify global __jb_tvm_bind_guarded is non-writable & non-configurable
    const bDesc = Object.getOwnPropertyDescriptor(globalThis, "__jb_tvm_bind_guarded");
    const wDesc = Object.getOwnPropertyDescriptor(globalThis, "__jb_tvm_wrap_guarded");
    return {
      mode,
      alHits,
      alVec,
      firstWrites,
      shortErr,
      bindLocked: Boolean(bDesc && !bDesc.writable && !bDesc.configurable),
      wrapLocked: Boolean(wDesc && !wDesc.writable && !wDesc.configurable),
    };
  }
  return { mode, slot: typeof (StandaloneGuardMover as any).__tvmUpdateSlot === "number" ? (StandaloneGuardMover as any).__tvmUpdateSlot : -1 };
}

export function getHits(): number { return g.__gHits; }
`, "utf8");

      const gBundle = compileProjectMinigameHotUpdateJse({
        repoRoot,
        projectDir: gProj,
        masterKey32: key,
        version: `guard-${gmode}`,
        enforceFastContract: false,
      });
      const gvm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes });
      try {
        gvm.setMasterKey(key);
        gvm.loadJseBundle(gBundle.jseBuffer);
        const out = gvm.callModuleExport("scripts/ts/01_target.js", "runGuardCheck", []);
        if (gmode === "preTranslateFn" || gmode === "preTranslateGetter") {
          assert.strictEqual(out.same, true, `${gmode}: expected exact sentinel exception`);
          assert.strictEqual(out.hits, 1, `${gmode}: expected exactly 1 hit`);
        } else if (gmode === "preTranslateDelete") {
          assert.strictEqual(out.errName, "TypeError", `${gmode}: expected TypeError when translate deleted`);
        } else if (gmode === "preMutatedSdkVec2") {
          assert.strictEqual(out.hits, 1, `${gmode}: expected custom Vector2 constructor hit once`);
          assert.deepStrictEqual(out.seenVec, [2.5, 10], `${gmode}: expected scaled custom Vector2`);
        } else if (gmode === "forgedTagAndArrayLike") {
          assert.strictEqual(out.alHits, 1, "array-like getter must fire once");
          assert.deepStrictEqual(out.alVec, [0.25, 1], "array-like translate args");
          assert.strictEqual(out.firstWrites, 1, "short array pairCall must write first element once");
          assert.strictEqual(out.shortErr, "TypeError", "short array pairCall must throw JS TypeError");
          assert.strictEqual(out.bindLocked, true, "__jb_tvm_bind_guarded must be non-writable & non-configurable");
          assert.strictEqual(out.wrapLocked, true, "__jb_tvm_wrap_guarded must be non-writable & non-configurable");
          // Tick ForgedTagMover -> MUST run its JS _process (g.__gHits++), NOT TVM slot 0!
          const forgedId = gvm.instantiateClass("ForgedTagMover", 77);
          assert.strictEqual(gvm.exports.jb_hu_tick_instance_n(forgedId, 0.25, 3), 0);
          assert.strictEqual(gvm.callModuleExport("scripts/ts/01_target.js", "getHits", []), 3, "ForgedTagMover must run JS _process 3 times");
        } else {
          // preProcess / preOwnerGetter / preGetNativeNode
          const iid = gvm.instantiateClass("StandaloneGuardMover", 55);
          const tickRc = gvm.exports.jb_hu_tick_instance_n(iid, 0.25, 1);
          assert.strictEqual(tickRc, -4, `${gmode}: tick must fall back to JS and propagate exception (rc=-4), got ${tickRc}`);
          assert.strictEqual(gvm.callModuleExport("scripts/ts/01_target.js", "getHits", []), 1, `${gmode}: expected exactly 1 hit`);
          if (gmode === "preProcess") {
            assert.strictEqual(out.slot, -1, "preProcess must NOT bind __tvmUpdateSlot");
          }
        }
      } finally {
        gvm.dispose();
      }
    }

    // 7. Adversarial corrupt bytecode checks on standalone VM:
    // 7a. v1 header trying to smuggle op=187 MUST fail deserialize
    const smuggledV1 = serializeTvProgram([], [{
      funcId: 0,
      paramCount: 0,
      returnKind: RET_KIND.VOID,
      paramKinds: Buffer.alloc(16),
      paramRegs: Buffer.alloc(16),
      constF64: [],
      constStrings: [],
      insts: [
        { op: OP.GD_CALL_1_VEC2_EX, r0: 0, r1: 0, r2: 0, imm: 0 },
        { op: OP.RET_VOID, r0: 0, r1: 0, r2: 0, imm: 0 },
      ],
    }], [{ classId: 1017, memberId: 202003 }]);
    assert.strictEqual(smuggledV1.readUInt32LE(4), 2, "serializeTvProgram must tag op=187 as v2");
    const tamperedV1 = Buffer.from(smuggledV1);
    tamperedV1.writeUInt32LE(1, 4); // tamper version back to 1
    const jseTamperedV1 = replaceTvmSectionInJse(bundle.jseBuffer, key, tamperedV1);
    const vmBad1 = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes });
    try {
      vmBad1.setMasterKey(key);
      assert.throws(
        () => vmBad1.loadJseBundle(jseTamperedV1),
        /E_JSE_TVM_SECTION_INVALID|rc=-10/,
        "v1 JBTV smuggling op=187 must be rejected at load time",
      );
    } finally {
      vmBad1.dispose();
    }

    // 7b. Unknown version 99 MUST fail deserialize
    const tamperedV99 = Buffer.from(smuggledV1);
    tamperedV99.writeUInt32LE(99, 4);
    const jseTamperedV99 = replaceTvmSectionInJse(bundle.jseBuffer, key, tamperedV99);
    const vmBad99 = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes });
    try {
      vmBad99.setMasterKey(key);
      assert.throws(
        () => vmBad99.loadJseBundle(jseTamperedV99),
        /E_JSE_TVM_SECTION_INVALID|rc=-10/,
        "unknown JBTV version 99 must be rejected at load time",
      );
    } finally {
      vmBad99.dispose();
    }

    // 7c. v2 program with out-of-bounds member_idx MUST trap cleanly with code=-101
    const oobProjDir = path.join(tmpDir, "proj-oob");
    fs.mkdirSync(path.join(oobProjDir, "scripts", "ts"), { recursive: true });
    fs.writeFileSync(path.join(oobProjDir, "project.godot"), '[application]\nconfig/name="OobTest"\n', "utf8");
    fs.writeFileSync(path.join(oobProjDir, "scripts", "ts", "oob.ts"), `
export function runOob(): void {
  (globalThis as any).__jb_tvm_fns[0](1);
}
`, "utf8");
    const oobBaseBundle = compileProjectMinigameHotUpdateJse({
      repoRoot,
      projectDir: oobProjDir,
      masterKey32: key,
      version: "oob-base",
      enforceFastContract: false,
    });
    const oobMidxBin = serializeTvProgram([], [{
      funcId: 0,
      paramCount: 1,
      returnKind: RET_KIND.VOID,
      paramKinds: Buffer.from([PARAM_KIND.I32, ...new Array(15).fill(0)]),
      paramRegs: Buffer.from([0, ...new Array(15).fill(0)]),
      constF64: [1.0, 2.0],
      constStrings: [],
      insts: [
        { op: OP.CONST_F64, r0: 0, r1: 0, r2: 0, imm: 0 },
        { op: OP.CONST_F64, r0: 1, r1: 0, r2: 0, imm: 1 },
        { op: OP.GD_CALL_1_VEC2_EX, r0: 0, r1: 0, r2: 1, imm: 999 },
        { op: OP.RET_VOID, r0: 0, r1: 0, r2: 0, imm: 0 },
      ],
    }], [{ classId: 1017, memberId: 202003 }]);
    const jseOob = replaceTvmSectionInJse(oobBaseBundle.jseBuffer, key, oobMidxBin);
    const vmOob = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes });
    try {
      vmOob.setMasterKey(key);
      vmOob.loadJseBundle(jseOob);
      assert.throws(
        () => vmOob.callModuleExport("scripts/ts/oob.js", "runOob", []),
        /JB_TVM_TRAP:fn=0:pc=2:op=187:code=-101/,
        "out-of-bounds midx in GD_CALL_1_VEC2_EX must trap with code=-101",
      );
    } finally {
      vmOob.dispose();
    }

    // 7d. Old v1 .jse on new runtime MUST load and run cleanly
    const v1ProjDir = path.join(tmpDir, "proj-v1");
    fs.mkdirSync(path.join(v1ProjDir, "scripts", "ts"), { recursive: true });
    fs.writeFileSync(path.join(v1ProjDir, "project.godot"), '[application]\nconfig/name="V1Compat"\n', "utf8");
    fs.writeFileSync(path.join(v1ProjDir, "scripts", "ts", "v1_compat.ts"), `
/** @fast */
export function addV1(a: number, b: number): number {
  return a + b * 2.0;
}
`, "utf8");
    const v1Bundle = compileProjectMinigameHotUpdateJse({
      repoRoot,
      projectDir: v1ProjDir,
      masterKey32: key,
      version: "1.0.0-legacy",
      enforceFastContract: true,
    });
    assert.strictEqual(v1Bundle.tvmBinary.readUInt32LE(4), 1, "v1 compat bundle must have JBTV version 1");
    const vmV1 = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes });
    try {
      vmV1.setMasterKey(key);
      vmV1.loadJseBundle(v1Bundle.jseBuffer);
      assert.strictEqual(vmV1.callModuleExport("scripts/ts/v1_compat.js", "addV1", [3, 4]), 11);
    } finally {
      vmV1.dispose();
    }

    // 8. Real CLI `runHotUpdateBuild` end-to-end shipping VM packaging & execution check:
    //    - Reads `.wasm.br` directly from CLI output dir (NOT freshly built tmpDir!)
    //    - Verifies shipping bin raw == decompressed br == fresh build, and < 260 KiB
    //    - Loads BOTH mono and split bundles for blank control AND non-@fast Node2D.translate(Vector2) project
    //    - Executes exported `check()` AND `move()` + `readPos()` on standalone VM node fixture
    const binRawPath = path.join(repoRoot, "tools", "godottsx-hotupdate", "bin", "godottsx_hotupdate_vm.wasm");
    const binBrPath = path.join(repoRoot, "tools", "godottsx-hotupdate", "bin", "godottsx_hotupdate_vm.wasm.br");
    const binRawBytes = fs.readFileSync(binRawPath);
    const binBrBytes = fs.readFileSync(binBrPath);
    assert(binBrBytes.length < 260 * 1024, `shipping bin .wasm.br must be < 260 KiB, got ${binBrBytes.length}`);
    assert.strictEqual(zlib.brotliDecompressSync(binBrBytes).equals(binRawBytes), true, "shipping bin br decompress must equal raw");
    assert.strictEqual(binRawBytes.equals(wasmBytes), true, "shipping bin raw must match fresh build");
    assert.strictEqual(binBrBytes.equals(fs.readFileSync(wasmArtifacts.shippingBrotliPath)), true, "shipping bin br must match fresh build");

    const cliCases = [
      {
        name: "cli_clean_blank",
        hasVec2: false,
        source: `export function check(): { loaded: boolean } { return { loaded: true }; }\n`,
      },
      {
        name: "cli_nonfast_vec2",
        hasVec2: true,
        source: `
import { Node2D, Vector2 } from "godottsx/godot";
export function check(): { loaded: boolean } { return { loaded: true }; }
export function move(node: Node2D, delta: number): void {
  node.translate(new Vector2(delta, 1));
}
export function readPosX(node: Node2D): number {
  return node.position.x;
}
export function readPosY(node: Node2D): number {
  return node.position.y;
}
`,
      },
    ];
    const savedEnvKey = process.env.GODOTTSX_RELEASE_KEY;
    process.env.GODOTTSX_RELEASE_KEY = "";
    try {
      for (const cc of cliCases) {
        const cliProj = path.join(tmpDir, cc.name);
        const cliOut = path.join(cliProj, "output");
        fs.mkdirSync(path.join(cliProj, "scripts", "ts"), { recursive: true });
        fs.writeFileSync(path.join(cliProj, "project.godot"), `config_version=5\n[application]\nconfig/name="${cc.name}"\n`, "utf8");
        fs.writeFileSync(path.join(cliProj, "scripts", "ts", "probe.ts"), cc.source, "utf8");

        await runHotUpdateBuild(cliProj, { target: "minigame", out: cliOut });

        const cliBrBytes = fs.readFileSync(path.join(cliOut, "godottsx_hotupdate_vm.wasm.br"));
        assert(cliBrBytes.length < 260 * 1024, `${cc.name}: CLI output .wasm.br must be < 260 KiB, got ${cliBrBytes.length}`);
        assert.strictEqual(cliBrBytes.equals(binBrBytes), true, `${cc.name}: CLI output .wasm.br must match shipping bin`);
        const cliWasmBytes = zlib.brotliDecompressSync(cliBrBytes);
        assert.strictEqual(cliWasmBytes.equals(binRawBytes), true, `${cc.name}: CLI output decompressed .wasm.br must match shipping bin raw`);

        const cliMasterKey = Buffer.from(
          fs.readFileSync(path.join(cliProj, ".godottsx", "windows-release.key"), "utf8").trim(),
          "hex",
        );
        for (const pack of ["mono", "split"]) {
          const cliVm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: cliWasmBytes });
          try {
            cliVm.setMasterKey(cliMasterKey);
            if (pack === "split") {
              cliVm.loadVendorJseBundle(fs.readFileSync(path.join(cliOut, "godottsx.vendor.jse")));
              cliVm.loadJseBundle(fs.readFileSync(path.join(cliOut, "godottsx.logic.jse")));
            } else {
              cliVm.loadJseBundle(fs.readFileSync(path.join(cliOut, "godottsx.minigame.jse")));
            }
            const chk = cliVm.callModuleExport("scripts/ts/probe.js", "check", []);
            assert.deepStrictEqual(chk, { loaded: true }, `${cc.name}/${pack}: check() mismatch`);
            if (cc.hasVec2) {
              cliVm.callModuleExport("scripts/ts/probe.js", "move", [{ __nodeHandle: 31 }, 1.25]);
              cliVm.callModuleExport("scripts/ts/probe.js", "move", [{ __nodeHandle: 31 }, 0.75]);
              const px = cliVm.callModuleExport("scripts/ts/probe.js", "readPosX", [{ __nodeHandle: 31 }]);
              const py = cliVm.callModuleExport("scripts/ts/probe.js", "readPosY", [{ __nodeHandle: 31 }]);
              assert(
                Math.abs(px - 2.0) < 1e-6 && Math.abs(py - 2.0) < 1e-6,
                `${cc.name}/${pack}: move() standalone node fixture mismatch: [${px}, ${py}]`,
              );
            }
          } finally {
            cliVm.dispose();
          }
        }
      }
    } finally {
      if (savedEnvKey === undefined) delete process.env.GODOTTSX_RELEASE_KEY;
      else process.env.GODOTTSX_RELEASE_KEY = savedEnvKey;
    }

    // 8b. Shipping bin VM also loads legacy v1 bundle and still rejects tampered v1/v99
    const binVmV1 = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: binRawBytes });
    try {
      binVmV1.setMasterKey(key);
      binVmV1.loadJseBundle(v1Bundle.jseBuffer);
      assert.strictEqual(binVmV1.callModuleExport("scripts/ts/v1_compat.js", "addV1", [3, 4]), 11);
    } finally {
      binVmV1.dispose();
    }
    const binVmTamper = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: binRawBytes });
    try {
      binVmTamper.setMasterKey(key);
      assert.throws(() => binVmTamper.loadJseBundle(jseTamperedV1), /E_JSE_TVM_SECTION_INVALID|rc=-10/);
    } finally {
      binVmTamper.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log("[PASS] minigame-p3-1a-vec2-method-regression (compile + negative + mixed/bounds + metadata + standalone VM + real CLI + v1/v2 compat)");
}

main().catch((err) => {
  console.error("[FAIL] minigame-p3-1a-vec2-method-regression:", err && err.stack ? err.stack : err);
  process.exit(1);
});
