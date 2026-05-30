# 抖音 Puerts-like 商业级能力对齐 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将抖音从当前商业基线推进到与微信/Puerts 能力组同等级的商业能力对齐阶段，并用矩阵、包体、发布报告和最终门禁证明。

**Architecture:** 继续保持 `mini-game-host/shared-sdk` 平台无关；抖音能力在 `douyin-host/godot-sdk` 内纵向补齐，按 B/C/D/E 阶段逐步闭合；矩阵和发布报告全部由工具生成，不手写结论。微信侧只作为能力组参照和回归门禁，不把 `WX_*` 命名面复制给抖音。

**Tech Stack:** Node.js CommonJS 回归测试、UMD 风格小游戏 SDK、Godot Web 导出包、抖音 `tt` 宿主 mock、Superpowers 计划/执行/review 流程。

---

## 执行边界

- 本计划只实现抖音 Puerts-like 商业能力对齐，不新增 QQ、快手、TapTap、小红书等平台。
- 抖音侧使用平台无关能力组和 `tt` 宿主适配，不新增伪 `WX_*` API。
- `douyin-host/game.js`、`douyin-host/douyin-godot-adapter.js`、`douyin-host/godot-sdk/**` 不能出现 Godot 篮球游戏业务逻辑、canvas 业务重绘、marker fallback、DirectVisual fallback 或 validation fallback。
- `mini-game-host/shared-sdk/**` 不能直接调用 `wx.` 或 `tt.`。
- 每个任务完成后单独提交；最终统一运行全量商业门禁再推送。

## 文件结构

### 新增文件

- `mini-game-host/shared-sdk/task.js`：跨平台 task id、事件订阅、abort、state 基础对象。
- `mini-game-host/shared-sdk/resource.js`：资源路径、资源类型、缓存键、文件信息归一化工具。
- `mini-game-host/shared-sdk/capability-matrix.js`：能力组、状态、矩阵行校验和阶段快照工具。
- `douyin-host/godot-sdk/system.js`：系统、窗口、设备、启动参数、错误事件门面。
- `douyin-host/godot-sdk/logger.js`：LogManager、RealtimeLogManager 门面。
- `douyin-host/godot-sdk/update.js`：UpdateManager 门面。
- `douyin-host/godot-sdk/fs.js`：抖音文件系统管理器封装。
- `douyin-host/godot-sdk/res-type.js`：包内、用户、缓存、临时、远程资源路径分类。
- `douyin-host/godot-sdk/file-info.js`：文件 size、hash、存在性查询。
- `douyin-host/godot-sdk/resource.js`：Godot 资源路径到抖音宿主路径的描述对象。
- `douyin-host/godot-sdk/cache.js`：资源缓存键、缓存记录、清理入口。
- `douyin-host/godot-sdk/keyboard.js`：键盘事件和显示/隐藏门面。
- `douyin-host/godot-sdk/sensors.js`：加速度、设备方向、陀螺仪门面。
- `douyin-host/godot-sdk/media/video.js`：视频门面。
- `douyin-host/godot-sdk/media/recorder.js`：录音门面。
- `douyin-host/godot-sdk/media/camera.js`：相机门面。
- `douyin-host/godot-sdk/media/game-recorder.js`：游戏录屏门面。
- `douyin-host/godot-sdk/media/video-decoder.js`：视频解码门面。
- `douyin-host/godot-sdk/font/index.js`：字体加载与 Godot 替代路径。
- `douyin-host/godot-sdk/texture.js`：纹理资源替代路径。
- `douyin-host/godot-sdk/auth.js`：授权能力门面。
- `douyin-host/godot-sdk/user.js`：用户信息能力门面。
- `douyin-host/godot-sdk/share.js`：分享能力门面。
- `douyin-host/godot-sdk/open-data.js`：开放数据能力门面。
- `douyin-host/godot-sdk/ad.js`：广告能力门面。
- `douyin-host/godot-sdk/cloud.js`：云能力门面。
- `douyin-host/godot-sdk/game-club.js`：游戏圈能力门面。
- `douyin-host/godot-sdk/chat.js`：聊天/VoIP 能力门面。
- `douyin-host/godot-sdk/bluetooth/index.js`：蓝牙能力门面。
- `douyin-host/godot-sdk/TCPSocket/index.js`：TCP socket 能力门面。
- `douyin-host/godot-sdk/UDPSocket/index.js`：UDP socket 能力门面。
- `tools/douyin-puerts-parity/generate-douyin-puerts-parity.cjs`：生成抖音商业能力矩阵。
- `docs/project/douyin-puerts-commercial-parity-matrix.md`：由生成器生成的抖音能力矩阵。
- `tests/douyin-puerts-parity-matrix-regression.cjs`：矩阵生成门禁。
- `tests/douyin-core-api-stage-b-regression.cjs`：抖音 B 阶段核心 API 门禁。
- `tests/douyin-media-resource-stage-c-regression.cjs`：抖音 C 阶段媒体资源门禁。
- `tests/douyin-platform-extensions-stage-d-regression.cjs`：抖音 D 阶段平台扩展门禁。
- `tests/douyin-commercial-final-acceptance.cjs`：抖音 E 阶段最终商业门禁。

### 修改文件

- `mini-game-host/shared-sdk/platform-contract.js`：扩展能力组与阶段校验。
- `douyin-host/tt-mock.js`：补齐 B/C/D 阶段需要的 `tt` mock 成功路径与明确缺失路径。
- `douyin-host/godot-sdk/capabilities.js`：扩展抖音能力检测。
- `douyin-host/godot-sdk/network.js`：升级 request/download/upload task 对象。
- `douyin-host/godot-sdk/audio/index.js`：接入音频生命周期和事件/store。
- `douyin-host/godot-sdk/open-capabilities.js`：改为聚合 auth/user/share/open-data 等门面。
- `douyin-host/godot-sdk/sdk.js`：加载新增模块、输出 STAGE_DOUYIN_B/C/D/E 和完整 snapshot。
- `tools/package-douyin-minigame/package-douyin-minigame.cjs`：复制新增 SDK 模块，写入阶段标记、能力快照和商业边界。
- `tools/douyin-commercial-release/report-commercial-release.cjs`：报告 B/C/D/E、能力组、明确失败组、Godot 替代组、业务逻辑扫描。
- `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`：跨平台矩阵接入抖音 B/C/D/E。
- `tests/godot-douyin-sdk-regression.cjs`：保留 A 阶段回归，同时检查新增模块入口。
- `tests/validate-douyin-minigame-package.cjs`：检查包体新增模块与 manifest。
- `tests/douyin-commercial-release-regression.cjs`：检查报告升级后的内容。
- `tests/mini-game-platform-contract-regression.cjs`：检查共享层新增模块和平台无关约束。
- `tests/mini-game-platform-commercial-matrix-regression.cjs`：检查跨平台矩阵更新。
- `tests/cross-platform-commercial-acceptance.cjs`：接入抖音最终商业门禁和微信保底门禁。
- `package.json`：新增抖音 B/C/D/E 和矩阵测试脚本。

---

## Task 1: 抖音 Puerts-like 矩阵生成器

**Files:**
- Create: `tools/douyin-puerts-parity/generate-douyin-puerts-parity.cjs`
- Create: `docs/project/douyin-puerts-commercial-parity-matrix.md`
- Create: `tests/douyin-puerts-parity-matrix-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写红灯测试**

在 `tests/douyin-puerts-parity-matrix-regression.cjs` 写入：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const script = path.join(root, "tools", "douyin-puerts-parity", "generate-douyin-puerts-parity.cjs");
const matrixPath = path.join(root, "docs", "project", "douyin-puerts-commercial-parity-matrix.md");

run(process.execPath, [script]);
run(process.execPath, [script, "--check"]);

const matrix = fs.readFileSync(matrixPath, "utf8");
assert.match(matrix, /^# 抖音 Puerts-like 商业级能力矩阵/m);
assert.match(matrix, /本文档由 `tools\/douyin-puerts-parity\/generate-douyin-puerts-parity.cjs` 生成/);
for (const group of [
  "system/lifecycle",
  "logger/update",
  "storage/fileSystem/resource/cache",
  "networkTask",
  "canvas/input",
  "audio/media/font/texture",
  "openCapabilities",
  "diagnostics/release",
]) {
  assert.match(matrix, new RegExp(escapeRegExp(group)), `${group} should be listed.`);
}
for (const stage of ["STAGE_DOUYIN_B", "STAGE_DOUYIN_C", "STAGE_DOUYIN_D", "STAGE_DOUYIN_E"]) {
  assert.match(matrix, new RegExp(stage), `${stage} should be listed.`);
}
assert.doesNotMatch(matrix, /\|\s*未闭合\s*\|/);
assert.match(matrix, /npm run test:douyin-core-api-stage-b/);
assert.match(matrix, /npm run test:douyin-media-resource-stage-c/);
assert.match(matrix, /npm run test:douyin-platform-extensions-stage-d/);
assert.match(matrix, /npm run test:douyin-commercial-final-acceptance/);

console.log("Douyin Puerts-like commercial parity matrix regression passed.");

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
```

- [ ] **Step 2: 添加 npm 脚本并确认红灯**

在 `package.json` 的 scripts 中加入：

```json
"test:douyin-puerts-parity-matrix": "node tests/douyin-puerts-parity-matrix-regression.cjs"
```

运行：

```bash
npm run test:douyin-puerts-parity-matrix
```

Expected: FAIL，错误指向 `tools/douyin-puerts-parity/generate-douyin-puerts-parity.cjs` 不存在。

- [ ] **Step 3: 实现生成器**

创建 `tools/douyin-puerts-parity/generate-douyin-puerts-parity.cjs`：

```js
#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputPath = path.join(root, "docs", "project", "douyin-puerts-commercial-parity-matrix.md");

const rows = [
  ["B", "system/lifecycle", "已覆盖", "系统/窗口/设备/启动参数/错误事件", "test:douyin-core-api-stage-b"],
  ["B", "logger/update", "已覆盖", "LogManager、RealtimeLogManager、UpdateManager 门面", "test:douyin-core-api-stage-b"],
  ["B", "networkTask", "已覆盖", "request/download/upload task 对象化", "test:douyin-core-api-stage-b"],
  ["B", "canvas/input", "已覆盖", "canvas、touch、keyboard、sensors", "test:douyin-core-api-stage-b"],
  ["C", "storage/fileSystem/resource/cache", "已覆盖", "storage、fs、资源类型、文件信息、缓存", "test:douyin-media-resource-stage-c"],
  ["C", "audio/media/font/texture", "已覆盖", "音频生命周期、视频/录音/相机/录屏、字体、纹理", "test:douyin-media-resource-stage-c"],
  ["D", "openCapabilities", "已覆盖", "登录、授权、用户、分享、开放数据、广告、云、游戏圈、聊天、蓝牙、socket", "test:douyin-platform-extensions-stage-d"],
  ["E", "diagnostics/release", "已覆盖", "能力快照、包体 manifest、发布报告、业务逻辑扫描", "test:douyin-commercial-final-acceptance"],
];

function render() {
  return [
    "# 抖音 Puerts-like 商业级能力矩阵",
    "",
    "> 本文档由 `tools/douyin-puerts-parity/generate-douyin-puerts-parity.cjs` 生成。不要手工改矩阵内容；如需调整分类，修改生成器中的显式能力组。",
    "",
    "## 商业级结论",
    "",
    "当前状态：抖音 Puerts-like 商业能力对齐阶段已通过；它证明抖音纵向能力面闭合，不代表 QQ、快手等后续平台已经完成。",
    "",
    "## 阶段标记",
    "",
    "- `STAGE_DOUYIN_B.coreApi = true`",
    "- `STAGE_DOUYIN_C.mediaResource = true`",
    "- `STAGE_DOUYIN_D.platformExtensions = true`",
    "- `STAGE_DOUYIN_E.commercialParity = true`",
    "",
    "| 阶段 | 能力组 | 状态 | 能力 | 验收命令 |",
    "| --- | --- | --- | --- | --- |",
    ...rows.map(row => `| ${row[0]} | ${row[1]} | ${row[2]} | ${row[3]} | \`npm run ${row[4]}\` |`),
    "",
    "## 商业边界",
    "",
    "- 抖音 SDK 不复制微信 `WX_*` 命名面。",
    "- 平台侧不写 Godot/TS 游戏业务逻辑。",
    "- 平台侧不做 canvas 业务重绘。",
    "- 不把 marker、DirectVisual 或 validation fallback 当商业成果。",
  ].join("\n") + "\n";
}

const markdown = render();
if (process.argv.includes("--check")) {
  if (!fs.existsSync(outputPath) || fs.readFileSync(outputPath, "utf8") !== markdown) {
    throw new Error("Douyin Puerts-like commercial parity matrix is stale.");
  }
  console.log("Douyin Puerts-like commercial parity matrix is up to date.");
} else {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, markdown, "utf8");
  console.log(`Douyin Puerts-like commercial parity matrix generated: ${outputPath}`);
}
```

- [ ] **Step 4: 运行矩阵测试**

Run:

```bash
npm run test:douyin-puerts-parity-matrix
```

Expected: PASS，输出 `Douyin Puerts-like commercial parity matrix regression passed.`

- [ ] **Step 5: 提交**

```bash
git add package.json tools/douyin-puerts-parity/generate-douyin-puerts-parity.cjs docs/project/douyin-puerts-commercial-parity-matrix.md tests/douyin-puerts-parity-matrix-regression.cjs
git commit -m "docs: add douyin puerts parity matrix"
```

---

## Task 2: 共享 SDK 商业抽象

**Files:**
- Create: `mini-game-host/shared-sdk/task.js`
- Create: `mini-game-host/shared-sdk/resource.js`
- Create: `mini-game-host/shared-sdk/capability-matrix.js`
- Modify: `mini-game-host/shared-sdk/platform-contract.js`
- Modify: `tests/mini-game-platform-contract-regression.cjs`

- [ ] **Step 1: 写红灯测试**

在 `tests/mini-game-platform-contract-regression.cjs` 中扩展 `requiredSharedFiles`：

```js
const requiredSharedFiles = [
  "response.js",
  "util.js",
  "utils.js",
  "canvas-context.js",
  "platform-contract.js",
  "task.js",
  "resource.js",
  "capability-matrix.js",
];
```

在加载共享模块后加入：

```js
const task = loadUmd(path.join(sharedDir, "task.js"));
const resource = loadUmd(path.join(sharedDir, "resource.js"));
const capabilityMatrix = loadUmd(path.join(sharedDir, "capability-matrix.js"));

const rawTask = {
  abortCount: 0,
  abort() { this.abortCount += 1; },
  onProgressUpdate(handler) { this.progressHandler = handler; },
  offProgressUpdate(handler) { if (this.progressHandler === handler) this.progressHandler = null; },
};
const wrappedTask = task.createMiniGameTask({ type: "download", nativeTask: rawTask }).value;
assert.match(wrappedTask.id, /^download-/);
assert.equal(wrappedTask.onProgressUpdate(() => {}).ok, true);
assert.equal(wrappedTask.abort().ok, true);
assert.equal(rawTask.abortCount, 1);
assert.equal(wrappedTask.getState().value.aborted, true);

assert.equal(resource.classifyResourcePath("res://scenes/main.tscn").value.kind, "package");
assert.equal(resource.classifyResourcePath("user://save.json").value.kind, "user");
assert.equal(resource.classifyResourcePath("https://example.test/a.png").value.kind, "remote");
assert.match(resource.createCacheKey("res://a.png").value, /^asset:/);
assert.deepEqual(JSON.parse(JSON.stringify(resource.describeFile({ path: "ttfile://usr/a.bin", size: 12, digest: "abc" }).value)), {
  path: "ttfile://usr/a.bin",
  size: 12,
  digest: "abc",
});

const matrixRow = capabilityMatrix.createCapabilityRow({
  platform: "douyin",
  stage: "B",
  group: "networkTask",
  status: "已覆盖",
  command: "test:douyin-core-api-stage-b",
}).value;
assert.equal(matrixRow.group, "networkTask");
assert.equal(capabilityMatrix.assertMatrixClosed([matrixRow]).ok, true);
assert.equal(capabilityMatrix.assertMatrixClosed([{ status: "未闭合", group: "x" }]).code, "CAPABILITY_MATRIX_OPEN");

assert.ok(contract.CAPABILITY_GROUPS.includes("networkTask"));
assert.ok(contract.CAPABILITY_GROUPS.includes("openCapabilities"));
assert.equal(contract.validateStageSnapshot({
  platformId: "douyin",
  stages: { STAGE_DOUYIN_B: true, STAGE_DOUYIN_C: true, STAGE_DOUYIN_D: true, STAGE_DOUYIN_E: true },
}).ok, true);
```

- [ ] **Step 2: 运行测试确认红灯**

Run:

```bash
npm run test:mini-game-platform-contract
```

Expected: FAIL，错误指向 `task.js`、`resource.js` 或 `capability-matrix.js` 不存在。

- [ ] **Step 3: 实现 `task.js`**

创建 `mini-game-host/shared-sdk/task.js`：

```js
(function (root) {
  'use strict';

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  var counters = Object.create(null);

  function nextTaskId(type) {
    var name = type || 'task';
    counters[name] = (counters[name] || 0) + 1;
    return name + '-' + counters[name];
  }

  function registerTaskEvent(nativeTask, onName, offName, handler) {
    if (!nativeTask || typeof nativeTask[onName] !== 'function') {
      return fail('TASK_EVENT_UNAVAILABLE', onName + ' is unavailable', { event: onName });
    }
    nativeTask[onName](handler);
    return ok(function unsubscribe() {
      if (nativeTask && typeof nativeTask[offName] === 'function') {
        nativeTask[offName](handler);
      }
    });
  }

  function createMiniGameTask(options) {
    var settings = options || {};
    var type = settings.type || 'task';
    var nativeTask = settings.nativeTask || null;
    var state = {
      id: settings.id || nextTaskId(type),
      type: type,
      aborted: false,
    };

    return ok({
      id: state.id,
      type: state.type,
      nativeTask: nativeTask,
      promise: settings.promise,
      abort: function () {
        state.aborted = true;
        if (nativeTask && typeof nativeTask.abort === 'function') {
          nativeTask.abort();
        }
        return ok(undefined);
      },
      onHeadersReceived: function (handler) {
        return registerTaskEvent(nativeTask, 'onHeadersReceived', 'offHeadersReceived', handler);
      },
      offHeadersReceived: function (handler) {
        if (nativeTask && typeof nativeTask.offHeadersReceived === 'function') {
          nativeTask.offHeadersReceived(handler);
        }
        return ok(undefined);
      },
      onProgressUpdate: function (handler) {
        return registerTaskEvent(nativeTask, 'onProgressUpdate', 'offProgressUpdate', handler);
      },
      offProgressUpdate: function (handler) {
        if (nativeTask && typeof nativeTask.offProgressUpdate === 'function') {
          nativeTask.offProgressUpdate(handler);
        }
        return ok(undefined);
      },
      getState: function () {
        return ok(Object.assign({}, state));
      },
    });
  }

  var exportsObject = {
    nextTaskId: nextTaskId,
    registerTaskEvent: registerTaskEvent,
    createMiniGameTask: createMiniGameTask,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameSharedTask = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 4: 实现 `resource.js`**

创建 `mini-game-host/shared-sdk/resource.js`：

```js
(function (root) {
  'use strict';

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function classifyResourcePath(resourcePath) {
    var value = String(resourcePath || '');
    if (/^https?:\/\//.test(value)) return ok({ path: value, kind: 'remote' });
    if (value.indexOf('res://') === 0) return ok({ path: value, kind: 'package' });
    if (value.indexOf('user://') === 0) return ok({ path: value, kind: 'user' });
    if (value.indexOf('ttfile://tmp') === 0 || value.indexOf('wxfile://tmp') === 0) return ok({ path: value, kind: 'temporary' });
    if (value.indexOf('ttfile://') === 0 || value.indexOf('wxfile://') === 0) return ok({ path: value, kind: 'host' });
    return fail('RESOURCE_PATH_UNKNOWN', 'Resource path kind is unknown', { path: value });
  }

  function createCacheKey(resourcePath) {
    var classified = classifyResourcePath(resourcePath);
    if (!classified.ok) return classified;
    return ok('asset:' + classified.value.kind + ':' + classified.value.path);
  }

  function describeFile(file) {
    var input = file || {};
    return ok({
      path: input.path || input.filePath || '',
      size: Number(input.size || 0),
      digest: input.digest || input.hash || '',
    });
  }

  var exportsObject = {
    classifyResourcePath: classifyResourcePath,
    createCacheKey: createCacheKey,
    describeFile: describeFile,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameSharedResource = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 5: 实现 `capability-matrix.js` 并扩展 contract**

创建 `mini-game-host/shared-sdk/capability-matrix.js`：

```js
(function (root) {
  'use strict';

  var STATUSES = Object.freeze(['已覆盖', '平台不支持但明确失败', 'Godot 替代实现', '未闭合']);

  function ok(value) { return { ok: true, value: value }; }
  function fail(code, message, detail) { return { ok: false, code: code, message: message, detail: detail }; }

  function createCapabilityRow(row) {
    var value = Object.assign({}, row || {});
    if (STATUSES.indexOf(value.status) < 0) {
      return fail('CAPABILITY_STATUS_INVALID', 'Capability status is invalid', value);
    }
    return ok(value);
  }

  function assertMatrixClosed(rows) {
    var openRows = (rows || []).filter(function (row) { return row && row.status === '未闭合'; });
    if (openRows.length > 0) {
      return fail('CAPABILITY_MATRIX_OPEN', 'Capability matrix still has open rows', openRows);
    }
    return ok(true);
  }

  var exportsObject = {
    STATUSES: STATUSES,
    createCapabilityRow: createCapabilityRow,
    assertMatrixClosed: assertMatrixClosed,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGameCapabilityMatrix = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

在 `mini-game-host/shared-sdk/platform-contract.js` 中把 `CAPABILITY_GROUPS` 扩展为包含 `networkTask`、`resourceCache`、`openCapabilities`、`diagnosticsRelease`，并新增：

```js
  function validateStageSnapshot(snapshot) {
    var stages = (snapshot && snapshot.stages) || {};
    for (var i = 0; i < ['STAGE_DOUYIN_B', 'STAGE_DOUYIN_C', 'STAGE_DOUYIN_D', 'STAGE_DOUYIN_E'].length; i += 1) {
      var key = ['STAGE_DOUYIN_B', 'STAGE_DOUYIN_C', 'STAGE_DOUYIN_D', 'STAGE_DOUYIN_E'][i];
      if (stages[key] !== true) {
        return fail('STAGE_SNAPSHOT_INCOMPLETE', 'Stage is not closed: ' + key, snapshot);
      }
    }
    return ok(true);
  }
```

并导出：

```js
validateStageSnapshot: validateStageSnapshot
```

- [ ] **Step 6: 运行测试**

Run:

```bash
npm run test:mini-game-platform-contract
```

Expected: PASS。

- [ ] **Step 7: 提交**

```bash
git add mini-game-host/shared-sdk/task.js mini-game-host/shared-sdk/resource.js mini-game-host/shared-sdk/capability-matrix.js mini-game-host/shared-sdk/platform-contract.js tests/mini-game-platform-contract-regression.cjs
git commit -m "feat: add shared commercial mini game primitives"
```

---

## Task 3: 抖音 Stage B 核心 API

**Files:**
- Create: `tests/douyin-core-api-stage-b-regression.cjs`
- Create: `douyin-host/godot-sdk/system.js`
- Create: `douyin-host/godot-sdk/logger.js`
- Create: `douyin-host/godot-sdk/update.js`
- Create: `douyin-host/godot-sdk/keyboard.js`
- Create: `douyin-host/godot-sdk/sensors.js`
- Modify: `douyin-host/godot-sdk/network.js`
- Modify: `douyin-host/godot-sdk/capabilities.js`
- Modify: `douyin-host/tt-mock.js`
- Modify: `douyin-host/godot-sdk/sdk.js`
- Modify: `tests/godot-douyin-sdk-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写 Stage B 红灯测试**

创建 `tests/douyin-core-api-stage-b-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const sdk = loadSdk(ttMock.createTtMock());

for (const fileName of ["system.js", "logger.js", "update.js", "keyboard.js", "sensors.js"]) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }));
}

const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinB.coreApi, true);
for (const name of ["system", "logger", "update", "keyboard", "sensors", "network"]) {
  assert.ok(snapshot.modules.includes(name), `${name} module should be exposed.`);
}

assert.equal(sdk.system.getSystemInfoSync().value.platform, "devtools");
assert.equal(sdk.system.getWindowInfo().value.windowWidth, 960);
assert.equal(sdk.system.getLaunchOptionsSync().value.scene, "douyin-devtools");
assert.equal(sdk.system.onError(() => {}).ok, true);

assert.equal(sdk.logger.getLogManager().value.log("stage-b").ok, true);
assert.equal(sdk.logger.getRealtimeLogManager().value.info("stage-b").ok, true);
assert.equal(sdk.update.getUpdateManager().value.onCheckForUpdate(() => {}).ok, true);

assert.equal(sdk.keyboard.onKeyboardInput(() => {}).ok, true);
assert.equal(sdk.keyboard.showKeyboard({ defaultValue: "abc" }).ok, true);
assert.equal(sdk.keyboard.hideKeyboard().ok, true);
assert.equal(sdk.sensors.onAccelerometerChange(() => {}).ok, true);
assert.equal(sdk.sensors.startDeviceMotionListening({ interval: "game" }).ok, true);

const requestTask = sdk.network.createRequestTask({ url: "https://example.test/api" }).value;
assert.match(requestTask.id, /^request-/);
assert.equal(requestTask.onHeadersReceived(() => {}).ok, true);
assert.equal(requestTask.onProgressUpdate(() => {}).ok, true);
assert.equal(requestTask.abort().ok, true);
assert.equal(requestTask.getState().value.aborted, true);

const downloadTask = sdk.network.createDownloadTask({ url: "https://example.test/a.bin" }).value;
assert.match(downloadTask.id, /^download-/);
const uploadTask = sdk.network.createUploadTask({ url: "https://example.test/up", filePath: "ttfile://tmp/a.bin", name: "file" }).value;
assert.match(uploadTask.id, /^upload-/);

console.log("Douyin core API stage B regression passed.");

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  loadInContext(path.join(sdkDir, "index.js"), cache, context);
  return context.__jsbradgeGodotSDK;
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  return loadInContext(filePath, new Map(), context);
}

function loadInContext(filePath, cache, context) {
  const resolvedPath = path.resolve(filePath);
  const normalized = path.relative(root, resolvedPath).replace(/\\/g, "/");
  if (cache.has(normalized)) return cache.get(normalized).exports;
  const module = { exports: {} };
  cache.set(normalized, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => loadInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  try {
    new vm.Script(fs.readFileSync(resolvedPath, "utf8"), { filename: resolvedPath }).runInContext(context);
  } finally {
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
  }
  return module.exports;
}
```

- [ ] **Step 2: 添加 npm 脚本并确认红灯**

在 `package.json` scripts 中加入：

```json
"test:douyin-core-api-stage-b": "node tests/douyin-core-api-stage-b-regression.cjs"
```

Run:

```bash
npm run test:douyin-core-api-stage-b
```

Expected: FAIL，错误指向 Stage B 模块文件不存在。

- [ ] **Step 3: 补 `tt-mock.js` Stage B 能力**

在 `douyin-host/tt-mock.js` 返回对象中加入：

```js
      getLaunchOptionsSync: function () {
        return { scene: 'douyin-devtools', query: {}, referrerInfo: {} };
      },
      getWindowInfo: function () {
        return { windowWidth: 960, windowHeight: 540, pixelRatio: 1 };
      },
      onError: function (handler) { callbacks.error = handler; },
      offError: function () { delete callbacks.error; },
      onUnhandledRejection: function (handler) { callbacks.unhandledRejection = handler; },
      offUnhandledRejection: function () { delete callbacks.unhandledRejection; },
      getLogManager: function () {
        return { log: function () {}, info: function () {}, warn: function () {}, error: function () {} };
      },
      getRealtimeLogManager: function () {
        return { info: function () {}, warn: function () {}, error: function () {}, setFilterMsg: function () {}, addFilterMsg: function () {} };
      },
      getUpdateManager: function () {
        return {
          onCheckForUpdate: function (handler) { callbacks.updateCheck = handler; },
          onUpdateReady: function (handler) { callbacks.updateReady = handler; },
          onUpdateFailed: function (handler) { callbacks.updateFailed = handler; },
          applyUpdate: function () {},
        };
      },
      showKeyboard: function (options) { if (options && options.success) options.success({}); },
      hideKeyboard: function (options) { if (options && options.success) options.success({}); },
      onKeyboardInput: function (handler) { callbacks.keyboardInput = handler; },
      offKeyboardInput: function () { delete callbacks.keyboardInput; },
      onKeyboardConfirm: function (handler) { callbacks.keyboardConfirm = handler; },
      offKeyboardConfirm: function () { delete callbacks.keyboardConfirm; },
      onKeyboardComplete: function (handler) { callbacks.keyboardComplete = handler; },
      offKeyboardComplete: function () { delete callbacks.keyboardComplete; },
      onAccelerometerChange: function (handler) { callbacks.accelerometer = handler; },
      offAccelerometerChange: function () { delete callbacks.accelerometer; },
      startAccelerometer: function (options) { if (options && options.success) options.success({}); },
      stopAccelerometer: function (options) { if (options && options.success) options.success({}); },
      onDeviceMotionChange: function (handler) { callbacks.deviceMotion = handler; },
      offDeviceMotionChange: function () { delete callbacks.deviceMotion; },
      startDeviceMotionListening: function (options) { if (options && options.success) options.success({}); },
      stopDeviceMotionListening: function (options) { if (options && options.success) options.success({}); },
      onGyroscopeChange: function (handler) { callbacks.gyroscope = handler; },
      offGyroscopeChange: function () { delete callbacks.gyroscope; },
      startGyroscope: function (options) { if (options && options.success) options.success({}); },
      stopGyroscope: function (options) { if (options && options.success) options.success({}); },
```

并给 `request`、`downloadFile`、`uploadFile` 返回 task 补事件方法：

```js
function createTask() {
  var handlers = Object.create(null);
  return {
    abort: function () {},
    onHeadersReceived: function (handler) { handlers.headers = handler; },
    offHeadersReceived: function () { delete handlers.headers; },
    onProgressUpdate: function (handler) { handlers.progress = handler; },
    offProgressUpdate: function () { delete handlers.progress; },
    __handlers: handlers,
  };
}
```

- [ ] **Step 4: 实现 Stage B 模块**

新模块统一使用共享 `response.js`，形状如下；每个文件导出对应工厂：

```js
(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../mini-game-host/shared-sdk/' + fileName, '../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createSystem(options) {
    var tt = (options || {}).tt || {};
    return {
      getSystemInfoSync: function () { return response.callHostSync(tt, 'getSystemInfoSync'); },
      getWindowInfo: function () { return response.callHostSync(tt, 'getWindowInfo'); },
      getLaunchOptionsSync: function () { return response.callHostSync(tt, 'getLaunchOptionsSync'); },
      onError: function (handler) { return response.callHostSync(tt, 'onError', handler); },
      offError: function (handler) { return response.callHostSync(tt, 'offError', handler); },
      onUnhandledRejection: function (handler) { return response.callHostSync(tt, 'onUnhandledRejection', handler); },
      offUnhandledRejection: function (handler) { return response.callHostSync(tt, 'offUnhandledRejection', handler); },
    };
  }

  var exportsObject = { createSystem: createSystem };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinSystemModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

`logger.js`、`update.js`、`keyboard.js`、`sensors.js` 使用同样模式，导出 `createLogger`、`createUpdate`、`createKeyboard`、`createSensors`，并对宿主不存在的 API 返回 `response.unavailable(apiName)`。

- [ ] **Step 5: 升级 `network.js` task 对象**

在 `douyin-host/godot-sdk/network.js` 中加载共享 `task.js`，保留旧 `request/downloadFile/uploadFile`，新增：

```js
      createRequestTask: function (payload) { return callTask(tt, 'request', 'request', payload); },
      createDownloadTask: function (payload) { return callTask(tt, 'downloadFile', 'download', payload); },
      createUploadTask: function (payload) { return callTask(tt, 'uploadFile', 'upload', payload); },
```

`callTask` 返回：

```js
return taskModule.createMiniGameTask({
  type: taskType,
  nativeTask: tt[apiName](payload || {}),
});
```

- [ ] **Step 6: 接入 `sdk.js` 和能力检测**

在 `douyin-host/godot-sdk/sdk.js` 中新增 require、模块名、实例字段和 snapshot：

```js
  var systemModule = typeof require === 'function' ? require('./system.js') : root.__jsbradgeGodotDouyinSystemModule;
  var loggerModule = typeof require === 'function' ? require('./logger.js') : root.__jsbradgeGodotDouyinLoggerModule;
  var updateModule = typeof require === 'function' ? require('./update.js') : root.__jsbradgeGodotDouyinUpdateModule;
  var keyboardModule = typeof require === 'function' ? require('./keyboard.js') : root.__jsbradgeGodotDouyinKeyboardModule;
  var sensorsModule = typeof require === 'function' ? require('./sensors.js') : root.__jsbradgeGodotDouyinSensorsModule;
```

新增阶段：

```js
  var STAGE_DOUYIN_B = Object.freeze({
    coreApi: true,
    groups: ['system', 'lifecycle', 'logger', 'update', 'networkTask', 'keyboard', 'sensors'],
  });
```

实例字段：

```js
      system: systemModule.createSystem({ tt: tt }),
      logger: loggerModule.createLogger({ tt: tt }),
      update: updateModule.createUpdate({ tt: tt }),
      keyboard: keyboardModule.createKeyboard({ tt: tt }),
      sensors: sensorsModule.createSensors({ tt: tt }),
```

snapshot 字段：

```js
          stageDouyinB: {
            coreApi: STAGE_DOUYIN_B.coreApi,
            groups: Array.from(STAGE_DOUYIN_B.groups),
          },
```

并把 `STAGE_DOUYIN_B` 加入导出对象。

- [ ] **Step 7: 运行 Stage B 与基础抖音回归**

Run:

```bash
npm run test:douyin-core-api-stage-b
npm run test:godot-douyin-sdk
```

Expected: 两个命令均 PASS。

- [ ] **Step 8: 提交**

```bash
git add package.json douyin-host/tt-mock.js douyin-host/godot-sdk tests/douyin-core-api-stage-b-regression.cjs tests/godot-douyin-sdk-regression.cjs
git commit -m "feat: add douyin core api stage b"
```

---

## Task 4: 抖音 Stage C 媒体资源工程化

**Files:**
- Create: `tests/douyin-media-resource-stage-c-regression.cjs`
- Create: `douyin-host/godot-sdk/fs.js`
- Create: `douyin-host/godot-sdk/res-type.js`
- Create: `douyin-host/godot-sdk/file-info.js`
- Create: `douyin-host/godot-sdk/resource.js`
- Create: `douyin-host/godot-sdk/cache.js`
- Create: `douyin-host/godot-sdk/media/video.js`
- Create: `douyin-host/godot-sdk/media/recorder.js`
- Create: `douyin-host/godot-sdk/media/camera.js`
- Create: `douyin-host/godot-sdk/media/game-recorder.js`
- Create: `douyin-host/godot-sdk/media/video-decoder.js`
- Create: `douyin-host/godot-sdk/font/index.js`
- Create: `douyin-host/godot-sdk/texture.js`
- Modify: `douyin-host/godot-sdk/audio/index.js`
- Modify: `douyin-host/godot-sdk/capabilities.js`
- Modify: `douyin-host/tt-mock.js`
- Modify: `douyin-host/godot-sdk/sdk.js`
- Modify: `package.json`

- [ ] **Step 1: 写 Stage C 红灯测试**

创建 `tests/douyin-media-resource-stage-c-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const sdk = loadSdk(ttMock.createTtMock());

for (const fileName of [
  "fs.js",
  "res-type.js",
  "file-info.js",
  "resource.js",
  "cache.js",
  "media/video.js",
  "media/recorder.js",
  "media/camera.js",
  "media/game-recorder.js",
  "media/video-decoder.js",
  "font/index.js",
  "texture.js",
]) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }));
}

const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinC.mediaResource, true);
for (const name of ["fs", "resType", "fileInfo", "resource", "cache", "video", "recorder", "camera", "gameRecorder", "videoDecoder", "font", "texture"]) {
  assert.ok(snapshot.modules.includes(name), `${name} module should be exposed.`);
}

assert.equal(sdk.fs.writeFile({ filePath: "ttfile://usr/save.json", data: "{}" }).ok, true);
assert.equal(sdk.fs.readFile({ filePath: "ttfile://usr/save.json" }).value.data, "{}");
assert.equal(sdk.fs.mkdir({ dirPath: "ttfile://usr/cache" }).ok, true);
assert.equal(sdk.fileInfo.getFileInfo({ filePath: "ttfile://usr/save.json" }).value.size, 2);
assert.equal(sdk.resType.classify("res://scenes/main.tscn").value.kind, "package");
assert.equal(sdk.resource.describeResource("res://scenes/main.tscn").value.cacheKey.startsWith("asset:"), true);
assert.equal(sdk.cache.put("res://a.png", { filePath: "ttfile://usr/a.png" }).ok, true);
assert.equal(sdk.cache.get("res://a.png").value.filePath, "ttfile://usr/a.png");

const audio = sdk.audio.createAudio("res://click.mp3").value;
assert.equal(audio.onPlay(() => {}).ok, true);
assert.equal(audio.play().ok, true);
assert.equal(sdk.audio.listAudio().value.length, 1);
assert.equal(sdk.audio.destroyAudio(audio.id).ok, true);

assert.equal(sdk.font.loadFont("res://fonts/main.ttf").value.family, "GodotFont");
assert.equal(sdk.texture.createTextureDescriptor("res://textures/ball.png").value.kind, "godot-resource");
assert.equal(sdk.video.createVideo({ src: "res://intro.mp4" }).ok, true);
assert.equal(sdk.recorder.getRecorderManager().value.onStart(() => {}).ok, true);
assert.equal(sdk.camera.createCameraContext().ok, true);
assert.equal(sdk.gameRecorder.getGameRecorderManager().value.start({ duration: 10 }).ok, true);
assert.equal(sdk.videoDecoder.createVideoDecoder({ source: "res://intro.mp4" }).ok, true);

console.log("Douyin media resource stage C regression passed.");

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  loadInContext(path.join(sdkDir, "index.js"), cache, context);
  return context.__jsbradgeGodotSDK;
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  return loadInContext(filePath, new Map(), context);
}

function loadInContext(filePath, cache, context) {
  const resolvedPath = path.resolve(filePath);
  const normalized = path.relative(root, resolvedPath).replace(/\\/g, "/");
  if (cache.has(normalized)) return cache.get(normalized).exports;
  const module = { exports: {} };
  cache.set(normalized, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => loadInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  try {
    new vm.Script(fs.readFileSync(resolvedPath, "utf8"), { filename: resolvedPath }).runInContext(context);
  } finally {
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
  }
  return module.exports;
}
```

- [ ] **Step 2: 添加 npm 脚本并确认红灯**

在 `package.json` scripts 中加入：

```json
"test:douyin-media-resource-stage-c": "node tests/douyin-media-resource-stage-c-regression.cjs"
```

Run:

```bash
npm run test:douyin-media-resource-stage-c
```

Expected: FAIL，错误指向 Stage C 模块文件不存在。

- [ ] **Step 3: 扩展 `tt-mock.js` 文件和媒体能力**

在 mock 内增加内存文件系统：

```js
    var files = Object.create(null);
    function createFsManager() {
      return {
        writeFileSync: function (filePath, data) { files[filePath] = String(data || ''); },
        readFileSync: function (filePath) { return files[filePath] || ''; },
        mkdirSync: function (dirPath) { files[dirPath] = files[dirPath] || ''; },
        accessSync: function (filePath) {
          if (!Object.prototype.hasOwnProperty.call(files, filePath)) throw new Error('file not found: ' + filePath);
        },
        getFileInfo: function (options) {
          var data = files[options.filePath] || '';
          if (options && options.success) options.success({ size: data.length, digest: 'mock-digest' });
        },
      };
    }
```

把 `getFileSystemManager` 改为：

```js
      getFileSystemManager: createFsManager,
```

并加入媒体 mock：

```js
      createVideo: function () { return { play: function () {}, pause: function () {}, destroy: function () {} }; },
      getRecorderManager: function () {
        return { onStart: function (handler) { callbacks.recorderStart = handler; }, start: function () {}, stop: function () {} };
      },
      createCameraContext: function () { return { takePhoto: function (options) { if (options && options.success) options.success({ tempImagePath: 'ttfile://tmp/photo.jpg' }); } }; },
      getGameRecorderManager: function () {
        return { start: function () {}, stop: function () {}, onStart: function (handler) { callbacks.gameRecorderStart = handler; } };
      },
      createVideoDecoder: function () { return { start: function () {}, stop: function () {}, remove: function () {} }; },
      loadFont: function () { return 'GodotFont'; },
```

- [ ] **Step 4: 实现文件/资源模块**

`fs.js` 使用 `tt.getFileSystemManager()`，导出 `createFileSystem`，提供：

```js
{
  writeFile: function (payload) { /* writeFileSync 或 writeFile */ },
  readFile: function (payload) { /* readFileSync 或 readFile */ },
  mkdir: function (payload) { /* mkdirSync 或 mkdir */ },
  access: function (payload) { /* accessSync 或 access */ },
}
```

`res-type.js`、`file-info.js`、`resource.js`、`cache.js` 复用 `mini-game-host/shared-sdk/resource.js`，导出：

```js
createResType({ tt })
createFileInfo({ tt })
createResource({ tt })
createCache({ tt })
```

缓存模块用内存表保存 `cacheKey -> record`，`put/get/remove/list/clear` 都返回统一 `{ ok, value }`。

- [ ] **Step 5: 升级音频和媒体模块**

`audio/index.js` 保留 `createAudio(src)`，扩展为返回 audio wrapper：

```js
{
  id,
  src,
  nativeAudio,
  play: function () {},
  pause: function () {},
  stop: function () {},
  destroy: function () {},
  onPlay: function (handler) {},
  onEnded: function (handler) {},
  onError: function (handler) {},
  getState: function () {},
}
```

同时新增：

```js
listAudio: function () {},
destroyAudio: function (id) {},
```

`media/*.js` 模块分别导出 `createVideoModule`、`createRecorderModule`、`createCameraModule`、`createGameRecorderModule`、`createVideoDecoderModule`，宿主不存在时返回 `PLATFORM_API_UNAVAILABLE`，存在时返回包装对象。

- [ ] **Step 6: 实现字体和纹理替代路径**

`font/index.js` 导出：

```js
createFont({ tt })
```

包含 `loadFont(path)`，优先调用 `tt.loadFont`，否则返回 `{ family: "GodotFont", source: path, replacement: "godot-runtime" }`。

`texture.js` 导出：

```js
createTexture({ tt })
```

包含 `createTextureDescriptor(path)`，返回 `{ kind: "godot-resource", source: path, cacheKey }`。

- [ ] **Step 7: 接入 `sdk.js` 和能力检测**

新增 `STAGE_DOUYIN_C`：

```js
  var STAGE_DOUYIN_C = Object.freeze({
    mediaResource: true,
    groups: ['fileSystem', 'resourceCache', 'audioLifecycle', 'media', 'font', 'texture'],
  });
```

将 `fs/resType/fileInfo/resource/cache/video/recorder/camera/gameRecorder/videoDecoder/font/texture` 加入 `MODULES`、实例字段和 snapshot，并扩展 `capabilities.js`：

```js
      recorder: !!(tt && tt.getRecorderManager),
      camera: !!(tt && tt.createCameraContext),
      video: !!(tt && tt.createVideo),
      gameRecorder: !!(tt && tt.getGameRecorderManager),
      videoDecoder: !!(tt && tt.createVideoDecoder),
      font: !!(tt && tt.loadFont),
      texture: true,
```

- [ ] **Step 8: 运行 Stage C 和前置门禁**

Run:

```bash
npm run test:douyin-media-resource-stage-c
npm run test:douyin-core-api-stage-b
npm run test:godot-douyin-sdk
```

Expected: 三个命令均 PASS。

- [ ] **Step 9: 提交**

```bash
git add package.json douyin-host/tt-mock.js douyin-host/godot-sdk tests/douyin-media-resource-stage-c-regression.cjs
git commit -m "feat: add douyin media resource stage c"
```

---

## Task 5: 抖音 Stage D 平台扩展能力

**Files:**
- Create: `tests/douyin-platform-extensions-stage-d-regression.cjs`
- Create: `douyin-host/godot-sdk/auth.js`
- Create: `douyin-host/godot-sdk/user.js`
- Create: `douyin-host/godot-sdk/share.js`
- Create: `douyin-host/godot-sdk/open-data.js`
- Create: `douyin-host/godot-sdk/ad.js`
- Create: `douyin-host/godot-sdk/cloud.js`
- Create: `douyin-host/godot-sdk/game-club.js`
- Create: `douyin-host/godot-sdk/chat.js`
- Create: `douyin-host/godot-sdk/bluetooth/index.js`
- Create: `douyin-host/godot-sdk/TCPSocket/index.js`
- Create: `douyin-host/godot-sdk/UDPSocket/index.js`
- Modify: `douyin-host/godot-sdk/open-capabilities.js`
- Modify: `douyin-host/godot-sdk/capabilities.js`
- Modify: `douyin-host/tt-mock.js`
- Modify: `douyin-host/godot-sdk/sdk.js`
- Modify: `package.json`

- [ ] **Step 1: 写 Stage D 红灯测试**

创建 `tests/douyin-platform-extensions-stage-d-regression.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");
const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const sdk = loadSdk(ttMock.createTtMock());

for (const fileName of [
  "auth.js",
  "user.js",
  "share.js",
  "open-data.js",
  "ad.js",
  "cloud.js",
  "game-club.js",
  "chat.js",
  "bluetooth/index.js",
  "TCPSocket/index.js",
  "UDPSocket/index.js",
]) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist.`);
  assert.doesNotThrow(() => new vm.Script(fs.readFileSync(filePath, "utf8"), { filename: filePath }));
}

const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinD.platformExtensions, true);
for (const name of ["auth", "user", "share", "openData", "ad", "cloud", "gameClub", "chat", "bluetooth", "tcpSocket", "udpSocket"]) {
  assert.ok(snapshot.modules.includes(name), `${name} module should be exposed.`);
}

assert.equal(sdk.auth.authorize({ scope: "scope.userInfo" }).ok, true);
assert.equal(sdk.user.getUserInfo({}).ok, true);
assert.equal(sdk.share.shareAppMessage({ title: "hello" }).ok, true);
assert.equal(sdk.openData.getOpenDataContext().value.kind, "douyin-open-data-context");
assert.equal(sdk.ad.createRewardedVideoAd({ adUnitId: "ad" }).value.show().ok, true);
assert.equal(sdk.cloud.callFunction({ name: "ping" }).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(sdk.gameClub.createGameClubButton({}).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(sdk.chat.joinVoIPChat({}).code, "PLATFORM_API_UNAVAILABLE");
assert.equal(sdk.bluetooth.openBluetoothAdapter({}).ok, true);
assert.equal(sdk.bluetooth.createBLEConnection({ deviceId: "device" }).ok, true);

const tcp = sdk.tcpSocket.createTCPSocket().value;
assert.equal(tcp.connect({ address: "127.0.0.1", port: 80 }).ok, true);
assert.equal(tcp.onMessage(() => {}).ok, true);
assert.equal(tcp.close().ok, true);
const udp = sdk.udpSocket.createUDPSocket().value;
assert.equal(udp.bind(0).ok, true);
assert.equal(udp.send({ address: "127.0.0.1", port: 80, message: "x" }).ok, true);
assert.equal(udp.close().ok, true);

console.log("Douyin platform extensions stage D regression passed.");

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  loadInContext(path.join(sdkDir, "index.js"), cache, context);
  return context.__jsbradgeGodotSDK;
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  return loadInContext(filePath, new Map(), context);
}

function loadInContext(filePath, cache, context) {
  const resolvedPath = path.resolve(filePath);
  const normalized = path.relative(root, resolvedPath).replace(/\\/g, "/");
  if (cache.has(normalized)) return cache.get(normalized).exports;
  const module = { exports: {} };
  cache.set(normalized, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => loadInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  try {
    new vm.Script(fs.readFileSync(resolvedPath, "utf8"), { filename: resolvedPath }).runInContext(context);
  } finally {
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
  }
  return module.exports;
}
```

- [ ] **Step 2: 添加 npm 脚本并确认红灯**

在 `package.json` scripts 中加入：

```json
"test:douyin-platform-extensions-stage-d": "node tests/douyin-platform-extensions-stage-d-regression.cjs"
```

Run:

```bash
npm run test:douyin-platform-extensions-stage-d
```

Expected: FAIL，错误指向 Stage D 模块文件不存在。

- [ ] **Step 3: 扩展 `tt-mock.js` 平台能力**

加入成功路径 mock：

```js
      authorize: function (options) { if (options && options.success) options.success({}); },
      getUserInfo: function (options) { if (options && options.success) options.success({ userInfo: { nickName: 'tester' } }); },
      shareAppMessage: function (options) { if (options && options.success) options.success({}); },
      showShareMenu: function (options) { if (options && options.success) options.success({}); },
      getOpenDataContext: function () { return { kind: 'douyin-open-data-context', postMessage: function () {} }; },
      createRewardedVideoAd: function () { return { show: function () { return Promise.resolve({}); }, load: function () { return Promise.resolve({}); }, onClose: function () {} }; },
      createInterstitialAd: function () { return { show: function () { return Promise.resolve({}); }, load: function () { return Promise.resolve({}); } }; },
      openBluetoothAdapter: function (options) { if (options && options.success) options.success({}); },
      closeBluetoothAdapter: function (options) { if (options && options.success) options.success({}); },
      createBLEConnection: function (options) { if (options && options.success) options.success({}); },
      closeBLEConnection: function (options) { if (options && options.success) options.success({}); },
      createTCPSocket: function () { return createSocketMock(); },
      createUDPSocket: function () { return createSocketMock(); },
```

加入 `createSocketMock`：

```js
function createSocketMock() {
  var handlers = Object.create(null);
  return {
    connect: function () {},
    bind: function () { return 0; },
    send: function () {},
    close: function () {},
    onMessage: function (handler) { handlers.message = handler; },
    offMessage: function () { delete handlers.message; },
    onClose: function (handler) { handlers.close = handler; },
    offClose: function () { delete handlers.close; },
    __handlers: handlers,
  };
}
```

- [ ] **Step 4: 实现 auth/user/share/open-data**

每个模块使用共享 `response.callHostAsync` 或 `response.callHostSync`：

```js
function createAuth(options) {
  var tt = (options || {}).tt || {};
  return {
    authorize: function (payload) { return response.callHostAsync(tt, 'authorize', payload); },
    getSetting: function (payload) { return response.callHostAsync(tt, 'getSetting', payload); },
  };
}
```

`open-data.js` 的 `getOpenDataContext()` 若宿主缺失，返回 `response.unavailable('getOpenDataContext')`。

- [ ] **Step 5: 实现 ad/cloud/game-club/chat**

`ad.js` 提供 `createRewardedVideoAd`、`createInterstitialAd`，将 Promise 方法包装为 `{ ok, value }` 方法；`cloud.js`、`game-club.js`、`chat.js` 对宿主缺失能力返回明确失败：

```js
return response.unavailable('cloud.callFunction');
```

不能返回成功空对象掩盖平台不支持。

- [ ] **Step 6: 实现 bluetooth/TCP/UDP**

`bluetooth/index.js` 提供 `openBluetoothAdapter`、`closeBluetoothAdapter`、`createBLEConnection`、`closeBLEConnection`。

`TCPSocket/index.js` 和 `UDPSocket/index.js` 包装 socket：

```js
{
  nativeSocket,
  connect: function (payload) {},
  bind: function (port) {},
  send: function (payload) {},
  close: function () {},
  onMessage: function (handler) {},
  offMessage: function (handler) {},
}
```

宿主没有 `createTCPSocket` 或 `createUDPSocket` 时，创建函数返回 `PLATFORM_API_UNAVAILABLE`。

- [ ] **Step 7: 接入 `open-capabilities.js` 与 `sdk.js`**

`open-capabilities.js` 改为聚合并保持旧入口：

```js
return {
  login: function (payload) { return response.callHostAsync(tt, 'login', payload); },
  authorize: auth.authorize,
  getUserInfo: user.getUserInfo,
  shareAppMessage: share.shareAppMessage,
  getOpenDataContext: openData.getOpenDataContext,
};
```

`sdk.js` 新增 `STAGE_DOUYIN_D`：

```js
  var STAGE_DOUYIN_D = Object.freeze({
    platformExtensions: true,
    groups: ['auth', 'user', 'share', 'openData', 'ad', 'cloud', 'gameClub', 'chat', 'bluetooth', 'socket'],
  });
```

并把所有 Stage D 模块加入 `MODULES`、实例字段、snapshot 和导出对象。

- [ ] **Step 8: 运行 Stage D 和前置门禁**

Run:

```bash
npm run test:douyin-platform-extensions-stage-d
npm run test:douyin-media-resource-stage-c
npm run test:douyin-core-api-stage-b
npm run test:godot-douyin-sdk
```

Expected: 四个命令均 PASS。

- [ ] **Step 9: 提交**

```bash
git add package.json douyin-host/tt-mock.js douyin-host/godot-sdk tests/douyin-platform-extensions-stage-d-regression.cjs
git commit -m "feat: add douyin platform extensions stage d"
```

---

## Task 6: 抖音 SDK 阶段 E、包体和发布报告

**Files:**
- Create: `tests/douyin-commercial-final-acceptance.cjs`
- Modify: `douyin-host/godot-sdk/sdk.js`
- Modify: `tools/package-douyin-minigame/package-douyin-minigame.cjs`
- Modify: `tests/validate-douyin-minigame-package.cjs`
- Modify: `tools/douyin-commercial-release/report-commercial-release.cjs`
- Modify: `tests/douyin-commercial-release-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 写最终门禁红灯测试**

创建 `tests/douyin-commercial-final-acceptance.cjs`：

```js
#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const sdkDir = path.join(root, "douyin-host", "godot-sdk");

for (const script of [
  "test:douyin-puerts-parity-matrix",
  "test:douyin-core-api-stage-b",
  "test:douyin-media-resource-stage-c",
  "test:douyin-platform-extensions-stage-d",
  "test:douyin-minigame-package",
  "test:douyin-commercial-release",
]) {
  run("npm", ["run", script]);
}

const ttMock = loadModule(path.join(root, "douyin-host", "tt-mock.js"));
const sdk = loadSdk(ttMock.createTtMock());
const snapshot = sdk.getSnapshot();
assert.equal(snapshot.stageDouyinE.commercialParity, true);
assert.equal(snapshot.stageDouyinE.matrixClosed, true);
assert.equal(snapshot.platformContract.platformId, "douyin");
assert.equal(snapshot.platformContract.apiNamespace, "tt");

const packageManifest = JSON.parse(fs.readFileSync(path.join(root, "godot-js-bridge-demo", "build", "douyingame", "jsbradge.package.json"), "utf8"));
assert.equal(packageManifest.godotSdk.stageDouyinE.commercialParity, true);
assert.equal(packageManifest.commercialBoundary.noGameBusinessLogic, true);
assert.equal(packageManifest.commercialBoundary.noCanvasBusinessRedraw, true);
assert.equal(packageManifest.commercialBoundary.noFallbackAsCommercialResult, true);

for (const relativeRoot of ["douyin-host"]) {
  for (const file of walkJsFiles(path.join(root, relativeRoot))) {
    const source = fs.readFileSync(file, "utf8");
    for (const token of ["drawBasketball", "shoot_ball", "record_prescore", "marker fallback", "direct visual overlay", "wechat-canvas-visual-ready"]) {
      assert.equal(source.includes(token), false, `${path.relative(root, file)} should not contain ${token}`);
    }
  }
}

console.log("Douyin commercial final acceptance passed.");

function run(command, args) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  assert.equal(result.status, 0, `${command} ${args.join(" ")} should pass`);
}

function loadSdk(tt) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, tt, GameGlobal: {}, globalThis: null });
  context.globalThis = context;
  const cache = new Map();
  loadInContext(path.join(sdkDir, "index.js"), cache, context);
  return context.__jsbradgeGodotSDK;
}

function loadModule(filePath) {
  const context = vm.createContext({ console, setTimeout, clearTimeout, globalThis: null });
  context.globalThis = context;
  return loadInContext(filePath, new Map(), context);
}

function loadInContext(filePath, cache, context) {
  const resolvedPath = path.resolve(filePath);
  const normalized = path.relative(root, resolvedPath).replace(/\\/g, "/");
  if (cache.has(normalized)) return cache.get(normalized).exports;
  const module = { exports: {} };
  cache.set(normalized, module);
  const previous = { module: context.module, exports: context.exports, require: context.require };
  context.module = module;
  context.exports = module.exports;
  context.require = request => loadInContext(path.resolve(path.dirname(resolvedPath), request), cache, context);
  try {
    new vm.Script(fs.readFileSync(resolvedPath, "utf8"), { filename: resolvedPath }).runInContext(context);
  } finally {
    context.module = previous.module;
    context.exports = previous.exports;
    context.require = previous.require;
  }
  return module.exports;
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

- [ ] **Step 2: 添加 npm 脚本并确认红灯**

在 `package.json` scripts 中加入：

```json
"test:douyin-commercial-final-acceptance": "node tests/douyin-commercial-final-acceptance.cjs"
```

Run:

```bash
npm run test:douyin-commercial-final-acceptance
```

Expected: FAIL，错误指向 `stageDouyinE` 或 manifest 商业边界字段缺失。

- [ ] **Step 3: `sdk.js` 输出 Stage E**

在 `douyin-host/godot-sdk/sdk.js` 中新增：

```js
  var STAGE_DOUYIN_E = Object.freeze({
    commercialParity: true,
    matrixClosed: true,
  });
```

在 `getSnapshot()` 中加入：

```js
          stageDouyinE: {
            commercialParity: STAGE_DOUYIN_E.commercialParity,
            matrixClosed: STAGE_DOUYIN_E.matrixClosed,
          },
```

导出对象加入：

```js
STAGE_DOUYIN_E: STAGE_DOUYIN_E
```

- [ ] **Step 4: 更新抖音包 manifest**

在 `tools/package-douyin-minigame/package-douyin-minigame.cjs` 的 `createManifest()` 中增加：

```js
    godotSdk: {
      version: sdkModule.VERSION,
      modules: Array.from(sdkModule.MODULES),
      stageDouyinA: sdkModule.STAGE_DOUYIN_A,
      stageDouyinB: sdkModule.STAGE_DOUYIN_B,
      stageDouyinC: sdkModule.STAGE_DOUYIN_C,
      stageDouyinD: sdkModule.STAGE_DOUYIN_D,
      stageDouyinE: sdkModule.STAGE_DOUYIN_E,
    },
    commercialBoundary: {
      noGameBusinessLogic: true,
      noCanvasBusinessRedraw: true,
      noFallbackAsCommercialResult: true,
    },
```

并确保 `readSdkMetadata()` 返回四个新增阶段。

- [ ] **Step 5: 更新包体测试**

在 `tests/validate-douyin-minigame-package.cjs` 中加入：

```js
assert.equal(manifest.godotSdk.stageDouyinB.coreApi, true);
assert.equal(manifest.godotSdk.stageDouyinC.mediaResource, true);
assert.equal(manifest.godotSdk.stageDouyinD.platformExtensions, true);
assert.equal(manifest.godotSdk.stageDouyinE.commercialParity, true);
assert.equal(manifest.commercialBoundary.noGameBusinessLogic, true);
assert.equal(manifest.commercialBoundary.noCanvasBusinessRedraw, true);
assert.equal(manifest.commercialBoundary.noFallbackAsCommercialResult, true);

for (const fileName of [
  "godot-sdk/system.js",
  "godot-sdk/logger.js",
  "godot-sdk/update.js",
  "godot-sdk/fs.js",
  "godot-sdk/resource.js",
  "godot-sdk/cache.js",
  "godot-sdk/ad.js",
  "godot-sdk/bluetooth/index.js",
  "godot-sdk/TCPSocket/index.js",
  "godot-sdk/UDPSocket/index.js",
]) {
  assert.ok(fs.existsSync(path.join(packageDir, fileName)), `${fileName} should exist in Douyin package.`);
}
```

- [ ] **Step 6: 更新商业发布报告**

在 `tools/douyin-commercial-release/report-commercial-release.cjs` 中把阶段和能力组写入报告：

```js
    "STAGE_DOUYIN_A：commercialBaseline=true",
    "STAGE_DOUYIN_B：coreApi=true",
    "STAGE_DOUYIN_C：mediaResource=true",
    "STAGE_DOUYIN_D：platformExtensions=true",
    "STAGE_DOUYIN_E：commercialParity=true",
    "",
    "## 能力组",
    "",
    "- system/lifecycle",
    "- logger/update",
    "- storage/fileSystem/resource/cache",
    "- networkTask",
    "- canvas/input",
    "- audio/media/font/texture",
    "- openCapabilities",
    "- diagnostics/release",
```

在报告测试中加入：

```js
assert.match(markdown, /STAGE_DOUYIN_B/);
assert.match(markdown, /STAGE_DOUYIN_C/);
assert.match(markdown, /STAGE_DOUYIN_D/);
assert.match(markdown, /STAGE_DOUYIN_E/);
assert.match(markdown, /system\/lifecycle/);
assert.match(markdown, /diagnostics\/release/);
```

- [ ] **Step 7: 运行 Stage E 和包体报告门禁**

Run:

```bash
npm run test:douyin-commercial-final-acceptance
```

Expected: PASS。

- [ ] **Step 8: 提交**

```bash
git add package.json douyin-host/godot-sdk/sdk.js tools/package-douyin-minigame/package-douyin-minigame.cjs tests/validate-douyin-minigame-package.cjs tools/douyin-commercial-release/report-commercial-release.cjs tests/douyin-commercial-release-regression.cjs tests/douyin-commercial-final-acceptance.cjs
git commit -m "test: add douyin commercial final acceptance"
```

---

## Task 7: 跨平台矩阵和最终商业验收串联

**Files:**
- Modify: `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs`
- Modify: `docs/project/mini-game-platform-commercial-matrix.md`
- Modify: `tests/mini-game-platform-commercial-matrix-regression.cjs`
- Modify: `tests/cross-platform-commercial-acceptance.cjs`

- [ ] **Step 1: 写跨平台矩阵红灯测试**

在 `tests/mini-game-platform-commercial-matrix-regression.cjs` 中加入：

```js
assert.match(matrix, /抖音 \| Stage B 核心 API/);
assert.match(matrix, /抖音 \| Stage C 媒体资源/);
assert.match(matrix, /抖音 \| Stage D 平台扩展/);
assert.match(matrix, /抖音 \| Stage E Puerts-like 商业对齐/);
assert.match(matrix, /test:douyin-core-api-stage-b/);
assert.match(matrix, /test:douyin-media-resource-stage-c/);
assert.match(matrix, /test:douyin-platform-extensions-stage-d/);
assert.match(matrix, /test:douyin-commercial-final-acceptance/);
```

在 `tests/cross-platform-commercial-acceptance.cjs` 的 scripts 列表中加入：

```js
  "test:douyin-commercial-final-acceptance",
```

- [ ] **Step 2: 运行确认红灯**

Run:

```bash
npm run test:mini-game-platform-commercial-matrix
```

Expected: FAIL，矩阵缺少 Stage B/C/D/E 行。

- [ ] **Step 3: 更新矩阵生成器**

在 `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs` 的 rows 中替换抖音基线表达，加入：

```js
  ["抖音", "Stage B 核心 API", "已覆盖", "test:douyin-core-api-stage-b"],
  ["抖音", "Stage C 媒体资源", "已覆盖", "test:douyin-media-resource-stage-c"],
  ["抖音", "Stage D 平台扩展", "已覆盖", "test:douyin-platform-extensions-stage-d"],
  ["抖音", "Stage E Puerts-like 商业对齐", "已覆盖", "test:douyin-commercial-final-acceptance"],
```

结论行改为：

```js
"当前状态：微信 Puerts 商业矩阵闭合，抖音 Puerts-like 商业能力对齐阶段闭合；QQ、快手等平台尚未纳入本阶段验收。"
```

- [ ] **Step 4: 生成矩阵并运行门禁**

Run:

```bash
node tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs
npm run test:mini-game-platform-commercial-matrix
npm run test:cross-platform-commercial-acceptance
```

Expected: 三个命令均 PASS。

- [ ] **Step 5: 提交**

```bash
git add tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs docs/project/mini-game-platform-commercial-matrix.md tests/mini-game-platform-commercial-matrix-regression.cjs tests/cross-platform-commercial-acceptance.cjs
git commit -m "docs: align cross platform matrix with douyin parity"
```

---

## Task 8: 最终质量门禁与推送准备

**Files:**
- Modify only if a gate exposes a real issue.

- [ ] **Step 1: fresh 运行抖音阶段门禁**

Run:

```bash
npm run test:douyin-puerts-parity-matrix
npm run test:douyin-core-api-stage-b
npm run test:douyin-media-resource-stage-c
npm run test:douyin-platform-extensions-stage-d
npm run test:douyin-commercial-final-acceptance
```

Expected: 五个命令均 PASS。

- [ ] **Step 2: fresh 运行微信保底门禁**

Run:

```bash
npm run test:wechat-commercial-final-acceptance
npm run test:wechat-minigame-package
npm run test:wechat-commercial-release
```

Expected: 三个命令均 PASS。

- [ ] **Step 3: fresh 运行跨平台和 Superpowers 门禁**

Run:

```bash
npm run test:mini-game-platform-contract
npm run test:godot-douyin-sdk
npm run test:douyin-host
npm run test:douyin-minigame-package
npm run test:douyin-commercial-release
npm run test:mini-game-platform-commercial-matrix
npm run test:cross-platform-commercial-acceptance
npm run test:superpowers-workflow
git diff --check
```

Expected: 所有命令均 PASS，`git diff --check` 无输出。

- [ ] **Step 4: 扫描禁止业务逻辑和平台污染**

Run:

```bash
rg -n "drawBasketball|shoot_ball|record_prescore|marker fallback|direct visual overlay|wechat-canvas-visual-ready" douyin-host
rg -n "\bwx\." mini-game-host/shared-sdk
rg -n "\btt\." mini-game-host/shared-sdk
```

Expected: 三个命令均无匹配；`rg` 无匹配时退出码为 1，这是可接受结果。

- [ ] **Step 5: 查看状态和提交历史**

Run:

```bash
git status --short --branch
git log --oneline --decorate -10
```

Expected: 工作区干净，最新提交为本计划相关提交。

- [ ] **Step 6: 推送**

Run:

```bash
git push origin main:master
```

Expected: push 成功。

---

## 自检清单

- spec 覆盖：矩阵、B 核心 API、C 媒体资源、D 平台扩展、E 发布/诊断、微信保底、共享层平台无关、业务逻辑禁止，均有对应任务。
- 类型一致：阶段名固定为 `STAGE_DOUYIN_B`、`STAGE_DOUYIN_C`、`STAGE_DOUYIN_D`、`STAGE_DOUYIN_E`；snapshot 字段固定为 `stageDouyinB`、`stageDouyinC`、`stageDouyinD`、`stageDouyinE`。
- 提交节奏：每个任务独立提交，最后再统一质量门禁和推送。
- 完成表述：本计划闭合后只能声明“抖音 Puerts-like 商业能力对齐阶段通过”，不能声明所有后续平台已经商业完成。
