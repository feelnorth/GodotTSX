---
feature: package-wechat-minigame-from-web-export
created: 2026-05-19
optional_steps:
  - code_review
  - design_doc
  - api_change_doc
---

# 任务清单

## 实现

- [x] 新增微信小游戏 adapter 源文件。
- [x] 新增 Web 导出到微信小游戏工程包的生成器。
- [x] 新增微信小游戏包静态验证脚本。
- [x] 新增 `package:wechat-minigame` 和 `test:wechat-minigame-package` 命令。

## 文档

- [x] 更新 README、模块地图和测试说明。
- [x] 更新相关 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run test:wechat-minigame-package`。
- [x] 执行 `npm run test:godot-web-export`。
- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 执行 `ospec index build`。
- [x] 执行 `ospec verify`。
- [x] 执行 `ospec archive --check`。

## 可选步骤

- [x] `code_review`：检查生成器路径安全和包结构。
- [x] `design_doc`：同步微信小游戏包边界。
- [x] `api_change_doc`：同步 package/test 命令。
