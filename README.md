<div align="center">

# GodotTSX

**面向 Godot 4.6+ 的高性能 TypeScript 商业级脚本运行时与工程化工具链**

[![Godot Engine](https://img.shields.io/badge/Godot-4.6%2B-478CBF?logo=godotengine&logoColor=white)](https://godotengine.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![V8 Engine](https://img.shields.io/badge/V8-13.6-4B8BF5?logo=v8&logoColor=white)](https://v8.dev/)
[![GDExtension](https://img.shields.io/badge/ABI-Standard%20GDExtension-2EA44F)](./doc/README.md)
[![Documentation](https://img.shields.io/badge/文档-简体中文-brightgreen)](./doc/README.md)
[![GitHub](https://img.shields.io/badge/GitHub-GodotTSX-181717?logo=github)](https://github.com/feelnorth/GodotTSX)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[完整文档](./doc/README.md) · [快速开始](#-快速开始) · [核心架构](#️-核心架构) · [用法速览](#-核心用法速览) · [最佳实践](#-最佳实践) · [示例工程](./sample-game/high-performance-patterns/README.md)

</div>

---

## 项目简介

**GodotTSX** 是一套基于 Godot 官方标准 `GDExtension` 接口构建的高性能 TypeScript / JavaScript 游戏开发解决方案。**无需修改引擎源码、无需重新编译 Godot 编辑器或官方导出模板**，通过一条命令即可作为标准插件接入全新的或现有的 Godot 4.6 项目。

框架围绕独立游戏与中大型商业项目研发闭环设计，兼具 **TypeScript 的开发迭代效率**（全量 `.d.ts` 智能补全、VS Code `F5` 断点调试、模块级保状态热重载 HMR、第三方 `npm` 生态）与 **原生级运行性能**（静态类型 `ptrcall` / V8 Fast API 直通、局部向量逃逸标量化、`defineStruct` 连续内存视图、`ts2cpp` 原生机器码静态编译、零拷贝多核并发），并内置无源码字节码加密、C++ 绑定按需裁剪与双槽防回滚热更新管线。

### 核心特性

- **零引擎侵入与零配置启动** — 直接运行于官方原版 Godot 4.6.2 编辑器与导出模板；`godottsx_runtime` 自动完成脚本语言注册，无需在场景中手摆启动节点或挂载 Autoload。
- **全量强类型与原生组件化** — 自动生成覆盖 Godot 1,000+ 原生类、枚举、方法与信号的 `.d.ts` 声明；通过 `@gdclass`、`@gdexport`、`@gdsignal`、`@gdtool` 直接挂载节点并支持 Inspector 可视化调参。
- **高效断点调试与保状态 HMR** — 原生集成 Chrome DevTools Protocol（CDP），支持 VS Code 一键 `F5` 源码断点、编辑器内置调试台、Android USB 真机联调，以及修改保存后不丢状态的毫秒级热重载。
- **追平至反超 C# 的多层性能加速** — 编译期自动消除局部 `Vector2` / `Vector3` 堆分配，提供 `defineStruct` 零 GC 连续内存游标，并支持将纯数值 `.ts` 模块静态转译为 C++20 / Wasm SIMD 原生机器码（`ts2cpp` Auto-AOT）。
- **零拷贝多核并发** — 提供基于 Godot `WorkerThreadPool` 的同帧数据并行 `parallelFor`、异步原生任务 `runTaskAsync`，以及支持 `SharedArrayBuffer` 与 `WorkerPool.transfer` 的多虚拟机线程池。
- **商业级打包、裁剪与热更新** — 支持 AST 混淆 + 无源码字节码独立密钥加密、C++ 绑定 Tree-Shaking（动态库体积缩减超 `60%`），以及带 `vendor/logic` 分包与 A/B 自动回滚的 `HotUpdate` 热更新体系。

### 环境要求

| 软件依赖 | 版本要求 | 说明 |
| :--- | :--- | :--- |
| **Godot Engine** | `4.6.2+`（官方标准版） | 直接使用官网 Standard 版本与官方导出模板，无需 `.NET` 版或自编译引擎 |
| **Node.js** | `v20.0.0+` | 用于运行 TypeScript 类型检查、`godottsx-cli` 增量打包与构建管线 |
| **代码编辑器** | VS Code（推荐） | 开箱支持 `.d.ts` 智能提示与 `F5` CDP 源码级断点单步调试 |

---

## 🚀 快速开始

### 1. 一键接入 Godot 项目

在 GodotTSX 仓库根目录下运行 `init`，自动向你的 Godot 工程（含 `project.godot` 的目录）部署运行时插件、全量 `.d.ts` 类型声明、`tsconfig.json` 与 `.vscode/launch.json` 调试配置：

```bash
# 将 E:/my_godot_game 替换为你的 Godot 项目根目录
npm run godottsx -- init --project E:/my_godot_game
```

> 升级已有项目时，原生库和 SDK 必须使用同一版本。可先运行 `npm run godottsx -- upgrade --project E:/my_godot_game --dry-run` 预览脚本迁移，再去掉 `--dry-run` 执行升级。已发行的包需要用新版本重新打包或重新导出，热更新补丁也需要用新版本重新构建。

### 2. 编写第一个 TypeScript 组件

在 Godot 编辑器文件系统右键 **新建脚本（语言选择 `GodotTSX`）**，或通过命令行生成模板：

```bash
npm run godottsx -- new-script --project E:/my_godot_game --name HelloSpinner --base Node3D
```

编辑 `scripts/HelloSpinner.ts`：

```ts
import { GodotBehaviour, Node3D, Vector3, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "HelloSpinner", base: "Node3D" })
export class HelloSpinner extends GodotBehaviour<Node3D> {
  @gdexport({ type: "float", min: 0, max: 10, step: 0.1 })
  rotateSpeed = 1.8;

  @gdexport("string")
  welcomeText = "Hello from GodotTSX TypeScript!";

  _ready(): void {
    console.log(this.welcomeText);
    this.owner.position = new Vector3(0, 1, 0);
  }

  _process(delta: number): void {
    this.owner.rotateY(this.rotateSpeed * delta);
  }
}
```

### 3. 开启增量监听并挂载运行

```bash
npm run godottsx -- bundle --project E:/my_godot_game --sourcemap --watch
```

打开 Godot 编辑器，将 `res://scripts/HelloSpinner.ts` 拖入任意 `Node3D` / `MeshInstance3D` 的 **Script** 槽位，即可在右侧 **Inspector** 直接拖动 `rotateSpeed` 滑条并按 **`F5`** 运行（或在 VS Code 中按 **`F5`** 启动断点调试）。

---

## 🏗️ 核心架构

GodotTSX 采用 **三层解耦架构**（TypeScript SDK 层 / 编译与工程工具链层 / 原生 `GDExtension` 多后端运行时层）：

```mermaid
flowchart TD
    subgraph TS["业务与 SDK 层 (TypeScript)"]
        A["业务组件 (@gdclass / @gdexport / @gdsignal)"]
        B["紧凑内存与并发 (defineStruct / parallelFor / WorkerPool)"]
        C["热更新与编辑器扩展 (HotUpdate / GodotTsEditorPlugin)"]
    end

    subgraph COMPILER["编译与优化工具链 (godottsx-cli)"]
        D["毫秒级增量打包 & HMR (esbuild + SourceMap)"]
        E["静态逃逸分析 (Vector2/3 标量化 + 结构体游标内联)"]
        F["ts2cpp 原生静态编译 & 商业字节码加密 / 绑定裁剪"]
    end

    subgraph RUNTIME["GDExtension 原生运行时 (C++20)"]
        G["多平台脚本后端 (V8 13.6 / JavaScriptCore / Web & 小游戏宿主)"]
        H["零装箱跨界桥接 (Typed ptrcall + V8 Fast API + W^X AOT 映射)"]
        I["多核调度底座 (Multi-Isolate 池 + Godot WorkerThreadPool)"]
    end

    TS --> COMPILER --> RUNTIME --> GODOT["官方标准版 Godot 4.6+ 引擎 (零源码侵入)"]
```

### 组件运行期生命周期

```text
节点就绪：@gdexport 属性注入 → _ready()
运行期间：_process(dt) / _physics_process(dt) / _input(event)
节点退树：_exit_tree()    实例释放：_notification(NOTIFICATION_PREDELETE)
```

- Windows 和 Android 的 V8 新工程默认使用 `speed`。需要减小原生库体积时，可在 `init` 或 `upgrade` 时指定 `--profile compact`。两种配置都按脚本实际定义的钩子启用帧和物理帧处理。

---

## 💻 核心用法速览

### 1. 属性导出与自定义信号

```ts
import { GodotBehaviour, Node3D, gdclass, gdexport, gdsignal } from "godottsx/godot";

@gdclass({ name: "HealthActor", base: "Node3D" })
@gdsignal("healthChanged", ["current:int", "max:int"])
export class HealthActor extends GodotBehaviour<Node3D> {
  @gdexport({ type: "int", min: 1, max: 9999 })
  maxHp = 100;

  private currentHp = 100;

  _ready(): void {
    this.currentHp = this.maxHp;
  }

  takeDamage(amount: number): void {
    this.currentHp = Math.max(0, this.currentHp - amount);
    this.emitSignal("healthChanged", this.currentHp, this.maxHp);
  }
}
```

### 2. 紧凑连续内存结构体（`defineStruct`）

面向弹幕、RTS 单位、ECS 组件等万级同构数据场景，在单块 `ArrayBuffer` / `SharedArrayBuffer` 上建立强类型视图；局部游标在编译期自动内联为定型数组下标读写，**全程 0 GC**：

```ts
import { defineStruct } from "godottsx/godot";

export const BulletStruct = defineStruct({
  x: "f32",
  y: "f32",
  vx: "f32",
  vy: "f32",
  hp: "i32",
});

const bullets = BulletStruct.allocate(10000, { shared: true });

export function stepBullets(dt: number): void {
  const c = bullets.cursor(0);
  for (let i = 0; i < bullets.length; i++) {
    c.bind(i);
    if (c.hp <= 0) continue;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
  }
}
```

### 3. 纯数值模块 `ts2cpp` 原生编译与 `import * as` 调用

把一批实体的数据一次传入内核，让循环在同一次原生调用里完成。普通纯数值模块的每个导出函数具备循环或被用作 SDK 并行内核时，构建器会尝试自动晋升。

```ts
// scripts/kernels/combat_math.ts
export function applyHits(hp: Float64Array, attack: number, armor: Float64Array): void {
  for (let i = 0; i < hp.length; i++) {
    const damage = attack * 100 / (100 + Math.max(0, armor[i]));
    hp[i] -= Math.max(1, damage);
  }
}
```

```ts
// 业务脚本调用处
import * as CombatMath from "./kernels/combat_math";

CombatMath.applyHits(new Float64Array([100, 200]), 50, new Float64Array([20, 80]));
```

### 4. 多核数据并行与后台虚拟机线程池

```ts
import { WorkerPool, parallelFor, runTaskAsync } from "godottsx/godot";
import * as PhysicsKernels from "./kernels/physics_kernels.aot";
import { buildChunkHeightMap } from "./workers/worker_tasks";

// 1) 同帧多核同步分片计算（零拷贝原地更新 Float32Array）
parallelFor(PhysicsKernels.stepSwarmRange, stateBuffer, entityCount, dt, 0.98);

// 2) 跨帧原生异步重算（不阻塞主线程帧率）
const totalEnergy = await runTaskAsync(PhysicsKernels.reduceKineticEnergy, stateBuffer, entityCount);

// 3) 多 Isolate 后台任务（支持 SharedArrayBuffer 共享与 WorkerPool.transfer 零拷贝移交）
const report = await WorkerPool.run(
  { timeoutMs: 5000 },
  buildChunkHeightMap,
  sharedHeightView,
  WorkerPool.transfer(scratchBuffer),
  1.25,
);
```

### 5. 双槽防回滚热更新（`HotUpdate`）

```ts
import { HotUpdate } from "godottsx/godot";

HotUpdate.beginBootAttempt();
const status = await HotUpdate.checkAndUpdate({
  manifestUrl: "https://cdn.example.com/hotupdate/hotupdate.minigame.manifest.json",
  fetchJson: async (url) => (await fetch(url)).json(),
  fetchBytes: async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()),
});
HotUpdate.markBootHealthy();
```

---

## 🛠️ 编辑器与命令行工具链

### Godot 编辑器内置面板（`GodotTSX Studio`）

在 **项目设置 -> 插件** 中启用 `GodotTSX Studio` 后，编辑器底部停靠栏提供完整的可视化研发面板：

```text
GodotTSX Studio (Godot 编辑器底部停靠栏)
├── TS 构建与监听
│   ├── 一键全量构建 / 保存自动增量编译 (--watch)
│   └── 运行中模块级保状态热重载 (HMR) 开关
├── 源码与 CDP 调试
│   ├── 脚本行级红点断点管理
│   ├── ▶ 断点运行游戏 / 附加运行中进程 (9229)
│   └── 实时调用栈、this 实例属性与局部变量监视器 + 单步控制
└── 引擎裁剪与导出
    ├── 可视化生成 res://godottsx.trim.json 模块裁剪清单
    └── 全项目场景 (.tscn) / 资源 (.tres) / 脚本 (.ts) 引用冲突静态体检
```

### CLI 常用命令速查

| 命令 | 用途说明 |
| :--- | :--- |
| `npm run godottsx -- init --project <dir>` | 初始化 Godot 工程，注入插件、`.d.ts` 声明、TS 配置与 VS Code `F5` 调试配置 |
| `npm run godottsx -- upgrade --project <dir>` | 升级运行时与 SDK 并迁移旧方法，可用 `--dry-run` 预览 |
| `npm run godottsx -- new-script --project <dir> --name <Cls>` | 快速生成带 `@gdclass` 装饰器的 TypeScript 组件脚本 |
| `npm run godottsx -- bundle --project <dir> --sourcemap --watch` | 开启毫秒级单文件增量编译与运行期保状态 HMR |
| `npm run godottsx -- export-windows --project <dir> --trim-bindings` | 一键导出商业加密版 Windows 可执行包（含 `ts2cpp` AOT 与 C++ 绑定按需裁剪） |
| `npm run godottsx -- export-android --project <dir> --archs arm64` | 一键导出商业加密版 Android APK |
| `npm run godottsx -- hotupdate-build --project <dir> --version <v>` | 构建 `vendor.jse + logic.jse` 分包加密热更新产物与离线符号表 |
| `npm run godottsx -- symbolicate --sym <sym.json> --error <trap>` | 将线上热更异常码离线还原为原始 `.ts` 文件路径与行号 |

---

## 🌍 平台与后端支持矩阵

| 目标平台 | 运行时后端 | 原生算力加速 (`ts2cpp`) | 多线程支持 | 商业保护与交付形态 |
| :--- | :--- | :--- | :--- | :--- |
| **Windows (x64)** | V8 (`13.6`) | MSVC C++20 原生机器码 | 多 Isolate + `WorkerThreadPool` | 无源码字节码独立密钥加密 + 绑定裁剪 |
| **Android (arm64 / x64)** | V8 (`13.6`) | Clang NDK C++20 原生机器码 | 多 Isolate + `WorkerThreadPool` | 无源码字节码独立密钥加密 + 绑定裁剪 |
| **iOS / macOS** | 系统 JavaScriptCore | C++20 原生机器码 | 多 `JSContextGroup` + 原生线程池 | 加密脚本归档与 Xcode 集成套件 |
| **Web (HTML5)** | 浏览器宿主 JS | WebAssembly SIMD | Wasm 区间调度 / 主线程平滑回退 | 压缩合并归档 / 双核热更包 |
| **微信 / 抖音小游戏** | 小游戏宿主 JSVM | `WXWebAssembly` / `TTWebAssembly` SIMD | Wasm 区间调度 / 主线程平滑回退 | 免 `eval` 双核字节码热更包 (`.jse`) |

---

## 📁 仓库目录结构

```text
GodotTSX/
├── doc/                                  # 开发者开源使用文档与 API 手册
│   ├── README.md                         # 文档总导航与核心 API 速查表
│   └── zhcn/                             # 分章节中文专题指南 (01 ~ 09)
├── js-core/                              # TypeScript 核心 SDK 源码
│   ├── godot-decorators.ts               # @gdclass / @gdexport / @gdsignal / @gdtool / @fast
│   ├── struct-view.ts                    # defineStruct 连续内存结构体视图与零拷贝游标
│   ├── worker-runtime.ts                 # parallelFor / runTaskAsync / WorkerPool 并发运行时
│   ├── hot-update.ts                     # HotUpdate A/B 双槽防回滚热更新客户端
│   └── editor-plugin.ts                  # TypeScript 编辑器插件与自定义 Inspector 基类
├── native/
│   └── godottsx_runtime/                 # GDExtension C++20 原生运行时源码
│       ├── core/                         # 跨后端统一生命周期、对象注册表与加密归档加载器
│       ├── backends/v8/                  # V8 13.6 后端、CDP 调试器、Fast API 向量直通与多 Isolate 池
│       ├── backends/jsc/                 # Apple JavaScriptCore 后端
│       ├── backends/web/                 # Web / 微信 / 抖音小游戏 Typed ABI 后端
│       └── generated/                    # 自动生成的全量 Godot 静态类型 ptrcall 绑定
├── tools/
│   ├── godottsx-cli/                     # godottsx-cli 统一工程化命令行入口
│   ├── godottsx-aot/                     # ts2cpp 纯数值静态编译器 (C++20 / Wasm SIMD)
│   ├── godottsx-vector-scalarizer/       # Vector2/3 逃逸标量化与结构体游标内联优化器
│   ├── godottsx-hotupdate/               # 热更新分包编译器与离线符号还原器
│   └── godottsx-godot-plugin/            # GodotTSX Studio Godot 编辑器可视化插件
└── sample-game/
    └── high-performance-patterns/        # 高性能与多线程端到端可运行标准示例
```

---

## 💡 最佳实践

### 1. `ts2cpp` 原生静态编译模块组织
- 用普通 `.ts` 模块导出带循环的批量函数，或通过 `parallelFor`、`runTaskAsync` 调用内核。逐实体调用的短函数留在 V8。本项目的 `computeHitDamage` 实测 100 万次调用中位耗时为 V8 13 ms、AOT 276 ms。只有需要原生代码保护时，才对这类短函数使用 `.aot.ts` 或 `// @godottsx-aot` 显式标记。
- 显式纯函数模块支持顶层函数。Windows 和 Android V8 导出会将不支持的类、闭包或 Godot 节点操作所在模块回退到字节码，原因见项目的 `.godottsx/aot-audit-report.json`。

### 2. 高频帧循环（`_process` / `_physics_process`）与内存管理
- ✅ **推荐做法**：函数内部放心地使用 `this.owner.position` 与 `Vector3` 链式算子（编译器逃逸分析会自动将其拆解为栈标量零分配计算）；成千上万个同类实体数据优先使用 `defineStruct` 配合局部 `.cursor(0)` 遍历。
- ❌ **避免做法**：避免在 `_process` 每帧循环内新建成千上万个普通 `{ x, y }` 字面量对象推入动态数组。

### 3. 跨语言对象生命周期（`RefCounted` vs `Node`）
- ✅ **推荐做法**：`Resource`、`Material`、`FileAccess` 等 `RefCounted` 子类交由 GC 自动管理引用计数；挂入场景树的 `Node` 在需要销毁时显式调用 `node.queueFree()`。
- ❌ **避免做法**：不要假设未挂入场景树的裸 `new Node3D()` 会被 JS GC 自动销毁——不再使用的游离 `Node` 必须调用 `free()` 或 `queueFree()`。

### 4. 多线程安全边界
- ✅ **推荐做法**：每帧数组批处理用 `parallelFor` + `.aot.ts` 核函数；复杂后台逻辑用 `WorkerPool.run` 搭配 `SharedArrayBuffer` 或 `WorkerPool.transfer(typedArray)`，待 `await` 回到主线程后再批量更新节点。
- ❌ **避免做法**：不要将存活的 Godot `Node` 引用作为参数传给 `WorkerPool.run`（运行时会主动抛出 `JSB_WORKER_GODOT_HANDLE_FORBIDDEN` 拦截跨线程竞争）。

---

## 📚 文档导航

完整专题教程与 API 参考位于 [`doc/`](./doc/README.md) 目录：

| 章节 | 内容概要 |
| :--- | :--- |
| **01. [安装与项目初始化](./doc/zhcn/01_install.md)** | 环境准备、`init` / `upgrade` 接入流程、生成工程目录说明与 `npm` 库引入 |
| **02. [快速开始（Hello World）](./doc/zhcn/02_quickstart.md)** | 创建脚本、开启增量监听、挂载节点与 Inspector 实时调参完整演练 |
| **03. [组件声明、属性导出与信号](./doc/zhcn/03_component_and_lifecycle.md)** | `@gdclass` 生命周期、`@gdexport` 全类型注解、`@gdsignal` 与 `@gdtool` 编辑器扩展 |
| **04. [Godot API 互操作与生态](./doc/zhcn/04_godot_interop.md)** | 类与单例命名映射、内置数学值类型、跨语言内存安全规则与第三方库边界 |
| **05. [断点调试与热重载（HMR）](./doc/zhcn/05_debugging_and_hmr.md)** | VS Code `F5` 启动/附加调试、编辑器内置调试器、Android 真机联调与保状态 HMR |
| **06. [性能优化、`defineStruct` 与 `ts2cpp`](./doc/zhcn/06_performance_and_aot.md)** | 零 GC 向量逃逸优化、`defineStruct` 连续内存视图、`ts2cpp` 语法边界与实测基准参考 |
| **07. [多线程与零拷贝并发](./doc/zhcn/07_multithreading.md)** | `parallelFor`、`runTaskAsync` 与 `WorkerPool.run` 并发选型、零拷贝传输与取消控制 |
| **08. [多平台打包、裁剪与热更新](./doc/zhcn/08_build_and_hotupdate.md)** | 各端生产包导出、C++ 绑定按需裁剪、`HotUpdate` 接入代码与线上异常堆栈符号还原 |
| **09. [常见问题（FAQ）与 CLI 命令参考](./doc/zhcn/09_faq_and_cli.md)** | 高频疑难排障解答、常见错误码说明与 `godottsx-cli` 全子命令参数表 |

### 配套示例工程

- **[高性能与多线程综合实战范例](./sample-game/high-performance-patterns/README.md)** — 涵盖 `.aot.ts` 核函数、`import * as` 点号调用、`defineStruct` 游标、`parallelFor` 与 `WorkerPool` 的端到端可运行代码模板（可通过 `npm run test:developer-guide-patterns` 一键实机验证）。

---

## 🔬 源码构建与研发档案

如果你需要自行从源码编译 GodotTSX C++ 原生运行时或查阅底层架构审计档案，请参阅仓库工程记录：

- 运行时研发状态与阶段边界：[docs/project/windows-v8-runtime-status.md](./docs/project/windows-v8-runtime-status.md)
- 跨语言对象生命周期架构设计：[docs/project/windows-v8-object-lifecycle-architecture.md](./docs/project/windows-v8-object-lifecycle-architecture.md)
- 基准性能准入规范：[docs/project/windows-v8-performance-acceptance.md](./docs/project/windows-v8-performance-acceptance.md)
- 工程开发与测试门禁索引：[docs/SKILL.md](./docs/SKILL.md)

```powershell
# 校验依赖补丁并从源码构建 Windows V8 原生运行时与回归门禁
npm run verify:godot-cpp-patch
npm run build:native-runtime-windows-release-v8
npm run test:developer-guide-patterns
```

---

## 📄 开源许可证

本项目基于 [MIT License](./LICENSE) 开源发布。

