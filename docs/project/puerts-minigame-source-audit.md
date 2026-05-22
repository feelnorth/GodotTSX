---
name: puerts-minigame-source-audit
title: "Puerts 小游戏源码审计清单"
tags: ["project", "puerts", "wechat-minigame", "audit", "godot"]
---

# Puerts 小游戏源码审计清单

## 审计基线

- Puerts 本地参考仓库：`.tools/reference/puerts`
- 参考提交：`f2fc1b44ec1a9b94b7e231a133f64b5df5b9eee3`
- Puerts WebGL 示例参考仓库：`.tools/reference/puerts_unity_webgl_demo`
- 示例参考提交：`8e7abf1`
- 示例项目：`build-minigame/2_Basketball/minigame`，对应 Unity 项目 `projects/2_Basketball`
- 审计范围：Unity WebGL / 小游戏相关的 JS runtime、WebGL native glue、模块资源构建、Promise 边界和类型注册链路。
- 结论边界：微信小游戏层只允许复用或一比一对齐 Puerts 已验证的公开宿主 API；Godot Web/WASM 启动所需的 `window/document/fetch/canvas/WXWebAssembly` 补齐属于 Godot Web runtime 承载差异，不能包装成 Puerts 微信适配创新。

## Basketball 小游戏示例观察

- 示例微信入口为 `game.js`，结构是 `weapp-adapter`、`events`、Unity namespace、Unity WebGL framework、Unity SDK、`check-version`、`puerts-runtime` 依次进入，再由 Unity 插件 `startGame()` 启动引擎。
- 示例 `game.json` 启用 `iOSHighPerformance`，并声明 Unity 插件、wasmcode/data-package 分包和 worker；`project.config.json` 启用 `newFeature`、`useMultiFrameRuntime`、`useIsolateContext`、`useCompilerModule`。
- 示例业务 TS 在 `projects/2_Basketball/Assets/Typescripts`：`entry.mts` 导出 `JSGameManager`/`JSBallBehaviour` factory，业务代码通过 `CS.UnityEngine.*` wrapper 调 Unity API，最终由 `puerts_minigame_js_resources` 路径在小游戏中加载。
- 最终验收口径已提升为完整迁移该 3D Basketball 示例：Godot 工程必须承载对应 3D 场景、物理投篮、触发得分和 Puerts-style TS 生命周期，导出微信小游戏后一致运行；当前 marker/canvas 可见层只保留为阶段性 smoke。
- Godot 对照验证采用同类闭环：生成包写入 `puerts_minigame_js_resources/entry.mjs.js` 资源模块，微信 `game.js` 主动加载 Puerts-style compat、Godot adapter 和 Godot Web/WASM，启动后通过 Puerts-style loader 读取验证规格，再调用 `papi.*` dispatcher 创建/读写 Godot 对象；可见层当前由微信屏幕 canvas 绘制篮球、篮筐和能量条，以规避 Godot Renderer 在微信 WebGL shader 限制下的阶段性黑屏。
- Godot 对照验证已把该阶段性可见层显式写入包 manifest 的 `godot.renderStrategy.mode=headless-canvas-validation`。该模式下 `--headless` 属于验证策略，不等价于 Puerts Basketball 的 Unity WebGL Renderer 表现；后续 `godot-webgl-direct` 才是 Godot Renderer 直出商业目标。
- `godot-webgl-direct` 探针已确认原版 Godot Compatibility Renderer 不是即插即用的微信商业 Renderer：微信 WebGL2 下 `CanvasShaderGLES3/SceneShaderGLES3` 链接失败，核心错误为 `Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)`。该问题属于 Godot Web Renderer 与微信 GL 限制冲突，不属于 Puerts 微信层，也不是 TS/bridge 逻辑错误。
- 业务 TypeScript 资源已对齐 Puerts 的 `puerts_minigame_js_resources` 命名和 CommonJS 加载方式：`sample-game/minigame` 编译后输出 `entry.js`，并为当前 loader 生成 `entry.mjs.js` 兼容别名和 `jsbradge.minigame-resources.json`。
- 该可视层是 Godot-only bridge validation，不是新的微信适配方案；微信公开边界仍以 Puerts 的 `wxRequire`、`puerts_minigame_js_resources`、`__tgjsSetPromiseRejectCallback` 为准。

## Puerts 已有且可直接对齐的微信层

| Puerts 文件 | 源码行为 | JsBradge 对齐策略 | 当前落点 |
| --- | --- | --- | --- |
| `unity/upms/webgl/Javascripts~/PuertsDLLMock/library.ts` | 建立 `global` 别名，初始化 `__tgjsEvalScript`，并把 `__tgjsSetPromiseRejectCallback(callback)` 接到 `wx.onUnhandledRejection(callback)`；非微信环境才走浏览器 `unhandledrejection`。 | 保留同名公开入口，不额外包裹微信内部错误上报对象。 | `wechat-host/puerts-minigame-compat.js` |
| `unity/upms/core/Runtime/Resources/puerts/promises.mjs` | 通过 `__tgjsSetPromiseRejectCallback` 接收 promise reject，再进入 `puer.emit("unhandledRejection")`；无人处理时只 `console.warn`。 | Promise 边界交给 Puerts-style runtime/业务监听处理；adapter 不吞掉宿主 reject。 | `wechat-host/puerts-minigame-compat.js` 提供入口，后续 runtime 接 `puer.emit` 等价事件 |
| `unity/upms/webgl/Javascripts~/PuertsDLLMock/index.ts` | 小游戏环境下 `global.wxRequire = global.require`，`PuertsWebGL.Init()` 后挂载 `WebGLFFIApi(engine)`。 | `wxRequire` 作为小游戏 CommonJS 资源加载入口；Godot 侧的 `PuertsWebGL` 等价对象必须换成 Godot ABI runtime。 | `wechat-host/puerts-minigame-compat.js` |
| `unity/upms/webgl/Javascripts~/PuertsDLLMock/pesapiImpl.ts` | `ExecuteModule()` 在微信环境调用 `wxRequire("puerts_minigame_js_resources/" + fileName)`；浏览器环境才使用 `PUERTS_JS_RESOURCES` map。 | 资源目录命名、模块加载路径和 `.js` 后缀规则按 Puerts 保持；业务模块打包后进入同名目录。 | `adapter/puerts-minigame-compat.js` 暴露 `__jsbradgeLoadPuertsMiniGameModule()`，生成包创建 `puerts_minigame_js_resources/` |
| `unity/upms/webgl/Cli/Javascripts~/cmd.js` | `buildForMinigame` 把 JS resources 复制到 `puerts_minigame_js_resources`。 | JsBradge 包结构保留同名目录，后续把编译后的业务 TS/JS 放入该目录。 | `tools/package-wechat-minigame/package-wechat-minigame.cjs` |

## Unity 桥接层，必须替换为 Godot 桥接层

| Puerts 文件 | Unity 假设 | Godot 替换方向 |
| --- | --- | --- |
| `unity/upms/webgl/Runtime/Src/Backends/BackendWebGL.cs` | 创建 Unity `ScriptEnv`，调用 `PapiWebGLNative.InitPuertsWebGL()`，初始化 IL2CPP backend。 | Godot 需要自己的 `JsBradgeRuntime/GodotPapiRuntime` 初始化入口；不能复用 Unity `JsEnv`。 |
| `unity/upms/webgl/Runtime/Src/Native/PapiWebGLNative.cs` | C# `[DllImport("__Internal")]` 调用 WebGL 符号，例如 `GetWebGLFFIApi()`、`CreateWebGLPapiEnvRef()`。 | Godot Web 需要 Emscripten/GDExtension/模板导出 `jsbradge_*` 或 JSON dispatcher；C# P/Invoke 不适用。 |
| `unity/upms/webgl/Runtime/Plugins/WebGL/puerts.jslib` | Unity jslib 把 Emscripten `Module`、HEAP、malloc/free、wasm table 传给 `global.PuertsWebGL`。 | Godot Web template/adapter 只转发 Godot runtime 能提供的 dispatcher；HEAP 直连是后续性能路径，不作为当前微信层。 |
| `unity/upms/webgl/Runtime/Plugins/WebGL/puerts.cpp` | 保留 IL2CPP/WebGL native 符号，注入 `InitPapiNative()`。 | Godot 需要 native module 或 Web template glue，按 ClassDB/Object/Variant 重新实现。 |
| `unity/upms/core/Editor/Src/Generator/` | 基于 C# 反射、wrapper 模板和 IL2CPP 保留规则生成注册代码。 | Godot 生成器必须基于 `extension_api.json`/ClassDB，输出 TS wrapper、runtime registry 和可选 Godot native stub。 |
| `unity/upms/webgl/Javascripts~/PuertsDLLMock/pesapiImpl.ts` 中的 `Scope/ValueRef/ObjectMapper/ClassRegister` | 结构可参考，但大量实现依赖 Unity wasm memory、C# type id、native callback 和 finalizer。 | 继续对齐职责与行为，底层数据源换成 Godot ObjectRef、Variant codec、Signal callback 和 dispatcher。 |

## 当前 JsBradge 微信层审计矩阵

| 分类 | 文件/逻辑 | 处理结论 |
| --- | --- | --- |
| Puerts-aligned | `wechat-host/puerts-minigame-compat.js` 的 `global`、`wxRequire`、`__tgjsSetPromiseRejectCallback`、`puerts_minigame_js_resources` 路径加载 | 保留，并作为微信小游戏公开宿主边界。 |
| Puerts-aligned | `tools/package-wechat-minigame/package-wechat-minigame.cjs` 生成 `adapter/puerts-minigame-compat.js` 和 `puerts_minigame_js_resources/` | 保留，后续接业务 TS/JS 编译产物。 |
| Unity -> Godot replacement | `js-core/puerts-style-runtime.ts`、`GodotPapiRuntime`、generated API、GDScript dispatcher | 继续对齐 Puerts `pesapiImpl.ts` 的职责，但不复制 Unity memory/IL2CPP 假设。 |
| Godot Web carrier only | `wechat-host/wechat-godot-adapter.js` 的 `window/self/document/canvas/fetch/Response/requestAnimationFrame/WXWebAssembly` 补齐 | 保留为 Godot Web runtime 承载层；文档和命名不得把它描述成 Puerts 微信层。 |
| Godot Web carrier only | `.wasm.br` 本地生成、`WXWebAssembly.instantiate` 包内路径映射、Godot `index.js` patch | 保留为 Godot 4.6.2 Web/WASM 与微信模拟器的承载差异。 |
| Godot Web carrier only | Godot Web 音频初始化中的 `ctx.audioWorklet.addModule("godot.audio.position.worklet.js")` | 微信小游戏中该 worklet 模块加载会触发宿主 abort 红错；打包器跳过该 position worklet，并记录 `godot-audio-position-worklet-disabled`。这不是 Puerts 微信层逻辑。 |
| Godot Web carrier only | `wechat-host/wechat-godot-adapter.js` 的 `onTouchStart/onTouchMove/onTouchEnd/onTouchCancel/onShow/onHide/onWindowResize` 公开 API 转发 | 作为 Godot Web 承载层的输入/生命周期基础，转成 window/document/canvas 事件；不能归入 Puerts 微信层，也不能使用微信内部事件对象。 |
| Non-Puerts/custom | `Promise.prototype` monkey patch | 已移除，不再恢复。 |
| Non-Puerts/custom | `wx.request/downloadFile/uploadFile` abort guard、`console.error.abort-suppressed`、`wx.onError.abort-suppressed`、`wx.onUnhandledRejection.handled-known-host-rejection`、`guardKnownHostAbortPromise` | 已从 adapter 移除；后续只能把 abort 当作验证失败信号继续追根因。 |
| Non-Puerts/custom | 探测/包裹微信内部 `Reporter`、`thirdErrorReport`、`errorReport` | 禁止引入；Puerts 源码未做此类实现。 |

## 后续实现门禁

- 微信相关适配优先从 Puerts 文件逐项引用到本清单，不能凭经验新增内部 API hook。
- 如果 Puerts 没有对应实现，必须先标注为 “Godot Web runtime 承载差异” 或 “Godot-only bridge replacement”，再进入代码。
- DevTools runtime 只有同时满足 20s 稳定等待、runtime log、automator console/exception、Console 截图无红错，才能标记微信 gate 通过。
- 当前红错 `AbortError: MiniProgramError / The user aborted a request.` 不能再靠压制 console 或吞 unhandled rejection 验收；需要定位触发该请求的公开 API 调用链。
