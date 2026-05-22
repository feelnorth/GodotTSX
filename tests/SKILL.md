---
name: tests
title: "JsBradge 测试说明"
tags: ["tests", "quality", "verification"]
---

# 测试说明

## 测试策略

- 静态结构测试：验证 Godot 工程、GDScript dispatcher 和项目骨架没有偏离商业方案。
- JS SDK 回归：验证 `GodotApiClient`、对象句柄、Variant、资源加载、方法调用和信号回调。
- Variant codec 回归：验证数组、字典、对象句柄、常见 builtin variant 在 Node 和真实 Godot headless 中往返。
- 生成器回归：验证 `extension_api.json` 风格 fixture 能生成类注册表、继承属性、方法和信号 API。
- 真实 API 生成回归：验证 Godot 4.6.2 实际导出的 `extension_api.json` 能生成 full wrapper 并通过 TypeScript strict 编译。
- 微信宿主回归：验证微信小游戏风格 host 的生命周期、存储、输入和资源路径合同。
- 微信/WASM transport 回归：验证 ready/pending replay、direct module、`ccall`、异步返回、timeout 和 Godot event 回灌。
- 商业验收回归：验证 `sample-game/commercial-mini-game.mjs` 能用生成 API 编写小游戏常见 UI/输入逻辑。
- 导出接口回归：验证 `js-core/index.ts` 的每个运行时导出，并通过 TypeScript 静态断言覆盖类型/interface 导出。
- Godot 工程回归：通过 `godot-js-bridge-demo/tests/headless_bridge_validation.gd` 在真实 Godot headless 环境验证 demo 场景与 dispatcher。
- Godot Web 导出回归：通过 `godot-js-bridge-demo/export_presets.cfg` 和 Godot 4.6.2 export templates 真实导出 Web/WASM。
- 微信小游戏包回归：先执行真实 Godot Web/WASM 导出，再生成 `build/wechatgame`，验证包结构、JSON、JS 语法、资源复制、adapter 沙箱和不复制 `index.html` 的边界。
- Adapter 宿主兼容回归：包验证会模拟微信开发者工具中只读 `window.navigator`、`location`、`screen`、`devicePixelRatio` 等 getter，防止兼容层安装时覆盖宿主只读属性。
- Adapter fetch/abort 回归：包验证会模拟宿主已有 native `fetch` 的场景，确认 JsBradge adapter 接管 Godot 资源加载、`MiniResponse.abort()` 可安全调用、abort 类未处理拒绝不会进入运行期错误日志。
- 微信开发者工具烟测：先生成并发布 remote `.pck` 包，再调用本机微信开发者工具 CLI 打开并关闭 `build/wechatgame`；该测试不覆盖登录、预览码、上传或真机运行。不要用本地 `.pck` 包做 DevTools runtime/manual 验收；Console 截图 gate 每次运行必须删除旧截图/报告，截图失败也要写入当前失败报告，不能复用历史红图或历史白图。
- 微信开发者工具预览验证：设置 `WECHAT_MINIGAME_APPID` 和 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 后，调用本机微信开发者工具 CLI `preview`，验证二维码和 preview info 输出；该测试不覆盖上传、审核、真机性能、WebGL、音频、输入和文件系统兼容。
- 微信远程资源下载验证：`test:wechat-remote-assets` 会生成远程资源模式包、发布 remote 资源到 `WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR`，并从 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 下载校验 size/hash；本机默认使用 `E:\work\hotupdate\jsbradge\godot-js-bridge-demo` 和 `http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo`。
- Basketball 微信运行时验证：`test:wechat-basketball-runtime-log` 会使用 Basketball profile 重新导出 Godot Web、发布 remote `.pck`、裁剪 DevTools 项目缓存、启动重试并抓 runtime log 与 Console 截图 marker gate；用于 Puerts `projects/2_Basketball` 迁移链路的阶段性自动验收。

## 常用命令

- `npm run check`
- `npm test`
- `npm run test:generator`
- `npm run test:real-godot-api`
- `npm run test:wechat-wasm-transport`
- `npm run test:wechat-minigame-package`
- `npm run test:wechat-basketball-runtime-log`
- `npm run test:wechat-remote-assets`
- `npm run test:wechat-devtools-open`
- `$env:WECHAT_MINIGAME_APPID="wxddc7f3a7f1c5a60e"; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL="https://cdn.example.com/jsbradge/godot-js-bridge-demo"; npm run test:wechat-devtools-preview`
- `npm run test:godot-web-export`
- `npm run test:commercial`
- `npm run test:exports`
- `npm run test:godot-demo`
