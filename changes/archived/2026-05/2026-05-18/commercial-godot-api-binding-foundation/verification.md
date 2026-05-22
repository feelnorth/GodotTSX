---
feature: commercial-godot-api-binding-foundation
created: 2026-05-18
status: verifying
optional_steps:
  - design_doc
  - plan_doc
  - adr
  - code_review
  - api_change_doc
passed_optional_steps:
  - design_doc
  - plan_doc
  - adr
  - code_review
  - api_change_doc
---

## 自动验证

- [x] `npm run test:godot-api` 通过，输出 `Godot API binding regression passed.`
- [x] `npm test` 通过。
- [x] `ospec index build` 通过。
- [x] `ospec verify` 通过。

## 需求验收

- [x] 商业化目标已写入项目文档。
- [x] JS Godot-like API binding 基础层已实现。
- [x] GDScript 通用 dispatcher 基础层已实现。
- [x] 回归测试覆盖常用开发动作。

## 结果

- [x] 可以归档。
