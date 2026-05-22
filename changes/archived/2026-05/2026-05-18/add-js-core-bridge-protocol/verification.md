---
feature: add-js-core-bridge-protocol
created: 2026-05-18
status: verifying
optional_steps:
  - code_review
  - api_change_doc
passed_optional_steps:
  - code_review
  - api_change_doc
---

## 自动验证

- [x] `npm run check` 通过。
- [x] `npm run test:js-core` 通过，输出 `JS core regression passed.`
- [x] `npm test` 通过。
- [x] `ospec index build` 通过。
- [x] `ospec verify` 通过。

## 需求验收

- [x] TS 协议和业务 runtime 已创建。
- [x] 回归测试覆盖命令队列和业务动作。
- [x] 静态检查确认无 Node/DOM/Godot 运行时依赖。
- [x] 代码审查记录已完成。

## 结果

- [x] 可以归档。
