# Multithreading & Zero-Copy Concurrency

**English** | [简体中文](../zhcn/07_multithreading.md)

GodotTSX provides two complementary multithreading APIs tailored to different workloads. Both utilize all CPU cores natively on Windows / Android (V8) and iOS / macOS (JavaScriptCore), and fall back gracefully to single-threaded execution on restricted hosts without changing a single line of gameplay code.

---

## 1. Concurrency Model Selection

| API | Ideal Workload | Execution Model | Memory Transport |
| :--- | :--- | :--- | :--- |
| **`parallelFor(kernel, buf, count, ...args)`** | Large per-frame array / particle / steering iterations that must finish within the current frame (paired with `*.aot.ts` kernels) | Executes in-place on the main thread below 32,768 elements; fans out multi-shard ranges across Godot's `WorkerThreadPool` at or above threshold | Zero-copy in-place reads/writes on the `TypedArray` |
| **`runTaskAsync([opts,] kernel, ...args)`** | Multi-millisecond numeric workloads (full-map pathfinding, physics precomputation) that should not block render frames | Runs asynchronously on native worker threads and resolves a `Promise` on the main thread | Pins `TypedArray` backing memory directly, **0 copies** |
| **`WorkerPool.run([opts,] fn, ...args)`** | Background tasks involving dynamic JS objects, JSON parsing, string processing, or third-party `npm` libraries | Pool of isolated background JS VMs (Multi-Isolate / Multi-ContextGroup) | Shared via `SharedArrayBuffer`, or ownership moved via `WorkerPool.transfer()` |

### `WorkerPool` Utility Methods
- `WorkerPool.transfer(bufferOrView)`: Marks an `ArrayBuffer` or `TypedArray` argument for zero-copy ownership transfer.
- `WorkerPool.configure({ maxWorkers? })`: Adjusts the maximum worker VM count and returns pool statistics.
- `WorkerPool.stats()`: Returns `{ multiThreaded, maxWorkers, activeWorkers, completedTasks, mainOsThreadId }`.
- `WorkerPool.isMultiThreaded()`: Returns whether true multi-core worker VMs are active on the current host.

---

## 2. Data Parallelism: `parallelFor` & `runTaskAsync`

Paired with [freestanding AOT kernels](./06_performance_and_aot.md), arrays are automatically partitioned into `[begin, end)` index slices across CPU cores.

### 2.1 Writing Range & Async Kernels (`particle_kernels.aot.ts`)

Range kernels follow the signature `(buffer, begin, end, ...readonlyScalars)` where each worker updates only `[begin, end)`:

```ts
// @godottsx-aot

// 1. Range kernel for parallelFor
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

// 2. Async reduction kernel for runTaskAsync
export function computeTotalEnergy(buf: Float32Array, count: number): number {
  let energy = 0;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    energy += 0.5 * (buf[o + 2] * buf[o + 2] + buf[o + 3] * buf[o + 3]);
  }
  return energy;
}
```

### 2.2 Dispatching from a Main-Thread Component

```ts
import { GodotBehaviour, Node3D, gdclass, parallelFor, runTaskAsync } from "godottsx/godot";
import * as ParticleKernels from "./kernels/particle_kernels.aot";

@gdclass({ name: "SwarmController", base: "Node3D" })
export class SwarmController extends GodotBehaviour<Node3D> {
  private readonly count = 32000;
  private readonly buffer = new Float32Array(this.count * 4);

  _process(dt: number): void {
    // Synchronous multi-core step: all shards have finished writing when parallelFor returns
    parallelFor(ParticleKernels.stepParticlesRange, this.buffer, this.count, dt, 0.99);
  }

  async sampleEnergyAsync(): Promise<void> {
    // Non-blocking background computation (supports optional { timeoutMs, signal })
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

## 3. General Worker VM Pool: `WorkerPool.run`

For background tasks using dynamic JS data structures, export a pure function from a module (or wrap with `defineWorkerTask`) and dispatch via `WorkerPool.run`.

### 3.1 Zero-Copy Binary Buffer Transport

1. **Shared Memory (`SharedArrayBuffer`)**: Pass a `TypedArray` backed by `SharedArrayBuffer` (or `Struct.allocate(n, { shared: true }).bytes`) so main and worker threads access the exact same physical memory.
2. **Ownership Transfer (`WorkerPool.transfer`)**: Wrap a standard `ArrayBuffer` or `TypedArray` in `WorkerPool.transfer(view)` to move ownership to the worker thread in O(1) time without copying (detaching the sender's view to length `0`).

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
// Main-thread caller with timeout & AbortController support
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
> **Thread-Safety Boundary**: Godot scene-tree nodes (`Node`) and engine object wrappers must only be mutated on the main thread. Passing a live `Node` handle into `WorkerPool.run` throws `JSB_WORKER_GODOT_HANDLE_FORBIDDEN` immediately. Compute pure data or `TypedArray` buffers on worker threads, then apply node updates on the main thread after `await`.

---

Previous: [Performance, `defineStruct` & `ts2cpp` AOT](./06_performance_and_aot.md) ｜ Next: [Multi-Platform Packaging, Trimming & Hot-Update](./08_build_and_hotupdate.md)
