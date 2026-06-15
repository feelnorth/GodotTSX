# 最终商业架构闭合实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 JsBradge 推进到对标 Puerts/GodotJS 的最终商业级方案，直到最终报告允许通知验收。

**Architecture:** 原生/编辑器/Windows/Android 继续以 `TS -> C++ Runtime -> Native Godot PAPI Dispatcher -> Godot` 为主路径；微信/抖音保持宿主 JSVM + Godot WebGL direct，并以 `web-wasm-cpp` dispatcher 作为热路径证据。V8 与 JavaScriptCore 只有在目标运行证据闭合后，才能从“已实现后端”升级为“商业可选后端”。

**Tech Stack:** Godot 4.6 GDExtension、SCons、QuickJS-ng、V8、JavaScriptCore、TypeScript、Node.js 门禁、微信/抖音小游戏宿主 JSVM、Android adb、iOS/macOS 目标 runner。

---

## 当前证据基线

- 当前权威门禁：`npm.cmd run test:commercial-final-current-state`。
- 当前最终状态：`finalFullPlatformCommercialClosed=false`，不能通知最终验收。
- 当前已闭合基线平台：Godot 编辑器、微信、抖音、Windows、Android。
- 当前 V8 Windows 目标证据已可在本机重新采集并闭合；Android V8 仍需要真实 `arm64-v8a` 主 ABI 且 `ro.dalvik.vm.native.bridge` 为空的设备。
- 当前本机 adb 设备 `emulator-5554` 是 `ro.product.cpu.abi=x86_64` 且 `ro.dalvik.vm.native.bridge=libnb.so`，不能作为 Android V8 商业目标证据。
- iOS/macOS 与 JavaScriptCore 仍需要 Apple 目标环境或 runner 产生真实启动日志、TS dispatch smoke 和 PAPI dispatch smoke。

## 文件结构

- Modify: `docs/superpowers/plans/2026-06-16-final-commercial-architecture-closure.md`
  - 记录最终商业架构闭合的执行任务、证据边界和验收命令。
- Read: `docs/project/commercial-acceptance-boundary.json`
  - 权威商业边界和最终阻塞项来源。
- Read: `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`
  - 当前最终报告，生成文件不提交。
- Read: `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json`
  - V8 目标证据状态，生成文件不提交。
- Read: `tools/native-v8-target-evidence/collect-android-device-evidence.cjs`
  - Android V8 真实设备采集器和 x86/native bridge 拒绝规则。
- Read: `tools/native-jsc-target-evidence/*`
  - JavaScriptCore 目标证据采集器和校验器。
- Read: `tools/native-target-platform-evidence/*`
  - iOS/macOS 默认 QuickJS-ng 目标证据采集器和校验器。
- Read: `tools/web-wasm-papi-performance/report-writer.cjs`
  - 微信/抖音 `web-wasm-cpp` 热路径性能与 runtime-observed smoke 证据。

### Task 1: 刷新 Windows V8 目标证据并收窄 V8 阻塞

**Files:**
- Generated: `.generated-checks/native-v8-target-evidence/input/windows.json`
- Generated: `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json`
- Generated: `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`

- [x] **Step 1: 重新采集 Windows V8 目标证据**

Run:

```powershell
npm.cmd run collect:native-v8-windows-target-evidence
```

Expected: 输出包含 `已采集原生 V8 Windows 目标证据`，并写入 `.generated-checks/native-v8-target-evidence/input/windows.json`。

- [x] **Step 2: 验证 V8 目标证据规则**

Run:

```powershell
npm.cmd run test:native-v8-target-evidence
```

Expected: 输出包含 `原生 V8 目标严格证据回归门禁通过`。

- [x] **Step 3: 生成默认 V8 目标证据报告**

Run:

```powershell
npm.cmd run validate:native-v8-target-evidence
```

Expected: `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json` 中 `platforms.windows.closed=true`，`platforms.android.closed=false`，`platforms.android.reason=尚无 Android V8 目标运行证据包。`

- [x] **Step 4: 刷新最终商业当前状态报告**

Run:

```powershell
npm.cmd run test:commercial-final-current-state
```

Expected: 命令退出码为 0；最终报告继续显示 `finalFullPlatformCommercialClosed=false`，但 V8 阻塞详情只剩 Android，不再因为 Windows `sourceCommit` 过期失败。

Observed: `npm.cmd run test:commercial-final-current-state` 已在提交 `eaac7525d3367e4a5bf26f722a133b9e2dc5cd61` 后通过；最终报告显示 `nativeV8TargetEvidence.blocking=["android"]`。

### Task 2: Android V8 真实目标证据闭合

**Files:**
- Generated: `.generated-checks/native-v8-target-evidence/input/android.json`
- Generated: `.generated-checks/native-v8-target-evidence/input/logs/android-v8-startup.log`
- Generated: `.generated-checks/native-v8-target-evidence/input/_diagnostics/*.json`

- [x] **Step 1: 预检 Android 设备 ABI**

Run:

```powershell
adb devices
adb -s <serial> shell getprop ro.product.cpu.abi
adb -s <serial> shell getprop ro.dalvik.vm.native.bridge
```

Expected for closure: `ro.product.cpu.abi=arm64-v8a` and `ro.dalvik.vm.native.bridge` is empty.  
Reject: `ro.product.cpu.abi=x86_64` or `ro.dalvik.vm.native.bridge=libnb.so`。

Observed: 当前本机设备为 `emulator-5554`，`ro.product.cpu.abi=x86_64`，`ro.dalvik.vm.native.bridge=libnb.so`；该设备已被判定为不可用于 Android V8 商业目标证据闭合。

- [ ] **Step 2: 在真实 arm64-v8a 设备上采集 Android V8 证据**

Run:

```powershell
$env:JSBRADGE_ANDROID_V8_SERIAL='<serial>'
npm.cmd run collect:native-v8-android-device-evidence -- --serial $env:JSBRADGE_ANDROID_V8_SERIAL
```

Expected: 生成 `.generated-checks/native-v8-target-evidence/input/android.json`，其中 `startupDiagnostics.runtimeBackend.engine=v8`、`startupDiagnostics.dispatcherBackend=native-cpp`、`papiDispatchSmoke.result=ok`、`apkRuntimeEntry.matchesRuntimeArtifact=true`。

- [ ] **Step 3: 闭合 V8 目标证据**

Run:

```powershell
npm.cmd run validate:native-v8-target-evidence
npm.cmd run validate:native-v8-target-evidence-closed
```

Expected: `finalV8TargetEvidenceClosed=true`，Windows 和 Android 均 `closed=true`。

### Task 3: JavaScriptCore iOS/macOS 目标证据闭合

**Files:**
- Generated: `.generated-checks/native-jsc-target-evidence/input/ios.json`
- Generated: `.generated-checks/native-jsc-target-evidence/input/macos.json`
- Generated: `.generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json`

- [ ] **Step 1: 在 Apple 目标环境构建 JSC 后端**

Run on Apple target runner:

```powershell
npm.cmd run collect:native-jsc-ios-target-evidence
npm.cmd run collect:native-jsc-macos-target-evidence
```

Expected: iOS 和 macOS 证据均包含 `runtimeBackend=javascriptcore`、`runtimeKind=embedded-js`、`dispatcherBackend=native-cpp`。

- [ ] **Step 2: 验证 JSC smoke**

Run:

```powershell
npm.cmd run collect:native-jsc-target-evidence
npm.cmd run validate:native-jsc-target-evidence-closed
```

Expected: `finalJscTargetEvidenceClosed=true`，并且 TS dispatch smoke 证明 `basketball-shoot` 进入 `BasketballController.onPointerPressed`，PAPI dispatch smoke 证明 `papi.node.get` 经由 `native-cpp` 访问 `BasketballController` 且 `result=ok`。

### Task 4: iOS/macOS 默认 QuickJS-ng 原生目标证据闭合

**Files:**
- Generated: `.generated-checks/native-target-platform-evidence/input/ios.json`
- Generated: `.generated-checks/native-target-platform-evidence/input/macos.json`
- Generated: `.generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json`

- [ ] **Step 1: 在 Apple 目标环境采集默认原生目标证据**

Run on Apple target runner:

```powershell
npm.cmd run collect:native-target-ios-evidence
npm.cmd run collect:native-target-macos-evidence
```

Expected: iOS 和 macOS 证据均包含 `runtimeBackend=quickjs-ng`、`runtimeKind=embedded-js`、`dispatcherBackend=native-cpp`。

- [ ] **Step 2: 闭合默认原生目标平台证据**

Run:

```powershell
npm.cmd run collect:native-target-platform-evidence
npm.cmd run validate:native-target-platform-evidence-closed
```

Expected: `finalNativeTargetEvidenceClosed=true`，iOS 和 macOS 均 `closed=true`。

### Task 5: 微信/抖音 Web/WASM 热路径复核

**Files:**
- Generated: `.generated-checks/web-wasm-papi-performance/web-wasm-papi-performance-report.json`
- Generated: `godot-js-bridge-demo/build/wechatgame/jsbradge.package.json`
- Generated: `godot-js-bridge-demo/build/douyingame/jsbradge.package.json`

- [x] **Step 1: 重新生成并验证微信/抖音包**

Run:

```powershell
npm.cmd run test:wechat-minigame-package
npm.cmd run test:douyin-minigame-package
```

Expected: 两个平台包均通过，manifest 中 `runtimeBackend.kind=minigame-host`，`renderStrategy.mode=godot-webgl-direct`，`typescript.businessOwner=typescript`。

Observed: `npm.cmd run test:wechat-minigame-package` 与 `npm.cmd run test:douyin-minigame-package` 已通过；微信包同时通过 Web 小游戏原生 runtime 隔离、Godot Web/WASM 导出、小游戏 JS 资源生成和 Puerts 篮球参考 profile 验证。

- [x] **Step 2: 验证 Web/WASM C++ dispatcher 热路径**

Run:

```powershell
npm.cmd run test:web-wasm-cpp-dispatcher
npm.cmd run test:web-wasm-papi-performance-report
```

Expected: 报告包含微信/抖音 runtime-observed `papi-smoke-passed`，并证明 `papi.node.get` 经由 `dispatcherBackend=web-wasm-cpp` 访问 `BasketballController`。

Observed: `npm.cmd run test:web-wasm-cpp-dispatcher` 与 `npm.cmd run test:web-wasm-papi-performance-report` 已通过；web-wasm PAPI 报告已按当前 HEAD 重新生成。

### Task 6: 最终商业闭合门禁、提交与验收通知

**Files:**
- Generated: `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`
- Generated: `.generated-checks/commercial-final-acceptance/final-evidence-handoff.json`

- [ ] **Step 1: 运行最终商业总门禁**

Run:

```powershell
npm.cmd run test:commercial
npm.cmd run test:commercial-final-current-state
```

Expected: 命令退出码均为 0，报告中的 `git.commit` 等于当前 `HEAD`。

- [ ] **Step 2: 验证最终闭合声明允许**

Run:

```powershell
npm.cmd run validate:commercial-final-evidence-package
npm.cmd run validate:commercial-final-closure
```

Expected: `validate:commercial-final-closure` 通过，最终报告显示 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]`。

- [ ] **Step 3: 提交并推送**

Run:

```powershell
git status --short --branch
git add docs/superpowers/plans/2026-06-16-final-commercial-architecture-closure.md
git commit -m "Plan final commercial architecture closure"
git push origin main
```

Expected: `main` 与 `origin/main` 一致，工作区干净。只有 Step 2 通过后，才允许通知最终验收。

## 自检

- Spec coverage: 本计划覆盖 Android V8、JavaScriptCore、iOS/macOS 默认原生目标、微信/抖音 Web/WASM 热路径、最终报告与闭合声明。
- Placeholder scan: 本计划没有 `TBD`、`TODO`、`implement later`、`fill in details`。
- Type consistency: 所有命令名与当前 `package.json` 脚本名一致，所有报告路径与 `commercial-acceptance-boundary.json` 中的 sourceEvidence 对齐。
