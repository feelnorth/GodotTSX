# Puerts 媒体与资源工程化阶段 C Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 补齐阶段 C 的资源、音频、字体、纹理、游戏录屏和视频解码能力，并把这些能力纳入 SDK、包 manifest、release report 和 Puerts 差距矩阵门禁。

**Architecture:** 按 Puerts 的模块职责拆分，但用 Godot/微信边界重新实现，不复制 Unity wasm memory、Unity texture pointer、Unity audio channel 等假设。新增资源元信息、资源类型、字体、纹理、游戏录屏、视频解码等独立模块，`sdk.js` 聚合能力并暴露 `stageC` 快照。

**Tech Stack:** Node.js CommonJS 回归测试、微信小游戏 `wx` API mock、现有 `wechat-host/godot-sdk` UMD 风格 SDK、中文 Superpowers 文档。

---

## 文件结构

- Create: `tests/godot-wechat-media-resource-stage-c-regression.cjs`
  阶段 C 统一回归，覆盖资源类型、file-info、cache 校验、音频对象、字体、纹理、游戏录屏、视频解码和 SDK 聚合。
- Create: `wechat-host/godot-sdk/res-type.js`
  资源路径分类和规范化。
- Create: `wechat-host/godot-sdk/file-info.js`
  文件元信息 store、cacheKey、size/sha256 校验。
- Create: `wechat-host/godot-sdk/font/index.js`
  Godot 字体门面。
- Create: `wechat-host/godot-sdk/media/game-recorder.js`
  游戏录屏对象包装。
- Create: `wechat-host/godot-sdk/media/video-decoder.js`
  视频解码对象包装。
- Create: `wechat-host/godot-sdk/texture.js`
  Godot 纹理资源替代计划和业务重绘边界。
- Modify: `wechat-host/godot-sdk/resource.js`
  接入资源类型和 file-info。
- Modify: `wechat-host/godot-sdk/cache.js`
  下载后写入 file-info 并校验 size/sha256。
- Modify: `wechat-host/godot-sdk/audio/index.js`
  升级为可管理 audio store 和 inner audio 生命周期包装。
- Modify: `wechat-host/godot-sdk/sdk.js`
  聚合阶段 C 模块，新增 `STAGE_C` 和 snapshot 字段。
- Modify: `tests/godot-wechat-sdk-regression.cjs`
  阶段 C 文件语法和禁用业务逻辑关键词扫描。
- Modify: `package.json`
  新增 `test:wechat-media-resource-stage-c`。
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
  package manifest 输出 `godotSdk.stageC`。
- Modify: `tests/validate-wechat-minigame-package.cjs`
  验证包内阶段 C SDK 文件和 manifest。
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
  release report 输出阶段 C 状态。
- Modify: `tests/wechat-commercial-release-regression.cjs`
  验证阶段 C 报告。
- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
  更新阶段 C 模块状态和证据。
- Modify: `docs/project/puerts-commercial-gap-matrix.md`
  由生成器刷新，不手改表格内容。

---

### Task 1: 写阶段 C 失败测试和 npm 入口

**Files:**
- Create: `tests/godot-wechat-media-resource-stage-c-regression.cjs`
- Modify: `package.json`

- [ ] **Step 1: 新增阶段 C 回归测试文件**

Create `tests/godot-wechat-media-resource-stage-c-regression.cjs` with this structure:

```js
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const repoRoot = path.resolve(__dirname, '..');
const sdkDir = path.join(repoRoot, 'wechat-host', 'godot-sdk');
const stageCFiles = [
  'res-type.js',
  'file-info.js',
  'font/index.js',
  'texture.js',
  'media/game-recorder.js',
  'media/video-decoder.js',
];

for (const fileName of stageCFiles) {
  const filePath = path.join(sdkDir, fileName);
  assert.ok(fs.existsSync(filePath), `${fileName} should exist`);
  assert.doesNotThrow(
    () => new vm.Script(fs.readFileSync(filePath, 'utf8'), { filename: filePath }),
    `${fileName} should parse`,
  );
}
```

Then add a sandbox loader matching the existing SDK tests and assertions for these behaviors:

```js
assert.equal(sdk.getSnapshot().stageC.mediaResource, true);
assert.ok(sdk.modules.includes('fileInfo'));
assert.ok(sdk.modules.includes('font'));
assert.ok(sdk.modules.includes('texture'));
assert.equal(sdk.resource.resolve('https://cdn.example.test/a.png').value.type, 'remote');
assert.equal(sdk.resource.resolve('user://save/a.json').value.type, 'user');
assert.equal(sdk.resource.resolve('cache://hero.png').value.type, 'cache');
assert.equal(sdk.fileInfo.add({ path: 'hero.png', size: 4, sha256 }).ok, true);
assert.equal(sdk.fileInfo.verifyFileInfo('hero.png', bytes).ok, true);
assert.equal(sdk.fileInfo.verifyFileInfo('hero.png', Buffer.from([1])).code, 'FILE_INFO_SIZE_MISMATCH');
const cached = await sdk.cache.downloadToCache({ url, cacheKey: 'hero.png', size: 4, sha256 });
assert.equal(cached.ok, true);
```

Continue the same file with assertions for:

```js
const audio = sdk.audio.createAudio({ src: 'audio/bgm.mp3', loop: true }).value;
assert.match(audio.id, /^audio-/);
assert.equal(audio.getState().value.src, 'audio/bgm.mp3');
audio.onPlay(() => { playCount += 1; });
rawAudio.trigger('onPlay');
assert.equal(playCount, 1);
audio.destroy();
assert.equal(sdk.audio.getAudio(audio.id).ok, false);

assert.equal(sdk.font.loadFont('fonts/main.ttf').value.family, 'MockFontFamily');
assert.equal(sdk.font.getTextLineHeight({ fontSize: 20 }).value.lineHeight, 24);
assert.equal(sdk.font.measureText({ text: 'AB', fontSize: 20 }).value.width, 20);

const plan = sdk.texture.createTextureUploadPlan({ source: 'res://hero.png', width: 64, height: 64 }).value;
assert.equal(plan.owner, 'godot');
assert.equal(sdk.texture.assertNoBusinessRedraw({ gameplay: true }).ok, false);

const recorder = sdk.media.gameRecorder.getGameRecorder().value;
recorder.on('start', () => { recorderStartCount += 1; });
wx.gameRecorder.trigger('start', {});
assert.equal(recorderStartCount, 1);
assert.equal(sdk.media.gameRecorder.operateGameRecorderVideo({ operation: 'share', path: 'tmp/rec.mp4' }).ok, true);

const decoder = sdk.media.videoDecoder.createVideoDecoder({ source: 'video/a.mp4' }).value;
decoder.on('ended', () => { decoderEndedCount += 1; });
wx.videoDecoder.trigger('ended', {});
assert.equal(decoderEndedCount, 1);
```

Use mock `wx` objects with real handler arrays so the test validates SDK wrapper behavior rather than just mock calls.

- [ ] **Step 2: 新增 npm 脚本**

Modify `package.json` scripts near `test:wechat-core-api-stage-b`:

```json
"test:wechat-media-resource-stage-c": "node tests/godot-wechat-media-resource-stage-c-regression.cjs"
```

- [ ] **Step 3: 运行测试确认红灯**

Run:

```powershell
npm run test:wechat-media-resource-stage-c
```

Expected: FAIL because `res-type.js` or another stage C file is missing.

- [ ] **Step 4: 提交红灯测试**

```powershell
git add package.json tests/godot-wechat-media-resource-stage-c-regression.cjs
git commit -m "test: require wechat media resource stage c"
```

---

### Task 2: 实现资源类型、file-info 和 cache 校验

**Files:**
- Create: `wechat-host/godot-sdk/res-type.js`
- Create: `wechat-host/godot-sdk/file-info.js`
- Modify: `wechat-host/godot-sdk/resource.js`
- Modify: `wechat-host/godot-sdk/cache.js`

- [ ] **Step 1: 创建 `res-type.js`**

Implement UMD style exports:

```js
function classifyResourcePath(input) {
  var path = String(input || '');
  if (!path) return fail('INVALID_RESOURCE_PATH', 'Resource path is required');
  if (/^https?:\/\//i.test(path)) return ok({ type: 'remote', path: path, url: path });
  if (/^data:/i.test(path)) return ok({ type: 'data', path: path });
  if (path.indexOf('cache://') === 0) return ok({ type: 'cache', path: path, relativePath: trim(path.slice(8)) });
  if (path.indexOf('user://') === 0) return ok({ type: 'user', path: path, relativePath: trim(path.slice(7)) });
  if (/^wxfile:\/\/tmp/i.test(path) || /^tmp\//i.test(path)) return ok({ type: 'temp', path: path, relativePath: trim(path) });
  return ok({ type: 'package', path: path, relativePath: trim(path.replace(/^res:\/\//, '')) });
}
```

Also export `normalizeResourcePath`, `isRemotePath`, and constants `RESOURCE_TYPES`.

- [ ] **Step 2: 创建 `file-info.js`**

Implement `createFileInfoStore(options)` with:

```js
add(info)         // validates path, stores normalized info
modify(path, patch)
remove(path)
get(path)
list()
createCacheKey(info)
verifyFileInfo(pathOrInfo, data)
```

`verifyFileInfo` must compute sha256 when `crypto` is available through `require('node:crypto')`, and must return:

```js
fail('FILE_INFO_SIZE_MISMATCH', 'File size mismatch', detail)
fail('FILE_INFO_HASH_MISMATCH', 'File sha256 mismatch', detail)
```

- [ ] **Step 3: 接入 `resource.js`**

Modify `createResource(options)` to accept `resType` and `fileInfo`. `resolve(input)` should return `type`, `kind`, `cacheKey`, `localPath`, `relativePath`, and existing behavior-compatible fields.

- [ ] **Step 4: 接入 `cache.js`**

Modify `createCache(options)` to accept `fileInfo`. `downloadToCache(resource)` should:

```js
var expectedInfo = {
  path: cachePath,
  source: resource.url,
  cacheKey: resource.cacheKey || resource.url,
  size: resource.size,
  sha256: resource.sha256,
  contentType: resource.contentType,
};
```

After successful download, if `fs.readFile` or `fs.readFileSync` is available, verify bytes through `fileInfo.verifyFileInfo`. If readable bytes are unavailable, store metadata with `verified: false` and `reason: 'bytes-unavailable'`.

- [ ] **Step 5: 运行阶段 C 测试确认资源断言转绿或只剩后续模块失败**

Run:

```powershell
npm run test:wechat-media-resource-stage-c
```

Expected: resource/file-info/cache assertions pass; test still fails at audio, font, texture, recorder, decoder, or SDK aggregation until later tasks land.

- [ ] **Step 6: 提交资源实现**

```powershell
git add wechat-host/godot-sdk/res-type.js wechat-host/godot-sdk/file-info.js wechat-host/godot-sdk/resource.js wechat-host/godot-sdk/cache.js
git commit -m "feat: add wechat resource file info stage c"
```

---

### Task 3: 实现可管理音频对象

**Files:**
- Modify: `wechat-host/godot-sdk/audio/index.js`

- [ ] **Step 1: 升级 `createAudioModule`**

Implement an in-memory store:

```js
var audios = {};
function createAudio(options) {
  var params = typeof options === 'string' ? { src: options } : Object.assign({}, options || {});
  var rawAudio = wx.createInnerAudioContext();
  var id = common.createTaskId ? common.createTaskId('audio') : 'audio-' + nextId++;
  var state = { id: id, src: params.src || '', loop: !!params.loop, destroyed: false, playing: false };
  var wrapper = createAudioWrapper(id, rawAudio, state);
  audios[id] = wrapper;
  return ok(wrapper);
}
```

The wrapper must implement `setSource`、`play`、`pause`、`stop`、`seek`、`destroy`、`getState`、`on`、`off` and convenience event methods.

- [ ] **Step 2: 桥接原生事件**

Register raw events when available:

```js
bindRawEvent('onPlay', 'play', () => { state.playing = true; });
bindRawEvent('onPause', 'pause', () => { state.playing = false; });
bindRawEvent('onStop', 'stop', () => { state.playing = false; });
bindRawEvent('onEnded', 'ended', () => { state.playing = false; });
bindRawEvent('onError', 'error');
```

Expose interruption events through module-level `onInterruptionBegin` and `onInterruptionEnd`.

- [ ] **Step 3: 运行阶段 C 测试**

Run:

```powershell
npm run test:wechat-media-resource-stage-c
```

Expected: audio store and event assertions pass; remaining failures belong to later modules.

- [ ] **Step 4: 提交音频实现**

```powershell
git add wechat-host/godot-sdk/audio/index.js
git commit -m "feat: add wechat audio lifecycle stage c"
```

---

### Task 4: 实现字体和纹理替代模块

**Files:**
- Create: `wechat-host/godot-sdk/font/index.js`
- Create: `wechat-host/godot-sdk/texture.js`

- [ ] **Step 1: 创建字体门面**

Implement `createFont(options)`:

```js
function loadFont(path) {
  if (!path) return fail('INVALID_FONT_PATH', 'Font path is required');
  if (wx && typeof wx.loadFont === 'function') {
    var family = wx.loadFont(path);
    return ok({ family: family || path, path: path, fallback: false });
  }
  return fail('WX_API_UNAVAILABLE', 'wx.loadFont is unavailable', { api: 'loadFont' });
}

function getTextLineHeight(options) {
  if (wx && typeof wx.getTextLineHeight === 'function') return ok({ lineHeight: wx.getTextLineHeight(options || {}), fallback: false });
  var fontSize = Number(options && options.fontSize) || 16;
  return ok({ lineHeight: Math.ceil(fontSize * 1.2), fallback: true });
}
```

`measureText` should prefer canvas 2D and fallback to `text.length * fontSize * 0.5`.

- [ ] **Step 2: 创建纹理替代模块**

Implement `createTexture(options)`:

```js
function createTextureUploadPlan(options) {
  var params = Object.assign({}, options || {});
  var boundary = assertNoBusinessRedraw(params);
  if (!boundary.ok) return boundary;
  var classified = resType.classifyResourcePath(params.source || params.path);
  if (!classified.ok) return classified;
  return ok({
    owner: 'godot',
    source: params.source || params.path,
    resourceType: classified.value.type,
    width: Number(params.width) || 0,
    height: Number(params.height) || 0,
    format: params.format || 'unknown',
    cacheKey: params.cacheKey || null,
  });
}
```

`assertNoBusinessRedraw` must reject keys `gameplay`、`businessCanvas`、`drawLoop` and source text containing `Basketball` or `drawBasketball`.

- [ ] **Step 3: 运行阶段 C 测试**

Run:

```powershell
npm run test:wechat-media-resource-stage-c
```

Expected: font and texture assertions pass; remaining failures belong to recorder, decoder, or SDK aggregation.

- [ ] **Step 4: 提交字体和纹理实现**

```powershell
git add wechat-host/godot-sdk/font/index.js wechat-host/godot-sdk/texture.js
git commit -m "feat: add wechat font and texture stage c"
```

---

### Task 5: 实现游戏录屏和视频解码对象

**Files:**
- Create: `wechat-host/godot-sdk/media/game-recorder.js`
- Create: `wechat-host/godot-sdk/media/video-decoder.js`
- Modify: `wechat-host/godot-sdk/media/video.js`

- [ ] **Step 1: 创建游戏录屏包装**

Implement `createGameRecorder(options)` with:

```js
function getGameRecorder() {
  if (!wx || typeof wx.getGameRecorder !== 'function') return fail('WX_API_UNAVAILABLE', 'wx.getGameRecorder is unavailable');
  var rawRecorder = wx.getGameRecorder();
  return ok(createLifecycleWrapper('game-recorder', rawRecorder, ['start', 'stop', 'pause', 'resume', 'abort']));
}

function operateGameRecorderVideo(options) {
  if (!wx || typeof wx.operateGameRecorderVideo !== 'function') return fail('WX_API_UNAVAILABLE', 'wx.operateGameRecorderVideo is unavailable');
  return ok(wx.operateGameRecorderVideo(options || {}));
}
```

The lifecycle wrapper must support `on(eventName, handler)`, `off(eventName, handler)`, native `onStart/offStart` style when present, and state snapshots.

- [ ] **Step 2: 创建视频解码包装**

Implement `createVideoDecoder(options)`:

```js
function createVideoDecoder(params) {
  if (!wx || typeof wx.createVideoDecoder !== 'function') return fail('WX_API_UNAVAILABLE', 'wx.createVideoDecoder is unavailable');
  var rawDecoder = wx.createVideoDecoder(params || {});
  return ok(createLifecycleWrapper('video-decoder', rawDecoder, ['start', 'stop', 'seek', 'remove']));
}
```

- [ ] **Step 3: 保持 `media/video.js` 兼容**

Export both `createVideo` and, when useful for direct import, `createVideoDecoder`. `sdk.js` will still aggregate decoder from `media/video-decoder.js` to keep responsibilities small.

- [ ] **Step 4: 运行阶段 C 测试**

Run:

```powershell
npm run test:wechat-media-resource-stage-c
```

Expected: recorder and decoder assertions pass; remaining failures should be SDK aggregation and packaging/reporting.

- [ ] **Step 5: 提交媒体对象实现**

```powershell
git add wechat-host/godot-sdk/media/game-recorder.js wechat-host/godot-sdk/media/video-decoder.js wechat-host/godot-sdk/media/video.js
git commit -m "feat: add wechat recorder and decoder stage c"
```

---

### Task 6: 聚合 SDK、包 manifest、release report 和差距矩阵

**Files:**
- Modify: `wechat-host/godot-sdk/sdk.js`
- Modify: `tests/godot-wechat-sdk-regression.cjs`
- Modify: `tools/package-wechat-minigame/package-wechat-minigame.cjs`
- Modify: `tests/validate-wechat-minigame-package.cjs`
- Modify: `tools/wechat-commercial-release/report-commercial-release.cjs`
- Modify: `tests/wechat-commercial-release-regression.cjs`
- Modify: `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`
- Modify: `docs/project/puerts-commercial-gap-matrix.md`

- [ ] **Step 1: 扩展 SDK 聚合**

In `sdk.js`, require new modules and create shared instances:

```js
var resTypeModule = require('./res-type.js');
var fileInfoModule = require('./file-info.js');
var fontModule = require('./font/index.js');
var textureModule = require('./texture.js');
var gameRecorderModule = require('./media/game-recorder.js');
var videoDecoderModule = require('./media/video-decoder.js');
```

Add:

```js
var STAGE_C = Object.freeze({
  mediaResource: true,
  groups: ['resourceTypes', 'fileInfo', 'audioLifecycle', 'font', 'texture', 'gameRecorder', 'videoDecoder'],
});
```

Expose `resType`、`fileInfo`、`font`、`texture` and `media.gameRecorder`、`media.videoDecoder` in the SDK object and snapshot.

- [ ] **Step 2: 扩展 SDK 语法/禁词扫描**

Add stage C files to `tests/godot-wechat-sdk-regression.cjs` `sdkFiles` and assert:

```js
assert.ok(snapshot.modules.includes('fileInfo'));
assert.equal(snapshot.stageC.mediaResource, true);
```

- [ ] **Step 3: 扩展包 manifest**

In `createGodotSdkManifest()`, include:

```js
stageC: sdkModule.STAGE_C
  ? {
      mediaResource: sdkModule.STAGE_C.mediaResource === true,
      groups: Array.isArray(sdkModule.STAGE_C.groups) ? sdkModule.STAGE_C.groups.slice() : [],
    }
  : null,
```

Update `readGodotSdkMetadata()` to require `STAGE_C.mediaResource === true`.

- [ ] **Step 4: 扩展包校验**

Add new SDK files to `requiredGodotSdkFiles` and assert:

```js
assert.deepStrictEqual(manifest.godotSdk.stageC, sourceGodotSdkMetadata.STAGE_C);
assert.strictEqual(manifest.godotSdk.stageC.mediaResource, true);
assert.ok(manifest.godotSdk.stageC.groups.includes('fileInfo'));
assert.ok(manifest.godotSdk.stageC.groups.includes('videoDecoder'));
```

- [ ] **Step 5: 扩展 release report**

Add a stage C section to report output:

```md
## 阶段 C：媒体与资源工程化
- 状态：已纳入当前阶段门禁
- 能力：resourceTypes、fileInfo、audioLifecycle、font、texture、gameRecorder、videoDecoder
- 边界：仍未达到完整 Puerts 商业级，阶段 D/E 继续推进
```

Update release tests to assert the section exists and still contains the not-yet-commercial-grade boundary.

- [ ] **Step 6: 更新 Puerts 差距矩阵生成器**

Adjust explicit classifications:

```js
"audio/inner-audio.js": { godot: "audio/index.js", status: "已覆盖", ... }
"audio/store.js": { godot: "audio/index.js", status: "已覆盖", ... }
"audio/utils.js": { godot: "audio/index.js", status: "已覆盖", ... }
"file-info.js": { godot: "file-info.js + cache.js", status: "已覆盖", ... }
"resType.js": { godot: "res-type.js + resource.js", status: "已覆盖", ... }
"resTypeOther.js": { godot: "res-type.js + resource.js", status: "已覆盖", ... }
"game-recorder.js": { godot: "media/game-recorder.js", status: "已覆盖", ... }
"video/index.js": { godot: "media/video-decoder.js", status: "已覆盖", ... }
"font/index.js": { godot: "font/index.js", status: "已覆盖", ... }
"font/fix-cmap.js": { godot: "font/index.js Godot 替代路径", status: "Godot 替代实现", ... }
"font/read-metrics.js": { godot: "font/index.js Godot 替代路径", status: "Godot 替代实现", ... }
"font/split-sc.js": { godot: "font/index.js Godot 替代路径", status: "Godot 替代实现", ... }
"font/util.js": { godot: "font/index.js", status: "已覆盖", ... }
"texture.js": { godot: "texture.js", status: "Godot 替代实现", ... }
```

Keep `sdk.js` as `必须实现` if the full Puerts `WX_*` surface still has later-stage gaps.

- [ ] **Step 7: 重新生成矩阵并跑聚合测试**

Run:

```powershell
node tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs
npm run test:wechat-media-resource-stage-c
npm run test:godot-wechat-sdk
npm run test:puerts-commercial-gap
```

Expected: all three tests PASS.

- [ ] **Step 8: 提交聚合和门禁**

```powershell
git add wechat-host/godot-sdk/sdk.js tests/godot-wechat-sdk-regression.cjs tools/package-wechat-minigame/package-wechat-minigame.cjs tests/validate-wechat-minigame-package.cjs tools/wechat-commercial-release/report-commercial-release.cjs tests/wechat-commercial-release-regression.cjs tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs docs/project/puerts-commercial-gap-matrix.md
git commit -m "docs: gate wechat media resource stage c"
```

---

### Task 7: 总回归、格式检查和推送

**Files:**
- Modify only if verification finds a defect.

- [ ] **Step 1: 运行阶段 C 专项回归**

Run:

```powershell
npm run test:wechat-media-resource-stage-c
```

Expected: PASS.

- [ ] **Step 2: 运行 SDK 回归**

Run:

```powershell
npm run test:godot-wechat-sdk
```

Expected: PASS.

- [ ] **Step 3: 运行 Puerts 差距矩阵回归**

Run:

```powershell
npm run test:puerts-commercial-gap
```

Expected: PASS.

- [ ] **Step 4: 运行包结构和 release 回归**

Run:

```powershell
npm run test:wechat-minigame-package
npm run test:wechat-commercial-release
```

Expected: both PASS.

- [ ] **Step 5: 运行 Superpowers 流程回归和禁用口径扫描**

Run:

```powershell
npm run test:superpowers-workflow
rg -n ('当前状态：已达到 Puerts ' + '商业级') docs/project docs/superpowers wechat-host/godot-sdk tools tests
rg -n ('最终验收' + '通过') docs/project docs/superpowers wechat-host/godot-sdk tools tests
rg -n ('完整商业级' + '完成') docs/project docs/superpowers wechat-host/godot-sdk tools tests
```

Expected: workflow PASS; `rg` has no positive misleading claim. Negative boundary text is allowed only when tests explicitly assert it.

- [ ] **Step 6: 检查格式和工作区**

Run:

```powershell
git diff --check
git status --short --branch
```

Expected: no whitespace errors; only intended changes before any final fix commit.

- [ ] **Step 7: 推送**

Run:

```powershell
git push origin main:master
```

Expected: push succeeds.

---

## 自检清单

- [ ] 阶段 C 只推进媒体与资源工程化，不包含阶段 D 的广告、云、蓝牙、TCP/UDP、传感器。
- [ ] 每个生产代码任务都有先写的失败测试，并在实现后观察到测试转绿。
- [ ] Puerts Unity 专属实现不会被照搬到 Godot SDK。
- [ ] 微信侧不写游戏业务逻辑，不做 canvas 业务重绘。
- [ ] `sdk.js`、包 manifest、release report 和差距矩阵都能体现阶段 C 进度。
- [ ] 最终表述只能说阶段 C 门禁通过，不能说完整 Puerts 商业级已经达到。
