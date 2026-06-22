# Godot 微信小游戏 JS Binding 商业化计划

## 最终目标

JsBradge 的最终验收目标是：开发者可以像使用 Puerts/uLua 一样，用 TypeScript/JavaScript 写大部分 Godot 微信小游戏逻辑，并通过 JS API 操作 Godot 节点、资源、信号、场景和平台能力。

## 当前阶段

> 2026-05-21 校准：当前工程已经具备 Godot Web/微信小游戏导出、运行时 smoke 和基础 Godot-like SDK，但还不能称为 Puerts/uLua 等价的商业桥接。商业化主线已调整为先完成 Puerts-style ABI/runtime、类型注册、对象生命周期和生成 wrapper，再进入全接口自动化验收。对照矩阵见 [puerts-webgl-comparison.md](puerts-webgl-comparison.md)，小游戏源码审计见 [puerts-minigame-source-audit.md](puerts-minigame-source-audit.md)，详细实施计划见 [puerts-style-implementation-plan.md](puerts-style-implementation-plan.md)。

> 2026-05-28 产品化记录：微信商业发布链路新增 `releaseProfile`、资源 `sha256/size/contentType/cacheKey`、远程资源发布 manifest 和中文商业验收报告。`test:wechat-commercial-release` 会生成 `.generated-checks/wechat-commercial-release/wechat-commercial-release.md`，用于确认当前包走 Godot WebGL 直出、远程资源和 TS Behaviour + typed ABI 路线，不把微信侧画布重绘或标记图形作为商业验收。

> 2026-05-29 商业 SDK 记录：微信小游戏发布链路新增 godot-sdk/，作为与 Puerts unity-sdk/ 同级职责的 Godot 平台能力适配层。adapter 保持 Godot Web runtime 宿主兼容职责，新增微信平台能力优先进入 SDK；游戏业务仍属于 Godot 场景、TS Behaviour 和 `web-wasm-typed-abi`。
> 2026-05-29 Puerts 商业级差距矩阵记录：后续微信商业 SDK 不再以“首批模块可用”作为完成口径，必须先对照 `docs/project/puerts-commercial-gap-matrix.md`。未达到矩阵门禁前，只能描述阶段进度，不允许声明完整商业级。

## 当前商业状态

- 微信平台 SDK/API：`platform-sdk-closed`，由 Puerts `WX_*` 入口矩阵和微信 SDK 回归测试约束。
- 商业 TS Authoring：`authoring-closed`，编辑器、Windows、Android、微信、抖音包资源链路已有门禁。
- Renderer：`renderer-closed`，当前微信篮球 profile 已按 `godot-webgl-direct` 在微信开发者工具验收通过：Godot Web/WASM 启动、真实 Godot 画面可见、点击投篮链路进入 Godot/TS，且拒绝 marker、DirectVisual、canvas 业务重绘和平台输入绕过。
- 最终商业闭合：未闭合。

当前结论：微信当前商业基线已闭合；iOS/macOS 设备验收、V8/JSC 依赖与目标运行证据和全平台最终闭合仍未闭合。

微信侧只负责平台适配、资源、输入、生命周期、日志与启动验证；游戏业务逻辑仍由 Godot 场景、TS Behaviour 和 `web-wasm-typed-abi` 驱动。禁止把 marker、DirectVisual、fallback 或 canvas 业务重绘写成商业结果。

当前已完成商业化可用 SDK 工程面：

- 标准 TS/JS 业务运行时。
- Puerts-style typed API SDK：对象代理、节点、场景、资源、单例、信号和生命周期。
- 对象句柄、Variant 编码、资源加载、场景实例化、信号回调和断开。
- `extension_api.json` 风格生成器，能生成继承链 API、对象返回值包装、可选参数、属性 setter、方法、信号、单例和 coverage report。
- 原生/小游戏侧 typed dispatcher：原生使用 `native-typed-binding`，小游戏使用 `web-wasm-typed-abi`。
- 微信小游戏风格 host、platform adapter 和 WASM transport skeleton。
- Godot Web/WASM 到微信小游戏工程包的生成器，以及最小 Godot Web runtime adapter。
- remote `.pck` 生成包已通过本机微信开发者工具 CLI 打开/关闭烟测；本地 `.pck` 包只保留为结构回归，不作为 runtime/manual 验收包。
- 设置真实小游戏 AppID 和远程 Godot 资源基址后，生成包可通过本机微信开发者工具 CLI `preview` 并产出二维码/preview info。
- 远程 `.pck` 已可发布到本机 nginx 热更目录，并通过 HTTP 下载 size/hash 校验；DevTools runtime smoke 可在启动前自动发布远程资源。
- 商业示例脚本和阶段性 Node/Godot 回归；导出接口、Variant、Signal、生命周期、生成 wrapper 和真实 Godot API dump 已纳入自动化接口测试矩阵。

## 后续商业化里程碑

### M1：ClassDB / extension_api 类型生成器

- 已完成：从 Godot `extension_api.json` 风格 fixture 生成 TS API 类。
- 已完成：生成类、方法、属性、信号、单例 accessor，并展开继承链。
- 已完成：对象参数、对象返回值包装、可选参数和 coverage report。
- 项目接入项：替换为真实 Godot 全量 `extension_api.json` 并审查覆盖率。

### M2：WASM Transport 与微信小游戏运行时

- 已完成：WASM transport skeleton 支持 dispatcher、module function、`ccall` 和 pending replay。
- 已完成：Godot 4.6.2 Web/WASM 导出产物可生成微信小游戏包结构，包内包含 `game.js`、`game.json`、`project.config.json`、adapter 和 `godot/` 资源目录。
- 已完成：静态验证会检查微信小游戏包结构、JSON、JS 语法、WASM/PCK 资源和不复制 `index.html` 的边界。
- 已完成：本机微信开发者工具 CLI 可打开并关闭生成的 `build/wechatgame` 工程包。
- 已完成：设置 `WECHAT_MINIGAME_APPID` 和 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 后，本机微信开发者工具 CLI 可执行 `preview` 并输出二维码与 preview info；本次验证中直接打包 Godot WASM 会触发 4MB 代码包限制，远程 `.wasm/.pck` 模式后预览包为 664817 bytes。
- 已完成：远程 `.pck` 可发布到本地热更目录，并通过本地 HTTP 热更地址下载校验；历史报告曾启动到 `godot-started` 并出现旧 runtime smoke，该记录只作为历史证据，不作为 Renderer 或最终商业闭合依据。当前最终证据必须以 `typed-abi-smoke-passed` 为准。
- 项目接入项：发布前继续执行真实微信开发者工具/真机验收，重点复验触摸输入、WebGL、音频、文件系统、远程资源、启动诊断和商业 release report。
- 项目接入项：正式上线前把远程 `.wasm/.pck` 上传到真实 HTTPS/CDN 域名并配置微信合法域名，执行扫码、上传前检查和目标机型兼容验证。

### M3：生命周期与内存管理

- 已完成：Object handle、`object.is_valid`、`object.release`、`node.queue_free`、`signal.disconnect`。
- 项目接入项：按业务规模追加泄漏审计和长局内存 profiling。

### M4：平台能力

- 已完成：用户存储、音频、触摸输入、生命周期、资源路径和能力检测 facade。
- 项目接入项：远程资源缓存、分包、审核参数和真机验证。

### M5：商业开发体验

- 已完成：商业示例脚本。
- 已完成：导出接口自动化测试、类型导出静态断言和迁移指南。
- 项目接入项：热更新或脚本更新策略、source map 深度调试、性能 profiling 和 iOS/macOS 验收。

## 当前 Change 要求

`commercial-verifiable-project-completion` 把项目从“基础层能跑”提升为“商业可验证基线”：示例游戏必须使用生成 API 写业务逻辑，回归测试必须覆盖生成器、SDK、微信 host、dispatcher 和商业验收文档。后续所有 change 都必须以商业化 API 覆盖率和真机可用性为方向。
