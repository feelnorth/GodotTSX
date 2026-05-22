---
feature: verify-wechat-devtools-open
created: 2026-05-19
optional_steps:
  - code_review
---

# 任务清单

## 实现

- [x] 新增微信开发者工具 CLI 解析工具。
- [x] 新增微信开发者工具打开/关闭烟测脚本。
- [x] 新增 `test:wechat-devtools-open` 命令。

## 文档

- [x] 更新 README、模块地图和测试说明。
- [x] 更新相关 `SKILL.md`。
- [x] 同步商业化计划中的微信开发者工具边界。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run test:wechat-devtools-open`。
- [x] 执行 `npm run test:wechat-minigame-package`。
- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 执行 `ospec index build`。
- [x] 执行 `ospec verify`。
- [x] 执行 `ospec archive --check`。

## 可选步骤

- [x] `code_review`：检查 CLI 路径解析、命令退出码处理和不会误称真机通过。
