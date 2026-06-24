# JsBradge 最终商业化对标 Puerts/GodotJS 审计报告

审计日期：2026-06-24

审计对象：`codex/high-performance-runtime` 分支。

审计证据源代码提交：`8d0349b0988685a1e5b52622bfdcd0aa821fb756`

审计范围：Godot 编辑器、微信小游戏、抖音小游戏、Windows、Android、Windows/Android V8 可选后端、QuickJS-ng 默认后端、小游戏宿主 JSVM、typed binding / typed ABI 高性能商业热路径。iOS/macOS 与依赖 Apple 目标机的 JavaScriptCore 运行证据不纳入本轮最终商业级验证范围。

## 1. 当前结论

当前结论必须分成两层：

| 层级 | 结论 | 证据状态 |
| --- | --- | --- |
| 当前商业基线 | 微信、抖音、Godot 编辑器、Windows、Android 商业基线可复核 | 用户人工验收已覆盖篮球场景；自动报告 `currentBaselineReadyForManualAcceptance=true` |
| 当前范围最终聚合闭合 | 未闭合 | `native-v8-target-evidence` 仍阻断，当前阻断平台为 Android |

可以声明：

- 微信、抖音、Godot 编辑器、Windows、Android 当前商业基线可复核。
- 微信/抖音小游戏走宿主 JSVM，渲染、物理、场景仍由 Godot WebGL direct 持有。
- 篮球示例没有在微信/抖音侧重写游戏业务逻辑，业务脚本主链路为 TypeScript。
- 原生平台默认小包路径为 QuickJS-ng；V8 是可选高性能/Inspector 后端。
- Windows V8 当前提交目标证据已闭合，日志包含 `runtimeBackend=v8`、`runtimeKind=embedded-js`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke 和 typed binding smoke。
- native 参数热路径已经从旧 PAPI/字符串 op 分发收敛到 `JsBradgeTypedValue` typed binding，并通过 `MethodBind::ptrcall` 进入 Godot。
- 小游戏热路径已收敛到 `web-wasm-typed-abi`，PAPI 只作为历史 baseline 或回归参考，不属于商业热路径。

不能声明：

- 当前范围最终商业级已经闭合。
- V8 已经作为 Windows/Android 当前商业可选后端完成聚合闭合。
- Android V8 当前提交目标证据已经闭合。
- iOS/macOS 或 JavaScriptCore 已经完成目标机商业验收。
- JsBradge 已经通过真实同机 benchmark 超过 Puerts 或 GodotJS。

当前最终聚合阻断项：

| 阻断项 | 当前事实 | 需要补齐 |
| --- | --- | --- |
| `native-v8-target-evidence` | Windows 已闭合；Android 缺少当前提交目标运行证据 | 打开 MuMu/Android 目标的 ADB 调试，重新执行 Android V8 证据采集，生成绑定当前提交的 `android.json` |

本轮实测命令显示：`npm.cmd run test:puerts-godotjs-final-comparison` 未通过，原因是 V8 目标证据没有完全绑定当前提交。随后执行 `npm.cmd run collect:native-v8-target-evidence`，Windows V8 证据重采成功，Android 采集失败，诊断为 MuMu ADB 调试关闭且无授权设备。

## 2. 审计依据

| 类型 | 证据 |
| --- | --- |
| 分支与提交 | `codex/high-performance-runtime`，`8d0349b0988685a1e5b52622bfdcd0aa821fb756` |
| 最终聚合报告 | `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json` |
| Puerts/GodotJS 对比报告 | `.generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json` |
| V8 目标证据报告 | `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` |
| 原生 typed binding 性能 | `.generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json` |
| 小游戏 typed ABI 性能 | `.generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json` |
| 原生构建与 artifact 新鲜度 | `.generated-checks/native-runtime-build-toolchain/native-runtime-build-toolchain.json` |
| 高性能验收口径 | `docs/project/high-performance-runtime-commercial-acceptance.md` |
| 当前商业验收索引 | `docs/project/final-commercial-acceptance-index.md` |

关键机器结论：

- `currentBaselineReadyForManualAcceptance=true`
- `finalFullPlatformCommercialClosed=false`
- `finalBlockers=["native-v8-target-evidence"]`
- `closedBaselinePlatforms=["godot-editor","wechat","douyin","windows","android"]`
- `nativeRuntimeBuildToolchain.closed=true`
- `nativeTypedBindingPerformanceReport.closed=true`
- `minigameTypedAbiPerformanceReport.closed=true`
- `nativeV8TargetEvidence.closed=false`
- `nativeV8TargetEvidence.blocking=["android"]`
- `nativeJscTargetEvidence.requiredForCurrentFinal=false`
- `nativeTargetPlatformEvidence.requiredForCurrentFinal=false`

## 3. 当前实现链路

### 3.1 原生平台 typed binding

当前原生主链路：

```text
TS 业务代码
-> 内嵌 JS runtime native callback
-> JsBradgeTypedValue 参数数组
-> JsBradgeTypedBindingRegistry
-> Godot MethodBind::ptrcall
```

关键源码：

| 文件 | 审计结论 |
| --- | --- |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` | typed thunk 签名使用 `const JsBradgeTypedValue *args`，不使用 `const Variant **args` |
| `native/jsbradge_runtime/generated/godot_typed_bindings.cpp` | 生成绑定调用 `ClassDB::get_method` 后通过 `MethodBind::ptrcall` 执行，例如 `RigidBody3D.apply_central_impulse` |
| `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp` | QuickJS 回调把 JS 值转换为 `JsBradgeTypedValue` 后调用 typed registry |
| `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp` | V8 回调使用 native callback 和 InternalField 持有 typed Godot object opaque |
| `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp` | JSC 适配代码存在，但 Apple 目标运行证据延期 |
| `tests/native-typed-binding-runtime-regression.cjs` | 禁止 generated thunk 退回 `Variant **args`、`callv`、`papi.object` 或参数热路径 `from_variant` |
| `tests/commercial-no-papi-hotpath-regression.cjs` | 商业入口禁止旧 PAPI 热路径、字符串 op 分发和默认 PAPI dispatcher |

当前仍存在的性能边界：

- JS 后端 callback 内部仍会把 JS 参数收集到 `std::vector<JsBradgeTypedValue>`，不是零分配栈内小数组。
- typed call result 当前仍用 `Variant` 返回到 JS 包装层。
- 对象 handle 已存在，但还不是完整“JS 外部对象直接持有 C++ 指针且全生命周期零拷贝”的最终形态。

这些不是当前商业基线阻断项，但会直接进入下一阶段高性能计划。

### 3.2 小游戏平台 typed ABI

当前小游戏主链路：

```text
TS 业务代码
-> 微信/抖音宿主 JSVM
-> web-wasm-typed-abi
-> Godot WebGL direct / WASM typed bridge
-> Godot 场景、物理、渲染
```

关键源码：

| 文件 | 审计结论 |
| --- | --- |
| `mini-game-host/shared-sdk/godot-typed-abi.js` | 使用 `TypedAbiBufferPool`、`Uint32Array`、`Float64Array` 编码 typed method call |
| `wechat-host/godot-typed-abi-adapter.js` | 微信侧是平台 adapter，不承载篮球业务逻辑 |
| `douyin-host/godot-typed-abi-adapter.js` | 抖音侧是平台 adapter，不承载篮球业务逻辑 |
| `tests/minigame-typed-abi-regression.cjs` | 对 typed ABI manifest、微信/抖音 adapter 和平台边界做回归约束 |

当前仍存在的性能边界：

- 小游戏 ABI 仍保留 strings / objects side table，复杂对象不是完全二进制零拷贝。
- `TypedAbiBufferPool` 当前是 JS 层对象池，后续应和 WASM 内存/批处理协议结合。
- 输入、生命周期和高频属性调用需要统一进入 typed ABI，不能只覆盖示例热点。

### 3.3 编辑器开发链路

当前已具备：

- `.ts/.js` 作为 Godot Script 资源挂载到节点脚本槽位。
- `ScriptLanguage` / `ScriptInstance` 生命周期接管。
- Inspector exports、脚本模板、资源收集、bundle manifest。
- 编辑器 REPL、热重载、源码行诊断、V8 Inspector 目标证据。
- Windows/Android 导出包与编辑器开发链路共享 typed binding 业务路径。

边界：

- JSC 只具备实现与依赖审计，缺少 iOS/macOS 目标机运行证据。
- 当前编辑器能力不是 GodotJS 全功能复刻，Worker、异步模块等 GodotJS 扩展能力没有纳入本轮范围。

## 4. Puerts 对标

Puerts 的商业核心是：TypeScript/JavaScript 作为业务脚本，通过宿主引擎 API 访问 Unity/Unreal/.NET；原生平台使用 V8/QuickJS 等后端；WebGL/小游戏使用宿主 JS VM；性能关键路径依赖生成 wrapper、静态调用路径和 WebGL/IL2CPP 优化，避免反射和动态分发成本。

当前 JsBradge 对应关系：

| Puerts 能力 | Puerts 方向 | JsBradge 当前状态 | 结论 |
| --- | --- | --- | --- |
| TS 业务主链路 | TS/JS 通过宿主 API 调 Unity/Unreal/.NET | TS 通过 generated typed facade 调 Godot 节点、资源、输入和生命周期 | 当前商业基线闭合 |
| 高性能调用 | StaticWrapper / wrapper 生成，减少反射和动态调用 | `JsBradgeTypedValue` 参数 ABI + generated thunk + `MethodBind::ptrcall` | 参数热路径闭合；返回值和分配仍可继续优化 |
| 小游戏平台 | WebGL/小游戏使用宿主 JS VM | 微信 `wechat-jsvm`，抖音 `douyin-jsvm` | 当前商业基线闭合 |
| 不重写画面 | Unity WebGL 持有渲染、物理、场景 | Godot WebGL direct 持有渲染、物理、场景 | 当前商业基线闭合 |
| 原生后端 | V8/QuickJS/Node.js 等按平台选择 | QuickJS-ng 默认，V8 可选，JSC 设计存在 | V8 聚合证据未闭合；JSC 延期 |
| 调试诊断 | V8 调试、日志、平台诊断 | REPL、热重载、V8 Inspector、启动摘要、运行时 smoke | 当前商业基线闭合 |
| 发布包 | 平台包和 JS 资源包 | 商业 release package、微信/抖音包、Windows/Android 包、包体积报告 | 当前商业基线闭合 |

差距：

- Puerts 是成熟 Unity/Unreal/.NET 生态，JsBradge 当前只覆盖 Godot 当前目标平台。
- Puerts 的性能公开文档面向真实运行环境和 wrapper 策略；JsBradge 目前只有项目内部 deterministic fixture 性能报告，没有外部同机 benchmark。
- Puerts 的 V8 后端依赖链成熟；JsBradge 当前仍临时使用 Puerts backend-v8 包作为测试源，报告中必须保留 `temporaryThirdPartyBackend=true`。

## 5. GodotJS 对标

GodotJS 的公开定位是 Godot 4.x 的 JavaScript/TypeScript 支持方案，包含 ScriptLanguage 集成、多 JS 后端、编辑器 REPL、热重载、调试等能力。

当前 JsBradge 对应关系：

| GodotJS 能力 | GodotJS 方向 | JsBradge 当前状态 | 结论 |
| --- | --- | --- | --- |
| ScriptLanguage | JS/TS 作为 Godot 脚本语言 | `.ts/.js` 可作为 Godot Script 资源挂载节点 | 当前商业基线闭合 |
| 多 JS 后端 | V8、QuickJS、JavaScriptCore、Browser JS | QuickJS-ng、V8、JSC 设计、微信/抖音宿主 JSVM | QuickJS/小游戏闭合；V8 Android 当前证据待重采；JSC 延期 |
| 编辑器 REPL | Editor REPL | 商业开发工作流与 REPL 门禁覆盖 | 当前商业基线闭合 |
| 热重载 | Hot reload | runtime observed 证据覆盖 | 当前商业基线闭合 |
| 调试 | V8/Chrome/VSCode、JSC/Safari 等方向 | V8 Inspector、QuickJS 调试工作台、源码行断点、启动诊断 | 当前商业基线闭合；不声明全后端等价 |
| Browser JS | Web/Browser JS 后端 | 微信/抖音宿主 JSVM + typed ABI | 当前商业基线闭合 |
| Worker/异步模块 | GodotJS 扩展能力 | 未纳入当前商业目标 | 不属于本轮验收 |

与 GodotJS 的关键差别：

- GodotJS 更像完整 JS/TS ScriptLanguage 生态方案。
- JsBradge 是 Puerts-like 商业发布链路，微信/抖音小游戏作为一等目标。
- 当前 JsBradge 性能优势不是“全局一定比 GodotJS 快”，而是商业热路径禁用旧 PAPI/字符串 op，核心调用进入 generated typed binding / typed ABI。
- 要证明超过 GodotJS，必须新增同机 benchmark，而不是引用 fixture ratio。

## 6. 性能审计

当前性能报告来自 deterministic CI fixture，只能证明本项目内部 typed 路径相对旧 PAPI baseline 的收益，不能证明超过 Puerts/GodotJS。

| 场景 | 新路径 | 旧 baseline | typed 平均耗时 | baseline 平均耗时 | 提升倍数 | 结论 |
| --- | --- | --- | ---: | ---: | ---: | --- |
| 原生 V8 typed binding | `native-typed-binding` | 旧 PAPI dispatch baseline | `0.004159 ms` | `0.012319 ms` | `2.962x` | 内部 fixture 中 typed 路径更快 |
| 微信小游戏 | `web-wasm-typed-abi` | 旧 PAPI dispatch baseline | `0.018478 ms` | `0.046638 ms` | `2.524x` | 内部 fixture 中 typed 路径更快 |
| 抖音小游戏 | `web-wasm-typed-abi` | 旧 PAPI dispatch baseline | `0.017478 ms` | `0.044638 ms` | `2.554x` | 内部 fixture 中 typed 路径更快 |

当前性能事实：

- `sourceCommit` 已刷新为 `8d0349b0988685a1e5b52622bfdcd0aa821fb756`。
- `finalExternalPerformanceClaimAllowed=false`。
- 原生参数 ABI 已避免 `Variant **args`、`callv`、`papi.object` 和参数热路径 `from_variant`。
- 小游戏报告中微信/抖音 `runtimeObserved=typed-abi-smoke-passed`。

下一阶段性能必须解决：

- typed return ABI，减少返回值 `Variant` 包装。
- JS callback 小参数栈数组，减少 `std::vector<JsBradgeTypedValue>` 分配。
- typed property get/set、signal connect/emit、输入和生命周期全量 typed 化。
- JS 外部对象持有 native handle / pointer 的生命周期压测。
- 小游戏 typed ABI 的 WASM memory 直写、批处理和更少 side table。
- 同机 benchmark，直接对比 JsBradge、GodotJS、Puerts 参考路径。

## 7. 包体积审计

当前包体积策略合理，但 V8 不应成为默认小包路径。

| 路径 | 定位 | 风险 |
| --- | --- | --- |
| QuickJS-ng | Windows/Android 默认小包商业路线 | 性能和 Inspector 能力弱于 V8 |
| V8 | 可选高性能/Inspector 路线 | 包体积显著增大，且当前 Android V8 当前提交证据未闭合 |
| JSC | Apple 平台后续路线 | 需要 iOS/macOS 目标机验证 |

商业建议：

- 默认发布继续使用 QuickJS-ng。
- 高性能调试包或重度逻辑包使用 V8。
- 不把 V8 打入微信/抖音小游戏包；小游戏使用宿主 JSVM。

## 8. 最终审计判断

当前准确判断是：

```text
JsBradge 当前代码和人工验收已经支撑微信、抖音、Godot 编辑器、Windows、Android 商业基线复核。
但在当前提交 8d0349b0 上，最终聚合闭合仍被 Android V8 目标证据阻断。
除非重新采集 Android V8 当前提交目标运行证据并通过聚合门禁，否则不能声明当前范围最终商业级完全闭合。
```

下一步不是改业务代码，而是补齐证据闭合：

```powershell
npm.cmd run collect:native-v8-android-device-evidence
npm.cmd run validate:native-v8-target-evidence-closed
npm.cmd run test:puerts-godotjs-final-comparison
npm.cmd run generate:commercial-acceptance-index
```

如果 Android V8 目标证据重新闭合，再重新生成本报告并提交。

## 9. 外部参考

- Puerts 官方性能文档：`https://puerts.github.io/docs/puerts/unity/performance/`
- Puerts wrapper/静态生成方向：`https://puerts.github.io/docs/puerts/unity/wrapper/`
- Puerts 官方仓库：`https://github.com/Tencent/puerts`
- GodotJS 官方仓库：`https://github.com/godotjs/GodotJS`
- GodotJS 文档入口：`https://godotjs.github.io/documentation/getting-started/`
