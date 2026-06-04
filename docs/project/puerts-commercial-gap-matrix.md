# Puerts 商业级差距矩阵

> 本文档由 `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs` 生成。不要手工改矩阵内容；如需调整分类，修改脚本中的显式分类表。

## 商业级结论

当前状态：微信平台 SDK/API 能力矩阵门禁已闭合；这只代表微信平台 SDK/API 维度对齐 Puerts，不代表整个跨平台最终商业闭合。

Puerts 参考包 303 个 `WX_*` 入口已完成语义分级：真实语义 295 个，Godot 替代 5 个，平台不支持明确失败 3 个，方法表覆盖 0 个。方法表覆盖不等于真实实现，当前 methodTableOnly=0。

## 输入基线

- Puerts SDK：`puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame/unity-sdk`
- Godot SDK：`wechat-host/godot-sdk`
- Puerts SDK 文件数：49
- 当前 Godot SDK 文件数：44
- Puerts `WX_*` 入口数：303
- 待实现缺口数：0
- Godot 替代数：8
- 方法表覆盖数：0
- 平台不支持明确失败数：2

## 模块差距矩阵

| Puerts 模块 | Godot 对应 | 状态 | 优先级 | 能力 | 验收证据 |
| --- | --- | --- | --- | --- | --- |
| `TCPSocket/index.js` | TCPSocket/index.js | 真实实现 | P1 | 平台能力 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `UDPSocket/index.js` | UDPSocket/index.js | 真实实现 | P1 | 平台能力 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `ad.js` | ad.js | 真实实现 | P1 | 平台能力 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `audio/common.js` | 不实现 Unity 音频内部结构 | 平台不支持明确失败 | P3 | Unity 专属音频内部状态 | 以 Godot 音频桥接替代，不复制 Unity 运行时假设 |
| `audio/const.js` | 不实现 Unity 音频内部常量 | 平台不支持明确失败 | P3 | Unity 专属音频常量 | 以 Godot 音频桥接替代，不复制 Unity 运行时假设 |
| `audio/index.js` | audio/index.js | 真实实现 | P1 | 基础音频 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `audio/inner-audio.js` | audio/index.js | 真实实现 | P1 | 音频工程化 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `audio/store.js` | audio/index.js | 真实实现 | P1 | 音频工程化 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `audio/unity-audio.js` | audio/index.js Godot audio replacement | Godot 替代 | P2 | Unity audio replacement | Godot 音频生命周期替代 Unity 音频内部实现 |
| `audio/utils.js` | audio/index.js | 真实实现 | P1 | 音频工程化 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `authorize.js` | auth.js | 真实实现 | P1 | 授权 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `bluetooth/index.js` | bluetooth/index.js | 真实实现 | P1 | 蓝牙 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `camera.js` | media/camera.js | 真实实现 | P1 | 相机 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `canvas-context.js` | canvas-context.js | 真实实现 | P1 | Canvas 2D/WebGL 上下文管理 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `canvas.js` | canvas.js | 真实实现 | P1 | Canvas/WebGL 宿主辅助 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `chat.js` | chat.js | 真实实现 | P1 | 聊天/VoIP | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `cloud.js` | cloud.js | 真实实现 | P1 | 云能力 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `conf.js` | Godot 包与运行时配置 | Godot 替代 | P2 | 配置 | manifest 与发布报告 |
| `file-info.js` | file-info.js + cache.js | 真实实现 | P1 | 资源元信息 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `fix.js` | Godot Web 运行时修补集中到 adapter/template | Godot 替代 | P2 | 运行时修补 | Godot Web 模板门禁 |
| `font/fix-cmap.js` | font/index.js Godot font facade replacement | Godot 替代 | P2 | 字体 | Unity 字体原始数据修复由 Godot font facade 替代 |
| `font/index.js` | font/index.js | 真实实现 | P1 | 字体 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `font/read-metrics.js` | font/index.js Godot font facade replacement | Godot 替代 | P2 | 字体 | Stage C lineHeight/measureText 替代 Unity metrics 读取 |
| `font/split-sc.js` | font/index.js Godot font facade replacement | Godot 替代 | P2 | 字体 | Unity TTC split 路径由 Godot font facade 替代 |
| `font/util.js` | font/index.js | 真实实现 | P1 | 平台能力 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `fs.js` | fs.js | 真实实现 | P0 | 文件系统 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `game-club.js` | game-club.js | 真实实现 | P1 | 游戏圈 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `game-recorder.js` | media/game-recorder.js | 真实实现 | P1 | 游戏录屏 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `gyroscope/index.js` | gyroscope/index.js | 真实实现 | P1 | 陀螺仪/设备传感 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `index.js` | index.js | 真实实现 | P0 | SDK 初始化 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `logger.js` | logger.js + update.js | 真实实现 | P1 | 日志管理 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `mobileKeyboard/index.js` | keyboard.js | 真实实现 | P1 | 键盘输入 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `module-helper.js` | Godot PAPI 调度器与 TS Behaviour runtime | Godot 替代 | P2 | 运行时消息桥 | Godot PAPI 调度器与 TS Behaviour 回归 |
| `open-data.js` | open-data.js | 真实实现 | P1 | 开放数据 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `recorder.js` | media/recorder.js | 真实实现 | P1 | 录音 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `resType.js` | res-type.js + resource.js | 真实实现 | P1 | 资源类型 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `resTypeOther.js` | res-type.js + resource.js | 真实实现 | P1 | 资源类型 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `response.js` | response.js | 真实实现 | P1 | 通用响应格式 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `sdk.js` | sdk.js + wx-api.js + wx-api-methods.js | 真实实现 | P0 | 系统信息与生命周期、任务对象、日志、更新管理、键盘、开放数据、303 个 Puerts WX_* 入口 | Stage E final acceptance + wxApiSemanticCoverage：303 个 WX_*，semantic=295，Godot 替代=5，平台明确失败=3，methodTableOnly=0 |
| `share.js` | share.js | 真实实现 | P1 | 分享 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `storage.js` | storage.js | 真实实现 | P0 | 本地存储 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `texture.js` | texture.js | Godot 替代 | P2 | 纹理 | Stage C texture resource plan and business redraw guard |
| `touch/index.js` | touch/index.js | 真实实现 | P0 | 触摸输入 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `upload-file.js` | network.js task wrapper | 真实实现 | P1 | 任务对象 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `userinfo.js` | user.js | 真实实现 | P1 | 用户信息 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `util.js` | util.js | 真实实现 | P1 | 通用工具 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `utils.js` | utils.js | 真实实现 | P1 | 事件注册与生命周期辅助 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `video.js` | media/video.js | 真实实现 | P1 | 视频 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |
| `video/index.js` | media/video-decoder.js | 真实实现 | P1 | 视频解码 | 对应 SDK 回归、包体 manifest 或阶段 B/C/D/E 门禁 |

## 能力摘要

- 系统信息与生命周期：阶段 B 真实实现 show/hide、resize、memory warning、launch/enter options、system/window/device info。
- 任务对象：阶段 B 真实实现 request/download/upload 的 id、abort、progress、headers、事件注销。
- 键盘输入：阶段 B 真实实现 show/hide/update、input/confirm/complete/height change。
- 开放数据：阶段 B 真实实现 postMessage、sharedCanvas、show/hide。
- 广告、云能力、蓝牙、TCP/UDP：阶段 D 已纳入微信扩展平台能力门面。
- 字体、纹理、游戏录屏、视频解码：阶段 C 已按 Godot 替代路径补齐。
- Puerts WX API：303 个入口已完成语义分级与代表性行为回归；`WXFeedbackButtonSetProperty`、`WX_OnMessage`、`WX_OnBackgroundFetchData` 和 Resolve 类回调已补齐。

## 后续实施顺序

1. 阶段 B：商业核心 API 已补齐。
2. 阶段 C：媒体与资源工程化已补齐。
3. 阶段 D：扩展平台能力与跨平台抽象准备已补齐。
4. 阶段 E：微信 SDK/API 门禁已闭合；最终商业闭合仍必须等待全部目标平台证据、启动诊断人工采样和 iOS/macOS 验收。

## 商业边界

- 微信侧不写游戏业务逻辑。
- 不做 canvas 业务重绘。
- 不把 marker、DirectVisual 或验证回退当商业成果。
- 不复制 Unity 专属运行时假设；Unity 专属能力必须标成不实现或 Godot 替代。
- 每次声明阶段通过前，必须先跑本矩阵门禁和对应阶段测试。
