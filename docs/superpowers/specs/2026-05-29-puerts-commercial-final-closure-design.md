# Puerts 微信商业级最终收口设计

## 当前剩余量

基于 `docs/project/puerts-commercial-gap-matrix.md` 当前矩阵：

- 总行数：49
- 已覆盖：26
- Godot 替代实现：8
- Unity 专属不实现：2
- 必须实现：5
- 微信平台通用但后置：8

要进入整个微信商业级验收，不能只看阶段 B/C。最终收口必须让矩阵中不再存在“必须实现”和“微信平台通用但后置”，同时让 `sdk.js` 对 Puerts 参考包中的 303 个 `WX_*` 入口形成可验收兼容面。

## 剩余必须实现项

- `sdk.js`：当前仍标记为必须实现，因为 Puerts `sdk.js` 有 303 个 `WX_*` 入口，现有 Godot SDK 只覆盖了分阶段核心模块。
- `response.js`：统一响应、错误归一化、事件对象回归。
- `util.js`、`utils.js`：SDK 通用工具和事件/异步包装。
- `canvas-context.js`：2D/WebGL 上下文对象生命周期，必须明确禁止业务重绘。

## 剩余后置平台能力

- `ad.js`
- `cloud.js`
- `bluetooth/index.js`
- `TCPSocket/index.js`
- `UDPSocket/index.js`
- `gyroscope/index.js`
- `game-club.js`
- `chat.js`

这些过去是后置项，但“整个商业级”不能继续把它们留在矩阵外。最终收口会把它们实现为微信平台能力包装：有能力检测、未支持错误、事件注册注销、成功路径 mock 回归，并在真机能力缺失时返回明确错误，而不是静默成功。

## 目标

- 关闭矩阵中所有“必须实现”和“微信平台通用但后置”状态。
- 新增 Puerts `WX_*` 兼容面，覆盖 303 个参考入口的存在性、分组、通用调用、能力检测和缺失错误。
- 补齐通用响应、工具、Canvas context 生命周期。
- 补齐广告、云、蓝牙、TCP/UDP、传感器、游戏圈、聊天/VoIP 等平台模块。
- 建立最终商业验收门禁，只有该门禁通过后才允许通知“整个微信商业级可验收”。
- 保持微信侧只做平台桥接，不写 Godot 游戏业务逻辑，不做 canvas 业务重绘。

## 非目标

- 不复制 Unity wasm memory、Unity texture pointer、Unity audio channel、C# bridge 命名等 Unity 专属实现。
- 不实现抖音、QQ、快手等其它平台；本轮只完成微信商业级。
- 不把平台 API 不可用时的 `unsupported` 当成功。未支持必须是明确失败结果。
- 不在微信侧重写篮球或其它游戏玩法。
- 不把视觉 marker、DirectVisual 或 validation fallback 作为商业验收依据。

## 方案选择

### 方案 A：逐个手写 303 个 `WX_*` 方法

优点是名字最接近 Puerts。缺点是工作量巨大，重复多，容易把 Unity 专属语义搬进 Godot，也难长期维护微信 API 变化。

### 方案 B：生成 303 方法清单，统一兼容调用层承接

从 Puerts `unity-sdk/sdk.js` 提取真实 `WX_*` 方法名，生成 `wx-api-methods.js`。`wx-api.js` 提供 `methods`、`hasMethod`、`invoke` 和同名函数，负责把 `WX_ShowToast`、`WX_GetSystemInfoSync`、`WX_OnShow`、`WX_DownloadTaskAbort` 等入口归一到微信 API、管理器 API、任务 API或明确未支持错误。

优点是覆盖面可被自动验证，后续微信 API 变化时只需要刷新方法清单和补特殊映射。缺点是少数复杂 API 仍需要专属模块承担深度语义。

### 方案 C：仅更新矩阵，把低频能力继续后置

优点是改动小。缺点是不能满足“整个商业级”的目标。

推荐方案 B，并对广告、云、蓝牙、Socket、传感器、游戏圈、聊天等高风险平台模块补专属包装。这样既关闭矩阵，又不把 Godot SDK 变成 Unity SDK 的照搬。

## 架构设计

### 通用核心层

新增：

- `response.js`：统一 `ok/fail`、错误归一、同步/异步微信 API 包装、事件注册结果。
- `util.js`：路径、对象、数值、字符串、安全 key 等工具。
- `utils.js`：事件注册、生命周期对象包装、能力检测辅助。
- `canvas-context.js`：Canvas 2D/WebGL context 生命周期包装，提供 `createCanvasContext`、`getContext`、`destroyContext`、`createImageData`、`createPath2D`，并拒绝业务绘制计划。

这些模块会被后续平台能力共用，避免每个文件重复造响应格式。

### `WX_*` 兼容面

新增：

- `wx-api-methods.js`：由 Puerts `sdk.js` 提取出的 303 个方法名和基础分组。
- `wx-api.js`：兼容调用层。

`wx-api.js` 规则：

- `hasMethod(name)`：判断是否属于 Puerts 参考入口。
- `invoke(name, payload)`：按方法名归一调用微信 API，返回 SDK 响应结构。
- `createFunctionTable()`：返回 303 个同名函数，供业务层或兼容层按 Puerts 名称调用。
- `getCoverage()`：输出方法总数、已声明数、分组和缺失映射，用于最终门禁。

通用映射规则：

- `WX_ShowToast` -> `wx.showToast`
- `WX_GetSystemInfoSync` -> `wx.getSystemInfoSync`
- `WX_OnShow` -> `wx.onShow`
- `WX_OffShow` -> `wx.offShow`
- `WX_UpdateManagerApplyUpdate` -> `sdk.update.getUpdateManager().value.applyUpdate()`
- `WX_DownloadTaskAbort` -> task registry 中的 `abort`

复杂 API 可以先由专属模块提供对象化能力，再由 `wx-api.js` 转发。

### 平台扩展层

新增或补齐：

- `ad.js`：广告对象包装和 feedback button 包装。
- `cloud.js`：云能力初始化、函数调用、数据库/存储能力检测。
- `bluetooth/index.js`：蓝牙和 BLE 基础 API、事件注册注销。
- `TCPSocket/index.js`、`UDPSocket/index.js`：Socket 对象生命周期、send/close/on/off。
- `gyroscope/index.js`：陀螺仪、加速度计、罗盘、设备方向/运动监听。
- `game-club.js`：游戏圈按钮与数据接口。
- `chat.js`：VoIP/chat 进入、退出、静音配置、事件注册注销。

这些模块必须支持：

- `isSupported()` 或能力检测。
- 微信 API 缺失时返回失败，不抛未处理异常。
- mock 成功路径回归。
- 事件注册返回可调用的注销函数。

### 最终验收层

新增：

- `tests/wechat-commercial-final-acceptance.cjs`
- npm 脚本 `test:wechat-commercial-final-acceptance`
- `STAGE_D`、`STAGE_E` SDK manifest 字段
- release report 最终验收章节

最终门禁要求：

- Puerts 差距矩阵中“必须实现”数量为 0。
- Puerts 差距矩阵中“微信平台通用但后置”数量为 0。
- `wxApi.methods.length === 303`。
- `sdk.getSnapshot().stageE.commercialAcceptance === true`。
- 包 manifest 和 release report 都包含 `stageE`。
- 禁止关键词扫描无业务重绘、marker、DirectVisual 正向实现。
- `test:wechat-minigame-package` 和 `test:wechat-commercial-release` 仍通过。

## 验收口径

只有下面命令全部 fresh 通过后，才通知用户做“整个微信商业级最终验收”：

- `npm run test:wechat-commercial-final-acceptance`
- `npm run test:godot-wechat-sdk`
- `npm run test:wechat-core-api-stage-b`
- `npm run test:wechat-media-resource-stage-c`
- `npm run test:puerts-commercial-gap`
- `npm run test:wechat-minigame-package`
- `npm run test:wechat-commercial-release`
- `npm run test:superpowers-workflow`
- `git diff --check`

## 风险

- `WX_*` 兼容面数量大，必须由 Puerts 参考真实提取，不能手写遗漏。
- 部分微信平台能力在 DevTools 或游客 appid 下不可用，必须以能力检测和失败结果表达，不能伪造成功。
- Canvas context 必须服务引擎宿主和工具 API，不允许变成微信侧游戏重绘入口。
- release report 可以在最终门禁通过后声明微信商业级可验收，但仍要说明这是微信平台，不包含抖音等其它平台。

## 自检结论

本设计把当前剩余 13 行非终态矩阵能力全部纳入最终收口，并把 Puerts `sdk.js` 的 303 个 `WX_*` 方法纳入自动覆盖门禁。实施完成并通过最终门禁后，才能通知用户进入整个微信商业级最终验收。
