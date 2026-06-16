# JsBradge 性能与包体积说明

## QuickJS-ng 默认小包策略

QuickJS-ng 是 Windows、Android 当前默认原生运行时。它的 Android runtime 体积更小，适合作为商业项目默认包。包体积证据由 `.generated-checks/commercial-package-size/commercial-package-size-report.json` 记录。

## V8 可选高性能包策略

V8 提供更强的高性能和 Inspector 调试能力，但 Android `.so` 和 APK 体积明显大于 QuickJS-ng。商业发布中 V8 应作为独立可选变体，必须通过目标设备证据证明，而不是替换默认小包策略。

## JavaScriptCore Apple 系统运行时策略

iOS、macOS 优先使用系统 JavaScriptCore，避免把 V8 动态库打入 Apple 包。最终闭环需要 Apple 目标运行证据，而不是仅凭本地静态检查。

## 性能声明边界

当前 native PAPI 和 web-wasm PAPI 性能报告只能证明 JsBradge 自身基线。没有同设备、同场景、同数据规模基准时，不允许把这些指标声明为优于 Puerts 或 GodotJS。

## 验证命令

```powershell
npm.cmd run test:commercial-package-size-report
npm.cmd run test:native-papi-performance-report
npm.cmd run test:web-wasm-papi-performance-report
```

