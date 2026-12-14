# 多线程与零拷贝并发

[English](../en/07_multithreading.md) | **简体中文**

GodotTSX 提供两套针对不同工作负载设计的多线程 API，在 Windows / Android（V8）与 iOS / macOS（JavaScriptCore）原生端均可充分利用多核 CPU（在单线程受限宿主环境下会自动平滑回退至主线程执行，无需编写两套业务代码）。

---

## 1. 并发方案选型与接口速查

| 接口 | 适用场景 | 执行模型 | 数据传递方式 |
| :--- | :--- | :--- | :--- |
| **`parallelFor(kernel, buf, count, ...args)`** | 每帧需在当前帧内同步算完的大规模数组/粒子/避障迭代（搭配 `*.aot.ts` 核函数） | V8 原生核在数量低于 32,768 时由主线程按原分片执行，达到阈值的多分片工作交给 Godot `WorkerThreadPool` | 原地读写传入的 `TypedArray` |
| **`runTaskAsync([opts,] kernel, ...args)`** | 耗时数毫秒以上的重度纯数值计算（如全图寻路、物理预计算），不希望卡顿主线程帧率 | 原生工作线程异步执行，返回 `Promise` 在主线程完成 | 自动固定 `TypedArray` 底层内存，**0 拷贝** |
| **`WorkerPool.run([opts,] fn, ...args)`** | 需要处理复杂 JS 对象、JSON 解析、字符串处理或第三方库逻辑的后台任务 | 独立后台 JS 虚拟机实例池（多 Isolate / ContextGroup） | `SharedArrayBuffer` 共享，或 `WorkerPool.transfer()` 转移所有权 |

### `WorkerPool` 辅助方法
- `WorkerPool.transfer(bufferOrView)`：标记单个 `ArrayBuffer` 或 `TypedArray` 参数为零拷贝所有权移交。
- `WorkerPool.configure({ maxWorkers? })`：按需设置后台虚拟机池的最大工作线程数并返回状态统计。
- `WorkerPool.stats()`：查询 `{ multiThreaded, maxWorkers, activeWorkers, completedTasks, mainOsThreadId }`。
- `WorkerPool.isMultiThreaded()`：返回当前宿主环境是否启用真实多核虚拟机池。

---

## 2. 数据并行计算：`parallelFor` 与 `runTaskAsync`

配合[纯数值 AOT 模块](./06_performance_and_aot.md)使用时，可将数组按元素索引区间 `[begin, end)` 自动切分到所有 CPU 核心并发执行。

### 2.1 编写并行核函数（`particle_kernels.aot.ts`）

区间核函数的标准签名为 `(buffer, begin, end, ...额外只读参数)`，每个线程仅负责更新 `[begin, end)` 范围内的元素：

```ts
// @godottsx-aot

// 1. 供 parallelFor 调用的区间更新核函数
export function stepParticlesRange(
  buf: Float32Array,
  begin: number,
  end: number,
  dt: number,
  damping: number,
): void {
  for (let i = begin; i < end; i++) {
    const o = i * 4;
    const vx = (buf[o + 2] - buf[o] * 0.5 * dt) * damping;
    const vy = (buf[o + 3] - buf[o + 1] * 0.5 * dt) * damping;
    buf[o] += vx * dt;
    buf[o + 1] += vy * dt;
    buf[o + 2] = vx;
    buf[o + 3] = vy;
  }
}

// 2. 供 runTaskAsync 调用的异步聚合核函数
export function computeTotalEnergy(buf: Float32Array, count: number): number {
  let energy = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    energy += 0.5 * (buf[o + 2] * buf[o + 2] + buf[o + 3] * buf[o + 3]);
  }
  return energy;
}
```

### 2.2 在主线程组件中调度

```ts
import { GodotBehaviour, Node3D, gdclass, parallelFor, runTaskAsync } from "godottsx/godot";
import * as ParticleKernels from "./kernels/particle_kernels.aot";

@gdclass({ name: "SwarmController", base: "Node3D" })
export class SwarmController extends GodotBehaviour<Node3D> {
  private readonly count = 32000;
  private readonly buffer = new Float32Array(this.count * 4);

  _process(dt: number): void {
    // 同帧多核同步计算，调用返回时所有核心均已写入完毕
    parallelFor(ParticleKernels.stepParticlesRange, this.buffer, this.count, dt, 0.99);
  }

  async sampleEnergyAsync(): Promise<void> {
    // 后台线程异步计算（支持可选 { timeoutMs, signal } 控制），不阻塞当前渲染帧
    const total = await runTaskAsync(
      { timeoutMs: 3000 },
      ParticleKernels.computeTotalEnergy,
      this.buffer,
      this.count,
    );
    console.log("Total swarm kinetic energy:", total);
  }
}
```

---

## 3. 通用任务线程池：`WorkerPool.run`

当后台任务涉及动态对象、字符串或复杂业务逻辑时，将任务写成模块导出的纯函数（或使用 `defineWorkerTask` 包装），即可通过 `WorkerPool.run` 派发到后台虚拟机线程。

### 3.1 零拷贝传递大块二进制数据

1. **多读多写共享内存（`SharedArrayBuffer`）**：将 `SharedArrayBuffer` 上的 `TypedArray`（或 `Struct.allocate(n, { shared: true }).bytes`）直接作为参数传入，主线程与后台线程访问同一块物理内存，无需任何复制。
2. **独占所有权转移（`WorkerPool.transfer`）**：对于一次性交由子线程处理的普通 `ArrayBuffer` 或 `TypedArray`，用 `WorkerPool.transfer(view)` 包裹即可零拷贝移交底层内存所有权（移交后原线程视图长度变为 `0`）。

```ts
// scripts/workers/chunk_builder.ts
export function buildChunkData(
  sharedHeightMap: Float32Array,
  scratchBuffer: Float32Array,
  scale: number,
): { maxHeight: number; count: number } {
  let maxHeight = -Infinity;
  for (let i = 0; i < sharedHeightMap.length; i++) {
    const h = sharedHeightMap[i] * scale;
    scratchBuffer[i] = h;
    if (h > maxHeight) maxHeight = h;
  }
  return { maxHeight, count: sharedHeightMap.length };
}
```

```ts
// 主线程调用处（支持超时控制与 AbortController 取消）
import { WorkerPool } from "godottsx/godot";
import { buildChunkData } from "./workers/chunk_builder";

async function generateMapChunk(): Promise<void> {
  const sab = new SharedArrayBuffer(4096 * 4);
  const heightMap = new Float32Array(sab);
  const scratch = new Float32Array(4096);

  const abortCtrl = new AbortController();
  const result = await WorkerPool.run(
    { timeoutMs: 5000, signal: abortCtrl.signal },
    buildChunkData,
    heightMap,
    WorkerPool.transfer(scratch),
    2.5,
  );
  console.log("Chunk max height:", result.maxHeight);
}
```

> [!IMPORTANT]
> **线程安全边界**：Godot 场景树节点（`Node`）与引擎对象句柄仅允许在主线程直接操作。请勿将存活的 `Node` 引用直接作为参数传入 `WorkerPool.run`（SDK 会在入口主动抛出 `JSB_WORKER_GODOT_HANDLE_FORBIDDEN` 错误拦截）；正确做法是在后台线程计算纯数据或 `TypedArray`，待 `await` 返回主线程后再更新引擎节点。

---

上一篇：[性能优化、`defineStruct` 与 `ts2cpp` 原生编译](./06_performance_and_aot.md) ｜ 下一篇：[多平台打包、裁剪与热更新](./08_build_and_hotupdate.md)
