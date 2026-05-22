---
feature: verify-wechat-devtools-open
created: 2026-05-19
status: verifying
optional_steps:
  - code_review
passed_optional_steps:
  - code_review
---

# 验证记录

## 自动验证

- [x] `npm run test:wechat-devtools-open` 通过。
- [x] `npm run test:wechat-minigame-package` 通过。
- [x] `npm run check` 通过。
- [x] `npm test` 通过。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-wechat-devtools-open` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\verify-wechat-devtools-open --check` 通过。

## 覆盖边界

- [x] 已生成微信小游戏包。
- [x] 已解析微信开发者工具 CLI。
- [x] `open --project` 成功。
- [x] `close --project` 成功。
- [x] 明确未覆盖登录、预览码、上传和真机运行。

## 结果

- [x] 可以归档。
