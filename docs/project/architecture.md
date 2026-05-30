---
name: architecture
title: "JsBradge 架构说明"
tags: ["project", "architecture", "layers"]
---

# 架构说明

## Puerts-style 重构定位

当前架构正在从“Godot Web 导出适配 + JSON RPC API”升级为 Puerts-style 商业桥接。微信小游戏 adapter 只负责宿主兼容、资源加载、canvas/fetch/wasm 等平台差异；真正的桥接核心必须是独立的 ABI/runtime 层，覆盖 Scope、ValueRef、ObjectMapper、ClassRegister、Variant、异常、信号回调和类型生成。

对照 Puerts WebGL 后，JsBradge 的目标链路调整为：

```text
业务 TypeScript/JavaScript
  -> Godot 强类型 API wrapper
  -> GodotPuerts runtime
     - Scope / ValueRef
     - ObjectMapper / ObjectRef 生命周期
     - ClassRegister / generated metadata
     - Variant codec / exception bridge
  -> BridgeTransport
     - JSON RPC debug path
     - WASM/host ABI production path
  -> Godot ABI dispatcher
  -> Godot ClassDB / Object / Variant / Signal
```

详细对照见 [puerts-webgl-comparison.md](puerts-webgl-comparison.md)，阶段计划见 [puerts-style-implementation-plan.md](puerts-style-implementation-plan.md)。

## 商业化目标架构

```text
微信小游戏 / 浏览器 JS VM
  -> 游戏 TypeScript/JavaScript
  -> JsBradge Puerts-style PAPI SDK
     - ObjectRef / NodeRef / ResourceRef
     - Vector2 / Color / Variant 编码
     - Recursive Array / Dictionary / builtin Variant codec
     - Signal callback registry
  -> BridgeTransport
     - JSON RPC prototype
     - WeChat/WASM ready queue and replay
     - Direct module function / Emscripten ccall dispatch
     - Godot event and signal callback ingress
  -> WeChat Mini Game Package
     - game.js / game.json / project.config.json
     - Puerts-style public minigame boundary
       - wxRequire = require
       - __tgjsSetPromiseRejectCallback -> wx.onUnhandledRejection
       - puerts_minigame_js_resources module path
     - adapter/window/document/fetch/canvas compatibility
     - Godot Web JS assets
     - remote PCK asset map for WeChat package size
     - remote asset publish/download verification for CDN or local nginx
     - package-local WASM or custom Web template for WXWebAssembly
     - WeChat DevTools CLI open/close smoke and preview QR
  -> Godot Web / GDScript Dispatcher
     - api_call
     - handle table
     - node/resource/object/signal operations
  -> Godot Engine
```

## 分层职责

- **JS API 层**：给业务开发者提供接近 Godot 的对象 API，包括手写核心引用类和生成 API 类。
- **绑定协议层**：统一对象句柄、Variant 编码、调用结果和错误。
- **运行时层**：统一创建 host、底层 `GodotApiClient` transport、`GodotPapiRuntime`、生成 API、平台适配和资源路径处理。
- **平台层**：隔离微信小游戏生命周期、存储、触摸、音频、资源路径和能力检测。
- **Transport 层**：支持 JSON dispatcher、WASM module function、pending replay 和事件缓存。
- **Puerts 小游戏公开边界层**：只承接 Puerts 源码中已验证的 `wxRequire`、`__tgjsSetPromiseRejectCallback` 和 `puerts_minigame_js_resources` 资源加载规则；不得探测或包裹微信内部 `Reporter`、`thirdErrorReport`、`errorReport`。
- **微信小游戏包层**：把 Godot Web 导出产物整理为微信小游戏工程结构，并提供 Godot Web runtime 启动所需的最小 adapter；`.pck` 可写入远程资源映射并从代码包中排除，发布到静态目录后通过 URL 下载校验 size/hash；`.wasm` 当前默认保留包内以满足 `WXWebAssembly.instantiate` 路径限制，若超过代码包限制需通过自定义 Godot Web 模板、裁剪或分包策略继续解决。
- **微信开发者工具验证层**：通过本机微信开发者工具 CLI 打开/关闭 remote `.pck` 生成包，并在设置真实小游戏 AppID 后执行 `preview` 生成二维码和 preview info，作为进入模拟器和真机验证前的门禁；本地 `.pck` 包仅用于结构回归。
- **Godot Dispatcher 层**：解析 `api_call` 并映射到 Godot Node、Object、Resource、Signal。
- **类型生成层**：从 Godot `extension_api.json` 风格数据生成 TS API 类、注册表、属性 setter、方法、信号、单例 accessor、对象返回值包装和 coverage report。

## 关键约束

- JS 业务不直接依赖 GodotJS/V8。
- 业务代码只依赖标准 TS/JS 和 JsBradge SDK，不直接引用 Node.js 或 DOM。
- 商业化目标需要完整类型、生命周期、WASM 通信和平台能力，不能停留在业务命令桥。
- 当前实现已经形成商业化可用 SDK 工程面，可生成微信小游戏包结构，并已通过本机微信开发者工具 CLI 打开/关闭、远程资源模式下的 `preview`、远程 `.pck` 下载校验，以及外部远程资源模式下的 DevTools `papi.*` runtime smoke；真实项目仍需继续完成真机验收，验证 WebGL、音频、输入和文件系统兼容。

## 跨平台小游戏层

微信商业闭合后，平台能力被提升为 `mini-game-host/shared-sdk` 契约。微信和抖音分别通过 `wechat-host`、`douyin-host` 承接宿主 API；Godot/TS 业务逻辑不直接依赖 `wx` 或 `tt`。双平台商业基线状态以 `docs/project/mini-game-platform-commercial-matrix.md` 为准。
