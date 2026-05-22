---
feature: fix-wechat-local-pck-runtime
created: 2026-05-19
optional_steps:
  - code_review
---

## 上下文引用

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

**模块技能：**
- [SKILL.md](../../../../../SKILL.md)
- [tests/SKILL.md](../../../../../tests/SKILL.md)

## 任务清单

- [x] 调整 `test:wechat-devtools-open`，让它先生成/发布远程 `.pck` 包，而不是本地 `.pck` 包。
- [x] 更新 DevTools open smoke 的包断言，支持并优先要求 remote `.pck`。
- [x] 增强包验证，确保 remote 模式下 `game.js` 真实写入了 `godot/index.pck` 的远程 URL。
- [x] 更新 README 和测试技能说明，明确本地 `.pck` 包只做结构验证，DevTools runtime/manual 验收必须用 remote `.pck`。
- [x] 重新生成当前 `build/wechatgame` 为远程 `.pck` 包并发布到 `E:\work\hotupdate`。
- [x] 重新生成 `SKILL.index.json`。
- [x] 执行回归并更新 `verification.md`。
- [x] 完成 code review 记录。
