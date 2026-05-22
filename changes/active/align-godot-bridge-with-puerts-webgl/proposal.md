---
name: align-godot-bridge-with-puerts-webgl
status: active
created: 2026-05-20
affects:
  - docs/project/wechat-js-bridge-plan.md
  - docs/project/architecture.md
  - docs/project/api-overview.md
  - js-core/
  - wechat-host/
  - godot-js-bridge-demo/
  - tools/
  - tests/
flags: []
---

## 背景

当前 JsBradge 已经能把 Godot Web/WASM 产物包装成微信小游戏工程，并通过微信开发者工具自动抓取运行时错误。但这仍然主要是“Godot Web 导出适配 + 少量 Godot API RPC”，不是 Puerts/uLua 风格的商业脚本桥。

Puerts WebGL 的核心不是简单的微信兼容层，而是一套完整分层：

- `BackendWebGL`/`PapiWebGLNative`：在 Unity WebGL 下把 C# `JsEnv` 接到宿主 JS VM。
- `puerts.jslib`/`puerts.cpp`：把 Emscripten WASM 内的 native 调用转发到全局 `PuertsWebGL`。
- `pesapiImpl.ts`：在宿主 JS VM 中实现 `pesapi` 风格 ABI、Scope、ValueRef、ObjectMapper、ClassRegister 和异常传递。
- 静态 wrapper 生成器：把 Unity/C# 类型、方法、属性、构造器和委托注册给 JS。
- TS 声明与模块加载：让业务 TS 直接使用强类型 API，而不是手写字符串 RPC。

因此“参照 Puerts 一比一实现”应理解为“按 Puerts 的层次、ABI 能力和绑定体验一比一对齐”，不是直接复制 Unity 适配层然后替换一个类名。Unity 侧依赖 IL2CPP、C# 反射/生成器、Emscripten 导出符号和 Unity jslib；Godot 侧必须提供自己的类型注册、Variant 编解码、Object 生命周期、信号/回调和 Web/WASM 导出符号。

## 项目上下文

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../docs/project/api-overview.md)
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../docs/project/wechat-js-bridge-plan.md)
- Puerts 小游戏源码审计: [docs/project/puerts-minigame-source-audit.md](../../../docs/project/puerts-minigame-source-audit.md)

**Puerts 对照源码：**
- `E:\project\cocos\workspace\godot\JsBradge\.tools\puerts\unity\upms\webgl\Runtime\Src\Backends\BackendWebGL.cs`
- `E:\project\cocos\workspace\godot\JsBradge\.tools\puerts\unity\upms\webgl\Runtime\Src\Native\PapiWebGLNative.cs`
- `E:\project\cocos\workspace\godot\JsBradge\.tools\puerts\unity\upms\webgl\Runtime\Plugins\WebGL\puerts.jslib`
- `E:\project\cocos\workspace\godot\JsBradge\.tools\puerts\unity\upms\webgl\Runtime\Plugins\WebGL\puerts.cpp`
- `E:\project\cocos\workspace\godot\JsBradge\.tools\puerts\unity\upms\webgl\Javascripts~\PuertsDLLMock\pesapiImpl.ts`
- `E:\project\cocos\workspace\godot\JsBradge\.tools\puerts\unity\upms\core\Editor\Src\Generator\`

## 目标

- 明确当前 JsBradge 与 Puerts WebGL 的能力差距，停止把宿主补丁误判为桥接完成。
- 建立 Godot 版 Puerts-style 架构：JS 宿主 ABI、Godot WASM/engine 导出 ABI、对象/Variant/Scope/ValueRef 生命周期、类型注册、静态 wrapper 生成、TS 声明和微信小游戏后端。
- 让业务侧逐步从 `api.call("object.call", ...)` 迁移到类似 `Godot.Label.new()`、`node.text = "..."`、`node.tree_exited.connect(fn)` 的强类型写法。
- 形成可持续验收矩阵：Puerts 对齐测试、Godot demo 自动化、微信 DevTools 运行时无红错、接口级自动化测试、性能/内存基线。

## 范围

**涉及：**
- Puerts WebGL 分层对照文档和差距矩阵。
- `pesapi` 风格 JS 宿主 runtime 的 Godot 化设计。
- Godot 类型/Variant/对象生命周期 ABI 设计。
- Godot API wrapper/声明生成器设计与第一批可运行实现。
- 微信小游戏后端与现有 `wechat-host` 的职责重划分。
- 自动化验证：Node 层、Godot headless、Godot Web export、微信 DevTools runtime log。

**不涉及：**
- 声称直接复用 Puerts Unity C# 或 IL2CPP 生成代码。
- 在没有 Godot 侧 ABI 的情况下继续堆字符串 RPC 作为最终商业方案。
- 在本 change 内承诺覆盖全部 Godot 1023 个类的生产级手写测试；全接口自动化测试应在功能完成后作为独立验收阶段统一生成。
- 上传审核、真机性能、生产 CDN SLA 的最终承诺；这些属于商业验收后续阶段。

## 验收标准

- [ ] 产出 Puerts WebGL 对照矩阵，逐层标记“可复用思路 / 可移植代码 / 必须重写 / 当前已具备 / 当前缺失”。
- [ ] 产出 Godot 版 Puerts-style 架构文档，并更新项目 architecture/API/plan 文档。
- [ ] 实现第一条端到端强类型调用链：TS wrapper -> JS ABI runtime -> Godot bridge -> Godot 对象/Variant -> 回传 JS。
- [ ] 现有微信小游戏导出和 DevTools runtime log 验证继续无 fatal/runtime 红错。
- [ ] 新增回归测试覆盖 Scope、ValueRef、ObjectRef、Variant、方法调用、属性访问、信号回调和异常传播的最小闭环。
