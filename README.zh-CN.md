<div align="center">

<img src="./doc/assets/logo.svg" alt="GodotTSX Logo" width="128" height="128" />

# GodotTSX

**面向 Godot 4.6+ 的 TypeScript 运行时与构建工具链**

[![CI](https://github.com/feelnorth/GodotTSX/actions/workflows/ci.yml/badge.svg)](https://github.com/feelnorth/GodotTSX/actions/workflows/ci.yml)
[![Godot Engine](https://img.shields.io/badge/Godot-4.6%2B-478CBF?logo=godotengine&logoColor=white)](https://godotengine.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![V8 Engine](https://img.shields.io/badge/V8-13.6-4B8BF5?logo=v8&logoColor=white)](https://v8.dev/)
[![GDExtension](https://img.shields.io/badge/ABI-Standard%20GDExtension-2EA44F)](./doc/README.md)
[![Docs EN](https://img.shields.io/badge/Docs-English-2563EB)](./doc/en/README.md)
[![Documentation](https://img.shields.io/badge/文档-简体中文-brightgreen)](./doc/README.md)
[![GitHub](https://img.shields.io/badge/GitHub-GodotTSX-181717?logo=github)](https://github.com/feelnorth/GodotTSX)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](./LICENSE)

[English](./README.md) | **简体中文**

[完整文档](./doc/README.md) · [快速开始](#快速开始) · [3D 示例工程](#3d-示例工程squash-the-creeps-3d) · [架构概览](#架构概览) · [性能实测](#性能实测概览) · [基本用法](#基本用法) · [文档目录](#文档目录)

</div>

---

## 项目简介

**GodotTSX** 基于 Godot 官方公共 `GDExtension` 接口实现，用于在标准版 Godot 4.6+ 项目中使用 TypeScript / JavaScript 编写脚本。接入时不需要修改引擎源码，也不需要自行重新编译 Godot 编辑器或官方导出模板。

项目主要包含三部分：覆盖引擎 API 的 `.d.ts` 类型声明与 `@gdclass` 节点组件封装、基于 Chrome DevTools Protocol（CDP）的源码断点调试与热重载（HMR）工具，以及面向桌面、移动、Web H5 与小游戏平台的打包与热更新命令行工具（支持局部向量标量化、`defineStruct` 连续内存视图以及可选的 `ts2cpp` / `TS2CPP v2` C++20 静态编译）。

## 发行资产与版本兼容

从 [GitHub Releases](https://github.com/feelnorth/GodotTSX/releases) 选择对应正式发行条目（例如 `v0.1.2`），按需将编辑器插件 `godottsx-addon.zip`（或适配 Godot Asset Library 默认“忽略资产根目录”行为的 `godottsx-assetlib.zip`）、独立工具链 `godottsx-toolchain.tar.gz`、所需平台运行时归档（Windows、macOS、Linux、Android、iOS、Web 或合并包 `godottsx-runtime-all-platforms.tar.gz`）和 `SHA256SUMS.txt` 下载到独立的下载目录，在解压与复制前先按 `SHA256SUMS.txt` 校验所选归档，切勿混用不同版本的资产。

本地离线验收已在 Windows x86_64 环境下使用官方原版 Godot **4.6.2 / 4.7.2 / 4.8** 测试原生 GDExtension V8 运行库、编辑器插件与 3D 示例工程，并在 4.6.2 上测试了 V8 `compact` 与 `speed` 两档、Windows 独立导出与 PCK 补丁、Web 静态单 WASM 与 H5（对应 Godot 4.6.2）、微信和抖音工程生成。需要 C++20 AOT、绑定裁剪或自定义原生编译时，请使用完整源码仓库和对应宿主工具。

在独立工程根目录中，CLI 入口是 `node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs`。源码仓库可将整段 `node $cli` 命令前缀替换为 `npm run godottsx --`。完整安装、导出和排错步骤见 [`doc/README.md`](./doc/README.md) 与 [`doc/en/README.md`](./doc/en/README.md)。

### 功能概览

- **标准 GDExtension 接入** — 直接运行于官方原版 Godot 4.6.2–4.8 编辑器与导出模板；`godottsx_runtime` 自动注册 TypeScript 脚本语言，无需手动配置启动节点或 Autoload。
- **类型声明与节点组件** — 自动生成 Godot 原生类、枚举、方法与信号的 `.d.ts` 声明；通过 `@gdclass`、`@gdexport`、`@gdsignal`、`@gdtool` 挂载节点并在 Inspector 中编辑属性。
- **断点调试与热重载（HMR）** — V8 运行时内置 CDP 调试服务（默认端口 `9229`），支持 VS Code `F5` 源码断点、编辑器调试面板、Android USB 调试，以及保留节点运行状态的单文件增量热重载。
- **编译期优化与可选 C++20 AOT** — 编译期自动拆解未逃逸的局部 `Vector2` / `Vector3` 运算，提供 `defineStruct` 连续内存视图；支持将纯数值模块（`*.aot.ts`）或符合静态类型约束的 `@gdclass` 类（`--gdclass-aot`）编译为 C++20 / Wasm 代码。
- **多线程并发** — 提供基于 Godot `WorkerThreadPool` 的同帧分片 `parallelFor`、后台异步任务 `runTaskAsync`，以及支持 `SharedArrayBuffer` 与 `WorkerPool.transfer` 的多虚拟机线程池 `WorkerPool`。
- **多平台打包与热更新** — 内置编辑器构建配置窗口与 `EditorExportPlugin`，支持 **Windows、macOS（Universal arm64+x64 JSC）、Linux x64（Steam Deck）、Android、iOS、HarmonyOS NEXT（`libjsvm.so` jitless）**、**WebGL2 H5（Brotli/Gzip 流式解压与 IndexedDB 本地缓存）** 及 **13 个国内小游戏与快游戏（`.rpk`）平台**，提供包体配额与移动端 `ETC2/ASTC` 贴图检查、C++ 绑定按需裁剪（`--trim-bindings`）及 `vendor.jse + logic.jse` 双槽回滚热更新（`HotUpdate`）。

### 环境要求

| 软件依赖 | 版本要求 | 说明 |
| :--- | :--- | :--- |
| **Godot Engine** | `4.6.2 – 4.8`（官方标准版） | 已验证官方标准版 Godot 4.6.2 / 4.7.2 / 4.8 与官方导出模板，无需 `.NET` 版或自编译引擎（Web/小游戏静态单 WASM 模板对应 Godot 4.6.2） |
| **Node.js** | `v20.0.0+` | 运行 TypeScript 类型检查、`godottsx-cli` 增量打包与导出工具 |
| **代码编辑器** | VS Code（可选） | 支持 `.d.ts` 代码补全与 `F5` CDP 源码断点调试 |

---

## 快速开始

### 1. 初始化 Godot 项目

#### 方式 A：编辑器内安装向导（无需克隆源码仓库）
1. 在 Godot 编辑器 **AssetLib** 中搜索安装 **GodotTSX - TypeScript Runtime & Studio**，或从同一正式发行条目（例如 `v0.1.2`）下载 `godottsx-addon.zip`（离线安装需同时下载 `godottsx-toolchain.tar.gz`、所需运行时归档和 `SHA256SUMS.txt`），校验 `SHA256SUMS.txt` 后将 `addons/` 解压到 Godot 4.6.2–4.8 项目根目录；
2. 打开 Godot **项目设置 -> 插件** 启用 **GodotTSX Studio**，编辑器会弹出 **`GodotTSX 一键安装与环境向导 (Installer)`**（也可通过 **项目 -> 工具 -> GodotTSX: 一键安装与环境向导 (Installer)...** 打开）；插件界面默认跟随编辑器语言切换中英文（可在项目设置 `godottsx/editor/language` 中设为 `"auto"` / `"zh"` / `"en"`）；
3. 确认发行版本标签（如 `v0.1.2`，或保持 `latest` 获取最新正式版；离线环境需先按 [01. 安装与项目初始化](./doc/zhcn/01_install.md) 准备 `%USERPROFILE%\.godottsx\cache\<releaseTag>\` 缓存与工具链归档）；
4. 点击 **「一键安装所选平台并初始化项目」** 安装运行库、`.d.ts`、`tsconfig.json`、`.vscode/launch.json` 与可选示例脚本，随后点击 **「重启编辑器激活插件」**。Web / 小游戏等导出模块可按需安装。

#### 方式 B：命令行初始化
先按 [01. 安装与项目初始化](./doc/zhcn/01_install.md) 在独立下载目录校验所选归档，把 `godottsx-addon.zip` 与 `godottsx-toolchain.tar.gz` 解压到项目根目录，并将已校验的运行时归档与 `SHA256SUMS.txt` 放入 `%USERPROFILE%\.godottsx\cache\$releaseTag\`，然后在项目根目录运行：

```powershell
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.2" # 替换为目标 GodotTSX 发行标签
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

# 将 $project 替换为包含 project.godot 的 Godot 项目根目录
node $cli install-runtime --project "$project" --platforms host --profile compact --version $releaseTag --with-starter

# 可选：运行环境检查
node $cli doctor --project "$project" --profile compact --version $releaseTag
```

源码仓库路线可在仓库根执行 `npm install`，并把整段命令前缀 `node $cli` 替换为 `npm run godottsx --`。不要只复制单个 DLL 或把 `latest` 与其他版本混用。

> 升级已有项目时，原生库、插件与独立工具链必须成套切换到同一版本。`install-runtime` 对已装同档运行库默认复用（`skipped: true`），`--version` 仅用于选择缓存/下载标签，离线环境不要使用 `--force`，独立包下的 `upgrade` 仅执行脚本迁移与配置刷新、不会替换已安装的运行库。请先关闭编辑器、备份工程并按 [01. 安装与项目初始化 §5](./doc/zhcn/01_install.md#5-升级已有项目) 校验新包、移出旧插件/工具链与待切换的 `addons/godottsx_runtime/bin/windows` 及/或 `bin/web`（保留受管 Web 模板与归属记录，不要误传 `--with-starter`），再依次运行 `install-runtime`、`upgrade --dry-run`、`upgrade` 与 `doctor`。已导出的发布包与热更新补丁需用新版本重新生成。

### 2. 编写第一个 TypeScript 组件

在 Godot 编辑器文件系统右键 **新建脚本（语言选择 `GodotTSX`）**，或通过命令行生成模板（加 `--dir scripts` 生成到 `scripts/`；不加时默认生成到 `scripts/ts/`）：

```powershell
node $cli new-script --project "$project" --name HelloSpinner --base Node3D --dir scripts
```

编辑 `scripts/HelloSpinner.ts`：

```ts
import { GodotBehaviour, Node3D, Vector3, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "HelloSpinner", base: "Node3D" })
export class HelloSpinner extends GodotBehaviour<Node3D> {
  @gdexport({ type: "float", min: 0, max: 10, step: 0.1 })
  rotateSpeed = 1.5;

  @gdexport("string")
  greeting = "Hello from GodotTSX TypeScript!";

  _ready(): void {
    this.owner.position = new Vector3(0, 1, 0);
    console.log(this.greeting);
  }

  _process(delta: number): void {
    this.owner.rotateY(this.rotateSpeed * delta);
  }
}
```

### 3. 开启增量编译并挂载运行

```powershell
node $cli bundle --project "$project" --sourcemap --watch
```

打开 Godot 编辑器，新建 3D 场景（根 `Node3D` 下放置子 `MeshInstance3D` 方块、位于 `(0, 1, 4)` 的同级 `Camera3D` 和 `DirectionalLight3D`），将 `res://scripts/HelloSpinner.ts` 挂载到子 **`MeshInstance3D`** 上，保存为 `res://scenes/main.tscn` 并设为主场景，在 **Inspector** 中调整 `rotateSpeed` 后按 **`F5`** 运行（或在 VS Code 中按 **`F5`** 断点调试）。完整步骤见 [02. 快速开始](./doc/zhcn/02_quickstart.md)。

---

## 3D 示例工程：Squash the Creeps (3D)

[`sample-game/squash-the-creeps-3d`](./sample-game/squash-the-creeps-3d/README.zh-CN.md) 是 Godot 官方 3D 入门示例 `Squash the Creeps`（`MIT` 协议）的 1:1 TypeScript 移植版，不含 `.gd` 脚本，与官方 GDScript / C# 版本共用相同的场景与美术资源，另附带基于 Godot UI 控件绘制的移动端虚拟摇杆与跳跃按钮（`TouchControls.ts`）。

| 目标平台 | 运行时后端 | 输入方式 | 验证情况 |
| :--- | :--- | :--- | :--- |
| **Windows (x64)** | 官方 Godot 4.6.2 + V8 `13.6` | `WASD` / 方向键 + `空格` | `npm run test:squash-the-creeps-3d` 无头回归与桌面运行通过 |
| **WebGL2 浏览器 (H5)** | 浏览器宿主 JS + Wasm | `WASD` / 方向键 + `空格` + 鼠标/触控 | Chromium WebGL2 运行通过 |
| **Android (ARM64 APK)** | 官方 Godot 4.6.2 + V8 `13.6` | 虚拟摇杆 + `JUMP` 按钮 | Android 模拟器安装 APK 运行通过 |
| **微信小游戏** | 微信 Wasm 分包 + Brotli | `WASD`/`空格` + 虚拟摇杆 + `JUMP` | 微信开发者工具运行通过 |
| **抖音小游戏** | 抖音 Wasm 分包 + Brotli | 虚拟摇杆 + `JUMP`（PC 支持 `tt.onKeyDown`） | 抖音开发者工具 V4.5.6 运行通过 |

```bash
# 初始化、编译并运行无头玩法验证
npm run godottsx -- init --project sample-game/squash-the-creeps-3d
npm run godottsx -- bundle --project sample-game/squash-the-creeps-3d --sourcemap
npm run test:squash-the-creeps-3d
```

---

## 架构概览

GodotTSX 分为 TypeScript SDK 层、构建编译工具链层与原生 C++20 `GDExtension` 运行时层：

```mermaid
flowchart TD
    subgraph TS["脚本与 SDK 层 (TypeScript)"]
        A["节点组件 (@gdclass / @gdexport / @gdsignal)"]
        B["连续内存与并发 (defineStruct / parallelFor / WorkerPool)"]
        C["热更新与编辑器扩展 (HotUpdate / GodotTsEditorPlugin)"]
    end

    subgraph COMPILER["编译与打包工具链 (godottsx-cli)"]
        D["单文件增量打包 & HMR (esbuild + SourceMap)"]
        E["静态逃逸分析 (Vector2/3 标量化 + 结构体游标内联)"]
        F["ts2cpp / TS2CPP v2 C++20 编译、字节码加密与绑定裁剪"]
    end

    subgraph RUNTIME["GDExtension 原生运行时 (C++20)"]
        G["多平台脚本后端 (V8 13.6 / JavaScriptCore / 鸿蒙 JSVM / QuickJS-ng / Web Wasm)"]
        H["类型化绑定调用 (Typed ptrcall + V8 Fast API)"]
        I["多线程调度 (Multi-Isolate 池 + Godot WorkerThreadPool)"]
    end

    TS --> COMPILER --> RUNTIME --> GODOT["官方标准版 Godot 4.6+ 引擎"]
```

- 组件生命周期顺序：`@gdexport` 属性注入 → `_ready()` → `_process(dt)` / `_physics_process(dt)` / `_input(event)` → `_exit_tree()` → `_notification(NOTIFICATION_PREDELETE)`。
- Windows 和 Android 的 V8 新工程默认使用 `speed` 绑定配置；需要减小动态库体积时可在 `init` 或 `upgrade` 时指定 `--profile compact`。两种配置都仅按脚本实际声明的生命周期钩子注册每帧回调。

---

## 性能实测概览

以下摘要取自 [`doc/zhcn/11_performance_comparison.md`](./doc/zhcn/11_performance_comparison.md) 在同一台 Windows 主机（Intel Core i5-10400F，官方 Godot 4.6.2 `.NET` Windows release 导出模板，2026-12-29 `v0.1.2`）上执行的五组交替计时与 A/A 同库对照测量。GodotTSX 运行普通 V8 `speed` 模式（未启用 `ts2cpp` 或 `--gdclass-aot`）。

表中比值均为 **“GodotTSX 耗时 ÷ 对方耗时”**（**小于 `1.00` 表示 GodotTSX 耗时更短，大于 `1.00` 表示 GodotTSX 耗时更长**）：

| 测试组 / 典型场景 | GodotTSX ÷ GDScript | GodotTSX ÷ C# (.NET 8) | 说明 |
| :--- | :---: | :---: | :--- |
| **参考组 25 项几何平均（推荐写法）** | `0.360` | `0.541` | 18 项快于 GDScript，7 项慢于 GDScript（含 10 项原生数组 packed 场景，见注） |
| **非 packed 15 项几何平均（默认 / 推荐）** | `0.888` / `0.742` | `0.855` / `0.714` | 排除 10 项独立 packed 场景后的其余 15 个场景 |
| **`frame_mixed`（单帧综合混合逻辑，推荐）** | `0.440` | `0.616` | 512 常驻节点上的方法、属性、向量、信号与容器混合操作 |
| **`data_pipeline`（数据处理管线，推荐）** | `0.902` | `0.249` | Array、Dictionary、TypedArray 属性与数值/游标读写 |
| **`scene_churn`（批量节点创建入树与释放）** | `1.234` | `0.974` | 慢于零外部包装对象的 GDScript，与 C# 基本持平 |
| **`method_call` / `property_get_set`（单次调用）** | `0.555` / `0.264` | `1.857` / `1.949` | 快于 GDScript；比引擎内建直连的 C# 每次多约 8–18 ns 跨 GDExtension 开销 |
| **引擎 `Array` / `Dictionary` 跨界读写** | `1.172` / `1.191` | `0.176` / `0.224` | 略慢于同内存模型的 GDScript，快于 GodotSharp `Variant` 容器封送 |
| **`object_create_free` / `object_explicit_free`** | `1.415` / `2.146` | `1.080` / `0.752` | 空节点高频创建与同步释放受外部 VM 包装壳与弱句柄开销限制 |
| **每帧回调 6 格几何平均（1000 / 4000 节点）** | `1.090` | `1.755` | 4000 节点空 `_process` 为 `918.7 µs/帧`（GD `817.7 µs`，C# `707.2 µs`）；`signal_2arg` 为 `0.889–0.941× GD` |

> 注：在 10 个独立 packed 场景及 `frame_mixed`、`data_pipeline` 的 packed 子项中，C# 与 GodotTSX 推荐写法均使用各自语言的原生数组/游标（如 `T[]` / `List<T>` 与 `TypedArray` / `defineStruct`），而非跨边界调用引擎 `Packed*Array`；全部 25 个场景与每帧 6 格的完整单次耗时、五组最小–最大区间、GodotJS 对照基线、不可直接比较项说明及复现命令见 **[11. 性能对比](./doc/zhcn/11_performance_comparison.md)**。

---

## 基本用法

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

### 2. 连续内存结构体视图（`defineStruct`）

面向大量同构实体数据（弹幕、单位状态、帧同步快照等），可在单块 `ArrayBuffer` / `SharedArrayBuffer` 上建立定长结构体视图；未逃逸的局部游标在编译期自动内联为 `TypedArray` 下标读写：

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

### 3. 数值模块 `ts2cpp` 编译与 `import * as` 调用

```ts
// scripts/kernels/combat_math.ts
export function applyHits(hp: Float64Array, attack: number, armor: Float64Array): void {
  for (let i = 0; i < hp.length; i++) {
    const damage = (attack * 100) / (100 + Math.max(0, armor[i]));
    hp[i] -= Math.max(1, damage);
  }
}
```

```ts
// 业务脚本调用处
import * as CombatMath from "./kernels/combat_math";

CombatMath.applyHits(new Float64Array([100, 200]), 50, new Float64Array([20, 80]));
```

### 4. 多线程并行与后台虚拟机池

```ts
import { WorkerPool, parallelFor, runTaskAsync } from "godottsx/godot";
import * as PhysicsKernels from "./kernels/physics_kernels.aot";
import { buildChunkHeightMap } from "./workers/worker_tasks";

// 1) 同帧多核同步分片计算（原地更新 Float32Array）
parallelFor(PhysicsKernels.stepSwarmRange, stateBuffer, entityCount, dt, 0.98);

// 2) 跨帧原生工作线程异步计算
const totalEnergy = await runTaskAsync(PhysicsKernels.reduceKineticEnergy, stateBuffer, entityCount);

// 3) 后台多虚拟机任务（支持 SharedArrayBuffer 共享与 WorkerPool.transfer 转移所有权）
const report = await WorkerPool.run(
  { timeoutMs: 5000 },
  buildChunkHeightMap,
  sharedHeightView,
  WorkerPool.transfer(scratchBuffer),
  1.25,
);
```

### 5. 双槽回滚热更新（`HotUpdate`）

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

## 编辑器工作台与 CLI 命令

启用 `GodotTSX Studio` 插件后，可使用编辑器底部停靠面板以及独立构建窗口（`项目 -> 工具 -> GodotTSX: 打开构建与全平台发布中心...`）：

```text
GodotTSX Studio (底部停靠栏 & 独立构建配置窗口)
├── TS 构建与监听
│   ├── 全量构建 / 保存自动单文件增量编译 (--watch)
│   └── 运行中模块级热重载 (HMR) 开关
├── 源码与 CDP 调试
│   ├── 脚本行断点管理与 VS Code launch.json 生成
│   ├── 启动断点调试 / 附加运行中进程 (端口 9229)
│   └── 调用栈、实例属性与局部变量查看 + 单步控制
└── 构建与多平台导出 (按平台保存 Build Profiles)
    ├── 分类导航：Windows / macOS / Linux / Android / iOS / HarmonyOS NEXT / WebGL2 H5 (5 种容器) / 13 个小游戏与快游戏 (.rpk)
    ├── 平台配置持久化 (.godottsx/export-profiles.json) 与 25 年期 RPK X.509 签名证书生成
    ├── 包体配额检查、GDPC .pck 资源体积归因与移动端 ETC2/ASTC 贴图检查
    ├── 启动微信/抖音/支付宝/快手开发者工具或 DevEco Studio 预览
    └── Web Wasm 引擎模块裁剪配置 (res://godottsx.trim.json & custom.py)
```

### CLI 常用命令

| 命令 | 用途说明 |
| :--- | :--- |
| `npm run godottsx -- init --project <dir>` | 初始化 Godot 工程，写入插件、`.d.ts` 声明、Web 导出排除预设、`tsconfig.json` 与 VS Code `F5` 配置 |
| `npm run godottsx -- upgrade --project <dir>` | 预览或执行旧接口迁移并刷新受管配置与 SDK 声明（独立包离线换版需按 [01 §5](./doc/zhcn/01_install.md#5-升级已有项目) 重装运行库） |
| `npm run godottsx -- new-script --project <dir> --name <Cls>` | 生成带 `@gdclass` 装饰器的 TypeScript 组件脚本 |
| `npm run godottsx -- bundle --project <dir> --sourcemap --watch` | 开启单文件增量编译与运行期热重载（HMR） |
| `npm run godottsx -- export-windows --project <dir> --gdclass-aot --trim-bindings` | 导出 Windows 发布包（可选开启 `TS2CPP v2` C++20 编译、字节码加密与 C++ 绑定裁剪） |
| `npm run godottsx -- export-macos --project <dir> --arch universal` | 整理导出 macOS Universal（`arm64` + `x86_64`）JavaScriptCore 桌面包 |
| `npm run godottsx -- export-linux --project <dir> --arch x86_64` | 整理导出 Linux x64 / Steam Deck 桌面包（`.so`） |
| `npm run godottsx -- export-android --project <dir> --archs arm64 --gdclass-aot` | 导出 Android APK 发布包 |
| `npm run godottsx -- prepare-ohos --project <dir> --bundle-name <id>` | 生成 HarmonyOS NEXT 原生工程（`0 RUN_DYN_CODE`，`libjsvm.so` jitless + `TS2CPP v2`） |
| `npm run godottsx -- export-web-h5 --project <dir> --channel <standard\|itch\|poki\|discord\|telegram>` | 打包 WebGL2 H5 静态资源（Brotli/Gzip 流式解压、严格 CSP、首屏音频解锁、自适应 DPR 与可选 ZIP） |
| `npm run godottsx -- export-minigame --project <dir> --platform <id\|all>` | 导出 13 个小游戏或快游戏（`.rpk`）工程，支持 `--remote-url` 与 `--rpk-sign release` |
| `npm run godottsx -- audit-minigame --project <dir> --platform <id>` | 检查 4MB/30MB 包体配额、解包统计 `.pck` 大文件并排查移动端贴图格式问题 |
| `npm run godottsx -- hotupdate-build --project <dir> --version <v>` | 构建 `vendor.jse + logic.jse` 加密热更新补丁与离线符号表 |

---

## 平台与运行时后端矩阵

| 目标平台 | 脚本运行时后端 | 可选静态编译 (`ts2cpp` / `TS2CPP v2`) | 多线程能力 | 发布形态与保护 |
| :--- | :--- | :--- | :--- | :--- |
| **Windows (x64)** | V8 (`13.6`) | MSVC C++20 机器码 | 多 Isolate + `WorkerThreadPool` | AEAD 加密字节码 `.jse` + Ed25519 签名 + 绑定裁剪 |
| **macOS (Universal)** | 系统 `JavaScriptCore.framework` | 静态 C++20 AOT（`arm64` + `x86_64`） | 多 `JSContextGroup` + 原生线程池 | Universal `.dylib` + `EditorExportPlugin` |
| **Linux (x64 / Steam Deck)** | `QuickJS-ng` | 原生 C++20 动态库 | 主线程 / 原生线程池 | `.so` + `EditorExportPlugin` |
| **Android (arm64 / x64)** | V8 (`13.6`) | Clang NDK C++20 机器码 | 多 Isolate + `WorkerThreadPool` | AEAD 加密字节码 `.jse` + Ed25519 签名 + 绑定裁剪 |
| **HarmonyOS NEXT** | 系统 `libjsvm.so` (`jitless`) | Clang OHOS NDK C++20 机器码 | 原生工作线程 | `0 RUN_DYN_CODE` + Ed25519 `.pak` |
| **iOS** | 系统 JavaScriptCore | 静态 C++20 AOT（`W^X` 合规） | 多 `JSContextGroup` + 原生线程池 | `.xcframework` / 静态 AOT C++ + 加密脚本包 |
| **WebGL2 (HTML5)** | 浏览器宿主 JS + Wasm（Standard / Itch / Poki / Discord / Telegram） | WebAssembly SIMD | Wasm 区间调度 / 主线程回退 | 严格 CSP（无 `eval`）、Brotli/Gzip 解压、IndexedDB 缓存 |
| **13 个小游戏与快游戏** | 微信 / 抖音 / QQ / 支付宝 / 淘宝 / 美团 / B 站 / 快手 / 华为 / OPPO / vivo / 小米 / 荣耀 | 平台 `WebAssembly` SIMD | Wasm 区间调度 / 主线程回退 | 无 `eval` 双核 `.jse` 热更 + RSA 签名 `.rpk` |

---

## 文档目录

完整教程与参考文档提供 **简体中文**（[`doc/README.md`](./doc/README.md)）与 **English**（[`doc/en/README.md`](./doc/en/README.md)）版本：

| 章节 | 内容概要 |
| :--- | :--- |
| **01. [安装与项目初始化](./doc/zhcn/01_install.md)** | 环境准备、`init` / `upgrade` 接入流程、生成工程目录说明与 `npm` 库引入 |
| **02. [快速开始（Hello World）](./doc/zhcn/02_quickstart.md)** | 创建脚本、开启增量编译、挂载节点与 Inspector 调参 |
| **03. [组件声明、属性导出与信号](./doc/zhcn/03_component_and_lifecycle.md)** | `@gdclass` 生命周期、`@gdexport` 类型注解、`@gdsignal` 与 `@gdtool` 编辑器扩展 |
| **04. [Godot API 互操作与生态](./doc/zhcn/04_godot_interop.md)** | 类与单例命名映射、内置数学值类型、跨语言对象生命周期与第三方库边界 |
| **05. [断点调试与热重载（HMR）](./doc/zhcn/05_debugging_and_hmr.md)** | VS Code `F5` 启动/附加调试、编辑器内置调试面板、Android 联调与 HMR |
| **06. [性能优化、`defineStruct` 与 `ts2cpp`](./doc/zhcn/06_performance_and_aot.md)** | 局部向量逃逸标量化、`defineStruct` 连续内存视图、`ts2cpp` 语法边界 |
| **07. [多线程与零拷贝并发](./doc/zhcn/07_multithreading.md)** | `parallelFor`、`runTaskAsync` 与 `WorkerPool.run` 用法、零拷贝传输与取消控制 |
| **08. [多平台打包、裁剪与热更新](./doc/zhcn/08_build_and_hotupdate.md)** | 构建窗口、桌面/移动/鸿蒙与 13 个小游戏/`.rpk` 导出、包体贴图检查与热更 |
| **09. [常见问题（FAQ）与 CLI 命令参考](./doc/zhcn/09_faq_and_cli.md)** | 常见排障解答、Wasm 与 PCK 体积说明及 `godottsx-cli` 全子命令参数表 |
| **10. [`TS2CPP v2` 业务类与跨模块机器码编译规范](./doc/zhcn/10_ts2cpp_v2_gdclass_guide.md)** | `@gdclass` 与辅助模块静态编译语法边界、`ptrcall` 槽位与符号表处理、审计报告 |
| **11. [性能对比](./doc/zhcn/11_performance_comparison.md)** | 与 GDScript、C#、GodotJS 的同机交替计时实测、A/A 对照、不可直接比较项与复现命令 |

### 配套示例工程

- **[Dodge the Creeps (2D) — 零外部资产 2D 入门示例](./sample-game/dodge-the-creeps-2d/README.zh-CN.md)** — 使用内置 `Polygon2D`、`Area2D`、`RigidBody2D`、`CanvasLayer` HUD 编写的 2D 躲避玩法工程，包含键盘与触屏拖拽控制（可通过 `npm run test:dodge-the-creeps-2d` 执行无头回归）。
- **[Squash the Creeps (3D) — Godot 官方 MIT 示例 TypeScript 移植](./sample-game/squash-the-creeps-3d/README.zh-CN.md)** — 移植自 Godot 官方 `godot-demo-projects`（`MIT` 协议）的 3D 示例，演示 `@gdclass` / `@gdnode` / `@gdcomp` / `@gdsignal` / `asScript` 用法与移动端虚拟摇杆控制（`TouchControls.ts`）。
- **[性能与多线程示例](./sample-game/high-performance-patterns/README.md)** — 涵盖 `.aot.ts` 核函数、`import * as` 调用、`defineStruct` 游标、`parallelFor` 与 `WorkerPool` 的可运行代码模板（可通过 `npm run test:developer-guide-patterns` 验证）。

---

## 从源码构建

如需从源码编译 C++20 `GDExtension` 原生运行时：

```powershell
npm run verify:godot-cpp-patch
npm run build:native-runtime-windows-release-v8
npm run test:developer-guide-patterns
```

---

## 贡献、安全与许可证

- 提交 Issue 或 Pull Request 请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md)。
- 安全问题私密报告流程请参阅 [SECURITY.md](./SECURITY.md)。
- 本项目基于 [MIT License](./LICENSE) 开源。
