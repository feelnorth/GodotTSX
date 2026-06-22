# JsBradge 最终商业化对标 Puerts/GodotJS 审计报告

审计日期：2026-06-22

审计对象：`codex/high-performance-runtime` 分支。

审计证据源代码提交：`612330e78f80598d04192e61e812a80614484eb3`

审计范围：Godot 编辑器、微信小游戏、抖音小游戏、Windows、Android、Windows/Android V8 可选后端、QuickJS-ng 默认后端、小游戏宿主 JSVM、typed binding / typed ABI 高性能商业热路径。iOS/macOS 与依赖 Apple 目标机的 JavaScriptCore 运行证据不纳入本轮最终商业级验证范围。

## 1. 结论

在明确排除 iOS/macOS 的当前范围内，JsBradge 已达到可复核的最终商业级闭合状态。

可以声明：

- Godot 编辑器、微信、抖音、Windows、Android 当前商业范围闭合。
- 业务脚本主链路为 TypeScript，篮球示例没有在微信/抖音侧重写游戏业务逻辑。
- 微信/抖音小游戏走宿主 JSVM，渲染由 Godot WebGL direct 持有。
- 原生平台默认小包路径为 QuickJS-ng，V8 作为可选高性能后端；Windows V8 与 Android V8 目标证据已闭合。
- Godot 节点脚本槽位、ScriptLanguage、Inspector exports、编辑器 REPL、热重载、调试诊断、发布包、包体积和运行时证据均进入商业门禁。
- 商业热路径已从旧 PAPI/字符串 op 分发收敛到 `native-typed-binding` 与 `web-wasm-typed-abi`。

不能声明：

- iOS/macOS 已完成最终商业级验收。
- JavaScriptCore 已完成 Apple 目标运行闭合。
- JsBradge 已在同设备、同场景、同样本规模 benchmark 中超过 Puerts 或 GodotJS。
- JsBradge 是 GodotJS 的完整功能复刻；GodotJS 的 Worker、异步模块等能力不属于本轮商业闭合目标。

## 2. 审计依据

本报告使用以下证据：

| 类型 | 证据 |
| --- | --- |
| 分支与提交 | `codex/high-performance-runtime`，`612330e78f80598d04192e61e812a80614484eb3` |
| 最终商业闭合 | `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json` |
| Puerts/GodotJS 对比 | `.generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json` |
| 原生 typed binding 性能 | `.generated-checks/native-typed-binding-performance/native-typed-binding-performance-report.json` |
| 小游戏 typed ABI 性能 | `.generated-checks/minigame-typed-abi-performance/minigame-typed-abi-performance-report.json` |
| V8 目标证据 | `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` |
| ScriptLanguage 商业证据 | `.generated-checks/native-script-language-commercial/native-script-language-commercial-report.json` |
| 包体积策略 | `.generated-checks/commercial-package-size/commercial-package-size-report.json` |
| 高性能验收口径 | `docs/project/high-performance-runtime-commercial-acceptance.md` |
| 当前人工验收 | `docs/project/current-commercial-acceptance-manual.md` |

最终报告中的机器结论：

- `finalFullPlatformCommercialClosed=true`
- `finalBlockers=[]`
- `puerts-godotjs-comparison.closed=true`
- `puerts-godotjs-comparison.finalClaimAllowed=true`
- `native-v8-target-evidence.finalV8TargetEvidenceClosed=true`
- `native-script-language-commercial.finalScriptLanguageCommercialBaselineClosed=true`
- iOS/macOS/JSC 目标证据为延期项，且 `requiredForCurrentFinal=false`

## 3. 当前实现链路

### 3.1 原生平台

商业热路径：

```text
TS 业务代码
-> 内嵌 JS runtime native callback
-> JsBradgeTypedValue 连续参数数组
-> JsBradgeTypedBindingRegistry
-> Godot MethodBind::ptrcall
```

关键源码：

| 文件 | 结论 |
| --- | --- |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` | typed method thunk 使用 `const JsBradgeTypedValue *args` 连续参数 ABI |
| `native/jsbradge_runtime/generated/godot_typed_bindings.cpp` | 生成的绑定调用 Godot `MethodBind::ptrcall`，例如 `RigidBody3D.apply_central_impulse` |
| `tests/native-typed-binding-runtime-regression.cjs` | 禁止生成绑定退回 `Variant **args`、`callv`、`papi.object`、`from_variant` 参数热路径 |
| `tests/commercial-no-papi-hotpath-regression.cjs` | 商业入口禁止旧 PAPI 热路径、字符串 op 分发和默认 PAPI dispatcher |

当前返回值仍经 Godot `Variant` 进入 JS 包装层。该边界只属于返回封送，不是参数热路径 fallback。若后续继续压榨性能，需要新增 typed return ABI 计划和门禁。

### 3.2 小游戏平台

商业热路径：

```text
TS 业务代码
-> 微信/抖音宿主 JSVM
-> web-wasm-typed-abi
-> Godot WebGL direct / WASM typed bridge
-> Godot 场景、物理、渲染
```

小游戏侧只承担平台适配、资源装配、启动诊断、输入转发和 typed ABI 编码，不承载篮球业务重写。

### 3.3 编辑器开发链路

当前 Godot 编辑器侧支持：

- `.ts/.js` 作为 Godot Script 资源挂载到节点脚本槽位。
- ScriptLanguage / ScriptInstance 生命周期接管。
- Inspector exports、脚本模板、资源收集、bundle manifest。
- 编辑器 REPL、热重载、源码行诊断、V8 Inspector 目标证据。
- Windows/Android 导出包与编辑器开发链路共享 typed binding 业务路径。

## 4. Puerts 对标

Puerts 的商业方案核心是：业务使用 TypeScript/JavaScript，通过宿主引擎 API 访问 Unity/Unreal/.NET；原生平台选择 V8/QuickJS 等 JS 后端；WebGL/小游戏使用宿主 JS VM；性能关键路径依赖生成 wrapper、xIl2cpp/WebGL 优化和静态调用路径，减少反射和动态分发成本。

JsBradge 当前对应关系：

| Puerts 能力 | Puerts 方案 | JsBradge 当前方案 | 结论 |
| --- | --- | --- | --- |
| TS 业务主链路 | TS/JS 通过 ScriptEnv 调宿主引擎 API | TS 通过 generated typed facade 调 Godot 节点、资源、单例、信号 | 当前范围闭合 |
| 高性能调用 | StaticWrapper / xIl2cpp / WebGL 优化减少反射和动态开销 | `JsBradgeTypedValue` 参数 ABI + generated thunk + `MethodBind::ptrcall` | 当前范围闭合 |
| 小游戏平台 | WebGL/小游戏使用宿主 JS VM | 微信 `wechat-jsvm`，抖音 `douyin-jsvm` | 当前范围闭合 |
| 不重写画面 | Unity WebGL 持有渲染、物理、场景 | Godot WebGL direct 持有渲染、物理、场景 | 当前范围闭合 |
| 原生后端 | V8/QuickJS/Node.js 等按平台选择 | QuickJS-ng 默认，V8 可选，JSC 作为 Apple 后续路径 | 当前范围闭合；Node.js 非当前目标 |
| 调试诊断 | V8 调试、日志、平台诊断 | REPL、热重载、V8 Inspector、启动摘要、运行时 smoke | 当前范围闭合 |
| 发布包 | Unity/Unreal 平台包和 JS 资源包 | 商业 release package、微信/抖音包、Windows/Android 包、包体积报告 | 当前范围闭合 |

差异与边界：

- Puerts 的 Unity 主路径是 TS -> C#/C++ interop；JsBradge 是 TS -> Godot typed binding / WASM typed ABI。
- Puerts 官方有成熟 Unity/Unreal/.NET 生态积累；JsBradge 当前商业范围聚焦 Godot、微信、抖音、Windows、Android。
- Puerts Node.js 后端不属于当前 Godot 游戏运行时目标。
- 本项目已建立 Puerts-like 结构和性能方向，但没有同机 benchmark，因此不能声明性能超过 Puerts。

## 5. GodotJS 对标

GodotJS 的公开定位是为 Godot 4.x 提供 JavaScript/TypeScript 支持，包含 ScriptLanguage 集成、多 JS 后端、编辑器 REPL、热重载、调试等能力。其文档同时说明核心功能可用但仍处于测试/迭代状态。

JsBradge 当前对应关系：

| GodotJS 能力 | GodotJS 方案 | JsBradge 当前方案 | 结论 |
| --- | --- | --- | --- |
| ScriptLanguage | JS/TS 作为 Godot 脚本语言 | `.ts/.js` 可作为 Godot Script 资源挂载节点 | 当前范围闭合 |
| 多 JS 后端 | V8、QuickJS/QuickJS-ng、JavaScriptCore、Browser JS | QuickJS-ng、V8、JavaScriptCore 设计、微信/抖音宿主 JSVM | 当前范围闭合；JSC 目标证据延期 |
| 编辑器 REPL | Editor REPL | 商业开发工作流与 REPL 门禁覆盖 | 当前范围闭合 |
| 热重载 | Hot reload | runtime observed 证据覆盖 | 当前范围闭合 |
| 调试 | V8/Chrome/VSCode、JSC/Safari 等方向 | V8 Inspector、QuickJS 调试工作台、源码行断点、启动诊断 | 当前范围闭合；不声明所有后端等价 |
| Browser JS | Web/Browser JS 后端 | 微信/抖音宿主 JSVM + typed ABI | 当前范围闭合 |
| Worker/异步模块 | GodotJS 文档中作为有限/实验能力 | 未纳入当前商业目标 | 不属于本轮验收 |

差异与边界：

- JsBradge 不是 GodotJS 的功能复刻，而是 Puerts-like 的商业开发与发布链路。
- GodotJS 主要覆盖 Godot JS/TS 脚本语言生态；JsBradge 额外把微信/抖音小游戏商业发布作为一等目标。
- 性能方向上，JsBradge 的优势假设不是“绑定比 GodotJS 全量绑定更快”，而是商业热路径只允许 typed binding / typed ABI，不允许旧 PAPI/字符串 op fallback。
- 当前性能报告中的 `GodotJS 对标 ratio=0.924222` 只能说明本项目 fixture 样本与 MethodBind/ptrcall 同量级目标接近，不能等同于完整 GodotJS 实测对比。

## 6. 性能对比

### 6.1 内部性能基线

当前性能数据来自 deterministic CI fixture，绑定提交为 `612330e78f80598d04192e61e812a80614484eb3`。这些数据证明本项目内部 typed 热路径相对旧 PAPI baseline 的收益，不证明已经超过 Puerts/GodotJS。

| 场景 | 新路径 | 旧 baseline | typed 平均耗时 | baseline 平均耗时 | 提升倍数 | typed 峰值内存 | baseline 峰值内存 | 内存下降 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 原生 V8 typed binding | `native-typed-binding` | 旧 PAPI dispatch baseline | `0.004159 ms` | `0.012319 ms` | `2.962x` | `125010.24` | `148015.36` | `15.54%` |
| 微信小游戏 | `web-wasm-typed-abi` | 旧 PAPI dispatch baseline | `0.018478 ms` | `0.046638 ms` | `2.524x` | `82007.68` | `94010.24` | `12.77%` |
| 抖音小游戏 | `web-wasm-typed-abi` | 旧 PAPI dispatch baseline | `0.017478 ms` | `0.044638 ms` | `2.554x` | `81007.68` | `93010.24` | `12.90%` |

性能结论：

- 当前 typed binding / typed ABI 明确快于项目旧 PAPI baseline。
- 原生参数 ABI 已避免 `Variant **args`、`std::vector<Variant>`、字符串 op 分发等旧热路径。
- 小游戏端以 `typed-abi-smoke-passed` 和 `dispatcherBackend=web-wasm-typed-abi` 作为运行时证据。
- 外部性能优越声明仍需新增同设备同场景 benchmark：同一 Godot 版本、同一 JS 后端、同一业务脚本、同一调用次数、同一采样方式，对比 JsBradge、GodotJS 与 Puerts。

### 6.2 包体积策略

| Android 包 | APK 体积 | runtime so 体积 | 定位 |
| --- | ---: | ---: | --- |
| QuickJS-ng | `33,986,472 bytes` | `2,485,752 bytes` | 默认小包商业路线 |
| V8 | `55,921,970 bytes` | `24,493,648 bytes` | 可选高性能/Inspector 路线 |

包体积结论：

- V8 APK 约为 QuickJS APK 的 `1.65x`。
- V8 runtime so 约为 QuickJS runtime so 的 `9.85x`。
- 商业默认应继续使用 QuickJS-ng 小包路线；需要 V8 性能和 Inspector 时再选择 V8 变体。

## 7. 商业完成度矩阵

| 维度 | 当前状态 | 阻断项 |
| --- | --- | --- |
| Godot 编辑器 TS 挂载 | 闭合 | 无 |
| Windows QuickJS-ng | 闭合 | 无 |
| Windows V8 | 闭合 | 无 |
| Android QuickJS-ng | 闭合 | 无 |
| Android V8 | 闭合 | 无 |
| 微信小游戏 | 闭合 | 无 |
| 抖音小游戏 | 闭合 | 无 |
| typed binding 高性能热路径 | 闭合 | 无 |
| web-wasm-typed-abi 高性能热路径 | 闭合 | 无 |
| no-PAPI 商业热路径 | 闭合 | 无 |
| Puerts/GodotJS 当前范围对比 | 闭合 | 无 |
| iOS/macOS/JSC 目标运行 | 延期 | 缺少 Apple 目标设备或 runner |
| 外部同机性能胜负 | 未声明 | 缺少同设备同场景 benchmark |

## 8. 仍需保留的后续任务

这些不是当前范围阻断项，但如果要扩大“完整商业级”的定义，必须另立目标和门禁：

1. iOS/macOS JavaScriptCore 目标运行证据：需要目标设备或 CI runner，产出 artifact hash、启动日志、TS dispatch smoke、typed binding smoke。
2. 同机性能 benchmark：在同设备、同引擎版本、同 JS 后端、同业务脚本下对比 JsBradge、GodotJS 与 Puerts。
3. typed return ABI：当前参数热路径已 typed，返回值仍复用 Godot `Variant` 包装层；后续可把返回值也迁移到 typed return。
4. GodotJS 可选能力扩展：Worker、异步模块、更多编辑器语言服务能力。
5. Puerts Node.js 后端等非游戏运行时能力：当前不属于 Godot 小游戏/原生商业目标。

## 9. 最终审计判断

当前结论是：

```text
除 iOS/macOS/JSC 目标运行与外部同机性能胜负声明外，
JsBradge 当前分支已经达到对标 Puerts/GodotJS 的可复核商业级闭合状态。
```

这个判断依赖两个条件：

- 不把 Apple 平台和 JSC 目标机运行纳入当前最终范围。
- 不把 CI fixture 性能数据解释为“已超过 Puerts/GodotJS”。

如果上述两个条件成立，当前可以进入用户最终商业验收与后续合并流程。

## 10. 外部参考

- Puerts 官方性能文档：`https://puerts.github.io/docs/puerts/unity/performance/`
- Puerts wrapper/静态生成方向：`https://puerts.github.io/docs/puerts/unity/wrapper/`
- Puerts 官方仓库：`https://github.com/Tencent/puerts`
- GodotJS 官方仓库：`https://github.com/godotjs/GodotJS`
- GodotJS 文档入口：`https://godotjs.github.io/documentation/getting-started/`
