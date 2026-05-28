# Godot 微信小游戏商业 SDK 设计

## 背景

Puerts 生成的微信小游戏包中包含 `unity-sdk/` 目录。该目录不是篮球业务逻辑，而是 Unity WebGL 在微信小游戏环境中的平台能力适配层：文件系统、资源下载、缓存、音频、触摸、画布、授权、分享、用户信息、视频、录屏、日志和微信 API 聚合等能力都由它承接，再统一暴露给 Unity runtime 使用。

当前 JsBradge 已经具备 Godot Web/WASM 微信包生成、`wechat-godot-adapter.js`、远程 `.pck`、TS Behaviour/PAPI、诊断报告和 release manifest，但还没有与 Puerts `unity-sdk/` 职责等价的 Godot 商业 SDK 目录。现有 `wechat-godot-adapter.js` 承担了过多宿主兼容逻辑，`js-core/platform.ts` 也只覆盖了 storage/lifecycle/touch/audio 的一小部分。若要达到商业项目可维护标准，必须把微信平台能力从 adapter 中抽成清晰、可测试、可扩展的 `godot-sdk/`。

## 目标

交付 Godot 版微信小游戏商业 SDK，使生成包拥有与 Puerts `unity-sdk/` 同级别的职责边界和工程结构：

- 微信包生成 `godot-sdk/` 目录，而不是把所有平台能力散落在 `game.js` 和 adapter 中。
- SDK 负责微信平台能力、资源策略、诊断、能力矩阵和环境差异封装。
- Godot Web runtime、`wechat-godot-adapter.js`、TS Behaviour 平台 facade 通过 SDK 使用平台能力。
- 游戏业务逻辑仍然属于 Godot 场景和 TS Behaviour/PAPI，不进入微信 SDK。
- SDK 模块、能力矩阵、版本、初始化状态写入 package manifest 和验收报告。
- 对 Puerts `unity-sdk/` 做职责级参考，不能照搬 Unity 专属接口或伪装成 Unity runtime。

## 非目标

- 不复制 Puerts `unity-sdk/` 的 Unity 专用接口名，例如 `WXWASMSDK`、`UnityManager`、Unity 数据包加载器。
- 不把 `godot-sdk/` 做成篮球业务、画面重绘、marker 或 direct visual overlay。
- 不一次性实现微信所有开放能力的完整产品封装，但首批模块必须按商业目录和接口稳定性设计，后续可扩展。
- 不在本阶段启动抖音、QQ、快手等其它小游戏平台，但目录和接口命名不能阻碍后续平台扩展。
- 不替代 Godot 自身 Web runtime；SDK 只负责微信环境适配和平台 API。

## Puerts `unity-sdk/` 对照

可参考的职责：

| Puerts 模块 | Godot SDK 对应模块 | 说明 |
| --- | --- | --- |
| `index.js` | `godot-sdk/index.js` | 统一初始化 SDK、挂载命名空间、设置环境信息 |
| `sdk.js` | `godot-sdk/sdk.js` | 聚合能力并导出统一对象 |
| `fs.js`、`file-info.js`、`resType.js` | `fs.js`、`resource.js`、`cache.js` | 文件系统、资源类型、远程资源、缓存和 hash 校验 |
| `storage.js` | `storage.js` | 同步/异步存储 facade |
| `audio/` | `audio/` | 音频上下文、播放、销毁和能力检测 |
| `touch/`、`canvas.js`、`canvas-context.js` | `touch/`、`canvas.js` | 触摸输入、画布尺寸、WebGL 上下文辅助 |
| `logger.js` | `logger.js` | runtime log、持久化日志、远程上报 |
| `authorize.js`、`userinfo.js` | `auth.js`、`user.js` | 授权和用户信息 |
| `share.js` | `share.js` | 分享入口 |
| `video.js`、`camera.js`、`recorder.js`、`game-recorder.js` | `media/` | 媒体能力按模块保留 |
| `network` 相关封装 | `network.js` | `wx.request`、`downloadFile`、上传、超时和错误归一化 |

不照搬的内容：

- Unity 版本、Unity canvas scale、Unity plugin manager、Unity data/code package 加载。
- Unity C# 到 JS 的专用桥接对象。
- 与 Godot Web runtime 已内置能力冲突的 shim。

## 目录设计

生成后的微信包结构：

```text
wechatgame/
  game.js
  game.json
  project.config.json
  adapter/
    wechat-godot-adapter.js
    puerts-minigame-compat.js
  godot-sdk/
    index.js
    sdk.js
    capabilities.js
    diagnostics.js
    logger.js
    fs.js
    resource.js
    cache.js
    storage.js
    network.js
    canvas.js
    touch/
      index.js
    audio/
      index.js
    media/
      video.js
      recorder.js
      camera.js
    auth.js
    user.js
    share.js
  godot/
    index.js
    index.wasm
    index.pck
  puerts_minigame_js_resources/
```

源码目录建议：

```text
wechat-host/godot-sdk/
  index.js
  sdk.js
  capabilities.js
  diagnostics.js
  logger.js
  fs.js
  resource.js
  cache.js
  storage.js
  network.js
  canvas.js
  touch/index.js
  audio/index.js
  media/video.js
  media/recorder.js
  media/camera.js
  auth.js
  user.js
  share.js
```

`tools/package-wechat-minigame/package-wechat-minigame.cjs` 负责复制该目录到生成包，并在 `game.js` 启动早期执行：

```js
require("./godot-sdk/index.js");
```

SDK 初始化后挂载：

- `globalThis.__jsbradgeGodotSDK`
- `GameGlobal.godotNamespace.sdk`

## 模块职责

### `index.js`

- 创建 SDK 实例。
- 读取 `wx`、`GameGlobal`、`globalThis`。
- 初始化 `capabilities`、`logger`、`fs/resource/cache`、`canvas/touch/audio/network`。
- 记录 `godot-sdk-started`、`godot-sdk-ready`、`godot-sdk-capabilities`。
- 不加载业务脚本，不调用 Basketball 逻辑。

### `sdk.js`

- 聚合各模块，提供稳定入口。
- 暴露 `version`、`platform`、`capabilities`、`modules`、`getSnapshot()`。
- 所有模块失败均返回结构化错误或降级状态，不直接让 SDK 初始化崩溃，除非基础运行条件缺失。

### `capabilities.js`

- 检测微信 API 是否存在。
- 输出能力矩阵，例如：
  - `filesystem`
  - `storage`
  - `touch`
  - `canvas`
  - `webgl`
  - `audio`
  - `network`
  - `downloadFile`
  - `userInfo`
  - `share`
  - `recorder`
  - `camera`
- 能力矩阵写入 `jsbradge.package.json` 的 `godotSdk.capabilities`。

### `fs.js`、`resource.js`、`cache.js`

- 统一 `user://`、包内路径、远程资源 URL、本地缓存路径。
- 支持 `readFile`、`writeFile`、`exists`、`mkdirp`、`stat`、`unlink`、`downloadToCache`。
- 下载远程资源时校验 manifest 中的 `sha256` 和 `size`。
- 缓存键使用 package manifest 的 `cacheKey`。
- 失败时进入 diagnostics，不隐式返回空资源伪装成功。

### `storage.js`

- 封装 `wx.setStorageSync/getStorageSync/removeStorageSync`。
- 统一 JSON 序列化边界。
- 存储失败进入 diagnostics，并返回明确错误。

### `network.js`

- 封装 `wx.request`、`wx.downloadFile`、`wx.uploadFile` 的首批稳定能力。
- 统一超时、HTTP status、微信错误对象、arraybuffer/text/json 返回。
- 支持远程资源下载和诊断上报。

### `canvas.js` 与 `touch/`

- `canvas.js` 只提供 Godot Web runtime 需要的 canvas 尺寸、DPR、WebGL 上下文辅助和窗口 resize 信息。
- `touch/` 统一 `onTouchStart/Move/End/Cancel`，输出 normalized touch event。
- 禁止绘制业务画面或模拟 Godot 渲染结果。

### `audio/`

- 封装 `wx.createInnerAudioContext`。
- 提供 `createAudio`、`play`、`pause`、`stop`、`destroy`。
- 暴露能力检测和错误诊断。

### `logger.js` 与 `diagnostics.js`

- 与现有 `CommercialDiagnostics` 和 runtime log schema 对齐。
- 支持内存日志、`USER_DATA_PATH` 持久化和可选 HTTP 上报。
- 输出 `godot-sdk-*` 事件。
- 不因为日志写入失败影响游戏启动。

### `auth.js`、`user.js`、`share.js`、`media/`

- 首批可以提供能力检测、薄封装和明确的未支持错误。
- 目录和接口必须存在，便于商业项目逐步接入。
- 不把未实现能力静默当作成功。

## 与现有代码的关系

- `wechat-godot-adapter.js` 保留 DOM/WebAssembly/fetch/canvas runtime shim，但逐步把微信 API 直接调用迁移到 `godot-sdk`。
- `js-core/platform.ts` 的 `WeChatMiniGamePlatform` 后续应能接收 `__jsbradgeGodotSDK`，优先使用 SDK 模块。
- `tools/package-wechat-minigame` 复制 SDK、写 manifest、注入 require。
- `tests/validate-wechat-minigame-package.cjs` 验证 SDK 文件、初始化语句、manifest 能力矩阵。
- `tests/wechat-commercial-release-regression.cjs` 验证 release 报告包含 SDK 模块和能力矩阵。

## Manifest 设计

`jsbradge.package.json` 新增：

```json
{
  "godotSdk": {
    "version": "0.1.0",
    "entry": "godot-sdk/index.js",
    "modules": [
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
    ],
    "capabilities": {
      "filesystem": true,
      "storage": true,
      "touch": true,
      "canvas": true,
      "webgl": true,
      "audio": true,
      "network": true
    }
  }
}
```

`wechat-commercial-release.md` 新增 SDK 章节：

- SDK 版本。
- 模块列表。
- 能力矩阵。
- 远程资源缓存策略。
- 禁止微信侧业务重绘的结论。

## 验收标准

新增或增强以下命令：

- `npm run test:godot-wechat-sdk`
- `npm run test:wechat-minigame-package`
- `npm run test:wechat-commercial-release`
- `npm run test:exports`

必须覆盖：

- `wechat-host/godot-sdk/` 所有首批模块存在且 JS 语法可执行。
- 生成包包含 `godot-sdk/` 目录。
- `game.js` 在 Godot runtime 之前初始化 SDK。
- SDK 挂载 `__jsbradgeGodotSDK` 和 `GameGlobal.godotNamespace.sdk`。
- SDK snapshot 包含版本、模块列表、能力矩阵。
- package manifest 写入 `godotSdk`。
- commercial release report 写入 SDK 章节。
- adapter 中直接调用微信 API 的位置有迁移计划；新增平台能力不得继续散落在 adapter。
- 禁止 `godot-sdk` 中出现 Basketball、`JSGameManager`、`JSBallBehaviour`、画布业务重绘、marker fallback 或 direct visual overlay。

## 商业边界

该 SDK 是平台适配层，不是游戏框架。商业项目中的玩法、UI 逻辑、状态机、物理规则、场景节点仍属于 Godot 场景和 TS Behaviour。SDK 可以提供微信能力，但不得替代 Godot 渲染、物理或业务系统。

## 实施顺序建议

1. 先建立 `godot-sdk/` 目录、初始化入口、能力矩阵、manifest 和包结构验收。
2. 再迁移 logger/diagnostics/storage/touch/audio/network/fs/resource/cache 等基础模块。
3. 再让 adapter 和 `js-core/platform.ts` 优先使用 SDK。
4. 最后补 release report、文档和完整回归。

该顺序可以先把商业结构定住，再逐步替换散落实现，避免继续把 adapter 做成一个难维护的大文件。
