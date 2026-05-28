# Godot 微信小游戏商业 SDK Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 构建 Godot 版微信小游戏商业 SDK，使生成包拥有与 Puerts `unity-sdk/` 同级职责边界，并让 Godot runtime、adapter 和 TS platform facade 通过 SDK 使用微信平台能力。

**Architecture:** 新增 `wechat-host/godot-sdk/` 作为微信平台能力聚合层，按能力拆分为 capabilities、diagnostics、logger、fs/resource/cache、storage、network、canvas/touch、audio、auth/user/share/media 等模块。打包工具复制 SDK 到微信包根目录并在 `game.js` 早期初始化，manifest 与商业 release 报告记录 SDK 版本、模块和能力矩阵。adapter 继续负责 Godot Web runtime 宿主兼容，但新增平台能力统一进入 SDK，避免继续把微信 API 散落在 adapter 或业务脚本中。

**Tech Stack:** Node.js CommonJS、微信小游戏 `wx` API、Godot Web/WASM 导出包、TypeScript `js-core/platform.ts`、现有 npm 回归脚本、Superpowers 文档流程。

---

## 文件结构

- Create: `wechat-host/godot-sdk/index.js`  
  SDK 初始化入口，创建并挂载 `globalThis.__jsbradgeGodotSDK` 与 `GameGlobal.godotNamespace.sdk`。
- Create: `wechat-host/godot-sdk/sdk.js`  
  聚合所有能力模块，提供 `version`、`platform`、`modules`、`capabilities`、`getSnapshot()`。
- Create: `wechat-host/godot-sdk/capabilities.js`  
  读取 `wx`/canvas/GameGlobal 能力，输出稳定能力矩阵。
- Create: `wechat-host/godot-sdk/diagnostics.js`  
  结构化诊断事件、错误归一化、内存记录和可选持久化接口。
- Create: `wechat-host/godot-sdk/logger.js`  
  runtime log facade，优先对接 `__jsbradgeEmitRuntimeLog`，失败时退回 console/diagnostics。
- Create: `wechat-host/godot-sdk/fs.js`  
  微信文件系统薄封装，提供 `exists/readFile/writeFile/mkdirp/stat/unlink/getUserDataPath`。
- Create: `wechat-host/godot-sdk/resource.js`  
  包内资源、远程资源和 `user://` 路径解析。
- Create: `wechat-host/godot-sdk/cache.js`  
  远程资源缓存键、size/hash 校验入口和 `downloadToCache()`。
- Create: `wechat-host/godot-sdk/storage.js`  
  `wx.*StorageSync` JSON 边界封装。
- Create: `wechat-host/godot-sdk/network.js`  
  `request/downloadFile/uploadFile` 统一响应和错误对象。
- Create: `wechat-host/godot-sdk/canvas.js`  
  canvas、DPR、viewport、WebGL 上下文辅助；禁止业务绘制。
- Create: `wechat-host/godot-sdk/touch/index.js`  
  触摸事件注册和 normalized touch event。
- Create: `wechat-host/godot-sdk/audio/index.js`  
  `createInnerAudioContext` 薄封装。
- Create: `wechat-host/godot-sdk/auth.js`
- Create: `wechat-host/godot-sdk/user.js`
- Create: `wechat-host/godot-sdk/share.js`
- Create: `wechat-host/godot-sdk/media/video.js`
- Create: `wechat-host/godot-sdk/media/recorder.js`
- Create: `wechat-host/godot-sdk/media/camera.js`  
  首批保留商业能力入口，能力不存在时返回明确 unsupported 错误。
- Create: `tests/godot-wechat-sdk-regression.cjs`  
  SDK 模块、挂载、snapshot、禁用业务逻辑关键词、基础 API 行为回归。
- Modify: `package.json`  
  新增 `test:godot-wechat-sdk`。
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`  
  复制 `godot-sdk/`、早期 `require("./godot-sdk/index.js")`、manifest 写入 `godotSdk`。
- Modify: `tests/validate-wechat-minigame-package.cjs`  
  验证生成包 SDK 目录、入口 require 顺序、manifest SDK 信息和语法。
- Modify: `wechat-host/wechat-godot-adapter.js`  
  优先读取 SDK 的 logger/storage/touch/audio/fs/resource 能力，保留 Godot Web 宿主兼容职责。
- Modify: `js-core/platform.ts`  
  `WeChatMiniGamePlatform` 支持注入或发现 `__jsbradgeGodotSDK`，优先使用 SDK facade。
- Modify: `tests/export-interface-types.ts`
- Modify: `tests/export-interface-regression.mjs`
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
- Modify: `tests/wechat-commercial-release-regression.cjs`
- Modify: `docs/project/module-map.md`
- Modify: `docs/project/wechat-js-bridge-plan.md`

## 统一接口约定

首批 SDK 模块采用 CommonJS，所有导出函数接收同一上下文对象：

```js
{
  root,
  wx,
  gameGlobal,
  diagnostics,
  logger,
  capabilities,
  now
}
```

统一错误对象：

```js
{
  ok: false,
  code: "WX_API_UNAVAILABLE",
  message: "wx.downloadFile is unavailable.",
  detail: { api: "downloadFile" }
}
```

统一成功对象：

```js
{
  ok: true,
  value: {}
}
```

SDK snapshot 固定包含：

```js
{
  version: "0.1.0",
  platform: "wechat-minigame",
  modules: ["sdk", "capabilities", "diagnostics", "logger", "fs", "resource", "cache", "storage", "network", "canvas", "touch", "audio", "auth", "user", "share", "media"],
  capabilities: {}
}
```

---

### Task 1: SDK 骨架、挂载与红绿灯回归

**Files:**
- Create: `wechat-host/godot-sdk/index.js`
- Create: `wechat-host/godot-sdk/sdk.js`
- Create: `wechat-host/godot-sdk/capabilities.js`
- Create: `wechat-host/godot-sdk/diagnostics.js`
- Create: `wechat-host/godot-sdk/logger.js`
- Create: `tests/godot-wechat-sdk-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写失败测试，验证 SDK 目录、模块、挂载和禁止业务关键词**

Create `tests/godot-wechat-sdk-regression.cjs` with:

```js
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "wechat-host", "godot-sdk");
const requiredFiles = [
  "index.js",
  "sdk.js",
  "capabilities.js",
  "diagnostics.js",
  "logger.js"
];
const forbiddenPatterns = [
  /\bBasketball\b/,
  /\bJSGameManager\b/,
  /\bJSBallBehaviour\b/,
  /direct visual overlay/i,
  /marker fallback/i,
  /drawBasketball/i,
  /wechat-canvas-visual/i
];

for (const file of requiredFiles) {
  const absolute = path.join(sdkDir, file);
  assert.ok(fs.existsSync(absolute), `Missing godot-sdk module: ${file}`);
  new vm.Script(fs.readFileSync(absolute, "utf8"), { filename: absolute });
  const source = fs.readFileSync(absolute, "utf8");
  for (const pattern of forbiddenPatterns) {
    assert.ok(!pattern.test(source), `${file} must not contain business/render fallback keyword ${pattern}`);
  }
}

const runtimeLogs = [];
const sandbox = {
  console,
  globalThis: {},
  GameGlobal: {},
  wx: {
    getSystemInfoSync: () => ({ platform: "devtools", screenWidth: 960, screenHeight: 540, pixelRatio: 2 }),
    getFileSystemManager: () => ({}),
    setStorageSync: () => undefined,
    getStorageSync: () => undefined,
    removeStorageSync: () => undefined,
    onTouchStart: () => undefined,
    onTouchMove: () => undefined,
    onTouchEnd: () => undefined,
    onTouchCancel: () => undefined,
    createInnerAudioContext: () => ({ destroy() {} }),
    request: () => undefined,
    downloadFile: () => undefined,
    uploadFile: () => undefined,
    createCanvas: () => ({ getContext: () => ({}) })
  },
  require: modulePath => require(path.join(sdkDir, modulePath)),
  __jsbradgeEmitRuntimeLog: (level, source, payload) => runtimeLogs.push({ level, source, payload })
};
sandbox.globalThis = sandbox;
sandbox.GameGlobal = {};

const indexSource = fs.readFileSync(path.join(sdkDir, "index.js"), "utf8");
vm.runInNewContext(indexSource, sandbox, { filename: path.join(sdkDir, "index.js") });

assert.ok(sandbox.__jsbradgeGodotSDK, "SDK must mount to globalThis.__jsbradgeGodotSDK");
assert.strictEqual(sandbox.GameGlobal.godotNamespace.sdk, sandbox.__jsbradgeGodotSDK);

const snapshot = sandbox.__jsbradgeGodotSDK.getSnapshot();
assert.strictEqual(snapshot.version, "0.1.0");
assert.strictEqual(snapshot.platform, "wechat-minigame");
assert.ok(snapshot.modules.includes("sdk"));
assert.ok(snapshot.modules.includes("logger"));
assert.strictEqual(snapshot.capabilities.storage, true);
assert.strictEqual(snapshot.capabilities.canvas, true);
assert.ok(runtimeLogs.some(entry => entry.source === "godot-sdk-ready"));

console.log("[godot-wechat-sdk] skeleton regression passed");
```

- [ ] **Step 2: 新增 npm 脚本**

Modify `package.json` scripts:

```json
"test:godot-wechat-sdk": "node tests/godot-wechat-sdk-regression.cjs"
```

- [ ] **Step 3: 运行测试确认失败**

Run: `npm run test:godot-wechat-sdk`  
Expected: FAIL with `Missing godot-sdk module: index.js`.

- [ ] **Step 4: 实现 capabilities/diagnostics/logger**

Create `wechat-host/godot-sdk/capabilities.js`:

```js
"use strict";

function hasFunction(target, name) {
  return !!target && typeof target[name] === "function";
}

function detectCapabilities(wx, root) {
  const canvas = root && (root.canvas || root.__canvas);
  return {
    filesystem: hasFunction(wx, "getFileSystemManager"),
    storage: hasFunction(wx, "setStorageSync") && hasFunction(wx, "getStorageSync"),
    touch: hasFunction(wx, "onTouchStart") && hasFunction(wx, "onTouchEnd"),
    canvas: !!canvas || hasFunction(wx, "createCanvas"),
    webgl: !!canvas || hasFunction(wx, "createCanvas"),
    audio: hasFunction(wx, "createInnerAudioContext"),
    network: hasFunction(wx, "request"),
    downloadFile: hasFunction(wx, "downloadFile"),
    uploadFile: hasFunction(wx, "uploadFile"),
    userInfo: hasFunction(wx, "getUserProfile") || hasFunction(wx, "getUserInfo"),
    share: hasFunction(wx, "shareAppMessage") || hasFunction(wx, "showShareMenu"),
    recorder: hasFunction(wx, "getRecorderManager"),
    camera: hasFunction(wx, "createCameraContext"),
    video: hasFunction(wx, "createVideo")
  };
}

module.exports = { detectCapabilities };
```

Create `wechat-host/godot-sdk/diagnostics.js`:

```js
"use strict";

function normalizeError(error, fallbackCode) {
  if (!error) {
    return { ok: false, code: fallbackCode || "UNKNOWN_ERROR", message: "Unknown error.", detail: {} };
  }
  if (error.ok === false && error.code && error.message) {
    return error;
  }
  return {
    ok: false,
    code: error.code || fallbackCode || "WX_ERROR",
    message: error.message || String(error),
    detail: error.detail || {}
  };
}

function createDiagnostics(options) {
  const root = options.root;
  const entries = [];
  function record(level, source, payload) {
    const entry = {
      level: level || "info",
      source: source || "godot-sdk",
      payload: payload || {},
      time: new Date((options.now || Date.now)()).toISOString()
    };
    entries.push(entry);
    if (entries.length > 500) {
      entries.shift();
    }
    return entry;
  }
  function recordError(source, error, detail) {
    const normalized = normalizeError(error);
    return record("error", source, Object.assign({}, normalized, { detail: detail || normalized.detail || {} }));
  }
  return {
    record,
    recordError,
    getEntries: () => entries.slice(),
    clear: () => {
      entries.length = 0;
    }
  };
}

module.exports = { createDiagnostics, normalizeError };
```

Create `wechat-host/godot-sdk/logger.js`:

```js
"use strict";

function createLogger(options) {
  const root = options.root;
  const diagnostics = options.diagnostics;
  function emit(level, source, payload) {
    const safeLevel = level || "info";
    const safeSource = source || "godot-sdk";
    const safePayload = payload || {};
    diagnostics.record(safeLevel, safeSource, safePayload);
    try {
      if (root && typeof root.__jsbradgeEmitRuntimeLog === "function") {
        root.__jsbradgeEmitRuntimeLog(safeLevel, safeSource, safePayload);
        return;
      }
    } catch (error) {
      diagnostics.recordError("godot-sdk-log-forward-failed", error, { source: safeSource });
    }
    const method = safeLevel === "error" ? "error" : safeLevel === "warn" ? "warn" : "log";
    if (typeof console !== "undefined" && console[method]) {
      console[method](`[${safeSource}]`, safePayload);
    }
  }
  return {
    debug: (source, payload) => emit("debug", source, payload),
    info: (source, payload) => emit("info", source, payload),
    warn: (source, payload) => emit("warn", source, payload),
    error: (source, payload) => emit("error", source, payload),
    emit
  };
}

module.exports = { createLogger };
```

- [ ] **Step 5: 实现 sdk 聚合与 index 挂载**

Create `wechat-host/godot-sdk/sdk.js`:

```js
"use strict";

const { detectCapabilities } = require("./capabilities.js");
const { createDiagnostics } = require("./diagnostics.js");
const { createLogger } = require("./logger.js");

const VERSION = "0.1.0";
const MODULES = [
  "sdk",
  "capabilities",
  "diagnostics",
  "logger",
  "fs",
  "resource",
  "cache",
  "storage",
  "network",
  "canvas",
  "touch",
  "audio",
  "auth",
  "user",
  "share",
  "media"
];

function createGodotWechatSdk(options) {
  const root = options.root;
  const wx = options.wx;
  const gameGlobal = options.gameGlobal;
  const diagnostics = createDiagnostics({ root, now: options.now });
  const capabilities = detectCapabilities(wx, root);
  const logger = createLogger({ root, diagnostics });
  const sdk = {
    version: VERSION,
    platform: "wechat-minigame",
    modules: MODULES.slice(),
    capabilities,
    diagnostics,
    logger,
    getSnapshot() {
      return {
        version: VERSION,
        platform: "wechat-minigame",
        modules: MODULES.slice(),
        capabilities: Object.assign({}, capabilities)
      };
    }
  };
  if (gameGlobal) {
    gameGlobal.godotNamespace = gameGlobal.godotNamespace || {};
    gameGlobal.godotNamespace.sdk = sdk;
  }
  return sdk;
}

module.exports = { VERSION, MODULES, createGodotWechatSdk };
```

Create `wechat-host/godot-sdk/index.js`:

```js
"use strict";

(function installGodotWechatSdk(root) {
  const { createGodotWechatSdk } = require("./sdk.js");
  const gameGlobal = root.GameGlobal || (root.GameGlobal = {});
  const wxApi = root.wx;
  const existing = root.__jsbradgeGodotSDK || (gameGlobal.godotNamespace && gameGlobal.godotNamespace.sdk);
  if (existing) {
    root.__jsbradgeGodotSDK = existing;
    gameGlobal.godotNamespace = gameGlobal.godotNamespace || {};
    gameGlobal.godotNamespace.sdk = existing;
    return;
  }
  const sdk = createGodotWechatSdk({
    root,
    wx: wxApi,
    gameGlobal,
    now: Date.now
  });
  root.__jsbradgeGodotSDK = sdk;
  sdk.logger.info("godot-sdk-started", { version: sdk.version });
  sdk.logger.info("godot-sdk-capabilities", sdk.capabilities);
  sdk.logger.info("godot-sdk-ready", sdk.getSnapshot());
})(typeof globalThis !== "undefined" ? globalThis : this);
```

- [ ] **Step 6: 运行测试确认通过**

Run: `npm run test:godot-wechat-sdk`  
Expected: PASS with `[godot-wechat-sdk] skeleton regression passed`.

- [ ] **Step 7: 提交 Task 1**

```bash
git add package.json tests/godot-wechat-sdk-regression.cjs wechat-host/godot-sdk
git commit -m "feat: add godot wechat sdk skeleton"
```

---

### Task 2: 平台能力模块首批商业接口

**Files:**
- Create: `wechat-host/godot-sdk/fs.js`
- Create: `wechat-host/godot-sdk/resource.js`
- Create: `wechat-host/godot-sdk/cache.js`
- Create: `wechat-host/godot-sdk/storage.js`
- Create: `wechat-host/godot-sdk/network.js`
- Create: `wechat-host/godot-sdk/canvas.js`
- Create: `wechat-host/godot-sdk/touch/index.js`
- Create: `wechat-host/godot-sdk/audio/index.js`
- Create: `wechat-host/godot-sdk/auth.js`
- Create: `wechat-host/godot-sdk/user.js`
- Create: `wechat-host/godot-sdk/share.js`
- Create: `wechat-host/godot-sdk/media/video.js`
- Create: `wechat-host/godot-sdk/media/recorder.js`
- Create: `wechat-host/godot-sdk/media/camera.js`
- Modify: `wechat-host/godot-sdk/sdk.js`
- Modify: `tests/godot-wechat-sdk-regression.cjs`

- [ ] **Step 1: 扩展测试，验证所有模块存在、API 返回结构化结果**

Append to `tests/godot-wechat-sdk-regression.cjs` before final `console.log`:

```js
const fullRequiredFiles = [
  "fs.js",
  "resource.js",
  "cache.js",
  "storage.js",
  "network.js",
  "canvas.js",
  "touch/index.js",
  "audio/index.js",
  "auth.js",
  "user.js",
  "share.js",
  "media/video.js",
  "media/recorder.js",
  "media/camera.js"
];
for (const file of fullRequiredFiles) {
  const absolute = path.join(sdkDir, file);
  assert.ok(fs.existsSync(absolute), `Missing godot-sdk commercial module: ${file}`);
  new vm.Script(fs.readFileSync(absolute, "utf8"), { filename: absolute });
}

assert.strictEqual(sandbox.__jsbradgeGodotSDK.storage.setJson("profile", { level: 3 }).ok, true);
assert.deepStrictEqual(sandbox.__jsbradgeGodotSDK.storage.getJson("profile").value, { level: 3 });
assert.strictEqual(sandbox.__jsbradgeGodotSDK.resource.resolve("user://save.json").value.kind, "user");
assert.strictEqual(sandbox.__jsbradgeGodotSDK.canvas.getViewport().ok, true);
assert.strictEqual(sandbox.__jsbradgeGodotSDK.auth.authorize({ scope: "scope.userInfo" }).ok, false);
assert.strictEqual(sandbox.__jsbradgeGodotSDK.user.getUserProfile({ desc: "test" }).ok, false);
assert.strictEqual(sandbox.__jsbradgeGodotSDK.media.camera.createCamera().ok, false);
```

Update sandbox `wx` storage mock:

```js
const storage = new Map();
...
setStorageSync: (key, value) => storage.set(key, value),
getStorageSync: key => storage.get(key),
removeStorageSync: key => storage.delete(key),
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:godot-wechat-sdk`  
Expected: FAIL with `Missing godot-sdk commercial module: fs.js`.

- [ ] **Step 3: 实现 storage/resource/canvas/auth/user/media 的确定性接口**

Create `wechat-host/godot-sdk/storage.js`:

```js
"use strict";

function createStorage(options) {
  const wx = options.wx;
  const diagnostics = options.diagnostics;
  function unavailable(api) {
    return { ok: false, code: "WX_API_UNAVAILABLE", message: `wx.${api} is unavailable.`, detail: { api } };
  }
  return {
    setJson(key, value) {
      if (!wx || typeof wx.setStorageSync !== "function") return unavailable("setStorageSync");
      try {
        wx.setStorageSync(key, JSON.stringify(value));
        return { ok: true, value: undefined };
      } catch (error) {
        diagnostics.recordError("godot-sdk-storage-set-failed", error, { key });
        return { ok: false, code: "STORAGE_SET_FAILED", message: error.message || String(error), detail: { key } };
      }
    },
    getJson(key) {
      if (!wx || typeof wx.getStorageSync !== "function") return unavailable("getStorageSync");
      try {
        const raw = wx.getStorageSync(key);
        return { ok: true, value: raw === undefined || raw === "" ? undefined : JSON.parse(raw) };
      } catch (error) {
        diagnostics.recordError("godot-sdk-storage-get-failed", error, { key });
        return { ok: false, code: "STORAGE_GET_FAILED", message: error.message || String(error), detail: { key } };
      }
    },
    remove(key) {
      if (!wx || typeof wx.removeStorageSync !== "function") return unavailable("removeStorageSync");
      wx.removeStorageSync(key);
      return { ok: true, value: undefined };
    }
  };
}

module.exports = { createStorage };
```

Create `wechat-host/godot-sdk/resource.js`:

```js
"use strict";

function createResource(options) {
  const fs = options.fs;
  function resolve(input) {
    if (typeof input !== "string" || input.length === 0) {
      return { ok: false, code: "INVALID_RESOURCE_PATH", message: "Resource path must be a non-empty string.", detail: { input } };
    }
    if (/^https?:\/\//i.test(input)) {
      return { ok: true, value: { kind: "remote", path: input, url: input } };
    }
    if (input.startsWith("user://")) {
      return { ok: true, value: { kind: "user", path: input, localPath: fs.toUserPath(input.slice("user://".length)) } };
    }
    return { ok: true, value: { kind: "package", path: input, localPath: input.replace(/^\.\//, "") } };
  }
  return { resolve };
}

module.exports = { createResource };
```

Create `wechat-host/godot-sdk/canvas.js`:

```js
"use strict";

function createCanvasModule(options) {
  const root = options.root;
  const wx = options.wx;
  function getCanvas() {
    return root.canvas || root.__canvas || (wx && typeof wx.createCanvas === "function" ? wx.createCanvas() : undefined);
  }
  return {
    getCanvas,
    getViewport() {
      const info = wx && typeof wx.getSystemInfoSync === "function" ? wx.getSystemInfoSync() : {};
      return {
        ok: true,
        value: {
          width: Number(info.screenWidth || (getCanvas() && getCanvas().width) || 0),
          height: Number(info.screenHeight || (getCanvas() && getCanvas().height) || 0),
          pixelRatio: Number(info.pixelRatio || root.devicePixelRatio || 1)
        }
      };
    },
    getWebGLContext(attributes) {
      const canvas = getCanvas();
      if (!canvas || typeof canvas.getContext !== "function") {
        return { ok: false, code: "CANVAS_UNAVAILABLE", message: "Canvas is unavailable.", detail: {} };
      }
      const context = canvas.getContext("webgl2", attributes) || canvas.getContext("webgl", attributes) || canvas.getContext("experimental-webgl", attributes);
      return context ? { ok: true, value: context } : { ok: false, code: "WEBGL_UNAVAILABLE", message: "WebGL context is unavailable.", detail: {} };
    }
  };
}

module.exports = { createCanvasModule };
```

Create `wechat-host/godot-sdk/auth.js`, `user.js`, `share.js`, `media/video.js`, `media/recorder.js`, `media/camera.js` with explicit unsupported returns:

```js
"use strict";

function unsupported(api) {
  return { ok: false, code: "WX_API_UNAVAILABLE", message: `${api} is unavailable in the current WeChat runtime.`, detail: { api } };
}

module.exports = { unsupported };
```

Then replace each module with a named factory:

```js
"use strict";
const { unsupported } = require("./auth.js");
function createUser(options) {
  const wx = options.wx;
  return {
    getUserProfile(params) {
      if (!wx || typeof wx.getUserProfile !== "function") return unsupported("wx.getUserProfile");
      wx.getUserProfile(params || {});
      return { ok: true, value: undefined };
    }
  };
}
module.exports = { createUser };
```

For `auth.js` export `createAuth`, for `share.js` export `createShare`, for media files export `createVideo/createRecorder/createCamera`. Use the same `unsupported()` shape directly in each file if sharing `auth.js` would create circular dependencies.

- [ ] **Step 4: 实现 fs/cache/network/touch/audio**

Create `wechat-host/godot-sdk/fs.js`:

```js
"use strict";

function createFileSystem(options) {
  const wx = options.wx;
  const diagnostics = options.diagnostics;
  const fsm = wx && typeof wx.getFileSystemManager === "function" ? wx.getFileSystemManager() : undefined;
  const userDataPath = wx && wx.env && wx.env.USER_DATA_PATH ? wx.env.USER_DATA_PATH : "wxfile://usr";
  function unavailable(api) {
    return { ok: false, code: "WX_API_UNAVAILABLE", message: `FileSystemManager.${api} is unavailable.`, detail: { api } };
  }
  function toUserPath(path) {
    return `${userDataPath}/${String(path || "").replace(/^\/+/, "")}`;
  }
  function call(api, args, valueMapper) {
    if (!fsm || typeof fsm[api] !== "function") return unavailable(api);
    try {
      const value = fsm[api].apply(fsm, args);
      return { ok: true, value: valueMapper ? valueMapper(value) : value };
    } catch (error) {
      diagnostics.recordError(`godot-sdk-fs-${api}-failed`, error, { args });
      return { ok: false, code: "FS_OPERATION_FAILED", message: error.message || String(error), detail: { api } };
    }
  }
  return {
    getUserDataPath: () => userDataPath,
    toUserPath,
    exists(path) {
      if (!fsm || typeof fsm.accessSync !== "function") return unavailable("accessSync");
      try {
        fsm.accessSync(path);
        return { ok: true, value: true };
      } catch (_error) {
        return { ok: true, value: false };
      }
    },
    readFile: path => call("readFileSync", [path]),
    writeFile: (path, data, encoding) => call("writeFileSync", [path, data, encoding || "utf8"], () => undefined),
    mkdirp: path => call("mkdirSync", [path, true], () => undefined),
    stat: path => call("statSync", [path]),
    unlink: path => call("unlinkSync", [path], () => undefined)
  };
}

module.exports = { createFileSystem };
```

Create `wechat-host/godot-sdk/network.js`:

```js
"use strict";

function createNetwork(options) {
  const wx = options.wx;
  const diagnostics = options.diagnostics;
  function unavailable(api) {
    return Promise.resolve({ ok: false, code: "WX_API_UNAVAILABLE", message: `wx.${api} is unavailable.`, detail: { api } });
  }
  function request(params) {
    if (!wx || typeof wx.request !== "function") return unavailable("request");
    return new Promise(resolve => {
      wx.request(Object.assign({}, params, {
        success(res) {
          const statusCode = Number(res.statusCode || 0);
          if (statusCode >= 200 && statusCode < 300) {
            resolve({ ok: true, value: { statusCode, data: res.data, header: res.header || {} } });
          } else {
            resolve({ ok: false, code: "HTTP_STATUS_ERROR", message: `HTTP status ${statusCode}`, detail: { statusCode, data: res.data } });
          }
        },
        fail(error) {
          diagnostics.recordError("godot-sdk-network-request-failed", error, { url: params && params.url });
          resolve({ ok: false, code: "WX_REQUEST_FAILED", message: error.errMsg || error.message || String(error), detail: error });
        }
      }));
    });
  }
  function downloadFile(params) {
    if (!wx || typeof wx.downloadFile !== "function") return unavailable("downloadFile");
    return new Promise(resolve => {
      wx.downloadFile(Object.assign({}, params, {
        success(res) {
          resolve({ ok: true, value: res });
        },
        fail(error) {
          diagnostics.recordError("godot-sdk-network-download-failed", error, { url: params && params.url });
          resolve({ ok: false, code: "WX_DOWNLOAD_FAILED", message: error.errMsg || error.message || String(error), detail: error });
        }
      }));
    });
  }
  return { request, downloadFile };
}

module.exports = { createNetwork };
```

Create `wechat-host/godot-sdk/cache.js`:

```js
"use strict";

function createCache(options) {
  const fs = options.fs;
  const network = options.network;
  function getCachePath(cacheKey) {
    return fs.toUserPath(`cache/${String(cacheKey || "default").replace(/[^a-zA-Z0-9._-]/g, "_")}`);
  }
  async function downloadToCache(resource) {
    if (!resource || !resource.url) {
      return { ok: false, code: "INVALID_CACHE_RESOURCE", message: "Remote resource url is required.", detail: { resource } };
    }
    const cachePath = getCachePath(resource.cacheKey || resource.url);
    const result = await network.downloadFile({ url: resource.url, filePath: cachePath });
    if (!result.ok) return result;
    return { ok: true, value: { cachePath, tempFilePath: result.value.tempFilePath || cachePath } };
  }
  return { getCachePath, downloadToCache };
}

module.exports = { createCache };
```

Create `wechat-host/godot-sdk/touch/index.js`:

```js
"use strict";

function normalizeTouch(touch) {
  return {
    identifier: touch.identifier,
    x: Number(touch.clientX || touch.x || 0),
    y: Number(touch.clientY || touch.y || 0)
  };
}

function createTouch(options) {
  const wx = options.wx;
  function on(api, handler) {
    if (!wx || typeof wx[api] !== "function") {
      return { ok: false, code: "WX_API_UNAVAILABLE", message: `wx.${api} is unavailable.`, detail: { api } };
    }
    wx[api](event => handler((event.touches || event.changedTouches || []).map(normalizeTouch), event));
    return { ok: true, value: undefined };
  }
  return {
    normalizeTouch,
    onTouchStart: handler => on("onTouchStart", handler),
    onTouchMove: handler => on("onTouchMove", handler),
    onTouchEnd: handler => on("onTouchEnd", handler),
    onTouchCancel: handler => on("onTouchCancel", handler)
  };
}

module.exports = { createTouch, normalizeTouch };
```

Create `wechat-host/godot-sdk/audio/index.js`:

```js
"use strict";

function createAudioModule(options) {
  const wx = options.wx;
  return {
    createAudio(src) {
      if (!wx || typeof wx.createInnerAudioContext !== "function") {
        return { ok: false, code: "WX_API_UNAVAILABLE", message: "wx.createInnerAudioContext is unavailable.", detail: {} };
      }
      const audio = wx.createInnerAudioContext();
      if (src) audio.src = src;
      return { ok: true, value: audio };
    }
  };
}

module.exports = { createAudioModule };
```

- [ ] **Step 5: 聚合模块到 sdk.js**

Modify `wechat-host/godot-sdk/sdk.js` to require factories and attach modules:

```js
const { createFileSystem } = require("./fs.js");
const { createResource } = require("./resource.js");
const { createCache } = require("./cache.js");
const { createStorage } = require("./storage.js");
const { createNetwork } = require("./network.js");
const { createCanvasModule } = require("./canvas.js");
const { createTouch } = require("./touch/index.js");
const { createAudioModule } = require("./audio/index.js");
const { createAuth } = require("./auth.js");
const { createUser } = require("./user.js");
const { createShare } = require("./share.js");
const { createVideo } = require("./media/video.js");
const { createRecorder } = require("./media/recorder.js");
const { createCamera } = require("./media/camera.js");
```

Inside `createGodotWechatSdk()` after logger:

```js
const context = { root, wx, gameGlobal, diagnostics, logger, capabilities, now: options.now || Date.now };
const fsModule = createFileSystem(context);
const network = createNetwork(context);
const resource = createResource(Object.assign({}, context, { fs: fsModule }));
const cache = createCache(Object.assign({}, context, { fs: fsModule, network }));
const sdk = {
  version: VERSION,
  platform: "wechat-minigame",
  modules: MODULES.slice(),
  capabilities,
  diagnostics,
  logger,
  fs: fsModule,
  resource,
  cache,
  storage: createStorage(context),
  network,
  canvas: createCanvasModule(context),
  touch: createTouch(context),
  audio: createAudioModule(context),
  auth: createAuth(context),
  user: createUser(context),
  share: createShare(context),
  media: {
    video: createVideo(context),
    recorder: createRecorder(context),
    camera: createCamera(context)
  },
  getSnapshot() { ... }
};
```

- [ ] **Step 6: 运行测试确认通过**

Run: `npm run test:godot-wechat-sdk`  
Expected: PASS with `[godot-wechat-sdk] skeleton regression passed`.

- [ ] **Step 7: 提交 Task 2**

```bash
git add tests/godot-wechat-sdk-regression.cjs wechat-host/godot-sdk
git commit -m "feat: add godot wechat sdk platform modules"
```

---

### Task 3: 微信包生成集成与 manifest

**Files:**
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`

- [ ] **Step 1: 写失败测试，验证生成包包含 SDK 并早于 adapter 初始化**

Modify `tests/validate-wechat-minigame-package.cjs`:

```js
const godotSdkFiles = [
  "godot-sdk/index.js",
  "godot-sdk/sdk.js",
  "godot-sdk/capabilities.js",
  "godot-sdk/diagnostics.js",
  "godot-sdk/logger.js",
  "godot-sdk/fs.js",
  "godot-sdk/resource.js",
  "godot-sdk/cache.js",
  "godot-sdk/storage.js",
  "godot-sdk/network.js",
  "godot-sdk/canvas.js",
  "godot-sdk/touch/index.js",
  "godot-sdk/audio/index.js",
  "godot-sdk/auth.js",
  "godot-sdk/user.js",
  "godot-sdk/share.js",
  "godot-sdk/media/video.js",
  "godot-sdk/media/recorder.js",
  "godot-sdk/media/camera.js"
];
for (const file of godotSdkFiles) {
  assertFile(path.join(packageDir, file));
  nodeCheck(path.join(packageDir, file));
}
const sdkRequireIndex = gameJs.indexOf('require("./godot-sdk/index.js")');
const adapterRequireIndex = gameJs.indexOf('require("./adapter/wechat-godot-adapter.js")');
assert.ok(sdkRequireIndex >= 0, "game.js must require godot-sdk/index.js");
assert.ok(adapterRequireIndex >= 0, "game.js must require adapter/wechat-godot-adapter.js");
assert.ok(sdkRequireIndex < adapterRequireIndex, "godot-sdk must initialize before Godot adapter");

assert.ok(packageManifest.godotSdk, "jsbradge.package.json must include godotSdk");
assert.strictEqual(packageManifest.godotSdk.version, "0.1.0");
assert.strictEqual(packageManifest.godotSdk.entry, "godot-sdk/index.js");
assert.ok(packageManifest.godotSdk.modules.includes("network"));
assert.strictEqual(packageManifest.godotSdk.capabilities.storage, true);
```

- [ ] **Step 2: 运行包结构测试确认失败**

Run: `npm run test:wechat-minigame-package`  
Expected: FAIL because `godot-sdk/index.js` is missing from generated package.

- [ ] **Step 3: 修改打包工具复制 SDK**

Modify `tools/package-wechat-minigame/package-wechat-minigame.cjs` near source constants:

```js
const godotSdkSource = path.join(root, "wechat-host", "godot-sdk");
```

Before writing `game.js`, copy directory:

```js
copyDirectory(godotSdkSource, path.join(outputDir, "godot-sdk"));
```

If no generic `copyDirectory()` exists, add:

```js
function copyDirectory(sourceDir, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const sourcePath = path.join(sourceDir, entry.name);
    const targetPath = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectory(sourcePath, targetPath);
    } else {
      fs.copyFileSync(sourcePath, targetPath);
    }
  }
}
```

- [ ] **Step 4: 修改 game.js 模板，早期 require SDK**

In generated `game.js` template, place this before `require("./adapter/wechat-godot-adapter.js")`:

```js
require("./godot-sdk/index.js");
recordRuntimeLog("info", "godot-sdk-required", {});
```

Expected order:

```js
require("./adapter/puerts-minigame-compat.js");
recordRuntimeLog("info", "puerts-minigame-compat-required", {});
require("./godot-sdk/index.js");
recordRuntimeLog("info", "godot-sdk-required", {});
require("./adapter/wechat-godot-adapter.js");
recordRuntimeLog("info", "wechat-godot-adapter-required", {});
```

- [ ] **Step 5: 写入 package manifest 的 godotSdk 字段**

In `createRuntimeProfile()` or the final manifest object, add:

```js
godotSdk: {
  version: "0.1.0",
  entry: "godot-sdk/index.js",
  modules: ["sdk", "capabilities", "diagnostics", "logger", "fs", "resource", "cache", "storage", "network", "canvas", "touch", "audio", "auth", "user", "share", "media"],
  capabilities: {
    filesystem: true,
    storage: true,
    touch: true,
    canvas: true,
    webgl: true,
    audio: true,
    network: true
  }
}
```

- [ ] **Step 6: 运行测试确认通过**

Run: `npm run test:wechat-minigame-package`  
Expected: PASS, generated package contains `godot-sdk/` and manifest `godotSdk`.

- [ ] **Step 7: 提交 Task 3**

```bash
git add tools/package-wechat-minigame/package-wechat-minigame.cjs tests/validate-wechat-minigame-package.cjs
git commit -m "feat: package godot wechat sdk"
```

---

### Task 4: adapter 与 TS platform facade 优先使用 SDK

**Files:**
- Modify: `wechat-host/wechat-godot-adapter.js`
- Modify: `js-core/platform.ts`
- Modify: `tests/export-interface-types.ts`
- Modify: `tests/export-interface-regression.mjs`
- Modify: `tests/godot-wechat-sdk-regression.cjs`

- [ ] **Step 1: 写失败测试，验证 platform 可以注入 SDK**

Modify `tests/export-interface-regression.mjs`:

```js
const calls = [];
const platformWithSdk = sdk.createMiniGamePlatform({
  __jsbradgeGodotSDK: {
    storage: {
      setJson(key, value) {
        calls.push(["setJson", key, value]);
        return { ok: true, value: undefined };
      },
      getJson(key) {
        calls.push(["getJson", key]);
        return { ok: true, value: { fromSdk: true } };
      },
      remove(key) {
        calls.push(["remove", key]);
        return { ok: true, value: undefined };
      }
    },
    audio: {
      createAudio(src) {
        calls.push(["createAudio", src]);
        return { ok: true, value: { src } };
      }
    }
  },
  getSystemInfoSync: () => ({ platform: "wechat" })
});
platformWithSdk.setStorage("profile", { level: 5 });
assert.deepEqual(platformWithSdk.getStorage("profile"), { fromSdk: true });
assert.deepEqual(platformWithSdk.createAudio("user://sfx.mp3"), { src: "user://sfx.mp3" });
assert.deepEqual(calls, [
  ["setJson", "profile", { level: 5 }],
  ["getJson", "profile"],
  ["createAudio", "user://sfx.mp3"]
]);
```

Modify `tests/export-interface-types.ts` to allow:

```ts
sdk.createMiniGamePlatform({ __jsbradgeGodotSDK: {} } as never);
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:exports`  
Expected: FAIL because `createMiniGamePlatform` does not use `__jsbradgeGodotSDK`.

- [ ] **Step 3: 修改 `js-core/platform.ts` 类型与构造**

Add SDK-shaped internal type:

```ts
interface GodotWechatSdkLike {
  readonly storage?: {
    setJson?(key: string, value: unknown): { ok: boolean; value?: unknown };
    getJson?(key: string): { ok: boolean; value?: unknown };
    remove?(key: string): { ok: boolean; value?: unknown };
  };
  readonly audio?: {
    createAudio?(src: string): { ok: boolean; value?: unknown };
  };
}

type WeChatWxLikeWithSdk = WeChatWxLike & {
  readonly __jsbradgeGodotSDK?: GodotWechatSdkLike;
};
```

In `WeChatMiniGamePlatform`, store:

```ts
private readonly godotSdk?: GodotWechatSdkLike;
```

Set in constructor:

```ts
this.godotSdk = (wx as WeChatWxLikeWithSdk).__jsbradgeGodotSDK ?? (globalThis as { __jsbradgeGodotSDK?: GodotWechatSdkLike }).__jsbradgeGodotSDK;
```

Update storage/audio methods to prefer SDK:

```ts
setStorage(key: string, value: unknown): void {
  const result = this.godotSdk?.storage?.setJson?.(key, value);
  if (result?.ok) return;
  this.wx.setStorageSync?.(key, JSON.stringify(value));
}
```

```ts
getStorage<T = unknown>(key: string): T | undefined {
  const result = this.godotSdk?.storage?.getJson?.(key);
  if (result?.ok) return result.value as T;
  const raw = this.wx.getStorageSync?.(key);
  return raw ? JSON.parse(String(raw)) as T : undefined;
}
```

```ts
createAudio(src: string): unknown {
  const result = this.godotSdk?.audio?.createAudio?.(src);
  if (result?.ok) return result.value;
  const audio = this.wx.createInnerAudioContext?.();
  if (audio) audio.src = src;
  return audio;
}
```

- [ ] **Step 4: 修改 adapter 只做 SDK 发现和 runtime shim**

In `wechat-host/wechat-godot-adapter.js`, add helper near runtime setup:

```js
function getGodotSdk() {
  return root.__jsbradgeGodotSDK || (root.GameGlobal && root.GameGlobal.godotNamespace && root.GameGlobal.godotNamespace.sdk) || null;
}

function emitAdapterLog(level, source, payload) {
  const sdk = getGodotSdk();
  if (sdk && sdk.logger && typeof sdk.logger.emit === "function") {
    sdk.logger.emit(level, source, payload);
    return;
  }
  emitRuntimeLog(level, source, payload);
}
```

Replace new or nearby direct `emitRuntimeLog` calls for platform lifecycle with `emitAdapterLog` where it does not affect existing test expectations. Do not remove Godot Web compatibility shims.

- [ ] **Step 5: 扩展 SDK 测试，确认 adapter 可发现 SDK**

Append to `tests/godot-wechat-sdk-regression.cjs`:

```js
assert.strictEqual(sandbox.GameGlobal.godotNamespace.sdk.version, "0.1.0");
assert.ok(sandbox.__jsbradgeGodotSDK.logger);
```

- [ ] **Step 6: 运行测试确认通过**

Run:

```bash
npm run test:godot-wechat-sdk
npm run test:exports
```

Expected: both PASS.

- [ ] **Step 7: 提交 Task 4**

```bash
git add js-core/platform.ts tests/export-interface-types.ts tests/export-interface-regression.mjs tests/godot-wechat-sdk-regression.cjs wechat-host/wechat-godot-adapter.js
git commit -m "feat: route wechat platform through godot sdk"
```

---

### Task 5: 商业 release 报告与项目文档

**Files:**
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
- Modify: `tests/wechat-commercial-release-regression.cjs`
- Modify: `docs/project/module-map.md`
- Modify: `docs/project/wechat-js-bridge-plan.md`

- [ ] **Step 1: 写失败测试，验证 release 报告含 SDK 章节**

Modify `tests/wechat-commercial-release-regression.cjs`:

```js
assert.match(report, /## Godot 微信小游戏商业 SDK/);
assert.match(report, /SDK 版本：`0\.1\.0`/);
assert.match(report, /入口：`godot-sdk\/index\.js`/);
assert.match(report, /模块：.*network.*audio.*media/s);
assert.match(report, /能力矩阵/);
assert.match(report, /禁止微信侧业务重绘/);
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npm run test:wechat-commercial-release`  
Expected: FAIL because report does not include `Godot 微信小游戏商业 SDK`.

- [ ] **Step 3: 修改 release report 生成器**

In `tools/wechat-commercial-release/report-commercial-release.cjs`, read `packageManifest.godotSdk` and add markdown:

```js
function renderGodotSdkSection(manifest) {
  const sdk = manifest.godotSdk || {};
  const modules = Array.isArray(sdk.modules) ? sdk.modules : [];
  const capabilities = sdk.capabilities || {};
  return [
    "## Godot 微信小游戏商业 SDK",
    "",
    `- SDK 版本：\`${sdk.version || "unknown"}\``,
    `- 入口：\`${sdk.entry || "godot-sdk/index.js"}\``,
    `- 模块：${modules.map(name => `\`${name}\``).join("、")}`,
    "- 能力矩阵：",
    ...Object.keys(capabilities).sort().map(key => `  - \`${key}\`：${capabilities[key] ? "可用" : "不可用"}`),
    "- 结论：SDK 只承接微信平台能力、资源、输入、音频、网络、日志和诊断，禁止微信侧业务重绘，游戏逻辑仍在 Godot 场景与 TS Behaviour/PAPI。",
    ""
  ].join("\n");
}
```

Insert this section after package summary and before existing remote resource/render strategy sections.

- [ ] **Step 4: 更新中文项目文档**

Modify `docs/project/module-map.md`:

```md
- `wechat-host/godot-sdk/`：Godot 微信小游戏商业 SDK，对齐 Puerts `unity-sdk/` 的平台能力适配职责，包含能力矩阵、文件系统、资源缓存、storage、network、canvas/touch、audio、auth/user/share/media、logger 和 diagnostics。它不承接篮球业务逻辑，不做微信侧业务重绘。
```

Modify `docs/project/wechat-js-bridge-plan.md`:

```md
> 2026-05-29 商业 SDK 记录：微信小游戏发布链路新增 `godot-sdk/`，作为与 Puerts `unity-sdk/` 同级职责的 Godot 平台能力适配层。adapter 保持 Godot Web runtime 宿主兼容职责，新增微信平台能力优先进入 SDK；游戏业务仍属于 Godot 场景与 TS Behaviour/PAPI。
```

- [ ] **Step 5: 运行测试确认通过**

Run: `npm run test:wechat-commercial-release`  
Expected: PASS and `.generated-checks/wechat-commercial-release/wechat-commercial-release.md` includes SDK section.

- [ ] **Step 6: 提交 Task 5**

```bash
git add tools/wechat-commercial-release/report-commercial-release.cjs tests/wechat-commercial-release-regression.cjs docs/project/module-map.md docs/project/wechat-js-bridge-plan.md
git commit -m "docs: report godot wechat sdk release status"
```

---

### Task 6: 总回归、商业边界自检、提交与推送准备

**Files:**
- Modify only if previous tests reveal issues.

- [ ] **Step 1: 运行 SDK 专项回归**

Run: `npm run test:godot-wechat-sdk`  
Expected: PASS.

- [ ] **Step 2: 运行微信包结构回归**

Run: `npm run test:wechat-minigame-package`  
Expected: PASS.

- [ ] **Step 3: 运行商业 release 回归**

Run: `npm run test:wechat-commercial-release`  
Expected: PASS.

- [ ] **Step 4: 运行导出接口回归**

Run: `npm run test:exports`  
Expected: PASS.

- [ ] **Step 5: 检查 SDK 禁止业务逻辑和业务重绘关键词**

Run:

```bash
rg -n "Basketball|JSGameManager|JSBallBehaviour|drawBasketball|direct visual overlay|marker fallback|wechat-canvas-visual" wechat-host/godot-sdk
```

Expected: no output.

- [ ] **Step 6: 检查生成包 SDK 信息**

Run:

```bash
node -e "const fs=require('fs'); const p='godot-js-bridge-demo/build/wechatgame/jsbradge.package.json'; const m=JSON.parse(fs.readFileSync(p,'utf8')); console.log(JSON.stringify(m.godotSdk,null,2)); if(!m.godotSdk||m.godotSdk.entry!=='godot-sdk/index.js') process.exit(1);"
```

Expected: prints `godotSdk` JSON with version `0.1.0`.

- [ ] **Step 7: 检查格式和工作区**

Run:

```bash
git diff --check
git status --short --branch
```

Expected: `git diff --check` no output; branch is `main` with only intended changes or clean after commits.

- [ ] **Step 8: 如用户要求推送，按当前项目策略推送 main 到 master**

Run only after user confirms pushing:

```bash
git push origin main:master
```

Expected: push succeeds and remote `master` includes all SDK commits.

---

## 自检清单

- [ ] 计划覆盖设计文档目标：新增 `godot-sdk/`、生成包复制、早期初始化、manifest、release 报告、adapter/platform 使用 SDK。
- [ ] 计划覆盖非目标：不复制 Unity 专属接口、不写篮球业务、不做微信侧画布业务重绘、不启动其它小游戏平台。
- [ ] 计划覆盖 Puerts 对照职责：index/sdk/fs/resource/cache/storage/audio/touch/canvas/logger/auth/user/share/media/network。
- [ ] 所有新增文档为中文表达，接口名和文件名保留英文。
- [ ] 没有占位写法；每个测试、实现、命令都有明确内容。
- [ ] 每个实现任务都有失败测试、通过测试和提交步骤。
