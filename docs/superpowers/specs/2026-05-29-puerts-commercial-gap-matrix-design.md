# Puerts 商业级差距矩阵设计

## 背景

当前 Godot 微信小游戏链路已经具备 `godot-sdk/`、微信包生成、远程资源、商业 release report、TS Behaviour/PAPI 和商业边界回归，但这只能说明商业主链路已经建立，不能说明已经达到 Puerts 那种跨平台商业级方案。

Puerts 微信小游戏参考包中的 `unity-sdk/` 是成熟平台能力层。它不仅有 `fs/storage/audio/touch/share/userinfo` 等基础模块，还包含广告、开放数据、云、蓝牙、TCP/UDP、键盘、陀螺仪、字体、纹理、视频解码、游戏录屏、更新管理、日志管理、系统信息、生命周期事件、任务对象管理等大量商业能力。当前 `godot-sdk/` 仍是首批商业主干模块，API 覆盖、类型边界、任务对象、发布验收和跨平台抽象都还需要继续补齐。

本阶段目标不是宣称完成，而是建立一张可执行的 Puerts 商业能力差距矩阵，并据此拆分后续实现任务。后续所有阶段都必须围绕该矩阵推进，未达到矩阵定义的商业级验收前，不使用“完整完成”“最终验收通过”等表述。

## 目标

- 以 Puerts `unity-sdk/` 的真实目录、模块和 `WX_*` 公开入口为参考基线，建立中文差距矩阵。
- 明确每个能力属于“必须实现”“Godot 替代实现”“微信平台通用但后置”“Unity 专属不实现”哪一类。
- 按商业优先级拆成后续实现阶段，而不是零散补接口。
- 明确每个阶段的验收证据：单测、包结构、manifest、release report、商业边界、中文文档。
- 继续坚持微信侧不写游戏业务逻辑，不做画布业务重绘，不把 marker、DirectVisual 或 validation fallback 当商业成果。
- 后续仍先做微信商业级，微信商业级跑通后再抽象抖音等其它小游戏平台。

## 非目标

- 不在本阶段实现新的 SDK API。
- 不直接复制 Unity 专属接口、Unity wasm memory、Unity data/code package 加载器、`WXWASMSDK`、Unity namespace 或 C# bridge 假设。
- 不把当前首批 `godot-sdk/` 包装成“完整商业级”。
- 不启动抖音、QQ、快手等其它平台实现。
- 不以 demo、MVP、阶段性 smoke gate 作为最终商业级定义。

## 现状对比

### Puerts 参考能力

参考目录：

```text
puerts/puerts_unity_webgl_demo/build-minigame/2_Basketball/minigame/unity-sdk/
```

已观察到的模块包括：

- 基础入口：`index.js`、`sdk.js`、`module-helper.js`、`utils.js`、`util.js`、`conf.js`、`fix.js`、`response.js`
- 文件与资源：`fs.js`、`file-info.js`、`resType.js`、`resTypeOther.js`、`upload-file.js`
- 存储：`storage.js`
- 画布与纹理：`canvas.js`、`canvas-context.js`、`texture.js`
- 输入：`touch/index.js`、`mobileKeyboard/index.js`
- 音频：`audio/index.js`、`audio/common.js`、`audio/const.js`、`audio/inner-audio.js`、`audio/store.js`、`audio/unity-audio.js`、`audio/utils.js`
- 用户与授权：`authorize.js`、`userinfo.js`
- 分享与开放数据：`share.js`、`open-data.js`、`game-club.js`
- 广告：`ad.js`
- 媒体：`video.js`、`video/index.js`、`camera.js`、`recorder.js`、`game-recorder.js`
- 字体：`font/index.js`、`font/fix-cmap.js`、`font/read-metrics.js`、`font/split-sc.js`、`font/util.js`
- 网络与通信：`TCPSocket/index.js`、`UDPSocket/index.js`、`bluetooth/index.js`、`chat.js`、`cloud.js`
- 设备：`gyroscope/index.js`
- 日志、更新和系统能力：集中在 `sdk.js` 的 `WX_*` 入口中

Puerts `sdk.js` 中存在约 300 个 `WX_*` 级入口。Godot 方案不需要照搬 Unity 专用命名，但需要覆盖商业项目需要的平台能力边界。

### 当前 Godot SDK 能力

当前目录：

```text
wechat-host/godot-sdk/
```

已具备：

- `index.js`
- `sdk.js`
- `capabilities.js`
- `diagnostics.js`
- `logger.js`
- `fs.js`
- `resource.js`
- `cache.js`
- `storage.js`
- `network.js`
- `canvas.js`
- `touch/index.js`
- `audio/index.js`
- `auth.js`
- `user.js`
- `share.js`
- `media/video.js`
- `media/recorder.js`
- `media/camera.js`

当前差距不是“有没有 SDK 目录”，而是“是否具备 Puerts 级商业能力覆盖、类型边界、任务对象、生命周期与长期可维护发布验收”。

## 差距分类规则

差距矩阵中的每一项必须归入以下四类之一。

### 必须实现

商业微信小游戏常用、Puerts 已覆盖、Godot 游戏也需要直接使用或间接依赖的能力。包括但不限于：

- 系统信息、窗口信息、生命周期、错误和内存告警
- request、download、upload 及任务对象
- 文件系统、缓存、远程资源、storage
- touch、keyboard、audio
- user/auth/share/open-data
- logger、realtime logger、update manager
- media recorder、game recorder、camera、video

### Godot 替代实现

Puerts 中存在，但实现方式与 Unity 强相关；Godot 需要提供等价职责，不复制 Unity 假设。包括：

- `module-helper.js` 对 Unity message bridge 的调用
- `texture.js` 与 Unity 纹理上传路径
- `audio/unity-audio.js`
- Unity canvas scale 与 Unity namespace 初始化
- Unity data/code package 相关 glue

### 微信平台通用但后置

商业项目可能用到，但不是微信商业主链路第一优先级。包括：

- ad
- cloud
- bluetooth
- TCP/UDP socket
- gyroscope/device motion/compass
- game club
- chat/VoIP
- advanced video decoder

这些能力必须进入矩阵和长期计划，不能从目标中消失。

### Unity 专属不实现

只服务 Unity runtime 或 C# bridge 的内容，不进入 Godot SDK。包括：

- Unity 版本判断
- Unity C# message callback 名称
- Unity wasm memory、IL2CPP、Unity plugin manager
- `GameGlobal.WXWASMSDK` 作为 Unity SDK 对象的原样复制

如果商业项目需要相同能力，应设计 Godot 命名和 Godot runtime 边界，而不是伪装成 Unity。

## 分阶段设计

### 阶段 A：差距矩阵与门禁文档

产物：

- `docs/project/puerts-commercial-gap-matrix.md`
- 差距矩阵生成或校验脚本
- SDK 能力 manifest 字段设计修订
- 后续实施计划

验收：

- 矩阵列出 Puerts `unity-sdk/` 文件、当前 Godot 对应模块、状态、优先级、验收证据。
- 矩阵明确所有未实现能力，不允许用“后续补充”空泛带过。
- 文档全中文。
- 不改业务逻辑，不新增 SDK API。

### 阶段 B：商业核心 API 补齐

优先补齐高频商业能力：

- `system/lifecycle`：show/hide、window resize、memory warning、system/window/device info、launch/enter options、error/unhandled rejection。
- `task`：download task、upload task、request task 的 id、abort、progress、headers、事件注销。
- `logger/update`：LogManager、RealtimeLogManager、UpdateManager。
- `keyboard`：show/hide/update、input/confirm/complete/height change。
- `open-data/user/auth/share`：开放数据、用户、授权、分享、收藏、转发相关入口。

验收：

- SDK 单测覆盖每个模块。
- 生成包包含模块并写入 manifest。
- release report 展示能力矩阵。
- 不出现篮球业务、业务重绘、marker fallback、DirectVisual。

### 阶段 C：媒体与资源工程化

补齐商业项目常见媒体和资源能力：

- audio store、inner audio lifecycle、统一错误与中断事件。
- camera、recorder、game recorder、video、video decoder。
- font、texture、image/media choose/save/compress。
- file-info、resource type、cache manifest、hash/size 校验。

验收：

- 媒体对象有 create/destroy/event/off/错误路径测试。
- 文件资源路径覆盖包内、远程、user data、缓存。
- 真机或 DevTools 验收输出证据，不把 unsupported 静默当成功。

### 阶段 D：扩展平台能力与跨平台抽象准备

补齐低频但 Puerts 有的微信平台能力：

- ad
- cloud
- bluetooth
- TCP/UDP socket
- gyroscope、accelerometer、compass、device motion
- game club、chat、VoIP

同时设计平台抽象边界，为抖音等平台预留目录和能力声明，但不实现抖音。

验收：

- 每个模块都有能力检测、unsupported 错误、基础成功路径 mock。
- manifest 区分 platform capability 与 runtime capability。
- 文档说明微信实现与未来平台抽象的边界。

### 阶段 E：商业验收矩阵

将所有阶段纳入统一商业验收：

- `npm run test:godot-wechat-sdk`
- `npm run test:wechat-minigame-package`
- `npm run test:wechat-commercial-release`
- `npm run test:exports`
- 微信 DevTools 预览与运行日志
- 真机证据包
- SDK 禁止业务逻辑关键词扫描
- Puerts 差距矩阵状态检查

验收口径：

只有当差距矩阵中“必须实现”和当前阶段承诺项全部通过，才允许说“该阶段通过”。只有微信商业矩阵全部通过后，才允许进入其它平台抽象阶段。未完成前不得说“完整商业级完成”。

## 文档和提交规则

- 所有新增文档必须中文。
- 每个阶段必须有独立提交。
- 每个阶段必须先有 spec 和 plan，再实现。
- 每个阶段必须经过 Superpowers review gate。
- 任何“看起来够了”的判断都必须回到差距矩阵核对。

## 风险

- Puerts `sdk.js` API 数量很大，如果直接照搬会污染 Godot 边界。应按职责和商业优先级重建，而不是逐行克隆。
- 微信平台 API 中有大量低频能力，必须进入矩阵，但不应阻塞微信商业主链路核心能力。
- Godot Web runtime 与 Unity WebGL runtime 差异很大，资源、纹理、音频和 wasm 启动路径必须标注为 Godot 替代实现。
- 如果没有矩阵门禁，后续很容易再次误把首批 SDK 当完整商业级。

## 自检结论

本设计只定义差距矩阵和后续阶段，不声明当前项目已经达到 Puerts 商业级。后续第一步应编写实施计划，先生成 `docs/project/puerts-commercial-gap-matrix.md` 和矩阵校验脚本，再按矩阵推进商业 API 补齐。
