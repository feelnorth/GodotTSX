# 高性能与多线程综合示例（High-Performance Patterns Sample）

[English](./README.en.md) | **简体中文**

本目录是 [GodotTSX 开发者文档](../../doc/README.md)（重点对应 [性能优化、`defineStruct` 与 `ts2cpp`](../../doc/zhcn/06_performance_and_aot.md) 及 [多线程与零拷贝并发](../../doc/zhcn/07_multithreading.md)）配套的**端到端可运行代码模板**。

---

## 目录结构与功能说明

```text
sample-game/high-performance-patterns/
├── scripts/
│   ├── kernels/
│   │   └── physics_kernels.aot.ts   # 纯数值原生 AOT 模块（// @godottsx-aot 强校验 + 内部私有辅助函数 + parallelFor 区间核函数）
│   ├── workers/
│   │   └── worker_tasks.ts          # WorkerPool.run 后台虚拟机任务（配合 SharedArrayBuffer 与 WorkerPool.transfer 零拷贝移交）
│   └── HighPerformanceShowcase.ts   # 挂载于 Node3D 的综合组件（演示 import * as 点号调用、Vector3 零分配计算与 defineStruct 游标遍历）
└── README.md
```

---

## 快速复用与一键实机核验

1. **复制到你的游戏工程**：可将 `scripts/kernels/` 与 `scripts/workers/` 下的模板直接复制到任意通过 `godottsx init` 初始化的 Godot 4.6 项目中使用。
2. **自动化双模式实机验证**：在仓库根目录下运行以下命令，脚本会自动初始化临时 Godot 4.6.2 工程、执行 `tsc --noEmit`（`strict: true`）严格类型检查，并分别在 **开发增量模式** 与 **商业加固加密 `.exe` 模式**（验证导出函数编译为原生 C++ 机器码且多核并发开启）下无头运行核验：

```bash
npm run test:developer-guide-patterns
```
