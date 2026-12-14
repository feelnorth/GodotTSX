# High-Performance & Multithreading Sample

**English** | [简体中文](./README.md)

This directory provides the **end-to-end runnable code template** accompanying the [GodotTSX Developer Documentation](../../doc/en/README.md) — specifically [Performance, `defineStruct` & `ts2cpp` AOT](../../doc/en/06_performance_and_aot.md) and [Multithreading & Zero-Copy Concurrency](../../doc/en/07_multithreading.md).

---

## Directory Layout

```text
sample-game/high-performance-patterns/
├── scripts/
│   ├── kernels/
│   │   └── physics_kernels.aot.ts   # Pure numeric native AOT module (// @godottsx-aot strict gate + private helper + parallelFor range kernel)
│   ├── workers/
│   │   └── worker_tasks.ts          # WorkerPool.run background VM task (with SharedArrayBuffer & zero-copy WorkerPool.transfer)
│   └── HighPerformanceShowcase.ts   # Node3D component showcasing `import * as` calls, zero-alloc Vector3 math & defineStruct cursors
├── README.en.md
└── README.md
```

---

## Reuse & One-Command Headless Verification

1. **Copy into Your Project**: Drop templates under `scripts/kernels/` and `scripts/workers/` directly into any Godot 4.6 project initialized via `godottsx init`.
2. **Automated Dual-Mode Verification**: Run the command below from the repository root to initialize an isolated Godot 4.6.2 project, pass `tsc --noEmit` (`strict: true`), and execute headless verification in both **incremental development mode** and **hardened commercial encrypted `.exe` mode** (verifying native C++ machine-code AOT compilation and multi-core execution):

```bash
npm run test:developer-guide-patterns
```
