---
feature: commercial-godot-api-binding-foundation
created: 2026-05-18
optional_steps:
  - design_doc
  - plan_doc
  - adr
  - code_review
  - api_change_doc
---

## 任务清单

- [x] 更新项目目标文档，从窄桥 demo 升级为商业化 Godot JS Binding。
- [x] 扩展桥接协议，支持 `api_call`。
- [x] 实现 JS 侧 `GodotApiClient` 和对象引用 API。
- [x] 实现 JS 侧信号回调注册与事件派发。
- [x] 扩展 GDScript `BridgeRuntime.gd` 的通用 API dispatcher。
- [x] 创建 Godot API binding 回归测试。
- [x] 更新静态 GDScript 回归。
- [x] 更新 README/API/架构/计划文档。
- [x] 执行全量回归。
- [x] 完成代码审查记录。
- [x] 重新生成 `SKILL.index.json`。
- [x] 执行 `ospec verify`。
