---
name: puerts-webgl-comparison
title: "Puerts WebGL 对照矩阵"
tags: ["project", "puerts", "webgl", "godot", "bridge"]
---

# Puerts WebGL 对照矩阵

## 结论

Puerts WebGL 的商业价值不在“微信小游戏能跑 JS”，而在一套可被引擎侧静态注册和高效调用的桥接系统：

```text
业务 TS/JS
  -> Puerts JS API / module loader
  -> 宿主 JS VM 中的 PuertsWebGL runtime
  -> pesapi Scope / ValueRef / ObjectMapper / ClassRegister
  -> Unity jslib / Emscripten Module 导出函数
  -> IL2CPP / C# StaticWrapper / TypeRegister
  -> UnityEngine API
```

Godot 不能直接复用 Unity/IL2CPP 层，但必须复刻同等职责：

```text
业务 TS/JS
  -> JsBradge Godot API / module loader
  -> 宿主 JS VM 中的 GodotPuerts runtime
  -> Godot ABI Scope / ValueRef / ObjectMapper / ClassRegister
  -> Godot Web/WASM 导出 dispatcher 或 GDExtension/engine module
  -> Godot ClassDB / Object / Variant / Signal
```

## 微信内部错误上报对照

对 `Tencent/puerts` 的 WebGL/小游戏源码做全量检索后，未发现 Puerts 扫描或包裹微信内部 `Reporter`、`thirdErrorReport`、`errorReport` 的实现。逐文件审计见 [Puerts 小游戏源码审计清单](puerts-minigame-source-audit.md)。Puerts 在微信小游戏侧采用的是公开可达的宿主边界：

- `unity/upms/webgl/Javascripts~/PuertsDLLMock/library.ts`：通过 `global.__tgjsSetPromiseRejectCallback = callback => wx.onUnhandledRejection(callback)` 接入微信 Promise 拒绝回调。
- `unity/upms/core/Runtime/Resources/puerts/promises.mjs`：把 Promise reject 统一转换成 `puer.emit('unhandledRejection')`，没有业务监听时才 `console.warn`。
- `unity/upms/webgl/Javascripts~/PuertsDLLMock/pesapiImpl.ts`：小游戏模块加载通过 `wxRequire('puerts_minigame_js_resources/...')`，不是通过改写微信内部 Reporter。

因此 JsBradge 后续排查微信红错时不得再以“猜测内部 Reporter 行为”为主线；只能把微信内部红错当作验证信号，根因修复要落在公开宿主 API、资源加载、Promise 边界和 Godot/WASM bridge 上。

## 源码对照

| Puerts 模块 | Puerts 源码 | 真实职责 | Godot 对应实现 | 复用策略 |
| --- | --- | --- | --- | --- |
| BackendWebGL | `.tools/puerts-reference/unity/upms/webgl/Runtime/Src/Backends/BackendWebGL.cs` | WebGL 下创建唯一 `JsEnv`，初始化 `PapiWebGLNative`，注入 `puerts/init_il2cpp.mjs`、`csharp.mjs`、`events.mjs`、`timer.mjs`、`promises.mjs` | `GodotJsEnv` / `JsBradgeRuntime` 后端入口，初始化 Godot bridge runtime 和模块 | 复用分层，不复用 C# 代码 |
| PapiWebGLNative | `.tools/puerts-reference/unity/upms/webgl/Runtime/Src/Native/PapiWebGLNative.cs` | C# P/Invoke 到 `__Internal`，拿 `GetWebGLFFIApi`、`CreateWebGLPapiEnvRef` | Godot Web/WASM 导出 `jsbradge_*` ABI 或 GDExtension module | 必须重写 |
| puerts.jslib | `.tools/puerts-reference/unity/upms/webgl/Runtime/Plugins/WebGL/puerts.jslib` | Unity/Emscripten jslib，向 `global.PuertsWebGL` 转发 DLL/pesapi 调用，并传入 HEAP、malloc/free、wasm table | Godot Web template 或 host adapter 中的 `GodotPuerts` glue，接 Godot wasm dispatcher | 可移植思想，不能直接用 Unity jslib |
| puerts.cpp | `.tools/puerts-reference/unity/upms/webgl/Runtime/Plugins/WebGL/puerts.cpp` | 保留符号，桥接 C++ callback，注入 `InitPapiNative` | Godot native module/GDExtension 或 Web template C++ glue | 必须重写 |
| pesapiImpl.ts | `.tools/puerts-reference/unity/upms/webgl/Javascripts~/PuertsDLLMock/pesapiImpl.ts` | 宿主 JS VM 中实现 `pesapi` 值转换、Scope、ValueRef、ObjectMapper、ClassRegister、异常、函数调用 | `js-core/puerts-style-runtime.ts` | 高度参考结构，避免复制 Unity memory 假设 |
| library.ts | `.tools/puerts-reference/unity/upms/webgl/Javascripts~/PuertsDLLMock/library.ts` | 抽象 Emscripten/Unity API，包括 HEAP、字符串、malloc、callback、class metadata 查询 | `GodotAbiHost` / transport adapter | 接口形态可借鉴，底层必须改 |
| StaticWrapperGenerator | `.tools/puerts-reference/unity/upms/core/Runtime/Src/PInvoke/Wrapper/StaticWrapperGenerator.cs` | 从 C# 反射生成静态 wrapper 和注册信息，避免反射慢调用 | 从 Godot `extension_api.json` 生成 TS wrapper、注册表、可选 Godot native stub | 目标等价，输入数据不同 |
| RegisterInfo/TypeRegister | `.tools/puerts/unity/upms/core/Runtime/Src/PInvoke/TypeRegister.cs` | 维护类型 ID、父类、构造、方法、属性、finalizer、wrapper callback | `GodotClassRegistry` + Godot ClassDB/extension_api metadata | 必须重写 |
| module loader | `pesapiImpl.ts` `ExecuteModule` | `wxRequire` / browser resource map / loader Resolve | 业务 bundle、小游戏分包、热更资源加载 | 机制可借鉴 |

## 当前 JsBradge 差距

| 能力 | Puerts 商业方案 | 当前 JsBradge | 缺口 |
| --- | --- | --- | --- |
| JS 执行位置 | 宿主 JS VM | 宿主 JS VM | 方向正确 |
| Godot/Unity API 调用体验 | 强类型 wrapper，近似直接调用引擎 API | 大量仍是 `api_call` / `object.call` RPC | 需要 ClassRegister + wrapper runtime |
| 类型注册 | C# 类型 ID + StaticWrapper + RegisterInfo | 只有生成 TS 类和手写 GDScript dispatcher | 缺 Godot ABI 注册表 |
| Variant 编解码 | `JSValue` tagged union + HEAP 读写 | JSON Variant 编码 | 商业版需稳定 ABI，JSON 可保留调试/兼容 |
| 对象生命周期 | ObjectMapper + WeakRef + finalizer | handle map + 手动 release | 需要弱引用、引用计数、泄漏检测 |
| 信号/回调 | JS 函数可进 ValueRef，native 可回调 JS | callbackId + event 队列 | 需要函数引用和回调异常传播 |
| 模块加载 | `ExecuteModule` / wxRequire / resource map | 基础 runtime bundle | 需要小游戏热更/分包策略 |
| 性能路径 | 静态 wrapper 避免反射 | GDScript `callv` 字符串调用 | 需要生成静态/批量调用路径 |
| 验证 | UnitTest + demo + 性能对比 | Node/Godot/DevTools smoke | 需要 Puerts 对齐接口测试矩阵 |

## 实现原则

- 不再把微信 adapter 兼容补丁当作桥接本体。
- JSON RPC 只作为 debug/兼容 transport，商业路径要逐步迁移到稳定 ABI。
- 第一阶段在 JS 层建立 Puerts-style runtime，让 wrapper 不再散落调用细节。
- 第二阶段在 Godot 侧建立可生成的 ClassDB/Variant/Signal dispatcher。
- 第三阶段再追求低开销 WASM memory ABI 和批量调用。
