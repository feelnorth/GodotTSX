// @godottsx-aot
// ============================================================================
// 标准范例 1：纯数值原生 Auto-AOT 核心模块（physics_kernels.aot.ts）
// ----------------------------------------------------------------------------
// 编写要点：
// 1. 顶层只写同步 function / export function，不要在外面套 export class！
// 2. 调用端通过 `import * as PhysicsKernels from "./kernels/physics_kernels.aot"`
//    即可使用 `PhysicsKernels.calcMitigatedDamage(...)` 静态点号风格调用。
// 3. 文件后缀 `.aot.ts` 或首行 `// @godottsx-aot` 会开启编译期强校验：
//    若不慎引入引擎节点或动态对象，打包期将立即报错阻断，防止静默退化。
// ============================================================================

// 不带 export 的内部辅助函数（对应原静态类的 private static 方法）
function clampPositive(value: number): number {
  return value < 1 ? 1 : value;
}

/**
 * 单体伤害减免与暴击结算（纯标量 AOT 函数）
 */
export function calcMitigatedDamage(rawAtk: number, armor: number, penetration: number, critMul: number): number {
  const effectiveArmor = Math.max(0, armor - penetration * 0.6);
  const ratio = 100 / (100 + effectiveArmor);
  const hit = rawAtk * ratio * critMul;
  return Math.round(clampPositive(hit) * 100) / 100;
}

/**
 * 多核数据并行核函数：供 `parallelFor(stepParticlesRange, stateBuf, count, dt, damping)` 调用
 * 标准区间签名：(buf, begin, end, ...其余只读标量参数)
 * 每个 CPU 工作线程仅独立读写 [begin, end) 区间，零内存拷贝、零锁竞争！
 */
export function stepParticlesRange(
  buf: Float32Array,
  begin: number,
  end: number,
  dt: number,
  damping: number,
): void {
  for (let i = begin; i < end; i++) {
    const o = i * 4;
    const x = buf[o];
    const y = buf[o + 1];
    const vx = (buf[o + 2] - x * 0.5 * dt) * damping;
    const vy = (buf[o + 3] - y * 0.5 * dt) * damping;
    buf[o] = x + vx * dt;
    buf[o + 1] = y + vy * dt;
    buf[o + 2] = vx;
    buf[o + 3] = vy;
  }
}

/**
 * 跨帧重度异步计算核函数：供 `await runTaskAsync(sumKineticEnergy, stateBuf, count)` 调用
 */
export function sumKineticEnergy(buf: Float32Array, count: number): number {
  let total = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    const vx = buf[o + 2];
    const vy = buf[o + 3];
    total += 0.5 * (vx * vx + vy * vy);
  }
  return total;
}
