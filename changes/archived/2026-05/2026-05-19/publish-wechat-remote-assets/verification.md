---
feature: publish-wechat-remote-assets
created: 2026-05-19
status: passed
optional_steps:
  - code_review
passed_optional_steps:
  - code_review
---

## 自动验证

- [x] `node --check tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs`
- [x] `node --check tests/validate-wechat-remote-assets.cjs`
- [x] `node --check tests/run-wechat-devtools-preview.cjs`
- [x] `node --check tests/run-wechat-devtools-runtime-log.cjs`
- [x] `npm run check`
- [x] `npm test`
- [x] `npm run test:wechat-minigame-package`
- [x] `npm run test:wechat-remote-assets`
- [x] `npm run test:wechat-devtools-open`
- [x] `npm run diagnose:wechat-wasm -- --strict`
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge`

## 需求验收

- [x] 远程 `.pck` 已发布到 `E:\work\hotupdate\jsbradge\godot-js-bridge-demo\godot\index.pck`。
- [x] 下载地址 `http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo/godot/index.pck` 已通过 size/hash 校验：27848 bytes，sha256 `af745ad52d8c6c50681f238b9280a0ee3822df9ac6f86a2bd3abdfc037827f1c`。
- [x] `.generated-checks/wechat-remote-assets.json` 记录远程下载校验通过，CORS 响应头为 `*`。
- [x] 外部远程资源模式下的 `npm run test:wechat-devtools-runtime-log` 已通过：29 条日志、0 个 fatal，日志源包含 `adapter-installed` 与 `godot-started`。
- [x] runtime smoke 报告记录 `remoteAssetPublish`，证明启动前使用 `E:\work\hotupdate` 发布资源。

## 边界说明

- 本次证明的是本机 nginx 下载链路、DevTools 模拟器 runtime smoke 和自动化回归；不等同于微信合法域名、HTTPS/CDN、上传审核或真机验收。
- 当前 `.wasm` 仍默认留在包内以满足 `WXWebAssembly.instantiate` 路径限制；代码包体积/真机发布仍需要后续 Web 模板裁剪、分包或其他策略继续推进。

## 结果

- [x] 可以归档。
