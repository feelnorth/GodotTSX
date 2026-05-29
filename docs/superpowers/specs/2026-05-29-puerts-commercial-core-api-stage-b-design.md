# Puerts 商业核心 API 阶段 B 设计

## 背景

阶段 A 已经建立 `docs/project/puerts-commercial-gap-matrix.md`，结论明确：当前还没有达到 Puerts 商业级。下一步必须进入阶段 B，补齐商业核心 API，而不是继续用“首批 SDK 目录存在”来描述商业完成度。

当前 `wechat-host/godot-sdk/` 已经具备基础模块：初始化、能力矩阵、诊断、日志转发、文件系统、资源解析、缓存、存储、网络 promise 封装、canvas、touch、audio、auth、user、share、media。它解决了工程结构问题，但仍缺少 Puerts `unity-sdk/sdk.js` 中商业项目会依赖的 API 形态：系统生命周期、任务对象、日志/更新管理器、移动键盘、开放数据，以及更完整的账号/授权/分享入口。

阶段 B 的目标是把这些 P0/P1 能力做成可测试、可打包、可对照 Puerts 的 Godot 微信小游戏核心 API。完成阶段 B 后仍然不能声明完整商业级，因为字体、游戏录屏、视频解码、广告、云、蓝牙、TCP/UDP 等 P2/P3 能力仍属于后续阶段。

## 方案选择

### 推荐方案：模块化 SDK 加 Puerts 对照门禁

在 `godot-sdk` 内继续按职责拆模块，新增或增强 `common`、`lifecycle`、`network`、`logger`、`update`、`keyboard`、`open-data`、`auth`、`user`、`share`。Godot/TS 侧使用模块化接口，例如 `sdk.lifecycle.onShow()`、`sdk.network.createDownloadTask()`；验收侧用 Puerts 差距矩阵检查这些模块是否覆盖对应 `WX_*` 能力组。

这个方案最适合当前项目：保留 Godot 引擎作为游戏运行主体，微信侧只做平台能力适配；同时避免直接复制 Unity runtime 的 `module-helper`、GL texture hook、C# callbackId 等专属假设。

### 备选方案：直接移植 Puerts `sdk.js`

直接复制 Puerts 的大量 `WX_*` 入口，再把 Unity 专属分支改成 Godot。这个方式表面上最快接近 Puerts 文件形态，但会把 Unity callback、Unity GL texture、Unity 音频状态、Unity package 假设带进 Godot 项目，后续维护风险高，也容易违背“微信侧不写游戏业务逻辑”的边界。

### 备选方案：只补高层 wrapper

只在 `sdk.js` 上增加几个 promise API，不补任务对象、事件注销、管理器对象和开放数据生命周期。这个方式实现量小，但无法支撑商业项目接微信 API，也无法通过 Puerts 矩阵验收。

## 阶段 B 范围

阶段 B 只覆盖商业核心 API 的 P0/P1 能力。

- 系统与生命周期：`getSystemInfoSync`、`getSystemInfo`、`getWindowInfo`、`getDeviceInfo`、`getLaunchOptionsSync`、`getEnterOptionsSync`、`onShow/offShow`、`onHide/offHide`、`onMemoryWarning/offMemoryWarning`、`onWindowResize/offWindowResize`。
- 任务对象：`request`、`downloadFile`、`uploadFile` 保留现有 promise 封装，同时新增 task 对象接口，覆盖 `id`、`abort()`、`onHeadersReceived/offHeadersReceived`、`onProgressUpdate/offProgressUpdate`、完成后状态保留和事件注销。
- 日志与更新：`logger` 增加 `getLogManager()` 和 `getRealtimeLogManager()`；新增 `update` 模块封装 `getUpdateManager()`，覆盖 `onCheckForUpdate`、`onUpdateReady`、`onUpdateFailed`、`applyUpdate`。
- 移动键盘：新增 `keyboard` 模块，覆盖 `showKeyboard`、`hideKeyboard`、`updateKeyboard`、`onKeyboardInput/offKeyboardInput`、`onKeyboardConfirm/offKeyboardConfirm`、`onKeyboardComplete/offKeyboardComplete`、`onKeyboardHeightChange/offKeyboardHeightChange`。
- 开放数据：新增 `open-data` 模块，覆盖 `getOpenDataContext()`、`postMessage()`、`getSharedCanvas()`、`show()`、`hide()`。Godot 侧只暴露 sharedCanvas 和生命周期信息，不复制 Puerts 的 Unity GL texture hook。
- 账号/授权/用户/分享：增强现有 `auth`、`user`、`share`，覆盖 `login`、`checkSession`、`getSetting`、`getSystemSetting`、`getUserInfo`、`getUserProfile`、`showShareMenu`、`hideShareMenu`、`updateShareMenu`、`onShareAppMessage`、`offShareAppMessage`。
- 通用响应与事件工具：抽出 `common.js`，统一 `ok/fail`、微信异步回调归一化、事件注册/注销、任务 id 生成，减少每个模块各自手写一套错误格式。

## 非范围

- 不实现广告、云能力、蓝牙、TCP/UDP、游戏圈、VoIP，这些进入阶段 D。
- 不实现字体、游戏录屏、视频解码、纹理上传工程化，这些进入阶段 C。
- 不复制 Puerts 的 Unity `module-helper`、Unity WebGL GL texture hook、Unity 音频内部状态。
- 不在微信侧写篮球或其它游戏业务逻辑。
- 不做 canvas 业务重绘、marker fallback、DirectVisual 或 validation fallback。
- 不声明完整商业级完成。

## 架构设计

`wechat-host/godot-sdk/common.js` 作为轻量共享工具层，提供：

- `ok(value)` 和 `fail(code, message, detail)`。
- `messageFromError(error)`。
- `callWxAsync(wx, apiName, params, options)`，统一 success/fail/complete/promise 异步归一化。
- `createEventRegistry()`，统一事件 handler 保存、注销和批量清理。
- `createTaskWrapper(rawTask, options)`，把微信原生 task 包装成稳定对象。

`wechat-host/godot-sdk/lifecycle.js` 负责系统信息和生命周期事件。它不改变 Godot 主循环，只把微信宿主事件标准化给 Godot/TS 使用。

`wechat-host/godot-sdk/network.js` 在保留 `request()`、`downloadFile()`、`uploadFile()` promise API 的基础上新增：

- `createRequestTask(params)`
- `createDownloadTask(params)`
- `createUploadTask(params)`

这些 task 对象的 `promise` 字段承载最终结果，事件函数只代理微信原生 task，不制造伪进度。

`wechat-host/godot-sdk/logger.js` 增强为三层：现有 runtime log facade、微信 `LogManager` facade、微信 `RealtimeLogManager` facade。微信 API 不存在时返回结构化 unsupported 对象，不把日志失败变成启动失败。

`wechat-host/godot-sdk/update.js` 单独承接 UpdateManager。这样更新流程不会挤进 logger 或 sdk 聚合文件。

`wechat-host/godot-sdk/keyboard.js` 单独承接移动键盘事件。键盘值状态只保存微信键盘当前值和可见状态，不改 Godot 输入业务。

`wechat-host/godot-sdk/open-data.js` 单独承接开放数据域。`show()` 会记录目标矩形和 sharedCanvas 尺寸，`hide()` 会发送销毁消息并清空状态；纹理上传或显示方式留给 Godot 渲染桥接后续阶段处理。

`wechat-host/godot-sdk/sdk.js` 聚合新模块，`MODULES` 增加 `common`、`lifecycle`、`update`、`keyboard`、`openData`。`getSnapshot()` 增加 `stageB` 摘要，说明已经覆盖哪些核心 API 组。

## 数据流

1. 微信包启动时 `game.js` 先加载 `godot-sdk/index.js`。
2. `index.js` 创建 SDK，并挂载到 `globalThis.__jsbradgeGodotSDK` 与 `GameGlobal.godotNamespace.sdk`。
3. Godot/TS facade 读取 SDK 模块；如果 SDK 不存在，再回退到直接 `wx` API 或内存实现。
4. 微信事件先进入 SDK 模块的事件 registry，再分发给 Godot/TS 注册的 handler。
5. 网络任务由 SDK 创建 task wrapper；业务侧可监听 headers/progress，也可等待 `task.promise`。
6. 诊断和日志仍通过 `diagnostics` 与 `logger` 记录，不污染游戏逻辑。

## 测试策略

新增 `tests/godot-wechat-core-api-stage-b-regression.cjs` 和 npm 脚本 `test:wechat-core-api-stage-b`，用微信 mock 覆盖以下行为：

- Stage B 模块存在、语法可执行、生成 SDK snapshot 包含新模块。
- 生命周期事件可注册、触发、注销；注销后不再回调。
- 系统/window/device/launch/enter 信息返回结构化结果。
- request/download/upload task 拥有 id、promise、abort、headers/progress 注册与注销。
- LogManager、RealtimeLogManager、UpdateManager 代理微信原生对象，不存在时返回明确 unsupported。
- keyboard show/hide/update 和四类事件注册注销。
- open-data postMessage/sharedCanvas/show/hide，不包含 Unity GL hook。
- auth/user/share 新增 API 的成功、失败和 unavailable 路径。
- `godot-sdk` 仍不出现 Basketball、业务重绘、marker、DirectVisual 等禁用关键词。

阶段 B 实现后还必须更新 Puerts 差距矩阵生成器，把已覆盖的 P0/P1 项标记为阶段 B 覆盖，同时保留“未达到 Puerts 商业级”的总结论。

## 验收标准

- `npm run test:wechat-core-api-stage-b` 通过。
- `npm run test:godot-wechat-sdk` 通过。
- `npm run test:puerts-commercial-gap` 通过，矩阵继续声明未达到完整 Puerts 商业级。
- `npm run test:wechat-commercial-release` 通过，release 报告包含阶段 B 核心 API 摘要。
- `rg -n "Basketball|JSGameManager|JSBallBehaviour|drawBasketball|direct visual overlay|marker fallback|wechat-canvas-visual|Unity GL" wechat-host/godot-sdk` 无命中，除非命中的是明确的禁止说明文档而不是 SDK 源码。
- 微信侧不新增游戏业务逻辑。

## 风险与约束

- 微信真机与 DevTools 的 API 可用性不完全一致，因此测试必须覆盖 API 不存在路径，不能把 unavailable 当成功。
- task 对象不能伪造进度；如果微信原生 task 没有事件函数，只能返回 unsupported 或 no-op 事件注销结果。
- 开放数据不能沿用 Puerts Unity texture hook；Godot 渲染对接要在后续渲染/资源阶段单独设计。
- 阶段 B 是商业核心 API 补齐，不是完整商业级终点。
