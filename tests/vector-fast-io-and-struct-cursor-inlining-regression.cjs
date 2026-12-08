#!/usr/bin/env node
"use strict";

// 验证编译期逃逸安全 Node2D/Node3D 向量直传与 defineStruct 游标静默内联门禁
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const root = path.resolve(__dirname, "..");
const ts = require(path.join(root, "node_modules/typescript"));
const { scalarizeTsVectorSource } = require("../tools/godottsx-vector-scalarizer/scalarize-ts-vectors.cjs");

function checkSharedScratchReads(sdk) {
  const vectorOps = ["distanceTo", "sub", "add", "min", "max", "lerp", "dot", "subLength"];
  const cases = [
    ["Node3D", "position", "Vector3", vectorOps],
    ["Node2D", "position", "Vector2", vectorOps],
    ["VisualShaderNodeVec4Parameter", "defaultValue", "Vector4", vectorOps],
    ["ColorRect", "color", "Color", ["add", "sub", "lerp"]],
    ["Node3D", "quaternion", "Quaternion", ["add", "sub", "dot"]],
    ["Control", "getRect()", "Rect2", ["centerDistance"]],
  ];
  const scratch = new Float64Array(4);
  let reads = 0;
  function read(node) {
    reads++;
    scratch.fill(NaN);
    if (!node.fast) return 0;
    scratch.set(node.components);
    return 1;
  }
  function load(source) {
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    });
    const exports = {};
    new Function("exports", "require", outputText)(exports, () => sdk);
    return exports;
  }
  globalThis.__jsb_vf = { s: scratch, gv2: read, gv3: read, gv4: read };
  try {
    for (const [type, member, kind, ops] of cases) {
      const fields = kind === "Color" ? "rgba" : "xyzw".slice(0, kind === "Vector2" ? 2 : kind === "Vector3" ? 3 : 4);
      const functions = ops.map(op => {
        let expr = `a.${member}.${op}(b.${member}${op === "lerp" ? ", 0.25" : ""})`;
        if (op === "subLength") expr = `a.${member}.sub(b.${member}).length()`;
        if (op === "centerDistance") expr = "a.getRect().getCenter().distanceTo(b.getRect().getCenter())";
        const scalar = ["distanceTo", "dot", "subLength", "centerDistance"].includes(op);
        const result = scalar ? "v" : `[${Array.from(fields, f => "v." + f).join(", ")}]`;
        return `export function ${op}(a: ${type}, b: ${type}) { const v = ${expr}; return ${result}; }`;
      });
      const source = `import { ${kind}, ${type} } from "godottsx/godot";\n${functions.join("\n")}`;
      const original = load(source);
      const transformed = load(scalarizeTsVectorSource({ ts, repoRoot: root, sourceText: source, fileName: "Reads.ts" }).code);
      function node(values, fast) {
        const components = values.slice(0, fields.length);
        const value = kind === "Rect2"
          ? new sdk.Rect2(new sdk.Vector2(...components.slice(0, 2)), new sdk.Vector2(...components.slice(2)))
          : new sdk[kind](...components);
        // 在 Node 测试进程中模拟需要转发给 Godot 的内建方法。
        if (kind.startsWith("Vector")) {
          for (const op of ["min", "max"]) {
            Object.defineProperty(value, op, { value: b =>
              new sdk[kind](...Array.from(fields, f => Math[op](value[f], b[f]))),
            });
          }
        }
        if (ops.includes("lerp")) {
          Object.defineProperty(value, "lerp", { value: (b, t) =>
            new sdk[kind](...Array.from(fields, f => value[f] + (b[f] - value[f]) * t)),
          });
        }
        return { components, fast, [member]: value, getRect: () => value };
      }
      for (const op of ops) {
        for (const [left, right] of [[true, true], [true, false], [false, true], [false, false]]) {
          const args = [node([1, 6, -2, 4], left), node([4, 2, 3, -1], right)];
          reads = 0;
          assert.deepEqual(transformed[op](...args), original[op](...args), `${kind}.${op} (${left}, ${right})`);
          assert.equal(reads, 2, `${kind}.${op} 应尝试两次快读`);
        }
      }
    }
  } finally {
    delete globalThis.__jsb_vf;
  }
}

async function main() {
  const sdk = await import(pathToFileURL(path.join(root, "dist/js-core/index.js")).href);
  checkSharedScratchReads(sdk);
  const bridge = fs.readFileSync(path.join(root, "native/godottsx_runtime/backends/v8/v8_fast_vector_bridge.cpp"), "utf8");
  for (const dim of [2, 3, 4]) {
    assert.ok(bridge.includes(`bind_fn("sv${dim}", v8_slow_set_vec${dim}, ${dim + 3}, nullptr)`),
      "可能触发同步通知的 setter 必须使用普通 V8 回调");
  }
  const control = scalarizeTsVectorSource({ ts, repoRoot: root, fileName: "Layout.ts",
    sourceText: `import { Control, Vector2, GodotBehaviour, gdclass } from "godottsx/godot";
    @gdclass({ name: "Layout", base: "Control" })
    export class Layout extends GodotBehaviour<Control> {
      move(x: number): void { this.owner.position = new Vector2(x, 2); }
    }` });
  assert.doesNotMatch(control.code, /_jbvf\.sv2\(/, "带有可选 keep_offsets 的 setter 应保留普通调用");
  const { Vector2, Vector3, defineStruct } = sdk;

  // ==========================================================================
  // 1. 验证 Node3D / Node2D 逃逸分析向量跨界直传（零引用污染、一次求值、慢路径回退）
  // ==========================================================================
  const nodeSampleTs = `
import { GodotBehaviour, Node3D, Node2D, Vector2, Vector3, gdclass } from "godottsx/godot";

@gdclass({ name: "FastActor3D", base: "Node3D" })
export class FastActor3D extends GodotBehaviour<Node3D> {
  stepAndMeasure(otherNode: Node3D, dt: number): { dist: number; escapedA: Vector3; escapedB: Vector3 } {
    const owner = this.owner;
    // 连续读取两个节点的坐标：p1 与 p2 均不逃逸，验证共享缓冲槽不会相互覆盖！
    const p1 = owner.getPosition();
    const p2 = otherNode.getPosition();
    const dist = p1.distanceTo(p2);

    const next = p1.add(new Vector3(10, 20, 30).scale(dt));
    owner.setPosition(next);
    owner.position = next.add(Vector3.UP);

    // 逃逸场景：装入对象返回，编译器必须保留真实独立 Vector3 实例（escapedA !== escapedB）！
    const escapedA = owner.getPosition();
    const escapedB = otherNode.getPosition();
    return { dist, escapedA, escapedB };
  }
}

@gdclass({ name: "FastSprite2D", base: "Node2D" })
export class FastSprite2D extends GodotBehaviour<Node2D> {
  move2D(dx: number, dy: number): number {
    // Node2D.rotation 是标量弧度而非 Vector2，不得误判为向量！
    const rotRad: number = this.owner.rotation;
    const cur = this.owner.position;
    this.owner.position = cur.add(new Vector2(dx, dy));
    return cur.x + cur.y + rotRad;
  }
}
`;

  const loweredNode = scalarizeTsVectorSource({
    ts,
    repoRoot: root,
    sourceText: nodeSampleTs,
    fileName: "FastActor.ts",
  });
  assert.equal(loweredNode.transformed, true);
  assert.ok(loweredNode.code.includes("_jbvf.gv3"), "应为非逃逸 3D getPosition 生成通用 gv3 快路径");
  assert.ok(loweredNode.code.includes("_jbvf.sv3"), "应为 3D setPosition / position= 生成通用 sv3 快路径");
  assert.ok(loweredNode.code.includes("_jbvf.gv2"), "应为非逃逸 2D position 生成通用 gv2 快路径");
  assert.ok(loweredNode.code.includes("_jbvf.sv2"), "应为 2D position= 生成通用 sv2 快路径");
  assert.ok(loweredNode.code.includes("this.owner.rotation;"), "Node2D.rotation 绝不可被误判为二维向量");
  assert.ok(
    loweredNode.code.includes("const escapedA = owner.getPosition();") &&
      loweredNode.code.includes("const escapedB = otherNode.getPosition();"),
    "逃逸的 getPosition() 调用必须原样保留，防止共享引用污染",
  );

  // 验证全量 Godot 类泛化：CharacterBody3D.velocity 等任意非虚 Vector3/Vector2 属性同样自动走 gv3/sv3
  const charBodyTs = `
import { CharacterBody3D, GodotBehaviour, Vector3, gdclass } from "godottsx/godot";
@gdclass({ name: "FastChar", base: "CharacterBody3D" })
export class FastChar extends GodotBehaviour<CharacterBody3D> {
  applyGravity(dt: number): void {
    const v = this.owner.velocity;
    this.owner.velocity = v.add(new Vector3(0, -9.8, 0).scale(dt));
  }
}
`;
  const loweredChar = scalarizeTsVectorSource({
    ts,
    repoRoot: root,
    sourceText: charBodyTs,
    fileName: "FastChar.ts",
  });
  assert.equal(loweredChar.transformed, true);
  assert.ok(loweredChar.code.includes("_jbvf.gv3") && loweredChar.code.includes("_jbvf.sv3"), "CharacterBody3D.velocity 应自动走通用 gv3/sv3");

  // 在模拟的 __jsb_vf 原生快路径环境下执行，验证零 Vector3 构造与无别名覆盖
  const scratch = new Float64Array(4);
  let fastGp3Calls = 0;
  let fastSp3Calls = 0;
  let slowGetCalls = 0;
  let slowSetCalls = 0;

  globalThis.__jsb_vf = {
    s: scratch,
    gv3(n, declCid, mid) {
      assert.ok(declCid > 0 && mid > 0);
      if (!n || !n.__isMockFast3D) return 0;
      fastGp3Calls += 1;
      scratch[0] = n._x;
      scratch[1] = n._y;
      scratch[2] = n._z;
      return 1;
    },
    sv3(n, declCid, mid, x, y, z) {
      assert.ok(declCid > 0 && mid > 0);
      if (!n || !n.__isMockFast3D) return 0;
      fastSp3Calls += 1;
      n._x = x;
      n._y = y;
      n._z = z;
      return 1;
    },
    gv2(n, declCid, mid) {
      assert.ok(declCid > 0 && mid > 0);
      if (!n || !n.__isMockFast2D) return 0;
      scratch[0] = n._x;
      scratch[1] = n._y;
      return 1;
    },
    sv2(n, declCid, mid, x, y) {
      assert.ok(declCid > 0 && mid > 0);
      if (!n || !n.__isMockFast2D) return 0;
      n._x = x;
      n._y = y;
      return 1;
    },
  };

  try {
    const transpiledJs = ts.transpileModule(loweredNode.code, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        experimentalDecorators: true,
      },
    }).outputText;

    const modExports = {};
    const customRequire = (id) => {
      if (id === "godottsx/godot") {
        return {
          Vector2,
          Vector3,
          GodotBehaviour: class {
            constructor(owner) {
              this.owner = owner;
            }
          },
          gdclass: () => (ctor) => ctor,
        };
      }
      throw new Error(`Unexpected require: ${id}`);
    };
    new Function("exports", "require", transpiledJs)(modExports, customRequire);

    const makeMockNode3D = (x, y, z, fastFlag) => ({
      __isMockFast3D: fastFlag,
      _x: x,
      _y: y,
      _z: z,
      getPosition() {
        slowGetCalls += 1;
        return new Vector3(this._x, this._y, this._z);
      },
      setPosition(v) {
        slowSetCalls += 1;
        this._x = v.x;
        this._y = v.y;
        this._z = v.z;
      },
      get position() {
        slowGetCalls += 1;
        return new Vector3(this._x, this._y, this._z);
      },
      set position(v) {
        slowSetCalls += 1;
        this._x = v.x;
        this._y = v.y;
        this._z = v.z;
      },
    });

    const nodeA = makeMockNode3D(0, 0, 0, true);
    const nodeB = makeMockNode3D(3, 4, 0, true);
    const actor = new modExports.FastActor3D(nodeA);
    const out = actor.stepAndMeasure(nodeB, 0.5);

    // p1=(0,0,0) 与 p2=(3,4,0) 距离必须精确为 5（证明 p2 读取 scratch 未污染 p1！）
    assert.ok(Math.abs(out.dist - 5.0) < 1e-9, `Expected dist=5, got ${out.dist}`);
    // next = (5, 10, 15), 随后 position = next + UP = (5, 11, 15)
    assert.equal(nodeA._x, 5);
    assert.equal(nodeA._y, 11);
    assert.equal(nodeA._z, 15);
    assert.equal(fastGp3Calls, 2, "p1 与 p2 应走 gp3 快路径");
    assert.equal(fastSp3Calls, 2, "setPosition 与 position= 均应走 sp3 快路径");
    assert.equal(slowSetCalls, 0, "快路径命中时绝不可触发慢速 setPosition");
    assert.equal(slowGetCalls, 2, "仅 escapedA 与 escapedB 触发真实对象构造");
    assert.notEqual(out.escapedA, out.escapedB);
    assert.equal(out.escapedA.y, 11);
    assert.equal(out.escapedB.y, 4);

    // 验证非原生 JS Mock 对象（fastFlag = false）自动无损回退慢路径且接收者只求值一次！
    const plainMockA = makeMockNode3D(1, 2, 2, false);
    const plainMockB = makeMockNode3D(4, 6, 2, false);
    const actorFallback = new modExports.FastActor3D(plainMockA);
    const outFb = actorFallback.stepAndMeasure(plainMockB, 1.0);
    assert.ok(Math.abs(outFb.dist - 5.0) < 1e-9);
    assert.equal(plainMockA._x, 11);
    assert.equal(plainMockA._y, 23);
    assert.equal(plainMockA._z, 32);
  } finally {
    delete globalThis.__jsb_vf;
  }

  // ==========================================================================
  // 2. 验证 defineStruct 游标静默内联（严格 double 精度、越界异常等价、非对齐 DataView 回退、逃逸保护）
  // ==========================================================================
  const structSampleTs = `
import { defineStruct } from "godottsx/godot";

export const MixedUnit = defineStruct({
  x: "f32",
  y: "f64",
  hp: "i32",
  flags: "u16",
  team: "u8",
});

export function stepUnits(view: ReturnType<typeof MixedUnit.allocate>, count: number, dt: number): { sum: number; finalIdx: number; finalX: number } {
  const c = view.cursor(0);
  for (let i = 0; i < count; i++) {
    c.bind(i);
    c.x += 0.1 * dt;
    c.y = c.y + c.x * 0.5;
    c.hp -= 1;
    c.flags |= 4;
  }
  return { sum: c.x + c.y + c.hp + c.flags + c.team, finalIdx: c.index, finalX: c.x };
}

export function escapedCursorKeep(view: ReturnType<typeof MixedUnit.allocate>, sink: (cur: unknown) => void): void {
  const c = view.cursor(0);
  sink(c);
}
`;

  const loweredStruct = scalarizeTsVectorSource({
    ts,
    repoRoot: root,
    sourceText: structSampleTs,
    fileName: "MixedUnit.ts",
  });
  assert.equal(loweredStruct.transformed, true);
  assert.equal(loweredStruct.inlinedCursorCount, 1, "stepUnits 应内联游标，而 escapedCursorKeep 必须保持原样");
  assert.ok(
    loweredStruct.code.includes("const c = view.cursor(0);"),
    "逃逸传给外部函数的游标必须保持真实游标对象",
  );

  const compileStructModule = (tsCode) => {
    const jsCode = ts.transpileModule(tsCode, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const exp = {};
    new Function("exports", "require", jsCode)(exp, () => ({ defineStruct }));
    return exp;
  };

  const baselineMod = compileStructModule(structSampleTs);
  const optimizedMod = compileStructModule(loweredStruct.code);

  const initUnits = (view) => {
    for (let i = 0; i < view.length; i++) {
      view.setField(i, "x", (i + 1) * 0.3333333);
      view.setField(i, "y", i * 1.125);
      view.setField(i, "hp", 100 + i);
      view.setField(i, "flags", 1);
      view.setField(i, "team", i & 7);
    }
  };

  // (a) 对齐视图严格 bit 级一致性校验（Object.is）
  const vBase = baselineMod.MixedUnit.allocate(16);
  const vOpt = optimizedMod.MixedUnit.allocate(16);
  initUnits(vBase);
  initUnits(vOpt);

  const rBase = baselineMod.stepUnits(vBase, 16, 0.016666667);
  const rOpt = optimizedMod.stepUnits(vOpt, 16, 0.016666667);
  assert.equal(Object.is(rOpt.sum, rBase.sum), true, `double 精度不一致: ${rOpt.sum} vs ${rBase.sum}`);
  assert.equal(rOpt.finalIdx, 15);
  assert.equal(Object.is(rOpt.finalX, rBase.finalX), true);
  assert.deepEqual(Array.from(vOpt.bytes), Array.from(vBase.bytes), "底层字节缓冲区必须逐字节完全一致");

  // (b) 非对齐视图（byteOffset = 3，触发 DataView 回退分支）一致性校验
  const rawBaseBuf = new ArrayBuffer(16 * vBase.byteStride + 16);
  const rawOptBuf = new ArrayBuffer(16 * vOpt.byteStride + 16);
  const unalignedBase = baselineMod.MixedUnit.over(rawBaseBuf, 16, 3);
  const unalignedOpt = optimizedMod.MixedUnit.over(rawOptBuf, 16, 3);
  initUnits(unalignedBase);
  initUnits(unalignedOpt);
  const uResBase = baselineMod.stepUnits(unalignedBase, 16, 0.033);
  const uResOpt = optimizedMod.stepUnits(unalignedOpt, 16, 0.033);
  assert.equal(Object.is(uResOpt.sum, uResBase.sum), true);
  assert.deepEqual(Array.from(unalignedOpt.bytes), Array.from(unalignedBase.bytes));

  // (c) 越界计数循环（count = 10 > length = 6）必须在第 6 个元素抛出完全一致的 RangeError，且前 6 个元素副作用一致！
  const oobBase = baselineMod.MixedUnit.allocate(6);
  const oobOpt = optimizedMod.MixedUnit.allocate(6);
  initUnits(oobBase);
  initUnits(oobOpt);
  let errBase = "";
  let errOpt = "";
  try {
    baselineMod.stepUnits(oobBase, 10, 0.5);
  } catch (e) {
    errBase = String(e);
  }
  try {
    optimizedMod.stepUnits(oobOpt, 10, 0.5);
  } catch (e) {
    errOpt = String(e);
  }
  assert.equal(errOpt, errBase, `越界异常消息必须完全一致: ${errOpt} vs ${errBase}`);
  assert.deepEqual(Array.from(oobOpt.bytes), Array.from(oobBase.bytes));

  // (d) 逃逸游标必须传入真实可调用 .bind() 的游标实例
  let capturedCur = null;
  optimizedMod.escapedCursorKeep(vOpt, (c) => {
    capturedCur = c;
  });
  assert.equal(typeof capturedCur.bind, "function");

  console.log("[PASS] 编译期逃逸安全 Node2D/Node3D 向量直传与 defineStruct 游标静默内联全部验证通过！");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
