---
name: project-overview
title: "JsBradge 项目概览"
tags: ["project", "overview", "bootstrap"]
---

# 项目概览

## 背景

`JsBradge` 是一个面向 Godot 微信小游戏的 JS/TS 绑定方案验证项目。目标不是简单命令桥 demo，而是逐步演进为 Puerts/uLua 类商业化开发方案。

## 项目简介

方案设计为：业务 TS/JS 运行在微信小游戏或浏览器宿主 JS VM 中，JS 侧通过 Puerts-style PAPI SDK 操作 Godot 对象代理；Godot Web/GDScript 侧通过 `papi.*` dispatcher 执行节点、资源、属性、方法和信号操作。

当前项目的完成口径是“商业化可用 SDK 工程”：必须能通过生成 API 写出小游戏常见逻辑，并用回归测试证明 JS SDK、微信宿主、Godot dispatcher、平台适配、运行时入口和导出接口合同是一致的。

## 当前目标

- 建立 Puerts-style PAPI SDK。
- 建立 GDScript 通用 API dispatcher。
- 建立 `extension_api.json` 风格 API 生成器，覆盖继承属性、对象返回值包装、可选参数、方法、信号、单例和 coverage report。
- 建立商业运行时入口与微信小游戏 platform adapter。
- 建立可回归的对象句柄、属性、方法、资源、场景、单例、信号、平台能力、商业示例和导出接口测试。
- 建立 Godot Web/WASM 到微信小游戏工程包的生成、远程 `.pck` 资源模式、微信 `WXWebAssembly` 兼容诊断和微信开发者工具 open/preview/runtime smoke 验证；runtime smoke 会自动触发 DevTools 编译并采集模拟器运行日志。
- 后续真实项目继续完成微信开发者工具模拟器、真机、上传审核和性能验收。
