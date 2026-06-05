# JsBradge

JsBradge 是面向 **Godot 微信小游戏** 的商业化 JS/TS 绑定方案验证项目，定位接近 Puerts/uLua：业务逻辑运行在微信小游戏或浏览器 JS VM 中，通过 Godot-like TypeScript API 操作 Godot 节点、资源、信号、场景对象和平台适配层。

```text
微信小游戏 / 浏览器 JS VM
  -> TypeScript/JavaScript 游戏逻辑
  -> JsBradge Puerts-style PAPI SDK
  -> JSON/WASM bridge transport
  -> Godot Web / GDScript API dispatcher
  -> Godot Node / Resource / Signal / Scene
```

本仓库的验收口径不是“单一验证链路跑通”，而是“商业化可用 SDK 工程”：开发者能用生成出的 Godot API 类编写小游戏常见逻辑，并通过自动化回归证明节点、场景、资源、单例、信号、生命周期、微信风格宿主、Godot dispatcher 合同和导出接口都能闭环。

## 当前已具备

- 原版 Godot/GDScript 示例工程：`godot-js-bridge-demo/`
- Godot Web/WASM export preset：`godot-js-bridge-demo/export_presets.cfg`
- 标准 TS/JS core：`js-core/`
- Puerts-style API binding 基础层：`GodotPapiRuntime`、`GodotPapiObjectProxy`、`GodotPapiClassRegistry`、`GodotPapiObjectMapper`、`Vector2`、`Color`
- Variant codec 覆盖数组、字典、对象句柄、`Vector2/2i/3/3i/4/4i`、`Rect2/2i`、`Color`、`Quaternion`
- 商业运行时入口：`createJsBradgeRuntime()`、`JsBradgeRuntime`
- 微信小游戏平台适配：生命周期、存储、触摸、音频、资源路径和能力检测
- 场景/资源/单例 API：`instantiateScene()`、`PackedSceneRef`、`SceneTreeRef`、`getSingleton()`
- 从 Godot `extension_api.json` 风格数据生成 API 类与 coverage report：`tools/generate-godot-api/`
- 生成器已通过真实 Godot 4.6.2 `extension_api.json` 验证，可生成 1023 个类、39 个单例的 full wrapper 并通过 TypeScript strict 编译
- 生成 API 支持继承链展开，例如 `ColorRectApi` 可获得 `Control.size`、`Control.gui_input` 等父类成员
- 生成 API 会规避 TypeScript 关键字参数、`arguments/args`、`_method` 与 `method`、属性名与基类方法等真实 Godot API 撞名场景
- 生成 API 支持对象参数、对象返回值包装、可选参数、单例 accessor 和资源加载工厂
- 通用 PAPI 操作：`papi.node.get`、`papi.class.create`、`papi.object.*`、`papi.resource.load`、`papi.scene.*`、`papi.singleton.get`、`papi.signal.*`
- GDScript 侧 Puerts-style `api_call` dispatcher 骨架
- 微信小游戏风格 host 与 WASM transport 合同层：`wechat-host/`
- WASM transport 支持 ready/pending replay、direct module function、Emscripten `ccall`、同步/异步返回、timeout 错误和 Godot event 回灌
- 微信小游戏包生成器：可从真实 Godot Web/WASM 导出产物生成微信开发者工具可打开的 `build/wechatgame` 包结构
- 微信 Godot Web adapter：提供最小 `window/document/fetch/Response/requestAnimationFrame/canvas` 兼容层，用于承接 Godot Web runtime 启动入口
- 微信 Godot Web adapter 已兼容微信开发者工具里 `window.navigator` 等只读 getter 全局对象，不会在安装兼容层时直接覆盖宿主属性导致启动中断
- 微信开发者工具 CLI 烟测：会先生成并发布远程 `.pck` 包，再验证生成包能被本机微信开发者工具 `open --project` 打开并 `close --project` 关闭
- 微信开发者工具 CLI 预览验证：设置 `WECHAT_MINIGAME_APPID` 和远程资源基址后可执行 `preview` 并输出二维码和 preview info
- 微信远程 Godot 资源模式：`.pck` 可通过 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 移出代码包；`.wasm` 默认保留在代码包内，因为当前 DevTools 的 `WXWebAssembly.instantiate` 不接受 `http:` 或 `wxfile:` 路径
- 微信远程资源发布/下载校验：可把生成包 manifest 中的远程 Godot 资源发布到 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR`，并通过 nginx/CDN URL 做 size/hash 下载校验
- 商业示例游戏脚本：`sample-game/commercial-mini-game.mjs`
- 覆盖生成器、SDK、dispatcher、微信 host、商业示例和每个导出接口的自动化测试

## 验证命令

```powershell
npm run check
npm test
npm run test:real-godot-api
npm run test:wechat-wasm-transport
npm run test:godot-web-export
npm run package:wechat-minigame
npm run test:wechat-remote-assets
npm run test:wechat-minigame-package
npm run diagnose:wechat-wasm
npm run test:wechat-devtools-open
$env:WECHAT_MINIGAME_APPID="wxddc7f3a7f1c5a60e"; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL="https://cdn.example.com/jsbradge/godot-js-bridge-demo"; npm run test:wechat-devtools-preview
$env:WECHAT_MINIGAME_APPID="wxddc7f3a7f1c5a60e"; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL="http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo"; $env:WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR="E:\work\hotupdate\jsbradge\godot-js-bridge-demo"; $env:WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS="1"; npm run test:wechat-devtools-runtime-log
npm run test:godot-demo
```

`npm test` 会依次验证：

- 原版 Godot 工程骨架没有引入 GodotJS/V8 脚本运行时依赖。
- TS/JS core 能产生桥接命令。
- GDScript 桥接执行器覆盖业务命令和通用 `api_call`。
- 微信小游戏风格 host 能把命令序列化为 JSON 并发送给 bridge。
- 微信/WASM transport 能在 Godot module ready 前队列化命令，并在 attach dispatcher/module 后 replay；同时覆盖 direct module、`ccall`、异步返回、timeout 和 event 回灌。
- Puerts-style API SDK 能创建节点、设置属性、调用方法、加载资源和连接信号，且商业样例只走 `papi.*` ABI。
- 生成器能从 Godot API fixture 生成类注册表、继承成员、属性 setter、方法、信号、单例 accessor 和 coverage report。
- 商业示例能用生成 API 编写 UI、输入、节点、资源、单例和场景逻辑，并通过 dispatcher mock 证明调用链正确。
- 导出接口测试能盘点 `js-core/index.ts` 所有运行时导出，并为类型/interface 导出做静态编译断言。
- `npm run test:godot-demo` 会使用真实 Godot 4.x headless 启动 `godot-js-bridge-demo`，验证主场景和 `BridgeRuntime` 的节点、对象、资源、场景、单例、信号、批量调用和释放链路。
- `npm run test:real-godot-api` 会复用或通过 `GODOT_BIN` / `D:\soft\Godot_v4.6.2` 导出真实 Godot 4.6.2 API，并在 `.generated-checks/` 中生成 full wrapper 做 strict 编译验证。
- `npm run test:godot-web-export` 会使用 Godot 4.6.2 export templates 真实导出 Web/WASM，并检查 `index.html`、`index.js`、`index.wasm`、`index.pck`。
- `npm run package:wechat-minigame` 会从 `godot-js-bridge-demo/build/web` 生成 `godot-js-bridge-demo/build/wechatgame`，包含 `game.js`、`game.json`、`project.config.json`、adapter 和 `godot/` 资源目录。
- `npm run test:wechat-minigame-package` 会先真实导出 Godot Web/WASM，再生成微信小游戏包，并验证包结构、JSON、JS 语法、WASM/PCK 资源和“不复制 index.html”的边界。
- `npm run test:wechat-remote-assets` 会用 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 生成远程资源模式包，把远程资源发布到 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR`，再从远程 URL 下载并校验 size/hash。未设置环境变量时，本机默认使用 `http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo` 和 `E:\work\hotupdate\jsbradge\godot-js-bridge-demo`。
- `npm run diagnose:wechat-wasm` 会扫描当前导出的 `index.wasm` 和本机已安装的 Godot 4.6.2 Web export templates，输出 `.generated-checks/wechat-wasm-compatibility.json`，用于判断是否包含微信 DevTools 当前拒绝的 Wasm EH section 13。
- 包验证会模拟微信开发者工具中只读 `window.navigator`、`location`、`screen`、`devicePixelRatio` 等宿主属性，避免 adapter 再次因只读 getter 抛错。
- `npm run test:wechat-devtools-open` 会先执行远程资源发布/下载校验，确保 `godot/index.pck` 不在小游戏包内且 `game.js` 带有远程 URL，然后解析本机微信开发者工具 CLI，执行 `open --project godot-js-bridge-demo/build/wechatgame`、`close --project` 和默认 `quit` 清理；可用 `WECHAT_DEVTOOLS_CLI` 指定 CLI 路径，用 `WECHAT_DEVTOOLS_KEEP_OPEN=1` 保持工具打开。本地 `.pck` 包只用于结构回归，不作为 DevTools runtime/manual 验收包。
- `npm run test:wechat-devtools-preview` 会要求先设置 `WECHAT_MINIGAME_APPID=<小游戏 AppID>`。设置 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL=<HTTPS 资源目录>` 后，打包器默认只把 `.pck` 写成远程资源映射并从代码包中排除；`.wasm` 仍保留在代码包内以满足 `WXWebAssembly.instantiate` 的包内路径限制。实验性 `WECHAT_MINIGAME_REMOTE_WASM=1` 可继续验证远程 wasm，但当前 DevTools 已证明会被 `http:/wxfile:` 路径限制阻断。CLI `preview` 会把二维码和 preview info 写入 `.generated-checks/`；可用 `WECHAT_DEVTOOLS_CLI` 指定 CLI 路径，用 `WECHAT_DEVTOOLS_KEEP_OPEN=1` 保持工具打开。
- `npm run test:wechat-devtools-runtime-log` 会调用微信开发者工具 `auto --auto-port`，通过 `miniprogram-automator`、运行时日志缓冲、`wx.request` 回传、`wx.onError` 和 `wx.onUnhandledRejection` 自动采集模拟器启动错误，并把报告写入 `.generated-checks/wechat-devtools-runtime-log.json`；脚本会在 automator 连接后自动写入一次临时 compile nonce 到 `project.config.json` / `game.js`，如果暂时只有 automator 控制日志而没有运行时信号，会继续重触发编译。设置 `WECHAT_RUNTIME_USE_EXTERNAL_REMOTE_ASSETS=1` 和 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR` 时，脚本会先发布远程资源再启动 DevTools。测试结束后会清理临时 runtime log endpoint；如果本次传入了远程资源基址，会保留可手动打开的远程资源包，否则恢复 standalone 包。

## 当前边界

当前仓库已经完成商业化可用 SDK 工程面，并已证明生成器能吃真实 Godot 4.6.2 API dump；但真实上线仍需要接入具体项目环境：

- 生成器已支持真实 Godot 4.6.2 全量 class/singleton wrapper 生成和编译验证；utility functions、global enums 和 builtin classes 的完整强类型封装仍需后续扩展。
- 当前 Godot Web/WASM 链路已能通过 Godot 4.6.2 真实导出，能生成微信小游戏工程包，并已通过本机微信开发者工具 CLI 打开/关闭烟测；设置真实小游戏 AppID 和远程 Godot 资源基址后可执行 DevTools `preview` 并生成二维码/preview info。当前本机 DevTools runtime smoke 已能自动启动模拟器、触发编译、收集运行时日志，并启动到 `godot-started` 且无 fatal runtime error；远程 `.pck` 已可发布到本机 nginx 热更目录并通过下载 hash 校验。上传、真机运行和 WebGL/音频/输入/文件系统兼容仍需继续验证。
- 已修复 DevTools 模拟器内 `navigator` 只读 getter、裸 `WebAssembly` 不存在、`WXWebAssembly.instantiate` 路径签名不一致、Wasm EH section、以及 `auto` 偶发不执行 `game.js` 等启动阶段问题；当前报告仍有 WebGL2 unsupported 等 warning，后续完整商业验收需要覆盖真机、上传审核、资源分发、渲染/音频/输入/文件系统 parity 和性能压测。
- SDK 已有对象有效性、释放、信号断开和常见 Variant 往返接口；大型项目仍应按业务策略配置对象生命周期审计。
- `Transform2D`、`Transform3D`、`Basis`、`Projection`、`RID`、`Callable` 和 PackedArray 高性能传输仍属于后续扩展。

交付验收以 `npm run check`、`npm test`、`npm run test:real-godot-api`、`npm run test:godot-demo`、`npm run test:wechat-minigame-package`、`npm run test:wechat-remote-assets`、`npm run test:wechat-devtools-open`、设置 `WECHAT_MINIGAME_APPID` / `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 后的 `npm run test:wechat-devtools-preview`，以及最终无 fatal 的 `npm run test:wechat-devtools-runtime-log` 为准。
