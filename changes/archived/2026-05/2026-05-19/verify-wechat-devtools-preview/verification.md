---
feature: verify-wechat-devtools-preview
created: 2026-05-19
status: active
optional_steps:
  - code_review
passed_optional_steps:
  - code_review
---

# 验证记录

## 已执行探测

- [x] 微信开发者工具 `islogin` 返回 `{"login":true}`。
- [x] 使用 `touristappid` 执行 `preview`，DevTools 返回 `project.type 是 miniGame, 但 appid(touristappid) 是 小程序`。
- [x] 使用本机缓存 appid `wxcc352b72f22bf061` 执行 `preview`，DevTools 同样判定为“小程序”。
- [x] 已收到用户提供的微信小游戏 AppID：`wxddc7f3a7f1c5a60e`。
- [x] 使用 `wxddc7f3a7f1c5a60e` 直接预览本地 Godot WASM 包，DevTools 通过 AppID 权限检查，但上传阶段失败：`source size 37459KB exceed max limit 4096KB`。
- [x] 增加 `WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL` 远程 Godot `.wasm/.pck` 资源模式后再次预览通过；本次用于 DevTools 包体/预览码验证的资源基址为 `https://cdn.example.com/jsbradge/godot-js-bridge-demo`，不声明真机可访问。

## 自动验证

- [x] `$env:WECHAT_MINIGAME_APPID="wxddc7f3a7f1c5a60e"; $env:WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL="https://cdn.example.com/jsbradge/godot-js-bridge-demo"; npm run test:wechat-devtools-preview` 通过，生成 `.generated-checks/wechat-preview-qr.txt` 与 `.generated-checks/wechat-preview-info.json`。
- [x] `npm run test:wechat-devtools-open` 通过。
- [x] `npm run check` 通过。
- [x] `npm test` 通过。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-wechat-devtools-preview` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-wechat-devtools-preview --check` 通过。

## 当前阻塞

- [x] 缺少微信小游戏类型 AppID。

## 覆盖边界

- [x] DevTools `preview` 编译通过。
- [x] 预览二维码或 preview info 已输出到 `.generated-checks/`，二维码 base64 长度 61596，preview info 记录总包体 664817 bytes。
- [x] 明确未覆盖上传、审核、真机性能、真实 CDN 可访问性、WebGL、音频、输入和文件系统兼容。

## 结果

- [x] 可以归档。
