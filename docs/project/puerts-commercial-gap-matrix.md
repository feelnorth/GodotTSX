# Puerts 商业级差距矩阵

> 本文档由 `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs` 生成。不要手工改矩阵内容；如需调整分类，修改脚本中的显式分类表。

## 商业级结论

当前状态：微信平台 SDK/API 矩阵仍未达到商业闭合。

Puerts 参考包 303 个 `WX_*` 入口当前只允许标记为方法表覆盖；方法表覆盖不等于真实实现，也不能单独作为 SDK/API 商业闭合证据。

## 输入基线

- Puerts SDK：`puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame/unity-sdk`
- Godot SDK：`wechat-host/godot-sdk`
- Puerts SDK 文件数：49
- 当前 Godot SDK 文件数：44
- Puerts `sdk.js` 入口数：303
- 待实现缺口数：0
- Godot 替代数：8
- 方法表覆盖数：1
- 平台不支持明确失败数：2

## Puerts `WX_*` 能力分组

### 系统/生命周期/日志/更新

- 数量：58
- 示例：`WX_RequestMidasPayment`、`WX_RequestMidasPaymentGameItem`、`WX_RequestSubscribeLiveActivity`、`WXFeedbackButtonSetProperty`、`WX_AddCard`、`WX_CheckIsAddedToMyMiniProgram`、`WX_CreateFeedbackButton`、`WX_ExitMiniProgram`、`WX_FeedbackButtonDestroy`、`WX_FeedbackButtonHide`、`WX_FeedbackButtonOffTap`、`WX_FeedbackButtonOnTap`

### 文件/存储/任务对象

- 数量：18
- 示例：`WX_ChooseMessageFile`、`WX_DownloadFile`、`WX_DownloadTaskAbort`、`WX_DownloadTaskOffHeadersReceived`、`WX_DownloadTaskOffProgressUpdate`、`WX_DownloadTaskOnHeadersReceived`、`WX_DownloadTaskOnProgressUpdate`、`WX_GetStorageInfo`、`WX_GetStorageInfoSync`、`WX_GetUserInteractiveStorage`、`WX_OffInteractiveStorageModified`、`WX_OnInteractiveStorageModified`

### 输入/窗口/设备传感

- 数量：52
- 示例：`WX_ExitPointerLock`、`WX_GetScreenBrightness`、`WX_GetWindowInfo`、`WX_HideKeyboard`、`WX_IsPointerLocked`、`WX_OffAccelerometerChange`、`WX_OffCompassChange`、`WX_OffDeviceMotionChange`、`WX_OffDeviceOrientationChange`、`WX_OffKeyDown`、`WX_OffKeyUp`、`WX_OffKeyboardComplete`

### 账号/授权/隐私/设置

- 数量：18
- 示例：`WX_AuthPrivateMessage`、`WX_Authorize`、`WX_CheckSession`、`WX_GetAppAuthorizeSetting`、`WX_GetPrivacySetting`、`WX_GetSetting`、`WX_GetSystemSetting`、`WX_GetUserCurrentGameliveInfo`、`WX_GetUserGameLiveDetails`、`WX_GetUserInfo`、`WX_GetUserRecentGameLiveInfo`、`WX_Login`

### 社交/开放数据/分享

- 数量：29
- 示例：`WX_CheckGameLiveEnabled`、`WX_GetGameClubData`、`WX_GetGameLiveState`、`WX_GetShareInfo`、`WX_HideShareMenu`、`WX_OffAddToFavorites`、`WX_OffGameLiveStateChange`、`WX_OffHandoff`、`WX_OffShareTimeline`、`WX_OnAddToFavorites`、`WX_OnAddToFavorites_Resolve`、`WX_OnGameLiveStateChange`

### 媒体/音视频/图像/字体

- 数量：28
- 示例：`WX_GetScreenRecordingState`、`WX_ChooseImage`、`WX_ChooseMedia`、`WX_CompressImage`、`WX_CreateImageData`、`WX_CreateVideoDecoder`、`WX_FaceDetect`、`WX_GetAvailableAudioSources`、`WX_GetTextLineHeight`、`WX_InitFaceDetect`、`WX_LoadFont`、`WX_OffAudioInterruptionBegin`

### 网络/连接/云/通信

- 数量：56
- 示例：`WX_OpenSystemBluetoothSetting`、`WX_CloseBLEConnection`、`WX_CloseBluetoothAdapter`、`WX_CreateBLEConnection`、`WX_CreateBLEPeripheralServer`、`WX_ExitVoIPChat`、`WX_GetBLEDeviceCharacteristics`、`WX_GetBLEDeviceRSSI`、`WX_GetBLEDeviceServices`、`WX_GetBLEMTU`、`WX_GetBeacons`、`WX_GetBluetoothAdapterState`

### 其它平台能力

- 数量：44
- 示例：`WX_CreatePath2D`、`WX_GetAccountInfoSync`、`WX_GetAppBaseInfo`、`WX_GetBackgroundFetchData`、`WX_GetBackgroundFetchToken`、`WX_GetChannelsLiveInfo`、`WX_GetChannelsLiveNoticeInfo`、`WX_GetDeviceInfo`、`WX_GetExptInfoSync`、`WX_GetExtConfig`、`WX_GetExtConfigSync`、`WX_GetFuzzyLocation`

## 模块差距矩阵

| Puerts 模块 | Godot 对应 | 状态 | 优先级 | 能力 | 验收证据 |
| --- | --- | --- | --- | --- | --- |
| `TCPSocket/index.js` | TCPSocket/index.js | 真实实现 | P3 | TCP/UDP | Stage D/E TCP socket facade regression |
| `UDPSocket/index.js` | UDPSocket/index.js | 真实实现 | P3 | TCP/UDP | Stage D/E UDP socket facade regression |
| `ad.js` | ad.js | 真实实现 | P3 | 广告 | Stage D/E rewarded video, interstitial, banner, custom ad facade regression |
| `audio/common.js` | 不实现 Unity 音频内部结构 | 平台不支持明确失败 | P3 | Unity 专属音频内部状态 | 以 Godot 音频桥接替代，不复制 Unity 运行时假设 |
| `audio/const.js` | 不实现 Unity 音频内部常量 | 平台不支持明确失败 | P3 | Unity 专属音频常量 | 以 Godot 音频桥接替代，不复制 Unity 运行时假设 |
| `audio/index.js` | audio/index.js | 真实实现 | P0 | 基础音频 | 音频创建与销毁回归 |
| `audio/inner-audio.js` | audio/index.js | 真实实现 | P2 | 音频工程化 | Stage C inner audio lifecycle/store/event regression |
| `audio/store.js` | audio/index.js | 真实实现 | P2 | 音频工程化 | Stage C audio store get/list/destroy regression |
| `audio/unity-audio.js` | audio/index.js Godot audio replacement | Godot 替代 | P2 | Unity audio replacement | Godot audio lifecycle replaces Unity audio internals |
| `audio/utils.js` | audio/index.js | 真实实现 | P2 | 音频工程化 | Stage C audio event and interruption regression |
| `authorize.js` | auth.js | 真实实现 | P1 | 授权 | 授权未支持路径和 wx.authorize 回归 |
| `bluetooth/index.js` | bluetooth/index.js | 真实实现 | P3 | 蓝牙 | Stage D/E Bluetooth adapter and BLE facade regression |
| `camera.js` | media/camera.js | 真实实现 | P2 | 相机 | 媒体相机能力检测 |
| `canvas-context.js` | canvas-context.js | 真实实现 | P1 | Canvas 2D/WebGL 上下文管理 | Stage E context lifecycle and business redraw guard regression |
| `canvas.js` | canvas.js | 真实实现 | P0 | Canvas/WebGL 宿主辅助 | Canvas 视口和上下文回归，禁止业务重绘 |
| `chat.js` | chat.js | 真实实现 | P3 | 聊天/VoIP | Stage D/E VoIP chat facade regression |
| `cloud.js` | cloud.js | 真实实现 | P3 | 云能力 | Stage D/E cloud function, file and database facade regression |
| `conf.js` | Godot 包与运行时配置 | Godot 替代 | P1 | 配置 | manifest 与发布报告 |
| `file-info.js` | file-info.js + cache.js | 真实实现 | P1 | 资源元信息 | Stage C file-info sha256 size cacheKey regression |
| `fix.js` | Godot Web 运行时修补集中到 adapter/template | Godot 替代 | P1 | 运行时修补 | Godot Web 模板门禁 |
| `font/fix-cmap.js` | font/index.js Godot font facade replacement | Godot 替代 | P2 | 字体 | Unity font raw data repair is replaced by Godot font facade |
| `font/index.js` | font/index.js | 真实实现 | P2 | 字体 | Stage C font load lineHeight measureText regression |
| `font/read-metrics.js` | font/index.js Godot font facade replacement | Godot 替代 | P2 | 字体 | Stage C lineHeight/measureText replaces Unity metrics read |
| `font/split-sc.js` | font/index.js Godot font facade replacement | Godot 替代 | P2 | 字体 | Unity TTC split path is replaced by Godot font facade |
| `font/util.js` | font/index.js | 真实实现 | P2 | 字体 | Stage C font utility facade regression |
| `fs.js` | fs.js | 真实实现 | P0 | 文件系统 | SDK fs/resource/cache 回归 |
| `game-club.js` | game-club.js | 真实实现 | P3 | 游戏圈 | Stage D/E game club button and data facade regression |
| `game-recorder.js` | media/game-recorder.js | 真实实现 | P2 | 游戏录屏 | Stage C game recorder lifecycle regression |
| `gyroscope/index.js` | gyroscope/index.js | 真实实现 | P3 | 陀螺仪/设备传感 | Stage D/E gyroscope, accelerometer, compass and device motion facade regression |
| `index.js` | index.js | 真实实现 | P0 | SDK 初始化 | SDK 挂载、manifest、包结构测试 |
| `logger.js` | logger.js + update.js | 真实实现 | P1 | 日志管理 | LogManager、RealtimeLogManager、UpdateManager 阶段 B 回归 |
| `mobileKeyboard/index.js` | keyboard.js | 真实实现 | P1 | 键盘输入 | show/hide/update 与键盘事件注册注销阶段 B 回归 |
| `module-helper.js` | Godot 运行时分发器待矩阵化 | Godot 替代 | P0 | 运行时消息桥 | Godot PAPI 调度器与 TS Behaviour 回归 |
| `open-data.js` | open-data.js | 真实实现 | P1 | 开放数据 | postMessage、sharedCanvas、show/hide 阶段 B 回归 |
| `recorder.js` | media/recorder.js | 真实实现 | P2 | 录音 | 媒体录音能力检测 |
| `resType.js` | res-type.js + resource.js | 真实实现 | P1 | 资源类型 | Stage C package remote user cache temp data path matrix |
| `resTypeOther.js` | res-type.js + resource.js | 真实实现 | P1 | 资源类型 | Stage C resource type supplemental matrix |
| `response.js` | response.js | 真实实现 | P1 | 通用响应格式 | Stage E response ok/fail/error normalization regression |
| `sdk.js` | sdk.js + wx-api.js + wx-api-methods.js | 方法表覆盖 | P0 | 系统信息与生命周期、任务对象、日志、更新管理、键盘、开放数据、303 个 Puerts WX_* 入口 | Stage E final acceptance covers SDK aggregation and Puerts WX API surface; method table coverage is not standalone commercial closure |
| `share.js` | share.js | 真实实现 | P1 | 分享 | 分享能力检测与未支持路径测试 |
| `storage.js` | storage.js | 真实实现 | P0 | 本地存储 | storage JSON 边界测试 |
| `texture.js` | texture.js | Godot 替代 | P2 | 纹理 | Stage C texture resource plan and business redraw guard |
| `touch/index.js` | touch/index.js | 真实实现 | P0 | 触摸输入 | 触摸事件归一化测试 |
| `upload-file.js` | network.js task wrapper | 真实实现 | P1 | 任务对象 | 上传任务 id、abort、headers/progress 阶段 B 回归 |
| `userinfo.js` | user.js | 真实实现 | P1 | 用户信息 | 用户资料回归 |
| `util.js` | util.js | 真实实现 | P1 | 通用工具 | Stage E utility facade regression |
| `utils.js` | utils.js | 真实实现 | P1 | 事件注册与生命周期辅助 | Stage E event/lifecycle utility facade regression |
| `video.js` | media/video.js | 真实实现 | P2 | 视频 | 媒体视频能力检测 |
| `video/index.js` | media/video-decoder.js | 真实实现 | P2 | 视频解码 | Stage C video decoder lifecycle regression |

## 能力摘要

- 系统信息与生命周期：阶段 B 真实实现 show/hide、resize、memory warning、launch/enter options、system/window/device info。
- 任务对象：阶段 B 真实实现 request/download/upload 的 id、abort、progress、headers、事件注销。
- 键盘输入：阶段 B 真实实现 show/hide/update、input/confirm/complete/height change。
- 开放数据：阶段 B 真实实现 postMessage、sharedCanvas、show/hide。
- 广告、云能力、蓝牙、TCP/UDP：阶段 D 已纳入微信扩展平台能力门面。
- 字体、纹理、游戏录屏、视频解码：阶段 C 已按 Godot 替代路径补齐。

## 后续实施顺序

1. 阶段 B：商业核心 API 已补齐。
2. 阶段 C：媒体与资源工程化已补齐。
3. 阶段 D：扩展平台能力与跨平台抽象准备已补齐。
4. 阶段 E：微信商业验收流程已接入；303 个 WX_* 当前仅为方法表覆盖，SDK/API 商业闭合未达成。

## 商业边界

- 微信侧不写游戏业务逻辑。
- 不做 canvas 业务重绘。
- 不把 marker、DirectVisual 或验证回退当商业成果。
- 不复制 Unity 专属运行时假设；Unity 专属能力必须标成不实现或 Godot 替代。
- 每次声明阶段通过前，必须先跑本矩阵门禁和对应阶段测试。
