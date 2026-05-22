---
feature: publish-wechat-remote-assets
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
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../../../docs/project/wechat-js-bridge-plan.md)

**模块技能：**
- [SKILL.md](../../../../../SKILL.md)
- [tests/SKILL.md](../../../../../tests/SKILL.md)

## 任务清单

- [x] 新增 `publish:wechat-remote-assets`，按包 manifest 发布 remote Godot 资源并生成发布 manifest。
- [x] 新增 `test:wechat-remote-assets`，覆盖远程资源模式打包、发布、nginx 下载和 size/hash 校验。
- [x] 让 DevTools runtime smoke 在外部远程资源模式下可先发布资源，并在没有运行时信号时继续重触发编译。
- [x] 修正 DevTools preview 对 remote wasm 的判断，允许默认 `.pck` remote、`.wasm` local 的包结构。
- [x] 更新 README、项目模块地图、测试技能说明和商业化计划。
- [x] 重新生成 `SKILL.index.json`。
- [x] 执行完整回归并更新 `verification.md`。
- [x] 完成 code review 记录。
