---
name: puerts-minigame-source-audit
title: "Puerts 小游戏源码审计清单"
tags: ["project", "puerts", "wechat-minigame", "audit", "godot"]
---

# Puerts 小游戏源码审计清单

## 当前边界

本文件记录 Puerts 微信小游戏公开宿主边界中可以对齐的部分，以及 JsBradge 当前商业实现采用的 Godot 替代路径。当前状态以 [当前商业化 Puerts 对比审计报告](current-commercial-puerts-audit-report.md) 为准。

审计结论：小游戏平台层只允许复用或一比一对齐 Puerts 已验证的公开宿主 API；Godot Web/WASM 启动所需的 `window/document/fetch/canvas/WXWebAssembly` 兼容属于 Godot Web runtime 承载差异，不应包装成 Puerts 微信层创新。

## Puerts 参考包观察

- 示例项目：`build-minigame/2_Basketball/minigame`，对应 Unity 项目 `projects/2_Basketball`。
- 示例微信入口 `game.js` 按 Unity WebGL、Unity SDK、Puerts runtime 顺序启动，再由 Unity 插件 `startGame()` 启动引擎。
- 示例业务 TS 位于 `projects/2_Basketball/Assets/Typescripts`，`entry.mts` 导出 `JSGameManager`/`JSBallBehaviour` factory，最终通过 `puerts_minigame_js_resources` 在小游戏中加载。
- Puerts 不在小游戏侧重写篮球玩法；小游戏侧承接 Unity WebGL 渲染和 JSVM 模块加载。

## JsBradge 当前对齐状态

- 业务 TypeScript 资源来自 `sample-game/puerts-basketball`，编译后进入 `puerts_minigame_js_resources`。
- 微信/抖音包均使用 `godot-webgl-direct`，Godot WebGL 拥有画面输出权。
- 微信/抖音小游戏 runtime 使用平台自带 JSVM；Windows/Android 使用嵌入式 JS runtime。
- 正式微信商业打包器只接受 `basketball` profile，不再保留旧示例资源路径。
- `tools/build-minigame-js-resources/build-minigame-js-resources.cjs` 默认资源源目录为 `sample-game/puerts-basketball`，缺目录或无 JS 输出直接失败。

## 可直接对齐的 Puerts 微信层

| Puerts 文件 | 源码行为 | JsBradge 对齐策略 | 当前落点 |
| --- | --- | --- | --- |
| `unity/upms/webgl/Javascripts~/PuertsDLLMock/library.ts` | 建立 `global` 别名，初始化 `__tgjsEvalScript`，并把 `__tgjsSetPromiseRejectCallback(callback)` 接到 `wx.onUnhandledRejection(callback)` | 保留同名公开入口，不额外包裹微信内部错误上报对象 | `wechat-host/puerts-minigame-compat.js` |
| `unity/upms/core/Runtime/Resources/puerts/promises.mjs` | 通过 `__tgjsSetPromiseRejectCallback` 接收 promise reject，再进入 `puer.emit("unhandledRejection")` | Promise 边界交给 `GodotPapiRuntime`/业务监听处理，adapter 不吞掉宿主 reject | `wechat-host/puerts-minigame-compat.js` |
| `unity/upms/webgl/Javascripts~/PuertsDLLMock/index.ts` | 小游戏环境下 `global.wxRequire = global.require` | `wxRequire` 作为小游戏 CommonJS 资源加载入口 | `wechat-host/puerts-minigame-compat.js` |
| `unity/upms/webgl/Javascripts~/PuertsDLLMock/pesapiImpl.ts` | `ExecuteModule()` 在微信环境调用 `wxRequire("puerts_minigame_js_resources/" + fileName)` | 资源目录命名、模块加载路径和 `.js` 后缀规则按 Puerts 保持 | `wechat-host/puerts-minigame-compat.js` 与打包器 |
| `unity/upms/webgl/Cli/Javascripts~/cmd.js` | `buildForMinigame` 把 JS resources 复制到 `puerts_minigame_js_resources` | JsBradge 包结构保留同名目录，业务 TS 编译产物进入该目录 | `tools/package-wechat-minigame/`、`tools/package-douyin-minigame/` |

## 必须替换为 Godot 实现的 Unity 层

| Puerts 文件 | Unity 假设 | Godot 替代方向 |
| --- | --- | --- |
| `unity/upms/webgl/Runtime/Src/Backends/BackendWebGL.cs` | 创建 Unity `ScriptEnv`，初始化 IL2CPP backend | Godot 使用 `JsBradgeRuntime/GodotPapiRuntime` 初始化入口 |
| `unity/upms/webgl/Runtime/Src/Native/PapiWebGLNative.cs` | C# `[DllImport("__Internal")]` 调用 WebGL 符号 | Godot 使用 GDExtension/Web template/JSON dispatcher |
| `unity/upms/webgl/Runtime/Plugins/WebGL/puerts.jslib` | Unity jslib 直接操作 Emscripten `Module`、HEAP、wasm table | Godot Web template 只暴露 Godot runtime dispatcher |
| `unity/upms/core/Editor/Src/Generator/` | 基于 C# 反射和 IL2CPP 规则生成 wrapper | Godot 基于 `extension_api.json`/ClassDB 生成 TS wrapper 与 runtime registry |

## 当前禁止项

- 不探测或包裹微信内部 `Reporter`、`thirdErrorReport`、`errorReport`。
- 不在小游戏平台侧实现篮球、角色、关卡等业务逻辑。
- 不允许正式商业打包器生成旧示例资源。
- 不允许正式微信商业包接受非 `godot-webgl-direct` 渲染策略。

## 后续门禁

- 微信包：`npm run test:wechat-minigame-package`。
- 抖音包：`npm run test:douyin-minigame-package`。
- 商业边界：`npm run test:commercial-boundary`。
- 当前商业 Puerts 对比报告：`npm run test:current-commercial-puerts-audit`。
