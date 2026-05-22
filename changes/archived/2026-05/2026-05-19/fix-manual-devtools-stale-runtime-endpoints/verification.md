---
feature: fix-manual-devtools-stale-runtime-endpoints
created: 2026-05-19
status: passed
optional_steps:
  - code_review
passed_optional_steps:
  - code_review
---

## 自动验证

- [x] `node --check wechat-host/wechat-godot-adapter.js`
- [x] `node --check tests/run-wechat-devtools-runtime-log.cjs`
- [x] `node --check tests/validate-wechat-minigame-package.cjs`
- [x] `npm run package:wechat-minigame`
- [x] `node tests/validate-wechat-minigame-package.cjs`
- [x] `npm run test:wechat-minigame-package`
- [x] `npm run test:wechat-devtools-runtime-log`
- [x] `npm run check`
- [x] `npm test`
- [x] `npm run diagnose:wechat-wasm -- --strict`
- [x] code review

## 验证结果

- DevTools runtime smoke 通过：`WeChat DevTools runtime log smoke passed: 31 log(s), no fatal runtime error.`
- 报告文件 `.generated-checks/wechat-devtools-runtime-log.json` 中 `status=passed`、`fatalCount=0`。
- 报告中 `compileTriggers` 记录 `project.config.json` 与 `game.js` 的 `content-updated` 触发。
- 报告中 `postRunPackage.restored=true`，`runtimeLogEndpoint=null`，`remoteAssetBaseUrl=null`。
- 当前 `godot-js-bridge-demo/build/wechatgame/jsbradge.package.json` 中 `runtimeLogEndpoint=null`、`remoteAssetBaseUrl=null`。
- 当前 `godot-js-bridge-demo/build/wechatgame/godot/index.pck` 存在，且 `game.js` 不含 `jsbradge-runtime-smoke-compile-nonce` 临时标记。

## 边界

- 手动打开当前包不再访问上一次 runtime smoke 的临时 `127.0.0.1:<port>` server。
- DevTools 模拟器仍可能报告 WebGL2 unsupported warning，这不属于本 change 的修复范围。
