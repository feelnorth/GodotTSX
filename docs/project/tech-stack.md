---
name: tech-stack
title: "JsBradge 技术栈"
tags: ["project", "tech-stack", "architecture"]
---

# 技术栈

## 运行目标

- 微信小游戏 / 浏览器宿主 JS VM。
- Godot 原版 Web / WASM。
- TypeScript/JavaScript 游戏逻辑。
- GDScript 或后续原生扩展 dispatcher。

## 当前实现

- TypeScript：JS API SDK、对象句柄、Variant 编码、回归测试。
- GDScript：Godot 侧 `api_call` dispatcher。
- Node.js：开发期编译、静态校验和 mock 回归。
- Godot `extension_api.json` 风格 fixture：驱动 API 生成器和继承链回归。
- 微信小游戏 API facade：通过 `MiniGamePlatform` 隔离微信生命周期、存储、触摸、音频和资源路径。
- Superpowers：中文设计规格、实施计划、执行验证和分支收尾流程。

## 后续必需

- 真实 Godot `extension_api.json` / ClassDB 全量数据接入。
- 具体项目的微信小游戏 Godot Web 模板适配和真机验收。
- 生产项目按规模追加对象生命周期审计、资源缓存策略和性能 profiling。
