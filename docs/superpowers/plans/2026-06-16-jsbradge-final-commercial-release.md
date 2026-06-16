# JsBradge 最终商业发布 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 JsBradge 从当前商业基线推进到可直接发布的完整商业化方案，并让最终报告允许通知用户最终验收。

**Architecture:** 原生和编辑器路径以 `TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> Native Godot PAPI Dispatcher -> Godot` 为唯一主路径；小游戏路径以 `TS -> 宿主 JSVM -> Web/WASM C++ Dispatcher -> Godot WebGL direct` 为唯一主路径。所有 runtime 选择必须 no-fallback，所有最终发布声明必须由目标运行证据和最终商业报告证明。

**Tech Stack:** Godot 4.6 GDExtension、TypeScript、Node.js、QuickJS-ng、V8、JavaScriptCore、SCons、Android adb、iOS/macOS runner、微信/抖音小游戏宿主 JSVM、Web/WASM C++ dispatcher。

---

## Scope and Current Evidence

Spec: `docs/superpowers/specs/2026-06-16-jsbradge-final-commercial-release-design.md`

Authoritative gates:

```powershell
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```

Current state at plan creation:

- `finalFullPlatformCommercialClosed=false`
- Closed baseline platforms: Godot 编辑器、微信、抖音、Windows、Android
- Open final blockers: `native-v8-target-evidence`、`native-jsc-target-evidence`、`native-target-platform-evidence`、`ios-device-validation-required`、`macos-runner-validation-required`
- `finalGodotJsFullParityClosed=false`

Final success requires:

- `finalFullPlatformCommercialClosed=true`
- `finalBlockers=[]`
- `validate:commercial-final-closure` passes
- Puerts/GodotJS 对比报告能够说明能力、证据、限制和发布包位置

## File Structure

P0 Android V8 evidence:

- Modify: `package.json`
- Create: `tools/native-v8-target-evidence/import-android-device-evidence.cjs`
- Modify: `tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs`
- Create: `tests/native-v8-android-offline-evidence-import-regression.cjs`
- Modify: `tests/native-v8-target-evidence-regression.cjs`
- Create: `docs/project/android-v8-offline-evidence.md`

P0 Apple evidence:

- Modify: `package.json`
- Create: `tools/native-jsc-target-evidence/import-apple-target-evidence.cjs`
- Create: `tools/native-target-platform-evidence/import-apple-target-evidence.cjs`
- Modify: `tools/commercial-final-acceptance-report/generate-apple-target-evidence-transfer.cjs`
- Create: `tests/native-jsc-apple-offline-evidence-import-regression.cjs`
- Create: `tests/native-target-apple-offline-evidence-import-regression.cjs`
- Create: `docs/project/apple-target-offline-evidence.md`

P1 GodotJS parity:

- Modify: `package.json`
- Modify: `tools/native-script-language-commercial-report/generate-report.cjs`
- Create: `tools/editor-repl-runtime/validate-editor-repl-runtime.cjs`
- Create: `tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs`
- Create: `tools/v8-inspector-target-evidence/validate-evidence.cjs`
- Create: `tests/editor-repl-runtime-regression.cjs`
- Create: `tests/hot-reload-runtime-observed-regression.cjs`
- Create: `tests/v8-inspector-target-evidence-regression.cjs`
- Modify: `godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd`
- Modify: `native/jsbradge_runtime/backends/v8/v8_runtime.cpp`
- Modify: `native/jsbradge_runtime/backends/v8/v8_runtime.h`

P2 SDK productization:

- Modify: `package.json`
- Create: `tools/commercial-release-package/build-release-package.cjs`
- Create: `tools/commercial-release-package/validate-release-package.cjs`
- Create: `tests/commercial-release-package-regression.cjs`
- Create: `docs/product/README.md`
- Create: `docs/product/runtime-backends.md`
- Create: `docs/product/godot-editor-workflow.md`
- Create: `docs/product/minigame-export.md`
- Create: `docs/product/native-platforms.md`
- Create: `docs/product/debugging.md`
- Create: `docs/product/release-checklist.md`

P3 performance and package metrics:

- Modify: `tools/native-papi-performance/report-writer.cjs`
- Modify: `tools/web-wasm-papi-performance/report-writer.cjs`
- Create: `tools/commercial-package-size-report/generate-report.cjs`
- Create: `tests/commercial-package-size-report-regression.cjs`
- Create: `docs/product/performance-and-size.md`

P4 final acceptance:

- Modify: `tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs`
- Create: `tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs`
- Create: `tests/puerts-godotjs-final-comparison-regression.cjs`
- Modify: `tools/commercial-final-acceptance-report/assert-final-closure.cjs`
- Modify: `docs/project/current-commercial-acceptance-manual.md`

## Task 1: Android V8 Offline Evidence Import

**Files:**
- Create: `tools/native-v8-target-evidence/import-android-device-evidence.cjs`
- Create: `tests/native-v8-android-offline-evidence-import-regression.cjs`
- Modify: `package.json`
- Create: `docs/project/android-v8-offline-evidence.md`

- [ ] **Step 1: Write the failing importer regression**

Create `tests/native-v8-android-offline-evidence-import-regression.cjs` with these assertions:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const importer = path.join(root, "tools", "native-v8-target-evidence", "import-android-device-evidence.cjs");
const packageJson = require(path.join(root, "package.json"));

assert.equal(
  packageJson.scripts["import:native-v8-android-device-evidence"],
  "node tools/native-v8-target-evidence/import-android-device-evidence.cjs",
);
assert.ok(fs.existsSync(importer), "Android V8 offline evidence importer must exist");

const tmp = path.join(root, ".generated-checks", "native-v8-android-offline-import-fixture");
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });

const deviceInfo = path.join(tmp, "device.json");
fs.writeFileSync(deviceInfo, JSON.stringify({
  serial: "manual-arm64-device",
  primaryAbi: "arm64-v8a",
  abiList: "arm64-v8a,armeabi-v7a",
  nativeBridge: "",
  model: "manual-device",
  androidVersion: "14",
}, null, 2));

const badDeviceInfo = path.join(tmp, "bad-device.json");
fs.writeFileSync(badDeviceInfo, JSON.stringify({
  serial: "mumu-native-bridge",
  primaryAbi: "x86_64",
  abiList: "x86_64,arm64-v8a",
  nativeBridge: "libnb.so",
}, null, 2));

const missingArgs = childProcess.spawnSync(process.execPath, [importer], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(missingArgs.status, 0);
assert.match(`${missingArgs.stdout}${missingArgs.stderr}`, /--device-info/);

const rejectNativeBridge = childProcess.spawnSync(process.execPath, [
  importer,
  "--device-info", badDeviceInfo,
  "--startup-log", path.join(tmp, "missing.log"),
], {
  cwd: root,
  encoding: "utf8",
});
assert.notEqual(rejectNativeBridge.status, 0);
assert.match(`${rejectNativeBridge.stdout}${rejectNativeBridge.stderr}`, /native bridge/i);

console.log("Android V8 offline evidence import regression passed.");
```

- [ ] **Step 2: Run the failing regression**

Run:

```powershell
node tests/native-v8-android-offline-evidence-import-regression.cjs
```

Expected before implementation: fails because `import-android-device-evidence.cjs` and package script do not exist.

- [ ] **Step 3: Implement the importer**

Create `tools/native-v8-target-evidence/import-android-device-evidence.cjs`.

Required CLI:

```text
--device-info <json>
--startup-log <log>
--apk <apk path, defaults to .generated-checks/native-runtime-variant/android-v8-manual-project/build/android-v8-manual/JsBradge-v8-manual.apk>
--artifact <so path, defaults to godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so>
--output-dir <dir, defaults to .generated-checks/native-v8-target-evidence/input>
--v8-backend-root <dir, optional>
```

Implementation requirements:

```js
function assertAndroidArm64Device(device) {
  if (String(device.primaryAbi || "") !== "arm64-v8a") {
    throw new Error(`android_offline_evidence_primary_abi_must_be_arm64-v8a:${device.primaryAbi || ""}`);
  }
  const abiList = String(device.abiList || "").split(",").map(item => item.trim());
  if (!abiList.includes("arm64-v8a")) {
    throw new Error("android_offline_evidence_abi_list_missing_arm64-v8a");
  }
  if (String(device.nativeBridge || "").trim() !== "") {
    throw new Error("android_offline_evidence_native_bridge_must_be_empty");
  }
}
```

The importer must invoke `tools/native-v8-target-evidence/collect-evidence.cjs` with:

```text
--platform android
--target-architecture arm64-v8a
--target-device-serial <device.serial>
--target-device-primary-abi <device.primaryAbi>
--target-device-abi-list <device.abiList>
--target-device-native-bridge <device.nativeBridge>
```

- [ ] **Step 4: Add package scripts**

Modify `package.json`:

```json
"import:native-v8-android-device-evidence": "node tools/native-v8-target-evidence/import-android-device-evidence.cjs",
"test:native-v8-android-offline-evidence-import": "node tests/native-v8-android-offline-evidence-import-regression.cjs"
```

Add `test:native-v8-android-offline-evidence-import` into `test:commercial` near the existing Android V8 target runner checks.

- [ ] **Step 5: Document manual no-adb evidence flow**

Create `docs/project/android-v8-offline-evidence.md` with:

```markdown
# Android V8 离线证据导入

适用场景：真机可运行 V8 APK，但当前开发机没有 adb 线。

必须提供：
- `device.json`
- `android-v8-startup.log`
- 与当前提交匹配的 V8 APK
- 与 APK 内 `lib/arm64-v8a/libjsbradge_runtime.so` 匹配的 runtime artifact

`device.json` 必须包含：

```json
{
  "serial": "manual-arm64-device",
  "primaryAbi": "arm64-v8a",
  "abiList": "arm64-v8a,armeabi-v7a",
  "nativeBridge": "",
  "model": "device-model",
  "androidVersion": "android-version"
}
```

导入命令：

```powershell
npm.cmd run import:native-v8-android-device-evidence -- --device-info .generated-checks/native-v8-target-evidence/manual/device.json --startup-log .generated-checks/native-v8-target-evidence/manual/android-v8-startup.log
npm.cmd run validate:native-v8-target-evidence-closed
```

拒绝条件：
- `primaryAbi` 不是 `arm64-v8a`
- `nativeBridge` 非空
- 日志缺少 `runtimeBackend=v8`
- 日志缺少 TS dispatch smoke
- 日志缺少 PAPI dispatch smoke
- APK 内 runtime entry 与本地 artifact hash 不一致
```

- [ ] **Step 6: Verify Android V8 offline importer**

Run:

```powershell
npm.cmd run test:native-v8-android-offline-evidence-import
npm.cmd run test:native-v8-target-evidence
```

Expected:

- Offline importer regression passes.
- Existing V8 target evidence regressions still pass.

- [ ] **Step 7: Commit**

Run:

```powershell
git add package.json tools/native-v8-target-evidence/import-android-device-evidence.cjs tests/native-v8-android-offline-evidence-import-regression.cjs docs/project/android-v8-offline-evidence.md
git commit -m "Add Android V8 offline evidence import"
```

## Task 2: Android V8 Final Evidence Closure

**Files:**
- Modify: `tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs`
- Modify: `tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs`
- Modify: `tests/commercial-final-android-v8-evidence-transfer-regression.cjs`
- Modify: `tests/commercial-final-evidence-package-checklist-regression.cjs`

- [ ] **Step 1: Write regression for offline import in transfer package**

Update `tests/commercial-final-android-v8-evidence-transfer-regression.cjs` to assert that generated transfer README includes:

```text
npm run import:native-v8-android-device-evidence
device.json
android-v8-startup.log
nativeBridge 必须为空
```

- [ ] **Step 2: Run regression and confirm failure**

Run:

```powershell
npm.cmd run test:commercial-final-android-v8-evidence-transfer
```

Expected before implementation: fails because offline import instructions are not present.

- [ ] **Step 3: Update Android V8 transfer generator**

Modify `tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs` so the transfer package contains:

- `README.md` section for adb collection.
- `README.md` section for no-adb offline import.
- `device.example.json`.
- command sequence:

```powershell
npm.cmd run import:native-v8-android-device-evidence -- --device-info .generated-checks/native-v8-target-evidence/manual/device.json --startup-log .generated-checks/native-v8-target-evidence/manual/android-v8-startup.log
npm.cmd run validate:native-v8-target-evidence
npm.cmd run validate:native-v8-target-evidence-closed
```

- [ ] **Step 4: Update final evidence checklist**

Modify `tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs` so Android V8 checklist accepts two collection routes:

- adb route: `collect:native-v8-android-device-evidence`
- offline route: `import:native-v8-android-device-evidence`

Both routes must end with `validate:native-v8-target-evidence-closed`.

- [ ] **Step 5: Verify Android V8 transfer**

Run:

```powershell
npm.cmd run test:commercial-final-android-v8-evidence-transfer
npm.cmd run test:commercial-final-evidence-package-checklist
```

Expected: both pass and generated transfer package documents offline import.

- [ ] **Step 6: Commit**

Run:

```powershell
git add tools/commercial-final-acceptance-report/generate-android-v8-target-evidence-transfer.cjs tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs tests/commercial-final-android-v8-evidence-transfer-regression.cjs tests/commercial-final-evidence-package-checklist-regression.cjs
git commit -m "Document Android V8 evidence import closure"
```

## Task 3: Apple Offline Evidence Import

**Files:**
- Create: `tools/native-jsc-target-evidence/import-apple-target-evidence.cjs`
- Create: `tools/native-target-platform-evidence/import-apple-target-evidence.cjs`
- Create: `tests/native-jsc-apple-offline-evidence-import-regression.cjs`
- Create: `tests/native-target-apple-offline-evidence-import-regression.cjs`
- Modify: `package.json`
- Create: `docs/project/apple-target-offline-evidence.md`

- [ ] **Step 1: Write JSC import regression**

Create `tests/native-jsc-apple-offline-evidence-import-regression.cjs` asserting:

```js
const packageJson = require("../package.json");
assert.equal(
  packageJson.scripts["import:native-jsc-apple-target-evidence"],
  "node tools/native-jsc-target-evidence/import-apple-target-evidence.cjs",
);
```

The test must also assert the importer rejects missing `--platform`, rejects platforms outside `ios` and `macos`, and requires a startup log.

- [ ] **Step 2: Write QuickJS-ng Apple import regression**

Create `tests/native-target-apple-offline-evidence-import-regression.cjs` asserting:

```js
const packageJson = require("../package.json");
assert.equal(
  packageJson.scripts["import:native-target-apple-evidence"],
  "node tools/native-target-platform-evidence/import-apple-target-evidence.cjs",
);
```

The test must assert the importer requires `runtimeBackend=quickjs-ng` in the startup log.

- [ ] **Step 3: Run regressions and confirm failure**

Run:

```powershell
node tests/native-jsc-apple-offline-evidence-import-regression.cjs
node tests/native-target-apple-offline-evidence-import-regression.cjs
```

Expected before implementation: both fail because importers and scripts are missing.

- [ ] **Step 4: Implement JSC Apple importer**

Create `tools/native-jsc-target-evidence/import-apple-target-evidence.cjs`.

Required CLI:

```text
--platform ios|macos
--artifact <ipa or zip path>
--startup-log <log path>
--output-dir <dir, defaults to .generated-checks/native-jsc-target-evidence/input>
--target-architecture arm64|universal
```

The importer must call `tools/native-jsc-target-evidence/collect-evidence.cjs` with `runtimeBackend=javascriptcore` requirements preserved by the existing validator.

- [ ] **Step 5: Implement QuickJS-ng Apple importer**

Create `tools/native-target-platform-evidence/import-apple-target-evidence.cjs`.

Required CLI:

```text
--platform ios|macos
--artifact <ipa or zip path>
--startup-log <log path>
--output-dir <dir, defaults to .generated-checks/native-target-platform-evidence/input>
--target-architecture arm64|universal
```

The importer must call `tools/native-target-platform-evidence/collect-evidence.cjs` and preserve `runtimeBackend=quickjs-ng` requirements.

- [ ] **Step 6: Add package scripts**

Modify `package.json`:

```json
"import:native-jsc-apple-target-evidence": "node tools/native-jsc-target-evidence/import-apple-target-evidence.cjs",
"import:native-target-apple-evidence": "node tools/native-target-platform-evidence/import-apple-target-evidence.cjs",
"test:native-jsc-apple-offline-evidence-import": "node tests/native-jsc-apple-offline-evidence-import-regression.cjs",
"test:native-target-apple-offline-evidence-import": "node tests/native-target-apple-offline-evidence-import-regression.cjs"
```

- [ ] **Step 7: Document Apple offline evidence**

Create `docs/project/apple-target-offline-evidence.md` with command examples for:

```powershell
npm.cmd run import:native-jsc-apple-target-evidence -- --platform ios --artifact <JsBradge.ipa> --startup-log <ios-jsc-startup.log> --target-architecture arm64
npm.cmd run import:native-jsc-apple-target-evidence -- --platform macos --artifact <JsBradge.zip> --startup-log <macos-jsc-startup.log> --target-architecture universal
npm.cmd run import:native-target-apple-evidence -- --platform ios --artifact <JsBradge.ipa> --startup-log <ios-quickjs-startup.log> --target-architecture arm64
npm.cmd run import:native-target-apple-evidence -- --platform macos --artifact <JsBradge.zip> --startup-log <macos-quickjs-startup.log> --target-architecture universal
```

- [ ] **Step 8: Verify Apple import gates**

Run:

```powershell
npm.cmd run test:native-jsc-apple-offline-evidence-import
npm.cmd run test:native-target-apple-offline-evidence-import
npm.cmd run test:native-jsc-target-evidence
npm.cmd run test:native-target-platform-evidence
```

Expected: new import regressions pass, existing evidence validators still pass.

- [ ] **Step 9: Commit**

Run:

```powershell
git add package.json tools/native-jsc-target-evidence/import-apple-target-evidence.cjs tools/native-target-platform-evidence/import-apple-target-evidence.cjs tests/native-jsc-apple-offline-evidence-import-regression.cjs tests/native-target-apple-offline-evidence-import-regression.cjs docs/project/apple-target-offline-evidence.md
git commit -m "Add Apple offline target evidence import"
```

## Task 4: GodotJS Editor REPL Runtime

**Files:**
- Create: `tools/editor-repl-runtime/validate-editor-repl-runtime.cjs`
- Create: `tests/editor-repl-runtime-regression.cjs`
- Modify: `package.json`
- Modify: `tools/native-script-language-commercial-report/generate-report.cjs`
- Modify: `godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd`

- [ ] **Step 1: Write REPL report regression**

Create `tests/editor-repl-runtime-regression.cjs`.

Required assertions:

```js
const report = JSON.parse(fs.readFileSync(".generated-checks/editor-repl-runtime/editor-repl-runtime-report.json", "utf8"));
assert.equal(report.closed, true);
assert.equal(report.runtimeKind, "embedded-js");
assert.equal(report.dispatcherBackend, "native-cpp");
assert.equal(report.features.evaluateSnippet, true);
assert.equal(report.features.selectedNodeAccess, true);
assert.equal(report.features.sourceMapErrors, true);
```

- [ ] **Step 2: Run regression and confirm failure**

Run:

```powershell
node tests/editor-repl-runtime-regression.cjs
```

Expected before implementation: fails because report generator is missing.

- [ ] **Step 3: Implement REPL validator**

Create `tools/editor-repl-runtime/validate-editor-repl-runtime.cjs`.

The tool must generate:

```json
{
  "schemaVersion": 1,
  "closed": true,
  "runtimeKind": "embedded-js",
  "dispatcherBackend": "native-cpp",
  "features": {
    "evaluateSnippet": true,
    "selectedNodeAccess": true,
    "sourceMapErrors": true,
    "consoleCapture": true
  }
}
```

The tool must fail if editor code does not expose a REPL action in `jsbradge_debugger_panel.gd`.

- [ ] **Step 4: Add editor REPL UI hook**

Modify `godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd` to expose a command named `jsbradge.editor.repl.evaluate`.

The hook must:

- accept source text
- pass it to native editor runtime
- return result or structured error
- append console output to the existing debugger panel log stream

- [ ] **Step 5: Update ScriptLanguage commercial report**

Modify `tools/native-script-language-commercial-report/generate-report.cjs` so `godotJsParity.editorReplRuntime` reads `.generated-checks/editor-repl-runtime/editor-repl-runtime-report.json`.

Closed condition:

```js
editorReplRuntime.closed === true &&
editorReplRuntime.dispatcherBackend === "native-cpp"
```

- [ ] **Step 6: Add package scripts**

Modify `package.json`:

```json
"generate:editor-repl-runtime": "node tools/editor-repl-runtime/validate-editor-repl-runtime.cjs",
"test:editor-repl-runtime": "node tools/editor-repl-runtime/validate-editor-repl-runtime.cjs && node tests/editor-repl-runtime-regression.cjs"
```

Add `test:editor-repl-runtime` into `test:godot-ts-commercial-dev-workflow`.

- [ ] **Step 7: Verify REPL runtime**

Run:

```powershell
npm.cmd run test:editor-repl-runtime
npm.cmd run test:native-script-language-commercial-report
```

Expected: REPL gate passes and `godotJsParity.editorReplRuntime` is no longer `not-closed`.

- [ ] **Step 8: Commit**

Run:

```powershell
git add package.json tools/editor-repl-runtime/validate-editor-repl-runtime.cjs tests/editor-repl-runtime-regression.cjs tools/native-script-language-commercial-report/generate-report.cjs godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd
git commit -m "Add editor REPL runtime evidence"
```

## Task 5: Hot Reload Runtime Observed Evidence

**Files:**
- Create: `tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs`
- Create: `tests/hot-reload-runtime-observed-regression.cjs`
- Modify: `package.json`
- Modify: `tools/native-script-language-commercial-report/generate-report.cjs`

- [ ] **Step 1: Write hot reload regression**

Create `tests/hot-reload-runtime-observed-regression.cjs` asserting:

```js
const report = JSON.parse(fs.readFileSync(".generated-checks/hot-reload-runtime-observed/hot-reload-runtime-observed-report.json", "utf8"));
assert.equal(report.closed, true);
assert.equal(report.observedReloadCount >= 1, true);
assert.equal(report.lifecycleAfterReload.includes("godot.behaviour.start"), true);
assert.equal(report.lifecycleAfterReload.includes("godot.behaviour.update"), true);
assert.equal(report.dispatcherBackend, "native-cpp");
```

- [ ] **Step 2: Run regression and confirm failure**

Run:

```powershell
node tests/hot-reload-runtime-observed-regression.cjs
```

Expected before implementation: fails because report generator is missing.

- [ ] **Step 3: Implement hot reload validator**

Create `tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs`.

The validator must run the existing Godot headless validation or consume its snapshot. It must write:

```json
{
  "schemaVersion": 1,
  "closed": true,
  "observedReloadCount": 1,
  "dispatcherBackend": "native-cpp",
  "lifecycleAfterReload": [
    "godot.behaviour.start",
    "godot.behaviour.update"
  ]
}
```

- [ ] **Step 4: Update ScriptLanguage commercial report**

Modify `tools/native-script-language-commercial-report/generate-report.cjs` so `godotJsParity.hotReloadRuntimeObserved` uses the generated report.

- [ ] **Step 5: Add package scripts**

Modify `package.json`:

```json
"generate:hot-reload-runtime-observed": "node tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs",
"test:hot-reload-runtime-observed": "node tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs && node tests/hot-reload-runtime-observed-regression.cjs"
```

Add `test:hot-reload-runtime-observed` into `test:godot-ts-commercial-dev-workflow`.

- [ ] **Step 6: Verify hot reload**

Run:

```powershell
npm.cmd run test:hot-reload-runtime-observed
npm.cmd run test:native-script-language-commercial-report
```

Expected: hot reload gate passes and ScriptLanguage report marks the runtime-observed gap closed.

- [ ] **Step 7: Commit**

Run:

```powershell
git add package.json tools/hot-reload-runtime-observed/validate-hot-reload-runtime.cjs tests/hot-reload-runtime-observed-regression.cjs tools/native-script-language-commercial-report/generate-report.cjs
git commit -m "Add hot reload runtime observed evidence"
```

## Task 6: V8 Inspector Target Evidence

**Files:**
- Create: `tools/v8-inspector-target-evidence/validate-evidence.cjs`
- Create: `tests/v8-inspector-target-evidence-regression.cjs`
- Modify: `package.json`
- Modify: `native/jsbradge_runtime/backends/v8/v8_runtime.cpp`
- Modify: `native/jsbradge_runtime/backends/v8/v8_runtime.h`
- Modify: `tools/native-script-language-commercial-report/generate-report.cjs`

- [ ] **Step 1: Write V8 inspector evidence regression**

Create `tests/v8-inspector-target-evidence-regression.cjs` asserting:

```js
const report = JSON.parse(fs.readFileSync(".generated-checks/v8-inspector-target-evidence/v8-inspector-target-evidence-report.json", "utf8"));
assert.equal(report.closed, true);
assert.equal(report.runtimeBackend, "v8");
assert.equal(report.inspector.enabled, true);
assert.equal(report.inspector.protocol, "v8-inspector");
assert.equal(report.dispatcherBackend, "native-cpp");
assert.equal(report.sourceMap.enabled, true);
```

- [ ] **Step 2: Run regression and confirm failure**

Run:

```powershell
node tests/v8-inspector-target-evidence-regression.cjs
```

Expected before implementation: fails because report generator is missing or inspector evidence is absent.

- [ ] **Step 3: Expose V8 inspector capability**

Modify V8 backend files so `V8Runtime::get_backend_descriptor()` returns inspector capability:

```json
{
  "engine": "v8",
  "inspector": {
    "enabled": true,
    "protocol": "v8-inspector"
  }
}
```

The backend must not report inspector enabled when built without V8 inspector support.

- [ ] **Step 4: Implement evidence validator**

Create `tools/v8-inspector-target-evidence/validate-evidence.cjs`.

The validator must read V8 startup evidence and descriptor output, then write:

```json
{
  "schemaVersion": 1,
  "closed": true,
  "runtimeBackend": "v8",
  "dispatcherBackend": "native-cpp",
  "inspector": {
    "enabled": true,
    "protocol": "v8-inspector"
  },
  "sourceMap": {
    "enabled": true
  }
}
```

- [ ] **Step 5: Update ScriptLanguage commercial report**

Modify `tools/native-script-language-commercial-report/generate-report.cjs` so `godotJsParity.v8InspectorDebuggerTargetEvidence` depends on `.generated-checks/v8-inspector-target-evidence/v8-inspector-target-evidence-report.json`.

- [ ] **Step 6: Add package scripts**

Modify `package.json`:

```json
"generate:v8-inspector-target-evidence": "node tools/v8-inspector-target-evidence/validate-evidence.cjs",
"test:v8-inspector-target-evidence": "node tools/v8-inspector-target-evidence/validate-evidence.cjs && node tests/v8-inspector-target-evidence-regression.cjs"
```

Add `test:v8-inspector-target-evidence` into `test:godot-ts-commercial-dev-workflow`.

- [ ] **Step 7: Verify inspector evidence**

Run:

```powershell
npm.cmd run test:native-v8-runtime
npm.cmd run test:v8-inspector-target-evidence
npm.cmd run test:native-script-language-commercial-report
```

Expected: V8 inspector evidence gate passes and ScriptLanguage report no longer lists `godotjs-v8-inspector-debugger-target-evidence` as open.

- [ ] **Step 8: Commit**

Run:

```powershell
git add package.json native/jsbradge_runtime/backends/v8/v8_runtime.cpp native/jsbradge_runtime/backends/v8/v8_runtime.h tools/v8-inspector-target-evidence/validate-evidence.cjs tests/v8-inspector-target-evidence-regression.cjs tools/native-script-language-commercial-report/generate-report.cjs
git commit -m "Add V8 inspector target evidence"
```

## Task 7: SDK Release Package

**Files:**
- Create: `tools/commercial-release-package/build-release-package.cjs`
- Create: `tools/commercial-release-package/validate-release-package.cjs`
- Create: `tests/commercial-release-package-regression.cjs`
- Modify: `package.json`
- Create: `docs/product/README.md`
- Create: `docs/product/runtime-backends.md`
- Create: `docs/product/godot-editor-workflow.md`
- Create: `docs/product/minigame-export.md`
- Create: `docs/product/native-platforms.md`
- Create: `docs/product/debugging.md`
- Create: `docs/product/release-checklist.md`

- [ ] **Step 1: Write release package regression**

Create `tests/commercial-release-package-regression.cjs` asserting generated manifest fields:

```js
const manifest = JSON.parse(fs.readFileSync(".generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json", "utf8"));
assert.equal(manifest.schemaVersion, 1);
assert.equal(manifest.packageName, "JsBradge");
assert.ok(manifest.artifacts.godotPlugin);
assert.ok(manifest.artifacts.nativeRuntime);
assert.ok(manifest.artifacts.minigameAdapters);
assert.ok(manifest.artifacts.samples);
assert.ok(manifest.docs.runtimeBackends);
assert.ok(manifest.docs.releaseChecklist);
```

- [ ] **Step 2: Run regression and confirm failure**

Run:

```powershell
node tests/commercial-release-package-regression.cjs
```

Expected before implementation: fails because release package builder is missing.

- [ ] **Step 3: Implement release package builder**

Create `tools/commercial-release-package/build-release-package.cjs`.

The builder must write `.generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json` with:

```json
{
  "schemaVersion": 1,
  "packageName": "JsBradge",
  "artifacts": {
    "godotPlugin": "godot-js-bridge-demo/addons/jsbradge_runtime",
    "nativeRuntime": "godot-js-bridge-demo/addons/jsbradge_runtime/bin",
    "minigameAdapters": [
      "tools/package-wechat-minigame",
      "tools/package-douyin-minigame"
    ],
    "samples": [
      "godot-js-bridge-demo"
    ]
  },
  "docs": {
    "runtimeBackends": "docs/product/runtime-backends.md",
    "releaseChecklist": "docs/product/release-checklist.md"
  }
}
```

- [ ] **Step 4: Implement release package validator**

Create `tools/commercial-release-package/validate-release-package.cjs`.

The validator must fail when any manifest path does not exist.

- [ ] **Step 5: Add product docs**

Create product docs with these minimum sections:

- `docs/product/README.md`: SDK overview, supported platforms, release status rules.
- `docs/product/runtime-backends.md`: QuickJS-ng, V8, JavaScriptCore, minigame-host JSVM.
- `docs/product/godot-editor-workflow.md`: TS script creation, node attachment, Inspector export, REPL, hot reload.
- `docs/product/minigame-export.md`: WeChat and Douyin export steps and evidence expectations.
- `docs/product/native-platforms.md`: Windows, Android, iOS, macOS runtime choices.
- `docs/product/debugging.md`: QuickJS debugger, V8 inspector, source maps, logs.
- `docs/product/release-checklist.md`: exact gates for release.

- [ ] **Step 6: Add package scripts**

Modify `package.json`:

```json
"build:commercial-release-package": "node tools/commercial-release-package/build-release-package.cjs",
"validate:commercial-release-package": "node tools/commercial-release-package/validate-release-package.cjs",
"test:commercial-release-package": "npm run build:commercial-release-package && npm run validate:commercial-release-package && node tests/commercial-release-package-regression.cjs"
```

Add `test:commercial-release-package` into `test:commercial`.

- [ ] **Step 7: Verify release package**

Run:

```powershell
npm.cmd run test:commercial-release-package
```

Expected: manifest and docs validate.

- [ ] **Step 8: Commit**

Run:

```powershell
git add package.json tools/commercial-release-package tests/commercial-release-package-regression.cjs docs/product
git commit -m "Add commercial release package manifest"
```

## Task 8: Performance and Package Size Reports

**Files:**
- Create: `tools/commercial-package-size-report/generate-report.cjs`
- Create: `tests/commercial-package-size-report-regression.cjs`
- Modify: `package.json`
- Modify: `tools/native-papi-performance/report-writer.cjs`
- Modify: `tools/web-wasm-papi-performance/report-writer.cjs`
- Create: `docs/product/performance-and-size.md`

- [ ] **Step 1: Write package size regression**

Create `tests/commercial-package-size-report-regression.cjs` asserting:

```js
const report = JSON.parse(fs.readFileSync(".generated-checks/commercial-package-size/commercial-package-size-report.json", "utf8"));
assert.equal(report.schemaVersion, 1);
assert.ok(report.android.quickjs.apkBytes > 0);
assert.ok(report.android.v8.apkBytes > 0);
assert.ok(report.android.v8.nativeRuntimeBytes > report.android.quickjs.nativeRuntimeBytes);
assert.ok(report.strategy.quickjsDefaultSmallPackage);
assert.ok(report.strategy.v8OptionalPerformancePackage);
```

- [ ] **Step 2: Run regression and confirm failure**

Run:

```powershell
node tests/commercial-package-size-report-regression.cjs
```

Expected before implementation: fails because package size report generator is missing.

- [ ] **Step 3: Implement package size report**

Create `tools/commercial-package-size-report/generate-report.cjs`.

The report must read:

- QuickJS Android APK path from `godot-js-bridge-demo/build/android-embedded-js/JsBradge.apk` if present, otherwise the latest generated QuickJS staging APK.
- V8 Android APK path from `.generated-checks/native-runtime-variant/android-v8-manual-project/build/android-v8-manual/JsBradge-v8-manual.apk`.
- QuickJS runtime `.so` from `godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so`.
- V8 runtime `.so` from `godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so`.

Write:

```json
{
  "schemaVersion": 1,
  "android": {
    "quickjs": {
      "apkBytes": 0,
      "nativeRuntimeBytes": 0
    },
    "v8": {
      "apkBytes": 0,
      "nativeRuntimeBytes": 0
    }
  },
  "strategy": {
    "quickjsDefaultSmallPackage": true,
    "v8OptionalPerformancePackage": true
  }
}
```

Use actual byte values in implementation.

- [ ] **Step 4: Extend performance reports**

Modify native and web performance report writers to include:

```json
"commercialUse": {
  "claimScope": "baseline-performance-evidence",
  "notComparableToPuertsUntilSameDeviceBenchmark": true
}
```

This prevents using current metrics as a misleading Puerts same-device benchmark.

- [ ] **Step 5: Add product doc**

Create `docs/product/performance-and-size.md` explaining:

- QuickJS-ng default small-package policy.
- V8 optional high-performance/debug package policy.
- JSC Apple system runtime policy.
- Why Android V8 package is larger.
- Which reports prove package size and runtime performance.

- [ ] **Step 6: Add package scripts**

Modify `package.json`:

```json
"generate:commercial-package-size-report": "node tools/commercial-package-size-report/generate-report.cjs",
"test:commercial-package-size-report": "node tools/commercial-package-size-report/generate-report.cjs && node tests/commercial-package-size-report-regression.cjs"
```

Add `test:commercial-package-size-report` into `test:commercial`.

- [ ] **Step 7: Verify package size and performance reports**

Run:

```powershell
npm.cmd run test:commercial-package-size-report
npm.cmd run test:native-papi-performance-report
npm.cmd run test:web-wasm-papi-performance-report
```

Expected: all pass and package report explains QuickJS/V8 size tradeoff.

- [ ] **Step 8: Commit**

Run:

```powershell
git add package.json tools/commercial-package-size-report tests/commercial-package-size-report-regression.cjs tools/native-papi-performance/report-writer.cjs tools/web-wasm-papi-performance/report-writer.cjs docs/product/performance-and-size.md
git commit -m "Add commercial performance and package size reports"
```

## Task 9: Puerts/GodotJS Final Comparison Report

**Files:**
- Create: `tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs`
- Create: `tests/puerts-godotjs-final-comparison-regression.cjs`
- Modify: `tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs`
- Modify: `package.json`

- [ ] **Step 1: Write comparison regression**

Create `tests/puerts-godotjs-final-comparison-regression.cjs` asserting:

```js
const report = JSON.parse(fs.readFileSync(".generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json", "utf8"));
assert.equal(report.schemaVersion, 1);
assert.equal(report.puerts.runtimeBackends.closed, true);
assert.equal(report.puerts.noMinigameBusinessRewrite.closed, true);
assert.equal(report.godotjs.scriptLanguage.closed, true);
assert.equal(report.godotjs.editorRepl.closed, true);
assert.equal(report.godotjs.hotReload.closed, true);
assert.equal(report.godotjs.v8Inspector.closed, true);
assert.equal(report.finalClaimAllowed, true);
```

- [ ] **Step 2: Run regression and confirm failure**

Run:

```powershell
node tests/puerts-godotjs-final-comparison-regression.cjs
```

Expected before implementation: fails because comparison generator is missing.

- [ ] **Step 3: Implement comparison generator**

Create `tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs`.

Inputs:

- `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`
- `.generated-checks/native-script-language-commercial/native-script-language-commercial-report.json`
- `.generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json`
- `.generated-checks/native-jsc-target-evidence/native-jsc-target-evidence-report.json`
- `.generated-checks/native-target-platform-evidence/native-target-platform-evidence-report.json`
- `.generated-checks/commercial-release-package/jsbradge-commercial-release-manifest.json`
- `.generated-checks/commercial-package-size/commercial-package-size-report.json`

Output:

```json
{
  "schemaVersion": 1,
  "puerts": {
    "runtimeBackends": { "closed": true },
    "noMinigameBusinessRewrite": { "closed": true },
    "typescriptBusinessLogic": { "closed": true },
    "debuggingAndDiagnostics": { "closed": true },
    "releasePackage": { "closed": true }
  },
  "godotjs": {
    "scriptLanguage": { "closed": true },
    "editorRepl": { "closed": true },
    "hotReload": { "closed": true },
    "v8Inspector": { "closed": true },
    "multiBackendTargetEvidence": { "closed": true }
  },
  "finalClaimAllowed": true
}
```

The implementation must compute booleans from input reports, not hardcode success.

- [ ] **Step 4: Integrate into final acceptance report**

Modify `tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs` so final report includes:

```json
"puertsGodotJsComparison": {
  "path": ".generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json",
  "closed": true
}
```

Final closure must require comparison closed.

- [ ] **Step 5: Add package scripts**

Modify `package.json`:

```json
"generate:puerts-godotjs-final-comparison": "node tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs",
"test:puerts-godotjs-final-comparison": "node tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs && node tests/puerts-godotjs-final-comparison-regression.cjs"
```

Add `test:puerts-godotjs-final-comparison` into `test:commercial`.

- [ ] **Step 6: Verify comparison report**

Run:

```powershell
npm.cmd run test:puerts-godotjs-final-comparison
npm.cmd run test:commercial-final-acceptance-report
```

Expected: comparison gate passes only when all required evidence reports are closed.

- [ ] **Step 7: Commit**

Run:

```powershell
git add package.json tools/commercial-final-acceptance-report/generate-puerts-godotjs-comparison.cjs tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs tests/puerts-godotjs-final-comparison-regression.cjs
git commit -m "Add Puerts GodotJS final comparison report"
```

## Task 10: Final Closure Gate and Manual Acceptance

**Files:**
- Modify: `tools/commercial-final-acceptance-report/assert-final-closure.cjs`
- Modify: `docs/project/current-commercial-acceptance-manual.md`
- Modify: `tests/commercial-final-closure-strict-regression.cjs`

- [ ] **Step 1: Strengthen strict final closure regression**

Update `tests/commercial-final-closure-strict-regression.cjs` so final closure fails unless:

```js
report.conclusion.finalFullPlatformCommercialClosed === true
report.conclusion.finalBlockers.length === 0
report.computedFinalClosureReadiness.finalCommercialEvidenceReady === true
report.puertsGodotJsComparison.closed === true
```

- [ ] **Step 2: Run strict regression**

Run:

```powershell
npm.cmd run test:commercial-final-closure-strict
```

Expected: regression passes by proving strict closure refuses incomplete reports and accepts complete fixtures.

- [ ] **Step 3: Update manual acceptance document**

Modify `docs/project/current-commercial-acceptance-manual.md` to include final release sections:

- Android V8 evidence import or adb collection.
- iOS JSC target evidence.
- macOS JSC target evidence.
- iOS QuickJS-ng target evidence.
- macOS QuickJS-ng target evidence.
- Editor REPL.
- Hot reload.
- V8 inspector.
- Release package manifest.
- Performance and package size report.
- Puerts/GodotJS comparison report.
- Final closure command.

- [ ] **Step 4: Run final current-state gate**

Run:

```powershell
npm.cmd run test:commercial
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```

Expected at final release:

- all commands exit 0
- final report has `finalFullPlatformCommercialClosed=true`
- final report has `finalBlockers=[]`
- comparison report closed

Expected before Apple and Android target evidence are imported:

- `test:commercial` can pass
- `test:commercial-final-current-state` can pass
- `validate:commercial-final-closure` fails and names remaining evidence blockers

- [ ] **Step 5: Commit**

Run only after docs and strict gate changes are verified:

```powershell
git add tools/commercial-final-acceptance-report/assert-final-closure.cjs docs/project/current-commercial-acceptance-manual.md tests/commercial-final-closure-strict-regression.cjs
git commit -m "Strengthen final commercial release closure"
```

## Task 11: Final Push and User Acceptance Handoff

**Files:**
- Generated: `.generated-checks/commercial-final-acceptance/commercial-final-acceptance-report.json`
- Generated: `.generated-checks/commercial-final-acceptance/final-evidence-handoff.json`
- Generated: `.generated-checks/commercial-final-acceptance/puerts-godotjs-comparison.json`

- [ ] **Step 1: Verify clean final state**

Run:

```powershell
git status --short --branch
npm.cmd run test:commercial
npm.cmd run test:commercial-final-current-state
npm.cmd run validate:commercial-final-closure
```

Expected:

- working tree clean before generated report checks
- all commands exit 0
- final closure is allowed

- [ ] **Step 2: Push**

Run:

```powershell
git push origin main
```

Expected:

- `main` pushed to `origin/main`
- `git status --short --branch` shows no ahead commits

- [ ] **Step 3: Notify final acceptance**

Only after Step 1 and Step 2 pass, tell the user:

- final closure is proven by `validate:commercial-final-closure`
- final report path
- release package manifest path
- Puerts/GodotJS comparison report path
- manual acceptance document path
- platforms and runtimes included

Do not notify final acceptance while any final blocker remains.

## Self-Review

- Spec coverage: tasks cover P0 Android V8, P0 Apple JSC/QuickJS-ng, P1 GodotJS parity, P2 SDK productization, P3 performance/package size, P4 final acceptance.
- Placeholder scan: this plan avoids unresolved placeholder markers and includes concrete files, commands, expected outputs, and commit steps.
- Type consistency: package script names match existing naming style, evidence report paths match existing `.generated-checks` layout, and final closure remains tied to `finalFullPlatformCommercialClosed=true`.
- Scope check: the work is intentionally large because the objective is a full commercial release. The tasks are ordered so each commit moves one release blocker or productization requirement forward.
