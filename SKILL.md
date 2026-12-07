---
name: GodotTSX
title: "GodotTSX 项目"
tags: ["project", "godot", "typescript", "v8", "binding"]
---

# GodotTSX

## 长期目标

把 GodotTSX 的高性能 Runtime 做成可正式用于大型商业项目的完整框架。Windows V8（`d6662409`）已完成 API、语义、生命周期、正式性能与 30 分钟长稳闭合；当前阶段按 `docs/project/godottsx-cross-platform-sync-architecture-2026-11-30.md` 同步推进 Android V8（`arm64-v8a` + `x86_64`，`speed` + `compact` 双模式）与 Web / 微信小游戏 / 抖音小游戏（`wasm32` `Typed ABI v2`）。iOS、macOS、JavaScriptCore、Node.js 暂不纳入本阶段。

## 当前唯一主线

- 当前事实、边界和执行顺序只以 `docs/project/windows-v8-runtime-status.md` 为准。
- **2026-10-30 用户明确约束：优先使用官方 Godot 编辑器、官方导出模板及公开 GDExtension 接口；不到万不得已，不得自行编译或定制 Godot 引擎。** 源码审查、Runtime DLL 编译与引擎重编译必须区分。
- 后续目标是通过公开 GDExtension 实现调用和生命周期接入，保留生成器、typed/ptrcall、Variant、容器、V8 arena 与 benchmark/provenance 成果；Fast API 隔离仍保持。
- 当前 c88a 仍依赖 `engine-object-host-v1` 和 `engine-typed-host-required`，只作为既有定制 Host 对照基线；其通过结果不能当作官方原版 Godot 插件版通过。历史“只允许 Host／禁止 stock”的路线指令被本次用户约束取代，现有代码尚未迁移。
- 只有用具体源码、公开接口审查及必要验证证明公开 GDExtension 无法满足不可放弃的功能或正确性要求，才可提出最小引擎例外；先说明缺口、替代方案为何不足及版本／包体／平台／维护成本，并取得用户针对该引擎操作的明确批准。性能数字或旧 Host 构建流程本身不构成例外依据。
- 不迁移 GodotJS；Puerts 与 GodotJS 只作为源码语义和正式性能对照。
- 任何未列入当前主线的生命周期实现、业务 fallback、专项性能分支和提前跨端同步都不得进入活动入口。
- 对象生命周期决策只以 `docs/project/windows-v8-object-lifecycle-architecture.md` 为准；实现进度不得复制到其他文档。

## 工作规则

- 所有计划、设计、审计和验收文档使用中文。
- 不使用 Superpowers，也不以历史计划作为当前执行依据。
- `main@c17d2846` 是稳定交付版本，禁止修改、重写、重新冻结或合并当前实验代码。
- 当前研发分支为 `codex/full-commercial-framework`，活动HEAD以唯一状态及只读Git核验为准，必须保留脏工作树中的研发成果。
- 禁止 `git reset --hard`、`git clean`、`git checkout --` 和整树覆盖。
- 每轮验证完成后必须收敛磁盘产物：保留原始结果、日志、provenance、必要源码／机器码及当前与前一正式基线；成功测试工程中的重复 DLL 只保留一份不可变内容，并保持证据路径和 SHA。可重生成的项目／编译副本不逐轮累积；不可删除的旧采集原件可以透明压缩，压缩前后必须核对 SHA。
- `.generated-checks` 含共同 Host 来源与新鲜度输入，不能按日期整批删除。清理前先核对根目录保留清单与当前资格封存；必须报告本轮新增、保留和释放的体积，不把清理缺口当作 Runtime 回归，也不为此重复已完成的性能测试。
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
