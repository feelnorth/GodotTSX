# 最终商业证据包清单

> 本文档由 `tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs` 生成。
> 它只定义完整最终商业级闭合需要提交和验证的证据包，不表示当前已经闭合。

## 总入口

- 证据输入预检：`npm run preflight:commercial-final-evidence-package`
- 预检报告：`.generated-checks/commercial-final-acceptance/final-evidence-preflight.json`、`.generated-checks/commercial-final-acceptance/final-evidence-preflight.md`
- 证据包预检：`npm run validate:commercial-final-evidence-package`
- 最终闭合判断：`npm run validate:commercial-final-closure`

## 证据分组

| 证据组 | 平台 | 必填输入 | 可选输入 | 采集/验证命令 | 严格闭合命令 | 验收标准 |
| --- | --- | --- | --- | --- | --- | --- |
| `current-baseline-manual-recheck` | wechat, douyin, windows, android | `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json#/manualAcceptanceChecklist` | - | `npm run test:commercial-final-acceptance-report`<br>`npm run test:commercial-final-current-state` | `npm run test:commercial-final-acceptance-report` | 最终商业验收报告必须包含微信、抖音、Windows、Android 的人工复核清单，且每项包含包或产物、复核步骤、期望信号和拒绝条件。 |
| `native-runtime-backend-dependencies` | windows, android, ios, macos | `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_ROOTS` | `JSBRADGE_NATIVE_RUNTIME_DEPENDENCY_REPORT_DIR` | `npm run generate:native-runtime-backend-dependencies`<br>`npm run validate:native-runtime-backend-dependencies-closed` | `npm run validate:native-runtime-backend-dependencies-closed` | V8/JSC 依赖可被扫描器发现；V8 必须包含 v8.h、libplatform.h、Windows x64 COFF/PE 可链接库和 Android arm64-v8a ar/ELF 可链接库；JSC 必须包含 JavaScriptCore framework/header 证据，且 framework binary 为 x64+arm64 Mach-O。 |
| `native-runtime-backend-implementation` | native-runtime | `.generated-checks/native-runtime-backend-implementation/native-runtime-backend-implementation.json#/finalCommercialImplementationClosed` | - | `npm run test:native-runtime-backend-implementation`<br>`npm run validate:native-runtime-backend-implementation-closed` | `npm run validate:native-runtime-backend-implementation-closed` | QuickJS-ng、V8、JavaScriptCore 必须均具备真实 NativeJsRuntimeBackend 适配类、selector 接入、构建链路、运行门禁和 no-fallback 选择证据；该项只证明仓库内实现闭合，V8/JSC 的 SDK 依赖和目标运行证据仍由独立证据组闭合。 |
| `native-v8-target-evidence` | windows, android | `JSBRADGE_NATIVE_V8_TARGET_EVIDENCE_DIR` | - | `npm run collect:native-v8-target-evidence`<br>`npm run collect:native-v8-windows-target-evidence`<br>`npm run collect:native-v8-android-device-evidence`<br>`npm run validate:native-v8-target-evidence`<br>`npm run validate:native-v8-target-evidence-closed` | `npm run validate:native-v8-target-evidence-closed` | Windows/Android 均有 V8 构建产物、artifact SHA256、runtimeBackend=v8 启动日志和 TS dispatch smoke；TS dispatch smoke 必须证明 basketball-shoot 进入 BasketballController.onPointerPressed；Windows 证据必须为 targetArchitecture=x64 且 SDK 库为 COFF/PE x64，Android 证据必须为 targetArchitecture=arm64-v8a 且 SDK 库为 ar/ELF arm64。 evidence JSON 必须包含 sourceAudit.collectedBy、sourceAudit.artifactSha256、sourceAudit.startupLogSha256 和 sourceAudit.startupLogBytes，且验证器会用 artifact 与启动日志重新计算 hash。 sourceAudit.collectorCommand 必须以 `node tools/native-v8-target-evidence/collect-evidence.cjs` 开头。 |
| `native-jsc-target-evidence` | ios, macos | `JSBRADGE_NATIVE_JSC_TARGET_EVIDENCE_DIR` | - | `npm run collect:native-jsc-target-evidence`<br>`npm run collect:native-jsc-ios-target-evidence`<br>`npm run collect:native-jsc-macos-target-evidence`<br>`npm run validate:native-jsc-target-evidence`<br>`npm run validate:native-jsc-target-evidence-closed` | `npm run validate:native-jsc-target-evidence-closed` | iOS/macOS 均有 JavaScriptCore 目标启动记录、artifact SHA256、runtimeBackend=javascriptcore 启动日志和 TS dispatch smoke；TS dispatch smoke 必须证明 basketball-shoot 进入 BasketballController.onPointerPressed；iOS 证据必须为 targetArchitecture=arm64 且 .ipa 内 .app 可执行文件为 arm64 Mach-O，macOS 证据必须为 targetArchitecture=universal 且 .app/Contents/MacOS 可执行文件为 x64+arm64 Mach-O。 evidence JSON 必须包含 sourceAudit.collectedBy、sourceAudit.artifactSha256、sourceAudit.startupLogSha256 和 sourceAudit.startupLogBytes，且验证器会用 artifact 与启动日志重新计算 hash。 sourceAudit.collectorCommand 必须以 `node tools/native-jsc-target-evidence/collect-evidence.cjs` 开头。 |
| `native-target-platform-evidence` | ios, macos | `JSBRADGE_NATIVE_TARGET_EVIDENCE_DIR` | - | `npm run collect:native-target-platform-evidence`<br>`npm run collect:native-target-ios-evidence`<br>`npm run collect:native-target-macos-evidence`<br>`npm run validate:native-target-platform-evidence`<br>`npm run validate:native-target-platform-evidence-closed` | `npm run validate:native-target-platform-evidence-closed` | iOS/macOS 均有真实目标设备或目标机启动记录、artifact SHA256、runtimeBackend=quickjs-ng 启动日志和 TS dispatch smoke；TS dispatch smoke 必须证明 basketball-shoot 进入 BasketballController.onPointerPressed；iOS 证据必须为 targetArchitecture=arm64 且 .ipa 内 .app 可执行文件为 arm64 Mach-O，macOS 证据必须为 targetArchitecture=universal 且 .app/Contents/MacOS 可执行文件为 x64+arm64 Mach-O。 evidence JSON 必须包含 sourceAudit.collectedBy、sourceAudit.artifactSha256、sourceAudit.startupLogSha256 和 sourceAudit.startupLogBytes，且验证器会用 artifact 与启动日志重新计算 hash。 sourceAudit.collectorCommand 必须以 `node tools/native-target-platform-evidence/collect-evidence.cjs` 开头。 |

## 声明规则

- 上述证据组全部闭合之前，不得声明完整最终商业级已闭合。
- `validate:commercial-final-evidence-package` 只证明证据包齐全；最终是否可以对外声明仍以 `validate:commercial-final-closure` 为准。
- 模板、示例 JSON、headless 检查、静态导出检查不能替代真实目标运行证据。
