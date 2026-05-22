---
feature: fix-wechat-local-pck-runtime
created: 2026-05-19
status: passed
optional_steps:
  - code_review
passed_optional_steps:
  - code_review
---

## 自动验证

- [x] `node --check tests/run-wechat-devtools-open.cjs`
- [x] `node --check tests/validate-wechat-minigame-package.cjs`
- [x] `npm run check`
- [x] `npm test`
- [x] `npm run test:wechat-remote-assets`
- [x] `npm run test:wechat-devtools-open`
- [x] `npm run test:wechat-minigame-package`
- [x] `npm run diagnose:wechat-wasm -- --strict`
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge`

## 需求验收

- [x] 外部远程资源模式下的 `npm run test:wechat-devtools-runtime-log` 已通过：24 条日志、0 fatal、包含 `godot-started`，并且报告中没有 `wx.readFile failed`。
- [x] 当前 `godot-js-bridge-demo/build/wechatgame/jsbradge.package.json` 使用真实 AppID `wxddc7f3a7f1c5a60e`，`remoteAssetBaseUrl` 为 `http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo`。
- [x] 当前 `godot-js-bridge-demo/build/wechatgame/godot/index.pck` 不存在，`godot/index.pck` 在 manifest 中为 `remote`。
- [x] 当前 `game.js` 的 `__jsbradgeRemoteGodotAssets` 已包含 `godot/index.pck` 的 nginx URL。
- [x] 远程资源下载校验通过：`http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo/godot/index.pck`，27848 bytes，sha256 `af745ad52d8c6c50681f238b9280a0ee3822df9ac6f86a2bd3abdfc037827f1c`。

## 边界说明

- 本次修复的是 DevTools 手动/自动打开时不应留下本地 `.pck` runtime 包的问题；真机、HTTPS 合法域名、上传审核和 WebGL2 warning 仍是后续商业验收项。
- `npm run test:wechat-minigame-package` 仍会生成本地 `.pck` 包做结构回归；该命令之后如要手动打开 DevTools，必须重新执行远程资源打包/发布，或使用 `npm run test:wechat-devtools-open`。

## 结果

- [x] 可以归档。
