---
feature: package-wechat-minigame-from-web-export
created: 2026-05-19
status: verifying
optional_steps:
  - code_review
  - design_doc
  - api_change_doc
passed_optional_steps:
  - code_review
  - design_doc
  - api_change_doc
---

# 验证记录

## 自动验证

- [x] `npm run test:wechat-minigame-package` 通过。
- [x] `npm run test:godot-web-export` 通过。
- [x] `npm run check` 通过。
- [x] `npm test` 通过。
- [x] `ospec index build E:\project\cocos\workspace\godot\JsBradge` 通过。
- [x] `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\package-wechat-minigame-from-web-export` 通过。
- [x] `ospec archive E:\project\cocos\workspace\godot\JsBradge\changes\active\package-wechat-minigame-from-web-export --check` 通过。

## 覆盖边界

- [x] 微信小游戏包根文件存在。
- [x] Godot Web 产物复制到 `godot/`。
- [x] `index.html` 不进入小游戏包。
- [x] adapter 和 `game.js` JS 语法可解析。
- [x] 明确未覆盖微信开发者工具真机运行。

## 结果

- [x] 可以归档。
