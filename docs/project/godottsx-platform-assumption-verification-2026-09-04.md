# GodotTSX 平台假设只读核验

**日期：** 2026-09-04  
**活动平台：** Windows V8  
**用途：** 只读闭合微信、抖音、小游戏 WASM 路线与 Android V8 Fast API 的架构前提；不构建、不运行、不验收任何冻结平台。

## 0. 结论先行

| 问题 | 结论 | 证据状态 |
| --- | --- | --- |
| 微信小游戏使用什么 JS 引擎 | iOS JavaScriptCore；Android V8；开发工具 NW.js | **实测（微信官方文档只读）** |
| 抖音小游戏使用什么 JS 引擎 | iOS JavaScriptCore；Android V8；开发工具 Electron | **实测（抖音官方文档只读）** |
| 两家客户端是否承诺 JIT | 已核对的官方运行环境页均未给出 JIT 开关或可用性承诺 | **实测（文档内容）；JIT 状态仍未验证** |
| 小游戏是否为 WASM-Godot 路线 | 平台 JS VM 加载 Godot/WASM；本项目冻结输入使用 `web-wasm-typed-abi` 与 `godottsx_runtime.wasm` | **实测（官方文档 + 本地源码/清单）** |
| 小游戏能否命中 GodotTSX V8 Fast API | 不能；小游戏路线不嵌入 GodotTSX V8 C++ backend。若硬换算为 hit rate 是 0%，更准确说法是“不适用” | **由已核实路由推导** |
| Android V8 Fast API 是否可用 | V8 13.6 的头文件、arm64/x64 静态库和构建路径齐全，只证明可编译/链接；真机 JIT 与实际命中未知 | **静态能力实测；运行时为未验证假设** |

这组结论修正了一个类别错误：小游戏宿主即使在 Android 使用 V8，也不是本项目安装 `v8::CFunction` 的那个 embedder isolate。宿主 JIT 可以优化 JS 胶水或 generated JS 纯函数，却不能让 WASM-Godot 路线命中 GodotTSX native V8 Fast API。

## 1. 微信小游戏

### 1.1 JS 引擎与 JIT

**实测（权威文档）：** 微信官方《小游戏的运行环境》列出：

- iOS 微信客户端：JavaScriptCore；
- Android 微信客户端：V8；
- 微信开发者工具：NW.js；
- 最终表现以客户端为准，开发工具只用于调试。

来源：[微信小游戏运行环境](https://developers.weixin.qq.com/minigame/dev/guide/runtime/env.html)。

**未验证假设：** 该页没有说明客户端是否启用 JIT、何时降级或优化层级配置。不能从“Android 使用 V8”继续推出“TurboFan 一定可用”，也不能把开发工具行为外推真机。

### 1.2 WASM-Godot 路线

**实测（权威文档）：** 微信官方通用引擎适配原理说明，工具链把 C/C++ 编译成 WebAssembly，由生成的 JS 胶水在小游戏 JavaScript 环境中加载、实例化 WASM 并管理内存/调用；Adapter 负责浏览器 API 与小游戏 API 差异。

来源：[微信小游戏通用引擎适配技术原理](https://developers.weixin.qq.com/minigame/dev/guide/game-engine/common-adaptation/Design/TechPrinciple.html)。

**实测（本项目源码）：** 冻结输入 `wechat-host/wechat-godot-adapter.js` 安装 `WebAssembly`/`WXWebAssembly` bridge，并通过 `__godottsxInstantiateWasm` 加载 Godot WASM；`mini-game-host/shared-sdk/commercial-manifest.js` 将 dispatcher 固定为 `web-wasm-typed-abi`。这证明本项目既定微信交付路径是“平台 JS VM + Godot/WASM”，不是把 Windows/Android V8 Runtime 编译进客户端。

**边界：** 这里只核实路由，不恢复微信构建或验收，也不把历史产物视为当前可发布结论。

## 2. 抖音小游戏

### 2.1 JS 引擎与 JIT

**实测（权威文档）：** 抖音官方《运行环境》列出：

- iOS 客户端：JavaScriptCore；
- Android 客户端：V8；
- 开发者工具：Electron；
- 发布前应以多平台真机为准。

来源：[抖音小游戏运行环境](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/framework/runtime/env)。

**未验证假设：** 该页没有承诺客户端 JIT 配置或 V8 优化层级；不能从引擎名称外推 Fast API 命中。

### 2.2 WASM 与 Godot 路线

**实测（权威文档）：** `TTWebAssembly` 从基础库 3.7.0.0 起可在 JS/Worker 线程加载包内 `.wasm.br`，并提供与 JS 共享的 `Memory`。这证明平台存在 WASM 执行与共享内存能力，但不证明 GodotTSX 批量 API 已经零拷贝。

来源：[抖音 TTWebAssembly](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/framework/basic-function/web-assembly)。

**实测（权威文档）：** 抖音 Godot 接入以移动端 Web 为基准，当前列出 Godot 4.5，并明确“小游戏暂不支持 GDExtension”。

来源：[抖音 Godot 接入指引](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/game-engine/godot/godot-engine-integration-guide)。

**实测（本项目源码）：** 冻结的抖音清单同样使用 `web-wasm-typed-abi`，历史打包/验收脚本要求 `godot/godottsx_runtime.wasm` side module。

**由实测推导：** “官方当前不支持 GDExtension”与“本项目历史路线依赖 GDExtension WASM side module”存在产品级冲突。Windows 冻结前只记录该冲突；未来恢复抖音时，必须先裁决是否等待官方支持、改用官方允许的集成边界，或停止该交付路线，不能直接重启旧验收。

## 3. 为什么小游戏 V8 Fast API 为 0%/不适用

Windows/Android native V8 路由是：

```text
generated JS method
  -> V8 optimized call site
  -> embedder 安装的 v8::CFunction
  -> GodotTSX Runtime C++
  -> Godot native API
```

小游戏既定路由是：

```text
平台 JavaScriptCore/V8
  -> JS glue / generated JS facade
  -> WebAssembly exports / typed ABI
  -> Godot WASM
```

**由已核实路由推导：** 第二条链上没有 GodotTSX native V8 isolate，也没有 `v8::FunctionTemplate`/`v8::CFunction` 安装点，所以 `fastApiMethodCallCount` 对小游戏没有观测对象。用“0%”表达可以防止误做性能预算，但工程术语应写“不适用”，避免让人误以为只是等待 JIT 预热。

## 4. Android V8 Fast API

### 4.1 已闭合的静态能力

**实测（本地依赖/源码）：** 

- `tools/native-runtime-backend-dependencies/bootstrap-puerts-v8-backend.cjs` 固定依赖 Puerts backend V8 `13.6.233.17`；
- `.third_party_cache/puerts-backend-v8/v8_13.6.233.17/Inc/v8-fast-api-calls.h` 提供 `v8::CFunction` API；
- 同一依赖含 Android `arm64-v8a/libwee8.a` 与 `x64/libwee8.a`；
- `native/godottsx_runtime/build/scons/v8_backend.py` 将 Android arm64/x86_64 映射到对应库；
- generated V8 binding 源包含 `v8::CFunction::Make(...)`，Android V8 构建选择同一 Runtime 源集。

**结论：** Android V8 目标静态具备 Fast API 的编译与链接输入。这里没有运行 Android 构建；结论来自已有依赖和调用图，不是新平台验收。

### 4.2 尚未闭合

以下均为**未验证假设**：

- 真机 embedder 是否启用 JIT/TurboFan 及相关可执行内存策略；
- generated scalar method 的实际 Fast API 进入率；
- 慢 callback 预热比例与机型差异；
- Android 最终 APK/AAB 包体与 ABI 拆分结果；
- 生命周期、异常 fallback 与热重载在 Android 上是否满足 Windows 同等契约。

这些只能在 Windows 全面冻结后、平台解除冻结并取得对应验收范围时验证。

## 5. 对架构第五节的五维影响

| 维度 | 核验后的边界 |
| --- | --- |
| 性能 | Windows 的 92.3% Fast API 进入率不能外推；Android 未验证；小游戏不适用。Layer 0 JS 本地函数受宿主 JIT 影响，Layer 3 的“少 N 次边界”不依赖 JIT。 |
| 包体 | 小游戏不应携带 native V8 backend；WASM side module、generated JS 与静态 API 子集仍需单独量。Android 静态库存在不等于最终包体可接受。 |
| 平台矩阵 | Windows V8 仍是唯一活动平台。微信/抖音只保留 WASM 路由事实；抖音另有官方 GDExtension 冲突。 |
| 维护成本 | native V8 direct path 与 WASM typed ABI 是两种边界；只能共享生成元数据与语义用例，不能假装共享 Fast API 实现。 |
| 正确性 | JS 本地纯函数必须对 Godot 做差分一致性验证；WASM/native fallback 必须同契约。宿主引擎名称与 JIT 不得替代生命周期、线程或回收证明。 |

## 6. 本轮未做的事

- 未同步、构建或运行 Android、微信、抖音；
- 未迁移 GodotJS 工程；
- 未运行或补样正式 benchmark；
- 未把官方文档中的引擎名称当作 JIT 证据；
- 未把 `TTWebAssembly.Memory` 的存在写成 GodotTSX 已实现零拷贝；
- 未改变 `main@c17d2846`。
