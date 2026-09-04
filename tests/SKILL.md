---
name: tests
title: "JsBradge Windows V8 测试说明"
tags: ["tests", "windows-v8", "runtime"]
---

# Windows V8 测试说明

当前默认测试面只覆盖 Windows V8 开发阶段，不执行 Android、微信、抖音、Apple 或 JSC 的构建与最终验收。

## 当前门禁

- 文档与边界：唯一状态文档、Windows V8 开发阶段边界、中文可读性。
- 主线完整性：以正向清单校验唯一 Windows V8 Object Host 实现、活动文档、构建入口和默认测试闭包。
- Runtime：Engine Object Host session/binding/native-free、V8 stable record、single-validation free、长会话与 reload transaction。
- Engine Typed Host：Windows editor、release template、stage provenance 与运行时语义。
- Benchmark 合同：唯一 canonical workload 入口直接校验每个独立进程的正式产物与 provenance；历史样本不改写，也不作为前置资格。

## 常用命令

- `npm test`
- `npm run test:windows-v8-development-stage`
- `npm run test:windows-v8-active-route`
- `npm run verify:godot-cpp-patch`
- `npm run test:engine-typed-host-windows-stage`

当前 Windows 构建与正确性总门禁的事实只以 `../docs/project/windows-v8-runtime-status.md` 为准。正确性通过不代表性能准入、Windows 冻结或完整商业验收完成。
