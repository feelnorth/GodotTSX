# JsBradge 对标 Puerts/GodotJS 最终商业审计报告

审计日期：2026-06-25

审计对象：`codex/high-performance-runtime` 分支。

审计范围：Godot 编辑器、微信小游戏、抖音小游戏、Windows、Android、QuickJS-ng 默认后端、Windows/Android V8 可选后端、小游戏宿主 JSVM、native typed binding、web-wasm-typed-abi。iOS/macOS 与依赖 Apple 目标机的 JavaScriptCore 目标运行证据不纳入本轮最终商业级验证范围。

## 1. 当前结论

当前范围可以声明：

- Godot 编辑器、微信、抖音、Windows、Android 当前范围最终商业级闭合。
- Windows/Android V8 目标证据已闭合，可作为当前范围商业可选后端验收。
- 微信/抖音小游戏使用宿主 JSVM，渲染、物理、场景仍由 Godot WebGL direct 持有，小游戏侧不重写篮球业务逻辑。
- 原生平台默认小包路径为 QuickJS-ng；V8 是可选高性能/Inspector 后端。
- 原生热路径已经进入 `native-typed-binding`，参数走固定容量 typed call frame，常用返回值走 typed return ABI，generated property/signal 已接入 typed binding。
- 小游戏热路径已经进入 `web-wasm-typed-abi`，支持 WASM memory 视图和 batch payload；PAPI 只允许作为历史 baseline。

当前范围不能声明：

- iOS/macOS 已经纳入本轮最终商业级验证范围。
- JavaScriptCore 已经完成 Apple 目标机商业验收。
- JsBradge 已经通过真实同机 benchmark 超过 Puerts 或 GodotJS。

性能声明边界：没有导入同一设备、同一运行类别、同一场景的 GodotJS/Puerts 样本时，`externalPerformanceClaimAllowed` 必须保持 `false`。

## 2. 高性能实现审计

### 2.1 原生 typed binding

当前原生主链路：

```text
TS 业务代码
-> 内嵌 JS runtime native callback
-> 固定容量 typed call frame
-> JsBradgeTypedBindingRegistry
-> Godot MethodBind::ptrcall
```

已闭合能力：

- callback 参数不再使用热路径 `std::vector<JsBradgeTypedValue>` 动态分配。
- generated thunk 禁止退回 `Variant **args`、`callv`、`papi.object` 或参数热路径 `from_variant`。
- typed return ABI 覆盖 bool、int、float、Vector3、object handle 等常用返回。
- JS wrapper 持有 native typed object handle，handle 带 generation gate，旧 wrapper 释放后会被拒绝。
- QuickJS、V8、JavaScriptCore 适配层均接入 typed object 生命周期释放路径；JSC 仍等待 Apple 目标机证据。

### 2.2 小游戏 typed ABI

当前小游戏主链路：

```text
TS 业务代码
-> 微信/抖音宿主 JSVM
-> web-wasm-typed-abi
-> Godot WebGL direct / WASM typed bridge
-> Godot 场景、物理、渲染
```

已闭合能力：

- `TypedAbiBufferPool` 支持 `WebAssembly.Memory` 或 ArrayBuffer 视图，header/numbers 直接映射 WASM memory。
- `beginTypedBatch` / `commitTypedBatch` 支持批处理 payload。
- 微信/抖音 adapter 只透传平台 dispatcher、module、wasmMemory 和 typedAbiOffset，不承载游戏业务逻辑。
- 性能报告记录 typed、batch、baselinePapi 三类指标，PAPI 不属于商业热路径。

## 3. Puerts 对标

| Puerts 商业能力 | JsBradge 当前状态 | 结论 |
| --- | --- | --- |
| TS/JS 作为业务脚本主链路 | `.ts/.js` 可挂载 Godot 节点，编辑器/原生/小游戏统一走 TS 业务资源 | 当前范围闭合 |
| StaticWrapper / 高性能 wrapper | generated typed binding + `MethodBind::ptrcall` + typed return ABI | 当前范围闭合 |
| 原生多 JS 后端 | QuickJS-ng 默认，V8 可选，JSC 实现存在但 Apple 证据延期 | 当前范围闭合到 Windows/Android |
| 小游戏平台使用宿主 JSVM | 微信 `wechat-jsvm`、抖音 `douyin-jsvm` | 当前范围闭合 |
| 不重绘游戏画面 | Godot WebGL direct 持有渲染、物理、场景 | 当前范围闭合 |
| 性能公开声明 | 必须依赖同机 benchmark | 未导入外部样本前不能声明超过 Puerts |

## 4. GodotJS 对标

| GodotJS 能力 | JsBradge 当前状态 | 结论 |
| --- | --- | --- |
| ScriptLanguage 集成 | `.ts/.js` 可作为 Godot Script 资源挂载节点 | 当前范围闭合 |
| 编辑器开发链路 | Inspector exports、模板、REPL、热重载、调试面板、源码诊断 | 当前范围闭合 |
| 多后端 | QuickJS-ng、V8、JSC 设计、小游戏宿主 JSVM | Apple 目标证据延期 |
| 引擎 API 绑定 | generated typed API、typed property/signal、typed return | 当前范围闭合 |
| 性能比较 | 已建立外部 benchmark 导入器 | 未导入同机样本前不能声明超过 GodotJS |

JsBradge 与 GodotJS 的定位差异：GodotJS 更像完整 JS/TS ScriptLanguage 生态；JsBradge 当前目标是 Puerts-like 商业发布链路，微信/抖音小游戏作为一等目标，同时在商业热路径上约束 typed binding / typed ABI。

## 5. 性能预算

当前性能报告是 deterministic fixture，只能证明本项目内部 typed 路径相对旧 PAPI baseline 的收益。

| 场景 | 新路径 | baseline | 预算 |
| --- | --- | --- | --- |
| 原生 typed binding | `native-typed-binding` | 旧 PAPI baseline | `speedup >= 2.5` |
| 微信小游戏 | `web-wasm-typed-abi` | 旧 PAPI baseline | `speedup >= 2.2` |
| 抖音小游戏 | `web-wasm-typed-abi` | 旧 PAPI baseline | `speedup >= 2.2` |

新增门禁：

```powershell
npm.cmd run test:high-performance-commercial-next
```

该门禁会同时覆盖 native 构建工具链、无分配 callback、typed return、property/signal、object lifetime、小游戏 batch ABI、benchmark 边界和性能预算。

## 6. 验收边界

可以验收：

- 微信、抖音、Windows、Android、Godot 编辑器当前范围商业级。
- QuickJS-ng 默认后端。
- Windows/Android V8 可选后端。
- `native-typed-binding` 与 `web-wasm-typed-abi` 内部性能预算。
- 同机 benchmark 导入器的 schema、来源记录和声明开关。

不能验收：

- iOS/macOS 或 Apple/JSC 目标机商业闭合。
- 没有同机 GodotJS/Puerts 样本时的外部性能领先结论。
- 任何 PAPI fallback、字符串 op 分发或小游戏侧业务重写重新进入商业热路径。

## 7. 复验命令

```powershell
npm.cmd run test:high-performance-commercial-next
npm.cmd run test:high-performance-runtime-commercial-docs
npm.cmd run test:commercial-source-chinese-readability
npm.cmd run validate:native-v8-target-evidence-closed
```

最终通知验收前，还必须按最终商业验收索引执行当前状态门禁，确保 `.generated-checks` 绑定当前 `HEAD`。
