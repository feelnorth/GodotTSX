---
feature: validate-real-godot-extension-api
created: 2026-05-19
status: pending_review
---

# Code Review

## 评审范围

- Change: `validate-real-godot-extension-api`
- 重点文件：`tools/generate-godot-api/generate-godot-api.cjs`、`tests/real-godot-api-generation.cjs`、`package.json`
- 风险类型：跨模块、公开 API 生成、真实 Godot 版本兼容

## Checklist

- [x] 生成器不会输出 TypeScript 关键字作为变量名或参数名。
- [x] 生成器对参数名冲突有确定性处理，不改变传给 Godot 的参数顺序。
- [x] 真实 API full generated 文件不会进入源码跟踪，也不会污染常规 `tsconfig` build。
- [x] 真实 API 编译验证失败时能输出明确错误，方便继续追踪 Godot API 差异。
- [x] 文档没有过度声明“已完整商业化”或“已完成微信导出链路”。

## Findings

- [x] 未发现阻塞项。真实 API 验证暴露并已修复 `class/default/interface`、`arguments/args`、`_method` 与 `method`、属性名与基类方法等生成冲突。
- [x] 剩余风险：本 change 只证明 class/singleton wrapper 可从真实 Godot 4.6.2 API 生成并编译；微信 WASM 导出、utility functions/global enums/builtin classes 全量强类型仍需后续 change。

## Decision

- [x] 可以进入验证 / 归档流程。
