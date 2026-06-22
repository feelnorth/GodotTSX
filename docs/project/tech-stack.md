---
name: tech-stack
title: "JsBradge 技术栈"
tags: ["project", "tech-stack", "architecture"]
---

# JsBradge 技术栈

## 运行目标

- Godot 编辑器、Windows、Android：内嵌 JS Runtime 执行业务 TypeScript，Godot API 调用进入原生 typed binding。
- 微信、抖音小游戏：使用平台宿主 JS VM 运行业务 TypeScript，渲染保持 Godot WebGL direct，Godot API 热路径进入 Web/WASM typed ABI。
- iOS、macOS：目标架构与原生平台一致，但最终商业闭合仍需要目标机证据。

## 当前商业主路径

- 原生/编辑器主路径：`TS -> Native JS Runtime -> generated typed binding -> Godot MethodBind/ptrcall`，启动和证据中必须标记 `dispatcherBackend=native-typed-binding`。
- 小游戏主路径：`TS -> 微信/抖音宿主 JSVM -> web-wasm-typed-abi -> Godot WebGL direct`，证据中必须标记 `dispatcherBackend=web-wasm-typed-abi`。
- `gd-reference` 只用于语义对照、诊断和一致性回归，不是商业运行主路径，也不得作为隐藏 fallback。
- 篮球示例和后续业务脚本归属 TypeScript；小游戏侧不得重绘业务玩法或绕过 Godot 输入/场景逻辑。

## Runtime 后端

- QuickJS-ng：当前 Godot 编辑器、Windows、Android 原生商业基线默认后端。
- V8：已有真实后端适配、selector 接入和 Puerts backend-v8 依赖扫描；Windows V8 与 Android V8 标准目标证据已闭合。Android V8 证据来自 `primaryAbi=x86_64` 的目标设备或模拟器，并通过 typed binding smoke 证明目标运行。
- JavaScriptCore：已有 Apple framework 构建接入和后端适配；最终商业闭合仍需要 iOS/macOS JavaScriptCore 目标证据。
- 后端选择必须遵守 no-fallback 契约：请求 V8 或 JavaScriptCore 时不能静默降级到 QuickJS-ng。

## 自动门禁与证据

- `npm run test:native-typed-binding-runtime`：验证原生 typed binding 主路径。
- `npm run test:minigame-typed-abi`：验证微信/抖音 Web/WASM typed ABI 主路径。
- `npm run test:native-runtime-backend-implementation`：验证 QuickJS-ng、V8、JavaScriptCore 后端适配类和 selector 接入。
- `npm run test:native-v8-target-evidence`：验证 V8 目标证据 schema、采集器和严格拒绝规则。
- `npm run test:native-jsc-target-evidence` 与 `npm run test:native-target-platform-evidence`：验证 Apple JSC 和 iOS/macOS 原生目标证据边界。
- `npm run test:commercial-final-current-state`：生成并复核最终商业当前状态报告，只有报告显示 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]` 时才能声明最终商业级闭合。

## 尚未最终闭合的边界

- Android V8 目标证据：需要 `primaryAbi=x86_64` 的目标设备或模拟器，启动日志和 smoke 证明 APK 真实运行、`runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch 和 typed binding smoke 均通过。
- iOS/macOS JavaScriptCore 目标证据：需要 iOS/macOS 目标机或 runner 产出 artifact、启动日志、TS dispatch smoke 和 typed binding smoke。
- iOS/macOS 原生目标平台证据：需要 QuickJS-ng 默认原生目标在 iOS/macOS 上完成导出、启动、日志诊断和 smoke 验收。
