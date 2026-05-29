# Puerts 媒体与资源工程化阶段 C 设计

## 背景

阶段 A 已经建立 Puerts 商业级差距矩阵，阶段 B 已补齐生命周期、任务对象、日志、更新、键盘、开放数据、账号、授权和分享等商业核心 API。当前仍不能声明项目已经达到 Puerts 商业级，因为差距矩阵里还有媒体、资源、字体、纹理、录屏、视频解码等能力没有闭环。

Puerts 参考工程的 `unity-sdk/` 对这些能力拆得比较细：音频不是只有 `createInnerAudioContext`，还包含 store、inner-audio、utils、Unity audio 替代层；资源不是只有路径拼接，还包含 `file-info.js`、`resType.js`、`resTypeOther.js`；字体、游戏录屏、视频解码、纹理也都有独立模块。Godot 方案不能照搬 Unity 内部运行时假设，但必须提供商业项目需要依赖的等价职责边界。

本阶段目标是补齐微信商业主链路里的媒体与资源工程化能力，并把它们纳入 SDK manifest、发布报告、包结构和差距矩阵门禁。完成后只能说“阶段 C 能力通过当前门禁”，仍不能把整个项目描述为已经达到 Puerts 商业级。

## 目标

- 补齐资源类型识别、文件元信息、缓存校验、远程资源哈希和大小校验。
- 将音频从“返回原生对象”升级为可管理的 inner audio 对象，包含状态、事件、销毁、中断事件和错误归一。
- 提供 Godot 侧字体门面，覆盖字体加载、文本高度和文本测量，避免复制 Unity font buffer 和 wasm memory 假设。
- 提供游戏录屏、视频解码对象的生命周期包装和事件注册注销。
- 提供 Godot 纹理资源替代模块，明确这是 Godot 资源到微信运行时的上传计划和能力声明，不做微信侧业务重绘。
- 更新 `sdk.js` 聚合、包 manifest、商业 release report 和 Puerts 差距矩阵，让阶段 C 的能力状态由测试驱动。
- 所有新增文档保持中文，所有 SDK 代码保持平台桥接职责，不写篮球或其它游戏业务逻辑。

## 非目标

- 不在微信侧实现游戏玩法、物理、投篮逻辑、篮球专用渲染或业务 canvas 重绘。
- 不复制 Puerts Unity 专属的 `GameGlobal.WXWASMSDK`、Unity wasm memory、Unity texture pointer、Unity audio channel 等假设。
- 不把 `unsupported`、静态 marker、DirectVisual、validation fallback 当作商业成果。
- 不启动抖音、QQ、快手等其它平台实现。
- 不补齐广告、云能力、蓝牙、TCP/UDP、传感器等阶段 D 能力。
- 不宣称完整 Puerts 商业级完成。

## 参考对照

阶段 C 对照以下 Puerts 模块推进：

- `audio/inner-audio.js`、`audio/store.js`、`audio/utils.js`：在 Godot SDK 中落到 `audio/index.js` 的可管理 audio object、事件和状态存储。
- `audio/unity-audio.js`：标记为 Godot 替代实现，只保留等价职责，不复制 Unity 音频内部结构。
- `file-info.js`：新增 `file-info.js`，维护资源元信息、文件大小、哈希、cacheKey 和来源。
- `resType.js`、`resTypeOther.js`：新增资源类型模块，统一包内、远程、用户数据、缓存、临时路径分类。
- `font/index.js`、`font/fix-cmap.js`、`font/read-metrics.js`、`font/split-sc.js`、`font/util.js`：新增 Godot 字体门面。Unity 低层字体修复能力不复制，矩阵中以 Godot 替代路径说明。
- `game-recorder.js`：新增游戏录屏包装。
- `video/index.js`：新增视频解码包装。
- `texture.js`：新增 Godot 纹理资源替代模块，提供纹理源分类、上传计划和禁止业务重绘的边界。

## 方案选择

### 方案 A：逐文件照搬 Puerts

优点是目录看起来最像 Puerts。缺点是会把 Unity wasm memory、Unity texture、Unity font buffer、Unity audio store 假设带进 Godot，长期会污染 Godot 边界，也不能解释为什么 Godot 工程仍要靠 Unity 命名运行。

### 方案 B：按 Puerts 职责拆分，Godot 重新实现

优点是保留 Puerts 的商业级模块边界，同时让每个模块只依赖微信 API、Godot Web 运行时和现有 SDK 公共响应格式。缺点是需要在差距矩阵中明确哪些是“已覆盖”，哪些是“Godot 替代实现”。

### 方案 C：先保持 demo API，只在文档里标注后续补齐

优点是改动小。缺点是无法满足商业级推进目标，也无法回答为什么现有 SDK 与 Puerts 仍有明显能力差距。

推荐方案 B。本阶段按 Puerts 的职责拆分来补齐商业能力，但每个模块都用 Godot 边界重新实现，并用测试证明行为。

## 架构设计

### 资源层

新增 `wechat-host/godot-sdk/res-type.js`，提供 `classifyResourcePath(path)`、`isRemotePath(path)`、`normalizeResourcePath(path)`。资源类型至少包含：

- `remote`：`http://`、`https://`
- `user`：`user://` 或微信 `USER_DATA_PATH`
- `cache`：`cache://` 或 SDK cache 目录
- `temp`：`wxfile://tmp`、`tmp/`
- `package`：包内相对路径
- `data`：`data:` URL

新增 `wechat-host/godot-sdk/file-info.js`，提供 `createFileInfoStore()`。store 负责 add、modify、remove、get、list、createCacheKey、verifyFileInfo。缓存下载完成后可校验期望 `sha256` 和 `size`，校验失败必须返回失败结果，不能静默成功。

增强 `resource.js` 和 `cache.js`：资源解析结果带上 `type`、`kind`、`cacheKey`、`fileInfo`。`downloadToCache` 支持 `sha256`、`size`、`contentType`，并在文件系统可读时进行真实校验。

### 音频层

增强 `audio/index.js`，引入内置 store。`createAudio(options)` 返回 SDK audio object，而不是裸原生对象。对象提供：

- `id`、`rawAudio`、`getState()`
- `setSource(src)`、`play()`、`pause()`、`stop()`、`seek(position)`、`destroy()`
- `on(eventName, handler)`、`off(eventName, handler)`
- `onPlay`、`onPause`、`onStop`、`onEnded`、`onError`、`onWaiting`、`onCanplay` 等便捷方法

模块提供 `getAudio(id)`、`listAudio()`、`destroyAudio(id)`、`destroyAll()`。如果微信支持 `onAudioInterruptionBegin`、`onAudioInterruptionEnd`，模块必须桥接为 `onInterruptionBegin`、`onInterruptionEnd`。

### 字体层

新增 `font/index.js`。Godot 字体门面提供：

- `loadFont(path)`：优先调用 `wx.loadFont`，返回字体 family 或失败结果。
- `getTextLineHeight(options)`：优先调用 `wx.getTextLineHeight`，不可用时根据 `fontSize`、`lineHeight` 做确定性估算，并在返回值中标记 `fallback: true`。
- `measureText(options)`：优先使用 canvas 2D `measureText`，不可用时按字符数和字号估算，并标记 fallback。

Puerts 里 `fix-cmap`、`read-metrics`、`split-sc` 是 Unity font raw data 路径，本阶段不复制这些底层实现，而是在差距矩阵中标记为 Godot 替代实现，并提供字体门面回归测试。

### 媒体对象层

新增 `media/game-recorder.js`，包装 `wx.getGameRecorder` 和 `wx.operateGameRecorderVideo`。对象提供 `start`、`stop`、`pause`、`resume`、`abort`、`on`、`off` 和状态查询。事件注册必须能注销。

增强 `media/video.js` 或新增 `media/video-decoder.js`，包装 `wx.createVideoDecoder`。对象提供 `start`、`stop`、`seek`、`remove`、`on`、`off` 和状态查询。原有 `createVideo` 保持兼容。

### 纹理替代层

新增 `texture.js`，提供 Godot 纹理资源的分类和上传计划：

- `classifyTextureSource(source)`：区分 package、remote、cache、user、data。
- `createTextureUploadPlan(options)`：返回由 Godot runtime 执行的纹理资源计划，包含 source、resourceType、cacheKey、width、height、format。
- `assertNoBusinessRedraw(plan)`：显式拒绝带有 gameplay、drawLoop、basketball、businessCanvas 等字段的计划。

该模块不在微信侧绘制游戏内容，只描述 Godot 纹理资源如何被运行时消费。

## 数据流

1. Godot Web 导出和微信包生成器把资源写入 manifest，带上 size、sha256、cacheKey。
2. 微信运行时通过 `godot-sdk/resource` 识别资源路径，通过 `cache` 下载远程资源，通过 `file-info` 校验并记录元信息。
3. Godot TS 业务代码通过 SDK 使用音频、字体、录屏、视频解码等对象，微信侧只转发平台能力。
4. `sdk.getSnapshot()`、包 manifest、release report 暴露阶段 C 能力清单。
5. Puerts 差距矩阵读取真实 SDK 文件和显式分类，更新阶段 C 模块状态。

## 错误处理

- 所有 API 返回现有 `{ ok: true, value }` 或 `{ ok: false, code, message, detail }` 结构。
- 微信 API 不存在时返回 `WX_API_UNAVAILABLE` 或模块专属不可用错误。
- 文件校验失败返回 `FILE_INFO_HASH_MISMATCH`、`FILE_INFO_SIZE_MISMATCH`。
- 音频、视频、录屏对象销毁后再次操作返回对象已销毁错误，不吞掉异常。
- fallback 只能用于字体测量等非游戏业务逻辑，返回值必须携带 `fallback: true`。

## 验收标准

- 新增 `npm run test:wechat-media-resource-stage-c`，覆盖资源类型、file-info、cache 校验、音频 store、音频事件、中断事件、字体、游戏录屏、视频解码、纹理替代边界。
- `npm run test:godot-wechat-sdk` 仍通过，并包含阶段 C 文件语法和禁用业务逻辑关键词扫描。
- `npm run test:puerts-commercial-gap` 仍通过，矩阵中阶段 C 项目状态与真实实现一致。
- `npm run test:wechat-minigame-package` 的 manifest 包含 `stageC` 能力声明和新增 SDK 文件。
- `npm run test:wechat-commercial-release` 的报告包含阶段 C 状态，同时仍声明未达到完整 Puerts 商业级。
- 禁止关键词扫描继续覆盖 `Basketball`、`JSGameManager`、`drawBasketball`、`direct visual overlay`、`marker fallback`、`wechat-canvas-visual`。

## 自检结论

本设计只覆盖阶段 C：媒体与资源工程化。它补齐一批 Puerts 商业差距，但不会把项目声明为完整商业级。后续仍要进入阶段 D 的扩展平台能力，以及阶段 E 的完整商业验收矩阵。
