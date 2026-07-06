# JsBradge 性能与包体积说明

## QuickJS-ng 默认运行时策略

QuickJS-ng 是 Windows、Android 当前默认原生运行时。它承担默认发布链路的稳定性和包体积基线，但不再用“必然小于 V8”作为商业门禁。Android APK 和 runtime 的真实差值由 `.generated-checks/commercial-package-size/commercial-package-size-report.json` 的 `android.comparison` 记录。

## V8 可选高性能包策略

V8 提供更强的高性能和 Inspector 调试能力。商业发布中 V8 应作为独立可选变体，必须通过目标设备证据证明 `runtimeBackend=v8`、`dispatcherBackend=native-typed-binding`、TS dispatch smoke、typed binding smoke 和 APK/runtime artifact hash 匹配。V8 是否比 QuickJS-ng 更大取决于架构、裁剪和当前构建产物，结论必须来自当前包体积报告，不能写死。

## JavaScriptCore Apple 系统运行时策略

iOS、macOS 方向优先使用系统 JavaScriptCore，避免把 V8 动态库打入 Apple 包。最终闭环需要 Apple 目标运行证据，而不是本地静态检查。

## 性能声明边界

当前 typed binding 与 web-wasm typed ABI 性能报告只能证明 JsBradge 自身基线。没有同设备、同场景、同数据规模基准时，不允许声明优于 Puerts 或 GodotJS。

原生 soak 性能报告路径已经统一为 `native-typed-binding-soak-performance`，用于证明当前 `native-typed-binding` 在真实 Godot headless 负载下的 dispatch 与内存趋势。旧 `native-papi-performance` 路径不再作为商业公开入口保留。

## 验证命令

```powershell
npm.cmd run test:commercial-package-size-report
npm.cmd run test:native-typed-binding-soak-performance-report
npm.cmd run test:native-typed-binding-performance-report
npm.cmd run test:minigame-typed-abi-performance-report
```
