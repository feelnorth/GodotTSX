# 高性能 Typed Runtime 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 JsBradge 从 PAPI/string dispatcher 基线推进到对标 Puerts 和 GodotJS 的高性能 typed binding 商业运行时。
**Architecture:** 方案 C：生成式 Godot typed binding + native object/value handle + ScriptLanguage typed lifecycle + 小游戏 `web-wasm-typed-abi`。
**Tech Stack:** TypeScript 5.6、Node.js CJS 工具链、Godot 4 GDExtension C++、QuickJS-ng、V8、JavaScriptCore 兼容层、微信/抖音宿主 JSVM、Godot Web/WASM。

---

## Task 1: 生成器与 API 白名单

**Files:**

- `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`
- `tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json`
- `api-fixtures/godot-typed-binding.sample.json`
- `tests/godot-typed-binding-generator-regression.cjs`
- `package.json`

- [x] 编写生成器 RED 测试，要求输出 class/method/property id、TS facade、C++ thunk、小游戏 ABI manifest。
- [x] 实现 fail-closed 白名单读取和 API dump 校验。
- [x] 输出 `godot.typed.ids.ts`、`godot.typed.generated.ts`、`godot_typed_binding_ids.h`、`godot_typed_bindings.cpp`、`godot-typed-abi.manifest.json`。
- [x] 验证命令：`npm.cmd run test:godot-typed-binding-generator`。

## Task 2: 生成产物进入源码树

**Files:**

- `js-core/generated/godot.typed.ids.ts`
- `js-core/generated/godot.typed.generated.ts`
- `native/jsbradge_runtime/generated/godot_typed_binding_ids.h`
- `native/jsbradge_runtime/generated/godot_typed_bindings.h`
- `native/jsbradge_runtime/generated/godot_typed_bindings.cpp`
- `mini-game-host/shared-sdk/generated/godot-typed-abi.manifest.json`
- `tests/godot-typed-binding-source-regression.cjs`

- [x] 编写源码树产物门禁。
- [x] 调整生成器输出路径，支持仓库根目录和 `.generated-checks` 两种输出。
- [x] 验证命令：`npm.cmd run test:godot-typed-binding-source`。

## Task 3: Native object/value handle 模型

**Files:**

- `native/jsbradge_runtime/core/jsbradge_typed_handles.*`
- `native/jsbradge_runtime/core/jsbradge_typed_value_codec.*`
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.*`
- `tests/native-typed-object-model-regression.cjs`
- `tests/native-typed-binding-runtime-regression.cjs`

- [x] 实现 Godot Object handle store。
- [x] 实现 `JsBradgeTypedValue` 参数 ABI。
- [x] 实现 `Vector3` 等值类型编码/解码边界。
- [x] 确认参数热路径不退回 `papi.object.call/get/set`。
- [x] 验证命令：`npm.cmd run test:native-typed-object-model`。
- [x] 验证命令：`npm.cmd run test:native-typed-binding-runtime`。

## Task 4: JS 引擎 typed callback

**Files:**

- `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.*`
- `native/jsbradge_runtime/backends/v8/v8_typed_bindings.*`
- `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.*`
- `tests/native-js-engine-typed-callbacks-regression.cjs`

- [x] QuickJS 使用 opaque data 读取 native handle。
- [x] V8 使用 native callback 和 object handle 读取。
- [x] JavaScriptCore 保留 private data 兼容层。
- [x] 三个 backend 均把参数写入 `JsBradgeTypedValue` 连续数组。
- [x] 验证命令：`npm.cmd run test:native-js-engine-typed-callbacks`。

## Task 5: TypeScript typed facade

**Files:**

- `js-core/godot-typed-api.ts`
- `js-core/generated/godot.typed.generated.ts`
- `js-core/index.ts`
- `tests/godot-typed-api-regression.mjs`

- [x] 提供 typed `GodotTypedApi`。
- [x] 商业入口导出 typed API 和 behaviour runtime。
- [x] 商业入口不导出旧 PAPI runtime。
- [x] 验证命令：`npm.cmd run test:godot-typed-api`。

## Task 6: ScriptLanguage typed lifecycle

**Files:**

- `native/jsbradge_runtime/godot/jsbradge_script_instance.*`
- `native/jsbradge_runtime/core/jsbradge_runtime.*`
- `js-core/behaviour-runtime.ts`
- `tests/scriptlanguage-typed-lifecycle-regression.cjs`

- [x] 定义 lifecycle method id。
- [x] `_ready`、`_process`、`_physics_process`、`_input` 走 typed lifecycle dispatch。
- [x] TS behaviour runtime 使用 numeric method id 分发生命周期。
- [x] 验证命令：`npm.cmd run test:scriptlanguage-typed-lifecycle`。

## Task 7: 小游戏 typed ABI

**Files:**

- `mini-game-host/shared-sdk/godot-typed-abi.js`
- `wechat-host/godot-typed-abi-adapter.js`
- `douyin-host/godot-typed-abi-adapter.js`
- `mini-game-host/shared-sdk/commercial-manifest.js`
- `tests/minigame-typed-abi-regression.cjs`

- [x] 实现 `TypedAbiBufferPool`。
- [x] 实现 `encodeTypedMethodCall`。
- [x] 微信/抖音 adapter 只做平台适配和 typed ABI 编码，不写篮球业务逻辑。
- [x] manifest 使用 `jsbradge-typed-abi-v1`。
- [x] 验证命令：`npm.cmd run test:minigame-typed-abi`。

## Task 8: 性能报告与对标证据

**Files:**

- `tools/native-typed-binding-performance/report-writer.cjs`
- `tools/minigame-typed-abi-performance/report-writer.cjs`
- `tests/native-typed-binding-performance-report-regression.cjs`
- `tests/minigame-typed-abi-performance-report-regression.cjs`
- `docs/project/final-puerts-godotjs-commercial-audit-report.md`

- [x] native 性能报告输出 `dispatcherBackend=native-typed-binding`。
- [x] minigame 性能报告输出 `dispatcherBackend=web-wasm-typed-abi`。
- [x] 报告明确 fixture 样本不能用于外部声明超过 Puerts/GodotJS。
- [x] 验证命令：`npm.cmd run test:native-typed-binding-performance-report`。
- [x] 验证命令：`npm.cmd run test:minigame-typed-abi-performance-report`。

## Task 9: 删除 PAPI 商业入口

**Files:**

- `native/jsbradge_runtime/build/scons/runtime_sources.py`
- `js-core/index.ts`
- `js-core/runtime.ts`
- `mini-game-host/shared-sdk/commercial-manifest.js`
- `tests/commercial-no-papi-hotpath-regression.cjs`

- [x] 默认 native source list 不编译 `native_godot_papi_dispatcher.cpp`。
- [x] 商业 TS 入口不导出 PAPI runtime。
- [x] 小游戏 manifest 不使用 `jsbradge-papi-dispatch-v1`。
- [x] 验证命令：`npm.cmd run test:commercial-no-papi-hotpath`。

## Task 10: 高性能商业验收文档

**Files:**

- `docs/project/high-performance-runtime-commercial-acceptance.md`
- `docs/project/final-commercial-acceptance-index.md`
- `tests/high-performance-runtime-commercial-docs-regression.cjs`

- [x] 编写高性能 typed runtime 人工验收文档。
- [x] 文档区分自动门禁、Windows V8、Android V8、微信 typed ABI、抖音 typed ABI、PAPI 边界和性能报告。
- [x] 验证命令：`npm.cmd run test:high-performance-runtime-commercial-docs`。

## Task 11: Android V8 target evidence

**Files:**

- `tools/native-v8-target-evidence/collect-android-device-evidence.cjs`
- `tools/native-v8-target-evidence/import-android-device-evidence.cjs`
- `.generated-checks/native-v8-target-evidence/input/android.json`
- `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json`

- [x] Windows V8 target evidence 已闭合。
- [x] Android V8 采集器支持 x86_64 target、APK runtime artifact 匹配、启动日志、TS dispatch smoke、typed binding smoke。
- [x] Android V8 target evidence 已闭合。当前证据来自 `emulator-5554` / `primaryAbi=x86_64`，并证明 APK 内 `lib/x86_64/libjsbradge_runtime.so` 与 V8 构建产物 sha 匹配。
- [x] 闭合命令：`npm.cmd run validate:native-v8-target-evidence-closed`。

## Task 12: 最终聚合门禁

**Files:**

- `docs/project/final-commercial-goal.md`
- `docs/project/commercial-acceptance-boundary.md`
- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`

- [x] 高性能自动门禁：`npm.cmd run test:high-performance-runtime-commercial`。
- [x] 高性能路径聚合门禁：`npm.cmd run test:commercial-high-performance-path-gates`。
- [x] 中文文档门禁覆盖高性能规格和计划。
- [x] Android V8 target evidence 已通过；允许进入当前范围最终商业验收通知前的完整复验。

## 当前状态

Android V8 target evidence 已闭合：

```powershell
npm.cmd run validate:native-v8-target-evidence-closed
```

当前通过证据：

```text
原生 V8 目标证据已闭合。
- windows=runtimeBackend=v8 dispatcherBackend=native-typed-binding
- android=runtimeBackend=v8 dispatcherBackend=native-typed-binding
```

当前范围不包含 iOS/macOS。只有完整复验继续显示 `finalFullPlatformCommercialClosed=true`、`finalBlockers=[]`，并且 Puerts/GodotJS 对比报告显示 `closed=true`、`finalClaimAllowed=true` 后，才能通知当前范围最终验收。
