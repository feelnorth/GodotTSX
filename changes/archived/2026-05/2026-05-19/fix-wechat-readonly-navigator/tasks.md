---
feature: fix-wechat-readonly-navigator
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
- 根项目技能: [SKILL.md](../../../../../SKILL.md)
- 测试技能: [tests/SKILL.md](../../../../../tests/SKILL.md)

## 任务清单

- [x] 修复 adapter 对只读 `navigator` 和只读全局字段的写入方式。
- [x] 增加只读微信模拟器沙箱回归。
- [x] 更新 README、模块地图和测试说明中的模拟器运行边界。
- [x] 更新涉及模块的 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`
- [x] 执行验证并更新 `verification.md`
- [x] `code_review`：检查不再直接覆盖宿主只读 getter，且不误称真机通过。
