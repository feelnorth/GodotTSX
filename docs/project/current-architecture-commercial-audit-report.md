# 当前 Godot TS Commercial Core 架构审计报告

审计日期：2026-06-30

## 审计结论

当前仓库具备多端运行基础，但还不能作为新 Godot 商业项目的最终 TypeScript 框架使用。历史篮球样例、typed binding、小游戏 WebGL direct、编辑器脚本挂载和原生 JS runtime 是可复用资产；真正缺口是 GodotJS/Puerts 级别的通用对象模型、生成式 API、同构小游戏 ABI 和证据驱动性能报告。

## 当前可保留基础

- `native/jsbradge_runtime/` 已形成 core、godot、backends、generated 的分层基础。
- QuickJS-ng、V8、JavaScriptCore 后端源码接口存在，Windows 和 Android 的 V8 目标证据曾被采集。
- `tools/generate-godot-typed-bindings/` 已能读取 Godot API fixture 和 exposure 配置生成 typed binding。
- `mini-game-host/shared-sdk/`、`wechat-host/`、`douyin-host/` 已具备 Godot Web/WASM typed ABI 和平台 SDK 结构。
- `godot-js-bridge-demo/` 已具备 `.ts` 脚本资源、编辑器插件、导出配置和篮球样例工程。

## 当前缺口

### 1. TS 还不能自然构造 Godot native object

目标写法是：

```ts
const node = new Node3D();
const body = new RigidBody3D();
```

当前生成式 facade 仍需要继续改造 runtime context、constructor、native handle、finalizer 和 d.ts 输出。没有这个能力时，开发者无法按 GodotJS/Puerts 类似体验写普通游戏逻辑。

### 2. native object lifecycle 还没有完整门禁

对象 store 已有基础，但还需要统一 class id、generation、ownership、RefCounted、ObjectDB invalidation、`free()`、`queueFree()` 和 disposed error。没有这些门禁时，JS wrapper 可能访问已释放对象或错误释放 Godot 拥有的对象。

### 3. generated Godot API 覆盖仍是起步集合

当前 exposure 已包含 `Object`、`Node`、`Node3D`、`RigidBody3D`、`Resource`、`PackedScene`、`ResourceLoader` 等基础类，但还没有证明足以支撑新项目常见业务。后续必须由 coverage report 说明已支持类、未支持类和原因。

### 4. 小游戏平台 typed object model 还需要统一

微信、抖音必须共享同一份 generated typed object model manifest。adapter 不应写任何具体游戏对象名、场景名或业务 method id。

### 5. 篮球样例只能作为 sample

篮球样例可以继续作为回归样例，但它不能定义 runtime 架构。样例业务应位于 TypeScript 项目中，通过 generated Godot API 操作节点、刚体、资源、信号和输入。

### 6. PAPI 只能降级为 legacy/debug

仓库仍保留 PAPI 相关文件和历史测试。后续执行中必须把 PAPI 从默认发布主路径、默认样例和性能声明中移出；如果保留，只能作为 legacy/debug 兼容层。

### 7. 性能报告必须回到真实对比

GodotJS 可以作为同引擎对比对象。没有真实同机样本时，只能记录内部趋势，不能对外宣称快于 GodotJS。

## 对标差距

| 维度 | 当前状态 | 目标 |
| --- | --- | --- |
| Godot class 暴露 | 已有 typed binding 基础 | TS 可直接 import class 并 `new` |
| 对象生命周期 | 有 handle/store 基础 | generation、ownership、GC/finalizer、失效保护完整 |
| API 生成 | exposure 起步集合 | method/property/signal/singleton/d.ts/coverage 统一生成 |
| 小游戏平台 | WebGL direct 和 typed ABI 基础存在 | 微信/抖音共享同一 typed object model |
| 样例业务 | 篮球样例可运行 | 样例完全通过通用 Godot API |
| 性能 | 有 fixture 和历史报告 | GodotJS 同机真实样本对比 |

## 后续执行

后续按 `docs/superpowers/plans/2026-06-30-godot-ts-commercial-core.md` 依次执行。任何阶段都只能以对应测试命令、生成报告和人工验收文档作为证据，不能使用历史样例结论替代当前架构证据。
