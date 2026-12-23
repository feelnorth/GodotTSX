# GodotTSX 开发者文档

[English](./en/README.md) | **简体中文**

**GodotTSX** 是面向 **Godot 4.6+** 的商业级高性能 TypeScript 编程解决方案。基于 Godot 官方标准 `GDExtension` 接口构建，**无需修改或重新编译 Godot 编辑器与官方导出模板**，开箱即用。

返回仓库主页：[`README.zh-CN.md`](../README.zh-CN.md)（[English Home](../README.md)）

## v0.2.0 Developer Preview

当预览版在 [GitHub Releases](https://github.com/feelnorth/GodotTSX/releases) 可用时，请选择明确标为 **v0.2.0 Developer Preview** 的同一个版本条目，将 `godottsx-addon.zip`、`godottsx-toolchain.tar.gz`、所需运行时归档（Windows 及按需 Web）和 `SHA256SUMS.txt` 下载到独立目录，并在解压与复制前先校验 `SHA256SUMS.txt`。不要使用 `latest`，也不要混用不同版本的文件。本轮预览使用官方 Godot 4.6.2 在 Windows x86_64 上实测 V8 compact/speed、Windows 导出与 PCK 补丁，并离线核对 Web 静态单 WASM、H5、微信和抖音项目生成。`godottsx-runtime-all-platforms.tar.gz` 在本预览中只合并 Windows 与 Web。

Android、macOS、Linux、iOS、HarmonyOS、真实小游戏开发工具或真机、在线更新和远端 CI 不在本轮验收范围。独立工程在项目根执行 `node ./libs/godottsx/tools/godottsx-cli/godottsx-cli.cjs`（源码仓库可将整段 `node $cli` 前缀替换为 `npm run godottsx --`）。需要 C++20 AOT、绑定裁剪或其他原生平台时请改用完整源码仓库。完整安装和交付步骤从 [01. 安装与项目初始化](./zhcn/01_install.md) 开始。

---

## 编译与运行流水线概览

```mermaid
flowchart LR
    A["TypeScript 源码\n(scripts/*.ts / *.aot.ts)"] --> B["godottsx-cli 编译管线"]
    B --> C["开发调试态 (--watch)\n毫秒级增量编译 + SourceMap + 保状态 HMR"]
    B --> D["生产发布态 (export-* / hotupdate-build)\nVector/游标内联 + ts2cpp 原生机器码 + 无源码字节码加密"]
    C --> E["Godot 4.6+ 标准引擎\n(V8 / JSC / Web & 小游戏)"]
    D --> E
```

---

## 文档目录

| 阶段 | 章节 | 核心内容 |
| :--- | :--- | :--- |
| **入门** | [01. 安装与项目初始化](./zhcn/01_install.md) | 环境要求、`init` / `upgrade` 工程接入、生成目录说明与第三方 `npm` 依赖 |
| **入门** | [02. 快速开始（Hello World）](./zhcn/02_quickstart.md) | 创建第一个 `@gdclass` 组件、开启增量监听、挂载节点与 Inspector 可视化调参 |
| **基础** | [03. 组件声明、属性导出与信号](./zhcn/03_component_and_lifecycle.md) | `GodotBehaviour<T>` 生命周期、`@gdexport` 全类型导出、`@gdsignal` 与 `@gdtool` 编辑器扩展 |
| **基础** | [04. Godot API 互操作与生态](./zhcn/04_godot_interop.md) | 原生类与单例命名规则、数学值类型运算、`RefCounted` / `Node` 内存生命周期与 `npm` 库边界 |
| **调试** | [05. 断点调试与热重载（HMR）](./zhcn/05_debugging_and_hmr.md) | VS Code `F5` 启动/附加断点、`GodotTSX Studio` 编辑器面板、Android USB 联调与保状态 HMR |
| **进阶** | [06. 性能优化、`defineStruct` 与 `ts2cpp`](./zhcn/06_performance_and_aot.md) | 局部向量逃逸优化、`defineStruct` 连续内存 API、`ts2cpp` 纯数值编译边界 |
| **进阶** | [07. 多线程与零拷贝并发](./zhcn/07_multithreading.md) | `parallelFor` 同帧并行、`runTaskAsync` 异步计算、`WorkerPool` 多虚拟机池与线程安全规范 |
| **交付** | [08. 多平台打包、裁剪与热更新](./zhcn/08_build_and_hotupdate.md) | 独立构建与发布中心、桌面/Android/iOS/HarmonyOS NEXT、海外 WebGL2 H5（5 大容器）与国内 13 大小游戏/快游戏（`.rpk`）导出、包体贴图体检与双核热更 |
| **参考** | [09. 常见问题（FAQ）与 CLI 命令参考](./zhcn/09_faq_and_cli.md) | 高频疑难排障解答、引擎包与 PCK 资源包体积说明、`godottsx-cli` 全量参数速查表 |
| **深入** | [10. `TS2CPP v2` 业务类与跨模块机器码编译规范](./zhcn/10_ts2cpp_v2_gdclass_guide.md) | `@gdclass` 与跨文件辅助类自动直编 C++20 机器码语法边界、裸 `ptrcall` 槽与链接器地址洗牌、动态语法审计报告改写指南 |
| **参考** | [11. 性能对比](./zhcn/11_performance_comparison.md) | 与 GDScript、C# 等 Godot 脚本方案的同机交替计时实测、同库对照、25 个场景与每帧回调的耗时和比值、不可直接比较的项与复现命令 |

---

## 核心 SDK API 速查表

所有公开装饰器、运行时工具与 Godot 引擎类型均统一从 `"godottsx/godot"` 导入：

### 1. 组件与装饰器
- `GodotBehaviour<TNode>`：挂载脚本基类（提供强类型 `this.owner` 与 `emitSignal(name, ...args)`）
- `@gdclass({ name, base })`：声明挂载组件类名与宿主节点基类
- `@gdexport(typeOrConfig)`：暴露字段至 Godot Inspector（支持范围滑条、枚举、多行文本、文件与资源槽位）
- `@gdsignal(name, argSpecs?)`：声明自定义信号并注册至编辑器信号面板
- `@gdtool`：启用编辑器视口内实时运行与 `OnPropertyChanged(name, value)` 回调
- `@fast` / `@hotpath`：显式标记小游戏热更包的寄存器级字节码高速优化路径

### 2. 紧凑连续内存结构体（`defineStruct`）
- `defineStruct(schema)`：定义自然对齐结构体（支持 `"f32" | "f64" | "i32" | "u32" | "i16" | "u16" | "i8" | "u8"`）
- `Struct.allocate(count, { shared?: boolean })`：一次性分配紧凑连续内存（`shared: true` 使用 `SharedArrayBuffer`）
- `Struct.over(bufferOrView, count?, byteOffset?)`：在已有 `ArrayBuffer` / `TypedArray` 上零拷贝建立结构体视图
- `view.cursor(initialIndex?)`：创建可复用游标（局部不逃逸游标的 `c.bind(i)` 与字段读写在编译期零开销内联）
- `view.getField(i, field)` / `view.setField(i, field, val)` / `view.copyElement(dstIdx, srcView, srcIdx)`：随机读写与元素复制
- `packedArray.toSharedTypedArray()`：直接获取 Godot `Packed*Array` 底层 C++ 连续内存视图

### 3. 多线程与零拷贝并发
- `parallelFor(kernel, buf, count, ...args)`：基于 Godot `WorkerThreadPool` 同帧多核同步分片执行 `*.aot.ts` 核函数
- `runTaskAsync([options,] kernel, ...args)`：在后台工作线程异步执行 `*.aot.ts` 核函数并返回 `Promise`
- `WorkerPool.run([options,] fn, ...args)`：将导出任务函数派发至多虚拟机线程池（支持 `{ timeoutMs, signal }`）
- `WorkerPool.transfer(bufferOrView)`：零拷贝移交 `ArrayBuffer` / `TypedArray` 所有权至后台线程
- `WorkerPool.configure({ maxWorkers? })` / `WorkerPool.stats()` / `WorkerPool.isMultiThreaded()`：线程池配置与状态查询

### 4. 热更新（`HotUpdate`）
- `HotUpdate.beginBootAttempt()`：启动前登记槽位尝试计数（连续崩溃超阈值自动切回上一健康版本）
- `HotUpdate.checkAndUpdate(options)`：拉取清单、复用缓存 `vendor.jse`、校验下载 `logic.jse` / `.pck` 并原子切换槽位
- `HotUpdate.markBootHealthy()`：首屏稳定后标记当前槽位健康并清零失败计数
- `HotUpdate.rollback()` / `HotUpdate.getState()`：手动回退槽位与读取当前热更新状态快照

### 5. 编辑器扩展
- `GodotTsEditorPlugin` / `GodotTsInspectorPlugin` / `registerEditorPlugin(id, PluginClass)`：使用 TypeScript 扩展 Godot 编辑器菜单与自定义检查器

---

## 配套示例工程

- **[Squash the Creeps (3D) — Godot 官方 MIT 示例 1:1 TypeScript 移植](../sample-game/squash-the-creeps-3d/README.zh-CN.md)** — 零 `.gd` 胶水的完整 3D 动作游戏官方示例移植，覆盖物理碰撞、`@gdsignal`、`@gdcomp`、移动端虚拟摇杆与跳跃控制（`TouchControls.ts`）以及 GDScript / C# / TypeScript 三语同场对照——已完成 Windows / WebGL2 H5 / Android / 微信小游戏 / 抖音小游戏五端实机验证。
- **[高性能与多线程综合示例](../sample-game/high-performance-patterns/README.md)** — 包含 `*.aot.ts` 原生核函数、`import * as` 聚合调用、`defineStruct` 零 GC 游标、`parallelFor` 与 `WorkerPool.run` 完整可运行代码。
