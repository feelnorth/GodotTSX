# 抖音 Puerts-like 商业级能力对齐设计

## 背景

当前 `main` 已完成两个重要阶段：

- 微信侧已经按 Puerts reference 闭合：`wechat-host/godot-sdk` 覆盖 Puerts 参考包 303 个 `WX_*` 入口，`docs/project/puerts-commercial-gap-matrix.md` 中微信必须实现项已清零。
- 跨平台基线已经建立：`mini-game-host/shared-sdk`、`douyin-host/godot-sdk`、抖音 adapter、抖音包生成器、抖音商业发布报告和 `docs/project/mini-game-platform-commercial-matrix.md` 已通过门禁。

但这还不是“Puerts 那种跨平台商业级方案”的终点。当前抖音侧只有基础 SDK 面：生命周期、storage、network、canvas、touch、audio 和开放能力显式失败路径。它可以证明第二平台包结构和平台契约跑通，但还不能证明抖音具备微信同等级商业能力覆盖。

下一阶段应纵向补齐抖音，而不是横向新增 QQ、快手等薄平台。否则项目会变成多个“可打包 demo”，而不是一个可长期商业维护的跨平台小游戏 SDK。

资料基线：

- 抖音小游戏官方开发指南说明小游戏入口和配置由 `game.js`、`game.json`、`project.config.json` 等文件组成，运行环境通过 `tt` 宿主 API 提供能力。
- 本项目必须继续坚持：平台侧只做宿主 API 适配、资源加载、运行时兼容和诊断，不写 Godot/TS 游戏业务逻辑。

## 目标

- 将抖音从“商业基线”提升到“Puerts-like 商业能力对齐”阶段。
- 以微信已闭合的 Puerts 能力组为参照，建立抖音能力差距矩阵。
- 补齐抖音 SDK 的商业核心能力、媒体资源工程化能力和扩展平台能力门面。
- 所有抖音不支持或当前宿主不可用的能力必须返回明确失败，不允许 silent success。
- 保证微信门禁继续通过，抖音新增能力不污染微信 SDK，也不让共享层出现 `wx`/`tt` 直连。
- 更新最终跨平台矩阵，让“抖音 Puerts-like 能力对齐”有独立验收证据。

## 非目标

- 不在本阶段实现 QQ、快手、TapTap、小红书等新平台。
- 不复制微信 `WX_*` 方法名给抖音作为伪接口；抖音应实现平台无关能力组和 `tt` 宿主适配。
- 不把 Godot 篮球游戏逻辑搬到 `douyin-host/game.js`、adapter 或 SDK 文件中。
- 不做 canvas 业务重绘，不加入 marker fallback、DirectVisual fallback 或 validation fallback。
- 不复制 Unity 专属 runtime、C# bridge、Unity wasm memory、Unity 音频内部状态或 Unity 纹理指针模型。
- 不宣称整个跨平台商业级方案最终完成；本阶段完成后只允许说“抖音 Puerts-like 商业能力对齐阶段通过”。

## 方案选择

### 方案 A：抖音纵向追平微信同等级能力面

以微信 Puerts 商业矩阵为参照，把抖音按同样能力组补齐。能力存在平台差异时，通过 `tt` adapter、能力检测、明确失败对象和矩阵状态表达，而不是伪造成功。

优点：最接近 Puerts 商业工程思路，能形成第二个真正可维护的平台实现。缺点：工作量比薄适配大，需要先补矩阵和分阶段门禁。

### 方案 B：先新增 QQ、快手基线

复制当前抖音基线结构，快速新增更多平台目录和包生成器。

优点：短期看起来平台数量增加。缺点：每个平台都停留在基线，商业能力不足，后续维护成本会膨胀。

### 方案 C：抖音只补包结构和开发者工具验收

继续强化抖音包结构和开发者工具打开能力，但不补 SDK 能力面。

优点：能较快增强发布链路。缺点：不能解决“业务能否商业开发”的核心问题。

推荐方案 A。下一阶段只做抖音纵向追平，先让第二个平台达到接近微信的 SDK 能力厚度，再考虑 QQ、快手等横向扩展。

## 能力对齐定义

抖音不需要也不应该拥有 `WX_*` 命名面。抖音的 Puerts-like 对齐以“能力组”定义：

- `system/lifecycle`：启动参数、前后台、窗口变化、系统/设备/窗口信息、错误、未处理 Promise、内存告警。
- `logger/update`：普通日志、实时日志、更新管理器能力检测和明确失败路径。
- `storage/fileSystem/resource/cache`：同步 storage、文件读写、目录创建、文件信息、包内/用户/缓存/临时/远程资源路径、size/hash/cacheKey。
- `networkTask`：request/download/upload task 对象，包含 id、abort、progress、headers、事件注册注销。
- `canvas/input`：canvas/context 生命周期、WebGL/2D 上下文包装、触摸、键盘、设备方向/加速度/陀螺仪等输入能力检测。
- `audio/media/font/texture`：inner audio 生命周期、音频事件、视频、录音、相机、游戏录屏、字体、纹理资源替代路径。
- `openCapabilities`：登录、授权、用户、分享、开放数据、广告、云、游戏圈、聊天/VoIP、蓝牙、TCP/UDP socket 等平台扩展能力。
- `diagnostics/release`：能力快照、平台差异、商业发布报告、矩阵生成、禁用业务逻辑关键词扫描。

每个能力必须落入以下状态之一：

- `已覆盖`：有 SDK 实现、mock 成功路径、失败路径和测试证据。
- `平台不支持但明确失败`：宿主无此能力或本阶段不承诺运行，SDK 返回统一错误对象，矩阵记录验收命令。
- `Godot 替代实现`：Puerts/Unity 专属能力由 Godot runtime 或资源系统提供等价职责。
- `待实现`：只允许短期存在于新矩阵红灯阶段；阶段完成前必须清零或转为明确失败/替代实现。

## 架构设计

### 共享契约层

`mini-game-host/shared-sdk` 继续作为平台无关基础层。下一阶段不把平台专属逻辑塞进共享层，只新增真正通用的能力抽象：

- 响应对象和错误归一化。
- task 对象基础生命周期。
- 路径、缓存键、文件信息、资源描述。
- 事件注册表和 off 语义。
- canvas context 策略和业务重绘禁用检查。
- 能力快照和矩阵输入数据结构。

共享层源码必须继续通过扫描：不出现 `wx.`、`tt.` 直接调用。

### 抖音平台层

`douyin-host/godot-sdk` 需要拆成与微信同类的商业模块，但不要求文件名完全一致。建议新增或扩展：

- `system.js`：系统、窗口、设备、启动参数。
- `logger.js`：LogManager、RealtimeLogManager 门面。
- `update.js`：UpdateManager 门面。
- `fs.js`、`res-type.js`、`file-info.js`、`resource.js`、`cache.js`：文件与资源工程化。
- `network.js`：request/download/upload task 对象化。
- `keyboard.js`、`sensors.js`：输入扩展。
- `media/video.js`、`media/recorder.js`、`media/camera.js`、`media/game-recorder.js`、`media/video-decoder.js`：媒体门面。
- `font/index.js`、`texture.js`：Godot 替代路径和可检测能力。
- `ad.js`、`cloud.js`、`game-club.js`、`chat.js`、`bluetooth/index.js`、`TCPSocket/index.js`、`UDPSocket/index.js`：扩展平台能力门面。

`sdk.js` 输出新的阶段标记：

- `STAGE_DOUYIN_B.coreApi = true`
- `STAGE_DOUYIN_C.mediaResource = true`
- `STAGE_DOUYIN_D.platformExtensions = true`
- `STAGE_DOUYIN_E.commercialParity = true`

阶段 E 只有在抖音矩阵没有 `待实现` 后才能置为 true。

### 抖音 host 与包层

`douyin-host/douyin-godot-adapter.js` 继续只负责 Godot Web runtime 宿主兼容。下一阶段允许补齐 fetch、Response、Blob、URL、WebAssembly、文件系统读取等 Godot Web 需要的通用宿主能力，但禁止出现游戏场景、投篮、得分、篮球等业务逻辑。

`tools/package-douyin-minigame` 需要把新增 SDK 模块、共享 SDK、adapter、Godot Web 导出和 `puerts_minigame_js_resources` 全量纳入包，并在 `jsbradge.package.json` 中写入：

- 抖音平台能力快照。
- Godot 主场景、资源模式、资源摘要。
- SDK 阶段标记。
- 明确的商业边界声明。

### 矩阵与报告

新增 `docs/project/douyin-puerts-commercial-parity-matrix.md`，由生成器生成，不手写。矩阵行应覆盖微信 Puerts 能力组在抖音侧的对应状态。

更新 `docs/project/mini-game-platform-commercial-matrix.md`：它不再只写“抖音 SDK 基线”，而要区分抖音阶段 B/C/D/E。只有抖音 E 通过后，双平台矩阵才能写“抖音 Puerts-like 能力对齐已覆盖”。

抖音商业发布报告需要包含：

- 包结构摘要。
- SDK 阶段标记。
- 已覆盖能力组。
- 明确失败能力组。
- Godot 替代实现能力组。
- 禁用业务逻辑扫描结果。

## 测试与验收

新增门禁：

- `npm run test:douyin-puerts-parity-matrix`
- `npm run test:douyin-core-api-stage-b`
- `npm run test:douyin-media-resource-stage-c`
- `npm run test:douyin-platform-extensions-stage-d`
- `npm run test:douyin-commercial-final-acceptance`

保留并扩展：

- `npm run test:mini-game-platform-contract`
- `npm run test:godot-douyin-sdk`
- `npm run test:douyin-host`
- `npm run test:douyin-minigame-package`
- `npm run test:douyin-commercial-release`
- `npm run test:mini-game-platform-commercial-matrix`
- `npm run test:cross-platform-commercial-acceptance`

最终验收前必须 fresh 运行：

- 微信商业最终验收。
- 微信包结构验收。
- 微信商业发布报告。
- 抖音 B/C/D/E 全阶段门禁。
- 抖音包结构验收。
- 抖音商业发布报告。
- 双平台商业矩阵。
- Superpowers 工作流。
- `git diff --check`。

## 风险

- 抖音 `tt` API 与微信 `wx` API 不完全同构，不能通过字符串替换实现商业级对齐。
- 一些微信/Puerts 能力在抖音侧可能没有等价能力；必须明确失败或标为 Godot 替代实现。
- 如果先铺更多平台，会掩盖抖音 SDK 厚度不足的问题。
- Godot Web runtime 在不同小游戏 VM 中对 WASM、文件系统、fetch、canvas 的假设不同，adapter 必须通过测试和诊断报告表达真实能力。
- 如果矩阵生成器没有成为门禁，后续很容易再次把“基线”误称为“商业完成”。

## 自检结论

本设计聚焦单一下一阶段：抖音 Puerts-like 商业能力对齐。它不引入新平台，不搬运游戏业务逻辑，不复制 Unity 专属 runtime，也不把抖音基线包装成最终商业完成。实现完成并通过矩阵后，只能声明抖音达到本设计定义的 Puerts-like 商业能力对齐阶段；整个跨平台商业级产品仍需后续按同一标准扩展其它平台。
