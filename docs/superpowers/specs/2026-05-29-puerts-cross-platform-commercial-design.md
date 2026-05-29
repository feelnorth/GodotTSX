# Puerts 跨平台商业级小游戏 SDK 设计

## 背景

当前 `main` 已完成微信平台的 Puerts 商业级闭合：`wechat-host/godot-sdk` 已覆盖 Puerts 参考包 303 个 `WX_*` 入口，差距矩阵中“必须实现”和“微信平台通用但后置”已清零，微信包、商业发布报告和 Superpowers 门禁均已通过。

这只说明“微信平台”可以进入商业验收，不等于整个方案已经达到“微信、抖音等国内主流小游戏平台”的跨平台商业级。下一阶段必须把微信侧已经验证过的能力沉淀成平台无关契约，并以抖音小游戏作为第二个平台实现，证明 Godot/TS 业务代码不依赖微信专有 API。

抖音小游戏官方开发指南说明，小游戏必要文件为 `game.js`、`game.json`、`project.config.json`；运行环境是绑定 `tt` API 的 JavaScript VM，没有浏览器 BOM/DOM，全局对象是 `GameGlobal`。因此抖音适配不能简单复制微信 `wx` 宿主，而要通过平台契约映射到 `tt` 宿主能力。

官方参考：
- 抖音小游戏开发指南：https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/dev-guide/bytedance-mini-game

## 目标

- 建立平台无关小游戏 SDK 契约，让业务 TS/Godot 层只依赖 `MiniGamePlatformSdk`，不直接依赖 `wx` 或 `tt`。
- 将微信现有商业 SDK 接入该契约，保证现有微信门禁继续通过。
- 新增抖音小游戏平台实现，覆盖启动、配置、宿主 adapter、SDK 能力门面、打包 manifest、结构验证和商业发布报告。
- 形成“微信 + 抖音”双平台商业验收矩阵，证明同一个 Godot 导出与同一套 TS 业务逻辑可由不同平台包层承载。
- 明确禁止在平台侧写游戏业务逻辑、canvas 业务重绘、marker/DirectVisual/validation fallback 作为商业成果。

## 非目标

- 本阶段不实现 QQ、快手、TapTap、小红书等其它平台；它们后续必须复用本阶段的平台契约。
- 不重写 Godot 篮球业务逻辑，不把投篮、物理、得分等游戏行为搬到抖音 `game.js`。
- 不把抖音缺失或不可用 API 静默伪造成成功；能力缺失必须返回明确失败。
- 不复制 Unity 专属 runtime、内存指针、纹理指针、C# bridge 命名或 Unity 音频内部结构。
- 不以文档矩阵替代真实 SDK、打包和回归测试。

## 方案选择

### 方案 A：复制微信目录为抖音目录

把 `wechat-host` 复制成 `douyin-host`，把 `wx` 文本替换为 `tt`。

优点是短期改动少。缺点是两个平台很快分叉，错误处理、资源、音频、网络、生命周期等能力会重复维护；后续接 QQ/快手时会继续复制，无法达到商业级工程化。

### 方案 B：先抽平台契约，再接抖音

新增平台无关契约与共享 SDK 模块，把 `response/util/resource/cache/storage/network/canvas/touch/audio` 等通用能力沉淀为共享层。微信 SDK 成为该契约的第一个实现，抖音 SDK 成为第二个实现。平台差异通过 `wx`/`tt` adapter、包生成器和 manifest 字段隔离。

优点是可维护、可测试、可继续接其它平台；不会把微信习惯泄漏到业务层。缺点是需要先做一次模块边界整理。

### 方案 C：先只做抖音包结构

只生成抖音 `game.js/game.json/project.config.json`，SDK 仍沿用微信目录。

优点是能较快打开开发工具。缺点是 API 契约没有建立，业务层仍可能误用微信 API，商业级目标会悬空。

推荐方案 B。它最接近 Puerts 的商业工程思路：平台层只做宿主适配，业务逻辑与引擎绑定保持独立。

## 架构设计

### 平台契约层

新增 `mini-game-platform` 契约，面向 SDK 与业务 runtime 暴露稳定接口：

- `platformId`：`wechat`、`douyin`、`memory`。
- `apiNamespace`：`wx` 或 `tt`，只在平台实现内部使用。
- `lifecycle`：`onShow/offShow/onHide/offHide/onError/onUnhandledRejection`。
- `system`：`getSystemInfoSync`、窗口/屏幕信息、设备信息。
- `storage`：同步/异步 storage。
- `fileSystem`：用户目录、读写文件、目录创建、文件信息。
- `network`：request/download/upload 任务对象。
- `resource`：包内资源、远程资源、用户目录、缓存目录、hash/size/cacheKey。
- `canvas`：上屏 canvas、离屏 canvas、2D/WebGL context；只服务 Godot Web runtime，不承接业务重绘。
- `input`：touch、keyboard、device motion。
- `media`：audio、video、recorder、camera、font、texture 计划。
- `openCapabilities`：auth、user、share、open data、ad、cloud、game club、VoIP、bluetooth、socket、sensors。
- `diagnostics`：runtime log、能力快照、错误归一化。

契约返回统一 `ok/fail` 结构，所有平台能力必须能表达“支持、缺失、调用失败、参数错误”四类结果。

### 共享 SDK 层

新增共享目录，例如 `mini-game-host/shared-sdk/`。从微信 SDK 中迁移或提取可复用模块：

- `response.js`
- `util.js`
- `utils.js`
- `res-type.js`
- `file-info.js`
- `resource.js`
- `cache.js`
- 可复用的 storage/network task wrapper 基础逻辑
- 可复用的 canvas context 策略与业务重绘禁止检查

微信目录继续存在，但应从共享 SDK 引用公共模块；抖音目录也引用同一批公共模块。任何共享模块都不能出现 `wx` 或 `tt` 平台专有调用。

### 微信平台实现

微信实现保留当前商业验收成果，新增平台契约适配：

- `wechat-host/godot-sdk` 继续作为微信商业 SDK 输出。
- `wechat-host/wechat-godot-adapter.js` 继续承接微信 Godot Web runtime 宿主兼容。
- 微信包生成、远程资源、商业 release report 现有门禁不得退化。
- 现有 `test:wechat-commercial-final-acceptance` 必须继续通过。

### 抖音平台实现

新增 `douyin-host/`，结构与职责如下：

- `douyin-host/godot-sdk/`：抖音平台 SDK，挂载到 `GameGlobal.godotNamespace.sdk` 和 `globalThis.__jsbradgeGodotSDK`。
- `douyin-host/douyin-godot-adapter.js`：为 Godot Web runtime 提供 `window/document/fetch/canvas/requestAnimationFrame/WebAssembly` 等兼容层，使用 `tt` 能力而不是 `wx`。
- `douyin-host/game.js`：抖音小游戏入口，只启动 adapter、Godot runtime 和 SDK，不写游戏业务逻辑。
- `douyin-host/tt-mock.js`：测试用 `tt` mock，覆盖生命周期、触摸、storage、network、canvas、audio、文件系统等基础能力。

抖音包生成器新增 `tools/package-douyin-minigame/package-douyin-minigame.cjs`，输出：

- `game.js`
- `game.json`
- `project.config.json`
- `adapter/douyin-godot-adapter.js`
- `godot-sdk/**`
- `godot/index.js`
- `godot/index.wasm`
- `godot/index.pck` 或远程资源 manifest
- `puerts_minigame_js_resources/**`
- `jsbradge.package.json`

`game.json` 默认横屏配置，必须和微信商业篮球验收保持横屏方向一致。

### 抖音 API 兼容层

抖音没有 Puerts `WX_*` 方法名，因此不能机械生成 `WX_*` 镜像。它需要实现平台契约能力面：

- 通用生命周期、系统、storage、文件、网络、资源、canvas、touch、keyboard、audio、font、texture。
- 对接 `tt.createCanvas`、`tt.onTouchStart/onTouchMove/onTouchEnd/onTouchCancel`、`tt.getSystemInfoSync`、`tt.getFileSystemManager`、`tt.request`、`tt.downloadFile`、`tt.uploadFile`、`tt.createInnerAudioContext` 等基础能力。
- 广告、分享、登录、开放数据等开放能力先以能力检测 + 明确失败/成功 mock 路径纳入，不允许 silent success。
- 输出 `STAGE_DOUYIN_A`：`commercialBaseline: true`，表示抖音商业基线包结构、平台契约和基础 SDK 门禁通过。

### 双平台验收矩阵

新增 `docs/project/mini-game-platform-commercial-matrix.md`，由生成器输出。矩阵维度：

- 平台：微信、抖音。
- 能力组：宿主入口、生命周期、系统信息、文件系统、资源缓存、网络任务、storage、canvas/WebGL、输入、音频、媒体、字体、开放能力、广告、云、调试诊断、包结构、远程资源、商业发布报告。
- 状态：已覆盖、平台不支持但明确失败、平台专属替代实现、待实现。
- 验收命令：每一行必须绑定一个测试或生成器检查。

当矩阵存在“待实现”时，不允许声明整个跨平台商业级完成。

## 测试与验收

新增门禁：

- `npm run test:mini-game-platform-contract`
- `npm run test:godot-douyin-sdk`
- `npm run test:douyin-minigame-package`
- `npm run test:douyin-commercial-release`
- `npm run test:mini-game-platform-commercial-matrix`
- `npm run test:cross-platform-commercial-acceptance`

保留并纳入最终门禁：

- `npm run test:wechat-commercial-final-acceptance`
- `npm run test:wechat-minigame-package`
- `npm run test:wechat-commercial-release`
- `npm run test:superpowers-workflow`
- `git diff --check`

最终验收通过条件：

- 微信现有商业门禁全部通过。
- 抖音包结构、SDK、商业 release report 全部通过。
- 双平台矩阵没有“待实现”。
- 同一个 sample-game 资源目录和 Godot Web 导出可以分别生成微信包与抖音包。
- 微信/抖音平台侧源码均未出现篮球业务逻辑、业务 canvas 重绘、marker fallback、DirectVisual fallback。
- `docs/project/module-map.md` 和 `docs/project/architecture.md` 更新为跨平台结构说明。

## 风险

- 抖音开发者工具与平台配置可能变化，打包器和校验器必须以官方文档为基线，并将平台差异集中在 `tools/package-douyin-minigame` 和 `douyin-host`。
- Godot Web runtime 对不同小游戏 VM 的 WebAssembly、文件系统、canvas 行为可能不同，必须通过 adapter 层显式记录 runtime log，而不是在业务层绕开。
- 把微信 SDK 直接共享给抖音会引入 `wx` 命名污染，必须通过共享 SDK 抽取和平台实现隔离解决。
- 如果抖音缺少某些微信已有能力，矩阵必须标为“平台不支持但明确失败”，不能标为已覆盖。

## 自检结论

本设计将“微信商业级闭合”升级为“跨平台商业级工程化”的下一阶段：先建立平台契约，再以抖音作为第二个平台验证该契约。它不会声明 QQ、快手等平台已经完成，也不会让平台侧承接游戏业务逻辑。实现完成并通过双平台矩阵门禁后，才允许通知用户进入“微信 + 抖音跨平台商业级验收”。
