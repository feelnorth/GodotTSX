---
name: JsBradge
title: "JsBradge 项目"
tags: ["ospec", "project", "godot", "typescript", "wechat-minigame", "binding"]
---

# JsBradge

> 层级：项目根目录

## 项目目标

JsBradge 的最终目标是 Puerts/uLua 类商业化 Godot JS Binding：让 TypeScript/JavaScript 在微信小游戏宿主 JS VM 中运行，并通过桥接层调用 Godot Web 侧 API，支撑大部分 Godot 小游戏开发。

## 当前方向

- 不依赖 GodotJS/V8 作为脚本运行时。
- 不满足于窄业务命令桥。
- 当前主线已切换为 Puerts-style 商业桥接：先建立 JS 宿主 ABI/runtime、Scope、ValueRef、ObjectMapper、ClassRegister、Godot 类型注册和生成 wrapper，再做微信小游戏商业验收。
- Puerts 小游戏源码审计记录在 `docs/project/puerts-minigame-source-audit.md`；微信相关适配必须优先对照 Puerts 已有公开边界，禁止探测或包裹微信内部 `Reporter`、`thirdErrorReport`、`errorReport`。
- 微信小游戏公开边界由 `wechat-host/puerts-minigame-compat.js` 承接，只提供 `global`、`wxRequire`、`__tgjsSetPromiseRejectCallback` 和 `puerts_minigame_js_resources` 路径模块加载入口。
- 微信小游戏 adapter 只负责 Godot Web runtime 宿主平台兼容，不再被视为桥接本体；它不得吞掉 `AbortError`、`wx.onUnhandledRejection` 或 `console.error` 来制造“无红错”。“DevTools 无红错”只代表平台 smoke 通过，不代表 Puerts/uLua 等价完成。
- 构建 Puerts-style PAPI SDK、对象代理、Variant 编码、资源/场景/单例、信号回调和 GDScript/WASM dispatcher。
- 当前已通过 Godot `extension_api.json` 风格 fixture 生成 TS API 类、继承链成员、对象返回值包装、单例 accessor、coverage report 和绑定注册表。
- 当前已通过真实 Godot 4.6.2 `extension_api.json` 验证 full wrapper 生成和 TypeScript strict 编译，覆盖 1023 个类与 39 个单例。
- 当前微信/WASM transport 已覆盖 ready/pending replay、direct module、Emscripten `ccall`、异步返回、timeout 和 Godot event 回灌合同。
- 当前 Variant codec 已覆盖数组、字典、对象句柄、`Vector2/2i/3/3i/4/4i`、`Rect2/2i`、`Color`、`Quaternion`、`Plane`、`Basis`、`Transform2D/3D`、`Projection`、`RID`、`Callable`、`Signal` 的 JS/GDScript 往返；`RID/Callable/Signal` 按 opaque 引用表达处理，不伪造跨 VM 函数执行。
- 当前 Godot 侧失败会返回稳定 `errorCode/details`，包含 op、target、class、method/property、message 和 `get_stack()` 上下文，JS 侧会转成 `GodotApiError.details`。
- 当前 demo 已具备 Godot 4.6.2 Web/WASM export preset，并能通过命令行真实导出 Web 产物。
- 当前可从真实 Godot Web/WASM 导出产物生成微信小游戏工程包，并提供最小 Godot Web runtime adapter。
- 当前 adapter 已兼容微信开发者工具中 `navigator` 等只读 getter 宿主全局对象，不直接覆盖只读属性，并桥接 `WXWebAssembly` 到 Godot/Emscripten 期望的 `WebAssembly` 入口。
- 当前生成的微信小游戏工程包已通过本机微信开发者工具 CLI `open --project` / `close --project` 烟测；设置 `WECHAT_MINIGAME_APPID` 与 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 后默认只把 `.pck` 移出代码包，`.wasm` 保留包内以满足 `WXWebAssembly.instantiate` 路径限制。
- 当前远程资源发布器可把 manifest 中的远程 Godot 资源复制到 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR`，并通过 nginx/CDN URL 下载校验 size/hash；本机已验证 `E:\work\hotupdate` 对应的 `http://127.0.0.1:8999/hotupdate/` 链路。
- 当前 DevTools open/manual 验收应使用 remote `.pck` 包；本地 `.pck` 包只做结构回归，因为微信开发者工具会把 `.pck` 视为非白名单文件并导致 `wx.readFile(godot/index.pck)` 失败。
- 当前 DevTools runtime smoke 会自动采集模拟器运行时报错，并会在 automator 连接后主动写入 compile nonce 到 `project.config.json` / `game.js` 来规避 DevTools 偶发不编译执行 `game.js` 的启动时序问题；如果只有 automator 控制日志而没有运行时信号，会继续重触发编译。最新验收必须在 20s 稳定等待后同时通过 runtime log 与 Console 截图 gate，且失败时必须保留当前截图/诊断，不得复用旧报告。
- 当前 Puerts Basketball-style 可视验证采用“`puerts_minigame_js_resources/entry.mjs.js` 提供小游戏资源模块 + Godot Web/WASM headless 负责 `papi.*` bridge 语义 + 微信屏幕 canvas 负责可视标记”的阶段性方案；DevTools gate 必须同时拿到 `puerts-minigame-entry-loaded`、`papi-smoke-passed`、`wechat-canvas-visual-ready`、`papi-visual-demo-tick`，并在截图中识别橙色球、青色篮筐、黄色能量条。该验证证明桥接与微信公开 canvas 链路可用，但不等价于 Godot Renderer 在微信 WebGL 上已完整商业兼容。
- 当前微信包已显式写入 `godot.renderStrategy`：默认 `headless-canvas-validation` 只代表阶段性桥接/Canvas marker 验证；`godot-webgl-direct` 和 `custom-renderer` 只是后续商业渲染策略入口，未完成真机和性能验收前不得宣称 Renderer 商业可用。
- 当前 `godot-webgl-direct` 已能生成和进入 DevTools 诊断，但原版 Godot Compatibility Renderer 在微信 WebGL2 中会触发 `CanvasShaderGLES3/SceneShaderGLES3` 链接失败：`Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)`。该失败会记录为 `godot-render-blocked`，不得压制或误判为通过；商业 Renderer 下一步必须走 engine shader 裁剪/改写或 `custom-renderer`。
- 当前小游戏业务 TS 可从 `sample-game/minigame` 编译进 `puerts_minigame_js_resources`，生成 `entry.js`、兼容 Puerts loader 的 `entry.mjs.js` 和 `jsbradge.minigame-resources.json`；该链路是业务代码进入微信 JS VM 的主路径。
- 最终商业验收已锁定为 Puerts `projects/2_Basketball` 迁移：必须把 3D Basketball 迁到 Godot，导出 Godot 微信小游戏后与 Puerts 示例一致运行；marker/canvas smoke 不得再被描述为最终完成。
- 当前已新增 `docs/project/puerts-basketball-godot-migration.md`、Godot 3D Basketball 基线场景、`BasketballGameManager`、`sample-game/puerts-basketball` TS 迁移入口，并补齐 PAPI 方法返回对象自动映射和带参数 signal 事件记录。
- 当前已对标 Puerts `JsMonoBehaviour` 新增 Godot `JsBehaviourHost`：Godot ready/process/trigger 事件会以 `godot.behaviour.start/update/trigger_enter` 回灌宿主 JS，微信 `game.js` 会加载 `entry.mjs` 的 `createGodotJsBehaviourHost` 并驱动 `JSGameManager/JSBallBehaviour` factory 实例。
- 当前 Basketball 场景已导入 Puerts 源资产 `Basketball_Court.fbx`、`basketball_stand.fbx`、`12.jpeg`，并补齐 FBX 内部贴图路径所需的 `Users/zombieyang/Downloads/12.jpg`；Godot Web export 会把导入后的 `.scn/.ctex` 写入 pck。程序化 court/stand primitive 现在只作为缺资产 fallback。
- 当前已固化 `JSBRADGE_WECHAT_PROFILE=basketball`：Godot Web export 会临时使用 `res://scenes/basketball/basketball_demo.tscn` 并在结束后恢复 `project.godot`，微信包会自动选择 `sample-game/puerts-basketball`，manifest 写入 profile/main scene/resource source；`npm run test:wechat-basketball-runtime-log` 已把远程 `.pck`、DevTools 项目缓存裁剪、运行时重启预算、20s 稳定等待和 Console 截图 marker gate 固化为 Basketball 专用验收脚本。
- 当前 Godot event 回灌已提供 `__jsbradgeReceiveGodotEvent` / `WeChatGodotWasmBridgeTransport.installGlobalEventReceiver()`，用于 `godot.signal` 与 `godot.behaviour.*` 事件进入宿主 JS。
- 当前微信 adapter 已基于公开 API 转发 `onTouchStart/onTouchMove/onTouchEnd/onTouchCancel/onShow/onHide/onWindowResize` 到 window/document/canvas 事件系统，作为后续 Godot 输入生命周期桥的基线；它仍属于 Godot Web 承载层，不是 Puerts 微信层的新发明。
- 当前微信小游戏 adapter 会在宿主已有 native `fetch` 时仍接管 Godot 资源加载，并为 Godot Web runtime 的 `response.abort()` 释放路径提供安全空实现；DevTools runtime smoke 会把 `AbortError` / abort rejection 计为回归失败。已确认 Godot audio position worklet 在微信小游戏中会触发宿主 abort 红错，打包器会把 `ctx.audioWorklet.addModule("godot.audio.position.worklet.js")` 替换为 Godot-only 空 Promise 并记录 `godot-audio-position-worklet-disabled`。
- 可运行 `npm run diagnose:wechat-wasm` 生成 `.generated-checks/wechat-wasm-compatibility.json`，静态盘点导出 wasm 和本机 Godot Web 模板是否包含 Wasm EH section，并在源码存在时校验 `JavaScriptBridge.create_callback` 是否把 GDScript 返回值传回 JS。
- 当前已提供商业运行时入口、微信小游戏 platform adapter 和阶段性导出接口回归；最终“所有导出接口自动化接口测试”必须等商业功能闭环完成后统一生成。
- 后续真实项目仍需继续验证上传、微信开发者工具模拟器和真机链路中的 WebGL、音频、输入和文件系统兼容；utility functions、global enums、builtin class 全量强类型属于后续扩展。

## 工作规则

- 新增能力必须通过 OSpec change 管理。
- 每个 change 完成后运行对应回归测试并更新 `verification.md`。
- 前一个 change 未通过验证前，不开启后续实现 change。
- 商业化验收以“能直接支撑多数小游戏开发 API”作为最终目标。

## 导航

- 项目知识：`docs/project/`
- 商业化计划：`docs/project/wechat-js-bridge-plan.md`
- API 概览：`docs/project/api-overview.md`
- 活跃 change：`changes/active/`
