# Puerts Commercial Core API Stage B Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐 Godot 微信小游戏 SDK 的阶段 B 商业核心 API，使系统生命周期、任务对象、日志/更新管理器、移动键盘、开放数据、账号/授权/分享具备可对照 Puerts 的工程形态和测试门禁。

**Architecture:** 继续沿用 `wechat-host/godot-sdk/` 模块化结构，新增共享 `common.js`，再按职责补 `lifecycle.js`、`update.js`、`keyboard.js`、`open-data.js`，并增强 `network.js`、`logger.js`、`auth.js`、`user.js`、`share.js`。所有能力通过 `sdk.js` 聚合，打包进微信小游戏包，并由 Puerts 差距矩阵与 commercial release 报告记录阶段 B 覆盖状态。

**Tech Stack:** Node.js CommonJS、微信小游戏 `wx` API mock、Godot Web/WASM 微信包、现有 `wechat-host/godot-sdk`、Superpowers 中文文档门禁、npm 回归脚本。

---

## 文件结构

- Create: `tests/godot-wechat-core-api-stage-b-regression.cjs`  
  阶段 B 专项回归，覆盖生命周期、任务对象、管理器、键盘、开放数据、账号/分享扩展。
- Modify: `package.json`  
  新增 `test:wechat-core-api-stage-b`，并在需要时纳入商业相关测试链。
- Create: `wechat-host/godot-sdk/common.js`  
  统一 `ok/fail`、错误消息、异步微信调用、事件 registry、task wrapper。
- Create: `wechat-host/godot-sdk/lifecycle.js`  
  系统信息、窗口信息、设备信息、启动参数和生命周期事件。
- Modify: `wechat-host/godot-sdk/network.js`  
  保留现有 promise API，新增 request/download/upload task 对象化接口。
- Modify: `wechat-host/godot-sdk/logger.js`  
  增加 `getLogManager()`、`getRealtimeLogManager()`。
- Create: `wechat-host/godot-sdk/update.js`  
  封装 `wx.getUpdateManager()` 的对象生命周期。
- Create: `wechat-host/godot-sdk/keyboard.js`  
  封装移动键盘 show/hide/update 和事件注册注销。
- Create: `wechat-host/godot-sdk/open-data.js`  
  封装开放数据域 postMessage、sharedCanvas、show/hide 状态。
- Modify: `wechat-host/godot-sdk/auth.js`  
  增加 `login()`、`checkSession()`、`getSetting()`、`getSystemSetting()`。
- Modify: `wechat-host/godot-sdk/user.js`  
  增加 `getUserInfo()` 并保留 `getUserProfile()`。
- Modify: `wechat-host/godot-sdk/share.js`  
  增加 `hideShareMenu()`、`updateShareMenu()`、`onShareAppMessage()`、`offShareAppMessage()`。
- Modify: `wechat-host/godot-sdk/sdk.js`  
  聚合新增模块，更新 `MODULES` 和 `getSnapshot().stageB`。
- Modify: `tests/godot-wechat-sdk-regression.cjs`  
  把新模块加入语法和禁用关键词检查。
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`  
  确保 manifest 的 `godotSdk.modules` 和阶段 B 摘要包含新模块。
- Modify: `tests/validate-wechat-minigame-package.cjs`  
  验证生成包包含新增 SDK 文件。
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`  
  报告阶段 B 核心 API 覆盖摘要。
- Modify: `tests/wechat-commercial-release-regression.cjs`  
  验证 release 报告包含阶段 B 内容。
- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`  
  更新阶段 B 已覆盖项的 Godot 对应和验收证据，但保留未达到完整 Puerts 商业级的总结论。
- Modify: `docs/project/puerts-commercial-gap-matrix.md`  
  由生成器更新。

---

### Task 1: 阶段 B 回归测试与脚本入口

**Files:**
- Create: `tests/godot-wechat-core-api-stage-b-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试，锁定阶段 B 模块和接口形态**

Create `tests/godot-wechat-core-api-stage-b-regression.cjs` with these required sections:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const repoRoot = path.resolve(__dirname, '..');
const sdkDir = path.join(repoRoot, 'wechat-host', 'godot-sdk');
const stageBFiles = [
  'common.js',
  'lifecycle.js',
  'update.js',
  'keyboard.js',
  'open-data.js',
];

for (const fileName of stageBFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, 'utf8'), { filename: filePath }));
}
```

Append a sandbox loader like `tests/godot-wechat-sdk-regression.cjs`, then assert the Stage B API contract:

```js
assert.ok(sdk.lifecycle, 'sdk.lifecycle should exist');
assert.ok(sdk.update, 'sdk.update should exist');
assert.ok(sdk.keyboard, 'sdk.keyboard should exist');
assert.ok(sdk.openData, 'sdk.openData should exist');
assert.ok(sdk.modules.includes('lifecycle'));
assert.ok(sdk.modules.includes('keyboard'));
assert.equal(sdk.getSnapshot().stageB.coreApi, true);
```

- [ ] **Step 2: 加入生命周期断言**

In the same test file, create a wx mock with arrays for `show`、`hide`、`memoryWarning`、`windowResize`, then assert:

```js
assert.equal(sdk.lifecycle.getSystemInfoSync().value.platform, 'devtools');
assert.equal(sdk.lifecycle.getWindowInfo().value.windowWidth, 960);
assert.equal(sdk.lifecycle.getDeviceInfo().value.model, 'mock-phone');
assert.equal(sdk.lifecycle.getLaunchOptionsSync().value.scene, 1001);
assert.equal(sdk.lifecycle.getEnterOptionsSync().value.scene, 1007);

let showCount = 0;
const offShow = sdk.lifecycle.onShow(() => { showCount += 1; });
wx.triggerShow({ scene: 1001 });
assert.equal(showCount, 1);
offShow.value();
wx.triggerShow({ scene: 1001 });
assert.equal(showCount, 1);
```

- [ ] **Step 3: 加入任务对象断言**

Assert `network.createRequestTask()`、`createDownloadTask()`、`createUploadTask()`:

```js
const downloadTask = sdk.network.createDownloadTask({ url: 'https://example.test/a.bin' }).value;
assert.match(downloadTask.id, /^download-/);
let progressCount = 0;
const offProgress = downloadTask.onProgressUpdate(() => { progressCount += 1; });
wx.lastDownloadTask.triggerProgress({ progress: 30 });
assert.equal(progressCount, 1);
offProgress.value();
wx.lastDownloadTask.triggerProgress({ progress: 90 });
assert.equal(progressCount, 1);
downloadTask.abort();
assert.equal(wx.lastDownloadTask.aborted, true);
assert.equal((await downloadTask.promise).ok, true);
```

- [ ] **Step 4: 加入日志/更新/键盘/开放数据/账号分享断言**

Add assertions for:

```js
assert.equal(sdk.logger.getLogManager().value.kind, 'log-manager');
assert.equal(sdk.logger.getRealtimeLogManager().value.kind, 'realtime-log-manager');
assert.equal(sdk.update.getUpdateManager().value.kind, 'update-manager');
assert.equal(sdk.keyboard.showKeyboard({ defaultValue: 'abc' }).ok, true);
assert.equal(sdk.keyboard.updateKeyboard({ value: 'abcd' }).ok, true);
assert.equal(sdk.keyboard.hideKeyboard().ok, true);
assert.equal(sdk.openData.postMessage({ type: 'ping' }).ok, true);
assert.equal(sdk.openData.show({ x: 0, y: 0, width: 100, height: 80 }).value.visible, true);
assert.equal((await sdk.auth.login()).value.code, 'mock-code');
assert.equal((await sdk.user.getUserInfo()).value.userInfo.nickName, 'tester');
assert.equal((await sdk.share.hideShareMenu()).ok, true);
```

- [ ] **Step 5: 新增 npm 脚本**

Modify `package.json`:

```json
"test:wechat-core-api-stage-b": "node tests/godot-wechat-core-api-stage-b-regression.cjs"
```

- [ ] **Step 6: 运行测试确认失败**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: FAIL with `common.js should exist`.

- [ ] **Step 7: 提交测试入口**

```powershell
git add package.json tests/godot-wechat-core-api-stage-b-regression.cjs
git commit -m "test: require wechat core api stage b"
```

---

### Task 2: common 与 lifecycle

**Files:**
- Create: `wechat-host/godot-sdk/common.js`
- Create: `wechat-host/godot-sdk/lifecycle.js`
- Modify: `wechat-host/godot-sdk/sdk.js`
- Modify: `tests/godot-wechat-sdk-regression.cjs`

- [ ] **Step 1: 实现 `common.js`**

Create helpers with these exports:

```js
{
  ok,
  fail,
  messageFromError,
  callWxAsync,
  createEventRegistry,
  createTaskWrapper,
}
```

`callWxAsync()` must wait for callbacks when `wx` returns `undefined`, must settle promise returns, and must record diagnostics on fail or thrown errors. `createEventRegistry()` must return `add(handler)` and `remove(handler)` functions backed by a local array copy.

- [ ] **Step 2: 实现 `lifecycle.js`**

Create `createLifecycle(options)` returning:

```js
{
  getSystemInfoSync,
  getSystemInfo,
  getWindowInfo,
  getDeviceInfo,
  getLaunchOptionsSync,
  getEnterOptionsSync,
  onShow,
  offShow,
  onHide,
  offHide,
  onMemoryWarning,
  offMemoryWarning,
  onWindowResize,
  offWindowResize,
}
```

Each getter returns `{ ok: true, value }` or `WX_API_UNAVAILABLE`. Each `on*` returns `{ ok: true, value: unsubscribe }`; the unsubscribe calls the matching `wx.off*` with the wrapped handler.

- [ ] **Step 3: 聚合 lifecycle**

Modify `sdk.js`:

```js
var lifecycleModule = require('./lifecycle.js');
...
'common',
'lifecycle',
...
var lifecycle = settings.lifecycle || lifecycleModule.createLifecycle({ wx: wx, root: targetRoot, diagnostics: diagnostics });
...
lifecycle: lifecycle,
...
stageB: {
  coreApi: true,
  groups: ['lifecycle', 'tasks', 'logger', 'update', 'keyboard', 'openData', 'account', 'share']
}
```

- [ ] **Step 4: 运行测试确认 lifecycle 通过，后续模块仍失败**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: lifecycle assertions pass; failure moves to missing `update.js` or task APIs.

- [ ] **Step 5: 提交 Task 2**

```powershell
git add wechat-host/godot-sdk/common.js wechat-host/godot-sdk/lifecycle.js wechat-host/godot-sdk/sdk.js tests/godot-wechat-sdk-regression.cjs
git commit -m "feat: add wechat lifecycle core api"
```

---

### Task 3: request/download/upload task 对象

**Files:**
- Modify: `wechat-host/godot-sdk/network.js`
- Modify: `tests/godot-wechat-core-api-stage-b-regression.cjs`

- [ ] **Step 1: 在 RED 测试中确认 task API 失败**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: FAIL with `sdk.network.createDownloadTask is not a function`.

- [ ] **Step 2: 实现 task wrapper**

In `network.js`, keep existing `request()`、`downloadFile()`、`uploadFile()` unchanged. Add:

```js
createRequestTask(params)
createDownloadTask(params)
createUploadTask(params)
```

Each returns:

```js
ok({
  id,
  type,
  promise,
  abort,
  onHeadersReceived,
  offHeadersReceived,
  onProgressUpdate,
  offProgressUpdate,
  getState,
})
```

`id` prefixes are `request-`、`download-`、`upload-`。`promise` resolves with the same normalized result shape as the existing promise API. `abort()` delegates raw task `abort()` when present and records state `aborted=true`。

- [ ] **Step 3: 运行测试确认 task 通过**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: task assertions pass; failure moves to manager/keyboard/open-data section.

- [ ] **Step 4: 运行旧 SDK 回归，防止破坏 promise API**

Run: `npm run test:godot-wechat-sdk`  
Expected: PASS.

- [ ] **Step 5: 提交 Task 3**

```powershell
git add wechat-host/godot-sdk/network.js tests/godot-wechat-core-api-stage-b-regression.cjs
git commit -m "feat: add wechat network task objects"
```

---

### Task 4: LogManager、RealtimeLogManager 与 UpdateManager

**Files:**
- Modify: `wechat-host/godot-sdk/logger.js`
- Create: `wechat-host/godot-sdk/update.js`
- Modify: `wechat-host/godot-sdk/sdk.js`
- Modify: `tests/godot-wechat-core-api-stage-b-regression.cjs`

- [ ] **Step 1: 运行 RED**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: FAIL with `sdk.logger.getLogManager is not a function` or missing `update.js`.

- [ ] **Step 2: 增强 logger**

Add:

```js
getLogManager(options)
getRealtimeLogManager()
```

If `wx.getLogManager` or `wx.getRealtimeLogManager` exists, return `{ ok: true, value: manager }`。If unavailable, return `WX_API_UNAVAILABLE` with `detail.api`。

- [ ] **Step 3: 新增 update 模块**

Create `createUpdate(options)` returning `getUpdateManager()`。The returned wrapper must expose:

```js
{
  kind: 'update-manager',
  raw,
  onCheckForUpdate,
  onUpdateReady,
  onUpdateFailed,
  applyUpdate,
}
```

Each event method delegates to the raw manager when available and returns `{ ok: true, value: unsubscribe }` when the raw manager has both `on*` and `off*`; otherwise it returns `{ ok: true, value: function noopUnsubscribe() {} }` after registering the `on*` handler.

- [ ] **Step 4: 聚合 update 并运行测试**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: manager assertions pass; failure moves to keyboard/open-data/account/share.

- [ ] **Step 5: 提交 Task 4**

```powershell
git add wechat-host/godot-sdk/logger.js wechat-host/godot-sdk/update.js wechat-host/godot-sdk/sdk.js tests/godot-wechat-core-api-stage-b-regression.cjs
git commit -m "feat: add wechat log and update managers"
```

---

### Task 5: keyboard 与 open-data

**Files:**
- Create: `wechat-host/godot-sdk/keyboard.js`
- Create: `wechat-host/godot-sdk/open-data.js`
- Modify: `wechat-host/godot-sdk/sdk.js`
- Modify: `tests/godot-wechat-core-api-stage-b-regression.cjs`

- [ ] **Step 1: 运行 RED**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: FAIL with missing `keyboard.js` or missing `open-data.js`.

- [ ] **Step 2: 实现 keyboard**

Create `createKeyboard(options)` returning:

```js
{
  showKeyboard,
  hideKeyboard,
  updateKeyboard,
  onKeyboardInput,
  offKeyboardInput,
  onKeyboardConfirm,
  offKeyboardConfirm,
  onKeyboardComplete,
  offKeyboardComplete,
  onKeyboardHeightChange,
  offKeyboardHeightChange,
  getState,
}
```

`showKeyboard()` stores `{ visible: true, value, maxLength, multiple }` only after `wx.showKeyboard` returns or succeeds. `hideKeyboard()` sets `visible=false` after hide succeeds. Event methods delegate to matching `wx.on*`/`wx.off*` and keep no business input logic.

- [ ] **Step 3: 实现 open-data**

Create `createOpenData(options)` returning:

```js
{
  getOpenDataContext,
  getSharedCanvas,
  postMessage,
  show,
  hide,
  getState,
}
```

`show(rect)` validates `width > 0` and `height > 0`，sets sharedCanvas size, sends `{ type: 'WXRender', x, y, width, height, devicePixelRatio }`，and returns visible state. `hide()` sends `{ type: 'WXDestroy' }` and returns `{ visible: false }`。No Unity GL hook and no Godot render replacement logic is allowed.

- [ ] **Step 4: 聚合并运行测试**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: keyboard/open-data assertions pass; failure moves to account/share extension.

- [ ] **Step 5: 提交 Task 5**

```powershell
git add wechat-host/godot-sdk/keyboard.js wechat-host/godot-sdk/open-data.js wechat-host/godot-sdk/sdk.js tests/godot-wechat-core-api-stage-b-regression.cjs
git commit -m "feat: add keyboard and open data core api"
```

---

### Task 6: auth/user/share 扩展

**Files:**
- Modify: `wechat-host/godot-sdk/auth.js`
- Modify: `wechat-host/godot-sdk/user.js`
- Modify: `wechat-host/godot-sdk/share.js`
- Modify: `tests/godot-wechat-core-api-stage-b-regression.cjs`

- [ ] **Step 1: 运行 RED**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: FAIL with `sdk.auth.login is not a function` or `sdk.share.hideShareMenu is not a function`.

- [ ] **Step 2: 增强 auth**

Add promise APIs:

```js
login(params)
checkSession(params)
getSetting(params)
getSystemSetting()
```

Use the same success/fail/promise normalization as `authorize()`。`getSystemSetting()` is sync; if unavailable, return `WX_API_UNAVAILABLE`。

- [ ] **Step 3: 增强 user**

Add:

```js
getUserInfo(params)
```

Keep `getUserProfile()` unchanged. Both functions record diagnostics on fail and preserve pending behavior when wx never calls back.

- [ ] **Step 4: 增强 share**

Add:

```js
hideShareMenu(params)
updateShareMenu(params)
onShareAppMessage(handler)
offShareAppMessage(handler)
```

`onShareAppMessage()` returns `{ ok: true, value: unsubscribe }` when registration succeeds. `offShareAppMessage()` calls wx only when available; unavailable returns structured failure.

- [ ] **Step 5: 运行测试确认通过**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: PASS.

- [ ] **Step 6: 提交 Task 6**

```powershell
git add wechat-host/godot-sdk/auth.js wechat-host/godot-sdk/user.js wechat-host/godot-sdk/share.js tests/godot-wechat-core-api-stage-b-regression.cjs
git commit -m "feat: extend wechat account and share api"
```

---

### Task 7: 包生成、release 报告与 Puerts 矩阵门禁

**Files:**
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
- Modify: `tests/wechat-commercial-release-regression.cjs`
- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
- Modify: `docs/project/puerts-commercial-gap-matrix.md`

- [ ] **Step 1: 扩展包结构测试**

Add `godot-sdk/common.js`、`lifecycle.js`、`update.js`、`keyboard.js`、`open-data.js` to `tests/validate-wechat-minigame-package.cjs` SDK file list. Assert `jsbradge.package.json.godotSdk.modules` includes `lifecycle`、`keyboard`、`openData`、`update`。

- [ ] **Step 2: 扩展打包 manifest**

Update package tool so `godotSdk.modules` includes:

```js
['sdk', 'common', 'capabilities', 'diagnostics', 'logger', 'lifecycle', 'update', 'fs', 'resource', 'cache', 'storage', 'network', 'canvas', 'touch', 'keyboard', 'openData', 'audio', 'auth', 'user', 'share', 'media']
```

Add:

```js
stageB: {
  coreApi: true,
  groups: ['lifecycle', 'tasks', 'logger', 'update', 'keyboard', 'openData', 'account', 'share']
}
```

- [ ] **Step 3: 扩展 release 报告**

Add a Chinese section:

```md
### 阶段 B 商业核心 API

- 生命周期：已纳入 SDK 模块与回归。
- 任务对象：request/download/upload 已纳入 task wrapper 回归。
- 日志/更新：LogManager、RealtimeLogManager、UpdateManager 已纳入回归。
- 键盘：show/hide/update 与事件注册注销已纳入回归。
- 开放数据：postMessage、sharedCanvas、show/hide 已纳入回归。
- 账号/分享：login、checkSession、getSetting、getUserInfo、share menu 已纳入回归。
- 结论：阶段 B 覆盖商业核心 API，但仍未达到完整 Puerts 商业级。
```

- [ ] **Step 4: 更新 Puerts 矩阵生成器**

Change explicit rows:

- `sdk.js` evidence mentions stage B core API regression.
- `logger.js` maps to `logger.js + update.js` and status becomes `已覆盖`.
- `mobileKeyboard/index.js` maps to `keyboard.js` and status becomes `已覆盖`.
- `open-data.js` maps to `open-data.js` and status becomes `已覆盖`.
- `upload-file.js` maps to `network.js task wrapper` and status becomes `已覆盖`.
- `canvas-context.js` remains `必须实现` unless Task 7 also adds 2D context lifecycle; do not mark it covered without implementation.
- `file-info.js`、`resType.js`、`resTypeOther.js` remain `必须实现` if not implemented in this stage.

Run generator to update `docs/project/puerts-commercial-gap-matrix.md`。

- [ ] **Step 5: 运行相关回归**

Run:

```powershell
npm run test:wechat-minigame-package
npm run test:wechat-commercial-release
npm run test:puerts-commercial-gap
```

Expected: all PASS.

- [ ] **Step 6: 提交 Task 7**

```powershell
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tests/validate-wechat-minigame-package.cjs tools/wechat-commercial-release/report-commercial-release.cjs tests/wechat-commercial-release-regression.cjs tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs docs/project/puerts-commercial-gap-matrix.md
git commit -m "docs: gate stage b core api release status"
```

---

### Task 8: 总回归与商业边界自检

**Files:**
- Modify only if verification exposes issues.

- [ ] **Step 1: 阶段 B 专项**

Run: `npm run test:wechat-core-api-stage-b`  
Expected: PASS.

- [ ] **Step 2: 现有 SDK 回归**

Run: `npm run test:godot-wechat-sdk`  
Expected: PASS.

- [ ] **Step 3: Puerts 矩阵门禁**

Run: `npm run test:puerts-commercial-gap`  
Expected: PASS and matrix still says `当前状态：未达到 Puerts 商业级`。

- [ ] **Step 4: 微信商业 release 回归**

Run: `npm run test:wechat-commercial-release`  
Expected: PASS.

- [ ] **Step 5: 禁止业务重绘和 Unity 专属逻辑扫描**

Run:

```powershell
rg -n "Basketball|JSGameManager|JSBallBehaviour|drawBasketball|direct visual overlay|marker fallback|wechat-canvas-visual|UnityManager|Unity GL|module-helper" wechat-host/godot-sdk
```

Expected: no output.

- [ ] **Step 6: 格式与工作区**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: `git diff --check` no output; after commits, branch is clean or only contains intended uncommitted generated artifacts.

---

## 自检清单

- [ ] 覆盖 spec 的系统生命周期、任务对象、日志/更新、键盘、开放数据、账号/授权/用户/分享。
- [ ] 保留 Godot 作为游戏运行主体，微信侧不写业务逻辑。
- [ ] 不做 canvas 业务重绘，不接受 marker/DirectVisual/validation fallback。
- [ ] 不复制 Puerts Unity 专属 callback、GL texture hook、Unity 音频状态。
- [ ] Puerts 差距矩阵仍然明确项目未达到完整商业级。
- [ ] 每个实现任务都有 RED、GREEN 和提交步骤。
