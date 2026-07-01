# JsBradge 完整商业框架 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不包含 macOS、iOS、JavaScriptCore、Node.js 运行目标的范围内，把 JsBradge 补齐为可启动大型商业 Godot TypeScript 项目的完整框架。

**Architecture:** 扩展现有 generated typed binding 体系：商业常用 Godot API 集合由 exposure 驱动，TS facade、d.ts、native binding、小游戏 typed ABI manifest 同源生成。高频常用类型走 typed fast path，复杂或低频类型走显式 Variant slow path 并进入 coverage 报告。

**Tech Stack:** Godot 4 GDExtension C++、TypeScript 5.6、QuickJS-ng、V8、微信/抖音 host JSVM、Godot WebGL direct、Node.js 工具链。

---

## Task 1: 商业 API 覆盖门禁

**Files:**
- Modify: `tools/godot-ts-commercial-core/validate-api-coverage.cjs`
- Modify: `tests/godot-ts-generated-api-conformance-regression.cjs`
- Modify: `docs/project/godot-ts-commercial-core-final-audit.md`

- [ ] 将 requiredClasses 扩展为商业常用集合。
- [ ] 要求 generatedClasses、generatedMethods、generatedProperties、generatedSignals 达到新门槛。
- [ ] 报告输出 fastPath/slowPath/unsupported 计数。
- [ ] 运行 `npm.cmd run test:godot-ts-generated-api-conformance`，确认先失败。

## Task 2: 扩展 exposure 与 generated API

**Files:**
- Modify: `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`
- Modify: `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- Modify: `api-fixtures/godot-extension-api.sample.json`

- [ ] exposure 覆盖核心对象、3D、2D/UI、资源、系统单例。
- [ ] generator 支持 Vector2、Color、显式 Variant slow path。
- [ ] generated facade 输出对应 TS 类、属性、方法、信号。
- [ ] generated manifest 标明每个成员路径为 typed-fast-path 或 variant-slow-path。
- [ ] 运行 `npm.cmd run generate:godot-typed-bindings` 和 conformance 门禁。

## Task 3: 值类型与运行时桥接

**Files:**
- Modify: `js-core/godot-typed-api.ts`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_value_codec.h`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_value_codec.cpp`
- Modify: `native/jsbradge_runtime/core/jsbradge_typed_return.h`
- Modify: `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp`
- Modify: `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- Modify: `mini-game-host/shared-sdk/godot-typed-abi.js`

- [ ] 增加 `Vector2`、`Color` TS 值类型。
- [ ] typed value codec 支持 Vector2/Color encode/decode/from_variant/to_variant。
- [ ] QuickJS/V8 typed bindings 支持 Vector2/Color 和 Variant slow path 返回。
- [ ] 小游戏 typed ABI buffer 支持 Vector2/Color tag。
- [ ] 运行 native typed binding 和 minigame typed ABI 回归。

## Task 4: Worker 与 async module 商业基线

**Files:**
- Create: `js-core/worker-runtime.ts`
- Create: `js-core/async-module-loader.ts`
- Create: `tests/worker-async-module-commercial-regression.cjs`
- Modify: `package.json`
- Modify: `docs/project/commercial-ts-authoring-guide.md`

- [ ] Worker runtime 支持结构化消息协议、错误诊断和禁止直接 Godot object handle。
- [ ] async module loader 支持 manifest、加载、失败诊断、热重载版本号。
- [ ] 微信/抖音不支持 Worker 时输出明确 unsupported 诊断。
- [ ] 添加 `test:worker-async-module-commercial`。

## Task 5: GodotJS 对比审计与最终验收文档

**Files:**
- Create: `docs/project/godotjs-full-commercial-gap-audit.md`
- Modify: `docs/project/godot-ts-commercial-core-final-audit.md`
- Modify: `docs/project/godot-ts-commercial-core-manual-acceptance.md`
- Modify: `.generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json` through existing generators if applicable

- [ ] 报告列出已对齐项、仍弱于 GodotJS 的项、性能证据边界。
- [ ] 人工验收文档覆盖编辑器、Windows、Android、微信、抖音。
- [ ] 文档明确 macOS/iOS/JSC/Node.js 不在本轮运行目标。

## Task 6: 五端构建与最终门禁

**Files:**
- Modify: `package.json`
- Modify: relevant generated reports

- [ ] 聚合 `test:full-commercial-framework`。
- [ ] 运行自动门禁。
- [ ] 构建 Windows、Android、微信、抖音。
- [ ] 提交推送后通知人工验收。
