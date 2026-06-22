---
name: module-map
title: "JsBradge 模块地图"
tags: ["project", "modules", "map"]
---

# 模块地图

## 当前模块

- `js-core/godot-typed-api.ts`：商业 typed API、`TypedGodotObject`、`NativeTypedBindingBridge` 和 typed object handle 基础层。
- `js-core/generated/godot.typed.ids.ts`：Godot class/method id 映射，避免商业热路径运行时字符串分发。
- `js-core/generated/godot.typed.generated.ts`：由 typed generator 产出的 Godot API 类和 typed facade。
- `js-core/bridge-protocol.ts`：历史桥接命令协议，只作为兼容和诊断 reference。
- `js-core/bridge-host.ts`：历史 JS host transport 队列与发送接口，只作为兼容和诊断 reference。
- `js-core/godot-api.ts`：历史 Godot Variant 与 reference transport 基础层，不属于商业热路径。
- `js-core/godot-papi-runtime.ts`：历史 Scope、ValueRef、ObjectMapper、ClassRegister、对象代理和信号连接层，只用于 baseline/兼容回归。
- `js-core/platform.ts`：微信小游戏 / 内存平台适配抽象。
- `js-core/runtime.ts`：商业运行时入口，统一 typed API 和 platform。
- `js-core/editor-dev.ts`：编辑器开发诊断入口，只导出 Node.js 外部开发后端；正式业务 SDK 主入口不暴露该后端。
- `js-core/generated/godot.generated.ts`：历史 reference 生成器产物，用于兼容和迁移对照。
- `js-core/generated/godot.generated.coverage.json`：历史生成 API 覆盖率摘要。
- Godot 工程目录下的 `scripts/bridge/bridge_runtime.gd`：Godot 侧历史 reference dispatcher；商业热路径以 `native-typed-binding` 和 `web-wasm-typed-abi` 为准。
- Godot 工程目录下的 `export_presets.cfg`：Godot 4.6.2 Web/WASM 导出预设。
- `wechat-host/`：微信小游戏风格 host mock。
- `wechat-host/godot-sdk/`：Godot 微信小游戏商业 SDK，对齐 Puerts `unity-sdk/` 的平台能力适配职责，包含能力矩阵、文件系统、资源缓存、storage、network、canvas/touch、audio、auth/user/share/media、logger 和 diagnostics；不承接篮球业务逻辑，不做微信侧业务重绘。
- `wechat-host/godot-wasm-transport.js`：微信/WASM transport 合同层，可接 dispatcher mock、Godot WASM direct function 或 Emscripten `ccall`，支持 ready/pending replay、timeout 和 event 回灌。
- `wechat-host/puerts-minigame-compat.js`：对齐 Puerts 小游戏公开宿主边界，只提供 `global`、`wxRequire`、`__tgjsSetPromiseRejectCallback` 和 `puerts_minigame_js_resources` 路径模块加载入口。
- `wechat-host/wechat-godot-adapter.js`：微信小游戏承载 Godot Web runtime 的最小兼容层，补齐 `window/document/fetch/Response/requestAnimationFrame/canvas` 等启动入口，并安全兼容 `navigator` 等只读宿主 getter；同时桥接 `WXWebAssembly` 到 Godot/Emscripten 期望的 `WebAssembly` 入口。它是 Godot Web 承载层，不负责 Puerts 微信适配，也不再吞掉微信 abort/unhandled rejection 红错。
- `docs/project/puerts-commercial-gap-matrix.md`：Puerts 商业级差距矩阵，由生成器生成；后续微信商业 SDK 补齐必须先对照该矩阵，不允许把首批 `godot-sdk/` 误称为完整商业级。
- `tools/puerts-commercial-gap/generate-puerts-commercial-gap.cjs`：读取 Puerts `unity-sdk/` 与当前 `godot-sdk/`，生成中文差距矩阵和阶段门禁。
- `tools/generate-godot-typed-bindings/`：Godot `extension_api.json` 风格 typed API 与 C++ binding 生成器。
- `tools/generate-godot-api/`：历史 Godot API 类型生成器，仅作为迁移对照。
- `tools/package-wechat-minigame/`：把 Godot Web 导出产物整理为微信小游戏工程包的生成器；支持本地资源模式和 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 远程 Godot `.pck` 模式，`.wasm` 默认保留包内以满足微信 `WXWebAssembly.instantiate` 路径限制。
- `tools/publish-wechat-remote-assets/`：读取生成包 `jsbradge.package.json`，把 manifest 中标记为 remote 的 Godot 资源发布到 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR`，并生成 `jsbradge.remote-assets.json` 记录 URL、size 和 sha256。
- `tools/wechat-wasm-template/`：微信 `WXWebAssembly` 与 Godot Web 模板的静态兼容诊断工具，包含 Wasm section 扫描脚本、自定义 Godot 4.6.2 Web 模板候选补丁和构建说明。
- `tools/wechat-devtools/`：微信开发者工具 CLI 路径解析工具，支持 `WECHAT_DEVTOOLS_CLI` 覆盖和本机常见安装路径。
- `api-fixtures/`：生成器回归使用的 Godot API fixture。
- `sample-game/`：商业可验证小游戏业务脚本。
- `tests/`：TS、GDScript、host、商业示例和导出接口回归测试。
- `tests/real-godot-api-generation.cjs`：真实 Godot 4.6.2 API dump 生成和 TypeScript strict 编译验证。
- `tests/wechat-wasm-transport-regression.mjs`：微信/WASM transport 合同回归验证。
- `tests/run-godot-web-export.cjs`：真实 Godot Web/WASM 导出冒烟验证。
- `tests/validate-wechat-minigame-package.cjs`：微信小游戏包结构、JSON、JS 语法、资源复制和 adapter 沙箱合同验证，覆盖只读 `navigator/location/screen/devicePixelRatio` 宿主属性。
- `tests/run-wechat-devtools-open.cjs`：微信开发者工具 CLI 打开/关闭生成包的烟测；要求当前包为 remote `.pck` 状态，避免本地 `.pck` 被微信文件白名单拦截，会记录 `.generated-checks/wechat-devtools-open.json`。
- `tests/run-wechat-devtools-preview.cjs`：微信开发者工具 CLI `preview` 验证，要求 `WECHAT_MINIGAME_APPID`；当 Godot WASM 超过 4MB 代码包限制时要求 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL`，会记录 `.generated-checks/wechat-preview-qr.txt`、`.generated-checks/wechat-preview-info.json` 和 `.generated-checks/wechat-devtools-preview.json`。
- `tests/validate-wechat-remote-assets.cjs`：生成远程资源模式包、发布 remote 资源到本机或指定静态目录，并从 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 下载资源校验 size/hash，报告写入 `.generated-checks/wechat-remote-assets.json`。
- `tests/run-wechat-devtools-runtime-log.cjs`：微信开发者工具 `auto --auto-port` 模拟器运行时 smoke，自动采集 runtime buffer、`wx.request` 回传、automator console/exception、`wx.onError`、`wx.onUnhandledRejection` 和 DevTools 本地日志片段；连接 automator 后会写入临时 compile nonce 到 `project.config.json` / `game.js`，在没有运行时信号时继续重触发编译；报告中会记录 `compileTriggers`、`remoteAssetPublish`、`postRunPackage` 和 Godot wasm section 兼容性检查；测试结束后默认清理临时 runtime log endpoint。
- Godot 工程生成的 `build/wechatgame/`：由生成器产出的微信小游戏包目录，包含 `game.js`、`game.json`、`project.config.json`、`adapter/`、`puerts_minigame_js_resources/` 和 `godot/`，已被 `.gitignore` 排除。
- `.godot-api-dumps/`、`.generated-checks/`：本地真实 API dump 与 full generated 临时产物，已被 `.gitignore` 排除。
- `dist/js-core/`：由 `npm run build` 生成的 JS 输出。
- `mini-game-host/shared-sdk/`：微信、抖音共用的平台无关 SDK 基础层，提供响应封装、路径工具、事件注册、canvas context 策略和平台契约。
- `douyin-host/`：抖音小游戏 host、adapter、`tt` mock 和 Godot 抖音 SDK；只承接宿主能力，不写 Godot 游戏业务逻辑。
- `tools/package-douyin-minigame/`：抖音小游戏包生成器，把 Godot Web 导出、抖音 SDK、共享 SDK、adapter 和 `puerts_minigame_js_resources/` 组织为抖音包结构。
- `tools/mini-game-platform-matrix/`：微信 + 抖音商业矩阵生成器，输出 `docs/project/mini-game-platform-commercial-matrix.md`。

## 后续模块

- `runtime/wasm-transport/`：微信 JS VM 到 Godot WASM 的 transport。
- `runtime/wechat/`：微信文件、资源、音频、输入和生命周期适配。
