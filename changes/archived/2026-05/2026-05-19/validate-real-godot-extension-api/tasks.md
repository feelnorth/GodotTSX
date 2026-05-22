---
feature: validate-real-godot-extension-api
created: 2026-05-19
optional_steps:
  - code_review
  - design_doc
  - api_change_doc
---

# 任务清单

## 实现

- [x] 记录真实 Godot 4.6.2 API dump 的规模和验证输入。
- [x] 修复生成器的 TypeScript 安全标识符处理，覆盖关键字参数和潜在重复参数。
- [x] 修复真实 API 中数组、字典等返回类型与 `GodotVariant` 泛型约束不匹配的问题。
- [x] 新增真实 API 生成/编译验证脚本。
- [x] 新增 `npm run test:real-godot-api`。
- [x] 清理或忽略 `.godot-api-dumps/`、`.generated-checks/` 和大体积 full generated 输出。

## 文档

- [x] 更新 README 或项目文档，说明真实 API 验证命令和商业化边界。
- [x] 更新相关模块 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run test:real-godot-api`。
- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 使用真实 Godot 4.6.2 执行 `npm run test:godot-demo`。
- [x] 执行 `ospec index build`。
- [x] 执行 `ospec verify`。
- [x] 执行 `ospec archive --check`。

## 可选步骤

- [x] `code_review`：检查生成器对真实 Godot API 的边界处理和回归风险。
- [x] `design_doc`：同步 README、API 概览和模块地图中的真实 API 生成设计边界。
- [x] `api_change_doc`：补充公开 API 生成能力与当前未覆盖范围。
