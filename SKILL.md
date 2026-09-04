---
name: JsBradge
title: "JsBradge 项目"
tags: ["project", "godot", "typescript", "v8", "binding"]
---

# JsBradge

## 长期目标

把 JsBradge 的高性能 Runtime 做成可正式用于大型商业项目的完整框架。当前阶段只处理 Windows V8；Windows 的 API、语义、生命周期和性能冻结后，再一次性同步 Android、微信和抖音。iOS、macOS、JavaScriptCore、Node.js 暂不纳入本阶段。

## 当前唯一主线

- 当前事实、边界和执行顺序只以 `docs/project/windows-v8-runtime-status.md` 为准。
- 保留 Engine Typed Host、生成器、typed/ptrcall/Fast API、Variant、容器、V8 arena 与 benchmark/provenance 成果。
- 对象生命周期只允许 `engine-object-host-v1`：Engine-resident Object Host、session-token instance binding 与 Runtime stable record。
- Windows V8 的 Typed Host 只允许 `engine-typed-host-required`，不存在可选或 stock 兼容模式。
- 不迁移 GodotJS；Puerts 与 GodotJS 只作为源码语义和正式性能对照。
- 任何未列入当前主线的生命周期实现、业务 fallback、专项性能分支和提前跨端同步都不得进入活动入口。
- 对象生命周期决策只以 `docs/project/windows-v8-object-lifecycle-architecture.md` 为准；实现进度不得复制到其他文档。

## 工作规则

- 所有计划、设计、审计和验收文档使用中文。
- 不使用 Superpowers，也不以历史计划作为当前执行依据。
- `main@c17d2846` 是稳定交付版本，禁止修改、重写、重新冻结或合并当前实验代码。
- 当前研发分支为 `codex/full-commercial-framework@c43b5967`，必须保留脏工作树中的研发成果。
- 禁止 `git reset --hard`、`git clean`、`git checkout --` 和整树覆盖。
- 当前只构建、验证 Windows；不因阶段性结果通知最终验收或宣称完整商业级。
- 任何新路线必须先更新中文源码审计和架构决策；禁止先在实现树中并行试错。

## 当前入口

- 当前状态：`docs/project/windows-v8-runtime-status.md`
- Windows V8 构建：`npm run build:native-runtime-windows-release-v8`
- Windows V8 test-probes 构建：`npm run build:native-runtime-windows-release-v8-test-probes`
- Object Host 生命周期验证：`npm run test:engine-object-host-arena`
- godot-cpp 锁定与允许补丁校验：`npm run verify:godot-cpp-patch`
- Puerts 参考源码：`.tools/puerts/`，根目录不得再保留重复 Puerts/Unity 工程。
- GodotJS 参考源码：`.tools/godotjs-source/`
