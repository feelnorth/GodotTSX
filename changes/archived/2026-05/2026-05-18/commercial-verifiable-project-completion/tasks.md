---
feature: commercial-verifiable-project-completion
created: 2026-05-18
optional_steps: []
---

# 任务清单

## 上下文引用

- 项目概览：[docs/project/overview.md](../../../../../docs/project/overview.md)
- 技术栈：[docs/project/tech-stack.md](../../../../../docs/project/tech-stack.md)
- 架构说明：[docs/project/architecture.md](../../../../../docs/project/architecture.md)
- 模块地图：[docs/project/module-map.md](../../../../../docs/project/module-map.md)
- API 总览：[docs/project/api-overview.md](../../../../../docs/project/api-overview.md)
- 商业化计划：[docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

## 实现任务

- [x] 修正生成器，让 API 类递归收集 Godot 父类属性、方法和信号。
- [x] 为生成属性增加安全的 `setX(value)` 业务友好 setter，同时保留 `setXProperty(value)` 避免命名冲突。
- [x] 重新生成 `js-core/generated/godot.generated.ts`。
- [x] 更新商业示例，让 `ColorRectApi` 使用继承来的 `setSize()` 和 `onGuiInput()`。
- [x] 补强生成器回归，验证继承成员、setter、方法和信号。
- [x] 补强商业验收回归，验证示例业务产生的 Godot API 调用和属性结果。

## 文档任务

- [x] 更新 README，明确商业可验证基线与生产化边界。
- [x] 更新项目概览、架构、模块地图、技术栈、API 概览和商业计划。
- [x] 更新项目根 `SKILL.md` 与测试说明。
- [x] 更新本 change 的 proposal、tasks、verification、review、state。
- [x] 重新生成 `SKILL.index.json`。

## 验证任务

- [x] 执行 `npm run check`。
- [x] 执行 `npm run test:generator`。
- [x] 执行 `npm run test:commercial`。
- [x] 执行 `npm test`。
- [x] 执行 `ospec index build E:\project\cocos\workspace\godot\JsBradge`。
- [x] 执行 `ospec verify E:\project\cocos\workspace\godot\JsBradge\changes\active\commercial-verifiable-project-completion`。
- [x] 执行 `ospec archive ... --check`。
