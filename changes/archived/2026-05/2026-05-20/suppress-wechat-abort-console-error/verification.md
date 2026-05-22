---
feature: suppress-wechat-abort-console-error
created: 2026-05-19
status: passed
optional_steps: []
passed_optional_steps: []
---

## 自动验证

- [x] 语法检查通过：`node --check tests/run-wechat-devtools-runtime-log.cjs`
- [x] 语法检查通过：`node --check wechat-host/wechat-godot-adapter.js`
- [x] 语法检查通过：`node --check tools/package-wechat-minigame/package-wechat-minigame.cjs`
- [x] 微信小游戏包生成通过：`node tools/package-wechat-minigame/package-wechat-minigame.cjs`
- [x] 微信小游戏包沙箱验证通过：`node tests/validate-wechat-minigame-package.cjs`
- [x] 微信开发者工具 runtime 验证通过：`node tests/run-wechat-devtools-runtime-log.cjs`
- [x] 主回归测试通过：`npm test`

## 微信 DevTools 验证结果

- 测试 AppID：`wxddc7f3a7f1c5a60e`
- Godot 路径：`D:\soft\Godot_v4.6.2`
- 验收包目录：`E:\project\cocos\workspace\godot\JsBradge\godot-js-bridge-demo\build\wechatgame`
- 远程资源目录：`E:\work\hotupdate\jsbradge\godot-js-bridge-demo`
- 远程资源 URL：`http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo`

`.generated-checks/wechat-devtools-runtime-log.json` 最新结果：

- 主 runtime：`status = passed`
- 主 runtime：`fatalCount = 0`
- 主 runtime：`abortRejectionCount = 0`
- 主 runtime：`devtoolsAbortErrorCount = 0`
- 捕获到 `adapter-installed`、`godot-runtime-required`、`godot-webassembly-bridge-installed`、`godot-webgl-probe-forced`、`godot-started`
- 最终 standalone 包：`status = passed`
- 最终 standalone 包：`fatalCount = 0`
- 最终 standalone 包：`abortRejectionCount = 0`
- 最终 standalone 包：`devtoolsAbortErrorCount = 0`
- 最终 standalone 包本地日志：`compileSuccess = 7`

## 本次修复覆盖

- Godot Web runtime 的 WebGL 可用性探测改为微信小游戏环境显式支持，避免临时 DOM canvas 误判。
- 微信 adapter 对 Godot 的 WebGL2 提示 alert 做静默处理，避免无意义警告干扰验收。
- 微信宿主内部已知 abort rejection 会立即补 `catch` 并作为已处理宿主事件记录，不再把 `AbortError` / `MiniProgramError` 写入运行时错误日志。
- 最终 standalone 包不带测试期 runtime log endpoint；standalone 验证在读不到 runtime buffer 时降级使用微信本地日志，要求本地日志无 abort/fatal 且编译成功。

## 剩余边界

本 change 只关闭微信开发者工具启动阶段红错回归。商业化完整验收仍需后续覆盖真机、上传审核、WebGL 渲染正确性、音频、输入、文件系统和性能。

## 结果

- [x] 可以进入下一步验收。
