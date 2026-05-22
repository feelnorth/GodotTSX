---
feature: verify-wechat-devtools-preview
created: 2026-05-19
optional_steps:
  - code_review
---

# 任务清单

## 阻塞项

- [x] 提供微信小游戏类型 AppID，并确保当前 DevTools 登录账号有开发权限。

## 实现

- [x] 生成器支持 `WECHAT_MINIGAME_APPID` 写入 `project.config.json`。
- [x] 新增微信开发者工具 `preview` 验证脚本。
- [x] 新增 `test:wechat-devtools-preview` 命令。

## 文档

- [x] 更新 README、模块地图和测试说明。
- [x] 更新相关 `SKILL.md`。
- [x] 同步商业化计划中的预览边界。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run test:wechat-devtools-preview`。
- [x] 执行 `npm run test:wechat-devtools-open`。
- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 执行 `ospec index build`。
- [x] 执行 `ospec verify`。
- [x] 执行 `ospec archive --check`。

## 可选步骤

- [x] `code_review`：检查 AppID 注入、预览输出记录和不误称真机通过。
