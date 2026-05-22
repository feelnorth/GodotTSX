---
feature: fix-manual-devtools-stale-runtime-endpoints
created: 2026-05-19
optional_steps:
  - code_review
---

## 上下文引用

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../../../docs/project/api-overview.md)

**模块技能：**
- [SKILL.md](../../../../../SKILL.md)

## 任务清单

- [x] 修复 adapter console 包装的 `Array.map` 回调参数污染问题。
- [x] 在包验证 sandbox 中覆盖多参数 `console.warn` 日志，不允许日志归一化抛错。
- [x] DevTools runtime smoke 结束后默认重新生成 standalone 微信包，清理临时 runtime log endpoint 与本地测试 CDN。
- [x] 在报告中记录 post-run standalone 包恢复结果。
- [x] 将 `App.enableLog` 降级为 best-effort，避免 automator console 旁路日志超时阻塞主 runtime log 链路。
- [x] 更新项目文档和 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。
- [x] 执行回归与 DevTools runtime smoke，并更新 `verification.md`。
- [x] 完成 code review 记录。
