<div align="center">

<img src="./doc/assets/logo.svg" alt="GodotTSX Logo" width="128" height="128" />

# GodotTSX

**面向 Godot 4.6+ 的高性能 TypeScript 商业级脚本运行时与工程化工具链**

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

[完整文档](./doc/README.md) · [快速开始](#-快速开始) · [官方 3D 示例](#-官方跨端-3d-示例squash-the-creeps-3d) · [核心架构](#️-核心架构) · [用法速览](#-核心用法速览) · [文档导航](#-文档导航)

</div>

---

## 项目简介

**GodotTSX** 是一套基于 Godot 官方标准 `GDExtension` 接口构建的高性能 TypeScript / JavaScript 游戏开发解决方案。**无需修改引擎源码、无需重新编译 Godot 编辑器或官方导出模板**，通过一条命令即可作为标准插件接入全新的或现有的 Godot 4.6 项目。

框架围绕独立游戏与中大型商业项目研发闭环设计，兼具 **TypeScript 的开发迭代效率**（全量 `.d.ts` 智能补全、VS Code `F5` 断点调试、模块级保状态热重载 HMR、第三方 `npm` 生态）与 **原生级运行性能**（静态类型 `ptrcall` / V8 Fast API 直通、局部向量逃逸标量化、`defineStruct` 连续内存视图、`ts2cpp` / `TS2CPP v2` 原生机器码静态编译、零拷贝多核并发），并内置无源码字节码加密、C++ 绑定按需裁剪、独立多平台构建发布中心与双槽防回滚热更新管线。

## 发行资产与版本兼容

从 [GitHub Releases](https://github.com/feelnorth/GodotTSX/releases) 选择对应正式发行条目（例如 `v0.1.1`），按需将轻量插件 `godottsx-addon.zip`（或面向 Godot Asset Library `忽略资产根目录` 机制打包的 `godottsx-assetlib.zip`）、独立工具链 `godottsx-toolchain.tar.gz`、所需平台运行时归档（Windows、macOS、Linux、Android、iOS、Web 或全平台合并包 `godottsx-runtime-all-platforms.tar.gz`）和 `SHA256SUMS.txt` 下载到独立的下载目录，在解压与复制前先按 `SHA256SUMS.txt` 校验所选归档，切勿混用不同版本的资产。

本地离线实机验收已在 Windows x86_64 环境下验证官方原版 Godot **4.6.2 / 4.7.2 / 4.8**（原生 GDExtension V8 运行库、编辑器插件与完整 3D 示例闭环）、V8 compact 与 speed 两档、Windows 独立导出与 PCK 补丁、Web 静态单 WASM 与 H5（对应 Godot 4.6.2）、微信和抖音项目生成。需要 C++20 AOT、绑定裁剪或自定义原生编译时，请使用完整源码仓库和对应宿主工具。

在独立工程根目录中，CLI 入口是 `node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs`。源码仓库可将整段 `node $cli` 命令前缀替换为 `npm run godottsx --`。完整双语安装、导出和排错步骤见 [`doc/README.md`](./doc/README.md) 与 [`doc/en/README.md`](./doc/en/README.md)。

### 核心特性

- **零引擎侵入与零配置启动** — 直接运行于官方原版 Godot 4.6.2 编辑器与导出模板；`godottsx_runtime` 自动完成脚本语言注册，无需在场景中手摆启动节点或挂载 Autoload。
- **全量强类型与原生组件化** — 自动生成覆盖 Godot 1,000+ 原生类、枚举、方法与信号的 `.d.ts` 声明；通过 `@gdclass`、`@gdexport`、`@gdsignal`、`@gdtool` 直接挂载节点并支持 Inspector 可视化调参。
- **高效断点调试与保状态 HMR** — 原生集成 Chrome DevTools Protocol（CDP），支持 VS Code 一键 `F5` 源码断点、编辑器内置调试台、Android USB 真机联调，以及修改保存后不丢状态的毫秒级热重载。
- **多层原生性能加速与 `TS2CPP v2` 机器码化** — 编译期自动消除局部 `Vector2` / `Vector3` 堆分配，提供 `defineStruct` 零 GC 连续内存游标；支持纯数值核函数（`*.aot.ts`）编译为 C++20 / Wasm SIMD，并支持将强类型 `@gdclass` 组件与跨文件辅助类直接编译为 C++20 机器码（含单包随机裸 `ptrcall` 槽与链接器 `/ORDER` 地址洗牌）。
- **零拷贝多核并发** — 提供基于 Godot `WorkerThreadPool` 的同帧数据并行 `parallelFor`、异步原生任务 `runTaskAsync`，以及支持 `SharedArrayBuffer` 与 `WorkerPool.transfer` 的多虚拟机线程池。
- **全平台商业级发布中心、跨端防泄漏导出插件与双核热更** — 内置左树右表单独立发布中心与全平台 `EditorExportPlugin`，覆盖 **Windows、macOS（Universal arm64+x64 JSC）、Linux x64（Steam Deck）、Android、iOS、华为 HarmonyOS NEXT（鸿蒙原生 `0 RUN_DYN_CODE`）**、**海外 WebGL2 轻游戏 H5 容器（自托管 CDN / Itch.io / Poki / Discord / Telegram，自带 Brotli `.wasm.br`/`.pck.br` + Gzip 流式解压、IndexedDB SHA-256 二次秒开缓存、移动端首屏触摸音频解锁与自适应 DPR 画布）** 及 **国内全部 13 大小游戏与硬件快游戏（`.rpk` 25 年正式证书签名）**，自带 4MB/30MB 包体红线与移动端 `ETC2/ASTC` 贴图防黑块体检及 `vendor.jse + logic.jse` 双核防回滚热更新。

### 环境要求

| 软件依赖 | 版本要求 | 说明 |
| :--- | :--- | :--- |
| **Godot Engine** | `4.6.2 – 4.8`（官方标准版） | 原生 GDExtension 已实机验证官方原版 Godot 4.6.2 / 4.7.2 / 4.8 Standard 与官方导出模板，无需 `.NET` 版或自编译引擎（Web/小游戏静态单 WASM 模板对应 Godot 4.6.2） |
| **Node.js** | `v20.0.0+` | 用于运行 TypeScript 类型检查、`godottsx-cli` 增量打包与构建管线 |
| **代码编辑器** | VS Code（推荐） | 开箱支持 `.d.ts` 智能提示与 `F5` CDP 源码级断点单步调试 |

---

## 🚀 快速开始

### 1. 一键接入 Godot 项目

#### 方式 A：Godot 编辑器内一键安装向导（推荐，类 HybridCLR 体验，免 clone 仓库）
1. 通过 Godot 编辑器 **AssetLib** 搜索安装 **GodotTSX - TypeScript Runtime & Studio**，或从同一个正式发行条目（例如 `v0.1.1`）把 `godottsx-addon.zip`（离线安装时同时下载 `godottsx-toolchain.tar.gz`、所需运行时归档和 `SHA256SUMS.txt`）下载到独立下载目录，校验 `SHA256SUMS.txt` 后，将 `addons/` 解压到任意 Godot 4.6.2–4.8 项目根目录；
2. 打开 Godot **项目设置 -> 插件** 启用 **GodotTSX Studio**，编辑器会自动弹出 **`GodotTSX 一键安装与环境向导 (Installer)`**（随时也可通过 **项目 -> 工具 -> GodotTSX: 一键安装与环境向导 (Installer)...** 打开）；插件界面会自动跟随 Godot 编辑器语言切换 **中文 / English**（也可在项目设置 `godottsx/editor/language` 中显式指定 `"auto"` / `"zh"` / `"en"`）；
3. 确认向导中的“发行版本标签”（如 `v0.1.1`，或保持 `latest` 获取最新正式版；离线环境需先按 [01. 安装与项目初始化](./doc/zhcn/01_install.md) 准备好 `%USERPROFILE%\.godottsx\cache\<releaseTag>\` 缓存与已解压或已缓存的 `godottsx-toolchain.tar.gz`）；
4. 点 **「一键安装所选平台并初始化项目」** 安装运行库、`.d.ts` / `tsconfig.json` / `.vscode/launch.json` 与可选示例脚本，再点 **「重启编辑器激活插件」** 即可开写。Web / 小游戏等导出运行库可按需安装。

#### 方式 B：命令行一键初始化
先按 [01. 安装与项目初始化](./doc/zhcn/01_install.md) 在独立下载目录校验所选归档，把 `godottsx-addon.zip` 与 `godottsx-toolchain.tar.gz` 解压到项目根目录，并将已校验的运行时归档与 `SHA256SUMS.txt` 放入 `%USERPROFILE%\.godottsx\cache\$releaseTag\`，然后在项目根目录运行：

```powershell
$project = "D:\Projects\Godot TSX Demo"
$releaseTag = "v0.1.1" # 替换为目标 GodotTSX 发行标签
Set-Location -LiteralPath $project
$cli = ".\libs\godottsx\tools\godottsx-cli\godottsx-cli.cjs"

# 将 $project 替换为包含 project.godot 的 Godot 项目根目录
node $cli install-runtime --project "$project" --platforms host --profile compact --version $releaseTag --with-starter

# 可选：随时运行环境体检
node $cli doctor --project "$project" --profile compact --version $releaseTag
```

源码仓库路线仍可在仓库根执行 `npm install`，并把整段命令前缀 `node $cli` 替换为 `npm run godottsx --`。不要只复制 DLL 或把 `latest` 与其他版本混用。

> 升级已有项目时，原生库、插件与独立工具链必须成套切换到同一版本。`install-runtime` 对已装同档运行库默认优先复用（`skipped: true`），`--version` 仅用于选择缓存/下载标签，离线环境不要使用 `--force`，独立包下的 `upgrade` 仅做脚本迁移与配置刷新、不会自动切换已安装的运行库。请先关闭编辑器、完整备份工程并按 [01. 安装与项目初始化 §5](./doc/zhcn/01_install.md#5-升级已有项目) 校验新包、移出旧插件/工具链与需切换的 `addons/godottsx_runtime/bin/windows` 及/或 `bin/web`（保留受管 Web 模板与归属记录，不要先误用 2.1 的 `--with-starter`），再重跑 `install-runtime`、`upgrade --dry-run`、`upgrade` 与 `doctor`。已发行的包与热更新补丁需用新版本重新导出/构建。

### 2. 编写第一个 TypeScript 组件

在 Godot 编辑器文件系统右键 **新建脚本（语言选择 `GodotTSX`）**，或通过命令行生成模板（加 `--dir scripts` 可生成到 `scripts/`；不加 `--dir` 时默认生成到 `scripts/ts/`）：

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

### 3. 开启增量监听并挂载运行

```powershell
node $cli bundle --project "$project" --sourcemap --watch
```

打开 Godot 编辑器，新建 3D 场景（根 `Node3D` 下放置子 `MeshInstance3D` 方块、位于 `(0, 1, 4)` 的静止同级 `Camera3D` 和 `DirectionalLight3D`），将 `res://scripts/HelloSpinner.ts` 仅挂载到子 **`MeshInstance3D`**（不要挂到根 `Node3D`，避免相机跟着方块一起旋转），把场景保存为 `res://scenes/main.tscn` 并设为主场景，在右侧 **Inspector** 调整 `rotateSpeed` 后按 **`F5`** 运行（或在 VS Code 中按 **`F5`** 启动断点调试）。完整步骤见 [02. 快速开始](./doc/zhcn/02_quickstart.md)。

---

## 🎮 官方跨端 3D 示例：Squash the Creeps (3D)

[`sample-game/squash-the-creeps-3d`](./sample-game/squash-the-creeps-3d/README.zh-CN.md) 是 Godot 官方 **"你的第一个 3D 游戏"（`Squash the Creeps`）**（`MIT` 协议）的 **1:1 强类型 TypeScript 完整移植版**，全程 **0 `.gd` 胶水脚本**，与 Godot 官方 GDScript / C# (.NET) 版本共用完全一致的场景与 3D 资产，支持直接开展 **GDScript vs C# vs GodotTSX** 三语写法与性能对照，并内置纯 Godot UI 绘制的移动端虚拟摇杆与跳跃按键（`TouchControls.ts`）。

### 五端实机全链路验证状态

| 目标平台 | 运行时后端 | 实测操控方式 | 实机验证状态 |
| :--- | :--- | :--- | :--- |
| **Windows (x64)** | 官方标准版 Godot 4.6.2 + V8 `13.6` | `WASD` / 方向键 + `空格` | 已实机验证（`npm run test:squash-the-creeps-3d` + 桌面端游玩，0 报错） |
| **WebGL2 浏览器 (H5)** | 浏览器宿主 JS + Wasm | `WASD` / 方向键 + `空格` + 鼠标/触控 | 已实机验证（Chromium WebGL2 实机游玩，0 报错） |
| **Android (ARM64 APK)** | 官方标准版 Godot 4.6.2 + V8 `13.6` | 屏幕虚拟摇杆 + `JUMP` 按钮 | 已实机验证（Android 模拟器安装 APK 实机游玩，0 报错） |
| **微信小游戏** | 微信 Wasm 分包 + Brotli | `WASD`/`空格` + 虚拟摇杆 + `JUMP` | 已实机验证（微信开发者工具键盘与多点触控实测通过，0 报错） |
| **抖音小游戏** | 抖音 Wasm 分包 + Brotli | 屏幕虚拟摇杆 + `JUMP`（PC 端支持 `tt.onKeyDown`） | 已实机验证（抖音开发者工具 V4.5.6 触控实测通过，0 报错） |

### 一键运行与多端导出命令

```bash
# 1. 初始化并编译官方 3D 示例，然后用 Godot 4.6.2+ 打开 sample-game/squash-the-creeps-3d/project.godot 按 F5 游玩
npm run godottsx -- init --project sample-game/squash-the-creeps-3d
npm run godottsx -- bundle --project sample-game/squash-the-creeps-3d --sourcemap

# 2. 官方 Godot 4.6.2 无头端到端玩法回归验证
npm run test:squash-the-creeps-3d

# 3. 一键导出 WebGL2 H5 / Android APK / 微信小游戏 / 抖音小游戏
npm run godottsx -- export-web-h5 --project sample-game/squash-the-creeps-3d --channel standard
npm run godottsx -- export-android --project sample-game/squash-the-creeps-3d --archs arm64
npm run godottsx -- export-minigame --project sample-game/squash-the-creeps-3d --platform wechat --orientation landscape
npm run godottsx -- export-minigame --project sample-game/squash-the-creeps-3d --platform douyin --orientation landscape
```

> 完整目录说明、三语言代码对照与 `stressMobBurst` 同屏压测开关说明见 [`sample-game/squash-the-creeps-3d/README.zh-CN.md`](./sample-game/squash-the-creeps-3d/README.zh-CN.md)。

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
        F["ts2cpp / TS2CPP v2 机器码编译 & 字节码 AEAD 加密 / 绑定裁剪"]
    end

    subgraph RUNTIME["GDExtension 原生运行时 (C++20)"]
        G["多平台脚本后端 (V8 13.6 / JavaScriptCore / 鸿蒙 JSVM / Web & 13 大小游戏)"]
        H["零装箱跨界桥接 (Typed ptrcall + V8 Fast API + 洗牌裸槽位 AOT)"]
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

## 🛠️ 编辑器工作台与构建发布中心

在 **项目设置 -> 插件** 中启用 `GodotTSX Studio` 后，支持底部停靠工作台与独立大窗 **`GodotTSX 构建与全平台发布中心`**（`项目 -> 工具 -> GodotTSX: 打开构建与全平台发布中心...`）：

```text
GodotTSX Studio (底部停靠栏 & 独立构建与全平台发布中心大窗)
├── TS 构建与监听
│   ├── 一键全量构建 / 保存自动单文件增量编译 (--watch)
│   └── 运行中模块级保状态热重载 (HMR) 开关
├── 源码与 CDP 调试
│   ├── 脚本行级红点断点管理
│   ├── ▶ 断点运行游戏 / 附加运行中进程 (9229)
│   └── 实时调用栈、this 实例属性与局部变量监视器 + 单步控制
└── 构建与全平台发布 (左树右表单 Build Profiles)
    ├── 左侧分类树：Windows / macOS / Linux / Android / iOS / HarmonyOS NEXT / 海外 WebGL2 H5 (5 大容器) / 国内 13 大小游戏与快游戏 (.rpk)
    ├── 多平台独立配置持久化 (.godottsx/export-profiles.json) 与 25 年期正式版 RPK 证书一键生成
    ├── 一键包体红线、GDPC .pck 大文件归因与移动端 ETC2/ASTC 贴图防黑块体检
    ├── 一键唤起微信/抖音/支付宝/快手开发者工具或鸿蒙 DevEco Studio 预览
    └── 可视化 Web Wasm 引擎模块裁剪 (res://godottsx.trim.json & custom.py)
```

### CLI 常用命令速查

| 命令 | 用途说明 |
| :--- | :--- |
| `npm run godottsx -- init --project <dir>` | 初始化 Godot 工程，自动部署插件、`.d.ts` 声明、防虚胖 Web 导出预设、`tsconfig.json` 与 VS Code `F5` 调试配置 |
| `npm run godottsx -- upgrade --project <dir>` | 预览或执行旧方法迁移并刷新受管配置与 SDK 声明（独立包离线换版需按 [01 §5](./doc/zhcn/01_install.md#5-升级已有项目) 配合重装运行库） |
| `npm run godottsx -- new-script --project <dir> --name <Cls>` | 快速生成带 `@gdclass` 装饰器的 TypeScript 组件脚本 |
| `npm run godottsx -- bundle --project <dir> --sourcemap --watch` | 开启毫秒级单文件增量编译与运行期保状态 HMR |
| `npm run godottsx -- export-windows --project <dir> --gdclass-aot --trim-bindings` | 一键导出加固版 Windows 发行包（含 `TS2CPP v2` 机器码、无源码字节码加密与 C++ 绑定按需裁剪） |
| `npm run godottsx -- export-macos --project <dir> --arch universal` | 导出 macOS Universal（`arm64` + `x86_64`）JavaScriptCore 桌面发行包 |
| `npm run godottsx -- export-linux --project <dir> --arch x86_64` | 导出 Linux x64 / Steam Deck 桌面发行包（`.so`） |
| `npm run godottsx -- export-android --project <dir> --archs arm64 --gdclass-aot` | 一键导出加固版 Android APK |
| `npm run godottsx -- prepare-ohos --project <dir> --bundle-name <id>` | 生成华为 HarmonyOS NEXT 鸿蒙原生工程（`0 RUN_DYN_CODE`，`libjsvm.so` jitless + `TS2CPP v2`） |
| `npm run godottsx -- export-web-h5 --project <dir> --channel <standard\|itch\|poki\|discord\|telegram>` | 导出零业务耦合海外 WebGL2 H5 流式压缩包（Brotli `.wasm.br`/`.pck.br` + Gzip 解压、严格 CSP、首屏音频解锁、自适应 DPR 与可选单文件 ZIP） |
| `npm run godottsx -- export-minigame --project <dir> --platform <id\|all>` | 导出国内 13 大小游戏或硬件快游戏（`.rpk`），支持 `--remote-url` 与 `--rpk-sign release` |
| `npm run godottsx -- audit-minigame --project <dir> --platform <id>` | 执行 4MB/30MB 包体配额校验、`.pck` 大文件解包归因与移动端贴图防黑块体检 |
| `npm run godottsx -- hotupdate-build --project <dir> --version <v>` | 构建 `vendor.jse + logic.jse` 双核加密热更新产物与离线符号表 |

---

## 🌍 平台与后端支持矩阵

| 目标平台 | 运行时后端 | 原生算力加速 (`ts2cpp` / `TS2CPP v2`) | 多线程支持 | 商业保护与交付形态 |
| :--- | :--- | :--- | :--- | :--- |
| **Windows (x64)** | V8 (`13.6`) | MSVC C++20 原生机器码（`/ORDER` 洗牌） | 多 Isolate + `WorkerThreadPool` | 无源码字节码 AEAD 加密 + Ed25519 + 绑定裁剪 |
| **macOS (Universal)** | 系统 `JavaScriptCore.framework` | 静态 C++20 AOT（`arm64` + `x86_64`） | 多 `JSContextGroup` + 原生线程池 | 云端发布 Universal `.dylib` + 全平台防泄漏导出插件 |
| **Linux (x64 / Steam Deck)** | 便携原生 `QuickJS-ng` | 原生 C++20 动态库 | 主线程 / 原生线程池 | 云端发布 `.so` + 全平台防泄漏导出插件 |
| **Android (arm64 / x64)** | V8 (`13.6`) | Clang NDK C++20 原生机器码 | 多 Isolate + `WorkerThreadPool` | 无源码字节码 AEAD 加密 + Ed25519 + 绑定裁剪 |
| **HarmonyOS NEXT** | 官方系统 `libjsvm.so` (`jitless`) | Clang OHOS NDK C++20 原生机器码 | 原生工作线程 | `0 RUN_DYN_CODE` AppGallery 严格合规 + Ed25519 `.pak` |
| **iOS** | 系统 JavaScriptCore | 静态 C++20 原生机器码（`W^X` 合规） | 多 `JSContextGroup` + 原生线程池 | 静态 AOT C++ + Xcode 集成套件 |
| **海外 WebGL2 (HTML5)** | 浏览器宿主 JS（自托管 CDN / Itch / Poki / Discord / Telegram） | WebAssembly SIMD | Wasm 区间调度 / 主线程平滑回退 | 严格 CSP 零 `eval`、Brotli/Gzip 流式解压、IndexedDB 二次秒开、首屏音频解锁与自适应 DPR |
| **国内 13 大小游戏与快游戏** | 微信 / 抖音 / QQ / 支付宝 / 淘宝 / 美团 / B 站 / 快手 / 华为 / OPPO / vivo / 小米 / 荣耀 | 平台 `WebAssembly` SIMD | Wasm 区间调度 / 主线程平滑回退 | 免 `eval` 双核 `.jse` 热更 + 25 年 RSA 签名 `.rpk` |

---

## 📚 文档导航

完整专题教程提供 **简体中文**（[`doc/README.md`](./doc/README.md)）与 **English**（[`doc/en/README.md`](./doc/en/README.md)）双语版本：

| 章节 | 内容概要 |
| :--- | :--- |
| **01. [安装与项目初始化](./doc/zhcn/01_install.md)** | 环境准备、`init` / `upgrade` 接入流程、生成工程目录说明与 `npm` 库引入 |
| **02. [快速开始（Hello World）](./doc/zhcn/02_quickstart.md)** | 创建脚本、开启增量监听、挂载节点与 Inspector 实时调参完整演练 |
| **03. [组件声明、属性导出与信号](./doc/zhcn/03_component_and_lifecycle.md)** | `@gdclass` 生命周期、`@gdexport` 全类型注解、`@gdsignal` 与 `@gdtool` 编辑器扩展 |
| **04. [Godot API 互操作与生态](./doc/zhcn/04_godot_interop.md)** | 类与单例命名映射、内置数学值类型、跨语言内存安全规则与第三方库边界 |
| **05. [断点调试与热重载（HMR）](./doc/zhcn/05_debugging_and_hmr.md)** | VS Code `F5` 启动/附加调试、编辑器内置调试器、Android 真机联调与保状态 HMR |
| **06. [性能优化、`defineStruct` 与 `ts2cpp`](./doc/zhcn/06_performance_and_aot.md)** | 零 GC 向量逃逸优化、`defineStruct` 连续内存视图、`ts2cpp` 语法边界 |
| **07. [多线程与零拷贝并发](./doc/zhcn/07_multithreading.md)** | `parallelFor`、`runTaskAsync` 与 `WorkerPool.run` 并发选型、零拷贝传输与取消控制 |
| **08. [多平台打包、裁剪与热更新](./doc/zhcn/08_build_and_hotupdate.md)** | 独立发布中心、桌面/移动/鸿蒙与 13 大小游戏/`.rpk` 导出、包体贴图体检与双核热更 |
| **09. [常见问题（FAQ）与 CLI 命令参考](./doc/zhcn/09_faq_and_cli.md)** | 高频疑难排障解答、引擎包与 PCK 资源包体积说明与 `godottsx-cli` 全子命令参数表 |
| **10. [`TS2CPP v2` 业务类与跨模块机器码编译规范](./doc/zhcn/10_ts2cpp_v2_gdclass_guide.md)** | `@gdclass` 与跨文件辅助类直编 C++20 语法边界、裸 `ptrcall` 槽与链接器洗牌、动态语法审计表 |
| **11. [性能对比](./doc/zhcn/11_performance_comparison.md)** | 与 GDScript、C# 等 Godot 脚本方案的同机实测、测试方法、不可直接比较的项与复现方法 |

### 配套示例工程

- **[Squash the Creeps (3D) — Godot 官方 MIT 示例 1:1 TypeScript 移植](./sample-game/squash-the-creeps-3d/README.zh-CN.md)** — 完整移植自 Godot 官方 `godot-demo-projects`（`MIT` 协议）的 3D 动作游戏示例，零 `.gd` 胶水脚本，完整演示 `@gdclass` / `@gdnode` / `@gdcomp` / `@gdsignal` / `asScript` 工程写法，内置移动端虚拟摇杆与跳跃按钮（`TouchControls.ts`）以及 `stressMobBurst` 三语对照压测开关——已完成 **Windows / WebGL2 H5 / Android / 微信小游戏 / 抖音小游戏** 五端实机验证。
- **[高性能与多线程综合实战范例](./sample-game/high-performance-patterns/README.md)** — 涵盖 `.aot.ts` 核函数、`import * as` 点号调用、`defineStruct` 游标、`parallelFor` 与 `WorkerPool` 的端到端可运行代码模板（可通过 `npm run test:developer-guide-patterns` 一键实机验证）。

---

## 🔬 源码构建

如果你需要自行从源码编译 GodotTSX 的 C++ 原生运行时：

```powershell
# 校验依赖补丁并从源码构建 Windows V8 原生运行时与回归门禁
npm run verify:godot-cpp-patch
npm run build:native-runtime-windows-release-v8
npm run test:developer-guide-patterns
```

---

## 📄 贡献指南、安全政策与开源许可证

- 欢迎提交 Issue 与 Pull Request，请参阅 [CONTRIBUTING.md](./CONTRIBUTING.md)。
- 安全漏洞私密披露流程请参阅 [SECURITY.md](./SECURITY.md)。
- 本项目基于 [MIT License](./LICENSE) 开源发布。
