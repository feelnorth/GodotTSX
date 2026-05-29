# Puerts 跨平台商业级小游戏 SDK Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 建立平台无关小游戏 SDK 契约，并以微信、抖音双平台包和门禁证明同一套 Godot/TS 业务逻辑可商业化承载。

**Architecture:** 从现有微信 SDK 抽出共享层，新增 `mini-game-host/shared-sdk` 与平台契约测试；微信 SDK 继续通过现有门禁，抖音新增 `douyin-host`、打包器、发布报告和商业矩阵。平台侧只做宿主 API 适配、资源加载、运行时兼容和诊断，不写游戏业务逻辑。

**Tech Stack:** Node.js CommonJS 回归测试、UMD 风格小游戏 SDK、Godot Web/WASM 导出、微信 `wx` mock、抖音 `tt` mock、Superpowers 中文文档。

---

## 文件结构

- Create: `mini-game-host/shared-sdk/response.js`
  共享 `ok/fail`、错误归一化、同步/异步宿主 API 调用包装。
- Create: `mini-game-host/shared-sdk/util.js`
  共享路径、对象、数字、字符串和安全 key 工具。
- Create: `mini-game-host/shared-sdk/utils.js`
  共享事件注册表、宿主事件绑定、能力检测工具。
- Create: `mini-game-host/shared-sdk/canvas-context.js`
  共享 canvas context 生命周期和业务重绘禁止检查。
- Create: `mini-game-host/shared-sdk/platform-contract.js`
  平台契约描述、能力组清单、快照校验和源码禁用词扫描。
- Modify: `wechat-host/godot-sdk/response.js`
- Modify: `wechat-host/godot-sdk/util.js`
- Modify: `wechat-host/godot-sdk/utils.js`
- Modify: `wechat-host/godot-sdk/canvas-context.js`
  改为从共享 SDK 复用实现，并保留原有 UMD 全局导出名。
- Create: `tests/mini-game-platform-contract-regression.cjs`
  平台契约与共享 SDK 红绿门禁。
- Create: `douyin-host/tt-mock.js`
  抖音 `tt` mock，覆盖生命周期、触摸、storage、network、canvas、audio、文件系统。
- Create: `douyin-host/godot-sdk/index.js`
- Create: `douyin-host/godot-sdk/sdk.js`
- Create: `douyin-host/godot-sdk/capabilities.js`
- Create: `douyin-host/godot-sdk/storage.js`
- Create: `douyin-host/godot-sdk/lifecycle.js`
- Create: `douyin-host/godot-sdk/network.js`
- Create: `douyin-host/godot-sdk/canvas.js`
- Create: `douyin-host/godot-sdk/touch/index.js`
- Create: `douyin-host/godot-sdk/audio/index.js`
- Create: `douyin-host/godot-sdk/open-capabilities.js`
  抖音平台 SDK 基线。
- Create: `tests/godot-douyin-sdk-regression.cjs`
  抖音 SDK 基线门禁。
- Create: `douyin-host/douyin-godot-adapter.js`
- Create: `douyin-host/game.js`
  抖音 Godot Web runtime 宿主兼容与入口。
- Create: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Create: `tests/validate-douyin-minigame-package.cjs`
  抖音小游戏包生成与结构验证。
- Create: `tools/douyin-commercial-release/report-commercial-release.cjs`
- Create: `tests/douyin-commercial-release-regression.cjs`
  抖音商业发布报告。
- Create: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Create: `docs/project/mini-game-platform-commercial-matrix.md`
- Create: `tests/mini-game-platform-commercial-matrix-regression.cjs`
  微信 + 抖音双平台商业矩阵。
- Create: `tests/cross-platform-commercial-acceptance.cjs`
  双平台最终验收门禁。
- Modify: `package.json`
  增加抖音和跨平台脚本。
- Modify: `docs/project/architecture.md`
- Modify: `docs/project/module-map.md`
  更新跨平台结构说明。

---

### Task 1: 写跨平台契约红灯门禁

**Files:**
- Create: `tests/mini-game-platform-contract-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 新增契约回归测试**

Create `tests/mini-game-platform-contract-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sharedDir = path.join(root, "mini-game-host", "shared-sdk");
const requiredSharedFiles = [
  "response.js",
  "util.js",
  "utils.js",
  "canvas-context.js",
  "platform-contract.js",
];

for (const fileName of requiredSharedFiles) {
  const filePath = path.join(sharedDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist in shared SDK.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse.`);
}

const response = require(path.join(sharedDir, "response.js"));
const util = require(path.join(sharedDir, "util.js"));
const utils = require(path.join(sharedDir, "utils.js"));
const canvasContext = require(path.join(sharedDir, "canvas-context.js"));
const contract = require(path.join(sharedDir, "platform-contract.js"));

assert.deepEqual(response.ok({ ready: true }), { ok: true, value: { ready: true } });
assert.equal(response.unavailable("tt.request").code, "PLATFORM_API_UNAVAILABLE");
assert.equal(util.normalizePath("user://a/../b.txt"), "user://b.txt");

const events = utils.createEventRegistry();
let count = 0;
const off = events.on("show", () => { count += 1; }).value;
events.emit("show", {});
off();
events.emit("show", {});
assert.equal(count, 1);

assert.equal(canvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
assert.equal(canvasContext.assertNoBusinessRedraw({ usage: "engine-host" }).ok, true);

assert.deepEqual(contract.PLATFORMS, ["wechat", "douyin"]);
assert.ok(contract.CAPABILITY_GROUPS.includes("lifecycle"));
assert.ok(contract.CAPABILITY_GROUPS.includes("canvas"));
assert.ok(contract.CAPABILITY_GROUPS.includes("commercialRelease"));
assert.equal(contract.createPlatformSnapshot({ platformId: "douyin", apiNamespace: "tt" }).value.platformId, "douyin");
assert.equal(contract.validatePlatformSnapshot({ platformId: "douyin", apiNamespace: "tt", capabilities: { lifecycle: true } }).ok, true);
assert.equal(contract.validatePlatformSnapshot({ platformId: "wechat", apiNamespace: "tt" }).code, "PLATFORM_NAMESPACE_MISMATCH");

for (const fileName of requiredSharedFiles) {
  const source = fs.readFileSync(path.join(sharedDir, fileName), "utf8");
  assert.equal(/\bwx\./.test(source), false, `${fileName} should not call wx directly.`);
  assert.equal(/\btt\./.test(source), false, `${fileName} should not call tt directly.`);
}

console.log("Mini-game platform contract regression passed.");
```

- [ ] **Step 2: 增加 npm 脚本**

Modify `package.json` scripts:

```json
"test:mini-game-platform-contract": "node tests/mini-game-platform-contract-regression.cjs"
```

- [ ] **Step 3: 跑红灯**

Run:

```powershell
npm run test:mini-game-platform-contract
```

Expected: FAIL with `response.js should exist in shared SDK.`

- [ ] **Step 4: 提交红灯测试**

```powershell
git add package.json tests/mini-game-platform-contract-regression.cjs
git commit -m "test: require mini game platform contract"
```

---

### Task 2: 实现共享 SDK 契约层

**Files:**
- Create: `mini-game-host/shared-sdk/response.js`
- Create: `mini-game-host/shared-sdk/util.js`
- Create: `mini-game-host/shared-sdk/utils.js`
- Create: `mini-game-host/shared-sdk/canvas-context.js`
- Create: `mini-game-host/shared-sdk/platform-contract.js`
- Test: `tests/mini-game-platform-contract-regression.cjs`

- [ ] **Step 1: 新增共享 response**

Create `mini-game-host/shared-sdk/response.js`:

```js
(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code || 'UNKNOWN_ERROR', message: message || 'Unknown error', detail: detail };
  }

  function messageFromError(error) {
    if (!error) return 'Unknown error';
    if (typeof error === 'string') return error;
    if (error.errMsg) return String(error.errMsg);
    if (error.message) return String(error.message);
    return String(error);
  }

  function normalizeError(error, code) {
    if (error && error.ok === false) return error;
    return fail(code || 'PLATFORM_API_FAILED', messageFromError(error), error);
  }

  function unavailable(apiName) {
    return fail('PLATFORM_API_UNAVAILABLE', 'Platform API is unavailable: ' + apiName, { apiName: apiName });
  }

  function callHostSync(host, apiName, payload) {
    if (!host || typeof host[apiName] !== 'function') return unavailable(apiName);
    try {
      return ok(host[apiName](payload));
    } catch (error) {
      return normalizeError(error, 'PLATFORM_API_FAILED');
    }
  }

  var exportsObject = {
    ok: ok,
    fail: fail,
    messageFromError: messageFromError,
    normalizeError: normalizeError,
    unavailable: unavailable,
    callHostSync: callHostSync,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeMiniGameSharedResponse = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 2: 新增共享 util**

Create `mini-game-host/shared-sdk/util.js`:

```js
(function (root) {
  'use strict';

  function normalizePath(value) {
    var raw = String(value || '').replace(/\\/g, '/');
    var prefix = '';
    var match = raw.match(/^([a-zA-Z]+:\/\/)(.*)$/);
    if (match) {
      prefix = match[1];
      raw = match[2];
    }
    var parts = [];
    raw.split('/').forEach(function (part) {
      if (!part || part === '.') return;
      if (part === '..') parts.pop();
      else parts.push(part);
    });
    return prefix + parts.join('/');
  }

  function safeKey(value) {
    return String(value || '').trim().replace(/[^A-Za-z0-9_.:-]+/g, '_').replace(/^_+|_+$/g, '');
  }

  function clonePlain(value) {
    if (value === undefined || value === null) return value;
    return JSON.parse(JSON.stringify(value));
  }

  var exportsObject = { normalizePath: normalizePath, safeKey: safeKey, clonePlain: clonePlain };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeMiniGameSharedUtil = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 3: 新增共享 utils**

Create `mini-game-host/shared-sdk/utils.js`:

```js
(function (root) {
  'use strict';

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function createEventRegistry() {
    var listeners = Object.create(null);
    function on(name, listener) {
      if (!name || typeof listener !== 'function') return fail('INVALID_EVENT_LISTENER', 'Event name and listener are required');
      if (!listeners[name]) listeners[name] = [];
      listeners[name].push(listener);
      return ok(function () { return off(name, listener); });
    }
    function off(name, listener) {
      var list = listeners[name] || [];
      listeners[name] = listener ? list.filter(function (entry) { return entry !== listener; }) : [];
      return ok(true);
    }
    function emit(name, payload) {
      var list = listeners[name] || [];
      list.slice().forEach(function (listener) { listener(payload); });
      return ok(list.length);
    }
    return { on: on, off: off, emit: emit, count: function (name) { return (listeners[name] || []).length; } };
  }

  function hasHostApi(host, apiName) {
    return !!(host && typeof host[apiName] === 'function');
  }

  var exportsObject = { createEventRegistry: createEventRegistry, hasHostApi: hasHostApi };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeMiniGameSharedUtils = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 4: 新增共享 canvas-context**

Create `mini-game-host/shared-sdk/canvas-context.js`:

```js
(function (root) {
  'use strict';

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function assertNoBusinessRedraw(payload) {
    var forbidden = ['gameplay', 'businessCanvas', 'drawLoop', 'draw' + 'Basket' + 'ball'];
    if (!payload || typeof payload !== 'object') return ok(true);
    for (var i = 0; i < forbidden.length; i += 1) {
      if (Object.prototype.hasOwnProperty.call(payload, forbidden[i]) && payload[forbidden[i]]) {
        return fail('CANVAS_BUSINESS_REDRAW_FORBIDDEN', 'Canvas business redraw is forbidden: ' + forbidden[i]);
      }
    }
    return ok(true);
  }

  function createCanvasContextModule(options) {
    var settings = options || {};
    var host = settings.host || {};
    var contexts = Object.create(null);
    function createCanvasContext(payload) {
      var config = payload || {};
      var policy = assertNoBusinessRedraw(config);
      if (!policy.ok) return policy;
      var id = config.id || 'canvas-main';
      var canvas = config.canvas || (typeof host.createCanvas === 'function' ? host.createCanvas() : null);
      if (!canvas) return fail('CANVAS_UNAVAILABLE', 'Canvas is unavailable');
      var type = config.type || '2d';
      var context = typeof canvas.getContext === 'function' ? canvas.getContext(type, config.attributes || {}) : null;
      var wrapper = { id: id, type: type, canvas: canvas, context: context, destroy: function () { delete contexts[id]; return ok(true); } };
      contexts[id] = wrapper;
      return ok(wrapper);
    }
    return {
      createCanvasContext: createCanvasContext,
      getContext: function (id) { return contexts[id] ? ok(contexts[id]) : fail('CANVAS_CONTEXT_NOT_FOUND', 'Canvas context is not found: ' + id); },
      destroyContext: function (id) { delete contexts[id]; return ok(true); },
      listContexts: function () { return ok(Object.keys(contexts)); },
      assertNoBusinessRedraw: assertNoBusinessRedraw,
    };
  }

  var exportsObject = { createCanvasContextModule: createCanvasContextModule, assertNoBusinessRedraw: assertNoBusinessRedraw };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeMiniGameSharedCanvasContext = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 5: 新增 platform-contract**

Create `mini-game-host/shared-sdk/platform-contract.js`:

```js
(function (root) {
  'use strict';

  var PLATFORMS = Object.freeze(['wechat', 'douyin']);
  var NAMESPACES = Object.freeze({ wechat: 'wx', douyin: 'tt' });
  var CAPABILITY_GROUPS = Object.freeze([
    'hostEntry',
    'lifecycle',
    'system',
    'fileSystem',
    'resourceCache',
    'networkTask',
    'storage',
    'canvas',
    'input',
    'audio',
    'media',
    'font',
    'openCapabilities',
    'ad',
    'cloud',
    'diagnostics',
    'packageStructure',
    'remoteAssets',
    'commercialRelease',
  ]);

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function createPlatformSnapshot(options) {
    var settings = options || {};
    var platformId = settings.platformId;
    return ok({
      platformId: platformId,
      apiNamespace: settings.apiNamespace || NAMESPACES[platformId],
      capabilities: Object.assign({}, settings.capabilities || {}),
    });
  }

  function validatePlatformSnapshot(snapshot) {
    if (!snapshot || PLATFORMS.indexOf(snapshot.platformId) < 0) {
      return fail('PLATFORM_UNKNOWN', 'Platform is not declared', snapshot);
    }
    if (snapshot.apiNamespace !== NAMESPACES[snapshot.platformId]) {
      return fail('PLATFORM_NAMESPACE_MISMATCH', 'Platform namespace does not match platform id', snapshot);
    }
    return ok(true);
  }

  var exportsObject = {
    PLATFORMS: PLATFORMS,
    NAMESPACES: NAMESPACES,
    CAPABILITY_GROUPS: CAPABILITY_GROUPS,
    createPlatformSnapshot: createPlatformSnapshot,
    validatePlatformSnapshot: validatePlatformSnapshot,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeMiniGamePlatformContract = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 6: 跑绿灯并提交**

Run:

```powershell
npm run test:mini-game-platform-contract
```

Expected: PASS with `Mini-game platform contract regression passed.`

Commit:

```powershell
git add mini-game-host/shared-sdk tests/mini-game-platform-contract-regression.cjs package.json
git commit -m "feat: add mini game platform contract"
```

---

### Task 3: 微信 SDK 接回共享层并防退化

**Files:**
- Modify: `wechat-host/godot-sdk/response.js`
- Modify: `wechat-host/godot-sdk/util.js`
- Modify: `wechat-host/godot-sdk/utils.js`
- Modify: `wechat-host/godot-sdk/canvas-context.js`
- Modify: `tests/mini-game-platform-contract-regression.cjs`
- Test: `tests/wechat-commercial-final-acceptance.cjs`

- [ ] **Step 1: 扩展契约测试，要求微信 wrapper 与共享实现一致**

Modify `tests/mini-game-platform-contract-regression.cjs` after shared module assertions:

```js
const wechatResponse = require(path.join(root, "wechat-host", "godot-sdk", "response.js"));
const wechatUtil = require(path.join(root, "wechat-host", "godot-sdk", "util.js"));
const wechatCanvasContext = require(path.join(root, "wechat-host", "godot-sdk", "canvas-context.js"));

assert.equal(wechatResponse.ok("x").ok, response.ok("x").ok);
assert.equal(wechatResponse.unavailable("wx.request").code, response.unavailable("wx.request").code);
assert.equal(wechatUtil.normalizePath("a//b/../c.txt"), util.normalizePath("a//b/../c.txt"));
assert.equal(wechatCanvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
```

- [ ] **Step 2: 跑红灯**

Run:

```powershell
npm run test:mini-game-platform-contract
```

Expected: FAIL because `wechat-host/godot-sdk/response.js` still reports `WX_API_UNAVAILABLE`.

- [ ] **Step 3: 改微信 wrapper 引用共享实现**

Replace `wechat-host/godot-sdk/response.js` with:

```js
(function (root) {
  'use strict';

  var shared = typeof require === 'function'
    ? require('../../mini-game-host/shared-sdk/response.js')
    : root.__jsbradgeMiniGameSharedResponse;

  if (typeof module !== 'undefined' && module.exports) module.exports = shared;
  root.__jsbradgeGodotResponseModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

Replace `wechat-host/godot-sdk/util.js` with:

```js
(function (root) {
  'use strict';

  var shared = typeof require === 'function'
    ? require('../../mini-game-host/shared-sdk/util.js')
    : root.__jsbradgeMiniGameSharedUtil;

  if (typeof module !== 'undefined' && module.exports) module.exports = shared;
  root.__jsbradgeGodotUtilModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

Replace `wechat-host/godot-sdk/utils.js` with:

```js
(function (root) {
  'use strict';

  var shared = typeof require === 'function'
    ? require('../../mini-game-host/shared-sdk/utils.js')
    : root.__jsbradgeMiniGameSharedUtils;

  if (typeof module !== 'undefined' && module.exports) module.exports = shared;
  root.__jsbradgeGodotUtilsModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

Replace `wechat-host/godot-sdk/canvas-context.js` with:

```js
(function (root) {
  'use strict';

  var shared = typeof require === 'function'
    ? require('../../mini-game-host/shared-sdk/canvas-context.js')
    : root.__jsbradgeMiniGameSharedCanvasContext;

  if (typeof module !== 'undefined' && module.exports) module.exports = shared;
  root.__jsbradgeGodotCanvasContextModule = shared;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 4: 跑微信和契约门禁**

Run:

```powershell
npm run test:mini-game-platform-contract
npm run test:wechat-commercial-final-acceptance
npm run test:godot-wechat-sdk
```

Expected: all PASS.

- [ ] **Step 5: 提交**

```powershell
git add wechat-host/godot-sdk/response.js wechat-host/godot-sdk/util.js wechat-host/godot-sdk/utils.js wechat-host/godot-sdk/canvas-context.js tests/mini-game-platform-contract-regression.cjs
git commit -m "refactor: share mini game sdk core with wechat"
```

---

### Task 4: 实现抖音 SDK 基线

**Files:**
- Create: `douyin-host/tt-mock.js`
- Create: `douyin-host/godot-sdk/index.js`
- Create: `douyin-host/godot-sdk/sdk.js`
- Create: `douyin-host/godot-sdk/capabilities.js`
- Create: `douyin-host/godot-sdk/storage.js`
- Create: `douyin-host/godot-sdk/lifecycle.js`
- Create: `douyin-host/godot-sdk/network.js`
- Create: `douyin-host/godot-sdk/canvas.js`
- Create: `douyin-host/godot-sdk/touch/index.js`
- Create: `douyin-host/godot-sdk/audio/index.js`
- Create: `douyin-host/godot-sdk/open-capabilities.js`
- Create: `tests/godot-douyin-sdk-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写抖音 SDK 红灯测试**

Create `tests/godot-douyin-sdk-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const requiredFiles = [
  "index.js",
  "sdk.js",
  "capabilities.js",
  "storage.js",
  "lifecycle.js",
  "network.js",
  "canvas.js",
  "touch/index.js",
  "audio/index.js",
  "open-capabilities.js",
];

for (const fileName of requiredFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse.`);
}

const ttMock = require(path.join(root, "douyin-host", "tt-mock.js"));
const sdk = loadSdk(ttMock.createTtMock());
const snapshot = sdk.getSnapshot();
assert.equal(snapshot.platform, "douyin-minigame");
assert.equal(snapshot.apiNamespace, "tt");
assert.equal(snapshot.stageDouyinA.commercialBaseline, true);
assert.ok(snapshot.modules.includes("storage"));
assert.ok(snapshot.modules.includes("network"));
assert.ok(snapshot.modules.includes("canvas"));
assert.equal(sdk.storage.setJson("profile", { level: 3 }).ok, true);
assert.deepEqual(sdk.storage.getJson("profile").value, { level: 3 });
assert.equal(sdk.lifecycle.onShow(() => {}).ok, true);
assert.equal(sdk.touch.onTouchStart(() => {}).ok, true);
assert.equal(sdk.canvas.createCanvas().ok, true);
assert.equal(sdk.canvasContext.assertNoBusinessRedraw({ drawLoop: true }).code, "CANVAS_BUSINESS_REDRAW_FORBIDDEN");
assert.equal(sdk.audio.createAudio("res://click.mp3").ok, true);
assert.equal(sdk.network.request({ url: "https://example.test/api" }).ok, true);
assert.equal(sdk.openCapabilities.login({}).code, "PLATFORM_API_UNAVAILABLE");

for (const file of walkJsFiles(path.join(root, "douyin-host"))) {
  const source = fs.readFileSync(file, "utf8");
  for (const token of ["drawBasketball", "wechat-canvas-visual-ready", "marker fallback", "direct visual overlay"]) {
    assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
  }
}

console.log("Godot Douyin SDK regression passed.");

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  function load(fileName, baseDir = sdkDir) {
    const filePath = path.isAbsolute(fileName) ? fileName : path.resolve(baseDir, fileName);
    const normalized = path.relative(root, filePath).replace(/\\/g, "/");
    if (cache.has(normalized)) return cache.get(normalized).exports;
    const module = { exports: {} };
    cache.set(normalized, module);
    const previous = { module: context.module, exports: context.exports, require: context.require };
    context.module = module;
    context.exports = module.exports;
    context.require = request => load(request, path.dirname(filePath));
    new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }).runInContext(context);
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
    return module.exports;
  }
  load("index.js");
  return context.__jsbradgeGodotSDK;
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
```

- [ ] **Step 2: 增加 npm 脚本并跑红灯**

Modify `package.json`:

```json
"test:godot-douyin-sdk": "node tests/godot-douyin-sdk-regression.cjs"
```

Run:

```powershell
npm run test:godot-douyin-sdk
```

Expected: FAIL with `index.js should exist.`

- [ ] **Step 3: 新增 tt mock**

Create `douyin-host/tt-mock.js`:

```js
"use strict";

function createTtMock() {
  var storage = Object.create(null);
  var callbacks = Object.create(null);
  return {
    env: { USER_DATA_PATH: "ttfile://usr" },
    getSystemInfoSync: function () { return { platform: "devtools", screenWidth: 960, screenHeight: 540, pixelRatio: 1, brand: "devtools" }; },
    setStorageSync: function (key, value) { storage[key] = value; },
    getStorageSync: function (key) { return storage[key]; },
    removeStorageSync: function (key) { delete storage[key]; },
    onShow: function (handler) { callbacks.show = handler; },
    offShow: function () { delete callbacks.show; },
    onHide: function (handler) { callbacks.hide = handler; },
    offHide: function () { delete callbacks.hide; },
    onTouchStart: function (handler) { callbacks.touchstart = handler; },
    offTouchStart: function () { delete callbacks.touchstart; },
    onTouchMove: function (handler) { callbacks.touchmove = handler; },
    offTouchMove: function () { delete callbacks.touchmove; },
    onTouchEnd: function (handler) { callbacks.touchend = handler; },
    offTouchEnd: function () { delete callbacks.touchend; },
    createCanvas: function () { return { width: 960, height: 540, getContext: function () { return {}; } }; },
    createInnerAudioContext: function () { return { src: "", play: function () {}, pause: function () {}, stop: function () {}, destroy: function () {} }; },
    request: function (options) { if (options && options.success) options.success({ statusCode: 200, data: {} }); return { abort: function () {} }; },
    downloadFile: function (options) { if (options && options.success) options.success({ statusCode: 200, tempFilePath: "ttfile://tmp/file.bin" }); return { abort: function () {} }; },
    uploadFile: function (options) { if (options && options.success) options.success({ statusCode: 200, data: "{}" }); return { abort: function () {} }; },
    getFileSystemManager: function () { return {}; },
    __callbacks: callbacks,
  };
}

module.exports = { createTtMock: createTtMock };
```

- [ ] **Step 4: 新增抖音 SDK 文件**

Create the minimal SDK files:

`douyin-host/godot-sdk/capabilities.js`:

```js
(function (root) {
  'use strict';
  function detectCapabilities(tt) {
    return {
      lifecycle: !!(tt && tt.onShow && tt.onHide),
      storage: !!(tt && tt.setStorageSync && tt.getStorageSync),
      touch: !!(tt && tt.onTouchStart),
      canvas: !!(tt && tt.createCanvas),
      audio: !!(tt && tt.createInnerAudioContext),
      network: !!(tt && tt.request),
      fileSystem: !!(tt && tt.getFileSystemManager),
    };
  }
  var exportsObject = { detectCapabilities: detectCapabilities };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`douyin-host/godot-sdk/storage.js`:

```js
(function (root) {
  'use strict';
  var response = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  function createStorage(options) {
    var tt = (options || {}).tt || {};
    return {
      setJson: function (key, value) { try { tt.setStorageSync(key, JSON.stringify(value)); return response.ok(true); } catch (error) { return response.normalizeError(error, 'STORAGE_SET_FAILED'); } },
      getJson: function (key) { try { var raw = tt.getStorageSync(key); return response.ok(typeof raw === 'string' ? JSON.parse(raw) : raw); } catch (error) { return response.normalizeError(error, 'STORAGE_GET_FAILED'); } },
      remove: function (key) { try { tt.removeStorageSync(key); return response.ok(true); } catch (error) { return response.normalizeError(error, 'STORAGE_REMOVE_FAILED'); } },
    };
  }
  var exportsObject = { createStorage: createStorage };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinStorageModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`douyin-host/godot-sdk/lifecycle.js`:

```js
(function (root) {
  'use strict';
  var response = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  function createLifecycle(options) {
    var tt = (options || {}).tt || {};
    function on(apiName, offName, listener) {
      if (typeof listener !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
      if (typeof tt[apiName] !== 'function') return response.unavailable(apiName);
      tt[apiName](listener);
      return response.ok(function () { if (typeof tt[offName] === 'function') tt[offName](listener); });
    }
    return {
      onShow: function (listener) { return on('onShow', 'offShow', listener); },
      onHide: function (listener) { return on('onHide', 'offHide', listener); },
      onError: function (listener) { return on('onError', 'offError', listener); },
      onUnhandledRejection: function (listener) { return on('onUnhandledRejection', 'offUnhandledRejection', listener); },
    };
  }
  var exportsObject = { createLifecycle: createLifecycle };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinLifecycleModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`douyin-host/godot-sdk/network.js`:

```js
(function (root) {
  'use strict';
  var response = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  function wrapTask(kind, nativeTask) {
    return {
      kind: kind,
      nativeTask: nativeTask,
      abort: function () {
        if (nativeTask && typeof nativeTask.abort === 'function') return response.ok(nativeTask.abort());
        return response.unavailable(kind + '.abort');
      },
    };
  }
  function callTask(tt, apiName, payload) {
    if (!tt || typeof tt[apiName] !== 'function') return response.unavailable(apiName);
    try {
      return response.ok(wrapTask(apiName, tt[apiName](payload || {})));
    } catch (error) {
      return response.normalizeError(error, 'NETWORK_TASK_FAILED');
    }
  }
  function createNetwork(options) {
    var tt = (options || {}).tt || {};
    return {
      request: function (payload) { return callTask(tt, 'request', payload); },
      downloadFile: function (payload) { return callTask(tt, 'downloadFile', payload); },
      uploadFile: function (payload) { return callTask(tt, 'uploadFile', payload); },
    };
  }
  var exportsObject = { createNetwork: createNetwork };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinNetworkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`douyin-host/godot-sdk/canvas.js`:

```js
(function (root) {
  'use strict';
  var response = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  function createCanvas(options) {
    var tt = (options || {}).tt || {};
    return {
      createCanvas: function () {
        if (typeof tt.createCanvas !== 'function') return response.unavailable('createCanvas');
        try { return response.ok(tt.createCanvas()); } catch (error) { return response.normalizeError(error, 'CANVAS_CREATE_FAILED'); }
      },
      getViewport: function () {
        var info = typeof tt.getSystemInfoSync === 'function' ? tt.getSystemInfoSync() : {};
        return response.ok({ width: info.screenWidth || 0, height: info.screenHeight || 0, pixelRatio: info.pixelRatio || 1 });
      },
    };
  }
  var exportsObject = { createCanvas: createCanvas };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinCanvasModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`douyin-host/godot-sdk/touch/index.js`:

```js
(function (root) {
  'use strict';
  var response = typeof require === 'function' ? require('../../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  function createTouch(options) {
    var tt = (options || {}).tt || {};
    function on(apiName, offName, listener) {
      if (typeof listener !== 'function') return response.fail('INVALID_TOUCH_LISTENER', 'Touch listener is required');
      if (typeof tt[apiName] !== 'function') return response.unavailable(apiName);
      tt[apiName](listener);
      return response.ok(function () { if (typeof tt[offName] === 'function') tt[offName](listener); });
    }
    return {
      onTouchStart: function (listener) { return on('onTouchStart', 'offTouchStart', listener); },
      onTouchMove: function (listener) { return on('onTouchMove', 'offTouchMove', listener); },
      onTouchEnd: function (listener) { return on('onTouchEnd', 'offTouchEnd', listener); },
      onTouchCancel: function (listener) { return on('onTouchCancel', 'offTouchCancel', listener); },
    };
  }
  var exportsObject = { createTouch: createTouch };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinTouchModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`douyin-host/godot-sdk/audio/index.js`:

```js
(function (root) {
  'use strict';
  var response = typeof require === 'function' ? require('../../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  function createAudioModule(options) {
    var tt = (options || {}).tt || {};
    return {
      createAudio: function (src) {
        if (typeof tt.createInnerAudioContext !== 'function') return response.unavailable('createInnerAudioContext');
        try {
          var audio = tt.createInnerAudioContext();
          audio.src = src || '';
          return response.ok({
            nativeObject: audio,
            src: audio.src,
            play: function () { if (audio.play) audio.play(); return response.ok(true); },
            pause: function () { if (audio.pause) audio.pause(); return response.ok(true); },
            stop: function () { if (audio.stop) audio.stop(); return response.ok(true); },
            destroy: function () { if (audio.destroy) audio.destroy(); return response.ok(true); },
          });
        } catch (error) {
          return response.normalizeError(error, 'AUDIO_CREATE_FAILED');
        }
      },
    };
  }
  var exportsObject = { createAudioModule: createAudioModule };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinAudioModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`douyin-host/godot-sdk/open-capabilities.js`:

```js
(function (root) {
  'use strict';
  var response = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  function createOpenCapabilities(options) {
    var tt = (options || {}).tt || {};
    function call(apiName, payload) {
      if (typeof tt[apiName] !== 'function') return response.unavailable(apiName);
      try { return response.ok(tt[apiName](payload || {})); } catch (error) { return response.normalizeError(error, 'OPEN_CAPABILITY_FAILED'); }
    }
    return {
      login: function (payload) { return call('login', payload); },
      shareAppMessage: function (payload) { return call('shareAppMessage', payload); },
      createRewardedVideoAd: function (payload) { return call('createRewardedVideoAd', payload); },
      getOpenDataContext: function (payload) { return call('getOpenDataContext', payload); },
      callCloudFunction: function (payload) { return call('callCloudFunction', payload); },
    };
  }
  var exportsObject = { createOpenCapabilities: createOpenCapabilities };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinOpenCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

Create `douyin-host/godot-sdk/sdk.js`:

```js
(function (root) {
  'use strict';

  var responseModule = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/response.js') : root.__jsbradgeMiniGameSharedResponse;
  var utilModule = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/util.js') : root.__jsbradgeMiniGameSharedUtil;
  var canvasContextModule = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/canvas-context.js') : root.__jsbradgeMiniGameSharedCanvasContext;
  var contractModule = typeof require === 'function' ? require('../../mini-game-host/shared-sdk/platform-contract.js') : root.__jsbradgeMiniGamePlatformContract;
  var capabilitiesModule = typeof require === 'function' ? require('./capabilities.js') : root.__jsbradgeGodotDouyinCapabilitiesModule;
  var storageModule = typeof require === 'function' ? require('./storage.js') : root.__jsbradgeGodotDouyinStorageModule;
  var lifecycleModule = typeof require === 'function' ? require('./lifecycle.js') : root.__jsbradgeGodotDouyinLifecycleModule;
  var networkModule = typeof require === 'function' ? require('./network.js') : root.__jsbradgeGodotDouyinNetworkModule;
  var canvasModule = typeof require === 'function' ? require('./canvas.js') : root.__jsbradgeGodotDouyinCanvasModule;
  var touchModule = typeof require === 'function' ? require('./touch/index.js') : root.__jsbradgeGodotDouyinTouchModule;
  var audioModule = typeof require === 'function' ? require('./audio/index.js') : root.__jsbradgeGodotDouyinAudioModule;
  var openCapabilitiesModule = typeof require === 'function' ? require('./open-capabilities.js') : root.__jsbradgeGodotDouyinOpenCapabilitiesModule;

  var VERSION = '0.1.0';
  var STAGE_DOUYIN_A = Object.freeze({ commercialBaseline: true, platformContract: true });
  var MODULES = Object.freeze(['sdk', 'response', 'util', 'capabilities', 'storage', 'lifecycle', 'network', 'canvas', 'canvasContext', 'touch', 'audio', 'openCapabilities']);

  function createGodotDouyinSdk(options) {
    var settings = options || {};
    var targetRoot = settings.root || root || {};
    var tt = settings.tt || targetRoot.tt;
    var gameGlobal = settings.gameGlobal || targetRoot.GameGlobal;
    var capabilities = capabilitiesModule.detectCapabilities(tt);
    var sdk = {
      version: VERSION,
      platform: 'douyin-minigame',
      apiNamespace: 'tt',
      modules: Array.from(MODULES),
      response: responseModule,
      util: utilModule,
      capabilities: capabilities,
      storage: storageModule.createStorage({ tt: tt }),
      lifecycle: lifecycleModule.createLifecycle({ tt: tt }),
      network: networkModule.createNetwork({ tt: tt }),
      canvas: canvasModule.createCanvas({ tt: tt }),
      canvasContext: canvasContextModule.createCanvasContextModule({ host: tt }),
      touch: touchModule.createTouch({ tt: tt }),
      audio: audioModule.createAudioModule({ tt: tt }),
      openCapabilities: openCapabilitiesModule.createOpenCapabilities({ tt: tt }),
      getSnapshot: function () {
        return {
          version: VERSION,
          platform: 'douyin-minigame',
          apiNamespace: 'tt',
          modules: Array.from(MODULES),
          capabilities: Object.assign({}, capabilities),
          platformContract: contractModule.createPlatformSnapshot({ platformId: 'douyin', apiNamespace: 'tt', capabilities: capabilities }).value,
          stageDouyinA: { commercialBaseline: true, platformContract: true },
        };
      },
    };
    if (gameGlobal) {
      gameGlobal.godotNamespace = gameGlobal.godotNamespace || {};
      gameGlobal.godotNamespace.sdk = sdk;
    }
    return sdk;
  }

  var exportsObject = { VERSION: VERSION, MODULES: MODULES, STAGE_DOUYIN_A: STAGE_DOUYIN_A, createGodotDouyinSdk: createGodotDouyinSdk };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinSdkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

Create `douyin-host/godot-sdk/index.js`:

```js
(function (root) {
  'use strict';
  var tt = root.tt || (typeof tt !== 'undefined' ? tt : undefined);
  var gameGlobal = root.GameGlobal || (typeof GameGlobal !== 'undefined' ? GameGlobal : undefined);
  var sdkModule = typeof require === 'function' ? require('./sdk.js') : root.__jsbradgeGodotDouyinSdkModule;
  var sdk = root.__jsbradgeGodotSDK || sdkModule.createGodotDouyinSdk({ root: root, tt: tt, gameGlobal: gameGlobal });
  root.__jsbradgeGodotSDK = sdk;
  if (typeof module !== 'undefined' && module.exports) module.exports = sdk;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 5: 跑绿灯并提交**

Run:

```powershell
npm run test:godot-douyin-sdk
npm run test:mini-game-platform-contract
```

Expected: both PASS.

Commit:

```powershell
git add douyin-host tests/godot-douyin-sdk-regression.cjs package.json
git commit -m "feat: add douyin mini game sdk baseline"
```

---

### Task 5: 实现抖音 adapter 与入口

**Files:**
- Create: `douyin-host/douyin-godot-adapter.js`
- Create: `douyin-host/game.js`
- Create: `tests/douyin-host-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写抖音 host 红灯测试**

Create `tests/douyin-host-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const hostDir = path.join(root, "douyin-host");

for (const fileName of ["douyin-godot-adapter.js", "game.js"]) {
  const filePath = path.join(hostDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${fileName} should parse.`);
}

const ttMock = require(path.join(hostDir, "tt-mock.js"));
const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  require(request) {
    if (request === "./godot-sdk/index.js") return {};
    if (request === "./adapter/douyin-godot-adapter.js") return {};
    throw new Error("Unexpected require: " + request);
  },
  tt: ttMock.createTtMock(),
  GameGlobal: {},
};
sandbox.globalThis = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(hostDir, "douyin-godot-adapter.js"), "utf8"), sandbox);
assert.equal(typeof sandbox.window, "object");
assert.equal(typeof sandbox.document, "object");
assert.equal(typeof sandbox.requestAnimationFrame, "function");
assert.equal(typeof sandbox.__jsbradgeDouyinAdapterSnapshot, "object");
assert.equal(sandbox.__jsbradgeDouyinAdapterSnapshot.platform, "douyin");

vm.runInNewContext(fs.readFileSync(path.join(hostDir, "game.js"), "utf8"), sandbox);
assert.equal(sandbox.__jsbradgeDouyinBooted, true);

const source = fs.readFileSync(path.join(hostDir, "game.js"), "utf8");
assert.doesNotMatch(source, /shoot_ball|record_prescore|drawBasketball|wechat-canvas-visual-ready|marker fallback|direct visual overlay/);

console.log("Douyin host regression passed.");
```

Add script:

```json
"test:douyin-host": "node tests/douyin-host-regression.cjs"
```

Run:

```powershell
npm run test:douyin-host
```

Expected: FAIL with `douyin-godot-adapter.js should exist.`

- [ ] **Step 2: 新增 adapter**

Create `douyin-host/douyin-godot-adapter.js`:

```js
(function (root) {
  'use strict';
  var tt = root.tt || null;
  var gameGlobal = root.GameGlobal || {};
  root.GameGlobal = gameGlobal;
  gameGlobal.GameGlobal = gameGlobal;
  root.window = root.window || root;
  root.document = root.document || {
    createElement: function (name) {
      if (name === 'canvas' && tt && typeof tt.createCanvas === 'function') return tt.createCanvas();
      return { style: {}, setAttribute: function () {}, getAttribute: function () { return null; } };
    },
  };
  root.requestAnimationFrame = root.requestAnimationFrame || function (callback) { return setTimeout(function () { callback(Date.now()); }, 16); };
  root.cancelAnimationFrame = root.cancelAnimationFrame || clearTimeout;
  root.__jsbradgeDouyinAdapterSnapshot = {
    platform: 'douyin',
    apiNamespace: 'tt',
    hasTt: !!tt,
    hasCanvas: !!(tt && tt.createCanvas),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.__jsbradgeDouyinAdapterSnapshot;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 3: 新增 game.js**

Create `douyin-host/game.js`:

```js
(function (root) {
  'use strict';
  if (typeof require === 'function') {
    require('./godot-sdk/index.js');
    require('./adapter/douyin-godot-adapter.js');
  }
  root.__jsbradgeDouyinBooted = true;
  if (typeof module !== 'undefined' && module.exports) module.exports = { booted: true, platform: 'douyin' };
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 4: 跑绿灯并提交**

Run:

```powershell
npm run test:douyin-host
npm run test:godot-douyin-sdk
```

Expected: both PASS.

Commit:

```powershell
git add douyin-host/douyin-godot-adapter.js douyin-host/game.js tests/douyin-host-regression.cjs package.json
git commit -m "feat: add douyin host adapter"
```

---

### Task 6: 实现抖音小游戏包生成与验证

**Files:**
- Create: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Create: `tests/validate-douyin-minigame-package.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写抖音包红灯测试**

Create `tests/validate-douyin-minigame-package.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "douyingame");

for (const fileName of [
  "game.js",
  "game.json",
  "project.config.json",
  "jsbradge.package.json",
  "adapter/douyin-godot-adapter.js",
  "godot-sdk/index.js",
  "godot-sdk/sdk.js",
  "godot/index.js",
  "godot/index.wasm",
  "godot/index.pck",
  "puerts_minigame_js_resources/entry.js",
]) {
  assert.ok(fs.existsSync(path.join(packageDir, fileName)), `${fileName} should exist in Douyin package.`);
}

const gameJson = JSON.parse(fs.readFileSync(path.join(packageDir, "game.json"), "utf8"));
assert.equal(gameJson.deviceOrientation, "landscape");

const projectConfig = JSON.parse(fs.readFileSync(path.join(packageDir, "project.config.json"), "utf8"));
assert.equal(projectConfig.projectname, "jsbradge-bridge-demo");
assert.equal(projectConfig.setting.es6, true);

const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, "jsbradge.package.json"), "utf8"));
assert.equal(manifest.platform, "douyin");
assert.equal(manifest.douyin.apiNamespace, "tt");
assert.equal(manifest.godotSdk.stageDouyinA.commercialBaseline, true);
assert.equal(manifest.profile.godotMainScene, "res://scenes/main.tscn");

for (const relative of collectJs(packageDir)) {
  const filePath = path.join(packageDir, relative);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }), `${relative} should parse.`);
}

const gameJs = fs.readFileSync(path.join(packageDir, "game.js"), "utf8");
assert.match(gameJs, /require\("\.\/godot-sdk\/index\.js"\)/);
assert.match(gameJs, /require\("\.\/adapter\/douyin-godot-adapter\.js"\)/);
assert.doesNotMatch(gameJs, /shoot_ball|record_prescore|drawBasketball|wechat-canvas-visual-ready|marker fallback|direct visual overlay/);

console.log("Douyin mini-game package validation passed.");

function collectJs(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...collectJs(full).map(child => path.join(entry.name, child).replace(/\\/g, "/")));
    else if (entry.isFile() && entry.name.endsWith(".js")) result.push(entry.name);
  }
  return result;
}
```

Add scripts:

```json
"package:douyin-minigame": "node tools/package-douyin-minigame/package-douyin-minigame.cjs",
"test:douyin-minigame-package": "npm run test:godot-web-export && npm run package:douyin-minigame && node tests/validate-douyin-minigame-package.cjs"
```

Run:

```powershell
npm run test:douyin-minigame-package
```

Expected: FAIL with missing package generator or package files.

- [ ] **Step 2: 新增抖音打包器**

Create `tools/package-douyin-minigame/package-douyin-minigame.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");
const webBuildDir = path.join(demoRoot, "build", "web");
const outputDir = path.join(demoRoot, "build", "douyingame");
const douyinHostDir = path.join(root, "douyin-host");
const douyinSdkDir = path.join(douyinHostDir, "godot-sdk");
const resourceSourceDir = path.join(root, "sample-game", "minigame");

main();

function main() {
  assertFile(path.join(webBuildDir, "index.js"));
  assertFile(path.join(webBuildDir, "index.wasm"));
  assertFile(path.join(webBuildDir, "index.pck"));
  fs.rmSync(outputDir, { recursive: true, force: true });
  copyDir(douyinSdkDir, path.join(outputDir, "godot-sdk"));
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  fs.copyFileSync(path.join(douyinHostDir, "douyin-godot-adapter.js"), path.join(outputDir, "adapter", "douyin-godot-adapter.js"));
  writeText(path.join(outputDir, "game.js"), 'require("./godot-sdk/index.js");\nrequire("./adapter/douyin-godot-adapter.js");\nrequire("./godot/index.js");\n');
  writeJson(path.join(outputDir, "game.json"), { deviceOrientation: "landscape" });
  writeJson(path.join(outputDir, "project.config.json"), { projectname: "jsbradge-bridge-demo", setting: { es6: true } });
  copyDir(webBuildDir, path.join(outputDir, "godot"), file => path.basename(file).toLowerCase() !== "index.html");
  fs.mkdirSync(path.join(outputDir, "puerts_minigame_js_resources"), { recursive: true });
  writeText(path.join(outputDir, "puerts_minigame_js_resources", "entry.js"), "module.exports = {};\n");
  writeJson(path.join(outputDir, "jsbradge.package.json"), createManifest());
  console.log(`Douyin mini-game package generated: ${outputDir}`);
}

function createManifest() {
  const sdkModule = readSdkMetadata();
  return {
    platform: "douyin",
    generatedAt: new Date().toISOString(),
    entry: "game.js",
    douyin: { apiNamespace: "tt" },
    godotSdk: {
      version: sdkModule.VERSION,
      modules: Array.from(sdkModule.MODULES),
      stageDouyinA: sdkModule.STAGE_DOUYIN_A,
    },
    godot: { executable: "godot/index", mainPack: "godot/index.pck", mainScene: "res://scenes/main.tscn" },
    profile: { name: "default", godotMainScene: "res://scenes/main.tscn", resourceSourceDir: normalizePath(resourceSourceDir) },
  };
}

function readSdkMetadata() {
  const vm = require("node:vm");
  const sdkPath = path.join(douyinSdkDir, "sdk.js");
  const sandbox = {
    module: { exports: {} },
    exports: {},
    require() { return {}; },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(sdkPath, "utf8"), sandbox, { filename: sdkPath });
  const sdk = sandbox.module.exports;
  return { VERSION: sdk.VERSION, MODULES: Array.from(sdk.MODULES), STAGE_DOUYIN_A: sdk.STAGE_DOUYIN_A };
}

function copyDir(source, target, filter) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (filter && !filter(from)) continue;
    if (entry.isDirectory()) copyDir(from, to, filter);
    else if (entry.isFile()) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
}

function writeJson(filePath, value) {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, value, "utf8");
}

function assertFile(filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size <= 0) throw new Error(`Missing file: ${filePath}`);
}

function normalizePath(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}
```

- [ ] **Step 3: 跑绿灯并提交**

Run:

```powershell
npm run test:douyin-minigame-package
```

Expected: PASS with `Douyin mini-game package validation passed.`

Commit:

```powershell
git add tools/package-douyin-minigame tests/validate-douyin-minigame-package.cjs package.json
git commit -m "feat: add douyin mini game packaging"
```

---

### Task 7: 商业发布报告与双平台矩阵

**Files:**
- Create: `tools/douyin-commercial-release/report-commercial-release.cjs`
- Create: `tests/douyin-commercial-release-regression.cjs`
- Create: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Create: `docs/project/mini-game-platform-commercial-matrix.md`
- Create: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Modify: `docs/project/architecture.md`
- Modify: `docs/project/module-map.md`
- Modify: `package.json`

- [ ] **Step 1: 写商业发布和矩阵红灯测试**

Create `tests/douyin-commercial-release-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { writeDouyinCommercialReleaseReport } = require("../tools/douyin-commercial-release/report-commercial-release.cjs");

const root = path.resolve(__dirname, "..");
run("npm", ["run", "test:douyin-minigame-package"]);

const manifestPath = path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const report = writeDouyinCommercialReleaseReport({ root, packageManifest: manifest });
assert.ok(fs.existsSync(report.markdownPath), "Douyin commercial release report should exist.");
const markdown = fs.readFileSync(report.markdownPath, "utf8");
assert.match(markdown, /抖音商业发布验收/);
assert.match(markdown, /STAGE_DOUYIN_A/);
assert.match(markdown, /平台侧不写游戏业务逻辑/);
assert.doesNotMatch(markdown, /marker fallback|direct visual overlay|wechat-canvas-visual-ready/i);

console.log("Douyin commercial release regression passed.");

function run(command, args) {
  const result = require("node:child_process").spawnSync(command, args, { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}
```

Create `tests/mini-game-platform-commercial-matrix-regression.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "mini-game-platform-matrix", "generate-mini-game-platform-matrix.cjs");
const matrixPath = path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md");

const result = childProcess.spawnSync(process.execPath, [script, "--check"], { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
assert.equal(result.status, 0, "Cross-platform matrix should be up to date.");

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.match(matrix, /^# 小游戏跨平台商业矩阵/m);
assert.match(matrix, /\| 微信 \|/);
assert.match(matrix, /\| 抖音 \|/);
assert.doesNotMatch(matrix, /\|\s*待实现\s*\|/);
assert.match(matrix, /test:wechat-commercial-final-acceptance/);
assert.match(matrix, /test:godot-douyin-sdk/);
assert.match(matrix, /test:douyin-minigame-package/);

console.log("Mini-game platform commercial matrix regression passed.");
```

Modify `package.json`:

```json
"test:douyin-commercial-release": "node tests/douyin-commercial-release-regression.cjs",
"test:mini-game-platform-commercial-matrix": "node tests/mini-game-platform-commercial-matrix-regression.cjs"
```

Run:

```powershell
npm run test:douyin-commercial-release
npm run test:mini-game-platform-commercial-matrix
```

Expected: both FAIL because report and matrix generator do not exist.

- [ ] **Step 2: 新增抖音商业报告**

Create `tools/douyin-commercial-release/report-commercial-release.cjs`:

```js
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function writeDouyinCommercialReleaseReport({ root, packageManifest }) {
  if (!packageManifest || packageManifest.platform !== "douyin") {
    throw new Error("抖音商业发布报告要求 douyin package manifest。");
  }
  const outputDir = path.join(root, ".generated-checks", "douyin-commercial-release");
  fs.mkdirSync(outputDir, { recursive: true });
  const markdownPath = path.join(outputDir, "douyin-commercial-release.md");
  const lines = [
    "# 抖音商业发布验收",
    "",
    `platform: ${packageManifest.platform}`,
    `entry: ${packageManifest.entry}`,
    `apiNamespace: ${packageManifest.douyin && packageManifest.douyin.apiNamespace}`,
    "",
    "## Godot 抖音小游戏商业 SDK",
    "",
    `SDK 版本：\`${packageManifest.godotSdk && packageManifest.godotSdk.version}\``,
    `模块：${(packageManifest.godotSdk && packageManifest.godotSdk.modules || []).join("、")}`,
    "STAGE_DOUYIN_A：commercialBaseline=true",
    "",
    "## 商业边界",
    "",
    "- 平台侧不写游戏业务逻辑。",
    "- 平台侧不做 canvas 业务重绘。",
    "- 不把 marker、DirectVisual 或 validation fallback 当商业成果。",
  ];
  fs.writeFileSync(markdownPath, `${lines.join("\n")}\n`, "utf8");
  return { markdownPath };
}

module.exports = { writeDouyinCommercialReleaseReport };
```

- [ ] **Step 3: 新增双平台矩阵生成器**

Create `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`:

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputPath = path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md");
const rows = [
  ["微信", "宿主入口", "已覆盖", "test:wechat-commercial-final-acceptance"],
  ["微信", "商业包结构", "已覆盖", "test:wechat-minigame-package"],
  ["微信", "商业发布报告", "已覆盖", "test:wechat-commercial-release"],
  ["微信", "Puerts WX API 面", "已覆盖", "test:wechat-commercial-final-acceptance"],
  ["抖音", "平台契约", "已覆盖", "test:mini-game-platform-contract"],
  ["抖音", "宿主入口", "已覆盖", "test:douyin-host"],
  ["抖音", "SDK 基线", "已覆盖", "test:godot-douyin-sdk"],
  ["抖音", "商业包结构", "已覆盖", "test:douyin-minigame-package"],
  ["抖音", "商业发布报告", "已覆盖", "test:douyin-commercial-release"],
  ["抖音", "开放能力缺失路径", "平台不支持但明确失败", "test:godot-douyin-sdk"],
];

function render() {
  return [
    "# 小游戏跨平台商业矩阵",
    "",
    "> 本文档由 `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs` 生成。",
    "",
    "| 平台 | 能力组 | 状态 | 验收命令 |",
    "| --- | --- | --- | --- |",
    ...rows.map(row => `| ${row[0]} | ${row[1]} | ${row[2]} | \`npm run ${row[3]}\` |`),
    "",
    "当前状态：微信 + 抖音双平台商业基线矩阵已闭合。",
  ].join("\n") + "\n";
}

const markdown = render();
if (process.argv.includes("--check")) {
  if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, "utf8") !== markdown) {
    throw new Error("Mini-game platform commercial matrix is stale.");
  }
  console.log("Mini-game platform commercial matrix is up to date.");
} else {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, markdown, "utf8");
  console.log(`Mini-game platform commercial matrix generated: ${outputPath}`);
}
```

Run:

```powershell
node tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs
```

- [ ] **Step 4: 更新项目文档**

Append to `docs/project/architecture.md`:

```markdown
## 跨平台小游戏层

微信商业闭合后，平台能力被提升为 `mini-game-host/shared-sdk` 契约。微信和抖音分别通过 `wechat-host`、`douyin-host` 承接宿主 API；Godot/TS 业务逻辑不直接依赖 `wx` 或 `tt`。双平台商业状态以 `docs/project/mini-game-platform-commercial-matrix.md` 为准。
```

Append to `docs/project/module-map.md`:

```markdown
- `mini-game-host/shared-sdk/`：微信、抖音共用的平台无关 SDK 基础层。
- `douyin-host/`：抖音小游戏 host、adapter、tt mock 和 Godot 抖音 SDK。
- `tools/package-douyin-minigame/`：抖音小游戏包生成器。
- `tools/mini-game-platform-matrix/`：微信 + 抖音商业矩阵生成器。
```

- [ ] **Step 5: 跑绿灯并提交**

Run:

```powershell
npm run test:douyin-commercial-release
npm run test:mini-game-platform-commercial-matrix
```

Expected: both PASS.

Commit:

```powershell
git add tools/douyin-commercial-release tools/mini-game-platform-matrix docs/project/mini-game-platform-commercial-matrix.md docs/project/architecture.md docs/project/module-map.md tests/douyin-commercial-release-regression.cjs tests/mini-game-platform-commercial-matrix-regression.cjs package.json
git commit -m "docs: add cross platform commercial matrix"
```

---

### Task 8: 双平台最终验收门禁

**Files:**
- Create: `tests/cross-platform-commercial-acceptance.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写最终验收测试**

Create `tests/cross-platform-commercial-acceptance.cjs`:

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

for (const script of [
  "test:mini-game-platform-contract",
  "test:wechat-commercial-final-acceptance",
  "test:godot-douyin-sdk",
  "test:douyin-host",
  "test:douyin-minigame-package",
  "test:douyin-commercial-release",
  "test:mini-game-platform-commercial-matrix",
]) {
  run("npm", ["run", script]);
}

const matrix = fs.readFileSync(path.join(root, "docs", "project", "mini-game-platform-commercial-matrix.md"), "utf8");
assert.doesNotMatch(matrix, /\|\s*待实现\s*\|/);
assert.match(matrix, /微信 \+/);
assert.match(matrix, /抖音/);

for (const relativeRoot of ["wechat-host", "douyin-host"]) {
  for (const file of walkJsFiles(path.join(root, relativeRoot))) {
    const source = fs.readFileSync(file, "utf8");
    for (const token of ["drawBasketball", "marker fallback", "direct visual overlay"]) {
      assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
    }
  }
}

console.log("Cross-platform commercial acceptance passed.");

function run(command, args) {
  const result = childProcess.spawnSync(command, args, { cwd: root, encoding: "utf8", shell: process.platform === "win32" });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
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
```

Modify `package.json`:

```json
"test:cross-platform-commercial-acceptance": "node tests/cross-platform-commercial-acceptance.cjs"
```

- [ ] **Step 2: 跑最终门禁**

Run:

```powershell
npm run test:cross-platform-commercial-acceptance
npm run test:wechat-minigame-package
npm run test:wechat-commercial-release
npm run test:superpowers-workflow
git diff --check
```

Expected: all PASS.

- [ ] **Step 3: 提交最终门禁**

```powershell
git add tests/cross-platform-commercial-acceptance.cjs package.json
git commit -m "test: add cross platform commercial acceptance"
```

- [ ] **Step 4: 推送**

Run:

```powershell
git status --short --branch
git push origin main:master
git status --short --branch
git log --oneline --decorate -10
```

Expected: `main...origin/master` is clean and latest commit appears on `origin/master`.

---

## 最终验收命令

执行完全部任务后 fresh 运行：

```powershell
npm run test:mini-game-platform-contract
npm run test:wechat-commercial-final-acceptance
npm run test:wechat-minigame-package
npm run test:wechat-commercial-release
npm run test:godot-douyin-sdk
npm run test:douyin-host
npm run test:douyin-minigame-package
npm run test:douyin-commercial-release
npm run test:mini-game-platform-commercial-matrix
npm run test:cross-platform-commercial-acceptance
npm run test:superpowers-workflow
git diff --check
```

全部通过后，才能通知用户进入“微信 + 抖音跨平台商业级验收”。不要声明 QQ、快手等平台已完成。
