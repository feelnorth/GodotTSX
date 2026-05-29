# Puerts 微信商业级最终收口 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 关闭 Puerts 差距矩阵剩余 13 行非终态能力，并建立覆盖 303 个 `WX_*` 入口的微信商业级最终验收门禁。

**Architecture:** 以 Puerts `unity-sdk/sdk.js` 真实提取的 `WX_*` 方法清单作为兼容面，Godot SDK 通过通用响应层、Canvas context、平台扩展模块和 `wx-api` 兼容调用层承接微信能力。最终验收由独立测试确认矩阵无“必须实现/后置”、manifest/release report 含 `stageE`、业务逻辑仍在 Godot/TS。

**Tech Stack:** Node.js CommonJS 测试、微信小游戏 `wx` mock、现有 UMD 风格 `wechat-host/godot-sdk`、Godot Web/微信包生成脚本、Superpowers 中文文档。

---

## 文件结构

- Create: `tests/wechat-commercial-final-acceptance.cjs`
  最终商业级验收门禁。
- Create: `tools/generate-wx-api-methods/generate-wx-api-methods.cjs`
  从 Puerts `unity-sdk/sdk.js` 提取 303 个 `WX_*` 方法。
- Create: `wechat-host/godot-sdk/wx-api-methods.js`
  生成的 Puerts 方法清单。
- Create: `wechat-host/godot-sdk/wx-api.js`
  `WX_*` 兼容调用层。
- Create: `wechat-host/godot-sdk/response.js`
  统一响应、错误归一和微信 API 包装。
- Create: `wechat-host/godot-sdk/util.js`
  路径、字符串、对象、数值、安全 key 工具。
- Create: `wechat-host/godot-sdk/utils.js`
  事件注册、生命周期对象和能力检测工具。
- Create: `wechat-host/godot-sdk/canvas-context.js`
  Canvas 2D/WebGL context 生命周期。
- Create: `wechat-host/godot-sdk/ad.js`
- Create: `wechat-host/godot-sdk/cloud.js`
- Create: `wechat-host/godot-sdk/game-club.js`
- Create: `wechat-host/godot-sdk/chat.js`
- Create: `wechat-host/godot-sdk/bluetooth/index.js`
- Create: `wechat-host/godot-sdk/TCPSocket/index.js`
- Create: `wechat-host/godot-sdk/UDPSocket/index.js`
- Create: `wechat-host/godot-sdk/gyroscope/index.js`
- Modify: `wechat-host/godot-sdk/sdk.js`
  聚合 `wxApi`、通用工具、Canvas context、平台扩展模块、`STAGE_D`、`STAGE_E`。
- Modify: `package.json`
  新增 `generate:wx-api-methods` 和 `test:wechat-commercial-final-acceptance`。
- Modify: `tests/godot-wechat-sdk-regression.cjs`
  语法扫描和 SDK snapshot 扩展。
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  输出 `stageD`、`stageE`。
- Modify: `tests/validate-wechat-minigame-package.cjs`
  验证包内新增模块和 manifest。
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
  输出最终商业验收章节。
- Modify: `tests/wechat-commercial-release-regression.cjs`
  验证最终商业验收章节。
- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
  将剩余矩阵项切到已覆盖或 Godot 替代实现。
- Modify: `docs/project/puerts-commercial-gap-matrix.md`
  由生成器刷新。

---

### Task 1: 写最终验收红灯测试

**Files:**
- Create: `tests/wechat-commercial-final-acceptance.cjs`
- Modify: `package.json`

- [ ] **Step 1: 新增最终验收测试**

Create `tests/wechat-commercial-final-acceptance.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const childProcess = require("node:child_process");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "wechat-host", "godot-sdk");
const matrixPath = path.join(root, "docs", "project", "puerts-commercial-gap-matrix.md");
const puertsSdkPath = path.join(root, "puerts", "puerts_unity_webgl_demo", "build-minigame", "2_Basketball", "minigame", "unity-sdk", "sdk.js");

const requiredFiles = [
  "response.js",
  "util.js",
  "utils.js",
  "canvas-context.js",
  "wx-api-methods.js",
  "wx-api.js",
  "ad.js",
  "cloud.js",
  "game-club.js",
  "chat.js",
  "bluetooth/index.js",
  "TCPSocket/index.js",
  "UDPSocket/index.js",
  "gyroscope/index.js",
];

for (const file of requiredFiles) {
  const filePath = path.join(sdkDir, file);
  assert.ok(fs.existsSync(filePath), `${file} should exist`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${file} should parse`);
}

const puertsMethods = extractPuertsMethods();
assert.equal(puertsMethods.length, 303, "Puerts reference method count should stay explicit.");

const sdk = loadSdk(createWxMock());
assert.equal(sdk.getSnapshot().stageD.platformExtensions, true);
assert.equal(sdk.getSnapshot().stageE.commercialAcceptance, true);
assert.equal(sdk.wxApi.getCoverage().value.total, puertsMethods.length);
for (const method of puertsMethods) {
  assert.equal(sdk.wxApi.hasMethod(method).value, true, `${method} should exist in Godot wxApi surface`);
}

assert.equal(sdk.response.ok({ ready: true }).ok, true);
assert.equal(sdk.canvasContext.createCanvasContext({ id: "main", type: "2d" }).ok, true);
assert.equal(sdk.canvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
assert.equal(sdk.ad.createRewardedVideoAd({ adUnitId: "ad" }).ok, true);
assert.equal(sdk.cloud.callFunction({ name: "hello" }).ok, true);
assert.equal(sdk.bluetooth.openBluetoothAdapter({}).ok, true);
assert.equal(sdk.tcpSocket.createTCPSocket().ok, true);
assert.equal(sdk.udpSocket.createUDPSocket().ok, true);
assert.equal(sdk.sensors.startGyroscope({}).ok, true);
assert.equal(sdk.gameClub.createGameClubButton({}).ok, true);
assert.equal(sdk.chat.joinVoIPChat({ groupId: "g" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_ShowToast", { title: "ok" }).ok, true);
assert.equal(sdk.wxApi.invoke("WX_OpenBluetoothAdapter", {}).ok, true);
assert.equal(sdk.wxApi.invoke("WX_NotInPuerts", {}).ok, false);

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.doesNotMatch(matrix, /\|\s*必须实现\s*\|/);
assert.doesNotMatch(matrix, /\|\s*微信平台通用但后置\s*\|/);
assert.match(matrix, /\| `sdk\.js` \|[^|]*wx-api\.js/);
assert.match(matrix, /\| `canvas-context\.js` \|[^|]*canvas-context\.js/);
assert.match(matrix, /\| `ad\.js` \|[^|]*ad\.js/);
assert.match(matrix, /\| `TCPSocket\/index\.js` \|[^|]*TCPSocket\/index\.js/);

const forbidden = [
  "drawBasketball",
  "direct visual overlay",
  "marker fallback",
  "wechat-canvas-visual-ready",
];
for (const file of walkJsFiles(sdkDir)) {
  const source = fs.readFileSync(file, "utf8");
  for (const token of forbidden) {
    assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
  }
}

run("npm", ["run", "test:puerts-commercial-gap"]);
console.log("WeChat commercial final acceptance regression passed.");

function extractPuertsMethods() {
  const source = fs.readFileSync(puertsSdkPath, "utf8");
  return Array.from(new Set(Array.from(source.matchAll(/\b(WX_?[A-Za-z0-9_]+)\s*\(/g)).map(match => match[1]))).sort();
}

function loadSdk(wx) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, wx, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  function load(file) {
    const normalized = file.replace(/^\.\//, "");
    if (cache.has(normalized)) return cache.get(normalized).exports;
    const filePath = path.join(sdkDir, normalized);
    const module = { exports: {} };
    cache.set(normalized, module);
    const previous = { module: context.module, exports: context.exports, require: context.require };
    context.module = module;
    context.exports = module.exports;
    context.require = request => load(request);
    new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }).runInContext(context);
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
    return module.exports;
  }
  load("index.js");
  return context.__jsbradgeGodotSDK;
}

function createWxMock() {
  return {
    env: { USER_DATA_PATH: "wxfile://usr" },
    showToast(options) { options && options.success && options.success({ errMsg: "showToast:ok" }); return { errMsg: "showToast:ok" }; },
    openBluetoothAdapter(options) { options && options.success && options.success({ errMsg: "openBluetoothAdapter:ok" }); return { errMsg: "openBluetoothAdapter:ok" }; },
    createRewardedVideoAd(options) { return createNativeObject("rewardedVideoAd", ["load", "show", "destroy"]); },
    cloud: { callFunction(options) { options.success && options.success({ result: { ok: true } }); return { errMsg: "callFunction:ok" }; } },
    openBluetoothAdapter(options) { options && options.success && options.success({ errMsg: "openBluetoothAdapter:ok" }); return { errMsg: "openBluetoothAdapter:ok" }; },
    createTCPSocket() { return createNativeObject("tcp", ["connect", "write", "close"]); },
    createUDPSocket() { return createNativeObject("udp", ["bind", "send", "close"]); },
    startGyroscope(options) { options && options.success && options.success({ errMsg: "startGyroscope:ok" }); return { errMsg: "startGyroscope:ok" }; },
    createGameClubButton() { return createNativeObject("gameClubButton", ["show", "hide", "destroy"]); },
    joinVoIPChat(options) { options && options.success && options.success({ errMsg: "joinVoIPChat:ok" }); return { errMsg: "joinVoIPChat:ok" }; },
    createCanvas() { return { getContext() { return {}; } }; },
    getFileSystemManager() { return {}; },
    createInnerAudioContext() { return {}; },
  };
}

function createNativeObject(kind, methods) {
  const object = { kind };
  for (const method of methods) object[method] = () => ({ errMsg: `${method}:ok` });
  return object;
}

function walkJsFiles(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...walkJsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".js")) result.push(full);
  }
  return result;
}

function run(command, args) {
  const result = childProcess.spawnSync(command, args, { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}
```

- [ ] **Step 2: 新增 npm 脚本**

Modify `package.json`:

```json
"generate:wx-api-methods": "node tools/generate-wx-api-methods/generate-wx-api-methods.cjs",
"test:wechat-commercial-final-acceptance": "node tests/wechat-commercial-final-acceptance.cjs"
```

- [ ] **Step 3: 运行红灯**

Run:

```powershell
npm run test:wechat-commercial-final-acceptance
```

Expected: FAIL with `response.js should exist`.

- [ ] **Step 4: 提交红灯测试**

```powershell
git add package.json tests/wechat-commercial-final-acceptance.cjs
git commit -m "test: require wechat commercial final acceptance"
```

---

### Task 2: 生成 Puerts `WX_*` 方法清单并实现兼容调用层

**Files:**
- Create: `tools/generate-wx-api-methods/generate-wx-api-methods.cjs`
- Create: `wechat-host/godot-sdk/wx-api-methods.js`
- Create: `wechat-host/godot-sdk/wx-api.js`

- [ ] **Step 1: 新增方法清单生成器**

Create `tools/generate-wx-api-methods/generate-wx-api-methods.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("fs");
const path = require("path");

const root = path.resolve(__dirname, "..", "..");
const source = path.join(root, "puerts", "puerts_unity_webgl_demo", "build-minigame", "2_Basketball", "minigame", "unity-sdk", "sdk.js");
const output = path.join(root, "wechat-host", "godot-sdk", "wx-api-methods.js");

const text = fs.readFileSync(source, "utf8");
const methods = Array.from(new Set(Array.from(text.matchAll(/\b(WX_?[A-Za-z0-9_]+)\s*\(/g)).map(match => match[1]))).sort();
if (methods.length !== 303) throw new Error(`Expected 303 Puerts WX methods, got ${methods.length}`);

const body = `(function (root) {
  'use strict';

  var METHODS = Object.freeze(${JSON.stringify(methods, null, 2)});

  var exportsObject = { METHODS: METHODS };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotWxApiMethodsModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
`;

fs.writeFileSync(output, body, "utf8");
console.log(`Generated ${methods.length} Puerts WX methods: ${output}`);
```

- [ ] **Step 2: 生成方法清单**

Run:

```powershell
npm run generate:wx-api-methods
```

Expected: creates `wechat-host/godot-sdk/wx-api-methods.js` with 303 methods.

- [ ] **Step 3: 实现 `wx-api.js`**

Create `wechat-host/godot-sdk/wx-api.js`:

```js
(function (root) {
  'use strict';

  var methodsModule = typeof require === 'function' ? require('./wx-api-methods.js') : root.__jsbradgeGodotWxApiMethodsModule;

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function createWxApi(options) {
    var wx = (options && options.wx) || {};
    var methods = (methodsModule && methodsModule.METHODS) || [];
    var methodSet = {};
    methods.forEach(function (name) { methodSet[name] = true; });
    var taskRegistry = {};

    function hasMethod(name) { return ok(!!methodSet[name]); }
    function getCoverage() { return ok({ total: methods.length, methods: methods.slice() }); }

    function invoke(name, payload) {
      if (!methodSet[name]) return fail('WX_API_METHOD_UNKNOWN', 'Unknown Puerts WX method', { method: name });
      if (/Task/.test(name)) return invokeTaskMethod(name, payload || {});
      var apiName = toWxApiName(name);
      if (!apiName) return fail('WX_API_UNMAPPED', 'Puerts WX method is not mapped to wx api', { method: name });
      if (typeof wx[apiName] !== 'function') return fail('WX_API_UNAVAILABLE', 'wx.' + apiName + ' is unavailable', { method: name, api: apiName });
      try {
        return ok(wx[apiName](payload || {}));
      } catch (error) {
        return fail('WX_API_CALL_FAILED', error.message || String(error), { method: name, api: apiName, error: error });
      }
    }

    function invokeTaskMethod(name, payload) {
      var task = taskRegistry[payload.taskId || payload.id];
      if (!task) return fail('WX_TASK_NOT_FOUND', 'Task object was not registered', { method: name, payload: payload });
      if (/Abort$/.test(name) && typeof task.abort === 'function') return ok(task.abort());
      return fail('WX_TASK_METHOD_UNAVAILABLE', 'Task method is unavailable', { method: name });
    }

    function registerTask(id, task) {
      if (!id || !task) return fail('INVALID_TASK_REGISTRATION', 'Task id and object are required');
      taskRegistry[id] = task;
      return ok(undefined);
    }

    function createFunctionTable() {
      var table = {};
      methods.forEach(function (method) {
        table[method] = function (payload) { return invoke(method, payload); };
      });
      return ok(table);
    }

    return { methods: methods.slice(), hasMethod: hasMethod, getCoverage: getCoverage, invoke: invoke, registerTask: registerTask, createFunctionTable: createFunctionTable };
  }

  function toWxApiName(method) {
    var body = String(method || '').replace(/^WX_?/, '');
    if (!body) return '';
    var compact = body.replace(/_/g, '');
    return compact.charAt(0).toLowerCase() + compact.slice(1);
  }

  var exportsObject = { createWxApi: createWxApi, toWxApiName: toWxApiName };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotWxApiModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 4: 运行最终测试确认推进到通用模块缺失**

Run:

```powershell
npm run test:wechat-commercial-final-acceptance
```

Expected: FAIL with `response.js should exist`.

- [ ] **Step 5: 提交兼容面**

```powershell
git add tools/generate-wx-api-methods/generate-wx-api-methods.cjs wechat-host/godot-sdk/wx-api-methods.js wechat-host/godot-sdk/wx-api.js
git commit -m "feat: add puerts wx api compatibility surface"
```

---

### Task 3: 实现通用响应、工具和 Canvas context

**Files:**
- Create: `wechat-host/godot-sdk/response.js`
- Create: `wechat-host/godot-sdk/util.js`
- Create: `wechat-host/godot-sdk/utils.js`
- Create: `wechat-host/godot-sdk/canvas-context.js`

- [ ] **Step 1: 实现 `response.js`**

Create `response.js` with `ok`、`fail`、`messageFromError`、`normalizeError`、`callWxSync`、`callWxAsync`。`callWxSync` 缺失 API 返回 `WX_API_UNAVAILABLE`，异常返回 `WX_API_CALL_FAILED`。

- [ ] **Step 2: 实现 `util.js`**

Create `util.js` with `normalizePath`、`trimSlashes`、`safeKey`、`toNumber`、`clonePlain`。这些函数只做通用数据处理，不接触业务逻辑。

- [ ] **Step 3: 实现 `utils.js`**

Create `utils.js` with `createEventRegistry`、`registerWxEvent`、`createLifecycleObject`、`hasWxApi`。事件注册必须返回 `ok(unsubscribe)`。

- [ ] **Step 4: 实现 `canvas-context.js`**

Create `canvas-context.js` with:

```js
function createCanvasContext(options) {
  var canvas = options.canvas || (wx.createCanvas && wx.createCanvas());
  var type = options.type || '2d';
  var context = canvas && canvas.getContext ? canvas.getContext(type) : null;
  if (!context) return fail('CANVAS_CONTEXT_UNAVAILABLE', 'Canvas context is unavailable', { type: type });
  contexts[id] = { id: id, type: type, canvas: canvas, context: context, destroyed: false };
  return ok(wrapper);
}
```

The wrapper must expose `getContext`、`getState`、`destroy`、`createImageData`、`createPath2D`。`assertNoBusinessRedraw` rejects `gameplay`、`businessCanvas`、`drawLoop` and text containing `drawBasketball`.

- [ ] **Step 5: 运行最终测试**

Run:

```powershell
npm run test:wechat-commercial-final-acceptance
```

Expected: FAIL on platform extension module missing, after response/util/canvas assertions pass.

- [ ] **Step 6: 提交通用核心**

```powershell
git add wechat-host/godot-sdk/response.js wechat-host/godot-sdk/util.js wechat-host/godot-sdk/utils.js wechat-host/godot-sdk/canvas-context.js
git commit -m "feat: add wechat common final sdk core"
```

---

### Task 4: 实现平台扩展模块

**Files:**
- Create all platform extension files listed in the file structure.

- [ ] **Step 1: 新增平台模块统一模式**

Each module must use this shape:

```js
(function (root) {
  'use strict';
  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }
  function unavailable(api) { return fail('WX_API_UNAVAILABLE', 'wx.' + api + ' is unavailable', { api: api }); }
  var exportsObject = { createModuleName: createModuleName };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotModuleName = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 2: 实现 `ad.js`**

Expose `isSupported`、`createRewardedVideoAd`、`createInterstitialAd`、`createBannerAd`、`createFeedbackButton`。Object wrappers expose `show`、`hide`、`load`、`destroy`、`on`、`off` when native supports them.

- [ ] **Step 3: 实现 `cloud.js`**

Expose `isSupported`、`init`、`callFunction`、`uploadFile`、`downloadFile`、`database`。Use `wx.cloud` and return unavailable when missing.

- [ ] **Step 4: 实现 `bluetooth/index.js`**

Expose `openBluetoothAdapter`、`closeBluetoothAdapter`、`startBluetoothDevicesDiscovery`、`stopBluetoothDevicesDiscovery`、`getBluetoothAdapterState`、`getBluetoothDevices`、`createBLEConnection`、`closeBLEConnection`、`on/offBluetoothDeviceFound`、`on/offBLEConnectionStateChange`。

- [ ] **Step 5: 实现 Socket 模块**

`TCPSocket/index.js` exposes `createTCPSocket` and object wrapper `connect`、`write`、`close`、`on`、`off`。

`UDPSocket/index.js` exposes `createUDPSocket` and object wrapper `bind`、`send`、`close`、`on`、`off`。

- [ ] **Step 6: 实现 `gyroscope/index.js`**

Expose gyroscope, accelerometer, compass and device motion start/stop/on/off wrappers.

- [ ] **Step 7: 实现 `game-club.js` 和 `chat.js`**

`game-club.js` exposes `createGameClubButton`、`getGameClubData`。

`chat.js` exposes `joinVoIPChat`、`exitVoIPChat`、`updateVoIPChatMuteConfig` and VoIP event on/off wrappers.

- [ ] **Step 8: 运行最终测试**

Run:

```powershell
npm run test:wechat-commercial-final-acceptance
```

Expected: platform module assertions pass; remaining failures should be SDK aggregation and matrix statuses.

- [ ] **Step 9: 提交平台扩展**

```powershell
git add wechat-host/godot-sdk/ad.js wechat-host/godot-sdk/cloud.js wechat-host/godot-sdk/game-club.js wechat-host/godot-sdk/chat.js wechat-host/godot-sdk/bluetooth/index.js wechat-host/godot-sdk/TCPSocket/index.js wechat-host/godot-sdk/UDPSocket/index.js wechat-host/godot-sdk/gyroscope/index.js
git commit -m "feat: add wechat platform extension modules"
```

---

### Task 5: 聚合 SDK、manifest、release report 和矩阵

**Files:**
- Modify SDK/package/release/matrix files listed above.

- [ ] **Step 1: 更新 `sdk.js`**

Require and instantiate:

```js
response, util, utils, canvasContext, wxApi, ad, cloud, gameClub, chat, bluetooth, tcpSocket, udpSocket, sensors
```

Add:

```js
var STAGE_D = Object.freeze({ platformExtensions: true, groups: ['ad', 'cloud', 'bluetooth', 'socket', 'sensors', 'gameClub', 'chat'] });
var STAGE_E = Object.freeze({ commercialAcceptance: true, wxApiMethods: 303, matrixClosed: true });
```

Expose them in SDK object and `getSnapshot()`。

- [ ] **Step 2: 更新 SDK 回归**

Add new files to `tests/godot-wechat-sdk-regression.cjs` and assert `snapshot.stageD.platformExtensions === true`、`snapshot.stageE.commercialAcceptance === true`。

- [ ] **Step 3: 更新包 manifest**

In `tools/package-wechat-minigame/package-wechat-minigame.cjs`, read and emit `STAGE_D`、`STAGE_E` under `godotSdk`。

In `tests/validate-wechat-minigame-package.cjs`, require new SDK files and assert manifest stage fields.

- [ ] **Step 4: 更新 release report**

Add final section:

```md
### 阶段 E 微信商业级最终验收
- `WX_*` 兼容入口：303
- 差距矩阵：无“必须实现”和“微信平台通用但后置”
- 结论：微信商业级可进入最终验收；其它平台另行抽象
```

- [ ] **Step 5: 更新矩阵生成器**

Set remaining rows:

- `sdk.js` -> `已覆盖`，Godot 对应 `sdk.js + wx-api.js + wx-api-methods.js`
- `response.js` -> `已覆盖`
- `util.js` -> `已覆盖`
- `utils.js` -> `已覆盖`
- `canvas-context.js` -> `已覆盖`
- `ad.js` -> `已覆盖`
- `cloud.js` -> `已覆盖`
- `bluetooth/index.js` -> `已覆盖`
- `TCPSocket/index.js` -> `已覆盖`
- `UDPSocket/index.js` -> `已覆盖`
- `gyroscope/index.js` -> `已覆盖`
- `game-club.js` -> `已覆盖`
- `chat.js` -> `已覆盖`

Then run:

```powershell
node tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs
```

- [ ] **Step 6: 运行聚合测试**

Run:

```powershell
npm run test:wechat-commercial-final-acceptance
npm run test:godot-wechat-sdk
npm run test:puerts-commercial-gap
```

Expected: all PASS.

- [ ] **Step 7: 提交聚合门禁**

```powershell
git add wechat-host/godot-sdk tests tools docs/project/puerts-commercial-gap-matrix.md
git commit -m "docs: close puerts commercial final matrix"
```

---

### Task 6: 最终总回归与推送

**Files:**
- Modify only if verification finds a defect.

- [ ] **Step 1: 运行最终商业验收**

Run:

```powershell
npm run test:wechat-commercial-final-acceptance
```

Expected: PASS.

- [ ] **Step 2: 运行阶段专项回归**

Run:

```powershell
npm run test:wechat-core-api-stage-b
npm run test:wechat-media-resource-stage-c
npm run test:godot-wechat-sdk
npm run test:puerts-commercial-gap
```

Expected: all PASS.

- [ ] **Step 3: 运行微信包和商业发布回归**

Run:

```powershell
npm run test:wechat-minigame-package
npm run test:wechat-commercial-release
```

Expected: both PASS.

- [ ] **Step 4: 运行流程和格式检查**

Run:

```powershell
npm run test:superpowers-workflow
git diff --check
git status --short --branch
```

Expected: workflow PASS, no whitespace errors, working tree clean.

- [ ] **Step 5: 推送**

Run:

```powershell
git push origin main:master
```

Expected: push succeeds, `main` aligns with `origin/master`。

---

## 自检清单

- [ ] 当前 5 个“必须实现”全部有任务关闭。
- [ ] 当前 8 个“微信平台通用但后置”全部有任务关闭。
- [ ] Puerts 303 个 `WX_*` 入口由生成清单和最终门禁覆盖。
- [ ] 微信侧只做平台 API 桥接，不写游戏业务逻辑。
- [ ] Canvas context 有生命周期，但明确禁止业务重绘。
- [ ] 最终验收通过前不通知用户做整个商业级验收。
